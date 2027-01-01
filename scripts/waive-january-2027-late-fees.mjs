/**
 * Waive the late fees on **January 2027 rent**, and tell the tenants.
 *
 * A sibling of `waive-december-2026-late-fees.mjs`, which it deliberately
 * mirrors line for line: it imports `explainLateFee` (the one engine that
 * decides what a fee is), `buildRentReminderEmail`, `buildWaiverTenantEmail`
 * and `logPaymentEmail` — the same functions
 * POST /api/landlord/late-fees/waive and POST /api/payments/[planId]/remind
 * call — so the waiver rows, the emails and the history are what the portal
 * would have produced. Ownership is asserted against `payment_plans.owner_id`,
 * so a wrong id fails rather than forgiving a stranger's tenant.
 *
 * ── Why January is not December ─────────────────────────────────────────────
 *
 * December was forgiven *after the fact*: fees had already accrued and the
 * question was what to do about money the tenants owed. January is the
 * opposite. This runs on **1 January 2027, the due date itself**, and the
 * late-fee engine does not assess a fee on the due day at all — `lateFeeDue`
 * returns 0 while `asOf <= due_date + grace`, measured on the Phoenix
 * calendar. So at the moment of writing every January charge has **$0.00
 * assessed**, and the first $15 lands at midnight tonight, when 2 January
 * begins in Tempe.
 *
 * That has two consequences, and they are the whole reason this file exists
 * rather than a `--month=` flag on the December one:
 *
 *   1. `--mode=accrued` would waive **nothing**. It stores what has accrued so
 *      far, which today is zero, and the rule would assess $15 tomorrow
 *      against a stored $0.00 and bill it. Running it would look like success
 *      and forgive nobody. It is still accepted here only so that the two
 *      scripts cannot drift; the console says plainly what it would do.
 *
 *   2. `--mode=month` is the reading the instruction actually has: *no late
 *      fee on January, whenever the rent arrives*. There is no "forgive this
 *      month" flag, so the honest way to express it is to waive the ceiling
 *      the fee could ever reach — `explainLateFee` holds an uncapped rule to
 *      the size of the charge, so waiving that forgives every fee January can
 *      carry, today and on the 20th alike. Every consumer clamps the stored
 *      figure to what was actually assessed (`chargeBreakdown` on the landlord
 *      side, `tenantCharges` on the tenant side), so nobody is ever shown the
 *      ceiling as though it were money forgiven.
 *
 * ── Who is in scope ─────────────────────────────────────────────────────────
 *
 * A late fee has no row of its own — it is derived from the rule and the rent
 * charge it sits on — so "a January 2027 late fee" means precisely *the fee
 * assessed on a `scheduled_payments` row whose `due_date` falls in January
 * 2027*, on an **active, non-demo lease**, for an **active payer**. The window
 * below is the definition of the instruction, and every row it finds is
 * printed before anything is written. The 2025–26 lease and Sean's lease both
 * ended on 2026-07-31 and carry no January 2027 charge; December's fees, and
 * the older ones on October and November, are outside the window and are never
 * touched.
 *
 * Charges whose rent has already arrived or is in flight are waived too, in
 * `month` mode, for the same reason December's were: if a debit later fails
 * and the row reverts to unpaid, January is still forgiven.
 *
 * ── Why this run will almost certainly email nobody ─────────────────────────
 *
 * `buildWaiverTenantEmail` quotes the fee that was actually assessed, and
 * today that is $0.00 for every payer. "We have waived a fee you never had"
 * is noise, and a notice reading "$0.00 cleared" is the exact bug PR #85
 * fixed. So the announcement set is filtered on `forgivenNow > 0` and will be
 * empty while the month is still young — the waivers are recorded, and
 * `tenant_notified_at` stays null, which `waivedLedger` surfaces as an
 * un-announced write-off rather than hiding. That is a legitimate state, and
 * it is the right one: the good news worth sending is the one a tenant can
 * check against a fee they can see.
 *
 * Dry run (default — prints every figure and every email, writes nothing):
 *   node --experimental-strip-types --no-warnings \
 *     --env-file=/Users/hpmaharaja/hustle/FinityOne/tech/homehive/.env.local \
 *     --import ./scripts/ts-resolve.mjs \
 *     scripts/waive-january-2027-late-fees.mjs --mode=month
 *
 * For real:
 *   … --mode=month --send
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

const { explainLateFee, billingToday, fmtMoney } = await import('../src/lib/rentPayments.ts')
const { buildRentReminderEmail } = await import('../src/lib/rentReminderEmails.ts')
const { buildWaiverTenantEmail } = await import('../src/lib/lateFeeWaiverEmails.ts')
const { logPaymentEmail } = await import('../src/lib/paymentEmailLog.ts')

const SEND = process.argv.includes('--send')
const modeArg = process.argv.find(a => a.startsWith('--mode='))
const MODE = modeArg ? modeArg.slice('--mode='.length) : null

if (MODE !== 'accrued' && MODE !== 'month') {
  console.error('Refusing to run without an explicit --mode=accrued or --mode=month.')
  console.error('See the file note: the two forgive very different amounts and make')
  console.error('different promises to the tenant.')
  process.exit(1)
}

// ── The scope of this run ───────────────────────────────────────────────────
//
// Hard-coded rather than taken from flags, for the same reason the other send
// scripts hard-code theirs: a script that forgives money and mails real tenants
// should be read before it is run, and these are the values a reader checks.
const OWNER_ID = '16f7ab29-9a38-4883-9fa9-816185f73f60'
const LANDLORD_NAME = 'Heran Patel'
const LANDLORD_EMAIL = 'heran@maharajaestates.com'
const WINDOW = { from: '2027-01-01', toExclusive: '2027-02-01' }
const MONTH_LABEL = 'January 2027'

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
)

const num = (v) => Number(v ?? 0)
const round2 = (n) => Math.round(n * 100) / 100
const now = new Date()
const today = billingToday(now)

/** The landlord's words to the tenant. Never the private `reason`. */
const TENANT_NOTE = MODE === 'month'
  ? `We've waived the late fee on your ${MONTH_LABEL} rent in full — there'll be no late fee on this month at all, whenever the rent reaches us. The rent itself is still outstanding, so please settle it when you can.`
  : `We've cleared the late fee that had built up on your ${MONTH_LABEL} rent, so nothing is owed in fees today. Please note it isn't an exemption: the fee starts adding up again from tomorrow if the rent is still unpaid, so settling it now is what keeps it at zero.`

/** The landlord's private reason, on the waiver row. */
const REASON = MODE === 'month'
  ? `${MONTH_LABEL} late fees waived in full by the landlord — no late fee is to be collected on this month's rent whenever it is paid.`
  : `${MONTH_LABEL} late fees accrued to ${today} waived by the landlord.`

console.log(`\nMode: ${MODE}   Billing day: ${today}   ${SEND ? '*** LIVE SEND ***' : '(dry run)'}`)
console.log(`Scope: scheduled_payments.due_date in [${WINDOW.from}, ${WINDOW.toExclusive})\n`)

// ── Load the January rent rows, and prove we own them ──────────────────────
const { data: charges, error } = await db
  .from('scheduled_payments')
  .select(`
    id, plan_id, plan_tenant_id, due_date, amount, status,
    paid_amount, paid_date, submitted_at, late_fee_paid,
    reminder_count, reminder_sent_at, late_fee_reminder_count,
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

  // The ceiling a fee on this charge can ever reach. With no `max_total_fees`
  // the rule is held to the size of the charge — see `explainLateFee`.
  const ceiling = rule?.max_total_fees != null ? num(rule.max_total_fees) : num(c.amount)

  rows.push({
    charge: c, plan, payer, rule, x,
    propertyName: one(plan.property)?.name ?? plan.name,
    rentOutstanding: Math.max(0, round2(num(c.amount) - num(c.paid_amount))),
    // A `processing` row is money already sent; its rent is not chased.
    rentChased: !(c.status === 'paid' || c.status === 'processing'
      || num(c.paid_amount) >= num(c.amount)),
    waiveAmount: MODE === 'month' ? round2(ceiling) : x.outstanding,
    // What the tenant is actually being forgiven *today*. In `month` mode the
    // stored figure is a ceiling, so this — not `waiveAmount` — is what any
    // email may quote.
    forgivenNow: MODE === 'month' ? x.assessed : x.outstanding,
  })
}

// ── What this run would do, per tenant ─────────────────────────────────────
console.log(`Found ${rows.length} ${MONTH_LABEL} rent charge(s) on active leases.\n`)

const toWaive = []
const toAnnounce = []
const toRemind = []

for (const r of rows) {
  console.log('  ' + [
    r.payer.name.padEnd(18),
    `rent ${fmtMoney(num(r.charge.amount)).padStart(9)} ${r.charge.status.padEnd(10)}`,
    `fee now ${fmtMoney(r.x.outstanding).padStart(7)}`,
    `assessed ${fmtMoney(r.x.assessed).padStart(7)}`,
    `${r.x.daysPastDue}d late`,
    r.x.frozen ? 'frozen' : 'accruing',
  ].join(' | '))

  // In `month` mode every January charge gets the waiver, including the ones
  // whose fee is currently zero because the rent was submitted on time: if that
  // debit later fails and the row reverts to unpaid, January is still forgiven.
  if (r.waiveAmount > 0 && (MODE === 'month' || r.x.outstanding > 0)) {
    toWaive.push(r)
    console.log(`      → waive ${fmtMoney(r.waiveAmount)}` +
      (MODE === 'month' ? ` (ceiling; ${fmtMoney(r.forgivenNow)} assessed so far)` : ''))
  } else {
    console.log(`      → no fee to waive`)
  }

  // Only worth telling someone about a fee that actually existed. "We have
  // waived a fee you never had" is noise.
  if (r.forgivenNow > 0) {
    toAnnounce.push(r)
    console.log(`      → announce ${fmtMoney(r.forgivenNow)} forgiven`)
  } else {
    console.log(`      → nothing to announce (no fee was ever assessed)`)
  }

  // The rent demand rides along only in `accrued` mode — see the file note.
  if (MODE === 'accrued' && r.rentChased && r.rentOutstanding > 0) {
    toRemind.push(r)
    console.log(`      → remind: ${fmtMoney(r.rentOutstanding)} of ${MONTH_LABEL} rent outstanding`)
  }
}

console.log(`\nWaivers:   ${toWaive.length}`)
console.log(`Announced: ${toAnnounce.length} (${MODE === 'month' ? 'waiver notice' : 'inside the rent reminder'})`)
if (MODE === 'month') {
  console.log(`Reminders: 0 — the rent demand is a separate message and has already been sent.`)
} else {
  console.log(`Reminders: ${toRemind.length}`)
}
console.log()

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
      // failing on the unique constraint. That is also how `accrued` is
      // upgraded to `month`: the stored figure is replaced, not added to.
      { onConflict: 'scheduled_payment_id' },
    )
    if (wErr) { console.error('waiver write failed:', wErr.message); process.exit(1) }
    console.log(`✓ recorded ${toWaive.length} waiver(s)`)
  } else {
    console.log(`(dry run) would record ${toWaive.length} waiver(s), reason: "${REASON}"`)
  }
}

// ── Tell the tenants ────────────────────────────────────────────────────────
const resend = SEND ? new Resend(process.env.RESEND_API_KEY) : null
const FROM = 'HomeHive <hello@homehive.live>'
const PAY_URL = 'https://homehive.live/dashboard/lease?tab=payments&pay=1'

/** The waiver notice (month mode): good news, and the rent said once at the end. */
const buildMonthEmail = (r) => buildWaiverTenantEmail({
  tenantName: r.payer.name,
  propertyName: r.propertyName,
  rows: [{
    label: `${MONTH_LABEL} rent`,
    dueDate: r.charge.due_date,
    // What was actually assessed, never the stored ceiling.
    amount: r.forgivenNow,
    // No late-fee reminder was ever sent for this charge, so they were not
    // chased for it — claiming otherwise would be a small invention.
    askedBefore: num(r.charge.late_fee_reminder_count) > 0,
  }],
  tenantNote: TENANT_NOTE,
  landlordName: LANDLORD_NAME,
  landlordEmail: LANDLORD_EMAIL,
  rentOutstanding: r.rentOutstanding,
})

/** The rent reminder carrying the waiver note (accrued mode). */
const buildAccruedEmail = (r) => buildRentReminderEmail({
  tenantName: r.payer.name,
  propertyName: r.propertyName,
  // DELIBERATELY the January charge alone. This plan carries six further
  // pending months (Feb–Jul 2027) that are not yet due; asking for all of
  // them would turn a $770 reminder into a $6,165 demand.
  rows: [{
    label: `Rent — ${MONTH_LABEL}`,
    dueDate: r.charge.due_date,
    amount: r.rentOutstanding,
    daysLate: r.x.daysPastDue,
    kind: 'rent',
  }],
  payUrl: PAY_URL,
  landlordName: LANDLORD_NAME,
  landlordEmail: LANDLORD_EMAIL,
  // The rule is deliberately not quoted. `customMessage` already says what
  // happened to the fee and that it restarts, which is the honest version;
  // printing "$15 every day, no maximum" under a sentence forgiving that very
  // fee reads as a threat.
  lateFeeNote: null,
  customMessage: TENANT_NOTE,
})

// In `month` mode the recipients are the people whose fee actually existed; in
// `accrued` mode the reminder is the vehicle, so it is the people who owe rent.
const recipients = MODE === 'month' ? toAnnounce : toRemind

for (const r of recipients) {
  const built = MODE === 'month' ? buildMonthEmail(r) : buildAccruedEmail(r)
  const kind = MODE === 'month' ? 'late_fee_waived' : 'rent_request'
  const amount = MODE === 'month' ? r.forgivenNow : r.rentOutstanding

  console.log(`\n── ${r.payer.name} <${r.payer.email}> ──`)
  console.log(`SUBJECT: ${built.subject}`)
  if (!SEND) { console.log(built.text); continue }

  const items = [{
    scheduledPaymentId: r.charge.id,
    specialPaymentId: null,
    label: MODE === 'month' ? `Late fee — ${MONTH_LABEL} rent` : `Rent — ${MONTH_LABEL}`,
    dueDate: r.charge.due_date,
    amount,
    kind: MODE === 'month' ? 'late_fee' : 'rent',
  }]

  try {
    const { data, error: sErr } = await resend.emails.send({
      from: FROM, to: r.payer.email,
      subject: built.subject, html: built.html, text: built.text,
      replyTo: LANDLORD_EMAIL,
    })
    // Resend reports a rejection in `error` rather than throwing, so without
    // this a bounced address would be logged and counted as delivered.
    if (sErr) throw new Error(sErr.message || 'Resend rejected the send')

    await logPaymentEmail({
      planId: r.charge.plan_id, planTenantId: r.payer.id,
      recipientEmail: r.payer.email, recipientName: r.payer.name,
      subject: built.subject, kind, audience: 'tenant',
      trigger: 'manual', status: 'sent', providerId: data?.id ?? null,
      customMessage: TENANT_NOTE, sentBy: OWNER_ID, items,
    })

    // The waiver was announced in this email, so now it is true to say so.
    await db.from('late_fee_waivers')
      .update({ tenant_notified_at: new Date().toISOString(), tenant_notified_email: r.payer.email })
      .eq('scheduled_payment_id', r.charge.id)

    // Only a rent demand is a reminder. Bumping this for a waiver notice would
    // corrupt the one number the rent-reminder flow reasons about.
    if (MODE === 'accrued') {
      await db.from('scheduled_payments')
        .update({
          reminder_sent_at: new Date().toISOString(),
          reminder_count: num(r.charge.reminder_count) + 1,
        })
        .eq('id', r.charge.id)
    }

    console.log(`✓ sent to ${r.payer.email}`)
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    console.error(`✗ FAILED ${r.payer.email}: ${why}`)
    // A failed send is history too — silence in the log reads as "never told"
    // rather than "never arrived".
    await logPaymentEmail({
      planId: r.charge.plan_id, planTenantId: r.payer.id,
      recipientEmail: r.payer.email, recipientName: r.payer.name,
      subject: built.subject, kind, audience: 'tenant',
      trigger: 'manual', status: 'failed', error: why,
      customMessage: TENANT_NOTE, sentBy: OWNER_ID, items,
    })
  }
}

console.log(SEND ? '\nDone.' : '\nDry run — nothing was written or sent.')
