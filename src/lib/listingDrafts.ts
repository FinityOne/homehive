/**
 * What someone is putting up for rent — the vocabulary, plus the two pieces of
 * arithmetic that decide whether the listing is honest.
 *
 * Shared by the public form (`/list-your-place`), the POST route that saves the
 * draft, the claim route that turns a draft into a `properties` row, the
 * confirmation email and the admin console. Declared once here because the
 * database checks these values: a chip whose value drifts from
 * `listing_drafts`' check constraint does not render wrong, it makes the whole
 * submission fail with a constraint violation at the one moment the poster is
 * paying attention. Each option list is typed against its union, so a value
 * the constraint would reject does not compile.
 *
 * Nothing here touches the database or the network, so verify:drafts can
 * import it.
 *
 * ── THE ONE THING TO GET RIGHT ──────────────────────────────────────────────
 * `total_bedrooms` is how big the place is; `bedrooms_offered` is how much of
 * it is for rent. They land on different property columns (`beds` and
 * `available`) and conflating them is the bug this whole module exists to
 * prevent — see draftToPropertyInput() and PRICE, below.
 */

import {
  SERVICE_AREA_LABEL, composeAddress, serviceCityOf, type ServiceCity,
} from './serviceArea'

// ── THE UNIONS (mirrors of the check constraints) ────────────────────────────

export type PostKind =
  | 'sublease'
  | 'lease_takeover'
  | 'room_in_my_place'
  | 'rooms_i_rent_out'
  | 'whole_place'

export type PostedAs = 'student' | 'owner' | 'manager'
export type PlaceType = 'room_in_house' | 'apartment' | 'condo' | 'studio'
export type RoomShare = 'private_room' | 'shared_room' | 'entire_place'
export type Furnished = 'furnished' | 'partly_furnished' | 'unfurnished'
export type GenderPreference = 'any' | 'female' | 'male' | 'same_as_me'
export type CommuteMode = 'walk' | 'bike' | 'transit' | 'drive'
export type LeaseLength =
  | 'academic_year' | 'twelve_months' | 'six_months' | 'summer_only'
  | 'semester' | 'month_to_month' | 'flexible'
export type PetsAllowed = 'yes' | 'no' | 'ask'
export type LandlordApproval = 'have_it' | 'not_needed' | 'not_yet' | 'unsure'
export type PreferredContact = 'email' | 'text' | 'call'
export type DraftStatus = 'draft' | 'claimed' | 'abandoned'

/** A chip or card on the form: the value that reaches the database, and what it says. */
export type Option<T extends string> = {
  value: T
  label: string
  /** The second line under the label. Omitted where the label says it all. */
  hint?: string
  /** Leading glyph. Decorative — the label is never carried by the emoji. */
  glyph?: string
}

// ── WHAT THEY'RE POSTING ─────────────────────────────────────────────────────
// Ordered by how often it happens near a campus, not by who we would rather
// hear from. A sublease written by a student leaving for a semester is the most
// common housing post in Tempe and the one HomeHive had no door for, so it is
// first and under the thumb.

export const POST_KINDS: readonly Option<PostKind>[] = [
  {
    value: 'sublease',
    label: 'Sublease my place',
    hint: "I'm on the lease and leaving for a semester or the summer — I want someone to cover my spot",
    glyph: '🗓️',
  },
  {
    value: 'lease_takeover',
    label: 'Hand off my lease',
    hint: "I want out for good — someone takes over the lease and I walk away clean",
    glyph: '🔁',
  },
  {
    value: 'room_in_my_place',
    label: 'Rent out a room',
    hint: 'I live here (or will) and have a bedroom going — roommate situation',
    glyph: '🛏️',
  },
  {
    value: 'rooms_i_rent_out',
    label: 'Rent out rooms I own',
    hint: 'I own or manage the place and rent the bedrooms one at a time',
    glyph: '🏘️',
  },
  {
    value: 'whole_place',
    label: 'Rent out the whole place',
    hint: 'I own or manage it and it goes to one person or one group',
    glyph: '🏠',
  },
]

/** The kinds written by someone who is a tenant, not an owner. */
export const TENANT_KINDS: readonly PostKind[] = ['sublease', 'lease_takeover', 'room_in_my_place']

export const isTenantPost = (kind: PostKind | null): boolean =>
  !!kind && TENANT_KINDS.includes(kind)

/** The kinds where only part of the place is for rent, so both bedroom counts matter. */
export const PARTIAL_KINDS: readonly PostKind[] = ['sublease', 'room_in_my_place', 'rooms_i_rent_out']

export const isPartialPost = (kind: PostKind | null): boolean =>
  !!kind && PARTIAL_KINDS.includes(kind)

/** The kinds that end on a date the poster already knows. */
export const FIXED_TERM_KINDS: readonly PostKind[] = ['sublease', 'lease_takeover']

export const hasFixedTerm = (kind: PostKind | null): boolean =>
  !!kind && FIXED_TERM_KINDS.includes(kind)

// ── THE PLACE ────────────────────────────────────────────────────────────────
// Four values because `properties.unit_type` has four and a draft that cannot
// round-trip into a property is a draft that lies on claim. The label depends
// on whether a room or the whole place is going: `room_in_house` is "a house"
// to someone renting it out whole and "a room in a house" to someone renting
// one bedroom of it, and both readings write the same column.

export const PLACE_TYPES: readonly Option<PlaceType>[] = [
  { value: 'apartment',     label: 'Apartment' },
  { value: 'room_in_house', label: 'House' },
  { value: 'condo',         label: 'Condo / townhouse' },
  { value: 'studio',        label: 'Studio' },
]

export const ROOM_SHARES: readonly Option<RoomShare>[] = [
  { value: 'private_room', label: 'Private room', hint: 'Your own bedroom, door closes' },
  { value: 'shared_room',  label: 'Shared room',  hint: 'Two people in the bedroom' },
  { value: 'entire_place', label: 'The whole place', hint: 'No shared bedrooms at all' },
]

export const FURNISHED_OPTIONS: readonly Option<Furnished>[] = [
  { value: 'furnished',        label: 'Furnished' },
  { value: 'partly_furnished', label: 'Partly furnished' },
  { value: 'unfurnished',      label: 'Unfurnished' },
]

export const GENDER_PREFERENCES: readonly Option<GenderPreference>[] = [
  { value: 'any',        label: 'Anyone' },
  { value: 'female',     label: 'Female' },
  { value: 'male',       label: 'Male' },
  { value: 'same_as_me', label: 'Same as me' },
]

// ── WHERE ────────────────────────────────────────────────────────────────────

export const COMMUTE_MODES: readonly Option<CommuteMode>[] = [
  { value: 'walk',    label: 'Walk',    glyph: '🚶' },
  { value: 'bike',    label: 'Bike',    glyph: '🚲' },
  { value: 'transit', label: 'Light rail / bus', glyph: '🚈' },
  { value: 'drive',   label: 'Drive',   glyph: '🚗' },
]

/** The commute answers the form offers, in minutes. */
export const COMMUTE_MINUTE_CHIPS: readonly number[] = [5, 10, 15, 20, 30, 45]

// ── TIMING ───────────────────────────────────────────────────────────────────

export const LEASE_LENGTHS: readonly Option<LeaseLength>[] = [
  { value: 'semester',       label: 'One semester' },
  { value: 'summer_only',    label: 'Summer only' },
  { value: 'academic_year',  label: 'Academic year', hint: 'Aug → May' },
  { value: 'twelve_months',  label: '12 months' },
  { value: 'six_months',     label: '6 months' },
  { value: 'month_to_month', label: 'Month to month' },
  { value: 'flexible',       label: "I'm flexible" },
]

// ── THE REST OF THE POST ─────────────────────────────────────────────────────

export const PETS_OPTIONS: readonly Option<PetsAllowed>[] = [
  { value: 'yes', label: 'Pets welcome' },
  { value: 'no',  label: 'No pets' },
  { value: 'ask', label: 'Ask me' },
]

/**
 * Whether the building's landlord has to sign off on a sublet.
 *
 * "I haven't asked yet" and "no idea" are kept as separate answers on purpose.
 * They are the two most honest answers a student can give, they are the ones
 * that decide whether a sublease can actually close, and collecting them is
 * how the follow-up email knows to say "go and ask your property manager
 * first" instead of congratulating them.
 */
export const LANDLORD_APPROVALS: readonly Option<LandlordApproval>[] = [
  { value: 'have_it',    label: 'Already approved', hint: 'My landlord has signed off on a sublet' },
  { value: 'not_needed', label: 'Not needed',       hint: 'My lease allows it outright' },
  { value: 'not_yet',    label: "Haven't asked yet" },
  { value: 'unsure',     label: 'Not sure' },
]

export const CONTACT_PREFS: readonly Option<PreferredContact>[] = [
  { value: 'text',  label: 'Text me' },
  { value: 'email', label: 'Email me' },
  { value: 'call',  label: 'Call me' },
]

/**
 * Amenity chips.
 *
 * The same strings as MUST_HAVE_CHIPS in housingRequests.ts, because the
 * matcher compares one against the other and a near-miss in wording is a miss.
 * Two supply-side additions that no demand-side student thinks to ask for but
 * every post volunteers: a bus route to campus, and a bed already in the room.
 */
export const AMENITY_CHIPS = [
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
  'On a bus route to campus',
  'Bed already in the room',
] as const

// ── COMMUTE → MILES ──────────────────────────────────────────────────────────

/**
 * The inverse of housingMatch.commuteMinutes(), used because nobody writing a
 * listing knows their distance to campus in miles and everybody knows how long
 * it takes them to get there.
 *
 * The constants are deliberately the same ones the matcher uses. If they drift,
 * a poster who answered "15 minutes by bike" gets a listing the matcher then
 * tells students is 18 minutes away, and the number the student compares
 * against is not the number the poster typed.
 *
 * Fixed overhead is subtracted first: a bike trip is 2 minutes of locking up
 * before any distance is covered, so "5 minutes by bike" is 0.5 miles, not 0.8.
 * A commute shorter than its own overhead floors at zero rather than going
 * negative.
 */
const MINUTES_PER_MILE: Record<CommuteMode, number> = {
  walk: 20,    // ~3 mph
  bike: 6,     // ~10 mph
  transit: 10, // including stops
  drive: 3,    // ~20 mph on Tempe surface streets
}

const FIXED_MINUTES: Record<CommuteMode, number> = {
  walk: 0,
  bike: 2,     // unlock, lock, rack
  transit: 8,  // walk to the stop + wait
  drive: 6,    // parking, which near campus is the trip
}

/** Miles to campus implied by "`minutes` by `mode`". Rounded to one decimal. */
export function milesFromCommute(mode: CommuteMode, minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0
  const moving = Math.max(0, minutes - FIXED_MINUTES[mode])
  return Math.round((moving / MINUTES_PER_MILE[mode]) * 10) / 10
}

// ── WHERE IT IS ──────────────────────────────────────────────────────────────

/**
 * The one location answer a listing cannot publish without.
 *
 * A street address if they typed one, otherwise the name of the complex —
 * "Vista del Sol" is a location students recognise and `resolveListingGeo`
 * puts a pin on. Only the pair of them being empty is a listing with nowhere
 * to go, and since Dec 2026 the form publishes on submit, so this is a gate
 * rather than a nicety: a live listing with no location is not something
 * anybody can act on.
 *
 * Returns the usable string, so callers can both test and use one answer.
 */
export function locationOf(d: {
  address?: string | null
  complex_name?: string | null
}): string {
  return (d.address?.trim() || d.complex_name?.trim() || '')
}

// ── DRAFT → PROPERTY ─────────────────────────────────────────────────────────

/**
 * `properties.listing_type` only knows three values. Five post kinds map onto
 * them, because the extra two are differences in who is posting rather than in
 * what the listing is: "my own room" and "rooms in a place I own" are both a
 * standard rental of a bedroom, and the thing that differs — whether the poster
 * lives there — is recorded as `posted_as` on the draft.
 */
export function listingTypeFor(kind: PostKind): 'standard_rental' | 'sublease' | 'lease_transfer' {
  switch (kind) {
    case 'sublease':       return 'sublease'
    case 'lease_takeover': return 'lease_transfer'
    default:               return 'standard_rental'
  }
}

/**
 * Whether the quoted rent is the price of one bedroom or of the whole unit.
 *
 * This is the single most consequential derived value in the flow, because
 * `properties.price` is what the public card prints. A 4-bedroom house whose
 * rooms go for $650 and whose whole-house rent is $2,600 is two completely
 * different listings, and the difference is one boolean.
 *
 * A lease takeover is whole-home even though a tenant is posting it: taking
 * over a lease means taking over all of it. A sublease is by-room when the
 * poster is offering part of the place and whole-home when they are offering
 * all of it — which is why `bedrooms_offered` is read and not assumed.
 */
export function rentalModeFor(
  kind: PostKind,
  totalBedrooms: number | null,
  bedroomsOffered: number | null,
): 'whole_home' | 'by_room' {
  if (kind === 'whole_place' || kind === 'lease_takeover') return 'whole_home'
  if (kind === 'room_in_my_place' || kind === 'rooms_i_rent_out') return 'by_room'
  // Sublease: by room unless the whole place is going.
  const total = totalBedrooms ?? 0
  const offered = bedroomsOffered ?? 0
  if (total > 0 && offered > 0 && offered >= total) return 'whole_home'
  return 'by_room'
}

/** The columns of a draft that the property mapping reads. */
export type DraftForMapping = {
  post_kind: PostKind
  place_type: PlaceType | null
  total_bedrooms: number | null
  bedrooms_offered: number | null
  bathrooms: number | null
  sqft: string | null
  rent: number | null
  security_deposit: number | null
  utilities_included: boolean
  available_from: string | null
  term_end: string | null
  lease_length: LeaseLength | null
  room_share: RoomShare | null
  asu_distance: number | null
  roommates_staying: number | null
  title: string | null
  address: string | null
  complex_name: string | null
  city: string | null
  description: string | null
}

/**
 * The `properties` insert a claimed draft becomes.
 *
 * Shaped exactly like the body POST /api/properties takes, so the claim route
 * does not invent a second way to create a listing. The arithmetic:
 *
 *   beds        ← total_bedrooms      the whole place
 *   available   ← bedrooms_offered    the part of it that is for rent
 *   total_rooms ← total_bedrooms      how many rooms exist to let
 *
 * All three default to 1 and never to 0: a listing with zero bedrooms sorts
 * and filters as studio-or-broken on every public surface, and "unanswered" is
 * not the same claim as "none".
 */
export function draftToPropertyInput(d: DraftForMapping) {
  const total = d.total_bedrooms && d.total_bedrooms > 0 ? d.total_bedrooms : null
  const offered = d.bedrooms_offered && d.bedrooms_offered > 0 ? d.bedrooms_offered : null
  const rentalMode = rentalModeFor(d.post_kind, total, offered)

  return {
    name: (d.title || d.complex_name || 'Untitled listing').trim(),
    // The city is written into the address line, because that is where it
    // lives on every property row — `properties` has no city column and the
    // addresses already in it carry theirs this way. `composeAddress` will not
    // append it twice when the line already names it. A post that gave only a
    // complex name has no street line to compose onto; `publishAddressFor` is
    // what builds that one, and its answer wins over this field.
    address: composeAddress(d.address || '', serviceCityOf(d.city) ?? serviceCityOf(d.address)),
    description: (d.description || '').trim(),
    price: d.rent ?? 0,
    listing_type: listingTypeFor(d.post_kind),
    unit_type: d.place_type,
    // `roommates_count` on a property means "people already living there", and
    // that is what the form asked. It is NOT the bedroom count — the landlord
    // wizard used it as "rooms you're subleasing", which is how single-room
    // subleases ended up stored as one-bedroom homes.
    roommates_count: d.roommates_staying,
    // The term, at last. `lease_length` and `room_share` have been on this
    // form since it shipped and were dropped on the floor at publish, because
    // `properties` had no column for either. They do now — see
    // src/lib/leaseTerms.ts, which owns every label either one is printed with.
    //
    // The end date is kept for fixed-term posts only: a 12-month standard
    // rental answers "how long" with `lease_term`, and writing the sublease
    // form's `term_end` onto one would invent an end date nobody gave.
    lease_end_date: hasFixedTerm(d.post_kind) ? d.term_end : null,
    lease_term: d.lease_length,
    room_share: d.room_share,
    beds: total ?? 1,
    baths: d.bathrooms ?? 1,
    sqft: d.sqft || '',
    total_rooms: total ?? 1,
    // Capped at the size of the place: offering 5 bedrooms of a 4-bedroom house
    // is a typo, and a listing claiming more available rooms than it has rooms
    // reads as a scam to exactly the audience we are trying to keep.
    available: Math.min(offered ?? 1, total ?? offered ?? 1),
    asu_distance: d.asu_distance ?? 0,
    security_deposit: d.security_deposit,
    utilities_included: d.utilities_included,
    rental_mode: rentalMode,
    available_from: d.available_from,
  }
}

// ── READABLE SUMMARIES ───────────────────────────────────────────────────────

const labelOf = <T extends string>(opts: readonly Option<T>[], v: T | null): string =>
  (v && opts.find(o => o.value === v)?.label) || ''

export const postKindLabel = (v: PostKind | null) => labelOf(POST_KINDS, v)
export const placeTypeLabel = (v: PlaceType | null) => labelOf(PLACE_TYPES, v)
export const leaseLengthLabel = (v: LeaseLength | null) => labelOf(LEASE_LENGTHS, v)

/**
 * The headline a poster reads back on the review step, and the subject line of
 * their confirmation email.
 *
 * Written the way the post it replaces is written — "1 of 4 bd · private room ·
 * $650/mo · 8 min bike" — because the poster's own words are the best check
 * that the form understood them. Every segment is omitted when unanswered
 * rather than printed as a zero or a dash.
 */
export function summarizeDraft(d: {
  post_kind: PostKind | null
  total_bedrooms: number | null
  bedrooms_offered: number | null
  bathrooms: number | null
  room_share: RoomShare | null
  rent: number | null
  rent_negotiable?: boolean
  utilities_included?: boolean
  commute_mode?: CommuteMode | null
  commute_minutes?: number | null
}): string {
  const parts: string[] = []

  const total = d.total_bedrooms ?? 0
  const offered = d.bedrooms_offered ?? 0
  if (total > 0 && offered > 0 && offered < total) {
    parts.push(`${offered} of ${total} bd`)
  } else if (total > 0) {
    parts.push(`${total} bd`)
  } else if (offered > 0) {
    parts.push(`${offered} bd`)
  }

  if (d.bathrooms && d.bathrooms > 0) {
    // 1.5 keeps its half; 2.0 does not print as "2.0".
    const b = Number.isInteger(d.bathrooms) ? String(d.bathrooms) : d.bathrooms.toFixed(1)
    parts.push(`${b} ba`)
  }

  if (d.room_share === 'private_room') parts.push('private room')
  if (d.room_share === 'shared_room') parts.push('shared room')

  if (d.rent && d.rent > 0) {
    parts.push(`$${d.rent.toLocaleString('en-US')}/mo${d.rent_negotiable ? ' or best offer' : ''}`)
  }
  if (d.utilities_included) parts.push('utilities included')

  if (d.commute_mode && d.commute_minutes) {
    const verb = d.commute_mode === 'drive' ? 'drive'
      : d.commute_mode === 'walk' ? 'walk'
      : d.commute_mode === 'bike' ? 'bike' : 'transit'
    parts.push(`${d.commute_minutes} min ${verb} to campus`)
  }

  return parts.join(' · ')
}

/**
 * A title for a post that did not write one.
 *
 * Titles are optional in the form on purpose — asking a student to name their
 * listing is asking them to do marketing, and it is the field they stall on —
 * so one is generated from the answers they did give. "Room in a 4bd house"
 * is a worse title than a person would write and a far better one than blank.
 */
export function suggestTitle(d: {
  post_kind: PostKind | null
  place_type: PlaceType | null
  total_bedrooms: number | null
  bedrooms_offered: number | null
  complex_name?: string | null
}): string {
  const total = d.total_bedrooms ?? 0
  const offered = d.bedrooms_offered ?? 0
  const partial = isPartialPost(d.post_kind) && offered > 0 && (total === 0 || offered < total)

  const place =
    d.place_type === 'studio' ? 'studio'
    : d.place_type === 'condo' ? 'condo'
    : d.place_type === 'room_in_house' ? 'house'
    : 'apartment'

  const size = total > 0 ? `${total}bd ` : ''
  const where = d.complex_name?.trim() ? ` at ${d.complex_name.trim()}` : ''

  if (d.post_kind === 'sublease') {
    return partial
      ? `Sublease: room in a ${size}${place}${where}`
      : `Sublease: ${size}${place}${where}`
  }
  if (d.post_kind === 'lease_takeover') return `Lease takeover: ${size}${place}${where}`
  if (partial) return `Room in a ${size}${place}${where}`
  return `${size}${place}${where}`.trim().replace(/^./, c => c.toUpperCase())
}

// ── VALIDATION ───────────────────────────────────────────────────────────────

/** Everything the public form collects, as it is held in React state. */
export type DraftInput = {
  post_kind: PostKind | null
  posted_as: PostedAs
  place_type: PlaceType | null
  total_bedrooms: number | null
  bedrooms_offered: number | null
  bathrooms: number | null
  sqft: string
  room_share: RoomShare | null
  private_bathroom: boolean | null
  furnished: Furnished | null
  roommates_staying: number | null
  roommate_blurb: string
  gender_preference: GenderPreference | null
  address: string
  complex_name: string
  /**
   * Which of the three cities HomeHive serves this place is in. Asked
   * explicitly rather than read out of the address, because most posts on this
   * form name a complex and never type a street line at all — "Vista del Sol"
   * has no city in it, and a listing has to say which market it is in.
   */
  city: ServiceCity | null
  commute_mode: CommuteMode | null
  commute_minutes: number | null
  rent: number | null
  rent_negotiable: boolean
  utilities_included: boolean
  utilities_estimate: number | null
  security_deposit: number | null
  concession: string
  available_from: string
  term_end: string
  date_flexible: boolean
  lease_length: LeaseLength | null
  title: string
  description: string
  reason: string
  amenities: string[]
  pets_allowed: PetsAllowed | null
  landlord_approval: LandlordApproval | null
  photo_count: number
  first_name: string
  last_name: string
  email: string
  phone: string
  preferred_contact: PreferredContact | null
  school: string
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

/**
 * The answers we genuinely cannot save a draft without — and nothing else.
 *
 * Five gates in a nine-step form, which is as few as the thing can have:
 *
 *   • the kind of post, because it decides every later question;
 *   • how big the place is, because a listing without a bedroom count is not a
 *     listing (and this is the field the old wizard silently defaulted to 1);
 *   • rent, because a post with no price gets no replies;
 *   • when a fixed term ends, because an open-ended sublease is unanswerable;
 *   • a name and an email, because a draft nobody can be handed back is lost.
 *
 * Everything else advances freely. A Continue button greyed out over an
 * optional question is the most common way a form like this loses people, and
 * it loses them silently.
 *
 * Returned as a map keyed the way the form names its fields, so the same
 * function can drive the inline errors and the route's 400.
 */
export function validateDraft(d: DraftInput): Record<string, string> {
  const e: Record<string, string> = {}

  if (!d.post_kind) {
    e.post_kind = 'Pick what you are posting.'
    return e   // nothing below means anything without this
  }

  if (!d.total_bedrooms || d.total_bedrooms < 1) {
    e.total_bedrooms = 'How many bedrooms does the whole place have?'
  }

  if (isPartialPost(d.post_kind)) {
    if (!d.bedrooms_offered || d.bedrooms_offered < 1) {
      e.bedrooms_offered = 'How many of those bedrooms are you renting out?'
    } else if (d.total_bedrooms && d.bedrooms_offered > d.total_bedrooms) {
      e.bedrooms_offered =
        `You can't rent out ${d.bedrooms_offered} bedrooms of a ${d.total_bedrooms}-bedroom place.`
    }
  }

  if (!d.rent || d.rent < 1) {
    e.rent = isPartialPost(d.post_kind)
      ? 'What does one room cost per month?'
      : 'What does the place cost per month?'
  }

  if (hasFixedTerm(d.post_kind) && !d.term_end) {
    e.term_end = d.post_kind === 'sublease'
      ? 'When does the sublease end? A sublease with no end date gets no replies.'
      : 'When does the lease you are handing off end?'
  }

  // Both ends, or neither is much use. "Can I move in before my own lease
  // starts" and "am I out before the fall" are the two questions a student
  // asks of a sublease, and a post that answers only the second one gets the
  // first one in the DMs — or gets skipped. The end date has been required
  // here since this form shipped; the start date never was, which is why most
  // of the subleases in the database cannot say when they begin.
  if (hasFixedTerm(d.post_kind) && !d.available_from) {
    e.available_from = 'When can they move in? A sublease with no start date gets no replies.'
  }

  if (d.available_from && d.term_end && d.term_end <= d.available_from) {
    e.term_end = 'The end date has to come after the move-in date.'
  }

  // The listing publishes the moment this form is submitted, so the address
  // cannot stay optional the way it could when the end of the form was a
  // draft. Either answer satisfies it — the complex name is enough.
  if (!locationOf(d)) {
    e.address = 'Add the address, or the name of the complex.'
  }

  // The service area. HomeHive lists Tempe, Mesa and Scottsdale and nothing
  // else, so this is a gate and not a preference — a place outside them cannot
  // publish onto a page headed "near ASU".
  //
  // Asked of the city picker, with the typed location as a fallback: a line
  // pasted complete ("…, Tempe, AZ 85281") has already answered the question,
  // and making somebody tap a chip to repeat themselves is how a form loses
  // people at its last gate.
  if (!(d.city || serviceCityOf(d.address) || serviceCityOf(d.complex_name))) {
    e.city = `Pick the city. HomeHive lists ${SERVICE_AREA_LABEL} only.`
  }

  if (!d.first_name.trim()) e.first_name = 'We need a first name to put on the post.'
  if (!EMAIL_RE.test(d.email.trim())) e.email = 'Enter an email we can send your draft to.'

  return e
}

/** A blank form. Exported so the client and the verify script start from the same place. */
export const EMPTY_DRAFT: DraftInput = {
  post_kind: null,
  posted_as: 'student',
  place_type: null,
  total_bedrooms: null,
  bedrooms_offered: null,
  bathrooms: null,
  sqft: '',
  room_share: null,
  private_bathroom: null,
  furnished: null,
  roommates_staying: null,
  roommate_blurb: '',
  gender_preference: null,
  address: '',
  complex_name: '',
  city: null,
  commute_mode: null,
  commute_minutes: null,
  rent: null,
  rent_negotiable: false,
  utilities_included: false,
  utilities_estimate: null,
  security_deposit: null,
  concession: '',
  available_from: '',
  term_end: '',
  date_flexible: false,
  lease_length: null,
  title: '',
  description: '',
  reason: '',
  amenities: [],
  pets_allowed: null,
  landlord_approval: null,
  photo_count: 0,
  first_name: '',
  last_name: '',
  email: '',
  phone: '',
  preferred_contact: null,
  school: '',
}

// ── THE STEPS ────────────────────────────────────────────────────────────────

export const ALL_STEPS = ['kind', 'space', 'where', 'money', 'dates', 'details', 'you'] as const
export type StepId = (typeof ALL_STEPS)[number]

/**
 * The steps that will actually be shown, which is what the progress bar counts.
 *
 * Every kind sees all seven today. The function exists rather than the array
 * being used directly because the progress bar must stay honest the moment a
 * kind stops needing a step — a bar that counts a screen nobody will see is
 * the one piece of a multi-step form people notice is lying.
 */
export function stepsFor(_kind: PostKind | null): StepId[] {
  return [...ALL_STEPS]
}

export const STEP_TITLE: Record<StepId, string> = {
  kind: 'What are you putting up?',
  space: 'The place',
  where: 'Where is it?',
  money: 'Rent',
  dates: 'Dates',
  details: 'Anything else worth saying?',
  you: 'Who should renters reach?',
}

export const STEP_SUB: Record<StepId, string> = {
  kind: 'Pick the one that fits. You can say more on the next screens.',
  space: 'How big the place is, and how much of it is going.',
  where: 'A street address, or the name of the complex — one of the two.',
  money: 'What you are asking, and what it covers.',
  dates: 'When it is free, and how long for.',
  details: 'All optional. Skip it if none of it applies.',
  you: 'This is who renters reach, and the email your listing is tied to. It publishes as soon as you submit.',
}
