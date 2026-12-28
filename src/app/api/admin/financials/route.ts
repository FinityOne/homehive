// The money the platform itself makes.
//
// /api/admin/payments answers "who is on which plan". This answers a different
// question: of everything that moved this month, how much did we keep once
// Stripe was paid? Those are separate enough — different tables, different
// arithmetic — that mixing them into one handler would make both harder to read.
//
// This file is only the gate and the fetch. The arithmetic is in
// src/lib/financials.ts, which takes rows and returns the report.

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import {
  buildFinancials,
  type PaymentRow, type PlanRow, type PayerRow,
  type SubRow, type UnlockRow, type ProfileRow, type BoostRow,
} from '@/lib/financials'
import { buildLandlordBooks, type LateFeeRuleRow } from '@/lib/landlordBooks'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: callerProfile } = await supabaseAdmin
    .from('profiles').select('role').eq('id', user.id).single()
  if (callerProfile?.role !== 'admin')
    return Response.json({ error: 'Forbidden' }, { status: 403 })

  const [
    { data: scheduledRows },
    { data: specialRows },
    { data: planRows },
    { data: payerRows },
    { data: subRows },
    { data: unlockRows },
    { data: ruleRows },
    { data: waiverRows },
    { data: boostRows },
  ] = await Promise.all([
    // `late_fees_applied` comes along only so the per-landlord view can show
    // how far the stored column has drifted from the derived figure. Nothing
    // adds it up as money — see the note in landlordBooks.ts.
    // `submitted_at` is the date a late fee is judged against — without it the
    // books measured to `paid_date` and read every ACH debit as late by the
    // length of its own clearing window. `late_fee_paid` is fee money that
    // genuinely arrived, subtracted from what is still owed.
    supabaseAdmin.from('scheduled_payments')
      .select('id, plan_id, plan_tenant_id, due_date, amount, paid_amount, paid_date, submitted_at, status, payment_method, processing_fee, recorded_by, stripe_payment_intent_id, updated_at, late_fees_applied, late_fee_paid'),
    supabaseAdmin.from('special_payments')
      .select('id, plan_id, plan_tenant_id, category, label, amount, due_date, paid_date, status, payment_method, processing_fee, recorded_by, stripe_payment_intent_id, updated_at'),
    supabaseAdmin.from('payment_plans')
      .select('id, name, owner_id, property_id, property:properties ( id, name )'),
    supabaseAdmin.from('payment_plan_tenants').select('id, plan_id, name, email'),
    supabaseAdmin.from('landlord_plans')
      .select('id, landlord_id, plan_type, status, stripe_subscription_id, created_at, updated_at, current_period_end'),
    supabaseAdmin.from('lead_unlocks').select('id, landlord_id, unlock_type, created_at, stripe_payment_intent_id'),
    supabaseAdmin.from('late_fee_rules')
      .select('plan_id, grace_period_days, fee_amount, frequency_days, max_total_fees'),
    // A fee the landlord has written off is not money anybody owes, so the
    // books have to see the waivers to avoid reporting it as collectable.
    supabaseAdmin.from('late_fee_waivers').select('scheduled_payment_id, amount'),
    // Featured Boost. `status = 'paid'` is filtered here rather than in the
    // arithmetic: a `pending` row is an abandoned checkout and a `refunded` one
    // is money that went back out, and neither is revenue. The books never have
    // to decide whether the money arrived.
    supabaseAdmin.from('featured_boosts')
      .select('id, landlord_id, property_id, amount_cents, paid_at, stripe_payment_intent_id, property:properties ( id, name )')
      .eq('status', 'paid'),
  ])

  const plans = (planRows ?? []) as unknown as PlanRow[]
  const subs = (subRows ?? []) as SubRow[]
  const unlocks = (unlockRows ?? []) as UnlockRow[]
  const boosts = (boostRows ?? []) as unknown as BoostRow[]

  // Names for the ledger and the subscription lines: one lookup, not one each.
  const landlordIds = [...new Set([
    ...plans.map(p => p.owner_id),
    ...subs.map(s => s.landlord_id),
    ...unlocks.map(u => u.landlord_id),
    // Without this a boost bought by a landlord who has no plan and no lease —
    // which is most of them, since a boost needs neither — shows in the ledger
    // with no name against it.
    ...boosts.map(b => b.landlord_id),
  ].filter(Boolean))]
  const { data: profiles } = landlordIds.length
    ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', landlordIds)
    : { data: [] as ProfileRow[] }

  // Waivers attached to the rent rows they forgive, so every figure derived
  // below is net of what the landlord has already written off. Several waivers
  // on one charge add up, exactly as the landlord portal treats them.
  const waivedByCharge = new Map<string, number>()
  for (const w of waiverRows ?? []) {
    waivedByCharge.set(
      w.scheduled_payment_id as string,
      (waivedByCharge.get(w.scheduled_payment_id as string) ?? 0) + Number(w.amount ?? 0),
    )
  }

  const scheduled = ((scheduledRows ?? []) as PaymentRow[]).map(r => ({
    ...r,
    late_fee_waived: waivedByCharge.get(r.id) ?? 0,
  }))
  const specials = (specialRows ?? []) as PaymentRow[]
  const profileList = (profiles ?? []) as ProfileRow[]

  const { allTransactions, ...report } = buildFinancials({
    scheduled,
    specials,
    plans,
    payers: (payerRows ?? []) as PayerRow[],
    subs,
    unlocks,
    boosts,
    profiles: profileList,
  })

  // The same payments, re-grouped by who they came from. Built here rather than
  // in a second route because it reads the identical rows: a separate endpoint
  // would double six table scans to answer a different question about one set
  // of facts, and the two tabs could then disagree.
  const books = buildLandlordBooks({
    txns: allTransactions,
    scheduled,
    specials,
    plans,
    profiles: profileList,
    subs,
    rules: (ruleRows ?? []) as LateFeeRuleRow[],
  })

  return Response.json({
    ...report,
    landlords: books.landlords,
    landlordTotals: books.totals,
  })
}
