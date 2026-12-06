/**
 * Scoring a student's housing request against the live listings.
 *
 * This runs at the one moment the student is paying most attention: the
 * instant they press Submit. So it has two jobs, and the second one is the
 * harder of the two.
 *
 *   1. Rank the listings that fit.
 *   2. Be honest about *how well* they fit.
 *
 * A marketplace that answers "no exact match, so: nothing" wastes a visit that
 * will not happen again, and one that answers "6 perfect matches!" with a
 * shared room 30 minutes away burns the only credibility it had. So nothing
 * here is a boolean. Each listing earns a score out of 100 against the request,
 * carries the specific reasons it scored that way, and is placed in one of two
 * tiers — `strong` ("this meets what you asked for") and `close` ("this misses
 * on these named points"). The page shows both, labelled differently, and the
 * misses are printed rather than hidden. A student who can see that the only
 * problem is $60 of rent can decide for themselves.
 *
 * Deliberately pure and dependency-free apart from the `Property` type: it is
 * called from a route handler, and it is proved by `npm run verify:housing-match`
 * without a database.
 */

import type { Property } from './properties'
import type { HousingRequestCriteria } from './housingRequests'

// ── WEIGHTS ──────────────────────────────────────────────────────────────────
// What a student actually walks away over, in order. Price first by a clear
// margin: in this market a listing $200 over budget is not a compromise, it is
// unaffordable, and no amount of pool and gym fixes it. Amenities are a bonus
// on top rather than part of the 100, because a listing that nails price,
// space, distance and timing is a match whether or not it has a dishwasher.

const WEIGHTS = {
  budget: 30,
  space: 22,
  listingType: 16,
  commute: 14,
  timing: 10,
  capacity: 8,
} as const

/** Ceiling on the amenity bonus, awarded above the weighted 100. */
const AMENITY_BONUS_MAX = 10

/** At or above this, a listing is presented as meeting the request. */
export const STRONG_SCORE = 70
/** Below this, a listing is not shown at all — it is not "close", it is wrong. */
export const CLOSE_SCORE = 45

/**
 * How far over the stated ceiling a listing may price and still be considered.
 * 1.25 is chosen to be shown-and-labelled rather than silently dropped: a
 * student with an $800 ceiling will look at $880 and should get the chance,
 * but showing them $1,400 reads as the site ignoring the question it just
 * asked. Above this the listing is dropped however well everything else fits.
 */
const BUDGET_HARD_CEILING = 1.25

// ── COMMUTE ──────────────────────────────────────────────────────────────────
// `properties.asu_distance` is miles. Students think in minutes, and the form
// asks in minutes, so the comparison happens there.
//
// Door-to-door, not a map's point-to-point: the fixed term is the part of every
// trip that is not travelling — unlocking and locking a bike, waiting for the
// Orange line, finding parking on a campus where that is the whole problem.
// Without it a 0.3-mile drive scores as a 1-minute commute, which is nobody's
// experience of driving to ASU.

const MINUTES_PER_MILE: Record<'walk' | 'bike' | 'transit' | 'drive', number> = {
  walk: 20,    // ~3 mph
  bike: 6,     // ~10 mph
  transit: 10, // including stops
  drive: 3,    // ~20 mph on Tempe surface streets
}

const FIXED_MINUTES: Record<'walk' | 'bike' | 'transit' | 'drive', number> = {
  walk: 0,
  bike: 2,     // unlock, lock, rack
  transit: 8,  // walk to the stop + wait
  drive: 6,    // parking, which near campus is the trip
}

/**
 * Door-to-door minutes from a listing to campus for one mode.
 *
 * `any` resolves to biking — the median student's realistic option, and the
 * one that neither flatters a far listing (driving) nor punishes it (walking).
 */
export function commuteMinutes(miles: number, mode: 'walk' | 'bike' | 'transit' | 'drive' | 'any'): number {
  const m = mode === 'any' ? 'bike' : mode
  const distance = Number.isFinite(miles) && miles > 0 ? miles : 0
  return Math.round(distance * MINUTES_PER_MILE[m] + FIXED_MINUTES[m])
}

// ── TAG MATCHING ─────────────────────────────────────────────────────────────

/**
 * Does a listing carry an amenity the student asked for?
 *
 * `property_tags` is landlord-typed free text, so this is deliberately loose:
 * a request for "In-unit laundry" is satisfied by "In unit laundry", "Washer /
 * dryer in unit" or "W/D in unit". Each chip lists the words that stand in for
 * it; a tag matches when it contains any of them.
 *
 * Also reads the structured columns where one exists — `utilities_included` is
 * a real boolean and a listing should not need a tag to prove it.
 */
const TAG_SYNONYMS: Record<string, string[]> = {
  'Private bathroom':      ['private bath', 'own bath', 'en suite', 'ensuite'],
  'In-unit laundry':       ['in unit laundry', 'in-unit laundry', 'washer', 'w/d', 'dryer'],
  'Utilities included':    ['utilities included', 'utils included', 'all bills paid'],
  'Furnished':             ['furnished'],
  'Parking included':      ['parking', 'garage', 'carport'],
  'Pet friendly':          ['pet friendly', 'pets ok', 'pets allowed', 'dog', 'cat'],
  'Pool':                  ['pool', 'swimming'],
  'Gym':                   ['gym', 'fitness', 'weight room'],
  'Dishwasher':            ['dishwasher'],
  'A/C':                   ['a/c', 'air condition', 'ac ', 'central air', 'cooling'],
  'Quiet / study friendly': ['quiet', 'study'],
  'Gated or secure':       ['gated', 'secure', 'security', 'controlled access'],
}

export function tagMatches(chip: string, p: Property): boolean {
  if (chip === 'Utilities included' && p.utilities_included) return true

  const needles = TAG_SYNONYMS[chip] ?? [chip.toLowerCase()]
  const haystack = [...(p.tags ?? []), p.name, p.description]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  // 'unfurnished' contains 'furnished', so the one-word chips check for a word
  // boundary rather than a substring.
  return needles.some(n =>
    n.length <= 10 && !n.includes(' ')
      ? new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(haystack)
      : haystack.includes(n),
  )
}

// ── RESULT ───────────────────────────────────────────────────────────────────

export type MatchTier = 'strong' | 'close'

export type HousingMatch = {
  property: Property
  /** 0–100. See WEIGHTS. */
  score: number
  tier: MatchTier
  /** Specific, listing-shaped reasons it fits. Shown as green chips. */
  reasons: string[]
  /** Specific ways it does not. Shown, never hidden — see the module note. */
  misses: string[]
  /** Door-to-door minutes to campus for the mode they chose. */
  commuteMinutes: number
}

/**
 * One scored dimension: points earned out of `max`, plus what to say about it.
 *
 * `soft` marks a miss that does not contradict anything the student insisted
 * on — only the amenity bonus is soft, because must-haves are scored above the
 * 100 rather than inside it. The distinction decides the tier: see the note on
 * `tierFor()`.
 */
type Dimension = { earned: number; max: number; reason?: string; miss?: string; soft?: boolean }

/**
 * `strong` means "this meets what you asked for" — so one named miss on a
 * stated constraint is enough to disqualify it, however high the total.
 *
 * A pure score threshold does not hold that promise, and the arithmetic is why:
 * budget is the heaviest dimension at 30 points, so a listing $80 over an
 * $800 ceiling still totals in the mid-80s on the strength of everything else
 * and lands in `strong` — printed to the student under a heading that says it
 * fits, with a chip underneath saying it is $80 over. The same goes for a
 * one-bedroom offered to a group of four. Both were caught by
 * `npm run verify:housing-match`, and both are the exact failure the module
 * note warns about: the results screen quietly overruling the answers the form
 * just collected.
 *
 * So the score decides whether a listing is worth showing, and the misses
 * decide which heading it goes under.
 */
function tierFor(score: number, dims: Dimension[]): MatchTier {
  if (score < STRONG_SCORE) return 'close'
  return dims.some(d => d.miss && !d.soft) ? 'close' : 'strong'
}

// ── DIMENSIONS ───────────────────────────────────────────────────────────────

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

/**
 * What this listing would actually cost the student per month.
 *
 * A by-room listing's `price` is the whole-home figure on some rows and the
 * room figure on others, so the cheapest available room is preferred when the
 * rooms were fetched, and `price` is the fallback. For a whole-place request
 * the full `price` is what they pay regardless.
 */
export function monthlyCost(p: Property, r: HousingRequestCriteria): number {
  const wantsWholePlace =
    r.request_type === 'whole_place' ||
    r.space_type === 'entire_place' ||
    r.space_type === 'studio'

  if (wantsWholePlace) return p.price

  const roomPrices = (p.rooms ?? [])
    .filter(room => room.is_available && room.price > 0)
    .map(room => room.price)

  if (roomPrices.length) return Math.min(...roomPrices)
  return p.price
}

function scoreBudget(p: Property, r: HousingRequestCriteria): Dimension {
  const max = WEIGHTS.budget
  const cost = monthlyCost(p, r)

  // No ceiling given — nothing to score, so it is neutral rather than a
  // penalty. Awarding full marks would let a budget-less request rank a
  // $2,400 listing above an $800 one for no stated reason.
  if (r.budget_max == null && r.budget_min == null) {
    return { earned: max * 0.6, max }
  }

  const ceiling = r.budget_max
  if (ceiling == null) {
    // "$1,700+" — an open top end. Anything at or above the floor is on target.
    const floor = r.budget_min ?? 0
    return cost >= floor
      ? { earned: max, max, reason: `${usd(cost)}/mo` }
      : { earned: max * 0.8, max, reason: `${usd(cost)}/mo — under your range` }
  }

  if (cost <= ceiling) {
    const floor = r.budget_min ?? 0
    const under = ceiling - cost
    // Comfortably inside the band is the best outcome, and worth saying: a
    // student who asked for under $800 and is shown $690 has found headroom.
    const reason = cost < floor
      ? `${usd(cost)}/mo — below your range`
      : under >= 50
        ? `${usd(cost)}/mo — ${usd(under)} under your max`
        : `${usd(cost)}/mo — fits your budget`
    return { earned: max, max, reason }
  }

  // Over the ceiling. Linear down to the hard ceiling, where it earns nothing.
  const overBy = cost - ceiling
  const room = ceiling * (BUDGET_HARD_CEILING - 1)
  const earned = Math.max(0, max * (1 - overBy / room))
  return { earned, max, miss: `${usd(cost)}/mo — ${usd(overBy)} over your max` }
}

function scoreSpace(p: Property, r: HousingRequestCriteria): Dimension {
  const max = WEIGHTS.space
  const byRoom = p.rental_mode === 'by_room'
  const unit = p.unit_type

  // "I'm open" cannot be missed, so it earns full marks without a reason chip —
  // there is nothing to tell them they already know.
  if (!r.space_type || r.space_type === 'any') return { earned: max, max }

  switch (r.space_type) {
    case 'private_room':
      if (byRoom || unit === 'room_in_house') {
        return { earned: max, max, reason: 'Rooms rented individually' }
      }
      // A whole apartment with spare bedrooms is a real answer for someone who
      // wants a private room — it just means finding roommates themselves.
      if (p.beds >= 2) {
        return { earned: max * 0.55, max, miss: 'Whole unit — you’d rent it all and fill the other rooms' }
      }
      return { earned: max * 0.2, max, miss: 'Not rented by the room' }

    case 'shared_room':
      if (byRoom || unit === 'room_in_house') {
        return { earned: max * 0.8, max, reason: 'Rooms rented individually' }
      }
      return { earned: max * 0.3, max, miss: 'Not rented by the room' }

    case 'entire_place':
      if (!byRoom && (unit === 'apartment' || unit === 'condo' || unit === null)) {
        return { earned: max, max, reason: 'The whole unit' }
      }
      if (unit === 'studio') {
        return { earned: max * 0.7, max, reason: 'A studio — the whole unit, but one room' }
      }
      return { earned: max * 0.25, max, miss: 'Rented by the room, not as a whole unit' }

    case 'studio':
      if (unit === 'studio') return { earned: max, max, reason: 'Studio' }
      if (!byRoom && p.beds <= 1) return { earned: max * 0.75, max, reason: 'One-bedroom, rented whole' }
      return { earned: max * 0.25, max, miss: 'Not a studio' }
  }
}

function scoreListingType(p: Property, r: HousingRequestCriteria): Dimension {
  const max = WEIGHTS.listingType
  const t = p.listing_type

  switch (r.request_type) {
    case 'lease_takeover':
      if (t === 'lease_transfer') return { earned: max, max, reason: 'Lease transfer' }
      if (t === 'sublease') return { earned: max * 0.7, max, reason: 'A sublease — similar terms' }
      return { earned: max * 0.2, max, miss: 'A standard lease, not a takeover' }

    case 'sublease':
      if (t === 'sublease') return { earned: max, max, reason: 'Sublease' }
      if (t === 'lease_transfer') return { earned: max * 0.7, max, reason: 'A lease transfer — also short-term' }
      return { earned: max * 0.25, max, miss: 'A full-term lease, not short-term' }

    case 'room':
    case 'whole_place':
      if (t === 'standard_rental') return { earned: max, max }
      // A sublease is still somewhere to live; it just ends sooner than they
      // asked. Named rather than scored away silently.
      return {
        earned: max * 0.6,
        max,
        miss: t === 'sublease' ? 'A sublease — shorter than a full lease' : 'A lease transfer — you finish an existing term',
      }

    // Handled before scoring — see findMatches().
    case 'roommate':
      return { earned: max, max }
  }
}

function scoreCommute(p: Property, r: HousingRequestCriteria): Dimension {
  const max = WEIGHTS.commute
  const mode = r.commute_mode ?? 'any'
  const mins = commuteMinutes(p.asu_distance, mode)
  const modeWord = mode === 'any' ? 'from campus' : mode === 'walk' ? 'walk to campus'
    : mode === 'bike' ? 'bike to campus' : mode === 'transit' ? 'by transit to campus' : 'drive to campus'

  const ceiling = r.max_commute_minutes
  if (ceiling == null) {
    // No ceiling stated: closer still beats farther, but nothing is a miss.
    const earned = max * Math.max(0.3, 1 - mins / 45)
    return { earned, max, reason: `${mins} min ${modeWord}` }
  }

  if (mins <= ceiling) return { earned: max, max, reason: `${mins} min ${modeWord}` }

  // Over by half again earns nothing. 10 over a 20-minute ceiling is a real
  // compromise; 10 over a 45-minute one barely registers, and scaling by the
  // ceiling is what makes those two different.
  const earned = Math.max(0, max * (1 - (mins - ceiling) / (ceiling * 0.5)))
  return { earned, max, miss: `${mins} min ${modeWord} — ${mins - ceiling} over your limit` }
}

function scoreTiming(p: Property, r: HousingRequestCriteria): Dimension {
  const max = WEIGHTS.timing

  if (!r.move_in_from) return { earned: max * 0.7, max }

  const wanted = Date.parse(`${r.move_in_from}T12:00:00`)
  if (!Number.isFinite(wanted)) return { earned: max * 0.7, max }

  const availableFrom = p.available_from ?? p.sublease_start_date
  if (!availableFrom) return { earned: max * 0.7, max, reason: 'Available now' }

  const ready = Date.parse(`${availableFrom}T12:00:00`)
  if (!Number.isFinite(ready)) return { earned: max * 0.7, max }

  const days = Math.round((ready - wanted) / 86_400_000)
  const readable = new Date(ready).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  // Free earlier than they need is simply available.
  if (days <= 0) return { earned: max, max, reason: `Available ${readable}` }

  // A fortnight's slip is nothing to a student with a flexible move-in and a
  // real problem to one without, so flexibility widens the tolerance rather
  // than removing the penalty.
  const tolerance = r.move_in_flexible ? 45 : 14
  if (days <= tolerance) return { earned: max, max, reason: `Available ${readable}` }

  const earned = Math.max(0, max * (1 - (days - tolerance) / 60))
  return { earned, max, miss: `Not available until ${readable}` }
}

function scoreCapacity(p: Property, r: HousingRequestCriteria): Dimension {
  const max = WEIGHTS.capacity

  // Renting one room: the unit's bed count is not their problem.
  const wantsWholePlace = r.request_type === 'whole_place' || r.space_type === 'entire_place'
  if (!wantsWholePlace || r.occupants <= 1) return { earned: max, max }

  if (p.beds >= r.occupants) {
    return { earned: max, max, reason: `${p.beds} bed${p.beds === 1 ? '' : 's'} for ${r.occupants} of you` }
  }
  if (p.beds === r.occupants - 1) {
    return { earned: max * 0.5, max, miss: `${p.beds} beds for ${r.occupants} people — someone shares` }
  }
  return { earned: 0, max, miss: `Only ${p.beds} bed${p.beds === 1 ? '' : 's'} for ${r.occupants} people` }
}

/**
 * The amenity bonus, above the weighted 100.
 *
 * Only hits are named. Listing every amenity a place lacks would bury the
 * reasons that matter under a dozen chips about dishwashers — the misses that
 * get printed are the structural ones: price, space, distance, timing.
 */
function scoreAmenities(p: Property, r: HousingRequestCriteria): Dimension {
  if (!r.must_haves.length) return { earned: 0, max: 0 }

  const hits = r.must_haves.filter(chip => tagMatches(chip, p))
  const earned = AMENITY_BONUS_MAX * (hits.length / r.must_haves.length)

  const dim: Dimension = { earned, max: AMENITY_BONUS_MAX }
  if (hits.length) {
    // Chip labels keep their own casing — lower-casing them turned "A/C"
    // into "a/c" on the live smoke test.
    dim.reason = hits.length === r.must_haves.length
      ? `Has everything on your list`
      : `Has ${hits.slice(0, 3).join(', ')}`
  }
  // One named miss when nothing on the list is there, so a student can see the
  // trade-off rather than wondering why this ranked where it did. Soft: a
  // missing dishwasher is not the site ignoring a constraint, and it must not
  // be able to demote an otherwise-fitting place out of `strong`.
  if (!hits.length) {
    dim.miss = `None of your must-haves listed`
    dim.soft = true
  }
  return dim
}

// ── THE ENGINE ───────────────────────────────────────────────────────────────

export type FindMatchesResult = {
  matches: HousingMatch[]
  /**
   * Why there is nothing to show, when there is nothing to show. Printed to
   * the student verbatim — "no matches" on its own is the answer that loses
   * them, and the reason is almost always worth a different next step.
   */
  emptyReason: 'no_inventory' | 'roommate_request' | 'nothing_close' | null
}

/**
 * Score every live listing against one request and return the ones worth
 * showing, best first.
 *
 * `properties` must already be the public, bookable set — this function does
 * no visibility filtering of its own, because the one place that decides what
 * is public is `PUBLIC_STATUS_FILTER` and a second copy of that rule here
 * would be a second thing to keep in sync. Callers pass the result of
 * `getHomeCardsServer()`.
 */
export function findMatches(
  properties: Property[],
  request: HousingRequestCriteria,
  limit = 6,
): FindMatchesResult {
  if (!properties.length) return { matches: [], emptyReason: 'no_inventory' }

  // Someone looking for a *person*, not a place. Listings are not an answer to
  // that question at any score, and ranking some anyway is how a matcher
  // teaches people not to trust it.
  if (request.request_type === 'roommate') {
    return { matches: [], emptyReason: 'roommate_request' }
  }

  const scored: HousingMatch[] = []

  for (const p of properties) {
    // ── Disqualifiers ────────────────────────────────────────────────────────
    // Two, and both are answers to a question the student was explicitly
    // asked. Everything else is a score.

    // Priced beyond any reading of their ceiling.
    if (request.budget_max != null && monthlyCost(p, request) > request.budget_max * BUDGET_HARD_CEILING) {
      continue
    }

    // They said they will not live with people they have not met. A by-room
    // listing puts them in exactly that, however well it prices.
    if (
      request.open_to_strangers === false &&
      (p.rental_mode === 'by_room' || p.unit_type === 'room_in_house')
    ) {
      continue
    }

    const dims = [
      scoreBudget(p, request),
      scoreSpace(p, request),
      scoreListingType(p, request),
      scoreCommute(p, request),
      scoreTiming(p, request),
      scoreCapacity(p, request),
      scoreAmenities(p, request),
    ]

    const earned = dims.reduce((sum, d) => sum + d.earned, 0)
    // Denominator excludes the amenity bonus, which is additive by design.
    const score = Math.min(100, Math.round((earned / Object.values(WEIGHTS).reduce((a, b) => a + b, 0)) * 100))

    if (score < CLOSE_SCORE) continue

    scored.push({
      property: p,
      score,
      tier: tierFor(score, dims),
      reasons: dims.map(d => d.reason).filter((x): x is string => !!x),
      misses: dims.map(d => d.miss).filter((x): x is string => !!x),
      commuteMinutes: commuteMinutes(p.asu_distance, request.commute_mode ?? 'any'),
    })
  }

  if (!scored.length) return { matches: [], emptyReason: 'nothing_close' }

  scored.sort((a, b) =>
    b.score - a.score ||
    // A tie on score goes to the cheaper listing, then the closer one. Both
    // tiebreakers are in the student's favour rather than ours.
    monthlyCost(a.property, request) - monthlyCost(b.property, request) ||
    a.commuteMinutes - b.commuteMinutes,
  )

  return { matches: scored.slice(0, limit), emptyReason: null }
}
