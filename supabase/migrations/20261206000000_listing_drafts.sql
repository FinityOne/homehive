-- The supply side of the logged-out marketplace: a listing someone wrote
-- before they had an account.
--
-- `/looking` (20261205000000_housing_requests.sql) made the demand side free to
-- enter: a student says what they want without logging in, and the platform
-- learns what inventory it is missing. This is the mirror image. Today the only
-- way to put a place on HomeHive is /landlord/listings/new, which sits behind a
-- login behind a signup behind a role choice — three walls before anybody has
-- seen the form. The person on the other side of those walls is very often not
-- a landlord at all: she is an ASU junior leaving for a co-op in January who
-- would have posted "SUBLEASE: my room in a 4bd, $650, Feb–Aug, utilities
-- included" into a Facebook group in ninety seconds.
--
-- A listing draft is that post, structured, and it is NOT a property:
--   • A `properties` row is owned by a user, is published, is seen by students,
--     and counts against a landlord's plan limit.
--   • A draft is owned by nobody. It is a capability held by whoever has its
--     `claim_token` — the person who wrote it, via the link in their email.
--     Nothing public ever renders it, no plan is consumed by it, and it is
--     visible to students only after it has been claimed and turned into a
--     real property row by a signed-in account on a paid plan.
-- Keeping them apart is what lets the form be free and honest: "we saved it,
-- it is not live, here is what publishing costs".
--
-- Submitted by logged-out visitors, so this is an anon-insert table and nothing
-- but the server ever reads it back. See the grants at the bottom.

create table if not exists public.listing_drafts (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  -- ── THE CAPABILITY ────────────────────────────────────────────────────────
  -- The only key to this row. It travels in the confirmation email and in the
  -- `next=` of the signup flow, which is how a draft written before signup
  -- finds its way to the account created after it. 32 hex chars from
  -- gen_random_bytes, same shape as properties.claim_token and the renewal
  -- tokens — unguessable, and safe in a URL.
  claim_token text not null unique default encode(gen_random_bytes(16), 'hex'),

  -- ── WHAT THEY ARE POSTING ─────────────────────────────────────────────────
  -- The headline choice, and the one that decides every later question. Text +
  -- check rather than an enum: adding a shape should be a one-line migration,
  -- and an enum value cannot be dropped once shipped.
  --
  -- Three of these five are student posts, not landlord posts, and that is the
  -- point. `properties.listing_type` only knows three values; the mapping from
  -- these five to those three lives in src/lib/listingDrafts.ts, because the
  -- difference between "my own room" and "rooms in a place I own" is a
  -- difference in who is posting, not in what the listing is.
  post_kind text not null check (post_kind in (
    'sublease',          -- current tenant, keeping the lease, covering a term
    'lease_takeover',    -- current tenant, handing the lease over for good
    'room_in_my_place',  -- lives there, renting their own room / a spare one
    'rooms_i_rent_out',  -- owns or manages it, rents bedrooms individually
    'whole_place'        -- owns or manages it, rents the unit as one
  )),

  -- Whether the poster is on the lease as a tenant or owns the place. Drives
  -- the copy, the questions asked, and whether we talk about their landlord's
  -- approval at all.
  posted_as text not null default 'student' check (posted_as in ('student', 'owner', 'manager')),

  -- ── THE SPACE ─────────────────────────────────────────────────────────────
  place_type text check (place_type in ('room_in_house', 'apartment', 'condo', 'studio')),

  -- THE TWO NUMBERS THAT MUST NOT BE CONFLATED.
  --
  -- `total_bedrooms` is how big the whole place is. `bedrooms_offered` is how
  -- much of it is for rent. A 4-bedroom house with one room going is
  -- (4, 1) — and the existing landlord wizard could not say that for a
  -- sublease at all: it asked "rooms you're subleasing" and left `beds`
  -- unset, so every single-room sublease landed in the database as a
  -- one-bedroom home. That is the field a student reads first and the one
  -- most likely to make them drive across town for the wrong house.
  --
  -- On the property row they land on different columns (`beds` and
  -- `available`), which is why both are asked here rather than derived.
  total_bedrooms   int check (total_bedrooms is null or total_bedrooms between 0 and 20),
  bedrooms_offered int check (bedrooms_offered is null or bedrooms_offered between 0 and 20),
  bathrooms        numeric(3,1) check (bathrooms is null or bathrooms between 0 and 20),
  sqft             text,

  -- Private vs shared is the first thing asked in every Facebook post and the
  -- thing listings leave out most often, so it is its own column rather than a
  -- tag. Null for a whole-place post, where it means nothing.
  room_share text check (room_share in ('private_room', 'shared_room', 'entire_place')),
  -- A private bathroom is the single most-quoted amenity in student rooms.
  private_bathroom boolean,
  furnished text check (furnished in ('furnished', 'partly_furnished', 'unfurnished')),

  -- Who is already living there and stays after the new person moves in. For a
  -- room post this is most of the decision, and "2 girls, both nursing
  -- students, pretty quiet" is the sentence that gets a reply — so there is a
  -- free-text field for it and not just a count.
  roommates_staying int check (roommates_staying is null or roommates_staying between 0 and 20),
  roommate_blurb    text,
  gender_preference text check (gender_preference in ('any', 'female', 'male', 'same_as_me')),

  -- ── WHERE ─────────────────────────────────────────────────────────────────
  -- A street address is what the listing needs; a cross-street or a complex
  -- name is what a student will type, so neither is required at this stage and
  -- the draft keeps whatever it was given. The claim step is where the real
  -- address becomes mandatory, because by then they have an account.
  address      text,
  complex_name text,
  -- Distance in miles, matching `properties.asu_distance`. Most posters do not
  -- know it, so the form asks for a commute and converts — see
  -- src/lib/listingDrafts.ts.
  asu_distance numeric(4,1) check (asu_distance is null or asu_distance >= 0),
  commute_mode text check (commute_mode in ('walk', 'bike', 'transit', 'drive')),
  commute_minutes int check (commute_minutes is null or commute_minutes > 0),

  -- ── MONEY ─────────────────────────────────────────────────────────────────
  -- Whole dollars per month, matching `properties.price`. For a by-room post
  -- this is the price of ONE room, which is what the poster quotes and what
  -- the public card has to show — see priceForProperty() in listingDrafts.ts.
  rent             int check (rent is null or rent >= 0),
  -- "or best offer" is on half the posts this form is replacing. Suppressing
  -- it does not make the price firmer, it just moves the negotiation to the
  -- first message.
  rent_negotiable  boolean not null default false,
  utilities_included boolean not null default false,
  utilities_estimate int check (utilities_estimate is null or utilities_estimate >= 0),
  security_deposit   int check (security_deposit is null or security_deposit >= 0),
  -- What the poster will knock off or cover to get it filled: "I'll cover
  -- January", "$200 off first month". Real, common, and the reason a sublease
  -- that has sat for three weeks finally moves.
  concession text,

  -- ── TIMING ────────────────────────────────────────────────────────────────
  available_from date,
  -- When the term being offered ends. Required in the form for a sublease —
  -- a sublease with no end date is the single most common unanswerable post —
  -- and null for an open-ended standard lease.
  term_end       date,
  date_flexible  boolean not null default false,
  lease_length text check (lease_length in (
    'academic_year', 'twelve_months', 'six_months', 'summer_only',
    'semester', 'month_to_month', 'flexible'
  )),

  -- ── THE REST OF THE POST ──────────────────────────────────────────────────
  title       text,
  description text,
  -- Why they are leaving: study abroad, graduating, internship, transferring.
  -- Students volunteer this unprompted because it answers "what is wrong with
  -- it", which is the question behind every cheap sublease.
  reason text,
  -- Chips. Matched loosely against property_tags on claim; a miss never rules
  -- anything out.
  amenities text[] not null default '{}',
  pets_allowed text check (pets_allowed in ('yes', 'no', 'ask')),
  -- Does the building's landlord have to sign off on a sublet? A "no idea" is
  -- a real answer and the most useful one to collect, because it tells the
  -- poster what to go and find out.
  landlord_approval text check (landlord_approval in ('have_it', 'not_needed', 'not_yet', 'unsure')),
  photo_count int not null default 0 check (photo_count >= 0),

  -- ── WHO WROTE IT ──────────────────────────────────────────────────────────
  first_name text not null,
  last_name  text,
  email      text not null,
  phone      text,
  preferred_contact text check (preferred_contact in ('email', 'text', 'call')),
  school     text,

  -- ── LIFECYCLE ─────────────────────────────────────────────────────────────
  -- A draft is one of three things and never two at once:
  --   draft     — written, saved, nobody has claimed it.
  --   claimed   — an account took ownership; `property_id` is that listing.
  --   abandoned — admin-set, for drafts that will never be claimed.
  status text not null default 'draft' check (status in ('draft', 'claimed', 'abandoned')),
  -- The plan the poster picked on the payment screen, before paying. A
  -- preference, never an entitlement: what they actually have is a
  -- `landlord_plans` row, and only Stripe's webhook writes that.
  intended_plan text check (intended_plan in ('starter', 'growth', 'unlimited')),
  claimed_by  uuid references auth.users (id) on delete set null,
  claimed_at  timestamptz,
  -- Set once the draft becomes a listing. The FK is `on delete set null` so
  -- deleting a listing does not delete the record of where it came from.
  property_id uuid references public.properties (id) on delete set null,
  confirmation_sent_at timestamptz,
  admin_note text,

  -- ── ATTRIBUTION ───────────────────────────────────────────────────────────
  -- Same identity columns as housing_requests / property_page_views, so a
  -- draft stitches into the same visitor journey as the browsing before it.
  anonymous_id text,
  session_id   text,
  utm_source   text,
  referrer     text,

  -- A claimed draft has to say who claimed it and what it became. Enforced
  -- here rather than trusted to the route, because a claimed draft with no
  -- property is an orphan nothing will ever go looking for.
  constraint listing_drafts_claim_complete check (
    status <> 'claimed'
    or (claimed_by is not null and claimed_at is not null and property_id is not null)
  )
);

-- The admin list is "newest first", optionally filtered to one status.
create index if not exists listing_drafts_created_idx
  on public.listing_drafts (created_at desc);

create index if not exists listing_drafts_status_created_idx
  on public.listing_drafts (status, created_at desc);

-- The claim path looks a draft up by nothing but its token.
create index if not exists listing_drafts_token_idx
  on public.listing_drafts (claim_token);

-- "Did this person already start one?" on submit, and dedup in the admin list.
create index if not exists listing_drafts_email_idx
  on public.listing_drafts (lower(email));

create index if not exists listing_drafts_anon_idx
  on public.listing_drafts (anonymous_id)
  where anonymous_id is not null;

create or replace function public.touch_listing_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists listing_drafts_touch on public.listing_drafts;
create trigger listing_drafts_touch
  before update on public.listing_drafts
  for each row execute function public.touch_listing_draft();

alter table public.listing_drafts enable row level security;

-- A logged-out poster must be able to file one. Nobody may read one back
-- through the Data API: a draft carries a name, an email, a phone number and
-- an address, and reading a draft by token is reading somebody's contact
-- details. Both legitimate readers — the resume/claim routes and the admin
-- console — go through service-role routes.
drop policy if exists "Public can start a listing draft" on public.listing_drafts;
create policy "Public can start a listing draft"
  on public.listing_drafts for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Service role manages listing drafts" on public.listing_drafts;
create policy "Service role manages listing drafts"
  on public.listing_drafts for all
  to service_role
  using (true) with check (true);

-- ── GRANTS ───────────────────────────────────────────────────────────────────
-- In the same migration that creates the table (see CLAUDE.md), and
-- deliberately narrower than `all to anon, authenticated, service_role`:
-- `insert` is the only thing a browser does here.
--
-- The REVOKE is not belt-and-braces. On a project whose `public` schema still
-- carries the pre-30-Oct-2026 default ACL, a new table is handed `all` to
-- `anon` and `authenticated` the moment it is created, and a later `grant`
-- cannot take away what an earlier one gave — which is how
-- 20261205010000_housing_requests_tighten_grants.sql came to exist as a second
-- migration. Doing it in one file here means the privileges match the policies
-- from the first second the table is alive.
--
-- `npm run verify:grants` reports this narrowing rather than failing it.
revoke all on public.listing_drafts from anon;
grant insert on public.listing_drafts to anon;

revoke all on public.listing_drafts from authenticated;
grant insert on public.listing_drafts to authenticated;

grant all on public.listing_drafts to service_role;
