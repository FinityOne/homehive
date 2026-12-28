-- The landlord approval queue is gone; so is the machinery that recorded a
-- verdict.
--
-- Landlord access is self-serve: asking is the approval, and the role moves in
-- the same request that writes the row (see /api/upgrade-requests). Three of
-- this table's columns existed only to hold a human reviewer's decision, and
-- with no reviewer they can only ever hold one value or none:
--
--   • `status`      — every row in production is 'approved'. There has never
--                     been a 'rejected' one, and nothing can be 'pending' any
--                     more. A column with one possible value is not a fact,
--                     it is a column that invites a reader to filter on it.
--   • `admin_note`  — the reviewer's note. Null on every row ever written.
--   • `reviewed_at` — when a human looked at it. Nobody does.
--
-- The CHECK constraint on `status` goes with the column automatically.
--
-- What stays is the part still worth having: who switched landlord access on,
-- when (`created_at`), and anything they said while doing it (`message` — set
-- on all four historical rows). No row is deleted; those are real landlords.
--
-- The table keeps its name. Nothing outside this flow references it, but a
-- rename would be churn on a live table purely for tidiness, and the route
-- that writes it is the only reader left.
--
-- No grant stanza: `public.upgrade_requests` already exists and carries its
-- grants from 20261102020000_data_api_grants.sql. The project rule covers
-- migrations that CREATE a table; dropping a column needs no new grant. The
-- surviving RLS policy ("Users can read own upgrade requests") is left alone —
-- it is not approval machinery, and "you may read your own row" is the right
-- default for what is now a plain signup log.

alter table public.upgrade_requests
  drop column if exists status,
  drop column if exists admin_note,
  drop column if exists reviewed_at;

comment on table public.upgrade_requests is
  'Log of who switched landlord access on, and when. Not a queue: nothing here is reviewed or approved — the role is granted in the same request that inserts the row.';
