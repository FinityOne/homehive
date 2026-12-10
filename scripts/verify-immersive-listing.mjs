// Guards the immersive listing script — the thing a browser test cannot check
// cheaply and a reader would never report, because a missing photo or a
// fabricated figure looks exactly like a listing that simply says less.
//
//   npm run verify:immersive
//
// Every assertion here is a rule stated in src/lib/immersiveListing.ts.

import {
  APPROACH_UNITS,
  availabilityLine,
  beatProgress,
  buildImmersiveScript,
  photoOpacity,
  photoProgress,
} from '../src/lib/immersiveListing.ts'

let failures = 0
function check(name, fn) {
  try {
    fn()
    console.log(`  ✓ ${name}`)
  } catch (err) {
    failures++
    console.log(`  ✗ ${name}\n      ${err.message}`)
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

/** A property row with just enough on it to be a listing. */
function home(over = {}) {
  return {
    id: 'p1',
    slug: 'delrio-house',
    name: 'ASU Student Castle w/ Backyard',
    address: '110 W Del Rio Dr, Tempe, AZ 85282',
    description: 'Five bedrooms, a backyard, and a ten-minute bus ride to campus.',
    price: 599,
    total_rooms: 5,
    available: 5,
    beds: 5,
    baths: 2,
    sqft: '2,500',
    asu_distance: 1.1,
    lat: 33.3986,
    lng: -111.9441,
    listing_type: 'standard_rental',
    rental_mode: 'by_room',
    listing_status: 'active',
    utilities_included: false,
    security_deposit: 599,
    available_from: null,
    sublease_start_date: null,
    sublease_end_date: null,
    rented_until: null,
    tags: ['In-unit laundry', 'Parking'],
    images: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'],
    nearby: [{ place: 'ASU Tempe', travel_time: '10 min bus' }],
    asu_reasons: ['Walk to the Orbit stop'],
    rooms: [
      { id: 'r1', property_id: 'p1', name: 'Room 1', price: 599, is_available: true, position: 0, images: [] },
      { id: 'r2', property_id: 'p1', name: 'Room 2', price: 650, is_available: false, position: 1, images: [] },
    ],
    ...over,
  }
}

const faqs = [
  { id: 'f1', property_id: 'p1', question: 'Is parking included?', answer: 'Two spots in the driveway.', category: 'Amenities', position: 0 },
  { id: 'f2', property_id: 'p1', question: 'Are pets allowed?', answer: 'Cats, yes.', category: 'Pets', position: 1 },
  { id: 'f3', property_id: 'p1', question: 'Who pays utilities?', answer: 'Split between rooms.', category: 'Costs & Utilities', position: 2 },
  { id: 'f4', property_id: 'p1', question: 'When can I tour?', answer: 'Most afternoons.', category: 'Tours & Move-in', position: 3 },
]

console.log('\nimmersive listing script\n')

// ── The map act ──────────────────────────────────────────────────────────────

check('a located listing opens on the map, pinned at its own coordinates', () => {
  const s = buildImmersiveScript(home(), faqs)
  assert(s.approach !== null, 'no map act for a listing that has coordinates')
  assert(s.approach.lat === 33.3986 && s.approach.lng === -111.9441, 'map act pinned somewhere else')
  assert(s.approach.start === 0, 'the map act is not the opening')
  assert(s.approach.zoomTo > s.approach.zoomFrom, 'the descent does not zoom in')
})

check('an unlocated listing gets NO map act — never a pin at 0,0', () => {
  for (const unset of [{ lat: 0, lng: 0 }, { lat: 0, lng: -111.9 }, { lat: 33.4, lng: 0 }]) {
    const s = buildImmersiveScript(home(unset), faqs)
    assert(s.approach === null, `map act built for lat=${unset.lat} lng=${unset.lng}`)
    assert(s.beats[0].start === 0, 'the first photo does not start the scroll')
  }
})

check('the map act is longer than one beat', () => {
  const s = buildImmersiveScript(home(), faqs)
  const beat = s.beats[0].end - s.beats[0].start
  assert(s.approach.end > beat * 1.5, 'the descent is as quick as a photo beat')
  assert(APPROACH_UNITS > 1, 'APPROACH_UNITS no longer buys the descent extra scroll')
})

// ── Photos ───────────────────────────────────────────────────────────────────

check('every photo appears exactly once, in the listing order', () => {
  const imgs = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg']
  const s = buildImmersiveScript(home({ images: imgs }), faqs)
  const flown = s.beats.filter(b => b.photo).map(b => b.photo.url)
  assert(flown.length === imgs.length, `${imgs.length} photos in, ${flown.length} shown`)
  imgs.forEach((url, i) => assert(flown[i] === url, `photo ${i} is ${flown[i]}, expected ${url}`))
  assert(s.photoCount === imgs.length, 'photoCount disagrees with the beats')
})

check('blank image urls are dropped, not flown as empty frames', () => {
  const s = buildImmersiveScript(home({ images: ['a.jpg', '', 'b.jpg'] }), faqs)
  assert(s.photoCount === 2, `expected 2 photos, got ${s.photoCount}`)
})

check('a listing with no photos still has beats for its facts', () => {
  const s = buildImmersiveScript(home({ images: [] }), faqs)
  assert(s.photoCount === 0, 'photos appeared out of nowhere')
  assert(s.beats.length > 0, 'a photo-less listing has nothing to scroll')
  assert(s.beats.every(b => b.panel !== null), 'a beat with neither photo nor panel is a dead frame')
})

// ── Windows ──────────────────────────────────────────────────────────────────

check('beat windows are ordered, contiguous and cover the whole stage', () => {
  const s = buildImmersiveScript(home({ images: ['a', 'b', 'c'] }), faqs)
  let cursor = s.approach ? s.approach.end : 0
  assert(Math.abs(s.beats[0].start - cursor) < 1e-9, 'a gap between the map act and the first beat')
  for (const b of s.beats) {
    assert(b.end > b.start, `beat ${b.id} has no width`)
    assert(Math.abs(b.start - cursor) < 1e-9, `beat ${b.id} does not start where the last one ended`)
    cursor = b.end
  }
  assert(Math.abs(cursor - 1) < 1e-9, `the beats end at ${cursor}, not 1`)
})

check('beatProgress is 0 before a beat, 1 after it, and rises inside it', () => {
  const s = buildImmersiveScript(home(), faqs)
  const b = s.beats[1]
  assert(beatProgress(b, b.start - 0.01) === 0, 'a beat is already moving before its window')
  assert(beatProgress(b, b.end + 0.01) === 1, 'a beat is still moving after its window')
  const mid = beatProgress(b, (b.start + b.end) / 2)
  assert(mid > 0.4 && mid < 0.6, `mid-beat progress reads ${mid}`)
})

check('the photo flight never dims — the fades sum to one photo', () => {
  // The two fades that meet at a beat edge share that edge, so one's rise is
  // the other's fall. Without that, every photo change was a dip to black.
  const s = buildImmersiveScript(home({ images: ['a', 'b', 'c', 'd', 'e'] }), faqs)
  const ext = (s.beats[0].end - s.beats[0].start) * 0.25
  for (let p = s.beats[0].start + ext; p <= 1.00001; p += 0.002) {
    const at = Math.min(p, 1)
    const lit = s.beats.map(b => photoOpacity(b, at))
    const best = Math.max(...lit)
    const total = lit.reduce((a, b) => a + b, 0)
    assert(best > 0.45, `at progress ${at.toFixed(3)} the brightest photo is only ${best.toFixed(3)}`)
    assert(total > 0.995, `at progress ${at.toFixed(3)} the stage holds ${total.toFixed(3)} of a photo`)
  }
})

check('each photo gets the middle of its beat to itself', () => {
  // A crossfade on every frame would mean the page never settles; the overlap
  // is a quarter of a beat each side, so half of every beat is one photo alone.
  const s = buildImmersiveScript(home({ images: ['a', 'b', 'c'] }), faqs)
  const b = s.beats[1]
  const ext = (b.end - b.start) * 0.25
  for (const at of [b.start + ext, (b.start + b.end) / 2, b.end - ext]) {
    assert(photoOpacity(b, at) > 0.99, `its own beat dims to ${photoOpacity(b, at).toFixed(3)}`)
  }
  const others = s.beats.filter(x => x !== b).map(x => photoOpacity(x, (b.start + b.end) / 2))
  assert(Math.max(...others) < 0.01, 'another photo is still lit mid-beat')
})

check('photos cross rather than cut — two are lit at a boundary', () => {
  const s = buildImmersiveScript(home({ images: ['a', 'b', 'c'] }), faqs)
  const edge = s.beats[0].end
  const lit = s.beats.filter(b => photoOpacity(b, edge) > 0.05).length
  assert(lit === 2, `${lit} photos lit at a beat boundary, expected the pair to cross`)
})

check('panels are spread across the flight, not dealt onto the front', () => {
  const s = buildImmersiveScript(home({ images: Array.from({ length: 20 }, (_, i) => `p${i}.jpg`) }), faqs)
  const withPanels = s.beats.map((b, i) => (b.panel ? i : -1)).filter(i => i >= 0)
  assert(withPanels.length >= 8, `only ${withPanels.length} panels built`)
  assert(withPanels[0] === 0, 'the first beat has no facts beside it')
  assert(
    withPanels[withPanels.length - 1] >= s.beats.length - 2,
    `the last panel is on beat ${withPanels[withPanels.length - 1]} of ${s.beats.length} — the back half is wordless`,
  )
  // No two panels on one beat, and no two adjacent when there is room to spread.
  const gaps = withPanels.slice(1).map((v, i) => v - withPanels[i])
  assert(new Set(withPanels).size === withPanels.length, 'two panels landed on one beat')
  assert(Math.min(...gaps) >= 2, `panels bunched: smallest gap is ${Math.min(...gaps)} beats`)
})

check('every panel survives when there are fewer photos than panels', () => {
  const s = buildImmersiveScript(home({ images: ['only.jpg'] }), faqs)
  const panels = s.beats.filter(b => b.panel).length
  assert(panels >= 8, `${panels} panels survived a one-photo listing`)
  assert(s.photoCount === 1, 'the single photo went missing')
  // …and that one photo stays up while the rest of the facts read beside it,
  // instead of the reader scrolling panels over an empty stage.
  assert(s.beats[0].photoEnd >= 1, `the only photo leaves at ${s.beats[0].photoEnd}`)
  const ext = (s.beats[0].end - s.beats[0].start) * 0.25
  for (let p = s.beats[0].start + ext; p <= 1; p += 0.01) {
    const lit = Math.max(...s.beats.map(b => photoOpacity(b, p)))
    assert(lit > 0.45, `at progress ${p.toFixed(2)} a panel floats over nothing (${lit.toFixed(2)})`)
  }
})

check('the stage is tall enough to scroll through', () => {
  const s = buildImmersiveScript(home(), faqs)
  assert(s.stageVh > 100 * s.beats.length * 0.4, 'the stage is too short for its beats')
})

// ── Nothing invented ─────────────────────────────────────────────────────────

check('absent fields produce no line at all — never a 0, never a dash', () => {
  const s = buildImmersiveScript(
    home({ sqft: '   ', asu_distance: null, description: '  ', tags: [], asu_reasons: [], nearby: [] }),
    [],
  )
  const panels = s.beats.map(b => b.panel).filter(Boolean)
  const labels = panels.flatMap(p => (p.kind === 'facts' || p.kind === 'pricing' ? p.rows ?? p.facts : []).map(f => f.label))
  assert(!labels.includes('Square feet'), 'a blank sqft became a line')
  assert(!labels.includes('To ASU Tempe'), 'a null distance became a line')
  assert(!panels.some(p => p.kind === 'prose'), 'a blank description became a paragraph')
  assert(!panels.some(p => p.kind === 'list'), 'an empty tag list became a panel')
  assert(!panels.some(p => p.kind === 'nearby'), 'an empty nearby list became a panel')
  assert(!panels.some(p => p.kind === 'faq'), 'no FAQs became an FAQ panel')
  const values = panels.flatMap(p => (p.kind === 'facts' ? p.facts : p.kind === 'pricing' ? p.rows : []).map(f => f.value))
  assert(!values.some(v => v === '—' || v === '0' || v === '0 mi'), `placeholder value shown: ${values.join(', ')}`)
})

check('an unknown deposit is asked for, not guessed, and kills the total', () => {
  const s = buildImmersiveScript(home({ security_deposit: null }), faqs)
  const pricing = s.beats.map(b => b.panel).find(p => p?.kind === 'pricing')
  const dep = pricing.rows.find(r => r.label === 'Security deposit')
  assert(dep.value === 'Ask the landlord', `deposit reads "${dep.value}"`)
  assert(pricing.total === null, 'a move-in total was computed from an unknown deposit')
})

check('a known deposit adds up to a total the reader can check', () => {
  const s = buildImmersiveScript(home({ price: 599, security_deposit: 599 }), faqs)
  const pricing = s.beats.map(b => b.panel).find(p => p?.kind === 'pricing')
  assert(pricing.total.value === '$1,198', `total reads ${pricing.total.value}`)
})

check('the FAQ panel links out rather than quietly dropping questions', () => {
  const s = buildImmersiveScript(home(), faqs)
  const faq = s.beats.map(b => b.panel).find(p => p?.kind === 'faq')
  assert(faq.items.length < faqs.length, 'every FAQ was inlined into the flight')
  assert(faq.moreHref === '/homes/delrio-house/faq', `moreHref is ${faq.moreHref}`)
  const s2 = buildImmersiveScript(home(), faqs.slice(0, 2))
  const faq2 = s2.beats.map(b => b.panel).find(p => p?.kind === 'faq')
  assert(faq2.moreHref === null, 'offered "all questions" when all of them were shown')
})

check('rooms carry their own price and state, and nothing else', () => {
  const s = buildImmersiveScript(home(), faqs)
  const rooms = s.beats.map(b => b.panel).find(p => p?.kind === 'rooms')
  assert(rooms.rooms.length === 2, 'rooms went missing')
  assert(rooms.rooms[0].price === 599 && rooms.rooms[0].available === true, 'room 1 misreported')
  assert(rooms.rooms[1].available === false, 'a filled room reads as open')
})

check('a whole-home listing gets no room picker', () => {
  const s = buildImmersiveScript(home({ rental_mode: 'whole_home' }), faqs)
  assert(!s.beats.some(b => b.panel?.kind === 'rooms'), 'a whole home offered rooms to pick')
})

// ── Availability wording ─────────────────────────────────────────────────────

check('availability never advertises a home the landlord has closed', () => {
  assert(availabilityLine(home({ listing_status: 'rented' })) === 'Currently rented', 'rented home reads as open')
  assert(availabilityLine(home({ available: 0 })) === 'Waitlist only', 'a full home still invites applications')
  assert(availabilityLine(home({ available: 1, total_rooms: 5 })) === 'Last room left', 'last room not called out')
  assert(availabilityLine(home({ available: 3, total_rooms: 5 })) === '3 of 5 rooms open', 'partial availability misread')
  assert(
    availabilityLine(home({ rental_mode: 'whole_home', available: 1, total_rooms: 1 })) === 'Available now',
    'a whole home counted rooms at the reader',
  )
})

check('the opening card states the address and nothing it cannot know', () => {
  const s = buildImmersiveScript(home(), faqs)
  assert(s.openingLines[0] === '110 W Del Rio Dr, Tempe, AZ 85282', 'the address is not the opening line')
  assert(s.openingLines.some(l => l.includes('1.1 mi')), 'the ASU distance went missing')
  const bare = buildImmersiveScript(home({ asu_distance: null, address: '' }), faqs)
  assert(bare.openingLines.length === 0, `invented an opening line: ${bare.openingLines.join(' | ')}`)
})

console.log(
  failures === 0
    ? '\nAll immersive-listing checks passed.\n'
    : `\n${failures} immersive-listing check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
