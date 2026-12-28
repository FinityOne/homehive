-- Where visitors are, and how well we know it.
--
-- Before this, `site_visits` carried three geo columns — ip_city, ip_region,
-- ip_country — filled from Vercel's edge headers. That answers "roughly what
-- metro" and nothing else: no coordinate to plot, no way to tell a student
-- walking past campus from one browsing from their parents' house in Chicago,
-- and no record of whether we ever asked.
--
-- Three things are added here.
--
-- 1. **A second, better source of truth.** The browser's Geolocation API, with
--    the visitor's permission, gives a real coordinate with a stated accuracy.
--    It lives in its own columns (`geo_*`) rather than overwriting the IP's
--    guess, because the two are different claims of different quality and a
--    reader must always be able to tell which one they are looking at. The
--    resolution rule — precise when consented, else approximate, else unknown —
--    lives in `src/lib/visitorGeography.ts` and is derived, never stored.
--
-- 2. **The answer to the question, including "no".** `geo_consent` records
--    what the browser said at the time of the hit: granted, denied, dismissed,
--    unsupported, or never asked. A consent rate cannot be computed from the
--    rows that said yes.
--
-- 3. **Signals that need no permission at all.** `browser_timezone` and
--    `browser_locale` come free with every hit and are the single best
--    out-of-state indicator we have: a visitor reading in America/Chicago is
--    not in Tempe, whatever their IP says about their VPN exit node.
--
-- Precise coordinates are personal data. They are readable by the service role
-- only (RLS below), they are never rendered at full precision — the admin map
-- rounds every point to ~110m before it draws it — and they exist only for
-- visitors who were asked and said yes.

-- ── site_visits: per-hit geography ──────────────────────────────────────────

alter table public.site_visits
  -- Vercel's edge headers. Free, present on every production request, and
  -- approximate: a city-level guess from the IP, which a VPN or a campus
  -- network can place a continent away from the person.
  add column if not exists ip_latitude      double precision,
  add column if not exists ip_longitude     double precision,
  add column if not exists ip_postal        text,
  add column if not exists ip_timezone      text,
  add column if not exists ip_continent     text,

  -- The browser's own answer, only ever present with permission.
  add column if not exists geo_lat          double precision,
  add column if not exists geo_lng          double precision,
  -- Metres. The browser's own stated radius: ~20m from GPS, ~3km from a
  -- coarse wifi lookup. A coordinate without this is not interpretable.
  add column if not exists geo_accuracy_m   double precision,
  add column if not exists geo_captured_at  timestamptz,

  -- Reverse-geocoded from (geo_lat, geo_lng) via `geocode_cache`. Stored
  -- rather than joined so a breakdown is one read.
  add column if not exists geo_city         text,
  add column if not exists geo_region       text,
  add column if not exists geo_country      text,
  add column if not exists geo_postal       text,
  add column if not exists geo_neighborhood text,

  -- What the browser said when asked, or how it was never asked.
  add column if not exists geo_consent      text,

  -- Free with every hit, no permission involved.
  add column if not exists browser_timezone text,
  add column if not exists browser_locale   text;

do $$ begin
  alter table public.site_visits
    add constraint site_visits_geo_consent_check
    check (geo_consent is null or geo_consent in (
      'granted', 'denied', 'dismissed', 'prompt', 'unsupported', 'unavailable'
    ));
exception when duplicate_object then null; end $$;

-- The admin reads a window of hits and groups by place; these are the two
-- shapes of that read.
create index if not exists site_visits_geo_consent_idx
  on public.site_visits (geo_consent)
  where geo_consent is not null;

create index if not exists site_visits_geo_point_idx
  on public.site_visits (created_at desc)
  where geo_lat is not null;

-- ── visitor_geo_consent: one row per browser ────────────────────────────────
--
-- The per-hit columns answer "where was this page view from". This answers
-- "what did this person say, and where are they" — which survives the window
-- the hits are read over, and lets a consent *rate* be computed against the
-- people who were actually asked rather than against total traffic.

create table if not exists public.visitor_geo_consent (
  anonymous_id     text primary key,
  -- The latest answer. 'prompt' means asked and not yet answered.
  status           text not null,
  -- When we first put the question to them, and when they last answered it.
  first_asked_at   timestamptz not null default now(),
  decided_at       timestamptz,
  -- How many times the card has been shown. A visitor who dismissed it twice
  -- is never shown it again (the client enforces this; the count is the
  -- record of why).
  ask_count        integer not null default 1,

  -- Their most recent consented position. Null for everyone who said no.
  last_lat         double precision,
  last_lng         double precision,
  last_accuracy_m  double precision,
  last_fix_at      timestamptz,

  city             text,
  region           text,
  country          text,
  postal           text,
  neighborhood     text,

  browser_timezone text,
  browser_locale   text,
  email            text,

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

do $$ begin
  alter table public.visitor_geo_consent
    add constraint visitor_geo_consent_status_check
    check (status in ('granted', 'denied', 'dismissed', 'prompt', 'unsupported', 'unavailable'));
exception when duplicate_object then null; end $$;

create index if not exists visitor_geo_consent_status_idx on public.visitor_geo_consent (status);
create index if not exists visitor_geo_consent_updated_idx on public.visitor_geo_consent (updated_at desc);

-- ── geocode_cache: coordinate → place name ──────────────────────────────────
--
-- Reverse geocoding goes to OpenStreetMap's Nominatim, which is free, keyless
-- and rate-limited to roughly one request a second. Hitting it once per page
-- view would be both rude and slow, so every lookup is cached on a coordinate
-- rounded to three decimal places (~110m) — which also means the cache cannot
-- be used to recover anyone's exact position.

create table if not exists public.geocode_cache (
  -- 'lat,lng' rounded to 3dp, e.g. '33.424,-111.928'.
  cell          text primary key,
  lat           double precision not null,
  lng           double precision not null,
  city          text,
  region        text,
  country       text,
  country_code  text,
  postal        text,
  neighborhood  text,
  display_name  text,
  provider      text not null default 'nominatim',
  -- A failed lookup is cached too, so one unmapped ocean tile does not get
  -- re-asked on every hit. `display_name is null` marks it.
  fetched_at    timestamptz not null default now()
);

-- ── RLS ─────────────────────────────────────────────────────────────────────
--
-- Writes arrive from /api/track, which is a server route holding the anon key,
-- so anon may INSERT and UPDATE. Nobody but the service role may ever SELECT:
-- these tables hold coordinates and emails.
--
-- The write surface is the same one `site_visits` already exposes — forging a
-- row needs an anonymous_id, which is a uuid, and anyone able to guess one
-- could already forge page views for it.

alter table public.visitor_geo_consent enable row level security;
alter table public.geocode_cache       enable row level security;

-- `visitor_geo_consent` holds coordinates and emails, so anon gets NO policy at
-- all on it: not select, not insert, not update. Every write goes through
-- `record_geo_consent` below, and only the service role can read it.
--
-- This is not belt-and-braces, it is the only arrangement that works. An
-- upsert needs to read the conflicting row, so Postgres requires a SELECT
-- policy for the writing role on top of INSERT and UPDATE — an anon-writable
-- upsert therefore means an anon-*readable* table of where people live. The
-- first version of this migration tried anon insert+update policies and every
-- write failed with "new row violates row-level security policy" while the
-- route, which swallows its errors like every tracker must, reported ok.

drop policy if exists "anon can record a geo consent decision" on public.visitor_geo_consent;
drop policy if exists "anon can update their own geo consent" on public.visitor_geo_consent;

drop policy if exists "service role reads geo consent" on public.visitor_geo_consent;
create policy "service role reads geo consent"
  on public.visitor_geo_consent for select to service_role using (true);

-- ── The one way in ──────────────────────────────────────────────────────────
--
-- A definer function rather than a table policy, so the write surface is
-- exactly these columns in exactly this shape. The threat model is unchanged
-- from `site_visits`: forging a row needs an anonymous_id, which is a uuid,
-- and anyone who can guess one could already forge page views under it.

create or replace function public.record_geo_consent(
  p_anonymous_id   text,
  p_status         text,
  p_ask_count      integer          default 1,
  p_lat            double precision default null,
  p_lng            double precision default null,
  p_accuracy_m     double precision default null,
  p_fix_at         timestamptz      default null,
  p_city           text             default null,
  p_region         text             default null,
  p_country        text             default null,
  p_postal         text             default null,
  p_neighborhood   text             default null,
  p_timezone       text             default null,
  p_locale         text             default null,
  p_email          text             default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_anonymous_id is null or length(trim(p_anonymous_id)) = 0 then
    raise exception 'anonymous_id is required';
  end if;

  -- The status vocabulary is enforced here as well as by the table's check
  -- constraint, because a definer function must never trust its caller.
  if p_status is null or p_status not in (
    'granted', 'denied', 'dismissed', 'prompt', 'unsupported', 'unavailable'
  ) then
    raise exception 'unknown geo consent status: %', p_status;
  end if;

  insert into public.visitor_geo_consent as v (
    anonymous_id, status, decided_at, ask_count,
    last_lat, last_lng, last_accuracy_m, last_fix_at,
    city, region, country, postal, neighborhood,
    browser_timezone, browser_locale, email, updated_at
  ) values (
    trim(p_anonymous_id),
    p_status,
    -- 'prompt' is "the card is on screen"; nothing has been decided yet.
    case when p_status = 'prompt' then null else now() end,
    greatest(1, coalesce(p_ask_count, 1)),
    p_lat, p_lng, p_accuracy_m, p_fix_at,
    p_city, p_region, p_country, p_postal, p_neighborhood,
    p_timezone, p_locale, p_email, now()
  )
  on conflict (anonymous_id) do update set
    status      = excluded.status,
    -- A re-shown card ('prompt', decided_at null) must not erase the date they
    -- actually answered on.
    decided_at  = coalesce(excluded.decided_at, v.decided_at),
    -- The client is the only thing that knows how many times the card has been
    -- on screen, but a retried request must never inflate it.
    ask_count   = greatest(v.ask_count, excluded.ask_count),
    -- A new fix always wins; an answer that carries no fix leaves the last one
    -- alone rather than blanking a position that was shared willingly.
    last_lat        = coalesce(excluded.last_lat, v.last_lat),
    last_lng        = coalesce(excluded.last_lng, v.last_lng),
    last_accuracy_m = coalesce(excluded.last_accuracy_m, v.last_accuracy_m),
    last_fix_at     = coalesce(excluded.last_fix_at, v.last_fix_at),
    city            = coalesce(excluded.city, v.city),
    region          = coalesce(excluded.region, v.region),
    country         = coalesce(excluded.country, v.country),
    postal          = coalesce(excluded.postal, v.postal),
    neighborhood    = coalesce(excluded.neighborhood, v.neighborhood),
    browser_timezone = coalesce(excluded.browser_timezone, v.browser_timezone),
    browser_locale   = coalesce(excluded.browser_locale, v.browser_locale),
    email            = coalesce(excluded.email, v.email),
    updated_at       = now();
end;
$$;

-- An email arriving later (One Tap, an inquiry, a login) is what turns a dot on
-- a map into a person we can talk to, so the identify path mirrors it across.
create or replace function public.attach_geo_consent_email(
  p_anonymous_id text,
  p_email        text
) returns void
language sql
security definer
set search_path = public
as $$
  update public.visitor_geo_consent
     set email = p_email, updated_at = now()
   where anonymous_id = p_anonymous_id
     and p_email is not null
     and email is null;
$$;

revoke all on function public.record_geo_consent(
  text, text, integer, double precision, double precision, double precision,
  timestamptz, text, text, text, text, text, text, text, text
) from public;
grant execute on function public.record_geo_consent(
  text, text, integer, double precision, double precision, double precision,
  timestamptz, text, text, text, text, text, text, text, text
) to anon, authenticated, service_role;

revoke all on function public.attach_geo_consent_email(text, text) from public;
grant execute on function public.attach_geo_consent_email(text, text)
  to anon, authenticated, service_role;

-- The cache holds no personal data (coordinates are rounded to a 110m cell and
-- belong to nobody), so anon may read it as well as fill it — that is what
-- makes it a cache rather than a second round trip.
drop policy if exists "anyone may read the geocode cache" on public.geocode_cache;
create policy "anyone may read the geocode cache"
  on public.geocode_cache for select to anon, authenticated, service_role using (true);

drop policy if exists "anon may fill the geocode cache" on public.geocode_cache;
create policy "anon may fill the geocode cache"
  on public.geocode_cache for insert to anon, authenticated with check (true);

-- A cached *failure* expires and is re-asked, which lands as an upsert onto an
-- existing cell — an UPDATE. Without this policy that write is refused and the
-- same unmapped cell is re-asked of Nominatim on every single hit forever.
drop policy if exists "anon may refresh the geocode cache" on public.geocode_cache;
create policy "anon may refresh the geocode cache"
  on public.geocode_cache for update to anon, authenticated using (true) with check (true);

-- ── Grants ──────────────────────────────────────────────────────────────────
-- Supabase no longer auto-grants on new public tables; an ungranted table
-- answers "permission denied" however permissive its RLS.

grant all on public.visitor_geo_consent to anon, authenticated, service_role;
grant all on public.geocode_cache       to anon, authenticated, service_role;
