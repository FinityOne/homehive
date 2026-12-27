-- Where a listing's coordinates came from, and how much to trust them.
--
-- `properties.lat` / `lng` are NOT NULL with a default of 0, so the only thing
-- the schema has ever said about a location is "set" or "0,0". That was enough
-- while every coordinate came from the same place (a geocoded street address),
-- and stopped being enough the moment we started locating listings whose
-- address is "Tempe, AZ" from the apartment complex they name instead.
--
-- A complex's coordinate is a real answer — "this listing is at Park Place
-- Tempe" is where the renter is going — but it is the building's front door,
-- not the unit, and for a shared house it may be a block out. The map has to
-- be able to say so: an exact pin and an approximate one cannot look the same,
-- or the approximate one becomes a lie a renter drives to.
--
--   geo_precision  'exact'       — a street address we geocoded, or the
--                                  landlord's own coordinate.
--                  'approximate' — the apartment complex it names.
--   geo_source     how it was resolved, for auditing a wrong pin later:
--                  'address'  — geocoded from the typed street address
--                  'complex'  — geocoded from the complex name
--                  'sibling'  — copied from another located listing at the
--                               same complex (no geocoder involved)
--                  'manual'   — set by hand, in the DB or the wizard
--                  NULL       — unknown; everything that predates this column
--
-- Nothing here is derived, and nothing backfills the rows already located:
-- those were geocoded from street addresses by scripts/backfill-listing-
-- coords.mjs, but the column cannot prove it for a row set some other way, and
-- a guessed provenance is worse than an absent one.
alter table public.properties
  add column if not exists geo_precision text not null default 'exact',
  add column if not exists geo_source text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'properties_geo_precision_check'
  ) then
    alter table public.properties
      add constraint properties_geo_precision_check
      check (geo_precision in ('exact', 'approximate'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'properties_geo_source_check'
  ) then
    alter table public.properties
      add constraint properties_geo_source_check
      check (geo_source is null or geo_source in ('address', 'complex', 'sibling', 'manual'));
  end if;
end $$;

-- What the complex name resolved to, kept so a wrong pin can be traced back to
-- the string that produced it rather than re-derived from a description that
-- has since been edited.
alter table public.properties
  add column if not exists geo_label text;

comment on column public.properties.geo_precision is
  'exact = street address or landlord coordinate; approximate = the apartment complex the listing names. The browse map draws the two differently.';
comment on column public.properties.geo_source is
  'address | complex | sibling | manual. NULL for rows that predate the column.';
comment on column public.properties.geo_label is
  'The place the coordinate names, when it is not the listing address — e.g. "Park Place Tempe". Shown on an approximate pin.';

-- `properties` is an existing table with its grants already in place; an ALTER
-- adds no new grantable object, so there is nothing to grant here.
