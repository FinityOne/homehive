-- Automatic housing-request follow-ups: the send log that makes them send once.
--
-- Two days after a student tells us what they are looking for at `/looking`,
-- we email them once. That email is not transactional — nothing the recipient
-- just did triggers it — so it carries the same two obligations every
-- non-transactional send in this app carries: a way out, and a guarantee it
-- cannot arrive twice.
--
--   • The way out is `email_opt_outs`, already built for the landlord
--     activation sequence. This migration adds no table for it on purpose: the
--     category column is free text, so `housing_request_followup` needs nothing
--     but the app checking for it and the unsubscribe route allowing it.
--     Reusing one opt-out list means an address that has told us to stop is
--     stopped everywhere non-transactional, not just in the campaign it
--     clicked from.
--
--   • The guarantee is this table. One row per (request, kind) with a unique
--     constraint, so the claim is the database's decision and not the cron's.
--     A run that dies half way through re-sends nothing when it is retried,
--     and two overlapping runs cannot both mail the same student.
--
-- `kind` is which honest moment the follow-up spoke to, not a step number.
-- There is no sequence: a request hears from us at most once per kind, ever.
--
--   'new_matches'      — a listing that fits went live since they asked, and
--                        was not among the matches we showed them on the day.
--                        The confirmation email promises exactly this.
--   'explore'          — nothing new, but places that fit are still live. One
--                        nudge back to them.
--   'roommate_profile' — they wanted a person, not a place, and never built
--                        the roommate profile we pointed them at. The matcher
--                        returns no listings for these requests at any score,
--                        so this is the only thing worth saying.
--
-- Deliberately not a kind: "we still have nothing for you". A request that
-- matched nothing then and matches nothing now is a real and valuable row — it
-- names inventory we do not have — but the student cannot fix that, and an
-- email whose whole content is that nothing happened is how a sending domain
-- gets ignored. Those stay the admin's, via the Unmet Demand mail.

create table if not exists public.housing_request_followup_sends (
  id          uuid        primary key default gen_random_uuid(),
  request_id  uuid        not null
                references public.housing_requests (id) on delete cascade,
  kind        text        not null,
  -- Stored lowercased, because the per-address cooldown and the opt-out list
  -- both compare addresses case-insensitively and a mixed-case duplicate would
  -- defeat both.
  email       text        not null,
  subject     text,
  -- How many listings the email actually showed, and how many of those were
  -- new since they asked. Kept because it is the only record of what the
  -- student was sent: the matcher re-runs against live inventory, so the same
  -- query tomorrow does not reproduce today's email.
  match_count     int     not null default 0,
  new_match_count int     not null default 0,
  sent_at     timestamptz not null default now(),
  constraint housing_request_followup_sends_kind_check
    check (kind in ('new_matches', 'explore', 'roommate_profile')),
  -- The claim. This single line is what makes the feature safe to re-run.
  constraint housing_request_followup_sends_once
    unique (request_id, kind)
);

comment on table public.housing_request_followup_sends is
  'One row per automatic housing-request follow-up sent. The unique (request_id, kind) constraint is what makes each follow-up send once.';
comment on column public.housing_request_followup_sends.kind is
  'Which honest moment the email spoke to: new_matches, explore, or roommate_profile. Not a sequence step.';
comment on column public.housing_request_followup_sends.new_match_count is
  'Listings shown that were not in housing_requests.matched_slugs at submit time. The basis of the new_matches email.';

-- The cooldown lookup: "has this address heard from us lately?", asked once per
-- run for every candidate address. Lowercased to match how the column is
-- written, so the index is actually usable by that query.
create index if not exists housing_request_followup_sends_email_idx
  on public.housing_request_followup_sends (lower(email), sent_at desc);

-- And the per-request lookup, for the claim check and for reading a request's
-- history on the admin screen.
create index if not exists housing_request_followup_sends_request_idx
  on public.housing_request_followup_sends (request_id, sent_at desc);

alter table public.housing_request_followup_sends enable row level security;

-- Written and read only by the cron route under the service role, so that is
-- the only grant. RLS is on with no policies, which denies anon and
-- authenticated regardless — but the grant is the real gate, since PostgREST
-- refuses an ungranted table before RLS is ever consulted. Stated explicitly
-- rather than left to default privileges, as every table in this schema must.
--
-- Note the second half: this schema still carries the pre-30-Oct-2026 default
-- ACL, which hands `anon` everything at creation time, and a later GRANT
-- cannot take away what an earlier one gave. So the narrowing has to be an
-- explicit REVOKE — the same trap `housing_requests` itself fell into. Verify
-- the live ACL after this runs rather than trusting the grant written here.
grant all on public.housing_request_followup_sends to service_role;
revoke all on public.housing_request_followup_sends from anon, authenticated;
