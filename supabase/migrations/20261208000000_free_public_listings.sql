-- Being seen is free. The lead is what costs.
--
-- Until now a listing needed three things to reach a student: HomeHive's
-- approval, the landlord's own Live switch, and `owner_plan_active` — a paid
-- plan. The third one is gone. A landlord can build up to the free ceiling
-- (`landlord_free_property_limit`, 3) and every one of those listings is
-- public from the second it is saved.
--
-- The paywall moved one step down the funnel, to the thing that is actually
-- worth money: the inquiry. A free landlord's listing collects real leads and
-- they are emailed about every one, with the student's name, email and phone
-- masked until they subscribe (src/lib/leadInterestEmails.ts). That is a
-- better trade for everybody — students see the whole market instead of only
-- the paid half, and the landlord is asked to pay with a real person's
-- interest already in their inbox.
--
-- No column changes. `owner_plan_active` is still trigger-maintained and still
-- correct; it has simply stopped appearing in public queries. This migration
-- re-states what it means so the next person to read the schema does not
-- reintroduce the filter, and adds the index the public feed now actually uses.

comment on column public.properties.owner_plan_active is
  'Derived: does this listing''s owner have a plan we are being paid for? Gates the LEADS a listing collects (who inquired, and every tool downstream) — NOT whether students can see the listing, which is free. Public queries must not filter on it. Maintained by trigger — never write it from application code.';

-- The public feed's real shape, now that the plan is not part of it. The older
-- `properties_public_feed_idx` leads on `owner_plan_active`, which no query
-- filters any more, so it can no longer serve this access path.
create index if not exists properties_public_visible_idx
  on public.properties (listing_status, created_at)
  where is_active
    and admin_status = 'active'
    and not is_test
    and archived_at is null;

-- ── The lock moves to the lead row itself ────────────────────────────────────
-- Until now the portal's paywall was client-side: `landlordAccess.ts` decided
-- which pages render, and `leads_select_owner_admin_or_self` let any owner read
-- the leads on their own listings. That was survivable while an unpaid listing
-- was invisible, because it had no leads to read.
--
-- It is not survivable now. A free listing collects real inquiries, and those
-- rows are the entire thing being sold — so the owner branch of the policy has
-- to ask the same question the email does: is this landlord paying? A React
-- gate cannot be the only answer when `supabase.from('leads').select()` runs in
-- the browser with the landlord's own token.
--
-- The other two branches are untouched. An admin still reads everything, and a
-- renter still reads their own inquiry — their access has nothing to do with
-- anybody's subscription.
create or replace function private.owns_property_slug_and_pays(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_slug is not null
     and public.landlord_plan_is_active((select auth.uid()))
     and exists (
       select 1 from public.properties
        where slug = p_slug
          and owner_id = (select auth.uid())
     )
$$;

comment on function private.owns_property_slug_and_pays(text) is
  'Does the caller own this listing AND have a plan we are being paid for? The leads policies use this rather than ownership alone: publishing is free, reading who inquired is not.';

grant execute on function private.owns_property_slug_and_pays(text) to authenticated;

drop policy if exists "leads_select_owner_admin_or_self" on public.leads;

create policy "leads_select_payer_admin_or_self"
  on public.leads
  for select
  to authenticated
  using (
    private.is_admin()
    or private.owns_property_slug_and_pays(property)
    or user_id = (select auth.uid())
    or (
      email is not null
      and lower(email) = lower((select auth.jwt() ->> 'email'))
    )
  );

-- Write follows read: a landlord who cannot see a lead cannot restage it.
drop policy if exists "leads_update_owner_or_admin" on public.leads;

create policy "leads_update_payer_or_admin"
  on public.leads
  for update
  to authenticated
  using (
    private.is_admin()
    or private.owns_property_slug_and_pays(property)
  )
  with check (
    private.is_admin()
    or private.owns_property_slug_and_pays(property)
  );
