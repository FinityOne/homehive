-- Part payments on rent, recorded per payment rather than per charge.
--
-- ── Why a table and not just `paid_amount` ─────────────────────────────────
--
-- Until now a tenant paid a rent row or did not: settlement wrote
-- `paid_amount = amount`, which is absolute and therefore idempotent — the
-- webhook and the browser's confirm call can both run it and the row lands on
-- the same figure.
--
-- Letting a tenant pay *part* of a month (the point of the whole flexible
-- payment flow: "pay what I can toward November, skip the late fee") breaks
-- that, because the write stops being absolute. `paid_amount = paid_amount +
-- 300` run twice books $600, and the two settlement passes are not merely
-- possible but guaranteed — the ACH path runs once on `processing` and again
-- when the money lands days later. The same problem the late fee had when it
-- became payable on its own, and the same shape of answer:
--
--   • one row per (charge, intent), unique, so exactly one caller may apply a
--     given installment however many times settlement runs;
--   • a bounce can be un-applied by its own recorded amount, rather than by
--     guessing which of several payments a `paid_amount` came from;
--   • the landlord gets a real record of each installment — the date, the
--     method and what it cost to send — instead of a total they cannot
--     reconcile against a bank statement.
--
-- `scheduled_payments.paid_amount` stays the authoritative running total that
-- every landlord surface, the rent roll and `financialsRollup` already read;
-- nothing there changes. A row part-paid reads `status = 'partial'`, which has
-- been in the status constraint since `20260831000000` and which no surface
-- treats as settled — deliberately, because part-paid rent is still owed and
-- still accruing its late fee.
--
-- A payment that covers a charge's whole remaining balance does *not* come
-- through here. That is still the absolute `paid_amount = amount` write, which
-- needs no claim, so the proven full-payment path is untouched.

create table if not exists public.rent_installments (
  id                       uuid          primary key default gen_random_uuid(),
  scheduled_payment_id     uuid          not null
    references public.scheduled_payments (id) on delete cascade,
  -- Denormalised so a landlord-scoped query does not have to walk back through
  -- the charge, and so RLS can key on it exactly as `late_fee_payments` does.
  plan_id                  uuid          not null
    references public.payment_plans (id) on delete cascade,
  stripe_payment_intent_id text          not null,
  -- Dollars, like every other money column in this schema. This is rent only:
  -- a late fee paid in the same payment is its own row in `late_fee_payments`,
  -- and the tenant's surcharge is below rather than inside it.
  amount                   numeric(12,2) not null check (amount > 0),
  -- The surcharge the tenant paid to send it. A cost, never landlord income —
  -- the same reason `processing_fee` sits on the charge rows.
  processing_fee           numeric(12,2) not null default 0,
  method                   text,
  -- 'paid' once the money has landed, 'processing' while an ACH debit clears.
  -- An installment still clearing must not be added to `paid_amount`: if it
  -- bounces the rent was never paid, and a tenant watching their balance drop
  -- and then climb again has been told two different things.
  status                   text          not null default 'paid',
  settled_at               timestamptz,
  created_at               timestamptz   not null default now(),
  constraint rent_installments_status_check
    check (status in ('paid', 'processing')),
  -- The idempotency key. Two settlement runs for one intent cannot both apply.
  constraint rent_installments_once
    unique (scheduled_payment_id, stripe_payment_intent_id)
);

comment on table public.rent_installments is
  'One row per part payment of a rent charge. Unique (scheduled_payment_id, stripe_payment_intent_id) makes settlement idempotent; scheduled_payments.paid_amount remains the running total. Payments that cover a charge in full do not appear here.';
comment on column public.rent_installments.amount is
  'Rent dollars collected by this installment. Added to scheduled_payments.paid_amount when the row is first claimed as paid, and taken back off if the debit later bounces.';
comment on column public.rent_installments.status is
  'paid = the money landed and paid_amount includes it. processing = an ACH debit is still clearing and paid_amount deliberately does not.';

create index if not exists rent_installments_charge_idx
  on public.rent_installments (scheduled_payment_id);
create index if not exists rent_installments_plan_idx
  on public.rent_installments (plan_id, created_at desc);

alter table public.rent_installments enable row level security;

-- A landlord may read installments on their own plans, keyed on
-- `payment_plans.owner_id` exactly as the `owner_all` policies on
-- `scheduled_payments`, `late_fee_payments` and `late_fee_waivers` are. Writes
-- come only from settlement under the service role, which bypasses RLS, so
-- there is deliberately no insert or update policy.
drop policy if exists "owner_all" on public.rent_installments;
create policy "owner_all"
  on public.rent_installments for select
  using (
    plan_id in (
      select p.id from public.payment_plans p where p.owner_id = auth.uid()
    )
  );

-- Supabase stopped auto-granting on new public tables (30 Oct 2026): without
-- this the table answers `permission denied` however permissive the policy
-- above is. See `npm run verify:grants`.
grant all on public.rent_installments to anon, authenticated, service_role;
