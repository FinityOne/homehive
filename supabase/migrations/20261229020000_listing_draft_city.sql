-- The city a public listing draft is in.
--
-- HomeHive lists one market — Tempe, Mesa and Scottsdale — and until now the
-- public form at /list-your-place took a free-text address and published it,
-- so a place anywhere in Arizona could go live on a page headed "near ASU".
-- The wizard and this form now both refuse an address outside those three
-- cities (src/lib/serviceArea.ts is the only place that decides it), and this
-- column is where the form's answer is stored.
--
-- Nullable, and the constraint allows NULL, because every draft written before
-- today has no answer to this question. Those rows keep their city inside the
-- address line, which is where `serviceCityOf` reads it from anyway — nothing
-- is backfilled and nothing breaks.
--
-- No grant statement: this ALTERs an existing table rather than creating one,
-- and `listing_drafts` already carries its grants from the migration that
-- created it.

alter table public.listing_drafts
  add column if not exists city text;

alter table public.listing_drafts
  drop constraint if exists listing_drafts_city_check;

alter table public.listing_drafts
  add constraint listing_drafts_city_check
  check (city is null or city in ('Tempe', 'Mesa', 'Scottsdale'));

comment on column public.listing_drafts.city is
  'Service-area city the place is in. One of Tempe, Mesa, Scottsdale — see src/lib/serviceArea.ts. NULL on drafts written before Dec 2026, whose city lives in the address line.';
