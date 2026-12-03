/**
 * GET /api/cron/past-due-notices
 *
 * Emails every tenant who missed their most recent rent payment a dated
 * statement of what they owe and what another day of waiting costs. Runs daily
 * and keeps running while the balance stands.
 *
 * ── What it will and will not write to ──────────────────────────────────────
 *
 *   1. **Active leases only.** `leaseIsActive`, on the Phoenix calendar — the
 *      same gate the tenant portal uses. A plan with no lease, a lease that has
 *      not started, and a tenancy that ended are all skipped, because arrears
 *      on a finished tenancy are a move-out reconciliation (see
 *      `inspections.ts`) and not something to chase daily. A UTC date would end
 *      a tenancy at 5pm on its last day and silently drop that tenant.
 *   2. **The most recent rent due must be unpaid.** Decided by `pastDueNotice`,
 *      not here. "Owes something" is a much wider set — it includes a tenant
 *      who is fully paid up but has an old uncollected fee — and writing to
 *      those people every morning is how this becomes spam.
 *   3. **Never a demo lease.** A plan should not exist on one (the database
 *      forbids it) but a lease flagged after the fact leaves a live schedule
 *      behind, and emailing a real person about rehearsal rent is the one
 *      failure here that cannot be taken back.
 *   4. **Never a terminated payer.** Their rows stay on the schedule; the debt
 *      is settled elsewhere.
 *   5. **Once per payer per billing day, enforced by the database.** The claim
 *      row goes in *before* the send and the unique index on
 *      `(plan_tenant_id, as_of)` is what makes a retried or double-fired cron
 *      harmless. Claiming after the send — the pattern `rent-reminders` uses,
 *      correctly, for a once-ever notice — would risk a tenant getting the same
 *      dunning letter twice in a morning.
 *
 * ── Why the figures are recomputed here ─────────────────────────────────────
 *
 * Every number is derived from the charge rows and the lease's own fee rule
 * through `pastDueNotice`, which runs on `warningBasis` → `tenantCharges` →
 * `explainLateFee`. That is the same chain `/api/tenant/pay` prices with, so
 * what this email quotes is what the tenant's card would be charged. Nothing
 * reads `late_fees_applied`, which is corrupt on this database.
 *
 * `?dry=1` reports exactly who would be written to, sends nothing, claims
 * nothing. It is the only safe way to point this at production data.
 * `?date=YYYY-MM-DD` aims a dry run at another billing day.
 *
 * Secured with CRON_SECRET, like the other cron routes.
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { NextRequest } from 'next/server'
import { getSiteUrl } from '@/lib/siteUrl'
import { billingToday, type LateFeeRuleLike } from '@/lib/rentPayments'
import { leaseIsActive } from '@/lib/tenantMaintenance'
import { pastDueNotice, type PastDueNotice } from '@/lib/pastDue'
import { buildPastDueEmail } from '@/lib/pastDueEmails'
import { logPaymentEmail, type PaymentEmailItem } from '@/lib/paymentEmailLog'
import type { TenantScheduledRow, TenantSpecialRow } from '@/lib/tenantCharges'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

const FROM = 'HomeHive <hello@homehive.live>'
const KIND = 'past_due_daily'

/** Postgres unique-violation. The claim already exists, so somebody else has it. */
const UNIQUE_VIOLATION = '23505'

const num = (v: unknown) => Number(v ?? 0)

/** PostgREST returns an embedded one-to-one as either an object or a one-row
 *  array depending on how it inferred the relationship. Both mean the same
 *  thing, and guessing wrong is a silent null. */
const one = <T,>(v: T | T[] | null | undefined): T | null =>
  (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))

/**
 * The plan join, as the `select` below actually returns it.
 *
 * Declared rather than inferred because every field here is read into money
 * arithmetic, and `any` at this boundary is how a renamed column becomes a
 * `NaN` in a tenant's statement rather than a type error.
 */
type PlanRow = {
  id: string
  owner_id: string
  property_id: string | null
  lease_id: string | null
  name: string | null
  property: { name: string | null } | { name: string | null }[] | null
  lease: LeaseRow | LeaseRow[] | null
  rule: LateFeeRuleLike | LateFeeRuleLike[] | null
  tenants: PayerRow[] | null
  scheduled_payments: ScheduledRow[] | null
  special_payments: SpecialRow[] | null
}

type LeaseRow = {
  id: string
  property_id: string
  start_date: string | null
  end_date: string | null
  unit_number: string | null
  is_demo: boolean | null
}

type PayerRow = { id: string; name: string | null; email: string | null; status: string | null }

type ScheduledRow = {
  id: string
  plan_tenant_id: string | null
  due_date: string
  amount: number | string
  status: string
  paid_amount: number | string | null
  paid_date: string | null
  submitted_at: string | null
  late_fee_paid: number | string | null
}

type SpecialRow = {
  id: string
  plan_tenant_id: string | null
  label: string
  amount: number | string
  due_date: string | null
  status: string
}

type Target = {
  ownerId: string
  planId: string
  planTenantId: string
  leaseId: string | null
  propertyId: string | null
  propertyName: string
  unitLabel: string | null
  tenantName: string
  email: string
  rule: LateFeeRuleLike | null
  notice: PastDueNotice
  landlordName: string | null
  landlordEmail: string | null
  /** Consecutive days chased, including today. */
  dayIndex: number
  /** The charges the statement itemised, for the landlord's email history. */
  logItems: PaymentEmailItem[]
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (!process.env.RESEND_API_KEY) {
    return Response.json({ error: 'Email is not configured' }, { status: 500 })
  }

  const params = new URL(req.url).searchParams
  const dryRun = params.get('dry') === '1'

  // A date override is honoured only together with `dry=1`. Rent lands on the
  // 1st, so a dry run on an arbitrary day proves little; this makes the
  // selection inspectable without ever being able to post a statement dated
  // for the wrong day.
  const override = dryRun ? params.get('date') : null
  const now = override && /^\d{4}-\d{2}-\d{2}$/.test(override)
    ? new Date(override + 'T12:00:00Z')
    : new Date()
  const today = billingToday(now)

  // ── Narrow to the plans that could possibly owe something ─────────────────
  // Every unsettled rent row whose due day has fully passed. Whether the
  // *most recent* one is among them is `pastDueNotice`'s question, not this
  // query's — this only avoids loading the whole portfolio.
  const { data: overdue, error: overdueErr } = await supabaseAdmin
    .from('scheduled_payments')
    .select('plan_id')
    .lt('due_date', today)
    .not('status', 'in', '(paid,processing,voided)')
  if (overdueErr) {
    console.error('[past-due-notices] overdue lookup failed', overdueErr.message)
    return Response.json({ error: 'Lookup failed' }, { status: 500 })
  }

  const planIds = [...new Set((overdue ?? []).map(r => r.plan_id).filter(Boolean))] as string[]
  if (planIds.length === 0) {
    return Response.json({ ok: true, asOf: today, sent: 0, note: 'nothing past due' })
  }

  // The whole plan, not just the overdue rows: a fee outstanding on rent that
  // has since settled is still owed (`tenantCharges` rule 2), and the trigger
  // needs the complete history to know which month was the most recent.
  const { data: plans, error: planErr } = await supabaseAdmin
    .from('payment_plans')
    .select(`
      id, owner_id, property_id, lease_id, name,
      property:properties ( name ),
      lease:leases ( id, property_id, start_date, end_date, unit_number, is_demo ),
      rule:late_fee_rules ( grace_period_days, fee_amount, frequency_days, max_total_fees ),
      tenants:payment_plan_tenants ( id, name, email, status ),
      scheduled_payments (
        id, plan_tenant_id, due_date, amount, status, paid_amount, paid_date,
        submitted_at, late_fee_paid
      ),
      special_payments ( id, plan_tenant_id, label, amount, due_date, status )
    `)
    .in('id', planIds)
  if (planErr) {
    console.error('[past-due-notices] plan lookup failed', planErr.message)
    return Response.json({ error: 'Lookup failed' }, { status: 500 })
  }

  // ── Waivers ───────────────────────────────────────────────────────────────
  // A waived fee is owed nothing and must not be chased. It only leaves the
  // arithmetic if it rides on the row — see `tenantCharges` rule 4.
  const planRows = (plans ?? []) as unknown as PlanRow[]
  const allScheduledIds = planRows.flatMap(p => (p.scheduled_payments ?? []).map(s => s.id))
  const waivedBy = new Map<string, number>()
  if (allScheduledIds.length > 0) {
    const { data: waivers } = await supabaseAdmin
      .from('late_fee_waivers')
      .select('scheduled_payment_id, amount')
      .in('scheduled_payment_id', allScheduledIds)
    for (const w of waivers ?? []) {
      waivedBy.set(
        w.scheduled_payment_id,
        (waivedBy.get(w.scheduled_payment_id) ?? 0) + num(w.amount),
      )
    }
  }

  const ownerIds = [...new Set(planRows.map(p => p.owner_id).filter(Boolean))]
  const { data: profiles } = ownerIds.length
    // Never `first_name`: `profiles` has no such column, and selecting it nulls
    // the whole row rather than erroring — which once killed every landlord
    // rent email on this platform.
    ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', ownerIds)
    : { data: [] as { id: string; full_name: string | null; email: string | null }[] }
  const profileById = new Map((profiles ?? []).map(p => [p.id, p]))

  // ── Build the list ────────────────────────────────────────────────────────
  const candidates: Omit<Target, 'dayIndex'>[] = []
  const skipped = { noLease: 0, inactiveLease: 0, demo: 0, terminated: 0, noEmail: 0, notBehind: 0 }

  for (const plan of planRows) {
    const lease = one(plan.lease)
    // Rule 1. An unsigned draft and a finished tenancy are both "not now".
    if (!lease) { skipped.noLease += 1; continue }
    if (lease.is_demo) { skipped.demo += 1; continue }          // Rule 3
    if (!leaseIsActive(
      { id: lease.id, property_id: lease.property_id, start_date: lease.start_date, end_date: lease.end_date },
      now,
    )) { skipped.inactiveLease += 1; continue }

    const rule = one(plan.rule)
    const propertyName = one(plan.property)?.name ?? plan.name ?? 'your home'
    const profile = profileById.get(plan.owner_id)

    for (const pt of plan.tenants ?? []) {
      if (pt.status !== 'active') { skipped.terminated += 1; continue }   // Rule 4
      const email = (pt.email ?? '').trim()
      if (!email) { skipped.noEmail += 1; continue }

      const scheduled: TenantScheduledRow[] = (plan.scheduled_payments ?? [])
        .filter(s => s.plan_tenant_id === pt.id)
        .map(s => ({
          id: s.id,
          due_date: s.due_date,
          amount: num(s.amount),
          status: s.status,
          paid_amount: num(s.paid_amount),
          paid_date: s.paid_date ?? null,
          // The field the deadline is actually about: a debit submitted on the
          // due date and still clearing was on time, whatever `paid_date` says.
          submitted_at: s.submitted_at ?? null,
          late_fee_paid: num(s.late_fee_paid),
          late_fee_waived: waivedBy.get(s.id) ?? 0,
        }))

      const specials: TenantSpecialRow[] = (plan.special_payments ?? [])
        .filter(s => s.plan_tenant_id === pt.id)
        .map(s => ({
          id: s.id,
          label: s.label,
          amount: num(s.amount),
          status: s.status,
          due_date: s.due_date ?? null,
        }))

      const notice = pastDueNotice(scheduled, specials, rule, now)
      if (!notice.sendable) { skipped.notBehind += 1; continue }          // Rule 2

      const logItems: PaymentEmailItem[] = [
        ...notice.basis.rent.map(l => ({
          scheduledPaymentId: l.id, specialPaymentId: null,
          label: l.label, dueDate: l.dueDate, amount: l.amount, kind: 'rent' as const,
        })),
        ...notice.basis.charges.map(l => ({
          scheduledPaymentId: null, specialPaymentId: l.id,
          label: l.label, dueDate: l.dueDate, amount: l.amount, kind: 'charge' as const,
        })),
        // A late fee has no row of its own: it rides on the rent it was
        // assessed against, and only `kind` tells them apart.
        ...notice.basis.fees.map(l => ({
          scheduledPaymentId: l.id, specialPaymentId: null,
          label: l.label, dueDate: l.dueDate, amount: l.amount, kind: 'late_fee' as const,
        })),
      ]

      candidates.push({
        ownerId: plan.owner_id,
        planId: plan.id,
        planTenantId: pt.id,
        leaseId: plan.lease_id ?? null,
        propertyId: plan.property_id ?? null,
        propertyName,
        unitLabel: lease.unit_number ?? null,
        tenantName: pt.name ?? 'there',
        email,
        rule,
        notice,
        landlordName: profile?.full_name || null,
        landlordEmail: profile?.email?.trim() || null,
        logItems,
      })
    }
  }

  if (candidates.length === 0) {
    return Response.json({ ok: true, asOf: today, sent: 0, skipped, note: 'nobody is behind on an active lease' })
  }

  // ── Already written to today? And for how many days running? ──────────────
  // One query for both: today's row is the claim, yesterday's is the streak.
  const payerIds = candidates.map(c => c.planTenantId)
  const yesterday = (() => {
    const d = new Date(today + 'T00:00:00')
    d.setDate(d.getDate() - 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })()

  const { data: priorRows } = await supabaseAdmin
    .from('rent_past_due_notices')
    .select('plan_tenant_id, as_of, day_index')
    .in('plan_tenant_id', payerIds)
    .in('as_of', [today, yesterday])

  const claimedToday = new Set(
    (priorRows ?? []).filter(r => r.as_of === today).map(r => r.plan_tenant_id))
  const streakByPayer = new Map(
    (priorRows ?? []).filter(r => r.as_of === yesterday).map(r => [r.plan_tenant_id, r.day_index as number]))

  const targets: Target[] = candidates
    .filter(c => !claimedToday.has(c.planTenantId))
    .map(c => ({ ...c, dayIndex: (streakByPayer.get(c.planTenantId) ?? 0) + 1 }))

  if (dryRun) {
    return Response.json({
      ok: true, dryRun: true, asOf: today, skipped,
      alreadySentToday: candidates.length - targets.length,
      would_send: targets.map(t => ({
        to: t.email,
        tenant: t.tenantName,
        property: t.propertyName,
        dayIndex: t.dayIndex,
        missed: t.notice.missed?.label ?? null,
        daysLate: t.notice.missed?.daysLate ?? 0,
        rentAndCharges: t.notice.basis.rentTotal + t.notice.basis.chargeTotal,
        lateFees: t.notice.basis.feeTotal,
        total: t.notice.basis.total,
        feePerDay: t.notice.perDay,
        projected: t.notice.projection.map(p => ({ inDays: p.inDays, feeTotal: p.feeTotal })),
        feeStops: t.notice.stops,
      })),
    })
  }

  if (targets.length === 0) {
    return Response.json({ ok: true, asOf: today, sent: 0, skipped, note: 'everyone behind has already been written to today' })
  }

  const resend = new Resend(process.env.RESEND_API_KEY)
  const payUrl = `${getSiteUrl()}/dashboard/lease?tab=payments&pay=1`
  const sent: string[] = []
  const failed: { to: string; reason: string }[] = []

  for (const t of targets) {
    const { basis, missed, projection, perDay } = t.notice

    // Rule 5: claim first. A unique violation means this payer already has
    // today's statement — from a retry, or a second region firing the same
    // cron — and the right response is to move on quietly.
    const { data: claim, error: claimErr } = await supabaseAdmin
      .from('rent_past_due_notices')
      .insert([{
        owner_id: t.ownerId,
        plan_id: t.planId,
        plan_tenant_id: t.planTenantId,
        lease_id: t.leaseId,
        property_id: t.propertyId,
        as_of: basis.asOf,
        missed_payment_id: missed?.id ?? null,
        missed_due_date: missed?.dueDate ?? null,
        rent_due: basis.rentTotal,
        charge_due: basis.chargeTotal,
        late_fee_due: basis.feeTotal,
        total_due: basis.total,
        days_late: missed?.daysLate ?? basis.oldestDaysLate,
        // The 30-day figure, which is the last milestone when there is one.
        projected_fee_30d: projection.length > 0
          ? projection[projection.length - 1].feeTotal
          : basis.feeTotal,
        fee_per_day: perDay,
        day_index: t.dayIndex,
        email_status: 'pending',
        recipient_email: t.email,
      }])
      .select('id')
      .single()

    if (claimErr) {
      if (claimErr.code === UNIQUE_VIOLATION) continue
      console.error('[past-due-notices] could not claim', t.email, claimErr.message)
      failed.push({ to: t.email, reason: `claim failed: ${claimErr.message}` })
      continue
    }

    const settle = async (status: 'sent' | 'failed') => {
      const { error } = await supabaseAdmin
        .from('rent_past_due_notices')
        .update({ email_status: status })
        .eq('id', claim.id)
      if (error) console.error('[past-due-notices] could not settle claim', claim.id, error.message)
    }

    const { subject, html, text } = buildPastDueEmail({
      tenantName: t.tenantName,
      propertyName: t.propertyName,
      unitLabel: t.unitLabel,
      notice: t.notice,
      payUrl,
      rule: t.rule,
      landlordName: t.landlordName,
      landlordEmail: t.landlordEmail,
    })

    try {
      const { data: sendData, error } = await resend.emails.send({
        from: FROM, to: t.email, subject, html, text,
        // A reply to a rent statement is the thing that actually resolves it,
        // and it should land with the landlord rather than with us.
        ...(t.landlordEmail ? { replyTo: t.landlordEmail } : {}),
      })

      await settle(error ? 'failed' : 'sent')

      // The landlord's own history, so "nobody has chased this tenant" is never
      // said about somebody who has been written to every morning for a week.
      await logPaymentEmail({
        planId: t.planId,
        planTenantId: t.planTenantId,
        recipientEmail: t.email,
        recipientName: t.tenantName,
        subject,
        kind: KIND,
        audience: 'tenant',
        trigger: 'auto',
        status: error ? 'failed' : 'sent',
        error: error?.message ?? null,
        providerId: sendData?.id ?? null,
        // Nobody pressed a button: a cron send has no sender to attribute.
        sentBy: null,
        items: t.logItems,
      })

      if (error) { failed.push({ to: t.email, reason: error.message }); continue }
      sent.push(t.email)
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e)
      failed.push({ to: t.email, reason })
      await settle('failed')
      await logPaymentEmail({
        planId: t.planId,
        planTenantId: t.planTenantId,
        recipientEmail: t.email,
        recipientName: t.tenantName,
        subject,
        kind: KIND,
        audience: 'tenant',
        trigger: 'auto',
        status: 'failed',
        error: reason,
        sentBy: null,
        items: t.logItems,
      })
    }
  }

  return Response.json({ ok: true, asOf: today, sent: sent.length, failed, skipped })
}
