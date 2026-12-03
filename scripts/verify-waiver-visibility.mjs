/**
 * Proves that a waived late fee disappears from **every** landlord surface,
 * not just the one that happened to be given the waivers.
 *
 * ── The bug this pins down ──────────────────────────────────────────────────
 *
 * A late fee has no row of its own: it is derived from the rule every time
 * anything is rendered, by a dozen different modules. `lateFeeLedger` takes the
 * waivers as a parameter and netted them off correctly. Nothing else did —
 * Financials' own lease and portfolio totals, the charge hub behind the
 * schedule/collections/trends/dashboard, the tenant roster and the admin books
 * all called `lateFeeDue`, which reports the **gross** assessment. So a fee the
 * landlord had already forgiven went on being presented as collectable on four
 * screens while a fifth said it was gone: one question, two answers, and a
 * landlord with no way to tell which was true.
 *
 * On the live data that was $720 of historical waivers plus December 2026's,
 * and it is why `ScheduledPayment.late_fee_waived` now rides on the rent row —
 * so that the netting is structural and no caller can forget to ask.
 *
 * Two neighbouring bugs in the admin books are pinned here too, because they
 * are the same class of error — a late fee reported that nobody ever owed:
 *
 *   • The fee was accrued for **one-off charges** as well as rent, inventing a
 *     late fee on every deposit under a plan that had a rule.
 *   • The books carried no `submitted_at`, so the deadline was judged against
 *     `paid_date` and every ACH debit read as late by the length of its own
 *     clearing window. That is the platform's oldest money rule, and the admin
 *     side was the last place still breaking it.
 *
 * Pure: fixtures in, numbers out. No database and no network.
 *
 * Run: npm run verify:waiver-visibility
 */
const { lateFeeLedger } = await import('../src/lib/lateFees.ts')
const { summarizeLease } = await import('../src/lib/financialsRollup.ts')
const { allCharges } = await import('../src/lib/financialsMonth.ts')
const { buildTenantRoster } = await import('../src/lib/tenantRoster.ts')
const { buildLandlordBooks } = await import('../src/lib/landlordBooks.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

/** $15 a day, no grace, no ceiling — the rule every plan on this database uses. */
const DAILY = { grace_period_days: 0, fee_amount: 15, frequency_days: 1, max_total_fees: null }
const NOW = new Date('2026-11-02T19:00:00Z')

/** Rent that settled late, so a fee froze on it. */
const charge = over => ({
  id: over.id,
  plan_id: 'plan-1',
  plan_tenant_id: 'payer-1',
  due_date: '2026-09-01',
  amount: 900,
  paid_amount: 900,
  paid_date: '2026-09-04',
  submitted_at: null,
  settled_at: null,
  status: 'paid',
  late_fees_applied: 0,
  late_fee_paid: 0,
  late_fee_waived: 0,
  processing_fee: 0,
  payment_method: 'card',
  recorded_by: 'tenant',
  stripe_payment_intent_id: null,
  reminder_count: 0,
  reminder_sent_at: null,
  late_fee_reminder_count: 0,
  late_fee_reminder_sent_at: null,
  ...over,
})

const plan = scheduled => ({
  id: 'plan-1',
  owner_id: 'owner-1',
  property_id: 'prop-1',
  lease_id: 'lease-1',
  name: 'Unit 4 — 2026/27',
  due_day: 1,
  property: { id: 'prop-1', name: 'Palo Verde', slug: 'palo-verde' },
  lease: { id: 'lease-1', start_date: '2026-08-01', end_date: '2027-07-31', rent_amount: 900, is_demo: false },
  late_fee_rule: DAILY,
  tenants: [{
    id: 'payer-1', name: 'Dana Reyes', email: 'dana@example.com',
    monthly_total: 900, status: 'active', line_items: [],
  }],
  utilities: [],
  scheduled_payments: scheduled,
  special_payments: [],
})

// September settled 3 days late ($45) and is FORGIVEN.
// October settled 5 days late ($75) and is not.
const plans = [plan([
  charge({ id: 'sp-sep', late_fee_waived: 45 }),
  charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06' }),
])]

const WAIVERS = [{
  scheduled_payment_id: 'sp-sep',
  amount: 45,
  reason: 'Rent settled months ago — not worth pursuing',
  created_at: '2026-11-01T18:00:00Z',
}]

// ── 1. The ledger, which was always right — the figure everything must match ─
{
  const led = lateFeeLedger(plans, WAIVERS, NOW)
  check('ledger: only October is still owed', [led.feeCount, led.total], [1, 75])
  check('ledger: and it reports what was forgiven', led.waived, 45)
}

// ── 2. Financials: the lease summary behind the portfolio total ─────────────
{
  const s = summarizeLease(plans[0], 'term', NOW)
  check('summarizeLease: lateFeesDue excludes the waived fee', s.lateFeesDue, 75)

  // Nothing waived at all, so the two readings must coincide — this is what
  // proves the change did not simply zero the figure.
  const gross = summarizeLease(plan([
    charge({ id: 'sp-sep' }),
    charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06' }),
  ]), 'term', NOW)
  check('summarizeLease: unwaived fees are untouched', gross.lateFeesDue, 120)
}

// ── 3. allCharges: the hub behind schedule, collections, trends, dashboard ──
{
  const rows = allCharges(plans, NOW)
  const sep = rows.find(r => r.id === 'sp-sep')
  const oct = rows.find(r => r.id === 'sp-oct')
  check('allCharges: the waived month carries no fee', sep?.lateFee, 0)
  // `totalDue` is shortfall + fee, so a waived fee must not survive in it.
  check('allCharges: …and none in its totalDue', sep?.totalDue, 0)
  check('allCharges: the other month is untouched', oct?.lateFee, 75)
}

// ── 4. The tenant roster, where the fee also decides the Past-due badge ─────
{
  const tenants = [{
    id: 'tenant-1', owner_id: 'owner-1', first_name: 'Dana', last_name: 'Reyes',
    email: 'dana@example.com', phone: null, status: 'active', rating: null,
    notes: null, lead_id: null, created_at: '2026-07-01T00:00:00Z',
  }]
  const leases = [{
    id: 'lease-1', owner_id: 'owner-1', property_id: 'prop-1',
    start_date: '2026-08-01', end_date: '2027-07-31', rent_amount: 900,
    unit_number: null, is_demo: false, notes: null,
    property: { id: 'prop-1', name: 'Palo Verde', slug: 'palo-verde' },
    tenants: [{ id: 'lt-1', lease_id: 'lease-1', tenant_id: 'tenant-1', lead_id: null, name: 'Dana Reyes', email: 'dana@example.com' }],
    documents: [],
  }]

  const roster = buildTenantRoster(tenants, leases, plans, NOW)
  const dana = roster.all.find(e => e.tenant.id === 'tenant-1')
  check('roster: the waived fee is not owed', dana?.lateFeesDue, 75)

  // Every fee forgiven: the badge must not still say Past due on the strength
  // of money nobody owes.
  const allForgiven = buildTenantRoster(tenants, leases, [plan([
    charge({ id: 'sp-sep', late_fee_waived: 45 }),
    charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06', late_fee_waived: 75 }),
  ])], NOW)
  const clear = allForgiven.all.find(e => e.tenant.id === 'tenant-1')
  check('roster: nothing owed once every fee is forgiven', clear?.lateFeesDue, 0)
  check('roster: …and the tenant is not flagged past due', clear?.standing, 'current')
}

// ── 5. The admin books, which read raw charge rows rather than plans ────────
{
  const PLAN_ROWS = [{ id: 'plan-1', name: 'Unit 4', owner_id: 'owner-1', property_id: 'prop-1', property: { id: 'prop-1', name: 'Palo Verde' } }]
  const PROFILES = [{ id: 'owner-1', full_name: 'Sam Owner', email: 'sam@example.com' }]
  const RULES = [{ plan_id: 'plan-1', grace_period_days: 0, fee_amount: 15, frequency_days: 1, max_total_fees: null }]
  const feesCents = (scheduled, specials = []) => buildLandlordBooks({
    txns: [], scheduled, specials,
    plans: PLAN_ROWS, profiles: PROFILES, subs: [], rules: RULES, now: NOW,
  }).totals.punctuality.lateFeesDueCents

  check('books: the waived fee is not owed', feesCents([
    charge({ id: 'sp-sep', late_fee_waived: 45 }),
    charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06' }),
  ]), 7500)

  check('books: unwaived fees are untouched', feesCents([
    charge({ id: 'sp-sep' }),
    charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06' }),
  ]), 12000)

  // A deposit is not rent and carries no fee rule.
  check('books: a deposit accrues no late fee', feesCents(
    [charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06' })],
    [charge({ id: 'sx-dep', due_date: '2026-09-01', amount: 500, paid_amount: 0, paid_date: null, status: 'pending', category: 'security_deposit', label: 'Deposit' })],
  ), 7500)

  // Sent on the due date, released by the bank eight days later: on time.
  check('books: a debit sent on the due date owes nothing', feesCents([
    charge({
      id: 'sp-ach', due_date: '2026-10-01',
      submitted_at: '2026-10-01T16:00:00Z', paid_date: '2026-10-09',
      payment_method: 'ach',
    }),
  ]), 0)

  // Fee money that genuinely arrived is credited, so it is not owed twice.
  check('books: a fee already paid is not still owed', feesCents([
    charge({ id: 'sp-oct', due_date: '2026-10-01', paid_date: '2026-10-06', late_fee_paid: 75 }),
  ]), 0)
}

console.log(`${pass.length} passed`)
for (const p of pass) console.log('  ok   ' + p)
if (fail.length) {
  console.log(`\n${fail.length} FAILED`)
  for (const f of fail) console.log('  FAIL ' + f)
  process.exit(1)
}
console.log('\nall good')
