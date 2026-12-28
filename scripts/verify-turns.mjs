/**
 * Proves the turn board never invents a deadline, never hides a double-booking,
 * and never prices a day of lost rent without saying where the price came from.
 *
 * Worth a script because every figure on this screen is a subtraction the
 * landlord cannot check. "4 days of slack" is either the truth or the reason a
 * student arrives to a room with no bed in it, and there is no error message
 * either way — just a number on a board somebody trusted in May.
 *
 * The three failures it is written against, each of which a reasonable
 * implementation falls into:
 *
 *   1. **The invented August.** A lease ends on 31 July with nothing signed
 *      behind it. The tempting move is to assume the school year's move-in
 *      date, compute a gap against it, and schedule work. That turns a
 *      marketing problem into a work order against a date nobody agreed, and
 *      buries the room that someone *is* arriving to under the one nobody is.
 *
 *   2. **The clamped overlap.** Two leases on one bed where the second starts
 *      before the first ends. `Math.max(0, gap)` renders the worst mistake in
 *      the business — two students, one room, both holding a signed lease — as
 *      a tidy "same-day handover, on track".
 *
 *   3. **The netted gap.** Summing gaps across a portfolio with a negative one
 *      in it lets a double-booking cancel out a genuinely empty week
 *      somewhere else, so the total reads better than the truth.
 *
 * Run: npm run verify:turns
 */
const {
  buildTurnBoard, turnState, workForTurn, workDays, priceDay, slotKeyOf,
  daysBetween, describeGap, turnsByWeek, peakWeek, weekStartOf, tallyTurns,
} = await import('../src/lib/turnBoard.ts')
const { billingToday } = await import('../src/lib/rentPayments.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const TODAY = billingToday()
const shift = (days) => {
  const d = new Date(`${TODAY}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const house = (over = {}) => ({
  id: 'p1', name: 'Del Rio', slug: 'del-rio', rental_mode: 'by_room',
  price: 900, total_rooms: 4, ...over,
})
const whole = (over = {}) => ({
  id: 'p2', name: 'Lemon St', slug: 'lemon-st', rental_mode: 'whole_home',
  price: 2400, total_rooms: 4, ...over,
})
const lease = (over = {}) => ({
  id: 'l', property_id: 'p1', unit_number: 'Room A',
  start_date: shift(-200), end_date: shift(20), rent_amount: 900, ...over,
})
const job = (over = {}) => ({
  id: 'w', property_id: 'p1', title: 'Paint', kind: 'turnover',
  priority: 'medium', status: 'todo', ...over,
})

// ── Trap 1: never invent a deadline ─────────────────────────────────────────
{
  // One lease ending, nothing behind it. The board must say "vacancy" and
  // withhold every date-derived figure rather than guess an August.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [lease({ id: 'out', end_date: shift(30) })],
    today: TODAY,
  })
  check('a leaver with nobody behind them is one turn', board.turns.length, 1)
  const t = board.turns[0]
  check('…reported as exposed, not as a turn', t.state, 'exposed')
  check('…with no invented ready-by date', t.readyBy, null)
  check('…and therefore no gap stated', t.gapDays, null)
  check('…and no days-until figure', t.daysUntilReady, null)
  check('…and it is NOT counted as a scheduled turn', board.totals.scheduled, 0)
  check('…but it is counted as exposure', board.totals.exposed, 1)
  check('…and the gap total stays at zero', board.totals.gapDays, 0)
  check('…and the copy never names a date', describeGap(t.gapDays), 'no end date agreed')
}

// ── Trap 2: never clamp an overlap ──────────────────────────────────────────
{
  // Out on day 30, in on day 28 — the new tenancy starts two days before the
  // old one ends. Gap must be negative and the state must shout.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', start_date: shift(-200), end_date: shift(30) }),
      lease({ id: 'in', start_date: shift(28), end_date: shift(300) }),
    ],
    today: TODAY,
  })
  const t = board.turns[0]
  check('overlapping leases on one room give a negative gap', t.gapDays, -3)
  check('…and are flagged as a double-booking', t.state, 'overlap')
  check('…never as a tidy same-day handover', t.gapDays === 0, false)
  check('…and the copy says so in words', describeGap(t.gapDays), 'overlaps by 3 days')
  check('…and it is counted', board.totals.overlaps, 1)
}

// ── Trap 3: a negative gap never nets off a real one ────────────────────────
{
  const overlapping = {
    key: 'a', state: 'overlap', gapDays: -5, work: [], estimatedCost: 0,
    overrunCost: 0, rentBasis: 'lease',
  }
  const empty = {
    key: 'b', state: 'ready', gapDays: 7, work: [], estimatedCost: 0,
    overrunCost: 0, rentBasis: 'lease',
  }
  const t = tallyTurns([overlapping, empty])
  check('a double-booking does not cancel out an empty week', t.gapDays, 7)
  check('…and both turns are still counted as scheduled', t.scheduled, 2)
}

// ── The gap arithmetic itself ───────────────────────────────────────────────
{
  const back2back = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(30) }),
      lease({ id: 'in', start_date: shift(31), end_date: shift(300) }),
    ],
    today: TODAY,
  })
  check('out on the 31st, in on the 1st is zero empty days', back2back.turns[0].gapDays, 0)
  check('…and reads as a same-day handover', describeGap(0), 'same-day handover')
  // Zero days with any open work cannot fit: slack goes negative.
  const withWork = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(30) }),
      lease({ id: 'in', start_date: shift(31), end_date: shift(300) }),
    ],
    work: [job({ id: 'w1' })],
    today: TODAY,
  })
  check('a same-day handover with a job open is too tight', withWork.turns[0].state, 'tight')
}
{
  const roomy = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(30) }),
      lease({ id: 'in', start_date: shift(41), end_date: shift(300) }),
    ],
    work: [job({ id: 'w1' }), job({ id: 'w2' })],
    today: TODAY,
  })
  check('ten empty days with two jobs on them is on track', roomy.turns[0].state, 'ready')
  check('…and the gap is ten days', roomy.turns[0].gapDays, 10)
}

// ── An emergency is never the half-day job it was filed as ─────────────────
check('an emergency counts as two days of work', workDays([job({ priority: 'emergency' })]), 2)
check('…and an ordinary job as one', workDays([job({ priority: 'medium' })]), 1)
{
  // Three empty days, two emergencies = four days of work. Cannot fit.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(30) }),
      lease({ id: 'in', start_date: shift(34), end_date: shift(300) }),
    ],
    work: [job({ id: 'w1', priority: 'emergency' }), job({ id: 'w2', priority: 'emergency' })],
    today: TODAY,
  })
  check('two emergencies do not fit in three days', board.turns[0].state, 'tight')
}

// ── Overrun is money already spent, not a risk ─────────────────────────────
{
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(-20) }),
      lease({ id: 'in', start_date: shift(-10), end_date: shift(300), rent_amount: 900 }),
    ],
    work: [job({ id: 'w1' })],
    today: TODAY,
  })
  const t = board.turns[0]
  check('a passed move-in with work open is an overrun', t.state, 'overrun')
  check('…ten days of it', t.overrunDays, 10)
  check('…costing ten days of the new rent', t.overrunCost, 300)
  check('…and that cost is in the totals', board.totals.overrunCost, 300)
}
{
  // Same dates, nothing open. The turn happened and settled, so it is history
  // and leaves the board entirely — the distinction that keeps an overrun
  // visible is the open work, not the dates.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(-20) }),
      lease({ id: 'in', start_date: shift(-10), end_date: shift(300) }),
    ],
    today: TODAY,
  })
  check('a passed move-in with nothing open leaves the board', board.turns.length, 0)
  check('…and is in no total', board.totals.scheduled, 0)
}
{
  // An overrun old enough to have stopped being a handover. Whatever is still
  // open on it is a repair, and Maintenance owns those.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', start_date: shift(-600), end_date: shift(-400) }),
      lease({ id: 'in', start_date: shift(-395), end_date: shift(300) }),
    ],
    work: [job({ id: 'w1' })],
    lookbackDays: 120,
    today: TODAY,
  })
  check('an overrun past the lookback is no longer a turn', board.turns.length, 0)
}

// ── A day's rent always says where it came from ────────────────────────────
{
  const fromLease = priceDay({ rent_amount: 900 }, house(), { price: 750 })
  check('the incoming lease prices the day', fromLease, { dailyRent: 30, basis: 'lease' })

  const fromRoom = priceDay({ rent_amount: null }, house(), { price: 750 })
  check('…falling back to the room, flagged', fromRoom, { dailyRent: 25, basis: 'room' })

  const fromProp = priceDay(null, house({ price: 900 }), null)
  check('…then the listing, flagged', fromProp, { dailyRent: 30, basis: 'property' })

  const nothing = priceDay(null, house({ price: 0 }), null)
  check('…and nothing on file is null, never zero', nothing, { dailyRent: null, basis: 'unknown' })
}
{
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'out', end_date: shift(30) }),
      lease({ id: 'in', start_date: shift(41), end_date: shift(300), rent_amount: null }),
    ],
    rooms: [{ property_id: 'p1', name: 'Room A', price: 750 }],
    today: TODAY,
  })
  check('an assumed price is counted so the screen can say so', board.totals.assumedRent, 1)
}

// ── Slots: a room turns on its own schedule ────────────────────────────────
check('a by-room lease keys on its room', slotKeyOf(lease({ unit_number: 'Room B' }), house()), 'p1::Room B')
check('a whole-home lease keys on the building', slotKeyOf(lease({ property_id: 'p2', unit_number: 'Room B' }), whole()), 'p2')
check('a by-room lease with no room is marked unplaceable', slotKeyOf(lease({ unit_number: '  ' }), house()), 'p1::?')
{
  // Room A renews straight through; Room B empties. Only B turns.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [
      lease({ id: 'a1', unit_number: 'Room A', start_date: shift(-200), end_date: shift(30) }),
      lease({ id: 'a2', unit_number: 'Room A', start_date: shift(31), end_date: shift(400) }),
      lease({ id: 'b1', unit_number: 'Room B', start_date: shift(-200), end_date: shift(30) }),
    ],
    today: TODAY,
  })
  check('each room turns on its own schedule', board.turns.length, 2)
  const byUnit = Object.fromEntries(board.turns.map(t => [t.unit, t.state]))
  check('…the renewed room is a handover', byUnit['Room A'], 'ready')
  check('…the empty room is exposure', byUnit['Room B'], 'exposed')
}
{
  // A tenancy we cannot place must be reported, not dropped.
  const board = buildTurnBoard({
    properties: [house()],
    leases: [lease({ id: 'x', unit_number: null, end_date: shift(30) })],
    today: TODAY,
  })
  check('an unplaceable lease is not silently lost', board.unplaceable.length, 1)
  check('…and is counted', board.unplaceable[0].leases, 1)
  check('…and never becomes a phantom turn', board.turns.length, 0)
}

// ── Work belongs to a room, or to the whole building ───────────────────────
{
  const items = [
    job({ id: 'roof', area: null }),
    job({ id: 'a-closet', area: 'Room A' }),
    job({ id: 'b-window', area: 'Room B' }),
    job({ id: 'done', area: 'Room A', status: 'completed' }),
    job({ id: 'elsewhere', property_id: 'p9' }),
  ]
  const forA = workForTurn(items, 'p1::Room A', 'p1').map(i => i.id)
  check('a room gets its own jobs and the building’s', forA.sort(), ['a-closet', 'roof'])
  check('…never another room’s', forA.includes('b-window'), false)
  check('…never a finished one', forA.includes('done'), false)
  check('…never another property’s', forA.includes('elsewhere'), false)

  const forWhole = workForTurn(items, 'p1', 'p1').map(i => i.id)
  check('a whole-home turn takes every open job in the building', forWhole.length, 3)
}

// ── A demo lease turns nothing ─────────────────────────────────────────────
{
  const board = buildTurnBoard({
    properties: [house()],
    leases: [lease({ id: 'demo', is_demo: true, end_date: shift(30) })],
    today: TODAY,
  })
  check('a demo lease never appears on the board', board.turns.length, 0)
}

// ── The crunch: weeks, and the pile-up in one of them ──────────────────────
check('a week starts on Monday', weekStartOf('2027-08-04'), '2027-08-02')
check('…and Monday is its own week start', weekStartOf('2027-08-02'), '2027-08-02')
check('…and Sunday belongs to the week before it', weekStartOf('2027-08-08'), '2027-08-02')
{
  const turns = [
    { key: 'a', state: 'ready', readyBy: '2027-08-03', gapDays: 3, work: [], property: house(), unit: 'A' },
    { key: 'b', state: 'tight', readyBy: '2027-08-04', gapDays: 1, work: [], property: house(), unit: 'B' },
    { key: 'c', state: 'ready', readyBy: '2027-09-01', gapDays: 9, work: [], property: house(), unit: 'C' },
  ]
  const weeks = turnsByWeek(turns)
  check('turns group into the week they land in', weeks.length, 2)
  check('…and the August week holds two of them', weeks[0].turns.length, 2)
  const peak = peakWeek(weeks)
  check('…which is the peak', peak.weekStart, '2027-08-02')
}
{
  // One turn a week is not a crunch, and saying so would make us look foolish.
  const weeks = turnsByWeek([
    { key: 'a', state: 'ready', readyBy: '2027-08-03', gapDays: 3, work: [], property: house(), unit: 'A' },
    { key: 'c', state: 'ready', readyBy: '2027-09-01', gapDays: 9, work: [], property: house(), unit: 'C' },
  ])
  check('a week holding one turn is never announced as a peak', peakWeek(weeks), null)
}
{
  // Exposure is not a turn, so it cannot make a peak either.
  const weeks = turnsByWeek([
    { key: 'a', state: 'exposed', readyBy: null, outgoing: { end_date: '2027-08-03' }, gapDays: null, work: [], property: house(), unit: 'A' },
    { key: 'b', state: 'exposed', readyBy: null, outgoing: { end_date: '2027-08-04' }, gapDays: null, work: [], property: house(), unit: 'B' },
  ])
  check('two vacancies in a week are not a turn crunch', peakWeek(weeks), null)
  check('…though they still sit in the week the room empties', weeks[0].weekStart, '2027-08-02')
}

// ── The horizon ────────────────────────────────────────────────────────────
{
  const board = buildTurnBoard({
    properties: [house()],
    leases: [lease({ id: 'far', end_date: shift(400) })],
    horizonDays: 180,
    today: TODAY,
  })
  check('a turn past the horizon is real but not yet on the board', board.turns.length, 0)
}

// ── State is a fact, not a judgement ───────────────────────────────────────
check('no deadline is always exposure', turnState(null, null, 3, null, TODAY), 'exposed')
check('a negative gap outranks everything', turnState(-2, shift(5), 0, 2, TODAY), 'overlap')
check('…even a gap that has not happened yet', turnState(-2, shift(90), 0, 9, TODAY), 'overlap')
check('a passed deadline with work open is an overrun', turnState(3, shift(-1), 1, 2, TODAY), 'overrun')
check('…and with nothing open it is turned', turnState(3, shift(-1), 0, 3, TODAY), 'done')
check('negative slack ahead of the deadline is too tight', turnState(1, shift(5), 3, -2, TODAY), 'tight')

// ── Dates ──────────────────────────────────────────────────────────────────
check('days between two dates is a plain subtraction', daysBetween('2027-07-31', '2027-08-03'), 3)
check('…and runs backwards when it has to', daysBetween('2027-08-03', '2027-07-31'), -3)
// The reason every date here is parsed at noon UTC rather than midnight: a
// midnight parse plus a timezone west of UTC lands on the previous day, which
// would make every gap on the board off by one in Tempe.
check('a month boundary does not drop a day', daysBetween('2027-07-31', '2027-09-01'), 32)

// ── Report ─────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ the turn board never invents a move-in date, never clamps a double-booking, and always says how it priced a lost day')
