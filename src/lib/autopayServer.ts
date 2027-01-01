/**
 * Auto-pay's server side: who a tenant is, and what their instruction may do.
 *
 * The routes and the cron both need the same four things — the payer row, the
 * plan, the lease that bounds it, and the rent ahead of it — resolved by the
 * same rules the rest of the portal resolves them by. One resolver, for the
 * reason `tenantIdentity.ts` exists: two of them disagreeing is how a tenant
 * ends up looking at, or paying, a housemate's rent.
 *
 * Nothing in here trusts a client. A route passes a user; this decides which
 * payer that is.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import Stripe from 'stripe'
import {
  loadTenantIdentity, tenantNames, payerBelongsToTenant,
} from '@/lib/tenantIdentity'
import { Resend } from 'resend'
import {
  autopayEndsOn, nextAutopayDate,
  type AutopayInstruction, type AutopayRentRow,
} from '@/lib/autopay'
import { stripeSecretKey } from '@/lib/stripeEnv'
import { getSiteUrl } from '@/lib/siteUrl'
import { buildAutopayEnrolledEmail } from '@/lib/autopayEmails'

type DB = SupabaseClient

/** The one payer row auto-pay acts for, with everything that bounds it. */
export type AutopayPayer = {
  planTenantId: string
  planId: string
  name: string
  email: string | null
  status: string
  propertyName: string
  /** The last due date auto-pay may charge. Null when nothing bounds it. */
  endsOn: string | null
  rows: AutopayRentRow[]
}

/** Why a tenant cannot switch auto-pay on. Null when they can. */
export type AutopayBlock = { status: number; error: string }

const num = (v: unknown) => Number(v ?? 0)

/** The lease fields auto-pay bounds itself by. */
type AutopayLease = { id: string; end_date: string | null; is_demo: boolean }

/**
 * Resolve the signed-in user to the payer row auto-pay would act for.
 *
 * Returns at most one. A person on two tenancies has two separate decisions to
 * make and the portal asks about the lease it is showing, so a `planTenantId`
 * may be passed to disambiguate; without one, the single active payer is used
 * and an ambiguous case is refused rather than guessed. Charging the wrong
 * tenancy is not a mistake that can be walked back.
 */
export async function resolveAutopayPayer(
  db: DB,
  user: { id: string; email?: string | null },
  planTenantId?: string | null,
): Promise<{ payer: AutopayPayer | null; block: AutopayBlock | null }> {
  const identity = await loadTenantIdentity(db, user)
  if (!identity) return { payer: null, block: { status: 400, error: 'No email on your account.' } }

  const names = tenantNames(identity)
  const { data: byEmail } = await db
    .from('payment_plan_tenants')
    .select('id, plan_id, name, email, status, end_date, termination_date')
    .ilike('email', identity.email)
  const byName = names.length > 0
    ? (await db
        .from('payment_plan_tenants')
        .select('id, plan_id, name, email, status, end_date, termination_date')
        .in('name', names)).data ?? []
    : []

  const seen = new Set<string>()
  let mine = [...(byEmail ?? []), ...byName]
    .filter(pt => {
      if (seen.has(pt.id)) return false
      seen.add(pt.id)
      return payerBelongsToTenant(pt, identity, names)
    })

  if (mine.length === 0) {
    return { payer: null, block: { status: 404, error: 'No rent account found for you.' } }
  }

  if (planTenantId) {
    mine = mine.filter(pt => pt.id === planTenantId)
    if (mine.length === 0) {
      return { payer: null, block: { status: 403, error: 'That rent account isn\'t yours.' } }
    }
  } else {
    // A terminated payer's rows stay on the schedule; their debt is settled
    // elsewhere and is not something to set a standing charge against.
    const active = mine.filter(pt => pt.status === 'active')
    if (active.length > 0) mine = active
  }

  if (mine.length > 1) {
    return {
      payer: null,
      block: {
        status: 409,
        error: 'You\'re on more than one tenancy — open the lease you want auto-pay for and try again.',
      },
    }
  }

  const pt = mine[0]

  const { data: plan } = await db
    .from('payment_plans')
    .select('id, name, lease_id, property:properties ( name ), lease:leases ( id, end_date, is_demo )')
    .eq('id', pt.plan_id)
    .maybeSingle()

  if (!plan) return { payer: null, block: { status: 404, error: 'No payment plan found.' } }

  // PostgREST returns an embedded row as an object or a single-element array
  // depending on how it infers the relationship, so both shapes are accepted.
  const one = <T,>(v: T | T[] | null | undefined): T | null =>
    (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))
  const lease = one<AutopayLease>(plan.lease as AutopayLease | AutopayLease[] | null)

  // A demo lease is rehearsal data. Charging a real card against it is the one
  // failure in this feature that cannot be taken back, so it is refused here as
  // well as in `/api/tenant/pay`.
  if (lease?.is_demo) {
    return { payer: null, block: { status: 409, error: 'That lease is a demo lease — nothing is charged on it.' } }
  }

  const { data: rowData } = await db
    .from('scheduled_payments')
    .select('id, due_date, amount, paid_amount, status')
    .eq('plan_tenant_id', pt.id)
    .order('due_date', { ascending: true })

  return {
    payer: {
      planTenantId: pt.id,
      planId: pt.plan_id,
      name: pt.name ?? 'Tenant',
      email: pt.email ?? identity.email,
      status: pt.status ?? 'active',
      propertyName: one<{ name: string }>(plan.property as { name: string } | { name: string }[] | null)?.name ?? plan.name,
      endsOn: autopayEndsOn(pt, lease),
      rows: (rowData ?? []).map(r => ({
        id: r.id,
        due_date: r.due_date,
        amount: num(r.amount),
        paid_amount: num(r.paid_amount),
        status: r.status,
      })),
    },
    block: null,
  }
}

/** The saved instruction for a payer, if there is a live one. */
export async function loadInstruction(
  db: DB,
  planTenantId: string,
): Promise<AutopayInstruction | null> {
  const { data } = await db
    .from('tenant_autopay')
    .select('*')
    .eq('plan_tenant_id', planTenantId)
    .maybeSingle()
  if (!data) return null
  return {
    ...data,
    consecutive_failures: num(data.consecutive_failures),
  } as AutopayInstruction
}

/**
 * The tenant's Stripe Customer, made once and reused.
 *
 * Auto-pay needs a Customer because a payment method can only be saved against
 * one — a bare PaymentMethod cannot be charged off-session. The id is stored on
 * the instruction, so a tenant who turns auto-pay off and on again keeps the
 * same customer record and Stripe's own history of them stays in one place.
 */
export async function ensureStripeCustomer(
  stripe: Stripe,
  db: DB,
  payer: AutopayPayer,
  user: { id: string; email?: string | null },
): Promise<string> {
  const existing = await loadInstruction(db, payer.planTenantId)
  if (existing?.stripe_customer_id) return existing.stripe_customer_id

  const customer = await stripe.customers.create({
    email: payer.email ?? user.email ?? undefined,
    name: payer.name,
    metadata: {
      type: 'tenant_autopay',
      userId: user.id,
      planTenantId: payer.planTenantId,
      planId: payer.planId,
    },
  })
  return customer.id
}

/** Card brand / bank name / last4, for the sentence the tenant reads. */
export function describePaymentMethod(pm: Stripe.PaymentMethod): {
  method: 'card' | 'ach'
  brand: string | null
  last4: string | null
  bank_name: string | null
} {
  if (pm.type === 'us_bank_account') {
    return {
      method: 'ach',
      brand: null,
      last4: pm.us_bank_account?.last4 ?? null,
      bank_name: pm.us_bank_account?.bank_name ?? null,
    }
  }
  return {
    method: 'card',
    brand: pm.card?.brand ?? null,
    last4: pm.card?.last4 ?? null,
    bank_name: null,
  }
}

/**
 * Write the instruction.
 *
 * An upsert on `plan_tenant_id`, because re-enrolling is the same decision as
 * enrolling: a tenant who switches from a card to a bank account has one
 * standing instruction, not two. Re-enrolment also clears
 * `consecutive_failures` — the point of fixing your card is that the count
 * starts again.
 */
export async function saveInstruction(
  db: DB,
  input: {
    payer: AutopayPayer
    userId: string
    customerId: string
    paymentMethodId: string
    endsOn: string
  } & ReturnType<typeof describePaymentMethod>,
): Promise<AutopayInstruction | null> {
  const { data, error } = await db
    .from('tenant_autopay')
    .upsert({
      plan_tenant_id: input.payer.planTenantId,
      plan_id: input.payer.planId,
      user_id: input.userId,
      stripe_customer_id: input.customerId,
      stripe_payment_method_id: input.paymentMethodId,
      method: input.method,
      brand: input.brand,
      last4: input.last4,
      bank_name: input.bank_name,
      status: 'active',
      ends_on: input.endsOn,
      consecutive_failures: 0,
      cancelled_at: null,
      cancelled_by: null,
    }, { onConflict: 'plan_tenant_id' })
    .select()
    .maybeSingle()

  if (error) {
    console.error('[autopay] save failed', error.message)
    return null
  }
  return data ? ({ ...data, consecutive_failures: num(data.consecutive_failures) } as AutopayInstruction) : null
}

/**
 * Enrol a tenant onto auto-pay using the method they just paid with.
 *
 * The one implementation of the "save this for future rent" door, called both
 * by POST /api/tenant/autopay (when the sheet reports the payment itself) and
 * by POST /api/tenant/pay/confirm (the backstop, for a tenant who closes the
 * tab). Running twice is harmless: `saveInstruction` upserts on the payer, so
 * a second call rewrites the same row rather than creating a second
 * instruction.
 *
 * It returns rather than throws for the caller's benefit — the tenant's rent
 * has already been paid by the time this runs, so nothing here may turn a
 * successful payment into a failed response.
 */
export async function enrolFromPaymentIntent(
  db: DB,
  user: { id: string; email?: string | null },
  pi: Stripe.PaymentIntent,
): Promise<{ enrolled: boolean; error?: string; firstDueDate?: string | null }> {
  const { payer, block } = await resolveAutopayPayer(db, user, null)
  if (block || !payer) return { enrolled: false, error: block?.error ?? 'No rent account found.' }
  if (!payer.endsOn) {
    return { enrolled: false, error: 'Your lease has no end date on file, so auto-pay can\'t be set up yet.' }
  }

  const paymentMethodId = typeof pi.payment_method === 'string'
    ? pi.payment_method : pi.payment_method?.id ?? null
  const customerId = typeof pi.customer === 'string' ? pi.customer : pi.customer?.id ?? null
  if (!paymentMethodId || !customerId) {
    return { enrolled: false, error: 'Those details weren\'t saved. Set auto-pay up from your payments page.' }
  }

  const stripe = new Stripe(stripeSecretKey())
  const pm = await stripe.paymentMethods.retrieve(paymentMethodId)
  const described = describePaymentMethod(pm)

  const instruction = await saveInstruction(db, {
    payer,
    userId: user.id,
    customerId,
    paymentMethodId,
    endsOn: payer.endsOn,
    ...described,
  })
  if (!instruction) return { enrolled: false, error: 'Couldn\'t switch auto-pay on.' }

  const next = nextAutopayDate(instruction, payer.rows)

  // Tell them it is on. Best-effort, like every other send in this feature: an
  // instruction that exists but was not announced is a real state, visible on
  // the page, and is never a reason to undo the enrolment.
  if (payer.email && process.env.RESEND_API_KEY) {
    const built = buildAutopayEnrolledEmail({
      tenantName: payer.name,
      propertyName: payer.propertyName,
      method: instruction,
      firstDueDate: next?.dueDate ?? null,
      endsOn: instruction.ends_on,
      siteUrl: getSiteUrl(),
    })
    try {
      const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
        from: 'HomeHive <hello@homehive.live>',
        to: payer.email, subject: built.subject, html: built.html, text: built.text,
      })
      if (error) throw new Error(error.message)
    } catch (e) {
      console.error('[autopay] enrolled email failed', e)
    }
  }

  return { enrolled: true, firstDueDate: next?.dueDate ?? null }
}
