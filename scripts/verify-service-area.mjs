// Guards the one rule about WHERE a listing may be: Tempe, Mesa, Scottsdale.
//
//   npm run verify:service-area
//
// HomeHive sells one market. Every public surface says so, and until Dec 2026
// the intake did not check it — the wizard and the public form both took a
// free-text address and published whatever was typed, so a house 40 miles from
// campus could go live on a page headed "near ASU".
//
// Four things can rot here, and not one of them looks broken in a browser:
//
//   1. A city quietly joins or leaves the list in one place only. There is one
//      list (`SERVICE_CITIES`) and everything reads it, so this checks that
//      nothing has hardcoded its own.
//   2. The matcher goes substring-y and starts reading "Mesa" out of "Mesa
//      Verde St, Phoenix" — a false positive is the failure that lets an
//      out-of-area listing through.
//   3. An intake path stops asking. Three of them write a listing (the landlord
//      wizard, the public draft form, and the API routes behind each), and a
//      gate on two of three is not a gate.
//   4. `composeAddress` starts doubling the city on an address that already
//      names it, which is how "…, Tempe, AZ 85282, Tempe, AZ" reaches a map.

import { readFileSync } from 'node:fs'
import {
  SERVICE_CITIES,
  SERVICE_AREA_LABEL,
  composeAddress,
  isInServiceArea,
  outsideCityOf,
  serviceAreaError,
  serviceCityOf,
  streetPartOf,
} from '../src/lib/serviceArea.ts'
import { validateStep } from '../src/lib/listingWizard.ts'
import { validateDraft, EMPTY_DRAFT } from '../src/lib/listingDrafts.ts'
import { publishAddressFor } from '../src/lib/listingDraftPublish.ts'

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
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

/* ── The list itself ─────────────────────────────────────────────────────── */

check('the service area is exactly the three East Valley cities', () => {
  assert(
    JSON.stringify([...SERVICE_CITIES]) === JSON.stringify(['Tempe', 'Mesa', 'Scottsdale']),
    `got ${JSON.stringify([...SERVICE_CITIES])}`,
  )
  assert(SERVICE_AREA_LABEL === 'Tempe, Mesa and Scottsdale', `label reads "${SERVICE_AREA_LABEL}"`)
})

check('every city in the list is recognised in an address line', () => {
  for (const city of SERVICE_CITIES) {
    assert(serviceCityOf(`1234 Main St, ${city}, AZ 85281`) === city, `missed ${city}`)
    assert(serviceCityOf(`1234 main st, ${city.toLowerCase()} az`) === city, `missed lowercase ${city}`)
  }
})

/* ── What must NOT pass ──────────────────────────────────────────────────── */

check('an out-of-area city is refused, and named in the refusal', () => {
  for (const city of ['Phoenix', 'Chandler', 'Gilbert', 'Glendale', 'Tucson', 'Queen Creek']) {
    const addr = `1234 Main St, ${city}, AZ`
    assert(!isInServiceArea(addr), `${city} was accepted`)
    assert(outsideCityOf(addr) === city, `refusal did not name ${city}`)
    assert(serviceAreaError(addr).includes(city), `message for ${city}: ${serviceAreaError(addr)}`)
  }
})

check('a street named after a city does not decide the city', () => {
  // The false positive that matters, and the reason position is the tiebreak:
  // both cities are named as whole words, and only their order says which one
  // the place is in.
  assert(serviceCityOf('1234 Mesa Verde Street, Phoenix, AZ 85008') === null,
    'published a Phoenix address as Mesa')
  assert(serviceCityOf('1234 Phoenix Ave, Tempe, AZ 85281') === 'Tempe',
    'refused a Tempe address over a street called Phoenix')
})

check('a city name inside a longer word is not a city', () => {
  assert(serviceCityOf('44 Tempehouse Rd') === null, 'read a city out of "Tempehouse"')
  assert(serviceCityOf('9 Mesaview Ln') === null, 'read a city out of "Mesaview"')
})

check('a bare street line names no city and is refused', () => {
  assert(serviceCityOf('1234 Apache Blvd') === null, 'invented a city')
  assert(serviceAreaError('1234 Apache Blvd') !== null, 'let a city-less line through')
  assert(serviceAreaError('1234 Apache Blvd').includes(SERVICE_AREA_LABEL), 'did not say where we do list')
})

check('a blank location is somebody else error, not this one', () => {
  // The "enter an address" check owns blank. Two errors on one empty field is
  // how a form tells somebody to fix two things by typing one.
  assert(serviceAreaError('') === null, 'claimed an empty line was out of area')
  assert(serviceAreaError(null) === null, 'claimed null was out of area')
  assert(serviceAreaError(undefined) === null, 'claimed undefined was out of area')
})

/* ── Writing and reading the city back ───────────────────────────────────── */

check('composeAddress writes the city once and only once', () => {
  assert(composeAddress('1234 Apache Blvd', 'Tempe') === '1234 Apache Blvd, Tempe, AZ',
    composeAddress('1234 Apache Blvd', 'Tempe'))
  // Already named — must be left exactly alone.
  const complete = '110 W Del Rio Dr, Tempe, AZ 85282'
  assert(composeAddress(complete, 'Tempe') === complete, composeAddress(complete, 'Tempe'))
  // A complex with no street line still gets a locatable line.
  assert(composeAddress('Vista del Sol', 'Tempe') === 'Vista del Sol, Tempe, AZ',
    composeAddress('Vista del Sol', 'Tempe'))
})

check('composeAddress is idempotent', () => {
  const once = composeAddress('1234 Apache Blvd', 'Mesa')
  assert(composeAddress(once, 'Mesa') === once, `doubled: ${composeAddress(once, 'Mesa')}`)
})

check('the street part comes back out of a composed line', () => {
  assert(streetPartOf('1234 Apache Blvd, Tempe, AZ') === '1234 Apache Blvd',
    streetPartOf('1234 Apache Blvd, Tempe, AZ'))
  assert(streetPartOf('110 W Del Rio Dr, Tempe, AZ 85282') === '110 W Del Rio Dr',
    streetPartOf('110 W Del Rio Dr, Tempe, AZ 85282'))
  // No city named: nothing may be thrown away.
  assert(streetPartOf('1234 Apache Blvd') === '1234 Apache Blvd', streetPartOf('1234 Apache Blvd'))
})

check('changing the city replaces it rather than stacking it', () => {
  const tempe = composeAddress('1234 Apache Blvd', 'Tempe')
  const moved = composeAddress(streetPartOf(tempe), 'Scottsdale')
  assert(moved === '1234 Apache Blvd, Scottsdale, AZ', moved)
})

/* ── Every intake path asks ──────────────────────────────────────────────── */

const minimalWizard = over => ({
  listing_type: 'standard_rental',
  unit_type: 'apartment',
  rental_mode: 'whole_home',
  name: 'A place',
  address: '1234 Apache Blvd, Tempe, AZ 85281',
  asu_distance: '0.8',
  beds: '2', baths: '1', price: '1200',
  bedrooms_offered: '', roommates_count: '', room_share: '',
  move_in_date: '', lease_end_date: '', lease_term: '',
  description: '', sqft: '', security_deposit: '',
  utilities_included: false, school_year_start: '', available: '1',
  ...over,
})

check('the landlord wizard refuses an out-of-area address', () => {
  const inArea = validateStep('essentials', minimalWizard(), [])
  assert(!inArea.address, `a Tempe address was refused: ${inArea.address}`)

  const outside = validateStep('essentials', minimalWizard({ address: '1234 Main St, Phoenix, AZ' }), [])
  assert(outside.address, 'published a Phoenix address')
  assert(outside.address.includes('Phoenix'), outside.address)

  const cityless = validateStep('essentials', minimalWizard({ address: '1234 Apache Blvd' }), [])
  assert(cityless.address, 'published an address with no city')
})

const minimalDraft = over => ({
  ...EMPTY_DRAFT,
  post_kind: 'whole_place',
  total_bedrooms: 3,
  bedrooms_offered: 3,
  rent: 1800,
  address: '1234 Apache Blvd',
  city: 'Tempe',
  first_name: 'Sam',
  email: 'sam@asu.edu',
  ...over,
})

check('the public form refuses a post with no city', () => {
  assert(!validateDraft(minimalDraft()).city, 'a Tempe post was refused')
  assert(validateDraft(minimalDraft({ city: null })).city, 'a post with no city was accepted')
  // A pasted line that names the city has answered the question.
  assert(!validateDraft(minimalDraft({ city: null, address: '1234 Apache Blvd, Tempe, AZ 85281' })).city,
    'made somebody repeat a city they had already typed')
  // …and one that names a city we do not serve has not.
  assert(validateDraft(minimalDraft({ city: null, address: '1234 Main St, Phoenix, AZ' })).city,
    'accepted a Phoenix post because no chip was tapped')
})

check('a published draft carries its city into the address line', () => {
  assert(publishAddressFor({ address: '1234 Apache Blvd', complex_name: null, city: 'Tempe' })
    === '1234 Apache Blvd, Tempe, AZ')
  // The complex-only post — the one the city picker exists for, since a
  // building name says nothing about which city it is in.
  assert(publishAddressFor({ address: null, complex_name: 'Vista del Sol', city: 'Tempe' })
    === 'Vista del Sol, Tempe, AZ')
  // An old draft with no city still publishes, reading the city off its line.
  assert(publishAddressFor({ address: '110 W Del Rio Dr, Tempe, AZ 85282', complex_name: null, city: null })
    === '110 W Del Rio Dr, Tempe, AZ 85282')
})

check('both server routes that write a listing ask the same question', () => {
  for (const path of ['src/app/api/properties/route.ts', 'src/app/api/listing-drafts/route.ts']) {
    const src = read(path)
    assert(/from '@\/lib\/serviceArea'/.test(src), `${path} does not consult serviceArea.ts`)
    assert(/serviceAreaError|serviceCityOf/.test(src), `${path} imports the module but never asks it`)
  }
})

check('nothing hardcodes its own copy of the city list', () => {
  // One list. A second one is how an area gets opened in the UI and stays shut
  // in validation (or worse, the reverse).
  const paths = [
    'src/lib/listingWizard.ts',
    'src/lib/listingDrafts.ts',
    'src/lib/listingDraftPublish.ts',
    'src/app/api/properties/route.ts',
    'src/app/api/listing-drafts/route.ts',
    'src/app/(marketing)/list-your-place/ListYourPlaceClient.tsx',
    'src/app/(app)/landlord/listings/new/page.tsx',
  ]
  for (const path of paths) {
    const src = read(path)
    const literal = /\[\s*'Tempe'\s*,\s*'Mesa'\s*,\s*'Scottsdale'/.test(src)
    assert(!literal, `${path} declares its own city list`)
  }
})

console.log(
  failures === 0
    ? `\nAll service-area checks passed. HomeHive lists ${SERVICE_AREA_LABEL}, and the intake agrees.`
    : `\n${failures} service-area check(s) failed.`,
)
process.exit(failures === 0 ? 0 : 1)
