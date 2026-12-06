/**
 * What a student is looking for — the vocabulary, shared by everything.
 *
 * The public form, the POST route's validation, the confirmation email, the
 * admin console and the matching engine all name these same values. They are
 * declared once here because the database checks them: a chip on the form
 * whose value drifts from `housing_requests`' check constraint does not render
 * wrong, it makes the whole submission fail with a constraint violation at the
 * one moment a student is paying attention. Each option list is typed against
 * its union, so a value that is not in the constraint does not compile — and
 * the POST route validates against these same lists rather than its own copy.
 *
 * Nothing here touches the database or the network, so the matcher's verify
 * script can import it.
 */

// ── THE UNIONS (mirrors of the check constraints) ────────────────────────────

export type RequestType = 'room' | 'whole_place' | 'lease_takeover' | 'sublease' | 'roommate'
export type SpaceType = 'private_room' | 'shared_room' | 'entire_place' | 'studio' | 'any'
export type LeaseLength =
  | 'academic_year' | 'twelve_months' | 'six_months' | 'summer_only' | 'month_to_month' | 'flexible'
export type CommuteMode = 'walk' | 'bike' | 'transit' | 'drive' | 'any'
export type ParkingNeed = 'not_needed' | 'street_ok' | 'required'
export type FurnishedPref = 'furnished' | 'unfurnished' | 'either'
export type LaundryPref = 'in_unit' | 'on_site' | 'either'
export type PreferredContact = 'email' | 'text' | 'call'
export type RequestStatus = 'new' | 'reviewing' | 'matched' | 'housed' | 'closed'

/** A chip on the form: the value that reaches the database, and what it says. */
export type Option<T extends string> = {
  value: T
  label: string
  /** The second line under the label. Omitted where the label says it all. */
  hint?: string
  /** Leading glyph. Decorative — the label is never carried by the emoji. */
  glyph?: string
}

// ── WHAT THEY'RE LOOKING FOR ─────────────────────────────────────────────────
// Ordered by how often students ask for it, not alphabetically: a room is the
// overwhelming majority of these posts and belongs under the thumb first.

export const REQUEST_TYPES: readonly Option<RequestType>[] = [
  {
    value: 'room',
    label: 'A room in a place',
    hint: 'Private or shared, with roommates already there',
    glyph: '🛏️',
  },
  {
    value: 'whole_place',
    label: 'A whole place',
    hint: 'An apartment or house — alone or with my own group',
    glyph: '🏠',
  },
  {
    value: 'lease_takeover',
    label: 'To take over a lease',
    hint: "Someone's leaving and I'll finish their term",
    glyph: '🔁',
  },
  {
    value: 'sublease',
    label: 'Something short-term',
    hint: 'A semester, a summer, an internship stay',
    glyph: '📅',
  },
  {
    value: 'roommate',
    label: 'A roommate',
    hint: 'I have a place (or will) — I need a person for it',
    glyph: '🤝',
  },
]

export const SPACE_TYPES: readonly Option<SpaceType>[] = [
  { value: 'private_room', label: 'Private room', hint: 'My own room, shared common areas' },
  { value: 'shared_room',  label: 'Shared room',  hint: 'Splitting a room — the cheapest option' },
  { value: 'entire_place', label: 'Entire place', hint: 'The whole unit is mine/ours' },
  { value: 'studio',       label: 'Studio',       hint: 'Self-contained, just for me' },
  { value: 'any',          label: "I'm open",     hint: 'Show me whatever fits the budget' },
]

export const LEASE_LENGTHS: readonly Option<LeaseLength>[] = [
  { value: 'academic_year',  label: 'Academic year', hint: 'Aug → May' },
  { value: 'twelve_months',  label: '12 months' },
  { value: 'six_months',     label: '6 months' },
  { value: 'summer_only',    label: 'Summer only' },
  { value: 'month_to_month', label: 'Month to month' },
  { value: 'flexible',       label: 'Flexible' },
]

export const COMMUTE_MODES: readonly Option<CommuteMode>[] = [
  { value: 'walk',    label: 'Walking',          glyph: '🚶' },
  { value: 'bike',    label: 'Biking',           glyph: '🚲' },
  { value: 'transit', label: 'Bus / light rail', glyph: '🚈' },
  { value: 'drive',   label: 'Driving',          glyph: '🚗' },
  { value: 'any',     label: "Doesn't matter",   glyph: '🤷' },
]

export const PARKING_NEEDS: readonly Option<ParkingNeed>[] = [
  { value: 'not_needed', label: 'No car' },
  { value: 'street_ok',  label: 'Street parking is fine' },
  { value: 'required',   label: 'Need a spot' },
]

export const FURNISHED_PREFS: readonly Option<FurnishedPref>[] = [
  { value: 'furnished',   label: 'Furnished' },
  { value: 'unfurnished', label: 'Unfurnished' },
  { value: 'either',      label: 'Either' },
]

export const LAUNDRY_PREFS: readonly Option<LaundryPref>[] = [
  { value: 'in_unit', label: 'In-unit' },
  { value: 'on_site', label: 'On-site is fine' },
  { value: 'either',  label: "Don't care" },
]

export const CONTACT_PREFS: readonly Option<PreferredContact>[] = [
  { value: 'text',  label: 'Text me' },
  { value: 'email', label: 'Email me' },
  { value: 'call',  label: 'Call me' },
]

/**
 * Commute ceilings, as minutes. Offered as chips rather than a free number
 * because "how many minutes would you travel" is a question nobody answers
 * accurately in a text box, and the matcher only needs a band.
 */
export const COMMUTE_CEILINGS = [5, 10, 15, 20, 30, 45] as const

/**
 * Budget bands, in whole dollars per month. `max: null` is the open top end.
 * These are the Tempe student market as it actually prices — a $400-wide band
 * is useless at the bottom and too fine at the top.
 */
export const BUDGET_BANDS = [
  { label: 'Under $600',      min: 0,    max: 600 as number | null },
  { label: '$600 – $800',     min: 600,  max: 800 as number | null },
  { label: '$800 – $1,000',   min: 800,  max: 1000 as number | null },
  { label: '$1,000 – $1,300', min: 1000, max: 1300 as number | null },
  { label: '$1,300 – $1,700', min: 1300, max: 1700 as number | null },
  { label: '$1,700+',         min: 1700, max: null as number | null },
] as const

/** Neighbourhood chips. Free text in the database — these are not a taxonomy. */
export const AREA_CHIPS = [
  'Walk to campus',
  'Tempe — north of Apache',
  'Tempe — south / Baseline',
  'Downtown Tempe / Mill Ave',
  'Along the light rail',
  'Scottsdale side',
  'Mesa side',
  'Anywhere near ASU',
] as const

/**
 * Amenity chips. Matched loosely against `property_tags`, which is landlord-
 * typed free text — see tagMatches() in housingMatch.ts. A miss only lowers a
 * score, so a chip with no corresponding tag costs a student nothing.
 */
export const MUST_HAVE_CHIPS = [
  'Private bathroom',
  'In-unit laundry',
  'Utilities included',
  'Furnished',
  'Parking included',
  'Pet friendly',
  'Pool',
  'Gym',
  'Dishwasher',
  'A/C',
  'Quiet / study friendly',
  'Gated or secure',
] as const

export const SCHOOL_CHIPS = [
  'ASU Tempe',
  'ASU Downtown Phoenix',
  'ASU Polytechnic',
  'ASU West',
  'Mesa Community College',
  'Other / not a student',
] as const

export const STUDENT_YEARS = [
  'Freshman', 'Sophomore', 'Junior', 'Senior', 'Grad student', 'PhD', 'Not a student',
] as const

// ── LABEL LOOKUPS (admin console, emails) ────────────────────────────────────

const labelMap = <T extends string>(opts: readonly Option<T>[]): Record<T, string> =>
  Object.fromEntries(opts.map(o => [o.value, o.label])) as Record<T, string>

export const REQUEST_TYPE_LABEL = labelMap(REQUEST_TYPES)
export const SPACE_TYPE_LABEL   = labelMap(SPACE_TYPES)
export const LEASE_LENGTH_LABEL = labelMap(LEASE_LENGTHS)
export const COMMUTE_MODE_LABEL = labelMap(COMMUTE_MODES)
export const PARKING_LABEL      = labelMap(PARKING_NEEDS)
export const FURNISHED_LABEL    = labelMap(FURNISHED_PREFS)
export const LAUNDRY_LABEL      = labelMap(LAUNDRY_PREFS)
export const CONTACT_LABEL      = labelMap(CONTACT_PREFS)

export const STATUS_LABEL: Record<RequestStatus, string> = {
  new: 'New', reviewing: 'Reviewing', matched: 'Matched', housed: 'Housed', closed: 'Closed',
}
export const REQUEST_STATUSES = Object.keys(STATUS_LABEL) as RequestStatus[]

// ── THE REQUEST ──────────────────────────────────────────────────────────────

/**
 * The parts of a request the matcher reads. The form builds this, the route
 * stores it, the matcher scores against it — so the matcher can be tested
 * without a database row, and a stored row can be re-matched later as new
 * listings appear.
 */
export type HousingRequestCriteria = {
  request_type: RequestType
  space_type: SpaceType | null
  budget_min: number | null
  budget_max: number | null
  budget_includes_utilities: boolean | null
  /** ISO date, `YYYY-MM-DD`. */
  move_in_from: string | null
  move_in_flexible: boolean
  move_out_by: string | null
  lease_length: LeaseLength | null
  commute_mode: CommuteMode | null
  max_commute_minutes: number | null
  areas: string[]
  occupants: number
  open_to_strangers: boolean | null
  has_pets: boolean
  parking: ParkingNeed | null
  furnished: FurnishedPref | null
  laundry: LaundryPref | null
  gender_preference: string | null
  must_haves: string[]
}

/** The full stored row, as the admin console reads it. */
export type HousingRequest = HousingRequestCriteria & {
  id: string
  created_at: string
  updated_at: string
  first_name: string
  last_name: string | null
  email: string
  phone: string | null
  preferred_contact: PreferredContact | null
  school: string | null
  student_year: string | null
  pet_details: string | null
  notes: string | null
  status: RequestStatus
  admin_note: string | null
  match_count: number
  matched_slugs: string[]
  confirmation_sent_at: string | null
  anonymous_id: string | null
  session_id: string | null
  utm_source: string | null
  referrer: string | null
}

// ── FORMATTING ───────────────────────────────────────────────────────────────

/** `$800 – $1,000`, `Under $600`, `$1,700+`, or `—` when they skipped it. */
export function formatBudget(min: number | null, max: number | null): string {
  const usd = (n: number) => `$${n.toLocaleString('en-US')}`
  if (min == null && max == null) return '—'
  if (min == null || min === 0) return max == null ? '—' : `Under ${usd(max)}`
  if (max == null) return `${usd(min)}+`
  return `${usd(min)} – ${usd(max)}`
}

/**
 * A date column rendered for a human. Parsed at midday so a `YYYY-MM-DD` is
 * never shifted into the previous day by the reader's timezone — the same trap
 * the rest of this codebase hits with `toISOString`.
 */
export function formatRequestDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  })
}

/**
 * The one-line summary of a request, used as the admin list's subtitle, the
 * admin email's headline and the confirmation email's recap. Built from the
 * answers that actually narrow the search, in the order a person would say
 * them out loud: what, how many, where, how much, when.
 */
export function summarizeRequest(r: HousingRequestCriteria): string {
  const parts: string[] = []

  if (r.request_type === 'lease_takeover') {
    parts.push('lease takeover')
  } else if (r.request_type === 'roommate') {
    parts.push('a roommate')
  } else if (r.space_type && r.space_type !== 'any') {
    parts.push(SPACE_TYPE_LABEL[r.space_type].toLowerCase())
  } else {
    parts.push(REQUEST_TYPE_LABEL[r.request_type].toLowerCase().replace(/^an? /, ''))
  }

  if (r.occupants > 1) parts.push(`for ${r.occupants} people`)

  if (r.max_commute_minutes && r.commute_mode && r.commute_mode !== 'any') {
    parts.push(`within ${r.max_commute_minutes} min ${COMMUTE_MODE_LABEL[r.commute_mode].toLowerCase()} of campus`)
  }

  const budget = formatBudget(r.budget_min, r.budget_max)
  if (budget !== '—') parts.push(`at ${budget}/mo`)

  if (r.move_in_from) {
    const when = formatRequestDate(r.move_in_from)
    parts.push(r.move_in_flexible ? `from around ${when}` : `from ${when}`)
  }

  const line = parts.join(' ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}
