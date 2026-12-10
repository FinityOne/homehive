/**
 * POST /api/honey/matches
 *
 * What Honey (`src/lib/honey.ts`) asks for when a conversation reaches its
 * `matches` node: the live listings that fit, scored.
 *
 * Public and unauthenticated, exactly like the `/looking` form's POST — the
 * whole point of the concierge is that a student gets real answers before being
 * asked for anything. So this endpoint:
 *   • writes nothing, and reads only through the anonymous, session-less client
 *     the public pages already use (`getHomeCardsServer`),
 *   • validates every incoming field against the same closed unions the form
 *     and the database agree on, because the body arrives from the internet,
 *   • and scores with `findMatches`, the one matching engine. A second scoring
 *     rule living in a chat endpoint is how two surfaces start disagreeing
 *     about what fits.
 *
 * The misses come back with the matches and the UI prints them. A concierge
 * that hides the $200 overshoot is found out on the next click.
 */
import { getHomeCardsServer } from '@/lib/homeData'
import { findMatches, monthlyCost, type HousingMatch } from '@/lib/housingMatch'
import { criteriaFrom, summaryChips, type HoneyAnswers } from '@/lib/honey'
import {
  COMMUTE_MODES,
  FURNISHED_PREFS,
  LAUNDRY_PREFS,
  LEASE_LENGTHS,
  MUST_HAVE_CHIPS,
  PARKING_NEEDS,
  REQUEST_TYPES,
  SPACE_TYPES,
  type CommuteMode,
  type FurnishedPref,
  type HousingRequestCriteria,
  type LaundryPref,
  type LeaseLength,
  type ParkingNeed,
  type RequestType,
  type SpaceType,
} from '@/lib/housingRequests'

/** Six is what the matcher defaults to and what a chat column can show. */
const LIMIT = 6

const valuesOf = <T extends string>(opts: readonly { value: T }[]) =>
  new Set<string>(opts.map(o => o.value))

const REQUEST_TYPE_VALUES = valuesOf(REQUEST_TYPES)
const SPACE_TYPE_VALUES   = valuesOf(SPACE_TYPES)
const LEASE_LENGTH_VALUES = valuesOf(LEASE_LENGTHS)
const COMMUTE_VALUES      = valuesOf(COMMUTE_MODES)
const PARKING_VALUES      = valuesOf(PARKING_NEEDS)
const FURNISHED_VALUES    = valuesOf(FURNISHED_PREFS)
const LAUNDRY_VALUES      = valuesOf(LAUNDRY_PREFS)
const MUST_HAVE_VALUES    = new Set<string>(MUST_HAVE_CHIPS)

function oneOf<T extends string>(raw: unknown, allowed: Set<string>): T | null {
  return typeof raw === 'string' && allowed.has(raw) ? (raw as T) : null
}

/** A positive integer inside a sane range, or null. */
function num(raw: unknown, min: number, max: number): number | null {
  const n = Number(raw)
  if (!Number.isFinite(n)) return null
  return n >= min && n <= max ? Math.round(n) : null
}

function bool(raw: unknown): boolean | null {
  return typeof raw === 'boolean' ? raw : null
}

/** `YYYY-MM-DD` and nothing else — the matcher does date arithmetic on it. */
function isoDay(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  return Number.isNaN(new Date(`${raw}T00:00:00Z`).getTime()) ? null : raw
}

/**
 * Rebuild the answers from the wire, keeping only what is recognised.
 *
 * Unrecognised values become null rather than an error: a chat that 400s
 * because one chip id drifted is worse for the student than a slightly broader
 * search, and every field here is a *preference*, not a permission.
 */
function cleanAnswers(raw: unknown): HoneyAnswers {
  const b = (raw ?? {}) as Record<string, unknown>
  const list = (v: unknown, allowed: Set<string>, cap: number) =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string' && allowed.has(x)))].slice(0, cap)
      : []

  return {
    request_type: oneOf<RequestType>(b.request_type, REQUEST_TYPE_VALUES) ?? undefined,
    space_type: oneOf<SpaceType>(b.space_type, SPACE_TYPE_VALUES),
    budget_min: num(b.budget_min, 0, 20000),
    budget_max: num(b.budget_max, 0, 20000),
    budget_includes_utilities: bool(b.budget_includes_utilities),
    move_in_from: isoDay(b.move_in_from),
    move_in_flexible: bool(b.move_in_flexible) ?? true,
    move_out_by: isoDay(b.move_out_by),
    lease_length: oneOf<LeaseLength>(b.lease_length, LEASE_LENGTH_VALUES),
    commute_mode: oneOf<CommuteMode>(b.commute_mode, COMMUTE_VALUES),
    max_commute_minutes: num(b.max_commute_minutes, 1, 240),
    areas: [],
    occupants: num(b.occupants, 1, 12) ?? 1,
    open_to_strangers: bool(b.open_to_strangers),
    has_pets: bool(b.has_pets) ?? false,
    parking: oneOf<ParkingNeed>(b.parking, PARKING_VALUES),
    furnished: oneOf<FurnishedPref>(b.furnished, FURNISHED_VALUES),
    laundry: oneOf<LaundryPref>(b.laundry, LAUNDRY_VALUES),
    must_haves: list(b.must_haves, MUST_HAVE_VALUES, MUST_HAVE_CHIPS.length),
  }
}

export type HoneyMatchCard = {
  slug: string
  name: string
  href: string
  image: string | null
  /** What *this* student would pay a month — per room where the listing is by-room. */
  monthly: number
  /** The same figure split across the group, when they told Honey there is one. */
  perPerson: number | null
  beds: number
  baths: number
  commuteMinutes: number
  tier: 'strong' | 'close'
  score: number
  reasons: string[]
  misses: string[]
  listingType: string
  availableRooms: number
}

function toCard(m: HousingMatch, r: HousingRequestCriteria): HoneyMatchCard {
  const p = m.property
  const monthly = monthlyCost(p, r)
  const wholePlace = r.request_type === 'whole_place' || r.space_type === 'entire_place'

  return {
    slug: p.slug,
    name: p.name,
    href: `/homes/${p.slug}`,
    image: p.images?.[0] ?? null,
    monthly,
    // Only for a group taking a whole place: dividing a per-room price by the
    // number of friends would invent a discount that does not exist.
    perPerson: wholePlace && r.occupants > 1 ? Math.round(monthly / r.occupants) : null,
    beds: p.beds ?? 0,
    baths: p.baths ?? 0,
    commuteMinutes: m.commuteMinutes,
    tier: m.tier,
    score: m.score,
    reasons: m.reasons.slice(0, 3),
    misses: m.misses.slice(0, 2),
    listingType: p.listing_type,
    availableRooms: p.available ?? 0,
  }
}

export async function POST(req: Request) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = {}
  }

  const answers = cleanAnswers((body as Record<string, unknown>)?.answers ?? body)
  const criteria = criteriaFrom(answers)

  const properties = await getHomeCardsServer()
  const { matches, emptyReason } = findMatches(properties, criteria, LIMIT)

  return Response.json({
    chips: summaryChips(answers),
    matches: matches.map(m => toCard(m, criteria)),
    emptyReason,
  })
}
