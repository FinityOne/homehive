/**
 * Waive the late fees on **December 2026 rent**, and remind the tenants who
 * still owe that rent to pay it.
 *
 * This exists because the landlord asked for both, and there was no browser
 * session to press the buttons with. It is the admin path, not a second
 * implementation: it imports `explainLateFee` (the one engine that decides what
 * a fee is), `buildRentReminderEmail` and `logPaymentEmail` — the same
 * functions POST /api/landlord/late-fees/waive and POST
 * /api/payments/[planId]/remind call — so the waiver rows, the email and the
 * history are what the portal would have produced. The only thing it skips is
 * the bearer-token check; ownership is asserted below against
 * `payment_plans.owner_id`, so a wrong id fails rather than mailing a
 * stranger's tenant.
 *
 * ── The scope, and why it is a date window and not a list of ids ────────────
 *
 * "Only December 2026 rent late fees." A late fee has no row of its own — it is
 * derived from the rule and the rent charge it sits on — so "a December 2026
 * late fee" means precisely *the fee assessed on a `scheduled_payments` row
 * whose `due_date` falls in December 2026*. The window below is therefore the
 * definition of the instruction, and every row it finds is printed before
 * anything is written. Gina's $30 fee on **October** rent and Abigail's
 * already-waived **September** fee are both outside it and are not touched.
 *
 * ── Two readings of "waive", and why the mode is explicit ───────────────────
 *
 * A waiver stores a **fixed amount**, because it is a record of what was
 * forgiven on the day it was forgiven. The fee itself keeps being derived. So:
 *
 *   --mode=accrued   Waive what has accrued so far ($30 a head on 3 December).
 *                    Clears the balance today. Tomorrow the rule assesses $45,
 *                    subtracts the $30, and $15 is owed again — so this is
 *                    goodwill for the delay to date, not an exemption, and the
 *                    email says exactly that.
 *
 *   --mode=month     Waive December's late fee outright, whenever they pay. The
 *                    rule here has no ceiling, so `explainLateFee` caps the fee
 *                    at the size of the charge; waiving that amount forgives
 *                    every fee December's rent can ever carry.
 *
 * There is no default. Picking one silently would either under-deliver (the fee
 * reappears the next morning, after we have emailed three people that it was
 * waived) or forgive 25× more than was asked.
 *
 * ── One email, not two ──────────────────────────────────────────────────────
 *
 * The waive route would send a "your fee is waived" notice and the remind route
 * a "please pay" notice. Two emails to the same person in the same minute turns
 * goodwill into noise — the waive route says so itself about batching. So the
 * waiver is recorded quietly and *announced inside the rent reminder*, via its
 * `customMessage`, which is one email that says both things. `tenant_notified_at`
 * is stamped only when that email actually leaves, so the ledger never claims a
 * waiver was announced when the send failed.
 *
 * Dry run (default — prints every figure and every email, writes nothing):
 *   node --experimental-strip-types --no-warnings \
 *     --env-file=/Users/hpmaharaja/hustle/FinityOne/tech/homehive/.env.local \
 *     --import ./scripts/ts-resolve.mjs \
 *     scripts/waive-december-2026-late-fees.mjs --mode=accrued
 *
 * For real:
 *   … --mode=accrued --send
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

const { explainLateFee, billingToday, fmtMoney } = await import('../src/lib/rentPayments.ts')
const { buildRentReminderEmail } = await import('../src/lib/rentReminderEmails.ts')
const { logPaymentEmail } = await import('../src/lib/paymentEmailLog.ts')

const SEND = process.argv.includes('--send')
const modeArg = process.argv.find(a => a.startsWith('--mode='))
const MODE = modeArg ? modeArg.slice('--mode='.length) : null

if (MODE !== 'accrued' && MODE !== 'month') {
  console.error('Refusing to run without an explicit --mode=accrued or --mode=month.')
  console.error('See the file note: the two forgive very different amounts.')
  process.exit(1)
}

// ── The scope of this run ───────────────────────────────────────────────────
//
// Hard-coded rather than taken from flags, for the same reason the other send
// scripts hard-code theirs: a script that forgives money and mails real tenants
// should be read before it is run, and these are the values a reader checks.
const OWNER_ID = '16f7ab29-9a38-4883-9fa9-816185f73f60'
const WINDOW = { from: '2026-12-01', toExclusive: '2027-01-01' }
const MONTH_LABEL = 'December 2026'

/** The landlord's own words on the waiver, shown verbatim in the reminder. */
const TENANT_NOTE = MODE === 'month'
  ? `We've waived the late fee on your ${MONTH_LABEL} rent in full — you won't be charged a late fee on this month's rent at all, whenever it reaches us. The rent itself is still outstanding, so please settle it when you can.`
  : `We've cleared the late fee that had built up on your ${MONTH_LABEL} rent, so nothing is owed in fees today. Please note it isn't an exemption: the fee starts adding up again from tomorrow if the rent is still unpaid, so settling it now is what keeps it at zero.`

/** The landlord's private reason, on the waiver row. */
const REASON = MODE === 'month'
  ? `${MONTH_LABEL} late fees waived in full by the landlord.`
  : `${MONTH_LABEL} late fees accrued to ${billingToday(new Date())} waived by the landlord.`

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
)

const num = (v) => Number(v ?? 0)
const round2 = (n) => Math.round(n * 100) / 100
const now = new Date()
const today = billingToday(now)

console.log(`\nMode: ${MODE}   Billing day: ${today}   ${SEND ? '*** LIVE SEND ***' : '(dry run)'}`)
console.log(`Scope: scheduled_payments.due_date in [${WINDOW.from}, ${WINDOW.toExclusive})\n`)

// ── Load the December rent rows, and prove we own them ──────────────────────
const { data: charges, error } = await db
  .from('scheduled_payments')
  .select(`
    id, plan_id, plan_tenant_id, due_date, amount, status,
    paid_amount, paid_date, submitted_at, late_fee_paid,
    reminder_count, reminder_sent_at,
    plan:payment_plans (
      id, owner_id, name,
      property:properties ( name ),
      lease:leases ( is_demo, start_date, end_date ),
      rule:late_fee_rules ( grace_period_days, fee_amount, frequency_days, max_total_fees ),
      tenants:payment_plan_tenants ( id, name, email, status )
    )
  `)
  .gte('due_date', WINDOW.from)
  .lt('due_date', WINDOW.toExclusive)

if (error) { console.error('lookup failed:', error.message); process.exit(1) }

const one = (v) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))

const rows = []
for (const c of charges ?? []) {
  const plan = one(c.plan)
  if (!plan) { console.log(`skip ${c.id} — no plan`); continue }
  if (plan.owner_id !== OWNER_ID) {
    console.error(`REFUSING: charge ${c.id} belongs to owner ${plan.owner_id}, not ${OWNER_ID}`)
    process.exit(1)
  }
  const lease = one(plan.lease)
  if (lease?.is_demo) { console.log(`skip ${c.id} — demo lease`); continue }
  // Active lease only, on the Phoenix calendar — the same gate the portal uses.
  const active = lease?.start_date && lease.start_date <= today
    && (!lease.end_date || lease.end_date >= today)
  if (!active) { console.log(`skip ${c.id} — lease not active`); continue }

  const payer = (plan.tenants ?? []).find(t => t.id === c.plan_tenant_id)
  if (!payer || payer.status !== 'active') { console.log(`skip ${c.id} — payer not active`); continue }

  const rule = one(plan.rule)
  const x = explainLateFee(rule, {
    status: c.status, due_date: c.due_date, paid_date: c.paid_date,
    submitted_at: c.submitted_at, amount: num(c.amount),
    paid_amount: num(c.paid_amount), late_fee_paid: num(c.late_fee_paid),
  }, 0, now)

  rows.push({
    charge: c, plan, payer, rule, x,
    propertyName: one(plan.property)?.name ?? plan.name,
    rentOutstanding: Math.max(0, round2(num(c.amount) - num(c.paid_amount))),
    // A `processing` row is money already sent; its rent is not chased.
    rentChased: !(c.status === 'paid' || c.status === 'processing'
      || num(c.paid_amount) >= num(c.amount)),
  })
}

// ── What this run would do, per tenant ─────────────────────────────────────
console.log(`Found ${rows.length} ${MONTH_LABEL} rent charge(s) on active leases.\n`)

const toWaive = []
const toRemind = []

for (const r of rows) {
  // The ceiling a fee on this charge can ever reach. With no `max_total_fees`
  // the rule is held to the size of the charge — see `explainLateFee`.
  const ceiling = r.rule?.max_total_fees != null
    ? num(r.rule.max_total_fees)
    : num(r.charge.amount)
  const waiveAmount = MODE === 'month' ? round2(ceiling) : r.x.outstanding

  const bits = [
    r.payer.name.padEnd(18),
    `rent ${fmtMoney(num(r.charge.amount)).padStart(9)} ${r.charge.status.padEnd(10)}`,
    `fee now ${fmtMoney(r.x.outstanding).padStart(7)}`,
    `${r.x.daysPastDue}d late`,
    r.x.frozen ? 'frozen' : 'accruing',
  ]
  console.log('  ' + bits.join(' | '))

  if (waiveAmount > 0 && (r.x.outstanding > 0 || MODE === 'month')) {
    toWaive.push({ ...r, waiveAmount })
    console.log(`      → waive ${fmtMoney(waiveAmount)}`)
  } else {
    console.log(`      → no fee to waive`)
  }

  if (r.rentChased && r.rentOutstanding > 0) {
    toRemind.push(r)
    console.log(`      → remind: ${fmtMoney(r.rentOutstanding)} of ${MONTH_LABEL} rent outstanding`)
  } else {
    console.log(`      → no reminder (rent ${r.charge.status})`)
  }
}

console.log(`\nWaivers: ${toWaive.length} totalling ${fmtMoney(toWaive.reduce((s, r) => s + r.waiveAmount, 0))}`)
console.log(`Reminders: ${toRemind.length} to ${toRemind.map(r => r.payer.email).join(', ') || '(nobody)'}\n`)

// ── Record the waivers ──────────────────────────────────────────────────────
if (toWaive.length > 0) {
  if (SEND) {
    const { error: wErr } = await db.from('late_fee_waivers').upsert(
      toWaive.map(r => ({
        scheduled_payment_id: r.charge.id,
        plan_id: r.charge.plan_id,
        amount: r.waiveAmount,
        reason: REASON,
        tenant_note: TENANT_NOTE,
        waived_by: OWNER_ID,
        // Stamped below, only once the email that announces it actually leaves.
        tenant_notified_at: null,
        tenant_notified_email: null,
      })),
      // Waiving twice is the same decision, so a repeat updates rather than
      // failing on the unique constraint.
      { onConflict: 'scheduled_payment_id' },
    )
    if (wErr) { console.error('waiver write failed:', wErr.message); process.exit(1) }
    console.log(`✓ recorded ${toWaive.length} waiver(s)`)
  } else {
    console.log(`(dry run) would record ${toWaive.length} waiver(s) with reason: "${REASON}"`)
  }
}

// ── The one email: pay December's rent, and the fee has been waived ─────────
const resend = SEND ? new Resend(process.env.RESEND_API_KEY) : null
const FROM = 'HomeHive <hello@homehive.live>'
const PAY_URL = 'https://homehive.live/dashboard/lease?tab=payments&pay=1'

for (const r of toRemind) {
  const waived = toWaive.find(w => w.charge.id === r.charge.id)

  const built = buildRentReminderEmail({
    tenantName: r.payer.name,
    propertyName: r.propertyName,
    // DELIBERATELY the December charge alone. This plan carries seven further
    // pending months (Jan–Jul 2027) that are not yet due; asking for all of
    // them would turn a $770 reminder into a $6,165 demand.
    rows: [{
      label: `Rent — ${MONTH_LABEL}`,
      dueDate: r.charge.due_date,
      amount: r.rentOutstanding,
      daysLate: r.x.daysPastDue,
      kind: 'rent',
    }],
    payUrl: PAY_URL,
    landlordName: 'Heran Patel',
    landlordEmail: 'heran@maharajaestates.com',
    // The rule is deliberately not quoted. `customMessage` below already says
    // what happened to the fee and, in `accrued` mode, that it restarts —
    // which is the honest version. Printing "$15 every day, no maximum"
    // underneath a sentence forgiving that very fee reads as a threat.
    lateFeeNote: null,
    customMessage: waived ? TENANT_NOTE : null,
  })

  console.log(`\n── ${r.payer.name} <${r.payer.email}> ──`)
  console.log(`SUBJECT: ${built.subject}`)
  if (!SEND) console.log(built.text)

  if (!SEND) continue

  const items = [{
    scheduledPaymentId: r.charge.id, specialPaymentId: null,
    label: `Rent — ${MONTH_LABEL}`, dueDate: r.charge.due_date,
    amount: r.rentOutstanding, kind: 'rent',
  }]

  try {
    const { data, error: sErr } = await resend.emails.send({
      from: FROM, to: r.payer.email,
      subject: built.subject, html: built.html, text: built.text,
      replyTo: 'heran@maharajaestates.com',
    })
    // Resend reports a rejection in `error` rather than throwing, so without
    // this a bounced address would be logged and counted as delivered.
    if (sErr) throw new Error(sErr.message || 'Resend rejected the send')

    await logPaymentEmail({
      planId: r.charge.plan_id, planTenantId: r.payer.id,
      recipientEmail: r.payer.email, recipientName: r.payer.name,
      subject: built.subject, kind: 'rent_request', audience: 'tenant',
      trigger: 'manual', status: 'sent', providerId: data?.id ?? null,
      customMessage: waived ? TENANT_NOTE : null,
      sentBy: OWNER_ID, items,
    })

    // The waiver was announced in this email, so now it is true to say so.
    if (waived) {
      await db.from('late_fee_waivers')
        .update({ tenant_notified_at: new Date().toISOString(), tenant_notified_email: r.payer.email })
        .eq('scheduled_payment_id', r.charge.id)
    }

    // Keep the route's bookkeeping, so Financials shows the tenant was chased.
    await db.from('scheduled_payments')
      .update({
        reminder_sent_at: new Date().toISOString(),
        reminder_count: (r.charge.reminder_count ?? 0) + 1,
      })
      .eq('id', r.charge.id)

    console.log(`✓ sent to ${r.payer.email}`)
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    console.error(`✗ FAILED ${r.payer.email}: ${why}`)
    // A failed send is history too — silence in the log reads as "never
    // chased" rather than "never arrived".
    await logPaymentEmail({
      planId: r.charge.plan_id, planTenantId: r.payer.id,
      recipientEmail: r.payer.email, recipientName: r.payer.name,
      subject: built.subject, kind: 'rent_request', audience: 'tenant',
      trigger: 'manual', status: 'failed', error: why,
      customMessage: waived ? TENANT_NOTE : null,
      sentBy: OWNER_ID, items,
    })
  }
}

console.log(SEND ? '\nDone.' : '\nDry run — nothing was written or sent.')
