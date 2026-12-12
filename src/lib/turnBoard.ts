// The ten days the whole year turns on.
//
// Student housing does not turn over continuously. It turns over *at once*. A
// landlord with six houses near campus has twenty-odd beds that all empty in
// the last week of July and all refill in the first week of August, and the
// entire year's rent is decided by whether those beds are clean, painted,
// re-keyed and inspected in the gap between. Miss the gap and you are not down
// one day of rent — you are handing keys to a student whose parents drove six
// hours, in a room that is not ready, on the one day of the year you cannot
// reschedule.
//
// Generic property software never models this, because outside student housing
// it is not a season, it is a trickle. HomeHive already knows every piece of
// the answer and has never once put them side by side:
//
//   • `leases` knows who is leaving and when.
//   • `leases` also knows who is arriving, and when — the hard deadline.
//   • `property_work_items` knows what has to happen in between.
//
// This engine is only that join. For every lettable slot it finds the lease
// going out, the lease coming in, the days between them, and the work standing
// on those days. Nothing here is a forecast; every figure is two dates
// subtracted or a row counted, which is why the verdicts can be stated plainly.
//
// ── The four states, and why "vacancy" is not one of them ──────────────────
//
// A slot with a lease ending and nothing signed behind it is *not* a turn. It
// is a vacancy, and a vacancy is a marketing problem with a whole different
// clock on it — `leasingPace.ts` owns that question and answers it far better
// than a work-order board could. So this engine names the case, hands it over,
// and does not try to schedule work against a move-in date nobody has agreed.
// Mixing the two is how a board ends up telling a landlord to paint a room
// nobody is coming to, while the room next door that someone *is* coming to
// sits at the bottom of the list.
//
// ── What this engine refuses to do ─────────────────────────────────────────
//
// **It never invents a deadline.** No incoming lease means no `readyBy`, and
// everything downstream of a deadline — days of slack, cost of overrunning,
// the verdict itself — is withheld rather than computed against a guess. The
// most dangerous number this screen could show is a confident "4 days of
// slack" derived from an August 1st nobody signed.
//
// **It never silently absorbs an overlap.** Two leases on one slot where the
// second starts before the first ends is a double-booking: the gap is
// negative. A board that clamped that to zero would render the single worst
// mistake in the business — two students, one bed, both holding a signed
// lease — as a tidy "back-to-back turn, no work needed".
//
// **It says which rent it is costing you.** The daily cost of a day lost comes
// from the *incoming* lease, because that is the money the delay is spending.
// Where the incoming lease records no rent it falls back to the room price and
// then the property price, and `rentBasis` says which — a landlord comparing
// this figure to their own arithmetic has to be able to see where it came from.

import { billingToday } from '@/lib/rentPayments'

// ─── INPUTS ──────────────────────────────────────────────────────────────────

/**
 * The least a lease has to say to be placed on the board.
 *
 * Structural rather than `Lease`, for the same reason `occupancy.ts` is: the
 * turn board, the Overview and the portfolio page each load leases in their own
 * shape, and all of them must get the same answer out of this file.
 */
export type TurnLease = {
  id: string
  property_id: string
  start_date: string | null
  end_date: string | null
  /** Names the single room let, in a by-the-room letting. See `slotKeyOf`. */
  unit_number?: string | null
  /** Monthly rent as recorded on the lease. Null is a real answer. */
  rent_amount?: number | null
  /** A rehearsal. Houses nobody, turns nothing, costs nothing. */
  is_demo?: boolean | null
  /** For the row's label only — never for any figure. */
  tenantNames?: string[]
}

export type TurnProperty = {
  id: string
  name: string
  slug: string
  rental_mode?: 'whole_home' | 'by_room' | string | null
  /** Asking price, the last fallback for a day's rent. */
  price?: number | null
  total_rooms?: number | null
}

/** A room's own asking price, the middle fallback for a day's rent. */
export type TurnRoom = {
  property_id: string
  name: string
  price?: number | null
}

/**
 * A job standing between the two leases.
 *
 * Any open work item on the property counts, not only `kind: 'turnover'` — the
 * broken disposal logged in February is still a broken disposal on handover
 * day, and a board that only showed work somebody remembered to file as
 * "turnover" would be reassuring and wrong. What narrows the list is the
 * *window*, not the kind: see `workForTurn`.
 */
export type TurnWork = {
  id: string
  property_id: string
  room_id?: string | null
  /** Room name, where the item was filed against one. Matched to the slot. */
  area?: string | null
  title: string
  kind: string
  priority: string
  status: string
  estimated_cost?: number | null
  target_date?: string | null
  scheduled_for?: string | null
}

// ─── SLOTS ───────────────────────────────────────────────────────────────────

/**
 * The thing that turns.
 *
 * A turn happens to a *lettable slot*, not to a property and not to a lease. In
 * a whole-home letting the slot is the building: one tenancy out, one in. In a
 * by-the-room letting each named room turns on its own schedule, and usually
 * they do not match — one roommate signs for a second year while the other
 * three leave, which is exactly the case a property-level board cannot show.
 *
 * The key mirrors `roomsHeld` in `occupancy.ts` deliberately, so the two
 * engines cannot disagree about what a unit is.
 */
export function slotKeyOf(lease: TurnLease, property: TurnProperty): string {
  if (property.rental_mode !== 'by_room') return lease.property_id
  const unit = (lease.unit_number ?? '').trim()
  return unit ? `${lease.property_id}::${unit}` : `${lease.property_id}::?`
}

/** The room name a slot refers to, or null for a whole-home slot. */
export function slotUnitOf(key: string): string | null {
  const i = key.indexOf('::')
  if (i < 0) return null
  const unit = key.slice(i + 2)
  return unit === '?' ? null : unit
}

// ─── DATE ARITHMETIC ─────────────────────────────────────────────────────────

/** Whole days from `a` to `b`, on the calendar. Negative when `b` precedes `a`. */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)
  if (Number.isNaN(ms)) return 0
  return Math.round(ms / 86_400_000)
}

/** `n` days after `stamp`, as `YYYY-MM-DD`. */
export function shiftDay(stamp: string, n: number): string {
  const d = new Date(`${stamp}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// ─── THE TURN ────────────────────────────────────────────────────────────────

export type TurnState =
  /** Both ends known, the gap is still ahead, and the work fits. */
  | 'ready'
  /** Both ends known and the gap is ahead, but there is more work than room. */
  | 'tight'
  /** The incoming tenant's start date has passed with work still open. */
  | 'overrun'
  /** Two leases on one slot that overlap in time. A double-booking. */
  | 'overlap'
  /** Someone is leaving and nobody has signed behind them. Not a turn. */
  | 'exposed'
  /** The gap has passed and nothing is open. Nothing to do. */
  | 'done'

/** How a day of lost rent was priced. Shown, never hidden. */
export type RentBasis = 'lease' | 'room' | 'property' | 'unknown'

export type Turn = {
  /** `property_id`, or `property_id::room`. Stable across reloads. */
  key: string
  property: TurnProperty
  /** The room this turn is for, or null for a whole-home turn. */
  unit: string | null
  outgoing: TurnLease | null
  incoming: TurnLease | null
  /**
   * Days with nobody in the slot: the day after the outgoing lease ends through
   * the day before the incoming one starts.
   *
   * Zero means a true back-to-back — out on the 31st, in on the 1st, no room
   * for a paint roller. Negative means the leases overlap, which is a
   * double-booking and never a tidy zero. Null means one end is unknown, so
   * there is no gap to state.
   */
  gapDays: number | null
  /**
   * The day the slot must be habitable: the incoming lease's start date.
   * Null when nothing is signed behind the outgoing lease — and when it is
   * null, every figure derived from it is null too.
   */
  readyBy: string | null
  /** Calendar days from today until `readyBy`. Negative once it has passed. */
  daysUntilReady: number | null
  state: TurnState
  /** Open work standing on this slot, most urgent first. */
  work: TurnWork[]
  /** Open items with no date on them at all — the ones that get forgotten. */
  unscheduled: number
  /** Estimated cost of the open work. Items with no estimate add nothing. */
  estimatedCost: number
  /** A day's rent on the incoming lease. Null when nothing prices it. */
  dailyRent: number | null
  rentBasis: RentBasis
  /**
   * What overrunning costs, in rent: a day of the incoming lease for every day
   * past `readyBy` that work is still open. Zero before the deadline — this is
   * money already being spent, not a risk estimate.
   */
  overrunCost: number
  /** Days past `readyBy` with work still open. */
  overrunDays: number
}

/**
 * Items that belong to this slot's turn.
 *
 * Two filters, and the order matters. First the slot: an item filed against a
 * room name belongs to that room, and an item filed against no room belongs to
 * the building and therefore to every turn in it (a roof leak is in the way of
 * every handover under it). Then the window: only open work counts, because
 * completed work is not standing between anybody and a key.
 *
 * Note what is *not* filtered — the kind. See `TurnWork`.
 */
export function workForTurn(items: TurnWork[], key: string, propertyId: string): TurnWork[] {
  const unit = slotUnitOf(key)
  const CLOSED = new Set(['completed', 'cancelled'])
  const URGENCY: Record<string, number> = { emergency: 0, high: 1, medium: 2, low: 3 }

  return items
    .filter(i => i.property_id === propertyId)
    .filter(i => !CLOSED.has(i.status))
    .filter(i => {
      if (!unit) return true
      const area = (i.area ?? '').trim().toLowerCase()
      // An item with no area is the building's, so it stands in every room's
      // way. An item with an area belongs to that room alone.
      return area === '' || area === unit.toLowerCase()
    })
    .sort((a, b) =>
      (URGENCY[a.priority] ?? 9) - (URGENCY[b.priority] ?? 9) ||
      (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999') ||
      a.title.localeCompare(b.title)
    )
}

/**
 * How many days of work are standing on this slot.
 *
 * One day per open item is a crude measure and is meant to be: this engine
 * does not know how long anything takes, and will not pretend to by inventing
 * durations per kind. What it is good for is the only comparison the board
 * needs — more items than days is a schedule that cannot work, whatever the
 * items are. An emergency counts double because an emergency is never the
 * half-day job it was filed as.
 */
export function workDays(items: TurnWork[]): number {
  return items.reduce((n, i) => n + (i.priority === 'emergency' ? 2 : 1), 0)
}

/** A day's rent, and where the figure came from. */
export function priceDay(
  incoming: TurnLease | null,
  property: TurnProperty,
  room: TurnRoom | null,
): { dailyRent: number | null; basis: RentBasis } {
  // A month is 30 days here, and that is a convention rather than a fact. It
  // is stated in the UI next to the figure, because a landlord checking this
  // against their own arithmetic needs to know which month we divided by.
  const per = (monthly: number) => Math.round((monthly / 30) * 100) / 100

  if (incoming?.rent_amount && incoming.rent_amount > 0) {
    return { dailyRent: per(incoming.rent_amount), basis: 'lease' }
  }
  if (room?.price && room.price > 0) return { dailyRent: per(room.price), basis: 'room' }
  if (property.price && property.price > 0) return { dailyRent: per(property.price), basis: 'property' }
  return { dailyRent: null, basis: 'unknown' }
}

/**
 * The state of one turn.
 *
 * Ordered by what must be shouted loudest, and every branch is a fact rather
 * than a judgement: an overlap is two dates crossing, an overrun is a date
 * passed with rows still open.
 */
export function turnState(
  gapDays: number | null,
  readyBy: string | null,
  openWork: number,
  slack: number | null,
  today: string,
): TurnState {
  // Two signed leases crossing on one bed. Loudest thing on the board.
  if (gapDays != null && gapDays < 0) return 'overlap'
  // Nobody signed behind the leaver: a vacancy, which `leasingPace.ts` owns.
  if (!readyBy) return 'exposed'
  if (readyBy < today) return openWork > 0 ? 'overrun' : 'done'
  if (slack != null && slack < 0) return 'tight'
  return 'ready'
}

// ─── THE BOARD ───────────────────────────────────────────────────────────────

export type TurnBoardInput = {
  properties: TurnProperty[]
  leases: TurnLease[]
  rooms?: TurnRoom[]
  work?: TurnWork[]
  /** How far ahead to look. A turn beyond it is real but not yet actionable. */
  horizonDays?: number
  /**
   * How far back an overrunning turn stays on the board. A handover whose
   * deadline passed longer ago than this is no longer a turn; whatever is open
   * on it is a repair, and `/landlord/maintenance` is the list for those.
   */
  lookbackDays?: number
  today?: string
}

export type TurnBoard = {
  turns: Turn[]
  /** Slots whose by-the-room leases never named a room, so cannot be placed. */
  unplaceable: Array<{ property: TurnProperty; leases: number }>
  totals: TurnTotals
}

export type TurnTotals = {
  /** Turns with both ends known inside the horizon. */
  scheduled: number
  /** Days of empty slot across those turns. The vacancy you have agreed to. */
  gapDays: number
  overlaps: number
  overruns: number
  tight: number
  exposed: number
  openWork: number
  estimatedCost: number
  /** Rent already being lost to overrunning turns. */
  overrunCost: number
  /** Turns priced from something other than the incoming lease. */
  assumedRent: number
}

/**
 * Build the board.
 *
 * The shape of the work is: group every live lease onto its slot, walk each
 * slot's leases in date order, and pair each ending lease with the next one
 * that starts. A slot with three consecutive leases produces two turns, which
 * is correct — a bed let for the summer and then for the year turns twice.
 *
 * Demo leases are dropped here, once, so no caller has to remember to (they
 * are a rehearsal and `leases.is_demo` exists precisely so they can be ignored
 * by everything that counts).
 */
export function buildTurnBoard(input: TurnBoardInput): TurnBoard {
  const today = input.today ?? billingToday()
  const horizon = input.horizonDays ?? 180
  const horizonEnd = shiftDay(today, horizon)
  // How far back a turn stays a turn. Past this, an overrunning job is just a
  // repair, and Maintenance is the list that owns it — a board still showing
  // last September's handover is a board nobody scrolls to the bottom of.
  const lookbackStart = shiftDay(today, -(input.lookbackDays ?? 120))
  const propsById = new Map(input.properties.map(p => [p.id, p]))
  const work = input.work ?? []

  // Rooms, keyed the same way slots are, so a slot can find its own price.
  const roomsByKey = new Map<string, TurnRoom>()
  for (const r of input.rooms ?? []) {
    roomsByKey.set(`${r.property_id}::${r.name.trim()}`, r)
  }

  // ── Group leases onto slots ────────────────────────────────────────────────
  const bySlot = new Map<string, { property: TurnProperty; leases: TurnLease[] }>()
  const unplaceable = new Map<string, { property: TurnProperty; leases: number }>()

  for (const lease of input.leases) {
    if (lease.is_demo) continue
    const property = propsById.get(lease.property_id)
    if (!property || !lease.start_date || !lease.end_date) continue

    const key = slotKeyOf(lease, property)
    // A by-the-room lease that never named its room cannot be placed on a
    // board whose rows are rooms. Counted and reported rather than dropped:
    // silently losing a tenancy is how a board starts lying by omission.
    if (key.endsWith('::?')) {
      const prev = unplaceable.get(property.id)
      unplaceable.set(property.id, { property, leases: (prev?.leases ?? 0) + 1 })
      continue
    }

    const slot = bySlot.get(key) ?? { property, leases: [] }
    slot.leases.push(lease)
    bySlot.set(key, slot)
  }

  // ── Pair them into turns ───────────────────────────────────────────────────
  const turns: Turn[] = []

  for (const [key, slot] of bySlot) {
    const ordered = [...slot.leases].sort((a, b) =>
      (a.start_date ?? '').localeCompare(b.start_date ?? '')
    )

    for (let i = 0; i < ordered.length; i++) {
      const outgoing = ordered[i]
      const end = outgoing.end_date!
      // A turn ending past the horizon is real but not yet actionable.
      if (end > horizonEnd) continue

      const incoming = ordered[i + 1] ?? null
      const readyBy = incoming?.start_date ?? null

      // Whether a past turn is still a turn depends on whether anything is
      // still open on it, so the work is gathered *before* history is decided.
      // Checking the dates first is the bug this ordering exists to prevent:
      // it drops exactly the overrunning turns — move-in passed, jobs still
      // open — which are the only ones costing money today.
      const items = workForTurn(work, key, slot.property.id)

      const wholeTurnIsPast = end < today && (readyBy == null || readyBy < today)
      if (wholeTurnIsPast) {
        // Finished and settled: history, and the landlord has Maintenance for
        // anything that is still open from long ago.
        if (items.length === 0) continue
        if (end < lookbackStart) continue
      }
      // The empty days: the day after the leaver goes through the day before
      // the arriver lands. Out on the 31st, in on the 1st → 0 days.
      const gapDays = readyBy ? daysBetween(end, readyBy) - 1 : null

      const unscheduled = items.filter(i => !i.target_date && !i.scheduled_for).length
      const estimatedCost = items.reduce((s, i) => s + Math.max(0, i.estimated_cost ?? 0), 0)

      // Slack is only meaningful once there is a deadline and a gap. Days of
      // room, minus days of work standing in it.
      const slack = gapDays == null ? null : gapDays - workDays(items)

      const state = turnState(gapDays, readyBy, items.length, slack, today)

      const room = roomsByKey.get(key) ?? null
      const { dailyRent, basis } = priceDay(incoming, slot.property, room)

      // Overrun is money already spent, so it is counted only from a deadline
      // that has actually passed with work still open.
      const overrunDays =
        state === 'overrun' && readyBy ? Math.max(0, daysBetween(readyBy, today)) : 0
      const overrunCost = dailyRent == null ? 0 : Math.round(overrunDays * dailyRent * 100) / 100

      turns.push({
        key,
        property: slot.property,
        unit: slotUnitOf(key),
        outgoing,
        incoming,
        gapDays,
        readyBy,
        daysUntilReady: readyBy ? daysBetween(today, readyBy) : null,
        state,
        work: items,
        unscheduled,
        estimatedCost,
        dailyRent,
        rentBasis: basis,
        overrunCost,
        overrunDays,
      })
    }
  }

  return { turns: sortTurns(turns), unplaceable: [...unplaceable.values()], totals: tallyTurns(turns) }
}

const STATE_WEIGHT: Record<TurnState, number> = {
  overlap: 0, overrun: 1, tight: 2, ready: 3, exposed: 4, done: 5,
}

/**
 * Worst first, then soonest.
 *
 * Not soonest-first: a double-booking in November outranks a comfortable turn
 * next week, because one of them is a problem no amount of notice fixes and the
 * other is a calendar entry. Within a state the clock decides, and a turn with
 * no deadline sorts last within its own — there is nothing to be late for.
 */
export function sortTurns(turns: Turn[]): Turn[] {
  return [...turns].sort((a, b) =>
    STATE_WEIGHT[a.state] - STATE_WEIGHT[b.state] ||
    (a.readyBy ?? a.outgoing?.end_date ?? '9999').localeCompare(b.readyBy ?? b.outgoing?.end_date ?? '9999') ||
    a.property.name.localeCompare(b.property.name) ||
    (a.unit ?? '').localeCompare(b.unit ?? '')
  )
}

export function tallyTurns(turns: Turn[]): TurnTotals {
  const t: TurnTotals = {
    scheduled: 0, gapDays: 0, overlaps: 0, overruns: 0, tight: 0, exposed: 0,
    openWork: 0, estimatedCost: 0, overrunCost: 0, assumedRent: 0,
  }

  for (const turn of turns) {
    if (turn.state === 'done') continue
    t.openWork += turn.work.length
    t.estimatedCost += turn.estimatedCost
    t.overrunCost += turn.overrunCost

    if (turn.state === 'exposed') { t.exposed++; continue }

    t.scheduled++
    // Only non-negative gaps are days of agreed vacancy. An overlap's negative
    // gap is a double-booking, not rent you have chosen to forgo, and adding it
    // here would quietly net off against a real empty week somewhere else.
    if (turn.gapDays != null && turn.gapDays > 0) t.gapDays += turn.gapDays
    if (turn.state === 'overlap') t.overlaps++
    if (turn.state === 'overrun') t.overruns++
    if (turn.state === 'tight') t.tight++
    if (turn.rentBasis !== 'lease' && turn.rentBasis !== 'unknown') t.assumedRent++
  }

  t.estimatedCost = Math.round(t.estimatedCost * 100) / 100
  t.overrunCost = Math.round(t.overrunCost * 100) / 100
  return t
}

// ─── THE CRUNCH ──────────────────────────────────────────────────────────────

export type TurnWeek = {
  /** Monday of the week, `YYYY-MM-DD`. */
  weekStart: string
  turns: Turn[]
}

/**
 * The turns, in the weeks they land in.
 *
 * This is the whole point of the screen. A list of eighteen turns sorted by
 * urgency hides the fact that eleven of them are in the same week — which is
 * the single most important thing a student landlord can know in May, because
 * it is the difference between one painter booked for a fortnight and three
 * booked for a weekend. Grouping by week makes the pile-up impossible to miss.
 *
 * Weeks with nothing in them are omitted; a board with nine empty weeks in it
 * is a calendar, and the landlord has one of those.
 */
export function turnsByWeek(turns: Turn[]): TurnWeek[] {
  const weeks = new Map<string, Turn[]>()

  for (const turn of turns) {
    // A turn sits in the week its deadline falls in. With no deadline it sits
    // in the week the leaver goes, which is when the slot actually empties.
    const anchor = turn.readyBy ?? turn.outgoing?.end_date
    if (!anchor) continue
    const key = weekStartOf(anchor)
    const list = weeks.get(key) ?? []
    list.push(turn)
    weeks.set(key, list)
  }

  return [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, list]) => ({ weekStart, turns: sortTurns(list) }))
}

/** The Monday of the week `stamp` falls in. */
export function weekStartOf(stamp: string): string {
  const d = new Date(`${stamp}T12:00:00Z`)
  // getUTCDay: 0 = Sunday. A week here starts Monday, because a handover
  // weekend belongs to the week whose working days precede it.
  const back = (d.getUTCDay() + 6) % 7
  return shiftDay(stamp, -back)
}

/**
 * The busiest week on the board, if one week really is busier.
 *
 * Returns null when the heaviest week holds one turn, because "your busiest
 * week has one turn in it" is a sentence that makes a product look foolish —
 * there is no crunch to warn about.
 */
export function peakWeek(weeks: TurnWeek[]): TurnWeek | null {
  let best: TurnWeek | null = null
  for (const w of weeks) {
    const live = w.turns.filter(t => t.state !== 'done' && t.state !== 'exposed')
    if (live.length > 1 && (!best || live.length > best.turns.length)) {
      best = { weekStart: w.weekStart, turns: live }
    }
  }
  return best
}

// ─── DISPLAY ─────────────────────────────────────────────────────────────────

export const STATE_META: Record<TurnState, {
  label: string
  /** What the landlord should do about it, in their words. */
  blurb: string
  color: string
  bg: string
  border: string
  /** Does this state demand action today? Drives the "needs you" count. */
  urgent: boolean
}> = {
  overlap: {
    label: 'Double-booked',
    blurb: 'Two leases on this room overlap. One of them has to move.',
    color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', urgent: true,
  },
  overrun: {
    label: 'Overrunning',
    blurb: 'The new tenancy has started and work is still open.',
    color: '#9f1239', bg: '#fff1f2', border: '#fda4af', urgent: true,
  },
  tight: {
    label: 'Too tight',
    blurb: 'More open jobs than days in the gap. Something gets dropped.',
    color: '#b45309', bg: '#fef3c7', border: '#fde68a', urgent: true,
  },
  ready: {
    label: 'On track',
    blurb: 'The gap has room for the work on it.',
    color: '#047857', bg: '#ecfdf5', border: '#a7f3d0', urgent: false,
  },
  exposed: {
    label: 'Nobody signed',
    blurb: 'This room empties with no one behind it — a vacancy, not a turn.',
    color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', urgent: false,
  },
  done: {
    label: 'Turned',
    blurb: 'The gap has passed with nothing open.',
    color: '#64748b', bg: '#f8fafc', border: '#e2e8f0', urgent: false,
  },
}

export const RENT_BASIS_NOTE: Record<RentBasis, string | null> = {
  lease: null,
  room: 'priced from the room’s asking rent — the incoming lease records none',
  property: 'priced from the listing’s asking rent — neither the lease nor the room records one',
  unknown: 'nothing on file prices a day here',
}

/** "6 days" / "same day" / "overlaps by 3 days" — never a bare number. */
export function describeGap(gapDays: number | null): string {
  if (gapDays == null) return 'no end date agreed'
  if (gapDays < 0) return `overlaps by ${Math.abs(gapDays)} ${plural(Math.abs(gapDays), 'day')}`
  if (gapDays === 0) return 'same-day handover'
  return `${gapDays} ${plural(gapDays, 'day')} empty`
}

function plural(n: number, word: string): string {
  return n === 1 ? word : `${word}s`
}

export function fmtMoney(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

/** "Mon 3 Aug" — short, because these sit in dense rows. */
export function fmtDay(stamp: string | null): string {
  if (!stamp) return '—'
  return new Date(`${stamp}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  })
}

/** "week of 28 Jul" */
export function fmtWeek(stamp: string): string {
  return `week of ${new Date(`${stamp}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  })}`
}

/** The slot's name as a landlord says it: "Del Rio · Room B", or just the house. */
export function turnTitle(turn: Turn): string {
  return turn.unit ? `${turn.property.name} · ${turn.unit}` : turn.property.name
}
