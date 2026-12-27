-- A renter who inquired because the listing has no photographs.
--
-- The listing page draws a branded scene where the photos should be and
-- offers one action against it: ask the landlord for them. That inquiry is
-- the most answerable one the platform produces — the reply is a single
-- upload — so the landlord's email needs to say that is what it is, and the
-- lead record has to remember it after the email is gone.
--
-- Defaults to false so every lead already in the table reads as "did not ask",
-- which is true: there was nothing to ask with before this column existed.
--
-- No grant stanza: `public.leads` already exists and carries its grants from
-- 20261103011000_leads_rls.sql. Adding a column to a granted table does not
-- need a new grant — the project rule covers migrations that CREATE a table.

alter table public.leads
  add column if not exists asked_for_photos boolean not null default false;

comment on column public.leads.asked_for_photos is
  'True when the inquiry came from the "ask for photos" note shown on a listing with no photographs.';
