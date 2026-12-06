-- The demand side of the marketplace, which this platform never recorded.
--
-- Everything so far starts from a listing: a student finds a property page and
-- sends an inquiry, which becomes a `lead`. That only works when the right
-- place is already live. The students who look and leave — the ones who want a
-- private room under $800 walkable to campus, or to take over someone's spring
-- lease — left no trace at all, and they are exactly the audience landlords ask
-- us about. On Facebook Marketplace they post "ASU student looking for…" into a
-- group and hope. This table is that post, structured.
--
-- A housing request is NOT a lead:
--   • A lead is attached to one property and is the landlord's to work.
--   • A request is attached to no property. It is the platform's: it says what
--     inventory we are missing, it is matched against listings as they appear,
--     and it is read by an admin, not a landlord.
-- Keeping them apart means `leads` keeps meaning "someone asked about this
-- listing", which every funnel, follow-up cron and landlord screen depends on.
--
-- Submitted by logged-out visitors, so this is an anon-insert table and nothing
-- but the server reads it back (see the grants at the bottom).

create table if not exists public.housing_requests (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  -- ── WHAT THEY WANT ────────────────────────────────────────────────────────
  -- The headline choice, and the one that decides which listings can ever
  -- match. Text + check rather than an enum: adding a request shape should be
  -- a one-line migration, and an enum value cannot be dropped once shipped.
  request_type text not null check (request_type in (
    'room',             -- a room in a place that already has people in it
    'whole_place',      -- a whole apartment/house, alone or with their own group
    'lease_takeover',   -- take over someone's existing lease (transfer)
    'sublease',         -- short-term — a semester, a summer
    'roommate'          -- they have (or will have) a place and need a person
  )),

  -- Private vs shared is the single most-asked question in these posts and the
  -- one most often left out of a listing, so it is its own column.
  space_type text check (space_type in (
    'private_room', 'shared_room', 'entire_place', 'studio', 'any'
  )),

  -- ── MONEY ─────────────────────────────────────────────────────────────────
  -- Whole dollars per month, matching `properties.price`. Max may be null for
  -- an open-ended top end ("$1,100+").
  budget_min int check (budget_min is null or budget_min >= 0),
  budget_max int check (budget_max is null or budget_max >= 0),
  -- Whether that budget is meant to cover utilities. A $900 ceiling means two
  -- different things depending on the answer, and matching has to know which.
  budget_includes_utilities boolean,

  -- ── TIMING ────────────────────────────────────────────────────────────────
  move_in_from   date,
  move_in_flexible boolean not null default false,
  -- Null for an open-ended stay; set for a sublease or takeover with an end.
  move_out_by    date,
  lease_length text check (lease_length in (
    'academic_year',   -- Aug → May, the default student shape
    'twelve_months',
    'six_months',
    'summer_only',
    'month_to_month',
    'flexible'
  )),

  -- ── WHERE ─────────────────────────────────────────────────────────────────
  -- How far from campus they will actually go, as a commute rather than miles:
  -- "15 minutes by bike" is how a student thinks, and `properties.asu_distance`
  -- (miles) converts into it. See commuteMinutes() in src/lib/housingMatch.ts.
  commute_mode text check (commute_mode in ('walk', 'bike', 'transit', 'drive', 'any')),
  max_commute_minutes int check (max_commute_minutes is null or max_commute_minutes > 0),
  -- Free-form neighbourhood preferences, chosen from chips on the form.
  areas text[] not null default '{}',

  -- ── LOGISTICS ─────────────────────────────────────────────────────────────
  -- How many people need housing, including the person filling the form. Drives
  -- the beds comparison for a whole-place request.
  occupants int not null default 1 check (occupants between 1 and 12),
  -- Willing to live with people they have not met. A "no" makes every shared
  -- room and most by-room listings a non-match however well the price fits.
  open_to_strangers boolean,
  has_pets      boolean not null default false,
  pet_details   text,
  parking       text check (parking in ('not_needed', 'street_ok', 'required')),
  furnished     text check (furnished in ('furnished', 'unfurnished', 'either')),
  laundry       text check (laundry in ('in_unit', 'on_site', 'either')),
  -- Who they are comfortable living with. Mirrors roommate_profiles so the two
  -- can be compared without a translation table.
  gender_preference text,
  -- Nice-to-haves, chosen from chips. Matched loosely against property_tags —
  -- a miss here lowers a score, it never rules a listing out.
  must_haves text[] not null default '{}',

  -- ── WHO ───────────────────────────────────────────────────────────────────
  first_name text not null,
  last_name  text,
  email      text not null,
  phone      text,
  preferred_contact text check (preferred_contact in ('email', 'text', 'call')),
  school     text,
  -- Free text: "Junior", "Grad student", "Spring 2027". Students answer this
  -- a dozen different ways and none of them is wrong.
  student_year text,
  notes      text,

  -- ── OPERATIONS (admin-owned) ──────────────────────────────────────────────
  status text not null default 'new' check (status in (
    'new', 'reviewing', 'matched', 'housed', 'closed'
  )),
  admin_note text,
  -- How many live listings scored as a match at submit time. Zero is the
  -- interesting value: it is a named gap in the inventory, which is the whole
  -- reason for collecting these.
  match_count int not null default 0,
  -- The slugs we showed them, newest-first by score, so an admin sees exactly
  -- what the student saw rather than re-running a since-changed match.
  matched_slugs text[] not null default '{}',
  confirmation_sent_at timestamptz,

  -- ── ATTRIBUTION ───────────────────────────────────────────────────────────
  -- Same identity columns as property_page_views / listing_events, so a request
  -- stitches into the same visitor journey as the browsing that preceded it.
  anonymous_id text,
  session_id   text,
  utm_source   text,
  referrer     text
);

-- The admin list is always "newest first", optionally filtered to one status.
create index if not exists housing_requests_created_idx
  on public.housing_requests (created_at desc);

create index if not exists housing_requests_status_created_idx
  on public.housing_requests (status, created_at desc);

-- "Has this person already asked?" on submit, and dedup in the admin list.
create index if not exists housing_requests_email_idx
  on public.housing_requests (lower(email));

create index if not exists housing_requests_anon_idx
  on public.housing_requests (anonymous_id)
  where anonymous_id is not null;

create or replace function public.touch_housing_request()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists housing_requests_touch on public.housing_requests;
create trigger housing_requests_touch
  before update on public.housing_requests
  for each row execute function public.touch_housing_request();

alter table public.housing_requests enable row level security;

-- A logged-out student must be able to file one. Nobody may read them back
-- through the Data API: these rows carry a name, an email, a phone number and
-- a budget, and the only legitimate reader is the admin console, which goes
-- through a service-role route that checks `profiles.role = 'admin'` first.
drop policy if exists "Public can file a housing request" on public.housing_requests;
create policy "Public can file a housing request"
  on public.housing_requests for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Service role manages housing requests" on public.housing_requests;
create policy "Service role manages housing requests"
  on public.housing_requests for all
  to service_role
  using (true) with check (true);

-- Grants, in the same migration that creates the table (see CLAUDE.md).
-- Deliberately narrower than `all to anon, authenticated, service_role`:
-- `insert` is the only thing a browser does here, and a visitor who could
-- `select` would be reading every other student's contact details and budget.
--
-- NOTE: on a project whose `public` schema still carries the pre-30-Oct-2026
-- default ACL, this `grant` does NOT achieve that narrowing on its own — the
-- table is handed `all` to anon and authenticated at creation, and a later
-- grant cannot take away what an earlier one gave. The explicit REVOKE lives
-- in 20261205010000_housing_requests_tighten_grants.sql; read the two
-- together.
grant insert on public.housing_requests to anon, authenticated;
grant all    on public.housing_requests to service_role;
