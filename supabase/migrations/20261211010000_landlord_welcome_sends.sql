-- The welcome letter: one row per landlord per campaign, so it sends once.
--
-- This is a one-off broadcast, not a sequence, which makes the failure mode
-- different from `landlord_activation_sends`. A sequence that breaks half way
-- resumes at the next step; a broadcast that breaks half way gets re-run by a
-- human, and without a claim table that re-run mails the first half of the list
-- a second time. Of all the ways to introduce yourself to a landlord, twice in
-- ten minutes is among the worse ones.
--
-- Keyed on (landlord_id, campaign) rather than landlord_id alone: the campaign
-- names the offer version, so when there is a genuinely new offer to announce
-- it can go out without dropping the record of this one. It is not a loophole
-- for sending the same letter again — a new campaign means new copy.
--
-- Written only by the send route under the service role. No RLS policies are
-- defined, which denies anon and authenticated by default. That is deliberate:
-- the row records who we marketed to and when, and no logged-in client has any
-- business reading or writing that. The grants below exist because Supabase
-- stopped auto-granting on 30 Oct 2026 and an ungranted table answers
-- `permission denied` however its RLS reads — the service role still needs the
-- grant to reach it at all.

create table if not exists public.landlord_welcome_sends (
  id            uuid        primary key default gen_random_uuid(),
  landlord_id   uuid        not null references auth.users (id) on delete cascade,
  -- Which offer this letter carried, e.g. 'founding50_v1'. Versioned so a later
  -- campaign is a different row rather than an overwrite of this one.
  campaign      text        not null,
  -- The address it actually went to, lowercased. Kept beside the id because a
  -- person can hold several landlord accounts on different addresses, and the
  -- send route de-duplicates by human; this is how that decision is audited
  -- afterwards.
  email         text        not null,
  subject       text,
  -- The promotion code quoted in the body. If somebody later asks what they
  -- were promised, the answer is a column rather than a guess.
  offer_code    text,
  sent_at       timestamptz not null default now(),

  -- The claim. Two concurrent runs cannot both send the same campaign to the
  -- same landlord: the loser gets a unique violation and skips.
  constraint landlord_welcome_sends_once unique (landlord_id, campaign)
);

comment on table public.landlord_welcome_sends is
  'One row per landlord welcome letter sent. The unique (landlord_id, campaign) constraint is what makes the broadcast send-once across re-runs.';
comment on column public.landlord_welcome_sends.campaign is
  'The offer version this letter carried. A new campaign means new copy, not a licence to resend the same letter.';
comment on column public.landlord_welcome_sends.email is
  'Lowercased recipient. Recorded because the send route de-duplicates by person across multiple landlord accounts.';

create index if not exists landlord_welcome_sends_sent_idx
  on public.landlord_welcome_sends (sent_at desc);

alter table public.landlord_welcome_sends enable row level security;

-- Required since Supabase stopped auto-granting on public tables. RLS stays on
-- with no policies, so anon and authenticated are still denied every row — the
-- grant only makes the table reachable for the service role, which bypasses RLS.
grant all on public.landlord_welcome_sends to anon, authenticated, service_role;
