/**
 * GET /api/cron/autopay
 *
 * Charges every active auto-pay instruction whose day it is: a card on the rent
 * due date, a bank debit `ACH_LEAD_DAYS` days before it.
 *
 * ── What this writes, and what it deliberately does not ─────────────────────
 *
 * It creates an **off-session PaymentIntent** with the same metadata shape
 * `/api/tenant/pay` produces, and then stops. It does not mark rent paid, does
 * not touch `paid_amount`, does not write `submitted_at`, does not log a
 * `rent_payment_attempts` row and does not send a receipt. All of that is
 * `settleRentPayment`, reached through the Stripe webhook exactly as it is for
 * a tenant who paid by hand — `payment_intent.processing` for a debit in
 * flight, `payment_intent.succeeded` when it lands,
 * `payment_intent.payment_failed` when it bounces.
 *
 * That is the whole design. Auto-pay is a *trigger*, not a second payment
 * system, which is why no surface in the app has to learn it exists: the
 * landlord's books, the late-fee engine, the part-payment claim table, the
 * receipts and the payments log all see an ordinary rent payment. Writing the
 * settlement here too would be a second implementation of the most
 * consequential loop in the product.
 *
 * The one email this route owns is the "a payment is going out" notice, sent
 * *before* the money moves. It is not a receipt and must never read like one —
 * see `autopayEmails.ts`.
 *
 * ── Safety, in the order it matters ─────────────────────────────────────────
 *
 *   1. **The claim row goes in before the charge.** `autopay_charges` has a
 *      unique index on `scheduled_payment_id`, so a retried, double-fired or
 *      concurrently-running cron cannot raise a second intent for the same
 *      rent. Charging rent twice is the failure that cannot be taken back, so
 *      the database refuses it rather than this code remembering not to.
 *      A month that fails is therefore never silently retried either — the
 *      tenant is emailed and pays it themselves.
 *   2. **Active lease, active payer, real lease.** `leaseIsActive` on the
 *      Phoenix calendar, payer `status = 'active'`, never `is_demo`. The same
 *      gates `/api/tenant/pay` and `past-due-notices` apply.
 *   3. **Never past `ends_on`.** Checked in `autopayChargesDue`, which is
 *      pure and tested.
 *   4. **Two consecutive failures switch it off.** A dead card retried every
 *      month is a monthly email saying rent did not go out, which teaches a
 *      tenant to ignore these emails.
 *
 * `?dry=1` reports exactly who would be charged and why each skipped row was
 * skipped, creates no intent, claims nothing and sends nothing. It is the only
 * safe way to point this at production data. `?date=YYYY-MM-DD` aims a dry run
 * at another billing day — refused outside a dry run, because the charge date
 * is the whole correctness question here.
 *
 * ── CRON_SECRET, and why this route is stricter than its siblings ───────────
 *
 * Every other cron route here guards with `if (cronSecret && given !== secret)`,
 * which **passes for everyone when the variable is absent** — and it is absent
 * on production, so rent reminders and past-due notices are currently publicly
 * triggerable (see the prod-env note; that is a separate problem and not this
 * route's to fix).
 *
 * This one inverts it: `if (!secret || given !== secret)` — no secret, no run.
 * A route that sends an email to the wrong person is embarrassing; a route that
 * *charges a bank account* to anyone who guesses the path is not survivable.
 * The cost is that auto-pay is inert until `CRON_SECRET` is set in the
 * environment, which is the correct direction for this failure: nobody is
 * charged by accident, and the dry run says plainly that nothing ran.
 */
import Stripe from 'stripe'
import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { getSiteUrl } from '@/lib/siteUrl'
import { stripeSecretKey, stripeMode } from '@/lib/stripeEnv'
import { billingToday, fmtMoney } from '@/lib/rentPayments'
import { leaseIsActive } from '@/lib/tenantMaintenance'
import {
  autopayChargesDue, describeMethod,
  type AutopayInstruction, type AutopayRentRow,
} from '@/lib/autopay'
import { buildAutopayChargeEmail, buildAutopayFailedEmail, buildAutopayCancelledEmail } from '@/lib/autopayEmails'
import { logPaymentEmail } from '@/lib/paymentEmailLog'

const FROM = 'HomeHive <hello@homehive.live>'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

const num = (v: unknown) => Number(v ?? 0)

/** The lease fields this run gates on. */
type CronLease = {
  id: string; property_id: string
  start_date: string | null; end_date: string | null; is_demo: boolean
}

/** One charge this run started, or would have started under `?dry=1`. */
type ChargedReport = {
  payer: string; label: string; method: 'card' | 'ach'
  chargeDate: string; dueDate: string; total: number
  email?: string | null; rent?: number; surcharge?: number
  describe?: string; wouldEmail?: string
  intent?: string; stripeStatus?: string
}
type SkippedReport = { payer?: string; autopay?: string; dueDate?: string; reason: string }
type FailedReport = {
  payer: string; dueDate: string; reason: string | null
  consecutiveFailures: number; autopayCancelled: boolean
}

/** 'January 2027 rent', the label every auto-pay surface uses for a month. */
const monthLabel = (dueDate: string) =>
  new Date(dueDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) + ' rent'

/** Stripe's decline reason, in words a tenant can act on. */
function humanDecline(e: unknown): string | null {
  if (e instanceof Stripe.errors.StripeError) {
    const code = e.code ?? e.decline_code ?? ''
    if (code === 'insufficient_funds') return 'there wasn\'t enough in the account'
    if (code === 'card_declined') return 'the card was declined'
    if (code === 'expired_card') return 'the card has expired'
    if (code === 'authentication_required') return 'the bank asked for extra confirmation'
    if (code === 'payment_method_not_available' || code === 'invalid_request_error') {
      return 'the saved payment details are no longer valid'
    }
    return e.message ?? null
  }
  return null
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const given = req.nextUrl.searchParams.get('secret')
     ?? req.headers.get('authorization')?.replace('Bearer ', '')
  if (!secret || given !== secret) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const dry = req.nextUrl.searchParams.get('dry') === '1'
  const dateParam = req.nextUrl.searchParams.get('date')

  // Overriding the billing day changes *which rent gets charged*, so it is a
  // dry-run-only tool. A live run on a hand-typed date could charge next
  // month's rent today.
  if (dateParam && !dry) {
    return Response.json(
      { error: 'A date override is only allowed with dry=1 — it decides which rent is charged.' },
      { status: 400 },
    )
  }

  const now = dateParam ? new Date(dateParam + 'T12:00:00-07:00') : new Date()
  const today = billingToday(now)

  try {
    stripeSecretKey()
  } catch (e) {
    console.error('[cron/autopay] stripe config', e)
    return Response.json({ error: 'Stripe is not configured.' }, { status: 503 })
  }

  const { data: instructions, error: insErr } = await supabaseAdmin
    .from('tenant_autopay')
    .select('*')
    .eq('status', 'active')

  if (insErr) {
    console.error('[cron/autopay] lookup failed', insErr.message)
    return Response.json({ error: 'Lookup failed.' }, { status: 500 })
  }

  const stripe = new Stripe(stripeSecretKey())
  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null
  const siteUrl = getSiteUrl()

  // What the run did, for the response and for `?dry=1` to be readable.
  const charged: ChargedReport[] = []
  const skipped: SkippedReport[] = []
  const failed: FailedReport[] = []

  for (const raw of instructions ?? []) {
    const instruction = { ...raw, consecutive_failures: num(raw.consecutive_failures) } as AutopayInstruction

    // ── The gates, before any money question ──────────────────────────────
    const { data: payer } = await supabaseAdmin
      .from('payment_plan_tenants')
      .select('id, plan_id, name, email, status')
      .eq('id', instruction.plan_tenant_id)
      .maybeSingle()

    if (!payer) { skipped.push({ autopay: instruction.id, reason: 'payer row is gone' }); continue }
    if (payer.status !== 'active') {
      skipped.push({ payer: payer.name, reason: `payer is ${payer.status}` })
      continue
    }

    const { data: plan } = await supabaseAdmin
      .from('payment_plans')
      .select('id, name, property:properties ( name ), lease:leases ( id, property_id, start_date, end_date, is_demo )')
      .eq('id', instruction.plan_id)
      .maybeSingle()

    if (!plan) { skipped.push({ payer: payer.name, reason: 'plan is gone' }); continue }

    // PostgREST returns an embedded row as an object or a single-element array
    // depending on how it infers the relationship, so both shapes are accepted.
    const one = <T,>(v: T | T[] | null | undefined): T | null =>
      (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))
    const lease = one<CronLease>(plan.lease as CronLease | CronLease[] | null)
    const propertyName =
      one<{ name: string }>(plan.property as { name: string } | { name: string }[] | null)?.name ?? plan.name

    if (lease?.is_demo) {
      skipped.push({ payer: payer.name, reason: 'demo lease — never charged' })
      continue
    }
    if (!lease || !leaseIsActive(lease, now)) {
      skipped.push({ payer: payer.name, reason: 'lease is not active' })
      continue
    }

    // ── Which rent, if any, is due to be charged today ────────────────────
    const { data: rowData } = await supabaseAdmin
      .from('scheduled_payments')
      .select('id, due_date, amount, paid_amount, status')
      .eq('plan_tenant_id', payer.id)

    const rows: AutopayRentRow[] = (rowData ?? []).map(r => ({
      id: r.id,
      due_date: r.due_date,
      amount: num(r.amount),
      paid_amount: num(r.paid_amount),
      status: r.status,
    }))

    const { charges, skipped: rowSkips } = autopayChargesDue(instruction, rows, now)
    for (const s of rowSkips) {
      skipped.push({ payer: payer.name, dueDate: s.row.due_date, reason: s.reason })
    }
    if (charges.length === 0) continue

    for (const plannedCharge of charges) {
      const label = monthLabel(plannedCharge.dueDate)

      if (dry) {
        charged.push({
          payer: payer.name, email: payer.email, label,
          method: plannedCharge.method,
          chargeDate: plannedCharge.chargeDate, dueDate: plannedCharge.dueDate,
          rent: plannedCharge.amount, surcharge: plannedCharge.surcharge, total: plannedCharge.total,
          describe: describeMethod(instruction),
          wouldEmail: payer.email ?? '(no email on file)',
        })
        continue
      }

      // ── CLAIM FIRST ───────────────────────────────────────────────────────
      //
      // Before Stripe is touched. The unique index on `scheduled_payment_id` is
      // what makes a second run for this month impossible; a conflict here means
      // auto-pay has already dealt with this rent and we stop, rather than
      // raising a duplicate intent and working out afterwards that we should
      // not have.
      const { data: claim, error: claimErr } = await supabaseAdmin
        .from('autopay_charges')
        .insert({
          autopay_id: instruction.id,
          scheduled_payment_id: plannedCharge.row.id,
          plan_tenant_id: payer.id,
          charge_date: plannedCharge.chargeDate,
          due_date: plannedCharge.dueDate,
          method: plannedCharge.method,
          amount: plannedCharge.amount,
          surcharge: plannedCharge.surcharge,
          total: plannedCharge.total,
          status: 'initiated',
        })
        .select()
        .maybeSingle()

      if (claimErr || !claim) {
        skipped.push({
          payer: payer.name, dueDate: plannedCharge.dueDate,
          reason: 'already claimed by an earlier run (no second charge raised)',
        })
        continue
      }

      // ── The charge ────────────────────────────────────────────────────────
      //
      // Metadata is deliberately identical in shape to `/api/tenant/pay`, so
      // `settleRentPayment` treats this as the ordinary rent payment it is.
      // `autopay: '1'` is additive and read by nothing that decides money — it
      // exists so a row in the payments log can be explained to a landlord.
      let intent: Stripe.PaymentIntent | null = null
      let failure: string | null = null

      try {
        intent = await stripe.paymentIntents.create({
          amount: Math.round(plannedCharge.total * 100),
          currency: 'usd',
          customer: instruction.stripe_customer_id,
          payment_method: instruction.stripe_payment_method_id,
          payment_method_types: plannedCharge.method === 'ach' ? ['us_bank_account'] : ['card'],
          // The tenant is not here. `off_session` is what lets Stripe charge a
          // method saved with `usage: 'off_session'` without authentication,
          // and `confirm` makes this one call rather than two.
          off_session: true,
          confirm: true,
          receipt_email: payer.email ?? undefined,
          description: `${label} — auto-pay`,
          metadata: {
            type: 'rent_payment',
            userId: instruction.user_id,
            method: plannedCharge.method,
            stripeMode: stripeMode(),
            baseCents: String(Math.round(plannedCharge.amount * 100)),
            feeCents: String(Math.round(plannedCharge.surcharge * 100)),
            // Auto-pay never pays a late fee — see `autopay.ts`.
            lateFeeCents: '0',
            scheduledIds: plannedCharge.row.id,
            specialIds: '',
            installmentIds: '',
            installmentAmounts: '',
            lateFeeIds: '',
            lateFeeAmounts: '',
            autopay: '1',
            autopayChargeId: claim.id,
          },
        }, {
          // Belt and braces over the claim row: even if the claim were somehow
          // bypassed, Stripe itself would hand back the same intent rather than
          // create a second one.
          idempotencyKey: `autopay_${claim.id}`,
        })
      } catch (e) {
        failure = humanDecline(e)
        console.error('[cron/autopay] charge failed', payer.name, plannedCharge.dueDate, e)
      }

      if (!intent) {
        // ── It failed ───────────────────────────────────────────────────────
        const failures = instruction.consecutive_failures + 1
        const cancelling = failures >= 2

        await supabaseAdmin.from('autopay_charges')
          .update({ status: 'failed', error: failure ?? 'the payment could not be started' })
          .eq('id', claim.id)

        await supabaseAdmin.from('tenant_autopay')
          .update({
            consecutive_failures: failures,
            ...(cancelling
              ? { status: 'cancelled', cancelled_at: new Date().toISOString(), cancelled_by: 'system' }
              : {}),
          })
          .eq('id', instruction.id)

        failed.push({
          payer: payer.name, dueDate: plannedCharge.dueDate, reason: failure,
          consecutiveFailures: failures, autopayCancelled: cancelling,
        })

        if (resend && payer.email) {
          const built = buildAutopayFailedEmail({
            tenantName: payer.name,
            propertyName,
            method: instruction,
            label,
            dueDate: plannedCharge.dueDate,
            total: plannedCharge.total,
            reason: failure,
            autopayCancelled: cancelling,
            payUrl: `${siteUrl}/dashboard/lease?tab=payments&pay=1`,
            siteUrl,
          })
          try {
            const { error } = await resend.emails.send({
              from: FROM, to: payer.email, subject: built.subject,
              html: built.html, text: built.text,
            })
            if (error) throw new Error(error.message)
            await logPaymentEmail({
              planId: instruction.plan_id, planTenantId: payer.id,
              recipientEmail: payer.email, recipientName: payer.name,
              subject: built.subject, kind: 'autopay_failed', audience: 'tenant',
              trigger: 'auto', status: 'sent',
              items: [{
                scheduledPaymentId: plannedCharge.row.id, specialPaymentId: null,
                label, dueDate: plannedCharge.dueDate, amount: plannedCharge.total, kind: 'rent',
              }],
            })
          } catch (e) {
            console.error('[cron/autopay] failure email failed', e)
          }

          // A system cancellation is a second, different fact — auto-pay is now
          // off — and it gets its own notice so it cannot be missed inside the
          // failure email.
          if (cancelling) {
            const off = buildAutopayCancelledEmail({
              tenantName: payer.name, propertyName, method: instruction,
              by: 'system',
              nextDueDate: rows
                .filter(r => r.status !== 'voided' && r.status !== 'paid' && r.due_date > plannedCharge.dueDate)
                .map(r => r.due_date).sort()[0] ?? null,
              siteUrl,
            })
            try {
              await resend.emails.send({
                from: FROM, to: payer.email, subject: off.subject, html: off.html, text: off.text,
              })
            } catch (e) {
              console.error('[cron/autopay] cancellation email failed', e)
            }
          }
        }
        continue
      }

      // ── It went out ───────────────────────────────────────────────────────
      //
      // `processing` for a bank debit, `succeeded` for a card. Either way the
      // webhook settles it; nothing about the rent rows is written here.
      await supabaseAdmin.from('autopay_charges')
        .update({
          status: intent.status === 'succeeded' ? 'paid' : 'processing',
          stripe_payment_intent_id: intent.id,
        })
        .eq('id', claim.id)

      await supabaseAdmin.from('tenant_autopay')
        .update({ consecutive_failures: 0, last_charge_on: today })
        .eq('id', instruction.id)

      charged.push({
        payer: payer.name, label, method: plannedCharge.method,
        chargeDate: plannedCharge.chargeDate, dueDate: plannedCharge.dueDate,
        total: plannedCharge.total, intent: intent.id, stripeStatus: intent.status,
      })

      // ── Tell them a payment is being made ─────────────────────────────────
      //
      // Sent now, at initiation, not when it settles. For a bank debit this is
      // the only message that explains why money left the account five days
      // before the rent was due.
      if (resend && payer.email) {
        const built = buildAutopayChargeEmail({
          tenantName: payer.name,
          propertyName,
          method: instruction,
          label,
          dueDate: plannedCharge.dueDate,
          rent: plannedCharge.amount,
          surcharge: plannedCharge.surcharge,
          total: plannedCharge.total,
          siteUrl,
        })
        try {
          const { error } = await resend.emails.send({
            from: FROM, to: payer.email, subject: built.subject,
            html: built.html, text: built.text,
          })
          if (error) throw new Error(error.message)
          await supabaseAdmin.from('autopay_charges')
            .update({ notified_at: new Date().toISOString() })
            .eq('id', claim.id)
          await logPaymentEmail({
            planId: instruction.plan_id, planTenantId: payer.id,
            recipientEmail: payer.email, recipientName: payer.name,
            subject: built.subject, kind: 'autopay_initiated', audience: 'tenant',
            trigger: 'auto', status: 'sent',
            items: [{
              scheduledPaymentId: plannedCharge.row.id, specialPaymentId: null,
              label, dueDate: plannedCharge.dueDate, amount: plannedCharge.total, kind: 'rent',
            }],
          })
        } catch (e) {
          // The charge is already away. An un-announced charge is a real state,
          // reported as `notified_at: null` rather than rolled back — reversing
          // a debit because an email bounced would be far worse.
          console.error('[cron/autopay] charge email failed', e)
        }
      }
    }
  }

  return Response.json({
    ok: true,
    dry,
    billingDay: today,
    charged: charged.length,
    failed: failed.length,
    skippedCount: skipped.length,
    totalCharged: fmtMoney(charged.reduce((s, c) => s + (c.total ?? 0), 0)),
    details: { charged, failed, skipped },
  })
}
