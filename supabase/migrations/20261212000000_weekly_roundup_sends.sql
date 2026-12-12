-- The weekly roundup: the send log that makes it send once a week, not twice.
--
-- Every Wednesday one email goes to two audiences who are *not* in a tenancy:
--
--   • 'renter'   — students who told us what they're looking for at `/looking`,
--                  or who inquired on a listing, and have not signed anything.
--                  The email's job is to show them what went live this week.
--   • 'landlord' — people with a landlord account and no active plan, so their
--                  properties are invisible on the public site. The email's job
--                  is to show them the demand that went to the handful of
--                  places that *are* live.
--
-- Non-transactional mail, so the same two obligations as every other campaign
-- in this app: a way out, and a guarantee it cannot arrive twice.
--
--   • The way out is `email_opt_outs` under the category `weekly_roundup`,
--     reusing the infrastructure the landlord activation sequence built. No
--     table is added for it: the category column is free text, so this needs
--     nothing but the cron checking the list and the unsubscribe route
--     allowing the category. One opt-out list means an address that has told us
--     to stop is stopped across every non-transactional send, not just the
--     campaign it clicked from.
--
--   • The guarantee is this table, and specifically `week_start`.
--
-- ── Why the claim is keyed on a week, not a step ─────────────────────────────
--
-- The other campaigns in this app are finite sequences, so their claim is
-- unique (entity, kind) and the database refuses a second send for all time.
-- This one recurs, so there is no such key — the same address is *meant* to
-- hear from us again in seven days.
--
-- `week_start` is the Monday of the send's week, computed in America/Phoenix
-- (the timezone every date in this app is judged in — see `billingToday`). It
-- makes the week itself the thing being claimed, so:
--
--   • a retry after a partial failure re-sends nothing,
--   • two overlapping runs cannot both mail the same person,
--   • a manual run on Thursday after the Wednesday cron already fired does
--     nothing, because it falls in the same week,
--   • and the row count per address is also the send count, which is what the
--     per-audience ceiling in `weeklyRoundup.ts` counts.
--
-- Deliberately keyed on the address rather than a profile or request id. One
-- person can be a lead *and* a housing request; keying on the address is what
-- makes them get one email rather than two.

create table if not exists public.weekly_roundup_sends (
  id          uuid        primary key default gen_random_uuid(),
  -- Which conversation this was. Not a step: the audience decides the whole
  -- shape of the email, and a person can legitimately move between them.
  audience    text        not null,
  -- Stored lowercased. The claim, the opt-out list and the per-address
  -- ceiling all compare addresses case-insensitively, and a mixed-case
  -- duplicate would defeat all three.
  email       text        not null,
  -- Monday of the send's week, in America/Phoenix. See the note above.
  week_start  date        not null,
  subject     text,
  -- What the email actually said, kept because it cannot be reconstructed:
  -- "new this week" is relative to the send date and the live set moves.
  listing_count   int     not null default 0,
  match_count     int     not null default 0,
  sent_at     timestamptz not null default now(),
  constraint weekly_roundup_sends_audience_check
    check (audience in ('renter', 'landlord')),
  -- The claim. This single line is what makes the feature safe to re-run.
  constraint weekly_roundup_sends_once_per_week
    unique (email, week_start)
);

comment on table public.weekly_roundup_sends is
  'One row per weekly roundup sent. The unique (email, week_start) constraint is what makes it send once a week; the row count per address is also that address''s send count, which the per-audience ceiling counts.';
comment on column public.weekly_roundup_sends.week_start is
  'Monday of the send week in America/Phoenix. The unit of the claim — not the send timestamp, which is sent_at.';
comment on column public.weekly_roundup_sends.audience is
  'renter (student not in a lease) or landlord (account with no active plan). Not a sequence step.';

-- The two questions asked once per candidate per run: "has this address heard
-- from us this week?" and "how many of these has it had in total?". Both are
-- answered by this index.
create index if not exists weekly_roundup_sends_email_idx
  on public.weekly_roundup_sends (email, week_start desc);

-- And the per-run report, for reading a week's sends back.
create index if not exists weekly_roundup_sends_week_idx
  on public.weekly_roundup_sends (week_start desc, audience);

alter table public.weekly_roundup_sends enable row level security;

-- Written and read only by the cron route under the service role, so that is
-- the only grant. RLS is on with no policies, which denies anon and
-- authenticated regardless — but the grant is the real gate, since PostgREST
-- refuses an ungranted table before RLS is ever consulted. Stated explicitly
-- rather than left to default privileges, as every table in this schema must.
--
-- Note the second half: this schema still carries the pre-30-Oct-2026 default
-- ACL, which hands `anon` everything at creation time, and a later GRANT
-- cannot take away what an earlier one gave. So the narrowing has to be an
-- explicit REVOKE. Verify the live ACL after this runs rather than trusting
-- the grant written here.
grant all on public.weekly_roundup_sends to service_role;
revoke all on public.weekly_roundup_sends from anon, authenticated;
