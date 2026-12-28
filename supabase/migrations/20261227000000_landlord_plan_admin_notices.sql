-- "A landlord just paid" — the admin notice, and the record that it went out.
--
-- Two paths activate a plan: the Stripe webhook (`checkout.session.completed`)
-- and the success redirect that confirms the same session synchronously so the
-- portal unlocks without waiting. Both are deliberate (see landlordPlanServer),
-- both upsert the same plan row harmlessly — but an *email* is not idempotent.
-- Whichever lands first claims the send here; the other finds the row taken and
-- sends nothing.
--
-- The claim key is (subscription, plan) rather than the subscription alone, so
-- a landlord who later moves to a different tier on the same subscription earns
-- a fresh notice, while a renewal of the tier they are already on does not.

create table if not exists public.landlord_plan_admin_notices (
  id                     uuid        primary key default gen_random_uuid(),
  landlord_id            uuid        not null references auth.users (id) on delete cascade,
  -- The Stripe subscription being paid for. Text, not a reference: Stripe owns
  -- these ids and we only ever compare them for equality.
  stripe_subscription_id text        not null,
  plan_type              text        not null,
  -- Which of the two activation paths won the claim, kept so a missing email
  -- can be traced to the path that should have sent it.
  source                 text        not null default 'webhook',
  -- Denormalised so this log answers "who was told, and what did it say?"
  -- without replaying a landlord's portfolio against rows that have since moved.
  recipients             text[]      not null default '{}',
  property_count         integer,
  sent_at                timestamptz,
  claimed_at             timestamptz not null default now(),
  constraint landlord_plan_admin_notices_source_check
    check (source in ('webhook', 'confirm'))
);

comment on table public.landlord_plan_admin_notices is
  'One row per admin "landlord paid" notice. The unique index on (stripe_subscription_id, plan_type) is the claim that makes the send happen once across the webhook and the checkout confirm.';
comment on column public.landlord_plan_admin_notices.sent_at is
  'Null means the claim was taken but Resend never confirmed — the notice was lost, not merely unsent.';

create unique index if not exists landlord_plan_admin_notices_once
  on public.landlord_plan_admin_notices (stripe_subscription_id, plan_type);

create index if not exists landlord_plan_admin_notices_landlord_idx
  on public.landlord_plan_admin_notices (landlord_id, claimed_at desc);

alter table public.landlord_plan_admin_notices enable row level security;

-- Claimed and written only by the two server routes under the service role, so
-- that is the only grant — deliberately narrower than the schema default. The
-- `recipients` column is a list of admin addresses and a landlord has no reason
-- to read it. RLS is on with no policies, which denies anon and authenticated
-- regardless, but the grant is the real gate: PostgREST refuses an ungranted
-- table before RLS is ever consulted.
grant all on public.landlord_plan_admin_notices to service_role;
