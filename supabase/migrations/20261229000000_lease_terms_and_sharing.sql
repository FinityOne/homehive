-- What a renter is actually signing up for: when it starts, when it ends, how
-- long it runs, and how much of the place is theirs.
--
-- Three of those four facts had nowhere to live. The public form at
-- /list-your-place has been collecting `lease_length` and `room_share` since
-- it shipped and `publishDraftForOwner` dropped both on the floor, because
-- `properties` had no column to put them in. The landlord wizard asked for a
-- sublease end date and never asked when it *starts*. So 30 of 42 listings are
-- subleases or takeovers, 10 of those say when they end and nothing says how
-- long they run.
--
-- ── ONE START DATE, NOT TWO ──────────────────────────────────────────────────
-- `available_from` and `sublease_start_date` were the same fact under two
-- names, which is how 12 listings ended up with a start date that no public
-- surface read: `HomesPageClient` and the listing page read the sublease pair,
-- everything else reads `available_from`. They are consolidated here into
-- `available_from` — the move-in date is the start of the term for a sublease
-- exactly as it is for a lease — and the 12 orphaned dates are recovered on
-- the way through. `sublease_end_date` becomes `lease_end_date`: it was never
-- sublease-specific, a fixed-term standard rental ends on a date too.
--
-- The rename is safe: no view, function or trigger in this database reads
-- either column (checked), and every application reference moves in the same
-- commit. `npm run verify:lease-terms` fails if an old name comes back.

-- ── 1. Recover the orphaned start dates ──────────────────────────────────────
-- Only where `available_from` is silent, so a landlord's own move-in date
-- always wins over the one the sublease form wrote.
update public.properties
   set available_from = sublease_start_date
 where available_from is null
   and sublease_start_date is not null;

-- ── 2. One start, one end ────────────────────────────────────────────────────
alter table public.properties
  drop column if exists sublease_start_date;

alter table public.properties
  rename column sublease_end_date to lease_end_date;

comment on column public.properties.available_from is
  'When a renter can move in — the start of the term, for every listing type. Required for a sublease or lease takeover (enforced in app code: src/lib/leaseTerms.ts).';

comment on column public.properties.lease_end_date is
  'When the term ends. Required for a sublease or lease takeover. NULL on an open-ended listing, which should name a lease_term instead.';

-- ── 3. How long it runs ──────────────────────────────────────────────────────
-- The same seven values the public form already offers (LEASE_LENGTHS in
-- src/lib/listingDrafts.ts), so a draft round-trips into a property without
-- the words changing on the way.
alter table public.properties
  add column if not exists lease_term text;

alter table public.properties
  drop constraint if exists properties_lease_term_valid;

alter table public.properties
  add constraint properties_lease_term_valid
  check (lease_term is null or lease_term in (
    'academic_year', 'twelve_months', 'six_months', 'summer_only',
    'semester', 'month_to_month', 'flexible'
  ));

comment on column public.properties.lease_term is
  'Named length of the term: academic_year | twelve_months | six_months | summer_only | semester | month_to_month | flexible. NULL = not stated. Labels come from src/lib/leaseTerms.ts and nowhere else.';

-- ── 4. How much of the place is theirs ───────────────────────────────────────
-- Mirrors ROOM_SHARES on the public form. This is NOT the bedroom count:
-- `beds` is how many bedrooms the place has and `available` is how many of
-- them are on offer, which together say "1 of 4". This column answers the
-- different question of whether the one they get has a door of its own.
alter table public.properties
  add column if not exists room_share text;

alter table public.properties
  drop constraint if exists properties_room_share_valid;

alter table public.properties
  add constraint properties_room_share_valid
  check (room_share is null or room_share in ('private_room', 'shared_room', 'entire_place'));

comment on column public.properties.room_share is
  'What the renter gets: private_room | shared_room | entire_place. NULL = not stated. Distinct from beds/available, which say how many of the bedrooms are on offer.';

-- A whole-home listing goes to one person or one group by definition, so this
-- is a restatement of `rental_mode`, not a guess. By-room listings are left
-- NULL: private versus shared is exactly what we do not know about them.
update public.properties
   set room_share = 'entire_place'
 where room_share is null
   and rental_mode = 'whole_home';

-- No grant needed: `properties` already carries its grants, and new columns
-- inherit the table's privileges.
