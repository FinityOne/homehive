/**
 * Tell every tenant on an active lease that bank transfers now close five days
 * before rent is due.
 *
 * One-off announcement, run from the command line, because that is what it is:
 * a policy change that has to reach everyone once, before the next due date,
 * and never again. There is no cron here deliberately — a second copy of this
 * email a month later is noise, and the standing version of the message now
 * lives in every rent reminder (`achEmailNote` in src/lib/rentPayments.ts) and
 * in the payment sheet itself.
 *
 * ── Who it writes to ────────────────────────────────────────────────────────
 *
 *   1. **Active leases only** — `leaseIsActive`, on the Phoenix calendar, the
 *      same gate the portal and the past-due cron use. A tenancy that has not
 *      started or has ended is not paying rent through this flow.
 *   2. **Never a demo lease.** Emailing a real person about rehearsal rent is
 *      the one mistake here that cannot be taken back.
 *   3. **Active payers with an email.** A terminated payer's rows stay on the
 *      schedule; their debt is settled elsewhere.
 *   4. **One email per person.** A tenant on two plans (a renewal, a second
 *      room) is one human being. Deduped on the address, keeping the soonest
 *      upcoming rent — which is the deadline that binds them first.
 *
 * The dated block quotes each tenant's own next unpaid rent row, so the cutoff
 * date in their inbox is theirs and not a portfolio average. A tenant with
 * nothing left on the schedule still gets the rule, without a date.
 *
 * Dry run (the default — prints the roster and one full email, sends nothing):
 *   node --experimental-strip-types --no-warnings --env-file=.env.local \
 *     --import ./scripts/ts-resolve.mjs scripts/send-ach-policy-notice.mjs
 *
 * For real:
 *   … scripts/send-ach-policy-notice.mjs --send
 *
 * One address only, to check it in a real inbox first:
 *   … scripts/send-ach-policy-notice.mjs --send --only you@example.com
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

const { buildAchPolicyEmail } = await import('../src/lib/achPolicyEmails.ts')
const { logPaymentEmail } = await import('../src/lib/paymentEmailLog.ts')
const { leaseIsActive } = await import('../src/lib/tenantMaintenance.ts')
const { billingToday, achCutoffDate, ACH_LEAD_DAYS } = await import('../src/lib/rentPayments.ts')

const SEND = process.argv.includes('--send')
const onlyIdx = process.argv.indexOf('--only')
const ONLY = onlyIdx > -1 ? (process.argv[onlyIdx + 1] ?? '').trim().toLowerCase() : null

const FROM = 'HomeHive <hello@homehive.live>'
const KIND = 'ach_policy_notice'
const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'
const PAY_URL = `${SITE}/dashboard/lease?tab=payments`

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  process.exit(1)
}
const db = createClient(url, key, { auth: { persistSession: false } })

const num = (v) => Number(v ?? 0)
/** PostgREST hands back an embedded one-to-one as an object or a one-row array. */
const one = (v) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))

const now = new Date()
const today = billingToday(now)

const { data: plans, error } = await db
  .from('payment_plans')
  .select(`
    id, owner_id, name,
    property:properties ( name ),
    lease:leases ( id, property_id, start_date, end_date, unit_number, is_demo ),
    tenants:payment_plan_tenants ( id, name, email, status ),
    scheduled_payments ( id, plan_tenant_id, due_date, amount, paid_amount, status )
  `)
if (error) {
  console.error('Plan lookup failed:', error.message)
  process.exit(1)
}

const ownerIds = [...new Set((plans ?? []).map(p => p.owner_id).filter(Boolean))]
// Never `first_name`: `profiles` has no such column, and selecting it nulls the
// whole row rather than erroring.
const { data: profiles } = ownerIds.length
  ? await db.from('profiles').select('id, full_name, email').in('id', ownerIds)
  : { data: [] }
const profileById = new Map((profiles ?? []).map(p => [p.id, p]))

/** email → the one notice that person gets. */
const targets = new Map()
const skipped = { noLease: 0, inactiveLease: 0, demo: 0, terminated: 0, noEmail: 0 }

for (const plan of plans ?? []) {
  const lease = one(plan.lease)
  if (!lease) { skipped.noLease += 1; continue }
  if (lease.is_demo) { skipped.demo += 1; continue }
  if (!leaseIsActive(
    { id: lease.id, property_id: lease.property_id, start_date: lease.start_date, end_date: lease.end_date },
    now,
  )) { skipped.inactiveLease += 1; continue }

  const propertyName = one(plan.property)?.name ?? plan.name ?? 'your home'
  const profile = profileById.get(plan.owner_id)

  for (const pt of plan.tenants ?? []) {
    if (pt.status !== 'active') { skipped.terminated += 1; continue }
    const email = (pt.email ?? '').trim()
    if (!email) { skipped.noEmail += 1; continue }

    // The soonest rent this tenant still owes — overdue rows included.
    //
    // The date floor that used to be here (`due_date >= today`) was right for
    // the original announcement and wrong for this one. A tenant carrying rent
    // that is already past due has a payment due in the only sense that
    // matters, and the one-time allowance reaches them too: while it runs, a
    // dated charge is payable by bank transfer *however* far past due it is
    // (see ACH_GRACE_UNTIL). Excluding them would withhold the exception from
    // exactly the people most likely to need it.
    const next = (plan.scheduled_payments ?? [])
      .filter(s =>
        s.plan_tenant_id === pt.id
        && !['paid', 'processing', 'voided'].includes(s.status)
        && num(s.amount) - num(s.paid_amount) > 0)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))[0] ?? null

    const row = {
      planId: plan.id,
      planTenantId: pt.id,
      tenantName: pt.name ?? 'there',
      email,
      propertyName,
      unitLabel: lease.unit_number ?? null,
      nextDueDate: next?.due_date ?? null,
      nextDueAmount: next ? Math.round((num(next.amount) - num(next.paid_amount)) * 100) / 100 : null,
      landlordName: profile?.full_name || null,
      landlordEmail: profile?.email?.trim() || null,
    }

    const seenKey = email.toLowerCase()
    const seen = targets.get(seenKey)
    // Rule 4: one email each, quoting whichever deadline lands first.
    if (!seen || (row.nextDueDate && (!seen.nextDueDate || row.nextDueDate < seen.nextDueDate))) {
      targets.set(seenKey, row)
    }
  }
}

let list = [...targets.values()].sort((a, b) => a.email.localeCompare(b.email))

// Rule 5: only tenants with rent actually outstanding.
//
// This send is about a deadline for paying a specific charge, so a tenant with
// nothing on the schedule has nothing to act on and no date to be given. They
// are not wronged by the omission: the standing version of this message is in
// the payment sheet and in every rent reminder they will get when a charge does
// appear. Counted rather than silently dropped, so the roster explains itself.
const noBalance = list.filter(t => !t.nextDueDate)
list = list.filter(t => t.nextDueDate)

if (ONLY) list = list.filter(t => t.email.toLowerCase() === ONLY)

console.log(`\nBank-transfer policy notice — ${ACH_LEAD_DAYS}-day cutoff`)
console.log(`Billing day: ${today}`)
console.log(`Skipped: ${JSON.stringify(skipped)}`)
console.log(`No rent outstanding (not written to): ${noBalance.length}`)
console.log(`Recipients: ${list.length}${ONLY ? ` (filtered to ${ONLY})` : ''}\n`)

for (const t of list) {
  console.log(
    `  ${t.email.padEnd(34)} ${t.tenantName.padEnd(22)} ${t.propertyName}` +
    (t.nextDueDate
      ? `  → next rent ${t.nextDueDate}, bank transfer by ${achCutoffDate(t.nextDueDate)}`
      : '  → no upcoming rent scheduled'),
  )
}

if (list.length === 0) {
  console.log('\nNobody to write to. Nothing sent.')
  process.exit(0)
}

if (!SEND) {
  const sample = buildAchPolicyEmail({ ...list[0], payUrl: PAY_URL })
  console.log('\n── Sample (first recipient) ───────────────────────────────')
  console.log(`To:      ${list[0].email}`)
  console.log(`Subject: ${sample.subject}\n`)
  console.log(sample.text)
  console.log('\n───────────────────────────────────────────────────────────')
  console.log('Dry run — nothing was sent. Re-run with --send to send it.')
  process.exit(0)
}

if (!process.env.RESEND_API_KEY) {
  console.error('RESEND_API_KEY is missing — cannot send.')
  process.exit(1)
}
const resend = new Resend(process.env.RESEND_API_KEY)

let sent = 0
const failed = []

for (const t of list) {
  const email = buildAchPolicyEmail({ ...t, payUrl: PAY_URL })
  try {
    const { data, error: sendErr } = await resend.emails.send({
      from: FROM,
      to: t.email,
      // Omitted rather than passed as undefined, like every other send here.
      ...(t.landlordEmail ? { replyTo: t.landlordEmail } : {}),
      subject: email.subject,
      html: email.html,
      text: email.text,
    })
    if (sendErr) throw new Error(sendErr.message)
    sent += 1
    console.log(`  sent → ${t.email}`)
    // Logged so the landlord's email history shows every tenant was told, and
    // so a re-run can be checked against it. No items: this email asks for no
    // money, and a zero-amount request row in the history would read as one.
    await logPaymentEmail({
      planId: t.planId,
      planTenantId: t.planTenantId,
      recipientEmail: t.email,
      recipientName: t.tenantName,
      subject: email.subject,
      kind: KIND,
      audience: 'tenant',
      trigger: 'manual',
      status: 'sent',
      providerId: data?.id ?? null,
      items: [],
    })
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e)
    failed.push({ to: t.email, reason })
    console.error(`  FAILED → ${t.email}: ${reason}`)
    // A failed send is logged too: silence in the history reads as "never
    // told" rather than "never arrived".
    await logPaymentEmail({
      planId: t.planId,
      planTenantId: t.planTenantId,
      recipientEmail: t.email,
      recipientName: t.tenantName,
      subject: email.subject,
      kind: KIND,
      audience: 'tenant',
      trigger: 'manual',
      status: 'failed',
      error: reason,
      items: [],
    })
  }
}

console.log(`\nSent ${sent} of ${list.length}.`)
if (failed.length > 0) console.log(`Failed: ${JSON.stringify(failed, null, 2)}`)
