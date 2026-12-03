/**
 * Proves the rules the daily past-due statement is built on.
 *
 * This cron writes to real tenants every morning about money, under their
 * landlord's name, with a forecast attached. Four things therefore have to be
 * provable without a database:
 *
 *   1. **It fires on a missed *most recent* rent charge, and nothing else.**
 *      Not on "owes something" — a tenant who is paid up but carries an old
 *      uncollected fee must never be written to daily.
 *   2. **It cannot fire on the morning rent is due**, or on a payment that is
 *      still clearing through the bank. Phoenix midnight and `submitted_at`,
 *      the two rules the whole platform's late arithmetic rests on.
 *   3. **The forecast respects both ceilings** — the rule's `max_total_fees`
 *      and the implicit cap at the size of the charge that an uncapped rule
 *      gets — and names the day it stops growing.
 *   4. **`leaseIsActive` gates on the Phoenix calendar**, so a tenancy does not
 *      end at 5pm on its last day.
 *
 * Every rule shape below is one that exists on the live data ($15/day, no
 * grace, no ceiling, which is what makes the cap test matter).
 *
 * Run: npm run verify:past-due
 */
const { pastDueNotice, PROJECTION_DAYS } = await import('../src/lib/pastDue.ts')
const { leaseIsActive } = await import('../src/lib/tenantMaintenance.ts')

/** The rule every plan on this database uses: $15 a day, no grace, no ceiling. */
const DAILY = { grace_period_days: 0, fee_amount: 15, frequency_days: 1, max_total_fees: null }
/** The same, with a ceiling — what a sane lease looks like. */
const CAPPED = { grace_period_days: 0, fee_amount: 15, frequency_days: 1, max_total_fees: 75 }

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

/** An unpaid rent row. */
const unpaid = (dueDate, amount = 900) => ({
  id: `sp-${dueDate}`, due_date: dueDate, amount, status: 'pending',
  paid_amount: 0, paid_date: null, submitted_at: null,
  late_fee_paid: 0, late_fee_waived: 0,
})

/** Rent that landed, on the date given. */
const paid = (dueDate, paidDate, amount = 900) => ({
  ...unpaid(dueDate, amount), status: 'paid', paid_amount: amount, paid_date: paidDate,
  submitted_at: `${paidDate}T12:00:00Z`,
})

// Noon in Phoenix on 2026-12-10, so nothing hinges on the server's own zone.
const DEC10 = new Date('2026-12-10T19:00:00Z')

// ── 1. The trigger is the most recent rent, not "owes something" ────────────
{
  // December missed, nothing else outstanding.
  const n = pastDueNotice([paid('2026-11-01', '2026-11-01'), unpaid('2026-12-01')], [], DAILY, DEC10)
  check('a missed December fires', n.sendable, true)
  check('…and names December as the miss', n.missed.label, 'December 2026 rent')
  check('…9 days late on the 10th', n.missed.daysLate, 9)

  // December paid on time; August left a $45 fee nobody ever collected. This is
  // the shape of nearly every outstanding fee on the live database, and it must
  // not produce a daily email.
  const settledLate = {
    ...paid('2026-08-01', '2026-08-04'),
    late_fee_paid: 0,
  }
  const m = pastDueNotice([settledLate, paid('2026-12-01', '2026-12-01')], [], DAILY, DEC10)
  check('an old uncollected fee alone does NOT fire', m.sendable, false)
  check('…though the fee is still genuinely owed', m.basis.feeTotal, 45)

  // Three months behind: still fires, on the back of the most recent month,
  // with the older ones itemised underneath.
  const deep = pastDueNotice(
    [unpaid('2026-10-01'), unpaid('2026-11-01'), unpaid('2026-12-01')], [], CAPPED, DEC10)
  check('three months behind fires on the most recent', deep.missed.dueDate, '2026-12-01')
  check('…and itemises all three', deep.basis.rent.length, 3)
}

// ── 2. It cannot fire early, or on money already sent ───────────────────────
{
  // 2026-12-01 17:30 Phoenix: the server's UTC date is already the 2nd.
  const eveningOfDueDate = new Date('2026-12-02T00:30:00Z')
  check('the server\'s own date has rolled over',
    eveningOfDueDate.toISOString().slice(0, 10), '2026-12-02')
  const early = pastDueNotice([unpaid('2026-12-01')], [], DAILY, eveningOfDueDate)
  check('rent due today does not fire', early.sendable, false)
  check('…and carries no fee', early.basis.feeTotal, 0)

  // One minute past local midnight on the 2nd: now it fires.
  const justAfter = new Date('2026-12-02T07:05:00Z')
  check('a minute past local midnight fires',
    pastDueNotice([unpaid('2026-12-01')], [], DAILY, justAfter).sendable, true)

  // An ACH debit submitted on the due date, still clearing on the 10th. The
  // tenant has sent the money; chasing it daily while the bank moves it is the
  // fastest way to lose a good payer.
  const clearing = {
    ...unpaid('2026-12-01'), status: 'processing',
    submitted_at: '2026-12-01T18:00:00Z',
  }
  const c = pastDueNotice([clearing], [], DAILY, DEC10)
  check('a debit still clearing does not fire', c.sendable, false)
  check('…and its fee froze at submission', c.basis.feeTotal, 0)
  // And it is not *recorded* as a miss either. `rentIsSettled` alone answers
  // "unpaid" here, because `processing` posts no money — so the trigger has to
  // test the status too, or the notice names a payment the tenant made.
  check('…and is not recorded as a missed payment', c.missed, null)

  // The exact live shape this was caught on: three of the six payers on the
  // current lease submit on the 1st and are still clearing on the 2nd.
  const liveShape = {
    id: 'sp-live', due_date: '2026-12-01', amount: 820.67, status: 'processing',
    paid_amount: 0, paid_date: null, submitted_at: '2026-12-01T16:18:35Z',
    late_fee_paid: 0, late_fee_waived: 0,
  }
  const live = pastDueNotice([liveShape], [], DAILY, new Date('2026-12-02T19:00:00Z'))
  check('a payer who submitted on the 1st is left alone on the 2nd',
    [live.sendable, live.missed, live.basis.total], [false, null, 0])
}

// ── 3. The forecast respects both ceilings ──────────────────────────────────
{
  // A capped rule: $15/day to a $75 ceiling. Nine days late is already $75, so
  // there is nothing left to forecast and nothing to threaten them with.
  const atCeiling = pastDueNotice([unpaid('2026-12-01')], [], CAPPED, DEC10)
  check('a fee at its ceiling is still owed', atCeiling.basis.feeTotal, 75)
  check('…grows by nothing per day', atCeiling.perDay, 0)
  check('…and gets no forecast at all', atCeiling.projection, [])

  // Five days late under the same rule: $75 at day 9, so it stops mid-window.
  const dec5 = new Date('2026-12-05T19:00:00Z')
  const climbing = pastDueNotice([unpaid('2026-12-01')], [], CAPPED, dec5)
  check('four days late is $60', climbing.basis.feeTotal, 60)
  check('…growing at $15 a day', climbing.perDay, 15)
  check('…reaching the $75 ceiling in a week', climbing.projection[0].feeTotal, 75)
  check('…which is only $15 more, not $105', climbing.projection[0].added, 15)
  check('…and the 30-day figure is the ceiling, not $510',
    climbing.projection[2].feeTotal, 75)
  // Five days past due is $75, and five days past 1 December is the 6th.
  check('…and it names the day it stops', climbing.stops,
    { onDate: '2026-12-06', feeTotal: 75 })

  // An UNCAPPED rule on $300 of rent. $15/day would be $450 in a month; the
  // implicit cap at the size of the charge holds it to $300. Quoting $450 to a
  // tenant would be quoting money they can never be billed.
  const small = pastDueNotice([unpaid('2026-12-01', 300)], [], DAILY, DEC10)
  check('an uncapped rule still caps at the charge',
    small.projection[2].feeTotal, 300)
  // $300 / $15 a day = 20 days past due, which is 21 December.
  check('…and says when it got there', small.stops.onDate, '2026-12-21')

  // A genuinely open-ended climb: $900 of rent at $15/day is $585 at day 30 and
  // still rising, so no stop date may be invented.
  const big = pastDueNotice([unpaid('2026-12-01')], [], DAILY, DEC10)
  check('a fee still climbing at day 30 has no stop date', big.stops, null)
  check('…and its 30-day figure is the arithmetic', big.projection[2].feeTotal, 135 + 30 * 15)
  check('…which is what it adds, less today', big.projection[2].added, 30 * 15)
  check('the window is 30 days', PROJECTION_DAYS, 30)

  // No rule at all: no fee, no forecast, and the statement still goes out —
  // the rent is missing, which is the point.
  const noRule = pastDueNotice([unpaid('2026-12-01')], [], null, DEC10)
  check('no fee rule still fires on missed rent', noRule.sendable, true)
  check('…with no fee', noRule.basis.feeTotal, 0)
  check('…and no forecast', noRule.projection, [])
}

// ── 3b. The months not yet due are not in the forecast ─────────────────────
//
// A lease schedules every month up front, so a tenant one day into December
// carries seven unpaid 2027 rows. Both of these were real bugs, found by
// running the engine over the live rows.
{
  const future = ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01',
                  '2027-05-01', '2027-06-01', '2027-07-01'].map(d => unpaid(d, 770.67))
  const dec2 = new Date('2026-12-02T18:00:00Z')
  const n = pastDueNotice([unpaid('2026-12-01', 770.67), ...future], [], DAILY, dec2)

  check('only the month that is due is chased', n.basis.rent.length, 1)
  check('…and the total is that month plus one day\'s fee', n.basis.total, 785.67)
  // The bug: eight unpaid rows counted as accruing, quoting $120 a day.
  check('seven future months do not accrue', n.perDay, 15)
  // The other bug: a 30-day window reaches January, whose rent is not money
  // owed today, under a caption promising "the fees on what is unpaid today".
  check('…nor do they enter the 30-day forecast', n.projection[2].feeTotal, 15 + 30 * 15)

  // And from the 10th, where January's rent is genuinely 8 days past due at the
  // far edge of the window — the figure must still be December's fee alone.
  const dec10 = new Date('2026-12-10T19:00:00Z')
  const later = pastDueNotice([unpaid('2026-12-01', 770.67), ...future], [], DAILY, dec10)
  check('a window that reaches into January still forecasts December only',
    later.projection[2].feeTotal, 135 + 30 * 15)
}

// ── 3c. A grace period that has not elapsed accrues nothing ────────────────
{
  const GRACE = { grace_period_days: 5, fee_amount: 15, frequency_days: 1, max_total_fees: null }
  // Two days past due, five days of grace: late, but costing nothing yet.
  const n = pastDueNotice([unpaid('2026-12-01')], [], GRACE, new Date('2026-12-03T19:00:00Z'))
  check('rent inside its grace period is still chased', n.sendable, true)
  check('…carries no fee yet', n.basis.feeTotal, 0)
  check('…and is not described as growing daily', n.perDay, 0)
}

// ── 4. A waived fee is not chased ───────────────────────────────────────────
{
  const forgiven = { ...unpaid('2026-12-01'), late_fee_waived: 135 }
  const n = pastDueNotice([forgiven], [], DAILY, DEC10)
  check('a waived fee leaves the balance', n.basis.feeTotal, 0)
  check('…but the rent underneath is still chased', n.basis.rentTotal, 900)
  check('…and the total is the rent alone', n.basis.total, 900)
}

// ── 5. Voided rent charges nothing ──────────────────────────────────────────
{
  const voided = { ...unpaid('2026-12-01'), status: 'voided' }
  const n = pastDueNotice([voided], [], DAILY, DEC10)
  check('voided rent does not fire', n.sendable, false)
  check('…and carries no fee', n.basis.feeTotal, 0)
}

// ── 6. The active-lease gate runs on the Phoenix calendar ───────────────────
{
  const lease = { id: 'l1', property_id: 'p1', start_date: '2026-08-01', end_date: '2026-12-31' }
  // 17:30 Phoenix on 31 December — the server's UTC date is already 1 January.
  const lastEvening = new Date('2027-01-01T00:30:00Z')
  check('the tenancy is still running on its last evening',
    leaseIsActive(lease, lastEvening), true)
  check('…and is over the next morning',
    leaseIsActive(lease, new Date('2027-01-01T19:00:00Z')), false)
  check('a tenancy that has not started is not active',
    leaseIsActive({ ...lease, start_date: '2027-02-01' }, DEC10), false)
  check('an open-ended tenancy is active',
    leaseIsActive({ ...lease, end_date: null }, DEC10), true)
  check('a draft with no start date is not a tenancy',
    leaseIsActive({ ...lease, start_date: null }, DEC10), false)
}

// ── 7. One-off charges ride along, but do not trigger ───────────────────────
{
  const parking = { id: 'sx1', label: 'Parking — December', amount: 75, status: 'pending', due_date: '2026-12-01' }
  // Rent paid, parking unpaid: nothing to send daily about.
  const only = pastDueNotice([paid('2026-12-01', '2026-12-01')], [parking], DAILY, DEC10)
  check('an unpaid one-off alone does not fire', only.sendable, false)

  // Rent missed as well: the parking fee is itemised in the same statement.
  const both = pastDueNotice([unpaid('2026-12-01')], [parking], DAILY, DEC10)
  check('a missed rent brings the one-off with it', both.basis.chargeTotal, 75)
  check('…and the total is rent + charge + fee', both.basis.total, 900 + 75 + 135)
}

console.log(`${pass.length} passed`)
for (const p of pass) console.log('  ok   ' + p)
if (fail.length) {
  console.log(`\n${fail.length} FAILED`)
  for (const f of fail) console.log('  FAIL ' + f)
  process.exit(1)
}
console.log('\nall good')
