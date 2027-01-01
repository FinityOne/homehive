/**
 * POST /api/tenant/pay
 *
 * Creates a Stripe PaymentIntent for rent the signed-in tenant owes.
 *
 * The client sends only which rows it wants to pay and by which method. Every
 * amount is recomputed here from the database — a client that asks to pay $1
 * against a $795 charge gets billed $795, and the surcharge is applied server
 * side so it can't be edited away in the browser.
 */
import Stripe from 'stripe'
import { createHash } from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import {
  computeFee, amountDue, MIN_CHARGE_CENTS, lateFeeOutstanding, billingToday,
  achEligibility, ACH_LEAD_DAYS,
  type PayMethod, type LateFeeRuleLike,
} from '@/lib/rentPayments'
import { stripeSecretKey, stripeMode } from '@/lib/stripeEnv'
import { loadTenantIdentity, tenantNames, payerBelongsToTenant } from '@/lib/tenantIdentity'
import { resolveAutopayPayer, ensureStripeCustomer } from '@/lib/autopayServer'

function getStripe() { return new Stripe(stripeSecretKey()) }

/** Dollars, for a sentence shown to the tenant. */
const money = (n: number) => `$${n.toFixed(2)}`

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

export async function POST(req: NextRequest) {
  // Resolve the key up front so a misconfigured environment fails as a clear
  // 503 rather than an opaque Stripe auth error mid-flow.
  try {
    stripeSecretKey()
  } catch (e) {
    console.error('[tenant/pay] stripe config', e)
    return Response.json(
      { error: 'Online payments aren\'t switched on yet. Ask your landlord to finish Stripe setup.' },
      { status: 503 }
    )
  }

  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: { user }, error: authErr } = await supabaseAdmin.auth.getUser(token)
  if (authErr || !user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const method: PayMethod = body.method === 'ach' ? 'ach' : 'card'

  /**
   * What the tenant chose to pay, and how much of each.
   *
   * `items` is the flexible form: `[{ kind, id, amount? }]`, where a missing or
   * zero `amount` means "all of it". It exists because rent, one-off charges
   * and late fees are separate obligations that a tenant settles the way they
   * settle a credit card — some now, some later, in whatever order they can
   * afford — and a flow that can only say "everything owed" cannot express
   * that. The id-only arrays are still accepted and still mean "in full", so
   * reminder links and any page that has not been redeployed keep working.
   *
   * Every amount here is a *request*. It is clamped below to what the database
   * says is actually outstanding, so asking to pay $5,000 toward a $795 month
   * pays $795, and asking to pay $1 pays $1.
   */
  const requested = new Map<string, number | undefined>()
  const want = (kind: string, id: string, amount: unknown) => {
    const key = `${kind}:${id}`
    const n = Number(amount)
    requested.set(key, Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined)
  }
  const asked = (kind: string, id: string) => requested.get(`${kind}:${id}`)

  const scheduledIds: string[] = []
  const specialIds: string[] = []
  const lateFeeIds: string[] = []

  for (const raw of Array.isArray(body.items) ? body.items.slice(0, 40) : []) {
    const id = typeof raw?.id === 'string' ? raw.id : null
    if (!id) continue
    if (raw.kind === 'scheduled' && scheduledIds.length < 12) { scheduledIds.push(id); want('scheduled', id, raw.amount) }
    else if (raw.kind === 'special' && specialIds.length < 12) { specialIds.push(id); want('special', id, raw.amount) }
    // Capped at 10 rather than 12 so the id and amount lists both stay inside
    // Stripe's 500-character metadata limit — settlement reads them from there.
    else if (raw.kind === 'late_fee' && lateFeeIds.length < 10) { lateFeeIds.push(id); want('late_fee', id, raw.amount) }
  }

  // The older, amount-free form. Anything named this way is paid in full.
  for (const id of Array.isArray(body.scheduledIds) ? body.scheduledIds.slice(0, 12) : []) {
    if (typeof id === 'string' && !scheduledIds.includes(id)) scheduledIds.push(id)
  }
  for (const id of Array.isArray(body.specialIds) ? body.specialIds.slice(0, 12) : []) {
    if (typeof id === 'string' && !specialIds.includes(id)) specialIds.push(id)
  }
  for (const id of Array.isArray(body.lateFeeIds) ? body.lateFeeIds.slice(0, 10) : []) {
    if (typeof id === 'string' && !lateFeeIds.includes(id)) lateFeeIds.push(id)
  }

  if (scheduledIds.length === 0 && specialIds.length === 0 && lateFeeIds.length === 0) {
    return Response.json({ error: 'Nothing selected to pay.' }, { status: 400 })
  }

  /** The smallest part payment worth sending. Below this the surcharge is the payment. */
  const MIN_PART = 1

  // Which payer rows are this tenant's? Resolved by the same rules the lease
  // view uses (src/lib/tenantIdentity.ts) so the two can never disagree about
  // who someone is.
  const identity = await loadTenantIdentity(supabaseAdmin, user)
  if (!identity) return Response.json({ error: 'No email on your account.' }, { status: 400 })

  const email = identity.email
  const myNames = tenantNames(identity)

  const { data: byEmail } = await supabaseAdmin
    .from('payment_plan_tenants').select('id, name, email').ilike('email', email)
  const byName = myNames.length > 0
    ? (await supabaseAdmin
        .from('payment_plan_tenants').select('id, name, email').in('name', myNames)).data ?? []
    : []

  const mine = new Set(
    [...(byEmail ?? []), ...byName]
      .filter(pt => payerBelongsToTenant(pt, identity, myNames))
      .map(pt => pt.id)
  )
  if (mine.size === 0) return Response.json({ error: 'No rent account found for you.' }, { status: 404 })

  // Charges on a demo lease are never payable, whatever a stale page offers.
  // The database forbids a plan on such a lease, so this normally finds
  // nothing — but a lease flagged after its plan existed must not be chargeable
  // for the minutes before someone deletes the plan.
  const { data: demoLeases } = await supabaseAdmin
    .from('leases').select('id').eq('is_demo', true)
  const demoPlanIds = new Set<string>()
  if ((demoLeases ?? []).length > 0) {
    const { data: demoPlans } = await supabaseAdmin
      .from('payment_plans').select('id').in('lease_id', (demoLeases ?? []).map(l => l.id))
    for (const p of demoPlans ?? []) demoPlanIds.add(p.id)
  }
  const demoRefusal = () => Response.json(
    { error: 'That lease is a demo lease — nothing is charged on it.' },
    { status: 409 }
  )

  // Load the rows and confirm every one belongs to this tenant.
  const rows: {
    /**
     * `installment` is rent being *part* paid — the tenant chose an amount
     * below the month's remaining balance. It is its own kind all the way
     * through because settlement applies it differently: a claim row and an
     * increment, never the absolute `paid_amount = amount` write that a full
     * payment is allowed to make. See `rent_installments`.
     */
    kind: 'scheduled' | 'special' | 'late_fee' | 'installment'
    id: string
    due: number
    lateFee: number
    label: string
    dueDate: string | null
    /** What was outstanding before this payment — for the sheet's "of $795". */
    outstanding: number
  }[] = []
  /** Anything the tenant asked for that could not be charged, in their words. */
  const refusals: string[] = []

  if (scheduledIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('scheduled_payments')
      .select('id, plan_id, plan_tenant_id, amount, paid_amount, status, due_date, paid_date, submitted_at, late_fee_paid')
      .in('id', scheduledIds)

    // Rent already part paid by a debit that has not landed yet.
    //
    // An in-flight installment is deliberately *not* in `paid_amount` — if it
    // bounces the rent was never paid — so the balance this route reads still
    // includes money the tenant has already sent. Charging it again is the one
    // way a part payment flow can take money twice, so what is clearing is
    // held back from what may be charged.
    const { data: clearing } = await supabaseAdmin
      .from('rent_installments')
      .select('scheduled_payment_id, amount')
      .in('scheduled_payment_id', scheduledIds)
      .eq('status', 'processing')
    const inFlight = new Map<string, number>()
    for (const c of clearing ?? []) {
      const id = c.scheduled_payment_id as string
      inFlight.set(id, Math.round(((inFlight.get(id) ?? 0) + Number(c.amount ?? 0)) * 100) / 100)
    }

    for (const r of data ?? []) {
      if (!mine.has(r.plan_tenant_id)) {
        return Response.json({ error: 'That payment isn\'t yours.' }, { status: 403 })
      }
      if (demoPlanIds.has(r.plan_id)) return demoRefusal()
      // A voided row is rent that was *cancelled* — the terminate flow writes it
      // on every future month when a tenant leaves early. Every landlord surface
      // and every reminder query already excludes it; billing it here would take
      // money for a tenancy that no longer exists.
      if (r.status === 'voided') continue
      if (r.status === 'paid' || r.status === 'processing') continue
      const due = amountDue({ amount: Number(r.amount), paid_amount: Number(r.paid_amount ?? 0) })
      if (due <= 0) continue

      const clearingNow = inFlight.get(r.id) ?? 0
      const chargeable = Math.round((due - clearingNow) * 100) / 100
      if (chargeable <= 0) {
        refusals.push(
          `Your payment of ${money(clearingNow)} toward the rent due ${r.due_date} is still clearing, so there is nothing left to charge on it yet.`,
        )
        continue
      }

      // What they asked for, held to what is actually owed. A missing amount
      // means the whole balance, which is the old behaviour and still the
      // default the sheet offers.
      const ask = asked('scheduled', r.id)
      const pay = ask === undefined ? chargeable : Math.min(ask, chargeable)
      // The floor applies to *choosing* a smaller figure, never to a balance
      // that is simply small: a 60-cent remainder is payable in full, and the
      // whole payment still has to clear Stripe's own minimum below.
      if (pay < chargeable && pay < MIN_PART) {
        refusals.push(`A part payment has to be at least ${money(MIN_PART)}.`)
        continue
      }

      // Rent only. A late fee is never folded into its rent line any more: it
      // is its own selectable charge, sent as a `late_fee` item, so a tenant
      // can settle the rent, settle the fees, or settle everything — which is
      // not expressible if paying the month silently drags the fee along with
      // it. Anything the client leaves out simply is not charged.
      //
      // Full balance → the proven absolute write. Anything short of it → an
      // installment, which also means the month stays open and its late fee
      // keeps accruing, because part-paid rent is still unpaid rent.
      const part = pay < due
      rows.push({
        kind: part ? 'installment' : 'scheduled',
        id: r.id,
        due: pay,
        lateFee: 0,
        label: part ? `Part payment — rent due ${r.due_date}` : `Rent due ${r.due_date}`,
        dueDate: r.due_date,
        outstanding: due,
      })
    }
  }

  if (specialIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('special_payments')
      .select('id, plan_id, plan_tenant_id, amount, status, label, due_date')
      .in('id', specialIds)
    for (const r of data ?? []) {
      if (!r.plan_tenant_id || !mine.has(r.plan_tenant_id)) {
        return Response.json({ error: 'That charge isn\'t yours.' }, { status: 403 })
      }
      if (demoPlanIds.has(r.plan_id)) return demoRefusal()
      if (r.status !== 'pending') continue
      const due = Number(r.amount)
      if (due <= 0) continue
      // A one-off charge is paid in full or not at all. `special_payments` has
      // no `paid_amount` column, so there is nowhere to record half of one —
      // and a charge that silently reads as settled on part of its money is
      // worse than a charge the tenant has to pay in one go. Said out loud
      // rather than quietly rounded up to the full amount.
      const ask = asked('special', r.id)
      if (ask !== undefined && ask < due) {
        refusals.push(`${r.label} has to be paid in full (${money(due)}) — it can't be split.`)
        continue
      }
      // One-off charges carry no late fee: the rule is written against rent.
      rows.push({ kind: 'special', id: r.id, due, lateFee: 0, label: r.label, dueDate: r.due_date ?? null, outstanding: due })
    }
  }

  // ── Late fees being paid on their own ──────────────────────────────────
  //
  // Nearly always on rent that is already settled: the fee froze on the day the
  // money landed and nobody ever asked for it. So this block must not care what
  // `status` says about the rent — only what the fee arithmetic says is still
  // owed. `lateFeeOutstanding` is the same figure the portal quoted and the
  // same one the landlord's ledger shows.
  if (lateFeeIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('scheduled_payments')
      .select('id, plan_id, plan_tenant_id, amount, paid_amount, status, due_date, paid_date, submitted_at, late_fee_paid')
      .in('id', lateFeeIds)

    const planIds = [...new Set((data ?? []).map(r => r.plan_id).filter(Boolean))]
    const { data: ruleRows } = planIds.length
      ? await supabaseAdmin
          .from('late_fee_rules')
          .select('plan_id, grace_period_days, fee_amount, frequency_days, max_total_fees')
          .in('plan_id', planIds)
      : { data: [] as (LateFeeRuleLike & { plan_id: string })[] }
    const feeRuleByPlan = new Map<string, LateFeeRuleLike>(
      (ruleRows ?? []).map(r => [r.plan_id, r as LateFeeRuleLike])
    )

    const { data: waiverRows } = await supabaseAdmin
      .from('late_fee_waivers')
      .select('scheduled_payment_id, amount')
      .in('scheduled_payment_id', lateFeeIds)
    const feeWaivedBy = new Map<string, number>(
      (waiverRows ?? []).map(w => [w.scheduled_payment_id, Number(w.amount ?? 0)])
    )

    for (const r of data ?? []) {
      if (!mine.has(r.plan_tenant_id)) {
        return Response.json({ error: 'That late fee isn\'t yours.' }, { status: 403 })
      }
      if (demoPlanIds.has(r.plan_id)) return demoRefusal()
      // Cancelled rent assesses no fee, and `lateFeeDue` already returns zero
      // for it — but skip it explicitly rather than relying on that.
      if (r.status === 'voided') continue
      // Don't let one request pay the same fee twice, once attached to its rent
      // and once on its own.
      if (scheduledIds.includes(r.id)) continue

      const owed = lateFeeOutstanding(
        feeRuleByPlan.get(r.plan_id),
        {
          status: r.status,
          due_date: r.due_date,
          paid_date: r.paid_date ?? null,
          // The date the fee is judged against. Omitting it here would bill the
          // tenant for however long their bank took to clear a debit they sent
          // on time — this is the figure the card is actually charged.
          submitted_at: r.submitted_at ?? null,
          amount: Number(r.amount),
          paid_amount: Number(r.paid_amount ?? 0),
          late_fee_paid: Number(r.late_fee_paid ?? 0),
        },
        feeWaivedBy.get(r.id) ?? 0,
      )

      if (owed > 0) {
        // A fee may be part paid too: `late_fee_paid` is a running total that
        // the claim loop increments, so $40 toward a $105 fee leaves $65 owed
        // and nothing has to be reconciled afterwards.
        const ask = asked('late_fee', r.id)
        const pay = ask === undefined ? owed : Math.min(ask, owed)
        // As above: a small fee is payable, a small *slice* of one is not.
        if (pay < owed && pay < MIN_PART) {
          refusals.push(`A part payment toward a late fee has to be at least ${money(MIN_PART)}.`)
          continue
        }
        rows.push({
          kind: 'late_fee',
          id: r.id,
          // A fee-only row carries no rent. Keeping the two apart all the way
          // through is what lets the tenant be shown, and the landlord be
          // credited, for the right thing.
          due: 0,
          lateFee: pay,
          label: `Late fee — rent due ${r.due_date}`,
          // A fee is owed now, whatever its rent's due date was. Dating it
          // forward would push it into the pay-ahead branch below and have it
          // refused as not yet due.
          dueDate: null,
          outstanding: owed,
        })
      }
    }
  }

  if (rows.length === 0) {
    return Response.json(
      // A refusal the tenant can act on beats "already settled", which is a
      // guess — the charge may be clearing, or be one that cannot be split.
      { error: refusals[0] ?? 'Those charges are already settled.' },
      { status: 409 }
    )
  }

  // Guard against a stale page billing an entire lease: a tenant is only ever
  // *required* to pay what has reached its due date. Paying ahead is allowed,
  // but it must be a deliberate selection of specific future months — never a
  // "pay everything" sweep, and never more than a year out.
  const today = billingToday()
  const dueNow = rows.filter(r => !r.dueDate || r.dueDate <= today)
  const ahead = rows.filter(r => r.dueDate && r.dueDate > today)
  const YEAR_AHEAD = new Date(Date.now() + 365 * 86_400_000).toISOString().split('T')[0]

  if (ahead.some(r => r.dueDate! > YEAR_AHEAD)) {
    return Response.json({ error: 'You can only pay up to a year ahead.' }, { status: 400 })
  }
  if (dueNow.length === 0 && ahead.length === 0) {
    return Response.json({ error: 'Nothing is due right now.' }, { status: 409 })
  }

  // ── The bank-transfer deadline ────────────────────────────────────────────
  //
  // An ACH debit is money that *will* arrive, 2–5 business days from now. Rent
  // paid that way has to be sent early enough to land by the due date, so a
  // transfer is only accepted at least ACH_LEAD_DAYS days ahead of the soonest
  // charge in the basket; inside that window, and on anything already due, card
  // is the only option.
  //
  // Enforced here rather than only in the sheet because the sheet is a browser:
  // a page left open across the cutoff, or a crafted request, would otherwise
  // start a debit that cannot land in time. `achEligibility` is the same
  // function the portal greys the option out with, so the refusal a tenant
  // reads here is the sentence they were already shown.
  if (method === 'ach') {
    const eligibility = achEligibility(rows.map(r => r.dueDate), new Date())
    if (!eligibility.allowed) {
      return Response.json(
        {
          error: eligibility.reason
            ?? `Bank transfers have to be submitted at least ${ACH_LEAD_DAYS} days before the due date. Please pay by card.`,
          // So the sheet can switch itself to card rather than just apologise.
          achBlocked: true,
          cardOnly: true,
        },
        { status: 409 },
      )
    }
  }

  const feeOnlyRows = rows.filter(r => r.kind === 'late_fee')
  const installmentRows = rows.filter(r => r.kind === 'installment')

  // Late fees are part of what is owed, so they are inside the base the
  // surcharge is computed on — the processor bills on the whole charge.
  const rentBase = Math.round(rows.reduce((s, r) => s + r.due, 0) * 100) / 100
  const lateFeeTotal = Math.round(rows.reduce((s, r) => s + r.lateFee, 0) * 100) / 100
  const base = Math.round((rentBase + lateFeeTotal) * 100) / 100
  const fee = computeFee(base, method)
  if (fee.totalCents < MIN_CHARGE_CENTS) {
    return Response.json({ error: 'Amount is below the minimum card payment.' }, { status: 400 })
  }

  const stripe = getStripe()

  // ── "Also use this for future rent" ───────────────────────────────────────
  //
  // When the tenant ticks the auto-pay box in the sheet, the method they are
  // paying with right now is the one that gets saved. That needs two things on
  // the intent: a Customer to save it against, and `setup_future_usage:
  // 'off_session'` to vault it with permission to be charged while they are
  // away — the same permission `/api/tenant/autopay/setup` asks for with a
  // SetupIntent.
  //
  // Doing it here rather than sending the tenant through a second form is the
  // whole point: typing a card in twice to turn on auto-pay is how nobody turns
  // on auto-pay. Enrolment itself still happens in POST /api/tenant/autopay
  // once this payment actually goes through — a ticked box on an intent that
  // was never confirmed must not switch auto-pay on.
  //
  // A tenant with no lease end date cannot be enrolled (`autopayEndsOn`), so
  // the box is resolved against the same rule the portal uses rather than
  // trusted from the browser. If it cannot be honoured, the payment still
  // proceeds — refusing rent because auto-pay could not be set up would be a
  // bad trade — and `autopayRequested: false` comes back so the sheet says so.
  const wantsAutopay = body.saveForAutopay === true
  let autopayCustomerId: string | null = null
  let autopayBlocked: string | null = null

  if (wantsAutopay) {
    const { payer, block } = await resolveAutopayPayer(supabaseAdmin, user, null)
    if (block || !payer) {
      autopayBlocked = block?.error ?? 'No rent account found for you.'
    } else if (!payer.endsOn) {
      autopayBlocked = 'Your lease has no end date on file, so auto-pay can\'t be set up yet. ' +
        'Ask your landlord to add one.'
    } else {
      try {
        autopayCustomerId = await ensureStripeCustomer(stripe, supabaseAdmin, payer, user)
      } catch (e) {
        console.error('[tenant/pay] autopay customer failed', e)
        autopayBlocked = 'We couldn\'t set up auto-pay, but your payment will still go through.'
      }
    }
  }

  // Two tabs, or a double-click on a slow connection, would otherwise create two
  // intents for the same rent and charge the tenant twice. Keying on who is
  // paying, what they selected and how means a repeat of the *same* request
  // returns the *same* intent instead of a second charge. A genuinely different
  // selection hashes differently and is unaffected.
  //
  // Reusing the key on a declined intent is the behaviour we want too: Stripe
  // hands back that intent, and it can be confirmed again with another card.
  const idempotencyKey = 'rent_' + createHash('sha256').update([
    user.id,
    method,
    String(fee.totalCents),
    // Whether the method is being vaulted changes the intent's own parameters,
    // so it has to change the key. Without it, a tenant who pays once and then
    // retries with the auto-pay box ticked gets handed back the first intent,
    // which has no Customer and saves nothing.
    autopayCustomerId ? 'autopay' : 'once',
    // The fee is in the key as well as the rent: paying a charge's rent and
    // paying its late fee are different payments on the same id, and a key that
    // ignored the fee would hand back the wrong intent for the second one.
    ...rows.map(r => `${r.kind}:${r.id}:${r.due}:${r.lateFee}`).sort(),
  ].join('|')).digest('hex')

  const params: Stripe.PaymentIntentCreateParams = {
    amount: fee.totalCents,
    currency: 'usd',
    ...(autopayCustomerId
      ? { customer: autopayCustomerId, setup_future_usage: 'off_session' as const }
      : {}),
    // ACH debit settles in days; card is instant. Restricting the type keeps the
    // surcharge honest — the tenant is charged the rate they were quoted.
    payment_method_types: method === 'ach' ? ['us_bank_account'] : ['card'],
    receipt_email: email,
    description: rows.map(r => r.label).join(', ').slice(0, 300),
    metadata: {
      type: 'rent_payment',
      userId: user.id,
      method,
      // Handy when reconciling a sandbox charge against a live one.
      stripeMode: stripeMode(),
      baseCents: String(fee.baseCents),
      feeCents: String(fee.feeCents),
      // Split out so settlement can credit the late fee to the landlord rather
      // than silently folding it into rent — and so the figure the tenant was
      // actually charged is the one recorded, not a later recomputation.
      lateFeeCents: String(Math.round(lateFeeTotal * 100)),
      scheduledIds: rows.filter(r => r.kind === 'scheduled').map(r => r.id).join(','),
      specialIds: rows.filter(r => r.kind === 'special').map(r => r.id).join(','),
      // Rent being part paid, with the dollars for each. Settlement claims
      // these in `rent_installments` and *increments* `paid_amount`, leaving
      // the month open — so these ids must never also appear in
      // `scheduledIds`, which is the absolute "paid in full" write.
      installmentIds: installmentRows.map(r => r.id).join(','),
      installmentAmounts: installmentRows.map(r => r.due.toFixed(2)).join(','),
      // Fees paid on their own, with the amount charged for each. Settlement
      // applies these to `late_fee_payments` without touching the rent, which
      // on these rows was settled long ago by a different payment.
      lateFeeIds: feeOnlyRows.map(r => r.id).join(','),
      lateFeeAmounts: feeOnlyRows.map(r => r.lateFee.toFixed(2)).join(','),
      // The tenant asked for this method to become their auto-pay method.
      // Read by the confirm step, which enrols them once the payment actually
      // goes through. Nothing that decides money reads it.
      autopayRequested: autopayCustomerId ? '1' : '',
    },
  }

  let intent: Stripe.PaymentIntent
  try {
    intent = await stripe.paymentIntents.create(params, { idempotencyKey })
  } catch (e) {
    // Stripe rejects a key replayed with different parameters. That means the
    // amount moved between attempts — a partial payment landed, say — so the
    // request is genuinely new and deserves its own intent.
    if (e instanceof Stripe.errors.StripeIdempotencyError) {
      intent = await stripe.paymentIntents.create(params)
    } else {
      throw e
    }
  }

  return Response.json({
    clientSecret: intent.client_secret,
    base: fee.base,
    // Whether the ticked auto-pay box could be honoured, and why not if it
    // could not. The sheet says so rather than quietly dropping the request.
    autopayRequested: !!autopayCustomerId,
    autopayBlocked,
    // Itemised so the sheet can show rent and late fees as separate lines; a
    // tenant asked for more than their rent is owed an explanation of why.
    rent: rentBase,
    lateFee: lateFeeTotal,
    fee: fee.fee,
    total: fee.total,
    ratePct: fee.ratePct,
    method,
    // What the tenant asked for and could not have, so the sheet can say so
    // instead of silently charging a different set of charges.
    skipped: refusals,
    items: rows.map(r => ({
      // The charge's id, so the sheet can put the server's amount against its
      // own wording for that row. Without it the client has only a label to
      // match on — and the two surfaces word a fee differently on purpose
      // ("October 2026 rent" to a tenant, a raw due date here).
      id: r.id,
      label: r.label,
      // A fee-only line's money is in `lateFee`, not `due`.
      amount: r.kind === 'late_fee' ? r.lateFee : r.due,
      // The whole balance this line sits on. The sheet prints "$300 of $795"
      // from it, and prints nothing extra when the two are equal.
      outstanding: r.outstanding,
      // `installment` is reported as `scheduled`: to the sheet it is still the
      // rent row the tenant ticked, matched by id, and the part/full
      // distinction is already visible in `amount` against `outstanding`.
      kind: r.kind === 'installment' ? 'scheduled' : r.kind,
    })),
  })
}
