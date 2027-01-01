-- Auto-pay: a tenant's standing instruction to charge a saved card or bank
-- account for rent, until the payment plan ends.
--
-- ── Why this is not a Stripe Subscription ───────────────────────────────────
--
-- The obvious reading of "auto-pay subscriptions" is `stripe.subscriptions`
-- with a monthly Price and `cancel_at` on the plan end date. That is the wrong
-- shape for this product, and the reason is the ledger:
--
--   • Rent here is not a fixed price. `apply_plan_utility` folds a utility
--     share into `scheduled_payments.amount` as a DELTA on future unpaid rent,
--     per-payer line items change a payer's monthly total, and an amendment can
--     add or remove a charge mid-tenancy. A Stripe Price would be a second,
--     diverging opinion about what rent is.
--   • `scheduled_payments` is already the one record of what is owed, and the
--     whole settlement chain — part payments in `rent_installments`, late fees
--     derived through `explainLateFee`, waivers, receipts, the landlord's
--     books — hangs off it. A Subscription's invoices would be a parallel
--     source of truth for money, which is the exact class of bug PR #86 and
--     the "Expected vs Collected" fix existed to remove.
--   • The 5-day bank lead time is not expressible as a billing anchor. Auto-pay
--     has to initiate a debit on the 27th *for* rent due on the 1st, and keep
--     calling it the 1st's rent all the way through.
--
-- So Stripe owns exactly what Stripe should own — the credentials. A SetupIntent
-- vaults the card or bank account against a Customer, and the cron then raises
-- an ordinary off-session PaymentIntent per rent row with the same metadata
-- shape `/api/tenant/pay` produces. That means `settleRentPayment` and the
-- webhook settle an auto-payment through the identical path as a manual one,
-- and no surface has to learn that auto-pay exists. This is Stripe's own
-- recommended pattern for variable-amount recurring billing.
--
-- "Ends on the payment plan end date" is then `tenant_autopay.ends_on`, checked
-- on every run, rather than a `cancel_at` we could never see fire.

create table if not exists public.tenant_autopay (
  id uuid primary key default gen_random_uuid(),

  -- One standing instruction per payer. A person on two tenancies makes two
  -- decisions, for the same reason arrears are tracked per lease.
  plan_tenant_id uuid not null unique
    references public.payment_plan_tenants(id) on delete cascade,
  plan_id uuid not null references public.payment_plans(id) on delete cascade,

  -- The auth user who set it up. Authorising an off-session charge is personal,
  -- so the enrolment records who did it rather than inferring it from the email.
  user_id uuid not null,

  -- What Stripe holds. No card or bank number ever reaches this database.
  stripe_customer_id       text not null,
  stripe_payment_method_id text not null,

  method text not null check (method in ('card', 'ach')),

  -- For the sentence the tenant reads ("Visa ending 4242"). Display only —
  -- nothing is ever decided from these.
  brand     text,
  last4     text,
  bank_name text,

  -- `cancelled` is the only off state. A tenant who wants to stop is stopping,
  -- not pausing, and a pause the product cannot explain is a worse promise than
  -- turning it off and back on.
  status text not null default 'active' check (status in ('active', 'cancelled')),

  -- The last due date auto-pay may ever charge for. Derived at enrolment from
  -- the payer's own end date, else the lease's — see `autopayEndsOn`.
  ends_on date not null,

  -- Two consecutive failures cancel the instruction (`cancelled_by = 'system'`).
  -- A dead card retried every month is a monthly email telling a tenant their
  -- rent did not go out, which teaches them to ignore the emails.
  consecutive_failures integer not null default 0,
  last_charge_on date,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by text check (cancelled_by in ('tenant', 'system', 'landlord'))
);

-- The cron's lookup: active instructions that have not run past their end date.
create index if not exists tenant_autopay_active_idx
  on public.tenant_autopay (status, ends_on)
  where status = 'active';

-- One auto-pay attempt per rent row, ever.
--
-- This table is a claim table in the sense `past-due-notices` means it: the row
-- goes in BEFORE the PaymentIntent is created, and the unique index is what
-- makes a retried, double-fired or concurrently-running cron harmless. Charging
-- rent twice is the one failure in this feature that cannot be taken back, so
-- the database refuses it rather than the code remembering not to.
--
-- It also means a month auto-pay FAILED on is never silently retried. That is
-- deliberate: the tenant is emailed, the rent reads as owing again, and they
-- settle it themselves. Auto-pay resumes with the next month's row.
create table if not exists public.autopay_charges (
  id uuid primary key default gen_random_uuid(),
  autopay_id uuid not null references public.tenant_autopay(id) on delete cascade,
  scheduled_payment_id uuid not null
    references public.scheduled_payments(id) on delete cascade,
  plan_tenant_id uuid not null,

  -- The billing day the debit was started, and the rent's own due date. Both,
  -- because for a bank transfer they are five days apart and every sentence the
  -- tenant reads needs the pair.
  charge_date date not null,
  due_date    date not null,

  method    text          not null check (method in ('card', 'ach')),
  amount    numeric(10,2) not null,
  surcharge numeric(10,2) not null,
  total     numeric(10,2) not null,

  status text not null default 'initiated'
    check (status in ('initiated', 'processing', 'paid', 'failed')),
  stripe_payment_intent_id text,
  error text,

  -- When the tenant was told the charge was going out. Null means the notice
  -- never left, which is reported rather than hidden.
  notified_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists autopay_charges_one_per_rent
  on public.autopay_charges (scheduled_payment_id);

create index if not exists autopay_charges_autopay_idx
  on public.autopay_charges (autopay_id, due_date desc);

-- ── Grants ──────────────────────────────────────────────────────────────────
--
-- `revoke all` first, then grant. A default-privileges grant on schema `public`
-- is still in force on this project and runs at CREATE TABLE, handing anon and
-- authenticated full CRUD before any narrower line below is reached; a `grant`
-- only ever adds, so stating the narrow set without revoking would change
-- nothing. See 20261229120000_message_grants_match_intent.sql.
revoke all on public.tenant_autopay   from anon, authenticated;
revoke all on public.autopay_charges  from anon, authenticated;

-- Deliberately NOTHING for anon or authenticated, not even select.
--
-- These rows are the keys to charging somebody's bank account off-session.
-- There is no client read of them: the portal gets its state from
-- GET /api/tenant/autopay, which resolves the payer through `loadTenantIdentity`
-- under the service role — the same rule the leads routes follow. A select
-- grant here would be a second way in that RLS would then be the only thing
-- standing behind.
grant all on public.tenant_autopay  to service_role;
grant all on public.autopay_charges to service_role;

alter table public.tenant_autopay  enable row level security;
alter table public.autopay_charges enable row level security;

-- No policies, on purpose. RLS is on and nothing matches, so every non-service
-- client read and write is denied — the fail-closed shape the messaging tables
-- settled on.

create or replace function public.touch_tenant_autopay()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tenant_autopay_touch on public.tenant_autopay;
create trigger tenant_autopay_touch before update on public.tenant_autopay
  for each row execute function public.touch_tenant_autopay();

drop trigger if exists autopay_charges_touch on public.autopay_charges;
create trigger autopay_charges_touch before update on public.autopay_charges
  for each row execute function public.touch_tenant_autopay();
