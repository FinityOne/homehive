-- Housing requests: make the grants say what the policies mean.
--
-- 20261205000000_housing_requests.sql wrote `grant insert on
-- public.housing_requests to anon, authenticated` with a comment explaining
-- that `select` was deliberately withheld, because these rows carry a student's
-- name, email, phone number and budget. That comment described the migration,
-- not the database. On a project whose `public` schema still carries the
-- pre-30-Oct-2026 default ACL, a new table is handed `all` to `anon` and
-- `authenticated` the moment it is created, and — as 20261105000000_leads_
-- grant_narrowing.sql found the hard way — a later `grant` cannot take away
-- what an earlier one gave. Checked on the live project right after applying
-- it, `anon` held SELECT, UPDATE, DELETE and TRUNCATE on this table.
--
-- Nothing was reachable through it. RLS held: as `anon`, `select email from
-- public.housing_requests` returned 0 rows of 1 over PostgREST, because the
-- only policy on the table is the insert one. So this is defence in depth, not
-- an incident — but "the contact details of every student who ever asked us
-- for housing" is the wrong thing to be protecting with one layer, and a
-- privilege no policy backs is one nobody should have to reason about.
--
-- The grants below are exactly the two policies on the table:
--   "Public can file a housing request"    -> insert, for anon + authenticated
--   "Service role manages housing requests" -> all, for service_role
-- Reads and writes after the fact are service-role only, which is already how
-- both reading paths run: the admin list (GET /api/housing-requests) and the
-- one request an admin works (PATCH /api/housing-requests/[id]), each of which
-- checks `profiles.role = 'admin'` before it touches the table.
--
-- Same deliberate narrowing CLAUDE.md allows for `leads` and
-- `lead_followup_sends`; `npm run verify:grants` reports it rather than
-- failing it.

revoke all on public.housing_requests from anon;
grant insert on public.housing_requests to anon;

revoke all on public.housing_requests from authenticated;
grant insert on public.housing_requests to authenticated;

grant all on public.housing_requests to service_role;
