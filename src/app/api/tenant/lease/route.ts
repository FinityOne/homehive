/**
 * GET /api/tenant/lease
 *
 * Everything a signed-in tenant may see about their own tenancy: the lease,
 * their share of the rent broken down by line item, their payment history and
 * what they currently owe.
 *
 * Served through the service role rather than tenant-facing RLS: the payment
 * tables are landlord-owned, and a tenant must see exactly their own rows and
 * nothing about a housemate. That's a filter this route applies explicitly.
 */
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { loadTenantIdentity, tenantNames, payerBelongsToTenant } from '@/lib/tenantIdentity'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: { user }, error: authErr } = await supabaseAdmin.auth.getUser(token)
  if (authErr || !user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const identity = await loadTenantIdentity(supabaseAdmin, user)
  if (!identity) return Response.json({ tenancies: [] })

  const mine = identity.leaseTenants
  if (mine.length === 0) return Response.json({ tenancies: [] })

  const leaseIds = [...new Set(mine.map(lt => lt.lease_id))]

  const { data: leases } = await supabaseAdmin
    .from('leases')
    .select('id, property_id, start_date, end_date, rent_amount, unit_number, notes, is_demo, property:properties ( id, name, address, slug )')
    .in('id', leaseIds)

  const { data: plans } = await supabaseAdmin
    .from('payment_plans')
    .select('id, lease_id, due_day, name, tenants:payment_plan_tenants ( id, name, email, monthly_total, start_date, end_date, status ), rule:late_fee_rules ( grace_period_days, fee_amount, frequency_days, max_total_fees )')
    .in('lease_id', leaseIds)

  const tenancies = []

  for (const lease of leases ?? []) {
    // A demo lease never bills. It keeps its place in the tenant's list — the
    // tenancy itself is real to them — but no plan, schedule or charge is
    // carried through, so there is nothing on the page to pay and nothing to
    // mistake for a balance.
    const plan = lease.is_demo ? null : (plans ?? []).find((p: any) => p.lease_id === lease.id)

    // Which payer on this plan is *me*? Email, then an exact full-name match on
    // this lease. Nothing looser — see src/lib/tenantIdentity.ts.
    const myNames = tenantNames(identity, lease.id)
    const me = plan
      ? (plan.tenants ?? []).find((t: any) => payerBelongsToTenant(t, identity, myNames)) ?? null
      : null

    // A plan exists and names payers, but none of them is recognisably this
    // tenant. Saying "no lease" would send them off to browse listings; the
    // truth is their landlord has their details recorded differently.
    const unmatchedPlan = !!plan && (plan.tenants ?? []).length > 0 && !me

    let lineItems: any[] = []
    let installments: any[] = []
    let scheduled: any[] = []
    let specials: any[] = []
    let waivers: any[] = []

    if (me) {
      const [li, sp, spec] = await Promise.all([
        supabaseAdmin.from('payment_line_items')
          // `notes` is the charge explaining itself — "pet rent for Dewey,
          // agreed 1 Nov 2026". A line the tenant cannot account for is the
          // one they email about, so it travels with the amount.
          .select('id, category, label, amount, notes').eq('plan_tenant_id', me.id),
        supabaseAdmin.from('scheduled_payments')
          // `late_fees_applied` is deliberately absent: it is the stale column,
          // and the only safe thing to do with it is not ship it. The fee is
          // derived from the rule; `late_fee_paid` is fee money that arrived.
          // `submitted_at` is what the late fee is actually judged against, so
          // leaving it out would quote the tenant a fee for the days their ACH
          // debit spent clearing.
          .select('id, due_date, amount, status, paid_amount, paid_date, submitted_at, late_fee_paid, payment_method, processing_fee, notes')
          .eq('plan_tenant_id', me.id).order('due_date'),
        supabaseAdmin.from('special_payments')
          // `notes` for the same reason as on the line items above: a one-off
          // charge is the hardest kind to recognise months later.
          .select('id, category, label, amount, due_date, status, paid_date, submitted_at, payment_method, processing_fee, notes')
          .eq('plan_tenant_id', me.id).order('due_date'),
      ])
      lineItems = li.data ?? []
      scheduled = sp.data ?? []
      specials = spec.data ?? []

      // Every part payment on these months, clearing or landed.
      //
      // Two different jobs, from one read. The ones still clearing are held
      // back from what the tenant is asked for (below); the ones that landed
      // are the only record a tenant has that their $300 arrived, because a
      // part paid month has no `paid_date` and so never reaches the receipt
      // list built from the charge rows.
      // Part payments still clearing. These are deliberately absent from
      // `paid_amount` until the money lands, so without them the page would
      // ask a tenant for rent they already sent — and, on ACH, keep asking
      // for the days the bank takes. Named on the row rather than netted off,
      // because what is owed has not changed until the debit clears.
      const ids = scheduled.map((s: any) => s.id)
      if (ids.length > 0) {
        const { data: parts } = await supabaseAdmin
          .from('rent_installments')
          .select('id, scheduled_payment_id, amount, processing_fee, method, status, settled_at, created_at')
          .in('scheduled_payment_id', ids)
        for (const row of parts ?? []) {
          const charge = scheduled.find((s: any) => s.id === row.scheduled_payment_id)
          if (!charge) continue
          if (row.status === 'processing') {
            charge.clearing_amount = Math.round(
              ((charge.clearing_amount ?? 0) + Number(row.amount ?? 0)) * 100,
            ) / 100
          }
        }
        installments = (parts ?? []).map(row => ({
          id: row.id as string,
          scheduled_payment_id: row.scheduled_payment_id as string,
          amount: Number(row.amount ?? 0),
          processing_fee: Number(row.processing_fee ?? 0),
          method: row.method ?? null,
          status: row.status as string,
          /** The day the money moved, in the same `YYYY-MM-DD` shape as `paid_date`. */
          date: String(row.settled_at ?? row.created_at ?? '').slice(0, 10) || null,
        }))
      }

      // Fees the landlord has written off. Without these the tenant's page
      // would quote — and the pay sheet would ask for — a fee that has already
      // been forgiven.
      if (ids.length > 0) {
        const { data: w } = await supabaseAdmin
          .from('late_fee_waivers')
          // `reason` is deliberately absent: it is the landlord's private note
          // ("not worth chasing"), and it is not for the tenant. `tenant_note`
          // is the sentence the landlord wrote *to* them, so it is theirs to
          // see again here rather than only in an email they may have lost.
          .select('scheduled_payment_id, amount, created_at, tenant_note')
          .in('scheduled_payment_id', ids)
        waivers = w ?? []
      }
    }

    tenancies.push({
      lease: {
        id: lease.id,
        start_date: lease.start_date,
        end_date: lease.end_date,
        unit_number: lease.unit_number,
        rent_amount: lease.rent_amount,
        is_demo: !!lease.is_demo,
        property: lease.property,
      },
      plan: plan ? { id: plan.id, due_day: plan.due_day, name: plan.name } : null,
      lateFeeRule: plan ? (Array.isArray(plan.rule) ? plan.rule[0] ?? null : plan.rule ?? null) : null,
      me: me ? { id: me.id, name: me.name, monthly_total: Number(me.monthly_total), status: me.status } : null,
      housemateCount: plan ? Math.max(0, (plan.tenants ?? []).length - 1) : 0,
      unmatchedPlan,
      lineItems: lineItems.map(l => ({ ...l, amount: Number(l.amount) })),
      scheduled: scheduled.map(s => {
        const waiver = waivers.find(w => w.scheduled_payment_id === s.id) ?? null
        return {
          ...s,
          amount: Number(s.amount),
          paid_amount: Number(s.paid_amount ?? 0),
          clearing_amount: Number(s.clearing_amount ?? 0),
          late_fee_paid: Number(s.late_fee_paid ?? 0),
          late_fee_waived: Number(waiver?.amount ?? 0),
          // The write-off as an event the tenant can see, not merely a number
          // that nets a charge to zero. A fee that silently stops being shown
          // reads as a bug; "your landlord waived this on October 4th" reads
          // as what actually happened, and is their receipt if it is ever
          // raised again.
          late_fee_waiver: waiver
            ? {
                amount: Number(waiver.amount ?? 0),
                waivedOn: waiver.created_at,
                note: waiver.tenant_note ?? null,
              }
            : null,
          processing_fee: Number(s.processing_fee ?? 0),
        }
      }),
      specials: specials.map(s => ({
        ...s,
        amount: Number(s.amount),
        processing_fee: Number(s.processing_fee ?? 0),
      })),
      installments,
    })
  }

  return Response.json({ name: identity.fullName, tenancies })
}
