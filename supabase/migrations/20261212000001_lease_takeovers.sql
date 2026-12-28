-- The student who needs out, and the question everybody gets wrong.
--
-- Mid-tenancy exits are not an edge case in student housing, they are a
-- season. Somebody studies abroad in the spring. Somebody graduates in
-- December with eight months left to run. Somebody transfers, somebody's
-- parents stop paying, somebody cannot live with the other three any more. In
-- a portfolio of student houses this happens every single year, to a
-- predictable share of beds, and the portal has had nowhere to put it.
--
-- So it happens in a text thread. Which produces, every time, the same three
-- failures:
--
--   • **An unapproved occupant.** A stranger moves in, unscreened, not on any
--     lease, and the landlord finds out at the next inspection.
--   • **A rent chain with a hole in it.** February is nobody's: the leaver
--     thinks they are done, the arriver thinks they start in March, and the
--     landlord discovers the gap when the payment does not arrive.
--   • **A release nobody agreed to.** The leaver believes a replacement
--     released them. The landlord believes the leaver is still on the hook.
--     Both are sincere and only one can be right, and there is no paper.
--
-- ── Why `release_type` is the whole table ──────────────────────────────────
--
-- There are two completely different deals a landlord can do here, and they are
-- routinely confused because in a text thread they look identical:
--
--   **Reassignment (`released`)** — the outgoing tenant is off the hook. The
--   replacement becomes the tenant. If they default in April, the landlord
--   chases the replacement and nobody else.
--
--   **Sublet (`guaranteed`)** — the outgoing tenant stays liable to the
--   landlord for the whole original term. The replacement pays, but if they
--   stop, the original tenant owes it. This is the deal almost every student
--   landlord actually wants, and almost no student realises they have agreed
--   to.
--
-- Which one it is decides who gets chased for unpaid rent, and the product must
-- never guess. So `release_type` defaults to `guaranteed` and may be
-- `undecided`, and `liableOn()` in src/lib/takeovers.ts reads BOTH of those as
-- "the original tenant is still liable". That is not a UI preference, it is the
-- legal default: silence does not release anyone from a signed lease. A product
-- that defaulted to `released` — or that showed `undecided` as a neutral grey
-- "to be confirmed" — would be quietly telling a landlord they have no
-- recourse, which is the single most expensive thing this screen could say.
--
-- ── Why it points at a lead ────────────────────────────────────────────────
--
-- `replacement_lead_id` is what makes this worth building here rather than in a
-- spreadsheet. HomeHive already has the inbound student, the background check,
-- the tour and the lease. A takeover is the one workflow that joins them end to
-- end: the bed goes back on the market, a real lead applies, that lead is
-- screened by the existing screening flow, and the amendment that moves them
-- onto the lease is the existing amendment flow. Nothing is reimplemented. The
-- replacement is a lead like any other, and the only new fact is which lead is
-- standing in for whom.
--
-- The name/email columns beside it are for the replacement a landlord found
-- themselves — the current tenant's friend, a referral from next door — who was
-- never a lead on the platform. A takeover must not be impossible to record
-- just because the replacement arrived by word of mouth.
--
-- ── What is NOT stored ─────────────────────────────────────────────────────
--
-- Whether the takeover is "live", "overdue" or "at risk" — all derived, in
-- `takeoverState()`, from the dates and the status. The lesson has been learned
-- expensively enough elsewhere in this schema (`late_fees_applied`,
-- `leases.status` and its ban on 'expired') that a cached verdict about a date
-- is not worth the lookup it saves.

-- ─── THE TABLE ───────────────────────────────────────────────────────────────
create table if not exists public.lease_takeovers (
  id uuid primary key default gen_random_uuid(),

  -- Stamped from the lease rather than trusted from the client, so a request
  -- can never be filed under an account that cannot then see it. See the
  -- trigger below.
  owner_id    uuid not null references public.profiles(id)   on delete cascade,
  lease_id    uuid not null references public.leases(id)     on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,

  -- ── Who is leaving ──────────────────────────────────────────────────────
  -- The tenancy row where there is one. Nulled rather than cascaded if the
  -- lease roster is edited: the takeover is still a real event that happened,
  -- and the name below survives it.
  outgoing_tenant_id uuid references public.lease_tenants(id) on delete set null,
  outgoing_name  text,
  outgoing_email text,

  -- Why. Not idle curiosity: a landlord who sees "study abroad" four times in
  -- one building knows to write a spring break clause into next year's lease,
  -- and "cannot live with the others" is a different problem from "graduating".
  reason text not null default 'other' check (reason in (
    'study_abroad', 'graduating', 'transfer', 'internship',
    'financial', 'roommate_conflict', 'health', 'other'
  )),

  -- ── The deal ────────────────────────────────────────────────────────────
  -- Read the header. `guaranteed` is the default because silence does not
  -- release anyone, and `undecided` is read as liable for the same reason.
  release_type text not null default 'guaranteed'
    check (release_type in ('guaranteed', 'released', 'undecided')),

  -- The first day the replacement is responsible for the room. The day the
  -- rent chain hands over, and the only date this table really turns on.
  effective_from date,

  -- ── Who is arriving ─────────────────────────────────────────────────────
  -- A lead on the platform, who therefore already has (or can have) a
  -- background check, a tour and an email history. The join that makes this
  -- feature worth building here rather than in a spreadsheet.
  replacement_lead_id uuid references public.leads(id) on delete set null,
  -- Or somebody the landlord found themselves, who was never a lead.
  replacement_name  text,
  replacement_email text,

  -- ── Status ──────────────────────────────────────────────────────────────
  -- Where the request is in the landlord's hands. Deliberately NOT a verdict
  -- about dates — see `takeoverState()`, which combines this with
  -- `effective_from` to say whether it is late.
  status text not null default 'requested' check (status in (
    'requested',  -- the tenant has asked; the landlord has not answered
    'approved',   -- allowed in principle, no replacement yet
    'marketing',  -- the bed is advertised and candidates are being seen
    'candidate',  -- a specific replacement is proposed, not yet agreed
    'signed',     -- papered: the amendment or new lease is executed
    'completed',  -- the handover happened and the rent chain is intact
    'declined',   -- the landlord said no
    'withdrawn'   -- the tenant changed their mind
  )),

  -- What the landlord charges to process it. Student leases commonly allow a
  -- reassignment fee, and a landlord who never records it never collects it.
  fee_amount numeric(10,2) check (fee_amount is null or fee_amount >= 0),

  -- The deposit is the quietest trap in a takeover: it is usually settled
  -- directly between the two students, and the landlord is left holding money
  -- belonging to somebody who has left. Three honest states, no default guess.
  deposit_handling text not null default 'undecided' check (deposit_handling in (
    'undecided',
    'transferred',  -- the replacement bought it from the leaver; we hold it for them
    'refunded',     -- returned to the leaver; the replacement pays a fresh one
    'retained'      -- held against the original tenancy, pending move-out
  )),

  -- ── The safety checklist ────────────────────────────────────────────────
  -- Four booleans rather than a derived guess, because each is a fact about
  -- something a human did and nothing else in the schema records them. See
  -- `takeoverBlockers()` — a takeover is not safe to complete until these are
  -- true, and the desk says which are missing.
  replacement_screened  boolean not null default false,
  paperwork_signed      boolean not null default false,
  rent_chain_confirmed  boolean not null default false,
  keys_handed_over      boolean not null default false,

  notes text,

  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.lease_takeovers is
  'Mid-tenancy exits: sublets and reassignments. release_type is the column '
  'this table exists for — it decides who is chased for unpaid rent, defaults '
  'to guaranteed, and BOTH guaranteed and undecided are read as "the original '
  'tenant is still liable" by liableOn() in src/lib/takeovers.ts, because '
  'silence does not release anyone from a signed lease. Whether a takeover is '
  'late or at risk is derived from the dates, never stored.';

comment on column public.lease_takeovers.release_type is
  'guaranteed = the outgoing tenant stays liable for the whole original term '
  '(a sublet). released = they are off the hook and the replacement is the '
  'tenant (a reassignment). undecided = not yet agreed, which the app treats '
  'exactly as guaranteed — never as released, and never as neutral.';

comment on column public.lease_takeovers.effective_from is
  'The first day the replacement is responsible for the room. The day the rent '
  'chain hands over. Null until agreed, and nothing downstream invents one.';

-- ─── INDEXES ─────────────────────────────────────────────────────────────────
-- The desk's own query: this landlord's takeovers, soonest handover first.
create index if not exists takeovers_owner_idx
  on public.lease_takeovers (owner_id, effective_from nulls last);

-- "Does this lease have a takeover on it?" — asked by the lease hub.
create index if not exists takeovers_lease_idx
  on public.lease_takeovers (lease_id);

-- "Is this lead standing in for someone?" — asked from the lead detail page.
create index if not exists takeovers_replacement_idx
  on public.lease_takeovers (replacement_lead_id)
  where replacement_lead_id is not null;

-- ─── OWNER AND PROPERTY STAY HONEST ──────────────────────────────────────────
-- Both are copies of facts on the lease. A copy that can drift is worse than a
-- join: it would let a takeover be filed against one landlord's lease and read
-- under another's account, which with the policy below means filed where its
-- owner cannot see it.
create or replace function public.takeover_stamp_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select l.owner_id, l.property_id
    into new.owner_id, new.property_id
  from public.leases l
  where l.id = new.lease_id;

  if new.owner_id is null then
    raise exception 'lease % has no owner, so a takeover cannot be filed against it', new.lease_id;
  end if;

  -- The moment the landlord answers, record when. Derived from the status
  -- rather than asked for, because a landlord who has just clicked "approve"
  -- should not then have to type today's date.
  if new.status in ('approved', 'declined') and new.decided_at is null then
    new.decided_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists takeover_stamp_owner_trg on public.lease_takeovers;
create trigger takeover_stamp_owner_trg
  before insert or update on public.lease_takeovers
  for each row execute function public.takeover_stamp_owner();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
alter table public.lease_takeovers enable row level security;

drop policy if exists "owners manage their takeovers" on public.lease_takeovers;
create policy "owners manage their takeovers" on public.lease_takeovers
  for all to authenticated
  using (owner_id = auth.uid())
  with check (
    exists (
      select 1 from public.leases l
      where l.id = lease_id and l.owner_id = auth.uid()
    )
  );

drop policy if exists "admins manage all takeovers" on public.lease_takeovers;
create policy "admins manage all takeovers" on public.lease_takeovers
  for all to authenticated
  using (
    exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.role = 'admin')
  )
  with check (
    exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.role = 'admin')
  );

-- ─── GRANTS ──────────────────────────────────────────────────────────────────
-- Supabase stopped auto-granting on new public tables (30 Oct 2026); an
-- ungranted table answers `permission denied` however permissive its RLS.
-- `npm run verify:grants` is what holds this line.
--
-- `anon` is omitted on purpose. A takeover row names a student who is trying to
-- get out of a lease and why — "financial", "health", "roommate_conflict" — and
-- that is the most sensitive text in this schema. Nothing public needs it.
grant all on public.lease_takeovers to authenticated, service_role;
