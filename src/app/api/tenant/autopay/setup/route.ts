/**
 * POST /api/tenant/autopay/setup
 *
 * Starts the "save my card / bank account" flow: creates (or reuses) the
 * tenant's Stripe Customer and returns a SetupIntent client secret for the
 * browser to collect details into.
 *
 * ── Why a SetupIntent and not a charge ──────────────────────────────────────
 *
 * This is the one place in auto-pay where Stripe holds something we do not. A
 * SetupIntent vaults a payment method against a Customer *without* moving
 * money, which is exactly what enrolling is: permission to charge later. No
 * card number, bank number or mandate ever reaches this database — the
 * instruction stores two Stripe ids and four cosmetic fields (brand, last4,
 * bank name) used only to write "Visa ending 4242" on a page.
 *
 * `usage: 'off_session'` is the load-bearing parameter. It tells Stripe the
 * method will be charged when the tenant is not present, which is what makes
 * the cron's later PaymentIntents succeed without authentication — and, for a
 * bank account, what captures the ACH debit mandate the tenant agrees to in
 * the Stripe element. Collecting a method without it and then charging it
 * off-session is how a card starts failing with `authentication_required` a
 * month after somebody set this up.
 *
 * The tenant is not enrolled by this route. Enrolment happens in
 * POST /api/tenant/autopay once the SetupIntent actually succeeds — a secret
 * handed out is not a saved card, and a tenant who abandons the form must not
 * end up with auto-pay switched on.
 *
 * Body: { planTenantId?: string, method?: 'card' | 'ach' }
 */
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { stripeSecretKey, stripeMode } from '@/lib/stripeEnv'
import { resolveAutopayPayer, ensureStripeCustomer } from '@/lib/autopayServer'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

export async function POST(req: NextRequest) {
  // Same front door as /api/tenant/pay: a misconfigured environment is a clear
  // 503, not an opaque Stripe auth error halfway through a form.
  try {
    stripeSecretKey()
  } catch (e) {
    console.error('[autopay/setup] stripe config', e)
    return Response.json(
      { error: 'Online payments aren\'t switched on yet. Ask your landlord to finish Stripe setup.' },
      { status: 503 },
    )
  }

  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: { user }, error: authErr } = await supabaseAdmin.auth.getUser(token)
  if (authErr || !user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const method: 'card' | 'ach' = body.method === 'ach' ? 'ach' : 'card'

  const { payer, block } = await resolveAutopayPayer(
    supabaseAdmin, user, typeof body.planTenantId === 'string' ? body.planTenantId : null,
  )
  if (block) return Response.json({ error: block.error }, { status: block.status })
  if (!payer) return Response.json({ error: 'No rent account found for you.' }, { status: 404 })

  // An instruction with no end date would be an open-ended standing charge on
  // somebody's bank account. Refused rather than defaulted — see `autopayEndsOn`.
  if (!payer.endsOn) {
    return Response.json(
      {
        error: 'Your lease has no end date on file, so auto-pay can\'t be set up yet. ' +
          'Ask your landlord to add one and try again.',
      },
      { status: 409 },
    )
  }

  const stripe = new Stripe(stripeSecretKey())
  const customerId = await ensureStripeCustomer(stripe, supabaseAdmin, payer, user)

  const intent = await stripe.setupIntents.create({
    customer: customerId,
    // Restricting the type keeps the surcharge honest later: the cron charges
    // at the rate for the method that was actually saved, and a tenant who
    // chose "bank account" cannot end up enrolled on a 5% card rate.
    payment_method_types: method === 'ach' ? ['us_bank_account'] : ['card'],
    usage: 'off_session',
    metadata: {
      type: 'tenant_autopay_setup',
      userId: user.id,
      planTenantId: payer.planTenantId,
      planId: payer.planId,
      method,
      stripeMode: stripeMode(),
    },
  })

  return Response.json({
    clientSecret: intent.client_secret,
    customerId,
    method,
    endsOn: payer.endsOn,
    propertyName: payer.propertyName,
  })
}
