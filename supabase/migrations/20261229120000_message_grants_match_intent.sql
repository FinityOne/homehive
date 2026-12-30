-- Make the message tables' grants actually say what the two migrations before
-- this one claim they say.
--
-- `20261229100000_roommate_messages.sql` and `20261229110000_listing_conversations.sql`
-- both end with a deliberately narrow pair:
--
--   grant select on <table> to authenticated;
--   grant all    on <table> to service_role;
--
-- and both comment that authenticated reads while the server writes. Applied to
-- this project, that is not what happened. All three tables came out with
-- `DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE` to **anon and
-- authenticated**, because a default-privileges grant on schema `public` is
-- still in force here and runs at CREATE TABLE, before the narrower grant is
-- reached. A `grant` only ever adds, so the narrow line added nothing.
--
-- This is not new and it is not specific to messaging: `roommate_connections`
-- (20261228090000) carries the same comment and the same full grant to anon.
-- The rule in CLAUDE.md catches a table with *no* grant; it cannot catch one
-- with too much, and `npm run verify:grants` reads the migration files rather
-- than the database, so it reported "authenticated only" for all three.
--
-- ── WAS ANYTHING EXPOSED ─────────────────────────────────────────────────────
-- No, and it is worth being precise about why, because the answer is RLS rather
-- than luck:
--
--   • Writes — RLS is enabled on all three tables and there is no INSERT,
--     UPDATE or DELETE policy on any of them. With RLS on, a missing policy is
--     a denial, so every client write was already refused whatever the grant
--     said. That is the fail-closed design, and it held.
--   • Anon reads — the SELECT policies are `to authenticated`, so anon matched
--     no policy and read nothing.
--   • TRUNCATE is *not* subject to RLS, which is the one genuinely load-bearing
--     item in that list. It is not reachable with an anon key: PostgREST has no
--     TRUNCATE verb, so exercising it needs a direct Postgres connection and the
--     database password, which the anon key is not.
--
-- So this migration closes a gap between what the code says and what the
-- database does, rather than an exploited hole. It is still worth closing: the
-- next person to add a permissive policy to one of these tables would be adding
-- it on top of a full anon grant, and would have no reason to suspect it.

-- `revoke all` then re-grant, rather than revoking the individual verbs: the
-- point is to state the whole intended privilege set in one place, so this file
-- can be read as the answer to "what may each role do to a message table".
revoke all on public.roommate_messages     from anon, authenticated;
revoke all on public.listing_conversations from anon, authenticated;
revoke all on public.listing_messages      from anon, authenticated;

-- Authenticated reads; RLS then decides *which* rows, and the SELECT policies
-- shipped with the tables restrict that to the two people on the thread.
grant select on public.roommate_messages     to authenticated;
grant select on public.listing_conversations to authenticated;
grant select on public.listing_messages      to authenticated;

-- anon gets nothing at all. There is no anonymous read of anybody's messages,
-- and the one anonymous *write* in this feature — the first message from a
-- listing page — goes through `/api/listings/messages` under the service role,
-- which is what checks the listing is accepting inquiries and applies the cap.
-- An anon INSERT grant would be a second, unchecked way in.

-- The server keeps everything: every write in this feature is a service-role
-- write, for the reasons in the two migrations above.
grant all on public.roommate_messages     to service_role;
grant all on public.listing_conversations to service_role;
grant all on public.listing_messages      to service_role;
