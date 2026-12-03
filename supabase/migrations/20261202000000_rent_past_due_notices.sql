-- The daily past-due notice: one row per tenant per day we told them.
--
-- ── Why this is not `rent_reminder_sends` ───────────────────────────────────
--
-- That table claims a *charge*: "November's rent has been announced, never
-- announce it again". Exactly the right shape for a reminder sent once, seven
-- days ahead. It is the wrong shape here, because this notice is sent **every
-- day** while the rent is missing, and it is about a *balance* rather than a
-- charge — the same November rent is named in thirty consecutive emails, and
-- each of those is a legitimate send rather than a duplicate to be suppressed.
--
-- So the claim is keyed on the pair that actually must not repeat: the payer
-- and the billing day. One notice per person per day, enforced by the database
-- rather than by the route remembering to check — a cron that Vercel retries,
-- or that two regions fire at once, must not be able to send the same tenant
-- the same letter twice.
--
-- ── Why the figures are stored ──────────────────────────────────────────────
--
-- Same reason as `rent_late_warnings`: a notice is a statement about a moment.
-- It said $1,146.34 was owed on 2 December, of which $60 was late fees, and
-- that it would reach $225 by New Year's Eve. All of that stays true after the
-- tenant pays, and recomputing it later would rewrite what we told them. The
-- projection in particular can never be rebuilt — it depends on the rule as it
-- stood that day.
--
-- `day_index` is how many consecutive days this person has now been written to.
-- It is what makes the sequence legible to a landlord ("day 9 of chasing this"),
-- and deriving it by counting rows would make every read a window function over
-- a growing table. It deliberately does *not* reach the email: how late the rent
-- is, is the tenant's own fact, where how long we have been writing is ours and
-- tells them nothing — see `stageOf` in `src/lib/pastDueEmails.ts`.

create table if not exists public.rent_past_due_notices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users (id) on delete cascade,

  plan_id uuid references public.payment_plans (id) on delete cascade,
  -- The payer written to. This plus `as_of` is the claim; see the note above.
  plan_tenant_id uuid not null references public.payment_plan_tenants (id) on delete cascade,
  lease_id uuid references public.leases (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,

  -- The billing day the figures were judged against, in America/Phoenix
  -- (`billingToday`). Never the server's date: rent due on the 1st is not late
  -- until the 2nd *where the property is*, and a UTC date makes it late at 5pm
  -- on the 1st — which would send this notice a day early, every month.
  as_of date not null,

  -- The rent charge whose miss triggered the notice. Nullable so a notice
  -- survives an early termination voiding the row it was about.
  missed_payment_id uuid references public.scheduled_payments (id) on delete set null,
  missed_due_date date,

  -- The snapshot, held apart because a tenant who disputes a fee is not
  -- disputing the rent.
  rent_due numeric(10,2) not null default 0 check (rent_due >= 0),
  charge_due numeric(10,2) not null default 0 check (charge_due >= 0),
  late_fee_due numeric(10,2) not null default 0 check (late_fee_due >= 0),
  total_due numeric(10,2) not null default 0 check (total_due >= 0),
  days_late integer not null default 0 check (days_late >= 0),

  -- What we told them it would cost if nothing changed: the fee total 30 days
  -- out, and the daily rate behind it. Quoted from the lease's own rule, so a
  -- tenant can check the arithmetic — and unreproducible later, because the
  -- rule may change.
  projected_fee_30d numeric(10,2) not null default 0 check (projected_fee_30d >= 0),
  fee_per_day numeric(10,2) not null default 0 check (fee_per_day >= 0),

  -- Consecutive days chased, 1 on the first notice.
  day_index integer not null default 1 check (day_index >= 1),

  -- Whether the mail actually left. A landlord who believes a tenant has been
  -- notified daily for a week, when every send bounced, is worse off than one
  -- who can see it.
  --
  -- `pending` exists because the row is written *before* the send: the unique
  -- index below is the only thing that can reliably stop a retried or
  -- double-fired cron posting the same dunning letter twice, and it can only do
  -- that if the claim lands first. The route then settles the row to 'sent' or
  -- 'failed'. A row left at 'pending' means the process died mid-send — which is
  -- a thing worth being able to see, rather than a state to pretend away.
  email_status text not null default 'pending'
    constraint rent_past_due_notices_status_check
      check (email_status in ('pending', 'sent', 'failed')),
  recipient_email text,
  created_at timestamptz not null default now()
);

-- The claim. One notice per payer per billing day, and the route leans on this
-- rather than on its own bookkeeping.
create unique index if not exists rent_past_due_notices_claim_idx
  on public.rent_past_due_notices (plan_tenant_id, as_of);

-- "Has this tenant been chased, and for how long?" — the only other question
-- asked of this table.
create index if not exists rent_past_due_notices_payer_idx
  on public.rent_past_due_notices (plan_tenant_id, as_of desc);
create index if not exists rent_past_due_notices_owner_idx
  on public.rent_past_due_notices (owner_id, created_at desc);

comment on table public.rent_past_due_notices is
  'One daily past-due rent notice to one payer. Keyed (plan_tenant_id, as_of) because the notice repeats daily while the balance stands but must never repeat within a day; the money columns are a snapshot of what the tenant was told and must never be recomputed.';

-- ── RLS ──────────────────────────────────────────────────────────────────────
-- Owner-reads-own. Every write is the cron's, through the service role: there
-- is no path by which a browser should be inserting a notice row.
alter table public.rent_past_due_notices enable row level security;

drop policy if exists "Owners read own past due notices" on public.rent_past_due_notices;
create policy "Owners read own past due notices"
  on public.rent_past_due_notices for select
  using (owner_id = auth.uid());

-- ── Grants ───────────────────────────────────────────────────────────────────
-- Required in the same migration that creates the table: Supabase stopped
-- auto-granting new tables on 30 Oct 2026, and an ungranted table answers
-- `permission denied` to supabase-js however permissive its RLS is.
--
-- Deliberately narrow, and `npm run verify:grants` reports it as such rather
-- than failing it. No `anon`: a logged-out visitor must never read who is
-- behind on their rent. `select` only for `authenticated`, because the writes
-- are the service role's — see the RLS note.
grant select on public.rent_past_due_notices to authenticated;
grant all on public.rent_past_due_notices to service_role;
