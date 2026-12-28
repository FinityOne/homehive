// Guards the immersive listing script — the thing a browser test cannot check
// cheaply and a reader would never report, because a missing photo or a
// fabricated figure looks exactly like a listing that simply says less.
//
//   npm run verify:immersive
//
// Every assertion here is a rule stated in src/lib/immersiveListing.ts.

import {
  APPROACH_UNITS,
  MAX_QUICK_LINKS,
  availabilityLine,
  beatProgress,
  buildImmersiveScript,
  buildQuickLinks,
  photoOpacity,
  photoProgress,
} from '../src/lib/immersiveListing.ts'
import { ASU_TEMPE, arcBetween, tileUrlsAround, tileXY } from '../src/lib/listingGeo.ts'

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
    lease_end_date: null,
    lease_term: null,
    room_share: null,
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

check('every photo appears exactly once — in the flight or in the gallery', () => {
  const imgs = Array.from({ length: 14 }, (_, i) => `p${i}.jpg`)
  const s = buildImmersiveScript(home({ images: imgs }), faqs)
  const flown = s.beats.filter(b => b.photo).map(b => b.photo.url)
  const shown = [...flown, ...s.gallery.map(g => g.url)]
  assert(shown.length === imgs.length, `${imgs.length} photos in, ${shown.length} shown`)
  imgs.forEach((url, i) => assert(shown[i] === url, `photo ${i} is ${shown[i]}, expected ${url}`))
  assert(s.photoCount === imgs.length, 'photoCount is not every photo on the listing')
  // The flight is capped by what the listing has to say, so a well-photographed
  // home has a gallery rather than a longer slideshow.
  assert(s.gallery.length > 0, 'fourteen photos and nothing left for the gallery')
})

check('a gallery photo carries its index among ALL the photos', () => {
  // The index is what opens the lightbox on the right picture; off by the
  // length of the flight and every gallery click opens the wrong photo.
  const imgs = Array.from({ length: 14 }, (_, i) => `p${i}.jpg`)
  const s = buildImmersiveScript(home({ images: imgs }), faqs)
  for (const g of s.gallery) {
    assert(imgs[g.index] === g.url, `gallery photo ${g.url} claims index ${g.index}, which is ${imgs[g.index]}`)
  }
  const flightCount = s.beats.filter(b => b.photo).length
  assert(s.gallery[0].index === flightCount, `the gallery starts at ${s.gallery[0].index}, not where the flight ended (${flightCount})`)
})

check('a listing with few photos has no gallery, and loses none of them', () => {
  const s = buildImmersiveScript(home({ images: ['a.jpg', 'b.jpg'] }), faqs)
  assert(s.gallery.length === 0, 'built a gallery out of photos the flight already showed')
  const flown = s.beats.filter(b => b.photo).map(b => b.photo.url)
  assert(flown.join() === 'a.jpg,b.jpg', `the flight shows ${flown.join()}`)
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

check('EVERY beat carries information — no wordless scroll', () => {
  for (const images of [[], ['a.jpg'], ['a.jpg', 'b.jpg', 'c.jpg'], Array.from({ length: 20 }, (_, i) => `p${i}.jpg`)]) {
    const s = buildImmersiveScript(home({ images }), faqs)
    const mute = s.beats.map((b, i) => (b.panel ? -1 : i)).filter(i => i >= 0)
    assert(mute.length === 0, `${images.length} photos: beats ${mute.join(', ')} say nothing`)
  }
})

check('the flight is exactly as long as the listing has things to say', () => {
  // Twenty photos used to buy twenty beats, eleven of them wordless. The beat
  // count is the panel count now, whatever the photographer handed in.
  const few = buildImmersiveScript(home({ images: ['a.jpg'] }), faqs)
  const many = buildImmersiveScript(home({ images: Array.from({ length: 20 }, (_, i) => `p${i}.jpg`) }), faqs)
  assert(
    few.beats.length === many.beats.length,
    `one photo gives ${few.beats.length} beats and twenty gives ${many.beats.length}`,
  )
  const panels = many.beats.filter(b => b.panel).length
  assert(many.beats.length === panels, `${many.beats.length} beats for ${panels} panels`)
})

check('the beats run highest priority first', () => {
  // What decides it for a renter — can I live here, what does it cost, which
  // room — comes before the landlord's prose and the long tail of questions.
  const s = buildImmersiveScript(home({ available_from: '2027-01-15' }), faqs)
  const titles = s.beats.map(b => b.panel.title)
  const order = pos => titles.indexOf(pos)
  assert(titles[0] === 'The basics', `the scroll opens on "${titles[0]}"`)
  assert(order('What it really costs') === 1, 'the price is not the second thing said')
  assert(order('Pick your room') < order("What's included"), 'amenities beat the rooms on offer')
  assert(order('Dates') < order('About this home'), 'the prose beats the move-in date')
  assert(order('Getting around') < order('Asked and answered'), 'the FAQ beats getting to campus')
  assert(titles[titles.length - 1] === 'Asked and answered', `the scroll ends on "${titles[titles.length - 1]}"`)
})

check('a panel never floats over nothing when the photos run out first', () => {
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
  const bare = buildImmersiveScript(home({ asu_distance: null, address: '' }), faqs)
  assert(bare.openingLines.length === 0, `invented an opening line: ${bare.openingLines.join(' | ')}`)
})

check('the opening strip counts only what the row carries', () => {
  const s = buildImmersiveScript(home(), faqs)
  const strip = s.openingStats.map(t => `${t.value} ${t.label}`).join(' | ')
  // The hop to campus is the first thing a student checks, so it is a numeral
  // on the card rather than a sentence under it — but it must still be there.
  assert(s.openingStats.some(t => t.value === '1.1' && t.label === 'mi to ASU'), `no ASU hop in: ${strip}`)
  assert(s.openingStats.some(t => t.value === '5' && t.label === 'beds'), `no bed count in: ${strip}`)
  assert(s.openingStats.length <= 3, `the strip stopped being glanceable: ${strip}`)

  // No distance: floor area takes the third tile rather than a blank or a 0.
  const noHop = buildImmersiveScript(home({ asu_distance: null }), faqs)
  assert(!noHop.openingStats.some(t => t.label === 'mi to ASU'), 'a null distance became a tile')
  assert(noHop.openingStats.some(t => t.label === 'sq ft'), 'floor area did not take the free tile')

  // Nothing known: no strip at all, never "0 beds".
  const bare = buildImmersiveScript(home({ beds: 0, baths: 0, asu_distance: null, sqft: '  ' }), faqs)
  assert(bare.openingStats.length === 0, `invented a tile: ${JSON.stringify(bare.openingStats)}`)
})

check('a headline is a promoted row, never a second copy of it', () => {
  const s = buildImmersiveScript(home({ price: 599, rental_mode: 'by_room' }), faqs)
  const panels = s.beats.map(b => b.panel).filter(Boolean)

  const basics = panels.find(p => p.kind === 'facts' && p.title === 'The basics')
  assert(basics.headline.value === '$599/mo', `basics headline reads ${basics.headline?.value}`)
  assert(
    !basics.facts.some(f => f.value.includes('/mo')),
    'the rent is both the headline and a row of the basics card',
  )

  const pricing = panels.find(p => p.kind === 'pricing')
  assert(pricing.headline.value === '$599/mo', `pricing headline reads ${pricing.headline?.value}`)
  assert(
    !pricing.rows.some(r => r.value.includes('/mo')),
    'the rent is both the headline and a row of the pricing card',
  )

  // The rooms card leads on the cheapest room anyone can actually take.
  const rooms = panels.find(p => p.kind === 'rooms')
  assert(rooms.headline.value === '$599/mo', `rooms headline reads ${rooms.headline?.value}`)

  // A priceless row gets no headline rather than "$0/mo".
  const free = buildImmersiveScript(home({ price: 0 }), faqs)
  const freeBasics = free.beats.map(b => b.panel).find(p => p?.kind === 'facts')
  assert(freeBasics.headline === undefined, `headline invented from no price: ${freeBasics.headline?.value}`)

  // Every room filled: no "from" price for a room nobody can have.
  const full = buildImmersiveScript(
    home({ rooms: [{ id: 'r1', property_id: 'p1', name: 'Room 1', price: 599, is_available: false, position: 0, images: [] }] }),
    faqs,
  )
  const fullRooms = full.beats.map(b => b.panel).find(p => p?.kind === 'rooms')
  assert(fullRooms.headline === undefined, `priced a room nobody can take: ${fullRooms.headline?.value}`)
})


// ── The map act: route, then descent ─────────────────────────────────────────

check('the act opens framed on campus AND the door, then descends', () => {
  const s = buildImmersiveScript(home(), faqs)
  assert(s.approach.campus.lat === ASU_TEMPE.lat, 'the route does not start at ASU Tempe')
  assert(s.approach.campus.lng === ASU_TEMPE.lng, 'the route does not start at ASU Tempe')
  assert(s.approach.zoomFrom < s.approach.zoomTo, 'the act does not zoom in')
  // Wider and the two ends are specks in a metro-wide view; tighter and campus
  // is off screen before the route can reach the door.
  assert(
    s.approach.zoomFrom >= 13 && s.approach.zoomFrom <= 15,
    `opening zoom ${s.approach.zoomFrom} does not frame campus and door together`,
  )
  assert(s.approach.routeEnd > 0 && s.approach.routeEnd < 1, 'the route never finishes, or never runs')
  // The route must finish while both ends are still in frame, which means
  // before the descent has eaten most of the act.
  assert(s.approach.routeEnd <= 0.7, 'the descent starts too late to be seen')
})

check('an unlocated listing has no route to draw', () => {
  const s = buildImmersiveScript(home({ lat: 0, lng: 0 }), faqs)
  assert(s.approach === null, 'a route was built for a listing with no coordinates')
})

check('the arc runs from campus to the door and bows between them', () => {
  const a = { lat: 33.4242, lng: -111.9281 }
  const b = { lat: 33.3986, lng: -111.9441 }
  const pts = arcBetween(a, b)
  assert(pts.length > 2, 'the arc is not a line')
  assert(Math.abs(pts[0][0] - a.lat) < 1e-9 && Math.abs(pts[0][1] - a.lng) < 1e-9, 'the arc does not start at campus')
  const last = pts[pts.length - 1]
  assert(Math.abs(last[0] - b.lat) < 1e-9 && Math.abs(last[1] - b.lng) < 1e-9, 'the arc does not end at the door')
  // Bowed, not straight: the midpoint sits off the direct line.
  const mid = pts[Math.floor(pts.length / 2)]
  const straight = [(a.lat + b.lat) / 2, (a.lng + b.lng) / 2]
  const off = Math.hypot(mid[0] - straight[0], mid[1] - straight[1])
  assert(off > 1e-4, `the arc is straight (off by ${off})`)
  // …but still a bow, not a detour: nowhere near as long as the span itself.
  const span = Math.hypot(b.lat - a.lat, b.lng - a.lng)
  assert(off < span * 0.5, `the arc wanders ${(off / span).toFixed(2)} of the span off course`)
})

check('tile coordinates are the standard slippy-map ones', () => {
  // The whole world is one tile at zoom 0.
  const z0 = tileXY(33.4242, -111.9281, 0)
  assert(z0.x === 0 && z0.y === 0, `zoom 0 gave ${z0.x},${z0.y}`)
  // ASU Tempe at z14. These two numbers come from working the published
  // slippy-map formula by hand, not from this implementation's own output —
  // a constant copied out of the code under test proves nothing.
  const z14 = tileXY(33.4242, -111.9281, 14)
  assert(z14.x === 3098 && z14.y === 6576, `ASU at z14 gave ${z14.x},${z14.y}`)
  // Out-of-range input is clamped onto the map rather than producing a 404.
  const polar = tileXY(89.9, 179.9, 3)
  assert(polar.x >= 0 && polar.x < 8 && polar.y >= 0 && polar.y < 8, 'a polar point fell off the grid')
  const urls = tileUrlsAround(33.4242, -111.9281, 14, 2, 1)
  assert(urls.length === 15, `expected a 5x3 block, got ${urls.length}`)
  assert(urls.every(u => /^https:\/\/tile\.openstreetmap\.org\/14\/\d+\/\d+\.png$/.test(u)), 'a preload url is malformed')
})

// ── Quick links ──────────────────────────────────────────────────────────────

check('quick links open with the map and end at the form', () => {
  const links = buildQuickLinks(buildImmersiveScript(home(), faqs))
  assert(links[0].id === 'map', `first chip is ${links[0].id}`)
  assert(links[1].label === 'Basics', `second chip is ${links[1].label}`)
  const last = links[links.length - 1]
  assert(last.anchor === 'imm-outro' && last.label === 'Ask', 'the last chip does not lead to the form')
  assert(links.length <= MAX_QUICK_LINKS, `${links.length} chips is more than a reader will scan`)
})

check('a listing with a gallery offers a chip straight to it', () => {
  const s = buildImmersiveScript(home({ images: Array.from({ length: 14 }, (_, i) => `p${i}.jpg`) }), faqs)
  const links = buildQuickLinks(s)
  const photos = links.find(l => l.id === 'gallery')
  assert(photos, 'a listing with twelve unseen photos offers no way to them')
  assert(photos.label === 'Photos', `the gallery chip reads "${photos.label}"`)
  assert(photos.anchor === 'imm-gallery', 'the gallery chip does not point at the gallery')
  assert(links[links.length - 1].id === 'ask', 'the gallery chip pushed the form out of last place')
  assert(links.length <= MAX_QUICK_LINKS, `${links.length} chips is more than a reader will scan`)
  // …and a listing whose photos all fly does not offer a chip to an empty grid.
  const small = buildQuickLinks(buildImmersiveScript(home({ images: ['a.jpg'] }), faqs))
  assert(!small.some(l => l.id === 'gallery'), 'offered a jump to a gallery that is not rendered')
})

check('a listing with no map gets no Map chip', () => {
  const links = buildQuickLinks(buildImmersiveScript(home({ lat: 0, lng: 0 }), faqs))
  assert(!links.some(l => l.id === 'map'), 'offered a jump to a map that does not exist')
  assert(links[0].label === 'Basics', `the chips start at "${links[0].label}"`)
})

check('every chip lands inside the act it names', () => {
  const script = buildImmersiveScript(home(), faqs)
  const links = buildQuickLinks(script)
  for (const link of links) {
    if (link.anchor) continue
    assert(link.progress >= 0 && link.progress <= 1, `${link.label} points outside the scroll`)
    if (link.id === 'map') {
      assert(link.progress < script.approach.end, 'the Map chip lands after the map act')
      continue
    }
    const beat = script.beats.find(b => b.id === link.beatId)
    assert(beat, `${link.label} names a beat that does not exist`)
    assert(
      link.progress > beat.start && link.progress < beat.end,
      `${link.label} lands outside its own beat`,
    )
    // And it must land where that beat is actually readable, not on a fade.
    const lp = beatProgress(beat, link.progress)
    assert(lp > 0.3 && lp < 0.7, `${link.label} lands mid-fade (${lp.toFixed(2)})`)
  }
})

check('chips never name a section the listing does not have', () => {
  const whole = buildQuickLinks(buildImmersiveScript(home({ rental_mode: 'whole_home' }), faqs))
  assert(!whole.some(l => l.label === 'Rooms'), 'a whole home offered a Rooms chip')
  const bare = buildQuickLinks(
    buildImmersiveScript(home({ tags: [], nearby: [], asu_reasons: [], description: '' }), []),
  )
  assert(!bare.some(l => l.label === 'Amenities'), 'chip for amenities that do not exist')
  assert(!bare.some(l => l.label === 'Nearby'), 'chip for a nearby list that does not exist')
  assert(!bare.some(l => l.label === 'FAQ'), 'chip for FAQs that do not exist')
  assert(!bare.some(l => l.label === 'About'), 'chip for a description that does not exist')
})

check('two chips never carry the same word, or the same destination', () => {
  const links = buildQuickLinks(buildImmersiveScript(home(), faqs))
  const labels = links.map(l => l.label)
  assert(new Set(labels).size === labels.length, `duplicate chip labels: ${labels.join(', ')}`)
  // A chip that lands exactly where another chip lands is a chip that appears
  // to do nothing when a reader presses it.
  const beatIds = links.map(l => l.beatId).filter(Boolean)
  assert(new Set(beatIds).size === beatIds.length, 'two chips jump to the same beat')
  const spots = links.filter(l => !l.anchor).map(l => l.progress.toFixed(4))
  assert(new Set(spots).size === spots.length, 'two chips jump to the same scroll position')
})

check('the chips a skimmer needs beat the ones they do not', () => {
  // With more panels than slots, the front of the reading order survives and
  // the colour (highlights, prose, FAQ) is what gets dropped.
  const script = buildImmersiveScript(home({ available_from: '2027-01-15' }), faqs)
  const labels = buildQuickLinks(script).map(l => l.label)
  assert(labels.includes('Price'), 'dropped the price chip')
  assert(labels.includes('Rooms'), 'dropped the rooms chip')
  assert(!labels.includes('About'), 'spent a scarce chip on the landlord prose')
  // And the chips read in the order the page does, so pressing them walks
  // down the page rather than jumping about in it.
  const script2 = buildImmersiveScript(home(), faqs)
  const spots = buildQuickLinks(script2).filter(l => !l.anchor).map(l => l.progress)
  const sorted = [...spots].sort((a, b) => a - b)
  assert(spots.join() === sorted.join(), 'the chips are out of page order')
})

console.log(
  failures === 0
    ? '\nAll immersive-listing checks passed.\n'
    : `\n${failures} immersive-listing check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
