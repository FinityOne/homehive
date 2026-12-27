// Guards the complex-name geocoding engine (src/lib/complexGeo.ts).
//
//   npm run verify:geo
//
// This engine's whole job is deciding, from prose a stranger typed, whether we
// know where a listing is. Both ways of being wrong are invisible in the
// browser: a listing that should be on the map silently is not, and — far
// worse — a listing gets a confident pin somewhere it is not, which a renter
// drives to.
//
// The fixtures below are the real listing titles, addresses and descriptions
// from the live feed, including the ones that must stay unlocated. They are
// the regression suite for every rule in GENERIC, FILLER and the extractors.

import {
  acceptGeocodedAddress,
  acceptGeocodedComplex,
  buildComplexDirectory,
  complexCandidates,
  complexKey,
  hasStreetNumber,
  matchComplex,
  resolveAll,
  worthGeocoding,
} from '../src/lib/complexGeo.ts'
import { ASU_TEMPE, milesBetween } from '../src/lib/listingGeo.ts'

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

// Listings that are already located, with street addresses — these are what
// the directory is built out of.
const LOCATED = [
  {
    slug: 'park-place-apartment-c2jyf',
    name: 'Park Place Apartment',
    address: '1317 S Terrace Rd, Tempe, AZ 85281',
    description: '',
    lat: 33.414535,
    lng: -111.921226,
  },
  {
    slug: 'vertex-apartments-near-asu-tempe-campus-0zagd',
    name: 'Vertex Apartments near ASU Tempe Campus',
    address: '1050 S Terrace Rd, Tempe, AZ 85281',
    description: '',
    lat: 33.416958,
    lng: -111.923662,
  },
  {
    slug: 'oliv-tempe-apartment-i8rcv',
    name: 'Oliv Tempe Apartment',
    address: '140 E 5th St, Tempe, AZ 85281-3700',
    description: '',
    lat: 33.422811,
    lng: -111.938376,
  },
  {
    slug: 'lease-available-at-flare-tempe-gm7on',
    name: 'LEASE Available at FLARE Tempe',
    address: '1135 E Apache Blvd.',
    description: '',
    lat: 33.414692,
    lng: -111.921584,
  },
  {
    slug: 'delrio-house',
    name: 'Casa Del Rio — ASU Student House',
    address: '110 W Del Rio Dr, Tempe, AZ 85282',
    description: '',
    lat: 33.3984941,
    lng: -111.941661,
  },
]

// Listings with no coordinates at all. The comment on each says what must
// happen to it, and why.
const UNLOCATED = [
  {
    slug: 'summer-sublease-xwali',
    name: 'Summer Sublease',
    address: 'Tempe, AZ',
    description:
      'SUMMER 2026 LEASE TAKEOVER. Hi! My name is Noah and I am looking for someone to fully ' +
      'take over my lease at Park Place Tempe — from August 1st 2025 - August 1st 2026.',
    lat: 0,
    lng: 0,
    expect: 'parkplace', // the description names a complex we have located
  },
  {
    slug: 'tempe-campus-apartment-eaw5u',
    name: 'Tempe Campus Apartment',
    address: 'Tempe, AZ',
    description:
      'Fully Furnished 3 Bed / 2.5 Bath Townhouse. Prime Tempe location: Close to ASU, ' +
      'McClintock Dr. between Apache Blvd and University Dr.',
    lat: 0,
    lng: 0,
    expect: null, // "Tempe Campus Apartment" is three generic words, not a building
  },
  {
    slug: 'private-room-in-townhouse-near-tempe-mar-gs5f7',
    name: 'Private Room in Townhouse near Tempe Marketplace',
    address: 'Tempe, AZ (near Tempe Marketplace)',
    description: 'Private bedroom + bathroom in a 4 bed / 4 bath townhouse near Tempe Marketplace.',
    lat: 0,
    lng: 0,
    expect: null, // "near X" is a reference point, never an address
  },
  {
    slug: 'house-ux2l2',
    name: 'House',
    address: 'Huge living room, actually space to hang out, AZ',
    description: 'ASU Students — 4BR House Available for Fall 2026. Huge living room, updated kitchen.',
    lat: 0,
    lng: 0,
    expect: null, // the address box holds a sentence; pinning it would be a guess
  },
  {
    slug: 'master-in-home-fbni9',
    name: 'Master in Home',
    address: 'Tempe, AZ',
    description:
      'Master Bedroom for Lease Takeover – Near ASU Tempe. 10–15 minutes from ASU Tempe campus. ' +
      'About 20 minutes from Downtown Phoenix & Old Town Scottsdale.',
    lat: 0,
    lng: 0,
    expect: null, // names two cities it is *not* in; neither is where it is
  },
  {
    slug: 'male-lease-takeover-near-asu-2b2b-shared-i3b4x',
    name: 'Male Lease Takeover near ASU (2B2B Shared Quad, Furnished)',
    address: 'Tempe, AZ (near ASU)',
    description: 'Male lease takeover for a shared 2 bed / 2 bath (quad-style) unit near ASU.',
    lat: 0,
    lng: 0,
    expect: null,
  },
  {
    slug: 'summer-sublease-nkch4',
    name: 'Summer Sublease',
    address: 'Tempe, AZ',
    description: 'I am moving out on May 25th. 5-10 min walk to campus. Shared kitchen/bathroom.',
    lat: 0,
    lng: 0,
    expect: null,
  },
]

console.log('\nName extraction\n')

check('a complex named in the title after "at" is found, and the chaff after it is not', () => {
  const names = complexCandidates({
    name: 'Female Sublease at Union Tempe (4B2B Furnished, Walk to ASU)',
    address: 'Union Tempe, Tempe, AZ',
  }).map(c => c.name)
  assert(names.includes('Union Tempe'), `expected "Union Tempe" among ${JSON.stringify(names)}`)
  assert(
    !names.some(n => /Walk|Furnished|ASU$/.test(n)),
    `an advertising clause was taken for a place name: ${JSON.stringify(names)}`,
  )
})

check('a lowercase connector inside a name survives ("District on Apache")', () => {
  const names = complexCandidates({
    name: 'Private Room at District on Apache (4x4, Female Only)',
    address: 'District on Apache, Tempe, AZ',
  }).map(c => c.name)
  assert(
    names.some(n => /District on Apache/i.test(n)),
    `expected "District on Apache" among ${JSON.stringify(names)}`,
  )
})

check('an ALL-CAPS complex is a name ("FLARE Tempe")', () => {
  const names = complexCandidates({ name: 'LEASE Available at FLARE Tempe', address: '1135 E Apache Blvd.' })
  assert(
    names.some(c => /FLARE/i.test(c.name)),
    `expected FLARE among ${JSON.stringify(names.map(c => c.name))}`,
  )
})

check('the address field is only read when it has no street number', () => {
  const withStreet = complexCandidates({
    name: 'Apartment Room',
    address: '920 S Terrace Rd, Tempe, AZ 85281',
  })
  assert(
    !withStreet.some(c => c.from === 'address'),
    'a street address was mined for a complex name — the geocoder already handles those',
  )
  assert(hasStreetNumber('920 S Terrace Rd, Tempe, AZ 85281'), 'street number not detected')
  assert(!hasStreetNumber('Tempe, AZ'), '"Tempe, AZ" was read as having a street number')
})

check('a walk time in the address box is not a street number', () => {
  // This one shipped: "6 minutes" passed the old test, so the whole string was
  // handed to a geocoder as though it were an address.
  for (const vague of [
    'Tempe, AZ (6 minutes from ASU)',
    'Tempe, AZ (near ASU)',
    '10 minutes from campus',
    'Tempe AZ, 2 bed 2 bath',
  ]) {
    assert(!hasStreetNumber(vague), `"${vague}" was read as a street address`)
  }
  assert(hasStreetNumber('1135 E Apache Blvd.'), 'a real address stopped being recognised')
  assert(hasStreetNumber('461 N pecan Mesa, AZ'), 'a lowercase street name stopped being recognised')
})

check('spellings of one complex share a key', () => {
  const keys = ['Park Place', 'Park Place Tempe', 'Park Place Apartment', 'park place apartments'].map(
    complexKey,
  )
  assert(new Set(keys).size === 1, `one complex produced ${new Set(keys).size} keys: ${keys.join(', ')}`)
  assert(keys[0] === 'parkplace', `unexpected key ${keys[0]}`)
})

check('a title made only of generic words produces no key at all', () => {
  for (const junk of [
    'Summer Sublease',
    'House',
    'Tempe Campus Apartment',
    'Master in Home',
    'Apartment Room',
    'Private Room',
  ]) {
    assert(complexKey(junk) === '', `"${junk}" was treated as a place name (key ${complexKey(junk)})`)
  }
})

console.log('\nThe directory built from our own located listings\n')

const directory = buildComplexDirectory(LOCATED)

check('every located listing with a real name contributes its complex', () => {
  for (const key of ['parkplace', 'vertex', 'oliv', 'flare']) {
    assert(directory.has(key), `"${key}" missing from the directory`)
  }
})

check('a directory coordinate is the listing it came from, not an average of the valley', () => {
  const pp = directory.get('parkplace')
  assert(
    Math.abs(pp.lat - 33.414535) < 1e-6 && Math.abs(pp.lng + 111.921226) < 1e-6,
    `Park Place resolved to ${pp.lat}, ${pp.lng}`,
  )
  assert(pp.from.includes('park-place-apartment-c2jyf'), 'the source listing is not recorded')
})

check('a name two listings disagree about by miles is dropped, not averaged', () => {
  const conflicted = buildComplexDirectory([
    { slug: 'a', name: 'Vertex Apartments', address: '1050 S Terrace Rd, Tempe, AZ', description: '', lat: 33.416958, lng: -111.923662 },
    { slug: 'b', name: 'Vertex Apartments', address: '1 N Central Ave, Phoenix, AZ', description: '', lat: 33.4484, lng: -112.074 },
  ])
  assert(
    !conflicted.has('vertex'),
    'two buildings 9 miles apart with the same name were averaged into a point between them',
  )
})

check('an approximate listing never becomes the authority for the next one', () => {
  const dir = buildComplexDirectory([
    // Located, but from a complex match rather than its own address.
    {
      slug: 'vague',
      name: 'Sol',
      address: 'Tempe, AZ',
      description: '',
      lat: 33.421311,
      lng: -111.903115,
      geo_precision: 'approximate',
    },
  ])
  assert(dir.size === 0, 'an approximate pin was allowed to define a complex for the next listing')
})

check('a listing located by hand still defines its complex, address box or not', () => {
  // Most of the complexes we know are these: the address reads "Tempe, AZ" and
  // somebody set the coordinates correctly anyway. Refusing them left the
  // directory four entries long and the map half empty.
  const dir = buildComplexDirectory([
    { slug: 'union', name: 'Union Tempe Apartment', address: 'Tempe, AZ', description: '', lat: 33.422749, lng: -111.937408 },
  ])
  assert(dir.has('union'), 'a hand-located complex was ignored')
})

console.log('\nResolving the listings that have no coordinates\n')

const resolved = resolveAll([...LOCATED, ...UNLOCATED])

for (const row of UNLOCATED) {
  check(
    `${row.slug} → ${row.expect ? `the ${row.expect} complex` : 'stays off the map'}`,
    () => {
      const got = resolved.get(row.slug)
      if (row.expect === null) {
        assert(
          !got,
          `pinned at ${got?.lat}, ${got?.lng} via "${got?.label}" — a renter would drive there`,
        )
        return
      }
      assert(got, 'not located, although it names a complex we know')
      assert(got.precision === 'approximate', `precision is "${got.precision}", not approximate`)
      assert(got.source === 'sibling', `source is "${got.source}"`)
      assert(got.label, 'an approximate pin with no label cannot explain itself')
      const hit = matchComplex(row, buildComplexDirectory(LOCATED))
      assert(complexKey(hit.candidate.name) === row.expect, `matched "${hit.candidate.name}"`)
    },
  )
}

check('a located listing keeps its own coordinate and reads as exact', () => {
  const got = resolved.get('delrio-house')
  assert(got, 'a listing with coordinates was dropped')
  assert(got.precision === 'exact', `a street-addressed listing read as ${got.precision}`)
  assert(got.lat === 33.3984941 && got.lng === -111.941661, 'its coordinate was moved')
  assert(got.label === null, 'an exact pin should carry no "approximately" label')
})

check('a stored approximate coordinate stays approximate', () => {
  const dir = buildComplexDirectory(LOCATED)
  const row = {
    slug: 'x',
    name: 'Summer Sublease',
    address: 'Tempe, AZ',
    description: '',
    lat: 33.414535,
    lng: -111.921226,
    geo_precision: 'approximate',
    geo_source: 'complex',
    geo_label: 'Park Place Tempe',
  }
  const got = resolveAll([row]).get('x')
  assert(got.precision === 'approximate', 'the database said approximate and the map read exact')
  assert(got.source === 'complex', `source became "${got.source}"`)
  assert(got.label === 'Park Place Tempe', 'the label the database recorded was dropped')
})

console.log('\nGuards on a geocoded answer\n')

check('a city centroid is refused, however well it matches the name', () => {
  const r = acceptGeocodedComplex({
    lat: ASU_TEMPE.lat,
    lng: ASU_TEMPE.lng,
    type: 'city',
    display_name: 'Tempe, Maricopa County, Arizona',
  })
  assert(!r.ok, 'a whole city was accepted as an apartment complex')
})

check('an administrative boundary is refused', () => {
  const r = acceptGeocodedComplex({ lat: 33.42, lng: -111.93, category: 'boundary', type: 'relation' })
  assert(!r.ok, 'a boundary polygon was accepted as a building')
})

check('the same name in another state is refused', () => {
  const far = { lat: 40.7128, lng: -74.006 }
  const r = acceptGeocodedComplex({ ...far, type: 'apartments' })
  assert(!r.ok, 'a match 2,000 miles away was accepted')
  assert(/mi from ASU/.test(r.why), `unhelpful reason: ${r.why}`)
  assert(milesBetween(far, ASU_TEMPE) > 25, 'fixture is not actually far away')
})

check('a real building near campus is accepted', () => {
  const r = acceptGeocodedComplex({ lat: 33.4146, lng: -111.9216, type: 'apartments', category: 'building' })
  assert(r.ok, `a complex beside campus was refused: ${r.why}`)
})

check('a street-level fallback is never accepted as an exact address', () => {
  // Asked for "1 College Ave", Nominatim answers "South College Avenue" — the
  // whole street, as a point somewhere along it. Saved as exact, that put a
  // complex a mile and a half from its building.
  const r = acceptGeocodedAddress({
    lat: 33.4031513,
    lng: -111.9349125,
    addresstype: 'road',
    category: 'highway',
    type: 'secondary',
  })
  assert(!r.ok, 'a stretch of road was accepted as a street address')
  assert(/street/i.test(r.why), `unhelpful reason: ${r.why}`)
})

check('a real street address is still accepted', () => {
  const r = acceptGeocodedAddress({ lat: 33.4228, lng: -111.9384, addresstype: 'building', category: 'building' })
  assert(r.ok, `a building was refused: ${r.why}`)
})

check('a one-word name is never handed to a geocoder unless it carries its own noun', () => {
  assert(!worthGeocoding('Sol'), '"Sol" would be geocoded, and a geocoder always finds something')
  assert(!worthGeocoding('House'), '"House" would be geocoded')
  assert(worthGeocoding('Vertex Apartments'), '"Vertex Apartments" should be geocodable')
  assert(worthGeocoding('Park Place Tempe'), '"Park Place Tempe" should be geocodable')
})

check('the directory still resolves a one-word complex, because our own data named it', () => {
  const dir = buildComplexDirectory([
    { slug: 'sol-located', name: 'Sol', address: '1800 E Apache Blvd, Tempe, AZ', description: '', lat: 33.421311, lng: -111.903115 },
  ])
  const got = matchComplex({ name: 'Room at Sol', address: 'Tempe, AZ' }, dir)
  assert(got, 'a complex one of our own listings defines was not matched')
})

console.log(
  failures === 0 ? '\nAll complex-geo checks passed.\n' : `\n${failures} complex-geo check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
