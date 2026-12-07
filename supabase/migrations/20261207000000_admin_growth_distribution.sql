-- Distribution: what we sent out into the world, and what it brought back.
--
-- The platform can already measure demand (/admin/leads), supply
-- (/admin/properties) and traffic (/admin/marketing). What it has never
-- recorded is the act of reaching anybody. An admin prints flyers for the MU
-- board, drops a link in an ASU Facebook group, puts a QR code on a table at a
-- housing fair, and sends a partner a listing to forward — and none of it is
-- written down anywhere. Two consequences, both expensive:
--
--   1. /admin/marketing buckets arrivals by `utm_source`, and almost
--      everything we send out carries no UTM at all, so the dashboard that
--      exists to say whether the outreach worked truthfully reports
--      "(direct)". The flyer run that did work gets no credit and never
--      happens again.
--   2. Nobody can answer "which landlord's live listing has never been put in
--      front of a single student?" — which is the question that decides who
--      churns. The listing was never bad. It was never distributed.
--
-- Two tables, and the line between them matters: `growth_campaigns` is a
-- destination we created and can judge, and `growth_share_sends` is a thing we
-- sent to a landlord, which is email and therefore answers to the opt-out
-- infrastructure rather than to attribution.

-- ─── CAMPAIGNS ───────────────────────────────────────────────────────────────
-- One row per tracked destination: a flyer run, an Instagram bio link, a
-- partner's newsletter placement.
--
-- Why a row at all, when a UTM-tagged URL needs no storage: because the row is
-- what makes an already-printed flyer correctable, and what lets the printed
-- artefact be short. What goes on paper is `homehive.live/g/<short_code>`, and
-- the redirect adds the UTM parameters from this row. A short code encodes into
-- a far smaller QR symbol — which is the difference between a code that scans
-- from across a corridor and one that does not — is typeable by a student who
-- will not scan, and can be re-pointed later when a listing rents out and two
-- hundred flyers are still on walls.
create table if not exists public.growth_campaigns (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id) on delete set null,

  -- What an admin calls it: "MU board, spring push". Not used for matching.
  label       text not null check (length(trim(label)) > 0),

  -- The channel id from src/lib/growthLinks.ts. Text with no check constraint
  -- on purpose: the channel list is product copy that will grow, and a check
  -- constraint would make adding "campus shuttle poster" a migration. The
  -- `utm_source`/`utm_medium` columns below are what anything downstream reads,
  -- and those are written from the channel's fixed pair, never typed by hand.
  channel     text not null,

  -- ── WHERE IT POINTS ──────────────────────────────────────────────────────
  -- A path on our own site, never an external URL: a tracked link that leaves
  -- the platform is a link we cannot measure and should not be minting.
  destination text not null,
  path        text not null check (path like '/%'),
  -- Set when the destination is one listing. Null for a portfolio-wide push
  -- (browse, /looking, /list-your-place), and that difference is load-bearing:
  -- src/lib/landlordReach.ts only counts a listing as distributed when a
  -- campaign names it, because "we posted the browse page" is reach for the
  -- platform, not for anybody's house.
  property_id uuid references public.properties(id) on delete set null,

  -- ── HOW IT IS COUNTED ────────────────────────────────────────────────────
  -- The UTM triple, stored rather than derived, because a campaign that has
  -- been printed must keep answering to the tag that was on the paper even if
  -- the channel list is later re-worded.
  utm_source   text not null,
  utm_medium   text not null,
  utm_campaign text not null,
  utm_content  text,

  -- What gets printed and typed. Unique because it is a lookup key, and
  -- generated in SQL so a row created outside the app still has one.
  short_code  text not null unique default lower(
    translate(encode(gen_random_bytes(6), 'base64'), '+/=OoIl01', 'abcdefghj')
  ),

  notes       text,
  -- Archived rather than deleted: the UTM tag is on paper somewhere forever,
  -- and traffic arriving next year against a campaign we deleted would be
  -- unattributable all over again.
  is_archived boolean not null default false
);

-- The lookup the public redirect does on every scan.
create unique index if not exists growth_campaigns_short_code_idx
  on public.growth_campaigns (short_code);
-- The join /admin/growth/links does against property_page_views and leads.
create index if not exists growth_campaigns_utm_campaign_idx
  on public.growth_campaigns (lower(utm_campaign));
create index if not exists growth_campaigns_property_idx
  on public.growth_campaigns (property_id) where property_id is not null;
create index if not exists growth_campaigns_created_idx
  on public.growth_campaigns (created_at desc);

-- ─── SHARE-KIT SENDS ─────────────────────────────────────────────────────────
-- One row per share kit emailed to a landlord: their own listing links, the
-- QR codes, and the copy to post, so the person with the most to gain from a
-- listing being seen can distribute it themselves.
--
-- This is marketing mail to a paying customer, so it answers to the same
-- infrastructure the landlord activation nudges do: `email_opt_outs` is checked
-- before the send, the email carries a signed one-click unsubscribe, and this
-- table is the cooldown. src/lib/landlordReach.ts will not offer a resend
-- inside SHARE_KIT_COOLDOWN_DAYS of the newest row here.
create table if not exists public.growth_share_sends (
  id           uuid primary key default gen_random_uuid(),
  sent_at      timestamptz not null default now(),
  landlord_id  uuid not null references public.profiles(id) on delete cascade,
  sent_by      uuid references auth.users(id) on delete set null,

  -- The address it actually went to, kept rather than re-derived: a landlord
  -- who changes their email later must not make this log claim we wrote to the
  -- new one.
  email        text not null,
  -- How many listings the kit covered, for the admin's own audit trail.
  listing_count integer not null default 0 check (listing_count >= 0),
  -- Resend's id, so a bounce or complaint can be traced back to this row.
  provider_id  text,
  status       text not null default 'sent' check (status in ('sent', 'failed')),
  error        text
);

create index if not exists growth_share_sends_landlord_idx
  on public.growth_share_sends (landlord_id, sent_at desc);

-- ─── UPDATED_AT ──────────────────────────────────────────────────────────────
create or replace function public.touch_growth_campaign()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists growth_campaigns_touch on public.growth_campaigns;
create trigger growth_campaigns_touch
  before update on public.growth_campaigns
  for each row execute function public.touch_growth_campaign();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
-- Both tables are admin-only. Every read and write in the app goes through a
-- service-role route behind the admin gate (the same `requireAdmin` shape as
-- /api/admin/promo), including the public `/g/<code>` redirect — a logged-out
-- student scanning a flyer must resolve a code without being able to list every
-- campaign we are running.
alter table public.growth_campaigns   enable row level security;
alter table public.growth_share_sends enable row level security;

drop policy if exists "admins manage campaigns" on public.growth_campaigns;
create policy "admins manage campaigns" on public.growth_campaigns
  for all to authenticated
  using (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ));

drop policy if exists "admins read share sends" on public.growth_share_sends;
create policy "admins read share sends" on public.growth_share_sends
  for select to authenticated
  using (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ));

-- ─── GRANTS ──────────────────────────────────────────────────────────────────
-- Required in the same migration that creates the table: Supabase stopped
-- auto-granting new `public` tables on 30 Oct 2026, and an ungranted table
-- answers `permission denied` however permissive its RLS. See
-- `npm run verify:grants`.
--
-- Deliberately narrower than anon/authenticated/service_role. Nothing logged
-- out reads either table — the redirect runs server-side with the service role
-- — so `anon` gets nothing. `authenticated` gets what the policies above allow
-- and no more: full access to campaigns for an admin, read-only on the send log,
-- because only the server writes a record of mail it sent.
grant all    on public.growth_campaigns   to authenticated, service_role;
grant select on public.growth_share_sends to authenticated;
grant all    on public.growth_share_sends to service_role;
