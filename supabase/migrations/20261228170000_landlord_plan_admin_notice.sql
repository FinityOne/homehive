-- One admin email per subscription event, not two.
--
-- A landlord's plan is written by two callers that fire within a second of each
-- other on every purchase: the Stripe webhook and the success redirect's
-- confirm call. Both compute the same "this is new" answer from the same prior
-- row, so without a claim the admin gets the sale announced twice.
--
-- Featured Boost and rent payments each already have somewhere to claim from
-- (the boost row's pending→paid update, `rent_payment_notifications`). A
-- subscription had nowhere, so it claims against its own plan row: the notice
-- is sent only by whoever wins a conditional update onto this column, which
-- Postgres serialises for us.
--
-- The key is `<event>:<subscription>:<period end>:<tier>` — one notice per
-- billing period per tier, so a renewal is announced and a repeated webhook for
-- the same period is not.
alter table public.landlord_plans
  add column if not exists admin_notified_key text;

comment on column public.landlord_plans.admin_notified_key is
  'The last subscription event announced to the admin. Written only as a claim, by syncSubscription.';
