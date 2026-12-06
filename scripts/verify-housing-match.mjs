/**
 * Proves the housing-request matcher.
 *
 * Worth a script rather than a reading, because this engine runs at the single
 * highest-stakes moment on the public site — the instant a student presses
 * Submit on a five-step form — and both ways of getting it wrong are quiet.
 * Too generous and the results screen calls a shared room 40 minutes away a
 * match, which is the last time that student trusts the site. Too strict and
 * a student whose only problem is $40 of rent is told "nothing found", and
 * leaves. Neither failure throws, neither shows up in a build, and neither is
 * visible without inventory that happens to expose it.
 *
 * So the cases below are the ones a human would argue about: the listing just
 * over budget, the one just past the commute ceiling, the request that is not
 * about listings at all, and the answers a student gave that must never be
 * overridden by a high score elsewhere.
 *
 * Run: npm run verify:housing-match
 */

const { findMatches, commuteMinutes, monthlyCost, tagMatches, STRONG_SCORE, CLOSE_SCORE } =
  await import('../src/lib/housingMatch.ts')
const { summarizeRequest, formatBudget } = await import('../src/lib/housingRequests.ts')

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

/** A live listing, with only the columns the matcher reads. */
const listing = (over = {}) => ({
  id: over.slug ?? 'id',
  slug: 'a-place',
  name: 'A Place',
  description: '',
  price: 900,
  beds: 2,
  baths: 1,
  asu_distance: 1,
  rental_mode: 'whole_home',
  unit_type: 'apartment',
  listing_type: 'standard_rental',
  utilities_included: false,
  available_from: null,
  sublease_start_date: null,
  tags: [],
  images: [],
  rooms: [],
  ...over,
})

/** A request, with the matcher's defaults for anything unstated. */
const request = (over = {}) => ({
  request_type: 'whole_place',
  space_type: 'entire_place',
  budget_min: null,
  budget_max: null,
  budget_includes_utilities: null,
  move_in_from: null,
  move_in_flexible: false,
  move_out_by: null,
  lease_length: null,
  commute_mode: 'bike',
  max_commute_minutes: null,
  areas: [],
  occupants: 1,
  open_to_strangers: null,
  has_pets: false,
  parking: null,
  furnished: null,
  laundry: null,
  gender_preference: null,
  must_haves: [],
  ...over,
})

// ── COMMUTE: door to door, not point to point ────────────────────────────────
// The fixed term is the whole point. A 0.2-mile drive is not a 1-minute
// commute to anyone who has tried to park at ASU, and a matcher that says it
// is will rank a car-dependent listing above a walkable one.

check('walking a mile is 20 min', commuteMinutes(1, 'walk'), 20)
check('biking a mile is 8 min (6 + lock-up)', commuteMinutes(1, 'bike'), 8)
check('driving a mile is 9 min (3 + parking)', commuteMinutes(1, 'drive'), 9)
check('transit a mile is 18 min (10 + walk & wait)', commuteMinutes(1, 'transit'), 18)
check('"any" resolves to biking, not walking or driving', commuteMinutes(2, 'any'), commuteMinutes(2, 'bike'))
checkThat(
  'a next-door listing still carries the parking cost when driving',
  commuteMinutes(0.1, 'drive') >= 6,
  `${commuteMinutes(0.1, 'drive')} min`,
)
check('a nonsense distance does not produce NaN minutes', commuteMinutes(NaN, 'bike'), 2)

// ── BUDGET: the dimension students actually walk over ────────────────────────

{
  const r = request({ budget_min: 800, budget_max: 1000 })

  const inside = findMatches([listing({ price: 950 })], r)
  checkThat('inside the band is a strong match', inside.matches[0]?.tier === 'strong',
    `score ${inside.matches[0]?.score}`)
  checkThat('and says the price', inside.matches[0]?.reasons.some(x => x.includes('$950')), '')

  // $1,080 against a $1,000 ceiling: shown, labelled, not pretended about.
  const slightlyOver = findMatches([listing({ price: 1080 })], r)
  checkThat('8% over budget is still shown', slightlyOver.matches.length === 1, '')
  checkThat('…but never as a strong match', slightlyOver.matches[0]?.tier === 'close',
    `tier ${slightlyOver.matches[0]?.tier}, score ${slightlyOver.matches[0]?.score}`)
  checkThat('…and names the overage in dollars',
    slightlyOver.matches[0]?.misses.some(x => x.includes('$80') && x.includes('over')),
    JSON.stringify(slightlyOver.matches[0]?.misses))

  // Far over: dropped entirely. Showing this is how a form teaches a student
  // that it did not read their answers.
  const wayOver = findMatches([listing({ price: 1600 })], r)
  check('60% over budget is dropped, not "close"', wayOver.matches.length, 0)
  check('…and the empty state says nothing was close', wayOver.emptyReason, 'nothing_close')
}

checkThat(
  'a budget-less request does not rank the most expensive listing first',
  (() => {
    const { matches } = findMatches(
      [listing({ slug: 'dear', price: 2400 }), listing({ slug: 'cheap', price: 800 })],
      request(),
    )
    // Equal on every scored dimension, so the tiebreaker decides — and it is
    // in the student's favour.
    return matches[0]?.property.slug === 'cheap'
  })(),
  '',
)

// ── monthlyCost: which number the student actually pays ──────────────────────

{
  const byRoom = listing({
    rental_mode: 'by_room',
    price: 2400, // the whole-home figure, which nobody renting one room pays
    rooms: [
      { id: 'r1', property_id: 'p', name: 'A', price: 700, is_available: true, position: 0, images: [] },
      { id: 'r2', property_id: 'p', name: 'B', price: 650, is_available: false, position: 1, images: [] },
      { id: 'r3', property_id: 'p', name: 'C', price: 780, is_available: true, position: 2, images: [] },
    ],
  })

  check('a room-seeker is priced at the cheapest AVAILABLE room',
    monthlyCost(byRoom, request({ request_type: 'room', space_type: 'private_room' })), 700)
  check('a whole-place seeker is priced at the whole home',
    monthlyCost(byRoom, request({ request_type: 'whole_place', space_type: 'entire_place' })), 2400)

  // The trap: pricing a room-seeker at $2,400 would drop every by-room listing
  // in the portfolio out of every student budget on the site.
  const { matches } = findMatches([byRoom], request({
    request_type: 'room', space_type: 'private_room', budget_max: 800,
  }))
  checkThat('a $700 room is NOT dropped by an $800 budget because the home is $2,400',
    matches.length === 1, `matched ${matches.length}`)
}

// ── COMMUTE CEILING: scaled by the ceiling, not absolute ─────────────────────

{
  // 10 minutes over a 20-minute limit is a real compromise. 10 over a 45 is
  // noise. A flat penalty would score those identically.
  const tight = findMatches([listing({ asu_distance: 5 })], request({
    commute_mode: 'bike', max_commute_minutes: 20, budget_max: 1000,
  }))
  const loose = findMatches([listing({ asu_distance: 5 })], request({
    commute_mode: 'bike', max_commute_minutes: 28, budget_max: 1000,
  }))
  checkThat('the same listing scores better against a looser commute ceiling',
    (loose.matches[0]?.score ?? 0) > (tight.matches[0]?.score ?? 0),
    `loose ${loose.matches[0]?.score} vs tight ${tight.matches[0]?.score}`)

  const within = findMatches([listing({ asu_distance: 1 })], request({
    commute_mode: 'walk', max_commute_minutes: 25,
  }))
  checkThat('inside the ceiling reads as a reason, never a miss',
    within.matches[0]?.misses.every(x => !x.includes('over your limit')),
    JSON.stringify(within.matches[0]?.misses))
}

// ── THE ANSWERS THAT ARE NOT SCORES ──────────────────────────────────────────
// Two things a student says that a high score elsewhere must never override.

{
  // "I will not live with strangers" — a by-room listing is exactly that.
  const perfectButShared = listing({ price: 600, asu_distance: 0.3, rental_mode: 'by_room' })
  const strict = findMatches([perfectButShared], request({
    request_type: 'room', space_type: 'private_room',
    budget_max: 900, open_to_strangers: false,
  }))
  check('a cheap, close, by-room listing is dropped for someone who said no to strangers',
    strict.matches.length, 0)

  const open = findMatches([perfectButShared], request({
    request_type: 'room', space_type: 'private_room',
    budget_max: 900, open_to_strangers: true,
  }))
  checkThat('…and kept for someone who said yes', open.matches.length === 1, '')
}

{
  // Looking for a person, not a place. Listings are not an answer at any score.
  const r = request({ request_type: 'roommate', space_type: 'any' })
  const { matches, emptyReason } = findMatches([listing(), listing({ slug: 'b' })], r)
  check('a roommate request returns no listings', matches.length, 0)
  check('…and is named as such, so the page can send them to /roommates',
    emptyReason, 'roommate_request')
}

// ── EMPTY STATES: three different situations, three different answers ────────

check('no inventory at all is distinguished from nothing matching',
  findMatches([], request()).emptyReason, 'no_inventory')
check('a request with matches reports no empty reason',
  findMatches([listing()], request()).emptyReason, null)

// ── SPACE TYPE: a near-miss is named, not hidden ──────────────────────────────

{
  const wholeUnit = listing({ rental_mode: 'whole_home', unit_type: 'apartment', beds: 3 })
  const { matches } = findMatches([wholeUnit], request({
    request_type: 'room', space_type: 'private_room', budget_max: 1000,
  }))
  checkThat('a 3-bed whole unit is offered to a private-room seeker', matches.length === 1, '')
  checkThat('…with the trade-off spelled out',
    matches[0]?.misses.some(x => x.toLowerCase().includes('whole unit')),
    JSON.stringify(matches[0]?.misses))
}

// ── LISTING TYPE: a takeover request prefers a transfer ──────────────────────

{
  const r = request({ request_type: 'lease_takeover', space_type: 'any', budget_max: 1200 })
  const { matches } = findMatches([
    listing({ slug: 'standard', listing_type: 'standard_rental' }),
    listing({ slug: 'transfer', listing_type: 'lease_transfer' }),
    listing({ slug: 'sublease', listing_type: 'sublease' }),
  ], r)
  check('a lease-takeover request ranks the transfer first', matches[0]?.property.slug, 'transfer')
  checkThat('…the sublease second', matches[1]?.property.slug === 'sublease',
    matches.map(m => m.property.slug).join(' > '))
}

// ── CAPACITY: only when they are renting the whole thing ─────────────────────

{
  const oneBed = listing({ beds: 1, price: 900 })
  const group = findMatches([oneBed], request({
    request_type: 'whole_place', space_type: 'entire_place', occupants: 4, budget_max: 1200,
  }))
  checkThat('a 1-bed is not offered to a group of four as a strong match',
    (group.matches[0]?.tier ?? 'close') === 'close',
    `tier ${group.matches[0]?.tier}, score ${group.matches[0]?.score}`)

  // The same listing, for one person renting a room: bed count is irrelevant.
  const solo = findMatches([oneBed], request({
    request_type: 'room', space_type: 'any', occupants: 1, budget_max: 1200,
  }))
  checkThat('…and bed count is not held against a single room-seeker',
    solo.matches[0]?.misses.every(x => !x.includes('bed')),
    JSON.stringify(solo.matches[0]?.misses))
}

// ── TIMING: flexibility widens the window, it does not remove it ─────────────

{
  const future = listing({ available_from: '2027-03-01', price: 900 })
  const r = { move_in_from: '2027-01-01', budget_max: 1000 }

  const firm = findMatches([future], request({ ...r, move_in_flexible: false }))
  const flex = findMatches([future], request({ ...r, move_in_flexible: true }))
  checkThat('a flexible move-in scores a later listing higher',
    (flex.matches[0]?.score ?? 0) > (firm.matches[0]?.score ?? 0),
    `flex ${flex.matches[0]?.score} vs firm ${firm.matches[0]?.score}`)

  const earlier = findMatches([listing({ available_from: '2026-11-01', price: 900 })],
    request({ ...r, move_in_flexible: false }))
  checkThat('available before they need it is simply available',
    earlier.matches[0]?.reasons.some(x => x.startsWith('Available')),
    JSON.stringify(earlier.matches[0]?.reasons))
}

// ── TAGS: landlord free text, matched loosely ────────────────────────────────

checkThat('"In-unit laundry" is satisfied by a "Washer/dryer in unit" tag',
  tagMatches('In-unit laundry', listing({ tags: ['Washer/dryer in unit'] })), '')
checkThat('"Utilities included" is satisfied by the column, with no tag at all',
  tagMatches('Utilities included', listing({ utilities_included: true })), '')
checkThat('"Furnished" is NOT satisfied by the word "Unfurnished"',
  !tagMatches('Furnished', listing({ tags: ['Unfurnished'] })), '')
checkThat('a chip nothing carries simply does not match',
  !tagMatches('Pool', listing({ tags: ['Dishwasher'] })), '')

{
  // The amenity bonus is additive, so asking for must-haves can only help a
  // listing that has them — it must never push a fitting listing below the
  // cutoff for lacking a dishwasher.
  const bare = listing({ price: 900, tags: [] })
  const without = findMatches([bare], request({ budget_max: 1000 }))
  const withChips = findMatches([bare], request({ budget_max: 1000, must_haves: ['Pool', 'Gym'] }))
  checkThat('asking for must-haves never drops a listing that otherwise fits',
    withChips.matches.length === without.matches.length,
    `${withChips.matches.length} vs ${without.matches.length}`)
  checkThat('…and the gap is named rather than silent',
    withChips.matches[0]?.misses.some(x => x.includes('must-haves')),
    JSON.stringify(withChips.matches[0]?.misses))
}

// ── ORDERING AND LIMITS ──────────────────────────────────────────────────────

{
  const many = Array.from({ length: 20 }, (_, i) =>
    listing({ slug: `p${i}`, price: 700 + i * 10, asu_distance: 0.5 }))
  const { matches } = findMatches(many, request({ budget_max: 1200 }), 6)
  check('the limit is honoured', matches.length, 6)
  checkThat('scores come back in descending order',
    matches.every((m, i) => i === 0 || matches[i - 1].score >= m.score),
    matches.map(m => m.score).join(' '))
  checkThat('every returned match is at or above the display cutoff',
    matches.every(m => m.score >= CLOSE_SCORE), '')
  checkThat('a "strong" tier always means a score at or above the strong cutoff',
    matches.every(m => m.tier !== 'strong' || m.score >= STRONG_SCORE), '')
}

// ── THE SUMMARY LINE (admin list, both email subjects) ───────────────────────

check('a budget with no ceiling reads as open-ended', formatBudget(1700, null), '$1,700+')
check('a budget with no floor reads as a ceiling', formatBudget(0, 600), 'Under $600')
check('no budget at all is an em dash, not "$0"', formatBudget(null, null), '—')

checkThat('the summary names what, where, how much and when',
  (() => {
    const s = summarizeRequest(request({
      request_type: 'room', space_type: 'private_room',
      budget_min: 600, budget_max: 800,
      commute_mode: 'bike', max_commute_minutes: 15,
      move_in_from: '2027-08-15', occupants: 1,
    }))
    return s.startsWith('Private room') &&
      s.includes('15 min biking') &&
      s.includes('$600 – $800/mo') &&
      s.includes('Aug 15, 2027')
  })(),
  summarizeRequest(request({
    request_type: 'room', space_type: 'private_room',
    budget_min: 600, budget_max: 800,
    commute_mode: 'bike', max_commute_minutes: 15,
    move_in_from: '2027-08-15',
  })),
)

// A date column rendered a day early is this codebase's recurring bug, and the
// summary line is read by an admin deciding who to call.
checkThat('a move-in date is not shifted a day by the reader\'s timezone',
  summarizeRequest(request({ move_in_from: '2027-01-01' })).includes('Jan 1, 2027'),
  summarizeRequest(request({ move_in_from: '2027-01-01' })))

// ── REPORT ────────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ✓ ${line.split(' — ')[0]}`)
if (fail.length) {
  console.error(`\n✗ ${fail.length} of ${pass.length + fail.length} checks failed:\n`)
  for (const line of fail) console.error(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n✓ the housing matcher holds — ${pass.length} checks`)
