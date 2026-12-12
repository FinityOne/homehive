-- The paperwork that makes a student rental legal to let.
--
-- Student housing near a campus is the most heavily regulated asset a small
-- landlord will ever own, and almost none of that regulation is about the
-- building. It is about *documents with dates on them*: a rental licence that
-- renews annually, an occupancy permit that names how many unrelated adults
-- may sleep there, a fire or safety inspection certificate, a landlord
-- insurance policy that has to name the mortgagee, an HOA registration, a pool
-- barrier certificate. Every one of them expires. Several of them expire on a
-- date nobody is reminded of.
--
-- The portal has held every other kind of date — rent due, lease end, tour
-- booked, inspection scheduled — and never once held this one. Which means the
-- single most expensive clerical failure in the business had no home in the
-- product:
--
--   • A lapsed rental licence is a per-day fine in most college towns, and the
--     landlord usually finds out from a code-enforcement letter rather than
--     from a calendar.
--   • In a number of states an unlicensed landlord **cannot enforce the lease
--     or file to evict** until the licence is current. The licence is not
--     paperwork; it is the thing that makes the rest of this portal mean
--     anything.
--   • An insurance certificate that lapsed in March is discovered in July, by
--     a claim.
--
-- ── Why the occupancy cap lives on the permit ──────────────────────────────
--
-- `occupancy_cap` is the most important column here and the least obvious.
-- Nearly every college town restricts how many *unrelated* adults may occupy
-- one dwelling — three is the classic number, and it is the ordinance student
-- landlords actually get cited under, because a four-bedroom house rented by
-- the room is a four-unrelated-adult house. The figure is a property fact, but
-- it is not *our* fact: it is a number stated on a specific permit, issued by a
-- named authority, with an expiry. Hanging it off `properties` as a loose
-- integer would make it look like a HomeHive setting that a landlord could
-- simply raise. It is a quotation from a document, so it lives on the row that
-- records that document, and the UI can always answer "says who" by naming the
-- authority and the reference.
--
-- That placement is what makes the cross-check possible: the app already knows
-- how many tenants are signed for a given date, so `src/lib/compliance.ts` can
-- say "this permit allows 3; you have 4 signed from 1 August" — before the
-- fourth lease is countersigned rather than after the citation.
--
-- ── What is deliberately NOT stored ────────────────────────────────────────
--
-- There is no `status` column, and that is the whole design. Whether a
-- document is current is a comparison between `expires_on` and today, and a
-- stored status is a cache of that comparison which goes stale at midnight,
-- silently, on the one day it matters. This codebase has already been bitten by
-- exactly that: `late_fees_applied` is a corrupt column that nothing trusts any
-- more, and `leases.status` is forbidden from ever holding the value 'expired'
-- for the same reason. Status here is derived, once, in `complianceStatus()`,
-- and nothing writes it down.
--
-- The one piece of state that *is* stored is `renewal_filed_at`: "I have sent
-- the renewal off and am waiting on the authority" is a fact about what the
-- landlord did, not a fact about a date, so it cannot be derived and has to be
-- recorded.

-- ─── THE TABLE ───────────────────────────────────────────────────────────────
create table if not exists public.property_compliance_items (
  id uuid primary key default gen_random_uuid(),

  -- Denormalised from `properties.owner_id` so the owner policy below is a
  -- column comparison rather than a join on every row read. Kept honest by the
  -- trigger at the foot of this file.
  owner_id    uuid not null references public.profiles(id)   on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,

  -- What kind of paperwork this is. Drives the icon, the default renewal lead
  -- time, and whether the occupancy cross-check applies.
  kind text not null check (kind in (
    'rental_license',     -- the licence/registration that permits letting at all
    'occupancy_permit',   -- states the maximum unrelated occupants
    'insurance',          -- landlord/liability policy, certificate of insurance
    'safety_inspection',  -- fire, smoke/CO, electrical, annual city inspection
    'hoa',                -- HOA registration or rental approval
    'tax',                -- transaction privilege / rental tax licence
    'utility_account',    -- an account that must stay in the owner's name
    'other'
  )),

  -- What the landlord calls it. The kind is the category; this is the thing.
  label text not null check (length(btrim(label)) > 0),

  -- Who issued it, and its number on their system. Both optional, both the
  -- first thing anyone asks for on the phone when it has lapsed.
  authority text,
  reference text,

  issued_on  date,
  -- Null is a real answer and means "does not expire", not "expired". The
  -- difference matters: a one-off certificate with no renewal date must never
  -- render as overdue. See `complianceStatus()`.
  expires_on date,

  -- How long before expiry this starts asking to be renewed. A licence that
  -- takes the city six weeks to process has to appear on the board in week
  -- seven, and only the landlord knows which of theirs those are.
  renew_lead_days integer not null default 60
    check (renew_lead_days between 0 and 365),

  -- "Filed, waiting on them." The one piece of state no date can imply.
  -- Cleared whenever a new `expires_on` is recorded — see the trigger below.
  renewal_filed_at timestamptz,

  -- The maximum number of unrelated adults this permit allows to occupy the
  -- dwelling. Only meaningful on an occupancy permit (and enforced as such
  -- below). Null means the permit does not state one.
  occupancy_cap integer check (occupancy_cap is null or occupancy_cap > 0),

  -- Where the scan lives. A link rather than storage: these are small PDFs that
  -- mostly already sit in the landlord's own Drive or the city's portal, and a
  -- link that opens the authority's own page is worth more than a copy of it.
  document_url text,

  notes text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.property_compliance_items is
  'Licences, permits, insurance and inspection certificates per property, each '
  'with an expiry. Whether an item is current is NEVER stored — it is derived '
  'from expires_on in src/lib/compliance.ts, for the same reason '
  'late_fees_applied is not trusted and leases.status may not hold "expired". '
  'The occupancy_cap on an occupancy_permit row is cross-checked against signed '
  'tenants, which is the ordinance student landlords are actually cited under.';

comment on column public.property_compliance_items.expires_on is
  'Null means this document does not expire. It does NOT mean expired, and must '
  'never render as overdue.';

comment on column public.property_compliance_items.occupancy_cap is
  'Maximum unrelated occupants as stated BY THIS PERMIT. A quotation from a '
  'document, not a HomeHive setting — which is why it lives here and not on '
  'properties, and why the UI can always name the issuing authority beside it.';

-- An occupancy cap is a quotation from an occupancy permit. On any other kind
-- of row it would be an unsourced number that the cross-check would then treat
-- as law.
alter table public.property_compliance_items
  drop constraint if exists compliance_cap_only_on_permit;
alter table public.property_compliance_items
  add constraint compliance_cap_only_on_permit
  check (occupancy_cap is null or kind = 'occupancy_permit');

-- ─── INDEXES ─────────────────────────────────────────────────────────────────
-- The board's own query: this landlord's items, soonest expiry first, with
-- never-expiring ones last rather than first.
create index if not exists compliance_owner_expiry_idx
  on public.property_compliance_items (owner_id, expires_on nulls last);

-- The property detail view, and the occupancy cross-check.
create index if not exists compliance_property_idx
  on public.property_compliance_items (property_id, kind);

-- ─── OWNER STAYS HONEST ──────────────────────────────────────────────────────
-- `owner_id` is a copy of `properties.owner_id`, and a copy that can drift is
-- worse than a join: it would let a row be filed under one landlord and read
-- under another, which with the policy below means filed where its owner cannot
-- see it. So it is stamped from the property rather than trusted from the
-- client, on insert and on any change of property.
create or replace function public.compliance_stamp_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select p.owner_id into new.owner_id
  from public.properties p
  where p.id = new.property_id;

  if new.owner_id is null then
    raise exception 'property % has no owner, so a compliance item cannot be filed against it', new.property_id;
  end if;

  -- Recording a fresh expiry answers the question `renewal_filed_at` was
  -- asking. Leaving it set would keep a renewed licence reading as "waiting on
  -- the city" for the next twelve months.
  if tg_op = 'UPDATE'
     and new.expires_on is distinct from old.expires_on
     and new.renewal_filed_at is not distinct from old.renewal_filed_at then
    new.renewal_filed_at := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists compliance_stamp_owner_trg on public.property_compliance_items;
create trigger compliance_stamp_owner_trg
  before insert or update on public.property_compliance_items
  for each row execute function public.compliance_stamp_owner();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
alter table public.property_compliance_items enable row level security;

-- A landlord sees and manages the paperwork for their own properties, and
-- nothing else. `with check` repeats the condition so a row cannot be inserted
-- against somebody else's property — though the trigger above would stamp the
-- real owner onto it anyway, which is belt and braces on purpose.
drop policy if exists "owners manage their compliance items" on public.property_compliance_items;
create policy "owners manage their compliance items" on public.property_compliance_items
  for all to authenticated
  using (owner_id = auth.uid())
  with check (
    exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

-- Admins manage landlord accounts and are not customers of this plan; they see
-- everything, as they do elsewhere in the portal.
drop policy if exists "admins manage all compliance items" on public.property_compliance_items;
create policy "admins manage all compliance items" on public.property_compliance_items
  for all to authenticated
  using (
    exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid() and pr.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid() and pr.role = 'admin'
    )
  );

-- ─── GRANTS ──────────────────────────────────────────────────────────────────
-- Supabase stopped auto-granting on new public tables (30 Oct 2026), and an
-- ungranted table answers `permission denied` however permissive its RLS — a
-- failure no amount of policy reading explains. `npm run verify:grants` is what
-- holds this line.
--
-- `anon` is deliberately omitted rather than forgotten: a rental licence number
-- and a landlord's insurance policy reference have no business being readable
-- by an anonymous visitor, and nothing public needs them. That is a narrower
-- grant on purpose, which verify:grants reports and does not fail on.
grant all on public.property_compliance_items to authenticated, service_role;
