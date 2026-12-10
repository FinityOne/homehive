-- Supabase security advisor: rls_disabled_in_public (CRITICAL)
--
-- `public._tmp_clayton_hits` is a leftover scratch table from a past debugging
-- session. It holds a single diagnostic string ("profiles=1; upgrade_requests=1; ")
-- in one text column, and nothing in the app references it. Because it lives in
-- `public` with full grants to `anon` and `authenticated` and no RLS, anyone with
-- the project URL could read, write, or truncate it.
--
-- Fix non-destructively: revoke the API-role grants and enable RLS with no
-- policies, so only service_role can reach it. (It stays visible to the linter as
-- the INFO-level `rls_enabled_no_policy`, the same shape as every other
-- service-role-only table in this schema.) Dropping it outright is a separate,
-- deliberate call.

do $$
begin
  if to_regclass('public._tmp_clayton_hits') is not null then
    revoke all on public._tmp_clayton_hits from anon, authenticated;
    execute 'alter table public._tmp_clayton_hits enable row level security';
  end if;
end
$$;
