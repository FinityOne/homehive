/**
 * Proves the draft → listing mapping.
 *
 * Worth a script rather than a reading, because this mapping runs once per
 * listing at the one moment nobody is watching — a logged-out form submission
 * turning into a `properties` row — and every way of getting it wrong is
 * quiet. A single-room sublease stored as a one-bedroom home does not throw,
 * does not fail a build, and looks completely normal in the admin table. It is
 * only wrong on the public card, which is the only place it matters.
 *
 * The specific failure these cases exist to prevent is the one the old landlord
 * wizard shipped: it asked a sublease poster "rooms you're subleasing" and
 * never asked how big the place was, so `beds` defaulted to 1 for every
 * single-room sublease on the platform. The two numbers below — the whole place
 * and the part of it being rented — are separate questions with separate
 * columns, and the cases assert that they stay that way.
 *
 * The second failure is price. `properties.price` is what the public card
 * prints, and the same $650 means "a room" or "a whole house" depending on
 * `rental_mode` alone. Getting that boolean wrong misprices a listing by a
 * factor of four without changing a single digit.
 *
 * Run: npm run verify:drafts
 */

const {
  draftToPropertyInput, rentalModeFor, listingTypeFor, milesFromCommute,
  validateDraft, summarizeDraft, suggestTitle, EMPTY_DRAFT, locationOf,
  isPartialPost, isTenantPost, hasFixedTerm, stepsFor,
  POST_KINDS, AMENITY_CHIPS,
} = await import('../src/lib/listingDrafts.ts')

const pass = []
const fail = []

const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const checkThat = (name, ok, detail = '') => {
  ;(ok ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}

// ── FIXTURES ──────────────────────────────────────────────────────────────────

/** A draft row, with only the columns the mapping reads. */
const draft = (over = {}) => ({
  post_kind: 'sublease',
  place_type: 'apartment',
  total_bedrooms: 4,
  bedrooms_offered: 1,
  bathrooms: 2,
  sqft: '',
  rent: 650,
  security_deposit: null,
  utilities_included: true,
  available_from: '2027-01-05',
  term_end: '2027-08-01',
  asu_distance: 1.3,
  roommates_staying: 3,
  title: 'Sublease: room in a 4bd apartment',
  address: '123 E Apache Blvd, Tempe',
  complex_name: null,
  description: 'Corner room.',
  ...over,
})

// ── THE TWO BEDROOM NUMBERS ───────────────────────────────────────────────────

{
  const p = draftToPropertyInput(draft())
  check('single-room sublease: beds is the WHOLE place', p.beds, 4)
  check('single-room sublease: available is the part for rent', p.available, 1)
  check('single-room sublease: total_rooms is the whole place', p.total_rooms, 4)
  // The bug this file exists for. `beds: 1` here is the old wizard's output.
  checkThat('single-room sublease does NOT collapse to a 1-bedroom', p.beds !== 1,
    `beds=${p.beds}`)
}

{
  // A whole-place post offers all of it, and the two numbers agree.
  const p = draftToPropertyInput(draft({ post_kind: 'whole_place', bedrooms_offered: 4 }))
  check('whole place: beds', p.beds, 4)
  check('whole place: available', p.available, 4)
}

{
  // Two of four rooms, which is the by-room landlord's common case.
  const p = draftToPropertyInput(draft({ post_kind: 'rooms_i_rent_out', bedrooms_offered: 2 }))
  check('two of four rooms: beds', p.beds, 4)
  check('two of four rooms: available', p.available, 2)
}

{
  // Offering more rooms than exist is a typo, not a listing. Capped, never
  // printed: "5 of 4 bedrooms available" reads as a scam.
  const p = draftToPropertyInput(draft({ bedrooms_offered: 9, total_bedrooms: 4 }))
  check('offered above total is capped at the size of the place', p.available, 4)
}

{
  // Nothing answered: both default to 1, never 0. A zero-bedroom listing
  // filters as studio-or-broken on every public surface.
  const p = draftToPropertyInput(draft({ total_bedrooms: null, bedrooms_offered: null }))
  check('unanswered beds defaults to 1, not 0', p.beds, 1)
  check('unanswered available defaults to 1, not 0', p.available, 1)
  check('unanswered total_rooms defaults to 1, not 0', p.total_rooms, 1)
}

// ── PRICE: PER ROOM OR WHOLE HOME ─────────────────────────────────────────────

check('room in my place is priced by room',
  rentalModeFor('room_in_my_place', 4, 1), 'by_room')
check('rooms I rent out is priced by room',
  rentalModeFor('rooms_i_rent_out', 5, 3), 'by_room')
check('whole place is priced whole-home',
  rentalModeFor('whole_place', 3, 3), 'whole_home')
// Taking over a lease means taking over all of it, even though a tenant posts it.
check('lease takeover is whole-home even from a tenant',
  rentalModeFor('lease_takeover', 4, 4), 'whole_home')
check('sublease of one room is by_room',
  rentalModeFor('sublease', 4, 1), 'by_room')
check('sublease of the whole unit is whole_home',
  rentalModeFor('sublease', 2, 2), 'whole_home')
// Unanswered counts must not silently turn a room into a house.
check('sublease with unknown counts stays by_room',
  rentalModeFor('sublease', null, null), 'by_room')

{
  const p = draftToPropertyInput(draft())
  check('a room sublease carries the ROOM price', p.price, 650)
  check('a room sublease is by_room', p.rental_mode, 'by_room')
}

// ── LISTING TYPE ──────────────────────────────────────────────────────────────

check('sublease maps to sublease', listingTypeFor('sublease'), 'sublease')
check('lease takeover maps to lease_transfer', listingTypeFor('lease_takeover'), 'lease_transfer')
check('my room maps to standard_rental', listingTypeFor('room_in_my_place'), 'standard_rental')
check('rooms I own maps to standard_rental', listingTypeFor('rooms_i_rent_out'), 'standard_rental')
check('whole place maps to standard_rental', listingTypeFor('whole_place'), 'standard_rental')

// ── roommates_count IS PEOPLE, NOT ROOMS ──────────────────────────────────────
// The old wizard wrote "rooms you're subleasing" into this column, which is a
// different quantity with the same shape — the kind of mistake nothing catches.

{
  const p = draftToPropertyInput(draft({ roommates_staying: 3, bedrooms_offered: 1 }))
  check('roommates_count is the people staying', p.roommates_count, 3)
  checkThat('roommates_count is not the rooms offered',
    p.roommates_count !== p.available, `${p.roommates_count} vs ${p.available}`)
}

// ── SUBLEASE END DATE ─────────────────────────────────────────────────────────

{
  const p = draftToPropertyInput(draft())
  check('a sublease carries its end date', p.lease_end_date, '2027-08-01')
}
{
  // A standard rental has no term end to carry, even if the draft holds one.
  const p = draftToPropertyInput(draft({ post_kind: 'whole_place', bedrooms_offered: 4 }))
  check('a standard rental carries no lease end date', p.lease_end_date, null)
}

// ── COMMUTE → MILES ───────────────────────────────────────────────────────────
// Must stay the inverse of housingMatch.commuteMinutes(), or a poster who said
// "15 minutes by bike" gets a listing the matcher tells students is 18 minutes
// away — and the number the student compares is not the number they typed.

{
  const { commuteMinutes } = await import('../src/lib/housingMatch.ts')
  for (const [mode, minutes] of [['walk', 20], ['bike', 14], ['transit', 28], ['drive', 15]]) {
    const miles = milesFromCommute(mode, minutes)
    const back = commuteMinutes(miles, mode)
    checkThat(`${minutes} min by ${mode} round-trips through miles (±1 min)`,
      Math.abs(back - minutes) <= 1, `${minutes} → ${miles} mi → ${back} min`)
  }
  // Fixed overhead is subtracted first, and a commute shorter than its own
  // overhead floors at zero rather than going negative.
  check('5 min bike is half a mile, not 0.8', milesFromCommute('bike', 5), 0.5)
  check('a commute inside its own overhead floors at 0', milesFromCommute('drive', 4), 0)
  check('a nonsense commute is 0 miles', milesFromCommute('walk', 0), 0)
}

// ── VALIDATION ────────────────────────────────────────────────────────────────

const filled = (over = {}) => ({
  ...EMPTY_DRAFT,
  post_kind: 'sublease',
  total_bedrooms: 4,
  bedrooms_offered: 1,
  rent: 650,
  // Both ends of the term: a sublease is required to say when it starts as
  // well as when it ends.
  available_from: '2027-01-05',
  term_end: '2027-08-01',
  // Required since the form publishes on submit: a listing has to be
  // somewhere. Either this or `complex_name`.
  address: '123 E Apache Blvd, Tempe',
  first_name: 'Maya',
  email: 'maya@asu.edu',
  ...over,
})

check('a complete sublease validates', Object.keys(validateDraft(filled())), [])

checkThat('no kind blocks everything else',
  Object.keys(validateDraft({ ...EMPTY_DRAFT })).length === 1,
  JSON.stringify(Object.keys(validateDraft({ ...EMPTY_DRAFT }))))

checkThat('a missing whole-place bedroom count is an error',
  'total_bedrooms' in validateDraft(filled({ total_bedrooms: null })))

checkThat('a partial post must say how many rooms are going',
  'bedrooms_offered' in validateDraft(filled({ bedrooms_offered: null })))

checkThat('a whole-place post need not answer bedrooms_offered',
  !('bedrooms_offered' in validateDraft(filled({ post_kind: 'whole_place', bedrooms_offered: null }))))

checkThat('offering more rooms than exist is an error, not a silent cap in the form',
  'bedrooms_offered' in validateDraft(filled({ total_bedrooms: 2, bedrooms_offered: 4 })))

checkThat('a sublease with no end date is rejected',
  'term_end' in validateDraft(filled({ term_end: '' })))

checkThat('a standard rental with no end date is fine',
  !('term_end' in validateDraft(filled({ post_kind: 'whole_place', term_end: '' }))))

// Both ends of the term, not just the far one. "Can I move in before my own
// lease starts" is the other half of what a student asks a sublease, and the
// form only ever required the answer to the second half.
checkThat('a sublease with no move-in date is rejected',
  'available_from' in validateDraft(filled({ available_from: '' })))

checkThat('a whole-place post with no move-in date is fine',
  !('available_from' in validateDraft(filled({ post_kind: 'whole_place', available_from: '' }))))

checkThat('a term that ends before it starts is rejected',
  'term_end' in validateDraft(filled({ available_from: '2027-08-01', term_end: '2027-01-05' })))

checkThat('no rent is an error', 'rent' in validateDraft(filled({ rent: null })))
checkThat('no name is an error', 'first_name' in validateDraft(filled({ first_name: '  ' })))
checkThat('a bad email is an error', 'email' in validateDraft(filled({ email: 'maya@asu' })))

// Everything else must advance freely. A Continue button greyed out over an
// optional question is the most common way a form like this loses people.
const optionalsBlank = validateDraft(filled({
  post_kind: 'whole_place',
  place_type: null, bathrooms: null, furnished: null, room_share: null,
  complex_name: '', commute_mode: null, commute_minutes: null,
  available_from: '', term_end: '', lease_length: null, title: '', description: '',
  amenities: [], pets_allowed: null, landlord_approval: null, phone: '',
  preferred_contact: null, school: '', photo_count: 0,
}))
check('every optional answer may be blank', Object.keys(optionalsBlank), [])

// ── WHERE IT IS ───────────────────────────────────────────────────────────────
// The form publishes on submit (Dec 2026), so the location stopped being
// optional: a live listing with nowhere on it is not something a student can
// act on, and it was the one answer that could otherwise hold a submission
// back from going live. Either field satisfies it — a complex name is a place
// students recognise and `resolveListingGeo` puts a pin on.

checkThat('no address and no complex is an error',
  'address' in validateDraft(filled({ address: '', complex_name: '' })))
checkThat('a complex name alone is enough',
  !('address' in validateDraft(filled({ address: '', complex_name: 'Vista del Sol' }))))
checkThat('a street address alone is enough',
  !('address' in validateDraft(filled({ address: '123 E Apache Blvd', complex_name: '' }))))
checkThat('whitespace is not a location',
  'address' in validateDraft(filled({ address: '   ', complex_name: ' ' })))

check('locationOf prefers the street address',
  locationOf({ address: '123 E Apache Blvd', complex_name: 'Vista del Sol' }),
  '123 E Apache Blvd')
check('locationOf falls back to the complex',
  locationOf({ address: '  ', complex_name: 'Vista del Sol' }), 'Vista del Sol')
check('locationOf on nothing is empty', locationOf({}), '')

// ── KIND PREDICATES ───────────────────────────────────────────────────────────

check('partial kinds', POST_KINDS.map(o => o.value).filter(isPartialPost),
  ['sublease', 'room_in_my_place', 'rooms_i_rent_out'])
check('tenant kinds', POST_KINDS.map(o => o.value).filter(isTenantPost),
  ['sublease', 'lease_takeover', 'room_in_my_place'])
check('fixed-term kinds', POST_KINDS.map(o => o.value).filter(hasFixedTerm),
  ['sublease', 'lease_takeover'])

// The progress bar counts these, so an empty or duplicated list is a bar that
// lies about where the end is.
for (const kind of POST_KINDS.map(o => o.value)) {
  const steps = stepsFor(kind)
  checkThat(`steps for ${kind} are a non-empty unique list`,
    steps.length > 0 && new Set(steps).size === steps.length, steps.join(','))
}

// ── SUMMARIES ─────────────────────────────────────────────────────────────────

check('a part-of-a-place summary names both numbers',
  summarizeDraft({
    post_kind: 'sublease', total_bedrooms: 4, bedrooms_offered: 1, bathrooms: 2,
    room_share: 'private_room', rent: 650, rent_negotiable: true,
    utilities_included: true, commute_mode: 'bike', commute_minutes: 10,
  }),
  '1 of 4 bd · 2 ba · private room · $650/mo or best offer · utilities included · 10 min bike to campus')

check('a whole-place summary names one number',
  summarizeDraft({
    post_kind: 'whole_place', total_bedrooms: 3, bedrooms_offered: 3, bathrooms: 2.5,
    room_share: null, rent: 2400,
  }),
  '3 bd · 2.5 ba · $2,400/mo')

check('an empty summary is empty, not a row of dashes',
  summarizeDraft({
    post_kind: null, total_bedrooms: null, bedrooms_offered: null,
    bathrooms: null, room_share: null, rent: null,
  }), '')

check('a title is generated for a room sublease',
  suggestTitle({ post_kind: 'sublease', place_type: 'apartment', total_bedrooms: 4, bedrooms_offered: 1 }),
  'Sublease: room in a 4bd apartment')
check('a title is generated for a whole-place post',
  suggestTitle({ post_kind: 'whole_place', place_type: 'room_in_house', total_bedrooms: 3, bedrooms_offered: 3 }),
  '3bd house')
check('a complex name is used when there is one',
  suggestTitle({ post_kind: 'lease_takeover', place_type: 'apartment', total_bedrooms: 2, bedrooms_offered: 2, complex_name: 'The Vue' }),
  'Lease takeover: 2bd apartment at The Vue')

// ── AMENITY CHIPS LINE UP WITH THE DEMAND SIDE ────────────────────────────────
// A tag the matcher has never heard of is a tag nothing ever matches, which
// makes the two halves of the marketplace quietly fail to meet.

{
  const { MUST_HAVE_CHIPS } = await import('../src/lib/housingRequests.ts')
  const supply = new Set(AMENITY_CHIPS)
  const missing = MUST_HAVE_CHIPS.filter(c => !supply.has(c))
  check('every amenity a student can ask for is one a poster can offer', missing, [])
}

// ── REPORT ────────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
for (const line of fail) console.log(`  FAIL ${line}`)
console.log(`\n${pass.length} passed, ${fail.length} failed`)
process.exit(fail.length === 0 ? 0 : 1)
