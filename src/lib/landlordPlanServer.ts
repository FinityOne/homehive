import Stripe from 'stripe'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  PLANS,
  type PlanTier,
  isPlanTier,
  propertyLimitFor,
  planGrantsAccess,
} from '@/lib/landlordPlans'
import { FREE_PROPERTY_LIMIT } from '@/lib/landlordAccess'
import { notifyAdminPurchase } from '@/lib/purchaseNotify'

/**
 * Server-side plumbing for landlord plans: reading the plan a landlord is on,
 * counting what they have, and making sure Stripe has a price to charge.
 *
 * Every plan decision in the app funnels through `loadPlanState` so the answer
 * is the same whether it is asked by the portal gate, the checkout route or the
 * property creator.
 */

export function supabaseAdmin(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

export type PlanRow = {
  plan_type: string
  status: string
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  current_period_end: string | null
  property_limit: number | null
}

export type PlanState = {
  plan: PlanRow | null
  /** True when the landlord is being paid for: publishing and the full portal. */
  hasAccess: boolean
  /** Live (non-archived) properties they own right now. */
  propertyCount: number
  /** What their *plan* covers. 0 when they have no plan — a plan fact, not a cap. */
  propertyLimit: number
  /**
   * What they may actually build right now: the plan's allowance when paying,
   * the free ceiling when not. Building is free (see landlordAccess.ts), so
   * this is the only number the create path should check.
   */
  propertyAllowance: number
  /** Whether one more would fit inside `propertyAllowance`. */
  canAddProperty: boolean
  /** Only a paid plan puts a listing in front of students. */
  canPublish: boolean
}

const PLAN_COLUMNS =
  'plan_type, status, stripe_customer_id, stripe_subscription_id, current_period_end, property_limit'

/** The same query without `property_limit`, for a database that predates it. */
const PLAN_COLUMNS_LEGACY =
  'plan_type, status, stripe_customer_id, stripe_subscription_id, current_period_end'

/**
 * Read the plan row, surviving a database that has not run the migration yet.
 *
 * If `property_limit` is missing, PostgREST fails the whole select — which
 * would read as "no plan" and bounce every landlord on the platform to the
 * paywall. One retry without that column turns a site-wide outage into a
 * missing override nobody has set anyway.
 */
async function readPlanRow(db: SupabaseClient, landlordId: string): Promise<PlanRow | null> {
  const { data, error } = await db
    .from('landlord_plans').select(PLAN_COLUMNS).eq('landlord_id', landlordId).maybeSingle()

  if (!error) return (data as PlanRow | null) ?? null

  if (error.code === '42703' || /property_limit/.test(error.message ?? '')) {
    console.warn('[plans] landlord_plans.property_limit is missing — run the self-serve migration')
    const { data: legacy } = await db
      .from('landlord_plans').select(PLAN_COLUMNS_LEGACY).eq('landlord_id', landlordId).maybeSingle()
    return legacy ? { ...(legacy as Omit<PlanRow, 'property_limit'>), property_limit: null } : null
  }

  console.error('[plans] could not read landlord_plans:', error)
  return null
}

export async function loadPlanState(db: SupabaseClient, landlordId: string): Promise<PlanState> {
  const [row, { count }] = await Promise.all([
    readPlanRow(db, landlordId),
    db.from('properties').select('id', { count: 'exact', head: true })
      .eq('owner_id', landlordId).is('archived_at', null),
  ])
  const hasAccess = planGrantsAccess(row?.plan_type, row?.status)
  const propertyCount = count ?? 0
  // No plan means no plan allowance, even if an old row carries a stale limit.
  const propertyLimit = hasAccess ? propertyLimitFor(row?.plan_type, row?.property_limit) : 0
  // ...but no plan does not mean no building. An unpaid landlord gets the free
  // ceiling so the work comes before the payment, which is the whole point of
  // the free tier.
  const propertyAllowance = hasAccess ? propertyLimit : FREE_PROPERTY_LIMIT

  return {
    plan: row,
    hasAccess,
    propertyCount,
    propertyLimit,
    propertyAllowance,
    canAddProperty: propertyCount < propertyAllowance,
    canPublish: hasAccess,
  }
}

/**
 * The Stripe Price for a tier, created on first use.
 *
 * Deriving the catalogue from `PLANS` rather than from four more environment
 * variables per mode is what makes this work in a fresh sandbox and in live
 * without anyone wiring price IDs by hand. `lookup_key` is unique per account,
 * so this is idempotent: the first call creates, every later call finds.
 */
export async function ensurePrice(stripe: Stripe, tier: PlanTier): Promise<string> {
  const def = PLANS[tier]

  const existing = await stripe.prices.list({
    lookup_keys: [def.lookupKey],
    active: true,
    limit: 1,
    expand: ['data.product'],
  })
  if (existing.data[0]) return existing.data[0].id

  // Reuse the product across price versions so a price change does not litter
  // the dashboard with near-identical products.
  const products = await stripe.products.search({
    query: `metadata['homehive_tier']:'${tier}'`,
    limit: 1,
  })
  const product =
    products.data[0] ??
    (await stripe.products.create({
      name: `HomeHive ${def.name}`,
      description: def.tagline,
      metadata: { homehive_tier: tier },
    }))

  const price = await stripe.prices.create({
    product: product.id,
    currency: 'usd',
    unit_amount: def.priceCents,
    recurring: { interval: 'month' },
    lookup_key: def.lookupKey,
    metadata: { homehive_tier: tier },
  })
  return price.id
}

/** The landlord's Stripe customer, reused across checkout, portal and upgrades. */
export async function ensureCustomer(
  stripe: Stripe,
  db: SupabaseClient,
  user: { id: string; email?: string | null }
): Promise<string> {
  const { data } = await db
    .from('landlord_plans')
    .select('stripe_customer_id')
    .eq('landlord_id', user.id)
    .maybeSingle()

  if (data?.stripe_customer_id) return data.stripe_customer_id

  const customer = await stripe.customers.create({
    email: user.email ?? undefined,
    metadata: { landlordId: user.id },
  })
  return customer.id
}

/**
 * Write a subscription's current state onto the landlord's plan row.
 *
 * Called from the webhook and from the post-checkout confirm, which is
 * deliberate belt-and-braces: a landlord who has just paid should see their
 * portal unlock on the redirect, not whenever the webhook lands.
 */
export async function syncSubscription(
  db: SupabaseClient,
  landlordId: string,
  tier: string,
  sub: Stripe.Subscription
): Promise<void> {
  const status =
    sub.status === 'active' || sub.status === 'trialing' ? 'active'
    : sub.status === 'past_due' || sub.status === 'unpaid' ? 'past_due'
    : 'cancelled'

  const periodEnd =
    (sub as unknown as { current_period_end?: number }).current_period_end ??
    sub.items.data[0]?.current_period_end

  // What the row said *before* this write, which is the only way to tell a sale
  // from the second copy of one. Read before the upsert, used after it.
  const prior = await readPlanRow(db, landlordId)

  await db.from('landlord_plans').upsert({
    landlord_id: landlordId,
    plan_type: tier,
    status,
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripe_subscription_id: sub.id,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    // A paid tier gets the tier's own allowance — this clears any grandfathered
    // override, which is the point of upgrading.
    property_limit: null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'landlord_id' })

  await announceSubscription(db, { landlordId, tier, sub, status, periodEnd, prior })
}

/** Which kind of money event this write represents, if any. */
export type SubscriptionEvent = 'new' | 'changed' | 'renewed' | 'past_due'

/**
 * Decide what the admin should be told, from the row before and after.
 *
 * Everything here is a comparison rather than a Stripe event type, because both
 * callers arrive with `customer.subscription.updated`-shaped data and neither
 * can say on its own whether this is a first purchase, an upgrade, a renewal or
 * simply the other caller repeating itself. Returning null is the common case:
 * most syncs restate what the row already said.
 */
export function subscriptionEvent(
  prior: PlanRow | null,
  next: { tier: string; status: string; periodEnd?: number | null; subId: string },
): SubscriptionEvent | null {
  if (next.status === 'past_due') return 'past_due'
  if (next.status !== 'active') return null   // a cancellation is not a purchase

  const wasActive = prior?.status === 'active' && prior.stripe_subscription_id === next.subId
  if (!wasActive) return 'new'
  if (prior.plan_type !== next.tier) return 'changed'

  // Same tier, same subscription: a renewal is the period moving on. Stripe
  // sends the updated subscription with the next period's end, so an advancing
  // end date is the charge, and an unchanged one is the duplicate call.
  const priorEnd = prior.current_period_end ? Date.parse(prior.current_period_end) : null
  const nextEnd = next.periodEnd ? next.periodEnd * 1000 : null
  if (priorEnd != null && nextEnd != null && nextEnd > priorEnd) return 'renewed'
  return null
}

/**
 * Tell the admin about a subscription, exactly once.
 *
 * The claim is a conditional update on the plan row: two callers racing with
 * the same key are serialised by Postgres, the second re-reads the row under
 * READ COMMITTED, finds the key already there and matches no rows. See the
 * `admin_notified_key` migration for why this lives on the row rather than in a
 * table of its own.
 */
async function announceSubscription(
  db: SupabaseClient,
  input: {
    landlordId: string
    tier: string
    sub: Stripe.Subscription
    status: string
    periodEnd?: number | null
    prior: PlanRow | null
  },
): Promise<void> {
  const { landlordId, tier, sub, status, periodEnd, prior } = input

  const event = subscriptionEvent(prior, { tier, status, periodEnd, subId: sub.id })
  if (!event) return

  // Only ever colons and alphanumerics, so it is safe inside a PostgREST `or`
  // filter — a comma in here would be read as another filter.
  const key = `${event}:${sub.id}:${periodEnd ?? 0}:${tier}`

  const { data: claimed, error: claimErr } = await db
    .from('landlord_plans')
    .update({ admin_notified_key: key })
    .eq('landlord_id', landlordId)
    .or(`admin_notified_key.is.null,admin_notified_key.neq.${key}`)
    .select('landlord_id')
    .maybeSingle()

  if (claimErr) {
    // A database that has not run the migration yet must not swallow a sale.
    // Announcing it twice is a worse email and a better outcome than silence.
    if (claimErr.code === '42703') {
      console.warn('[plans] landlord_plans.admin_notified_key is missing — run the migration; the admin notice may double')
    } else {
      console.error('[plans] admin notice claim failed', landlordId, claimErr.message)
      return
    }
  } else if (!claimed) {
    return   // somebody else announced this one
  }

  const def = isPlanTier(tier) ? PLANS[tier] : null
  const priorDef = prior?.plan_type && isPlanTier(prior.plan_type) ? PLANS[prior.plan_type] : null
  // What Stripe is actually charging, which is the honest figure even if the
  // catalogue has moved on since they subscribed.
  const amountCents = sub.items.data[0]?.price?.unit_amount ?? def?.priceCents ?? null
  const planName = def?.name ?? tier

  const { data: profile } = await db
    .from('profiles').select('full_name, email').eq('id', landlordId).maybeSingle()

  const renews = periodEnd
    ? new Date(periodEnd * 1000).toLocaleDateString('en-US', {
        timeZone: 'America/Phoenix', month: 'short', day: 'numeric', year: 'numeric',
      })
    : '—'

  const { count: propertyCount } = await db
    .from('properties').select('id', { count: 'exact', head: true })
    .eq('owner_id', landlordId).is('archived_at', null)

  await notifyAdminPurchase({
    kind:
      event === 'new' ? 'Landlord plan'
      : event === 'changed' ? 'Plan change'
      : event === 'renewed' ? 'Plan renewal'
      : 'Plan past due',
    flavour: event === 'past_due' ? 'failed' : 'received',
    what:
      event === 'changed' && priorDef && priorDef.tier !== tier
        ? `${priorDef.name} → ${planName}`
        : event === 'renewed' ? `another month of ${planName}`
        : `${planName}, monthly`,
    amountCents,
    buyer: {
      role: 'Landlord',
      name: (profile?.full_name as string | null) ?? null,
      email: (profile?.email as string | null) ?? null,
      id: landlordId,
    },
    rows: [
      { label: 'Plan', value: planName },
      { label: 'Properties', value: String(propertyCount ?? 0) },
      { label: event === 'past_due' ? 'Period ends' : 'Renews', value: renews },
    ],
    reference: sub.id,
    ctaLabel: 'Open the landlord books',
    ctaPath: '/admin/payments?tab=landlords',
  })
}
