-- Promotion, in the hands of the person with the most to gain from it.
--
-- `growth_campaigns` was built for the admin side of distribution: we print
-- flyers, we post in groups, we judge what came back. But the landlord is the
-- one standing in the building. They know which laundry room has a board, which
-- group chat the current tenants are in, and which neighbour is graduating. The
-- platform had no way for them to do any of it, and no way for them to find out
-- whether it worked — so the work never happened and the listing sat in silence.
--
-- Two product decisions are encoded here, and both matter:
--
--   1. **This is free.** Marketing your own property is not a feature we hold
--      back for a plan. A listing publishes free (see
--      20261208000000_free_public_listings.sql), so the tools that get a free
--      listing seen have to be free too or the free listing is a dead end. The
--      paid line stays exactly where it was: the *leads* the traffic produces,
--      and everything after them. `src/lib/landlordAccess.ts` is the one place
--      that line is drawn, and `/landlord/promote` sits on the free side of it.
--
--   2. **One table, not two.** A landlord's tracked link and an admin's are the
--      same object: a short code, a destination, a UTM triple, and arrivals
--      measured against it. A parallel table would mean a second short-code
--      namespace (so two codes could collide and `/g/<code>` would have to pick),
--      a second resolver, and a second attribution join. So the campaign grows
--      an owner instead.
--
-- The trap that comes with sharing the table: `src/lib/landlordReach.ts` reads
-- campaigns to answer "what have *we* done for this account", and ranks the
-- landlords nobody has promoted. A landlord who flyers their own house must not
-- make that board report the work as done — an admin would skip the one
-- building that is asking for help. So every reach query filters
-- `owner_id is null`, and the column below is what makes that possible.

-- ─── WHO MINTED IT ───────────────────────────────────────────────────────────
-- Null means us: a campaign created by an admin from /admin/growth. Set means
-- the landlord named here made it for their own listing from /landlord/promote.
alter table public.growth_campaigns
  add column if not exists owner_id uuid references public.profiles(id) on delete cascade;

comment on column public.growth_campaigns.owner_id is
  'The landlord who minted this campaign for their own listing, or null for an '
  'admin/platform campaign. Reach reporting (src/lib/landlordReach.ts) counts '
  'only owner_id IS NULL rows, so a landlord promoting themselves is never '
  'mistaken for outreach we did on their behalf.';

-- The list /landlord/promote draws: this landlord's campaigns, newest first.
create index if not exists growth_campaigns_owner_idx
  on public.growth_campaigns (owner_id, created_at desc)
  where owner_id is not null;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
-- The app still reads and writes these rows through a service-role route, for
-- the same reason the admin routes do: attribution needs
-- `property_page_views`, which is service-role only. The policy below is the
-- floor under that, not the path the app takes — a landlord may see and manage
-- the campaigns they own, and nothing else. The existing admin policy is
-- untouched and still covers every row.
drop policy if exists "owners manage their own campaigns" on public.growth_campaigns;
create policy "owners manage their own campaigns" on public.growth_campaigns
  for all to authenticated
  using (owner_id is not null and owner_id = auth.uid())
  with check (owner_id is not null and owner_id = auth.uid());

-- ─── GRANTS ──────────────────────────────────────────────────────────────────
-- No new table, so no new grant is required: `growth_campaigns` already holds
-- `grant all ... to authenticated, service_role` from
-- 20261207000000_admin_growth_distribution.sql, and a column addition inherits
-- the table's grants. Restated rather than assumed, because a missing grant is
-- a `permission denied` that no amount of policy reading explains
-- (`npm run verify:grants`).
grant all on public.growth_campaigns to authenticated, service_role;
