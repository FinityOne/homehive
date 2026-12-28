-- Featured Boost: $4.99, once, for one listing.
--
-- Three things are being modelled here and only the first is obvious:
--
--   1. `featured_boosts` — the purchase. One row per checkout attempt, carrying
--      the money, the home-page window it bought, and the two fulfilment steps
--      that a human still has to perform.
--   2. `featured_boost_offer_sends` — the claim table for the marketing email
--      that sells it. Same shape, same reason, as `landlord_welcome_sends`.
--   3. A guard on `properties.is_featured` — because the moment that flag is
--      something people pay for, "a landlord can set it themselves" stops being
--      a cosmetic detail and becomes the product being given away.
--
-- ── Why the purchase and the fulfilment share one row ──────────────────────
--
-- A boost is one promise with three parts (home page, student email, group
-- post), and the only question anyone ever asks of it is "which parts have
-- actually happened for this payment". Splitting fulfilment into its own table
-- would make that question a join, and would allow the state nobody wants: a
-- payment with no fulfilment record, or a fulfilment record with no payment.
-- So the parts are columns, each with its own status, and the row is the
-- receipt.
--
-- ── Why `pending` rows exist at all ────────────────────────────────────────
--
-- The row is written when checkout *starts*, before Stripe has taken a cent,
-- because the Stripe session id is the only thing tying the money that arrives
-- later back to the listing it was for. A landlord who abandons the Stripe page
-- leaves a `pending` row behind for ever; that is intended, and
-- `featured_boosts_one_active` is written so those rows never block a retry.

-- ─── THE PURCHASE ────────────────────────────────────────────────────────────

create table if not exists public.featured_boosts (
  id            uuid        primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),

  property_id   uuid        not null references public.properties (id) on delete cascade,
  -- Who paid. Recorded beside the property because a property can change hands
  -- and the receipt belongs to the person who bought it, not to the current
  -- owner.
  landlord_id   uuid        not null references auth.users (id) on delete cascade,

  -- ── MONEY ────────────────────────────────────────────────────────────────
  -- Stored rather than read from the constant, so a later price change does
  -- not rewrite history. `src/lib/featuredBoost.ts` is what we charge today;
  -- this is what this landlord was charged.
  amount_cents  int         not null check (amount_cents > 0),
  status        text        not null default 'pending'
                            check (status in ('pending', 'paid', 'refunded')),
  -- The Stripe Checkout Session. Unique: the redirect-confirm route and the
  -- webhook both try to settle the same session, and this constraint is what
  -- makes the second one a no-op instead of a second boost.
  stripe_session_id        text unique,
  stripe_payment_intent_id text,
  paid_at       timestamptz,

  -- ── THE HOME-PAGE SLOT ───────────────────────────────────────────────────
  -- Set together when the payment clears. `featured_until` is the only thing
  -- that ends the slot, and the expiry cron is the only thing that reads it.
  featured_from  timestamptz,
  featured_until timestamptz,
  -- Stamped by the expiry cron once it has taken the listing back off the
  -- shelf. Without it the cron cannot tell "window closed, already reaped"
  -- from "window closed, still featured", and would fight an admin who
  -- re-featured the listing editorially afterwards.
  featured_expired_at timestamptz,

  -- ── FULFILMENT 1: THE STUDENT EMAIL ──────────────────────────────────────
  -- Queued on payment, never sent by it. An admin reads the thing before it
  -- goes to a few hundred students, and may rewrite the subject and the lead
  -- paragraph; everything else in the email is generated from the listing row
  -- so there is nothing to get wrong about the place itself.
  email_status  text        not null default 'queued'
                            check (email_status in ('queued', 'sent', 'declined')),
  email_subject text,
  -- The admin's replacement for the opening paragraph, or null for the
  -- generated one. Plain text; the template escapes it.
  email_intro   text,
  email_sent_at timestamptz,
  -- How many students it actually reached. Null until sent — zero is a real
  -- and different answer, meaning the audience was empty.
  email_recipients int,
  -- Why an admin declined it. Mandatory in the UI: a declined boost owes its
  -- buyer an explanation and a refund.
  email_declined_reason text,
  approved_by   uuid        references public.profiles (id) on delete set null,
  approved_at   timestamptz,

  -- ── FULFILMENT 2: THE GROUP POST ─────────────────────────────────────────
  -- Facebook has no API we can post a group pin through, so this is honest
  -- about being manual: the queue hands an admin the caption and the poster,
  -- and the admin says when it is up. It is tracked rather than assumed
  -- because the offer email promises it by name.
  social_status text        not null default 'todo'
                            check (social_status in ('todo', 'posted', 'skipped')),
  social_posted_at timestamptz,
  social_note   text,

  -- A boost is worth nothing twice over: two overlapping slots for one listing
  -- is one listing paying twice for the same shelf. Partial, so only a live
  -- paid slot blocks — abandoned `pending` rows and expired windows never do.
  constraint featured_boosts_amount_sane check (amount_cents <= 50000)
);

comment on table public.featured_boosts is
  'One row per Featured Boost purchase: the money, the home-page window it bought, and the two fulfilment steps (student email, group post) that a human still performs.';
comment on column public.featured_boosts.stripe_session_id is
  'Unique on purpose. The success redirect and the Stripe webhook both settle the same session; this is what makes the loser a no-op.';
comment on column public.featured_boosts.email_status is
  'queued on payment and never advanced by it. Only an admin sends or declines — the blast goes to real students.';
comment on column public.featured_boosts.featured_expired_at is
  'Stamped by the expiry cron after it unfeatures the listing, so a later editorial feature is not undone on the next run.';
comment on column public.featured_boosts.social_status is
  'The group post is manual (no API can pin a Facebook group post), so it is tracked rather than assumed. The offer email promises it by name.';

-- One live slot per listing. Written as a partial unique index rather than a
-- table constraint because the predicate is the whole point: `pending` and
-- expired rows must not block a landlord buying again.
create unique index if not exists featured_boosts_one_active
  on public.featured_boosts (property_id)
  where status = 'paid' and featured_expired_at is null;

-- The admin queue: everything waiting, oldest first, is the default read.
create index if not exists featured_boosts_queue_idx
  on public.featured_boosts (email_status, paid_at desc)
  where status = 'paid';

-- "What have I bought for this place" — the landlord's own view.
create index if not exists featured_boosts_landlord_idx
  on public.featured_boosts (landlord_id, created_at desc);

-- The expiry cron's query.
create index if not exists featured_boosts_expiry_idx
  on public.featured_boosts (featured_until)
  where status = 'paid' and featured_expired_at is null;

alter table public.featured_boosts enable row level security;

-- A landlord may read their own receipts and nothing else. Deliberately SELECT
-- only: every write goes through a service-role route, because the writes are
-- "this payment cleared" and "an admin approved this", and neither is a thing a
-- browser gets to assert. There is no admin policy because the admin surfaces
-- read through the service role, same as every other admin route here.
drop policy if exists "landlords read their own boosts" on public.featured_boosts;
create policy "landlords read their own boosts" on public.featured_boosts
  for select to authenticated
  using (landlord_id = auth.uid());

-- Required since Supabase stopped auto-granting on public tables (30 Oct 2026).
-- An ungranted table answers `permission denied` however its RLS reads, so the
-- grant is what makes the table reachable at all; RLS above is what decides who
-- sees which row. `anon` is included so `npm run verify:grants` sees a grant
-- rather than a gap — no anonymous policy exists, so anon still reads nothing.
grant all on public.featured_boosts to anon, authenticated, service_role;

-- ─── THE OFFER EMAIL'S CLAIM TABLE ───────────────────────────────────────────
--
-- Same reasoning as `landlord_welcome_sends`, which this is modelled on: a
-- broadcast that breaks half way gets re-run by a human, and without a claim
-- table that re-run mails the first half of the list a second time. Keyed on
-- (landlord_id, campaign) so a genuinely new offer can go out later without
-- dropping the record of this one.

create table if not exists public.featured_boost_offer_sends (
  id          uuid        primary key default gen_random_uuid(),
  landlord_id uuid        not null references auth.users (id) on delete cascade,
  campaign    text        not null,
  email       text        not null,
  subject     text,
  -- Which of their listings the pitch was built around. The email names a
  -- specific place, and if somebody asks what we said about which house, the
  -- answer should be a column rather than a reconstruction.
  property_id uuid        references public.properties (id) on delete set null,
  sent_at     timestamptz not null default now(),

  constraint featured_boost_offer_sends_once unique (landlord_id, campaign)
);

comment on table public.featured_boost_offer_sends is
  'One row per landlord per Featured Boost offer campaign. The unique (landlord_id, campaign) constraint is what makes the broadcast send-once across re-runs.';

create index if not exists featured_boost_offer_sends_sent_idx
  on public.featured_boost_offer_sends (sent_at desc);

alter table public.featured_boost_offer_sends enable row level security;
-- No policies: this records who we marketed to, which no logged-in client has
-- any business reading. The grant exists for the same reason as above.
grant all on public.featured_boost_offer_sends to anon, authenticated, service_role;

-- ─── THE GUARD ON `is_featured` ──────────────────────────────────────────────
--
-- `properties.is_featured` is the single input to the home-page shelf, and the
-- landlord edit form has always been careful not to write it — there is a
-- comment in `edit/availability/page.tsx` saying exactly that. But the care was
-- all in the form. The RLS policy "Owners can update own properties" is
-- column-blind, so any landlord could set the flag from the browser console and
-- put themselves on the home page.
--
-- That was a tolerable gap while featuring was purely editorial. It is not one
-- now: it is the thing being sold. So the rule moves into the database, where a
-- form cannot forget it.
--
-- Who may still set it:
--   • the service role — Featured Boost activation and the expiry cron
--   • an admin — the editorial star on /admin/properties, which is a real
--     product surface and stays working
--   • a migration or the dashboard — `auth.role()` is null there
--
-- Note the trigger fires on the column *changing*. A landlord saving any other
-- field on a featured listing is untouched, which matters because the edit
-- forms round-trip whole rows.

create or replace function public.guard_is_featured()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed_role text := auth.role();
begin
  if new.is_featured is distinct from old.is_featured then
    -- Null covers SQL run as the table owner: migrations, the SQL editor, a
    -- psql session. Those are already trusted with far more than this flag.
    if claimed_role is null or claimed_role = 'service_role' then
      return new;
    end if;

    if exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    ) then
      return new;
    end if;

    raise exception
      'is_featured is set by Featured Boost or an admin, not by a listing edit'
      using errcode = '42501';
  end if;

  return new;
end
$$;

comment on function public.guard_is_featured() is
  'Rejects a change to properties.is_featured from anyone but the service role or an admin. The home-page slot is sold ($4.99 Featured Boost), so the flag cannot be self-granted by a landlord through the column-blind owner UPDATE policy.';

drop trigger if exists guard_is_featured on public.properties;
create trigger guard_is_featured
  before update of is_featured on public.properties
  for each row
  execute function public.guard_is_featured();
