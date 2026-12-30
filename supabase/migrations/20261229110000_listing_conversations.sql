-- Messaging between a renter and a landlord, about a listing.
--
-- Until now the only way to reach a landlord was the inquiry form: four
-- required fields (name, email, phone, move-in date), which produces a `leads`
-- row and an email, and then the conversation happens in two separate inboxes
-- that neither HomeHive nor the landlord's own records ever see again. A reader
-- with one question — "is it furnished", "can I move in a week early" — either
-- fills in a tour request they did not want or leaves.
--
-- This is the conversation, kept in the product.
--
-- ── A CONVERSATION IS STILL A LEAD ───────────────────────────────────────────
-- `lead_id` is not decoration. A renter who messages a landlord has done the
-- thing the inquiry form exists to capture, and every downstream surface — the
-- leads board, the funnel, next-best-action, the weekly roundup, the follow-up
-- cron — keys on `leads`. A message that produced no lead row would be an
-- inquiry invisible to all of them, so the route creates one. The conversation
-- is the thread; the lead is the record.
--
-- ── AND THE PAYWALL STILL APPLIES ────────────────────────────────────────────
-- Publishing a listing is free; reading who inquired is the paid product
-- (`owner_plan_active`, see src/lib/listingStatus.ts). Messaging must not be a
-- side door around that, so the API masks a thread's contents for a landlord
-- with no active plan exactly as `leadInterestEmails.ts` masks a lead's. The
-- masking is in the API rather than in RLS for the usual reason: a policy
-- cannot choose columns, and what is withheld here is part of a row, not a row.
--
-- The notification email carries no message body at all, for either side. That
-- is deliberate and it is why the mask cannot be leaked by a mail client: there
-- is nothing in the email to leak.

create table if not exists public.listing_conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  -- Bumped on every message, by the API. The inbox sorts on it, so a thread
  -- with a new reply rises without a count(*) over the messages.
  last_message_at timestamptz not null default now(),

  property_id uuid not null references public.properties(id) on delete cascade,

  -- Denormalised from `properties.owner_id` when the thread opens. Note the
  -- column name: `properties` has `owner_id`, never `landlord_id`.
  --
  -- It is copied rather than joined so the landlord's inbox is one indexed read
  -- rather than a join through properties, and — the part that matters — so
  -- that a property changing hands does not silently move a stranger's
  -- conversation into the new owner's inbox. The thread belongs to the person
  -- who was asked.
  owner_id uuid references auth.users(id) on delete set null,

  -- Null until the renter has an account. The first message does not require
  -- one: the whole point is that it is a low barrier. `renter_email` is the
  -- claim key, exactly as it is for `roommate_profiles`.
  renter_user_id uuid references auth.users(id) on delete set null,
  renter_email text not null,
  renter_name text,

  -- The `leads` row this conversation produced. `set null` rather than cascade:
  -- deleting a lead record should not delete a conversation both people can
  -- still see and are still having.
  lead_id uuid references public.leads(id) on delete set null,

  constraint listing_conversations_email_present check (btrim(renter_email) <> '')
);

-- One thread per renter per listing. A second message about the same place is
-- the same conversation, not a new one — which is also what stops the inbox
-- filling with one-line threads from a reader who pressed send twice.
create unique index if not exists listing_conversations_pair_key
  on public.listing_conversations (property_id, lower(renter_email));

-- The landlord's inbox, and the renter's.
create index if not exists listing_conversations_owner_idx
  on public.listing_conversations (owner_id, last_message_at desc);
create index if not exists listing_conversations_renter_idx
  on public.listing_conversations (renter_user_id, last_message_at desc);
-- How a signed-in renter's threads are claimed, by address.
create index if not exists listing_conversations_renter_email_idx
  on public.listing_conversations (lower(renter_email));

create table if not exists public.listing_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  conversation_id uuid not null
    references public.listing_conversations(id) on delete cascade,

  -- Which side wrote it. A role rather than a user id comparison because the
  -- renter may not have an account when they write their first message, so
  -- `sender_user_id` can legitimately be null and cannot be the thing the UI
  -- decides which side of the thread to draw a bubble on.
  sender_role text not null check (sender_role in ('renter', 'landlord')),
  sender_user_id uuid references auth.users(id) on delete set null,

  body text not null,

  -- Set when the other side opens the thread. Drives the unread badge.
  read_at timestamptz,

  constraint listing_messages_body_len
    check (char_length(btrim(body)) between 1 and 4000)
);

create index if not exists listing_messages_thread_idx
  on public.listing_messages (conversation_id, created_at);
create index if not exists listing_messages_unread_idx
  on public.listing_messages (conversation_id, sender_role)
  where read_at is null;

-- ── RLS ──────────────────────────────────────────────────────────────────────
-- Both participants read; nobody inserts from the browser. Every write goes
-- through the API under the service role, which is the only thing that checks
-- the listing is accepting inquiries, resolves the owner, creates the lead and
-- applies the plan mask. A client-side insert policy would need to re-derive
-- all four in SQL.
alter table public.listing_conversations enable row level security;
alter table public.listing_messages enable row level security;

drop policy if exists "Participants read their conversations" on public.listing_conversations;
create policy "Participants read their conversations"
  on public.listing_conversations for select to authenticated
  using (
    private.is_admin()
    or owner_id = auth.uid()
    or renter_user_id = auth.uid()
  );

drop policy if exists "Participants read their listing messages" on public.listing_messages;
create policy "Participants read their listing messages"
  on public.listing_messages for select to authenticated
  using (
    private.is_admin()
    or exists (
      select 1 from public.listing_conversations c
       where c.id = conversation_id
         and (c.owner_id = auth.uid() or c.renter_user_id = auth.uid())
    )
  );

-- ── GRANTS ───────────────────────────────────────────────────────────────────
-- Supabase stopped auto-granting on 30 Oct 2026; an ungranted table answers
-- `permission denied` however permissive its RLS. Deliberately narrower than
-- `grant all` — authenticated reads, the server writes — which
-- `npm run verify:grants` reports and does not fail on.
grant select on public.listing_conversations to authenticated;
grant all    on public.listing_conversations to service_role;
grant select on public.listing_messages to authenticated;
grant all    on public.listing_messages to service_role;
