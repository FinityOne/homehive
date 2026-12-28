// Guards the new-listing wizard's one rule: a landlord is asked for what a
// student needs, and nothing else until the end.
//
//   npm run verify:listing-wizard
//
// Three things can rot here and none of them look broken in a browser:
//
//   1. An optional field drifts back into the required set, and the wizard
//      stops a landlord over a square footage they do not know.
//   2. An essential one stops being validated, and listings publish with no
//      price — which on the public side is a card with no number on it.
//   3. The "why this matters" copy grows a conversion statistic. We do not
//      measure one. The wizard used to claim "3× more leads", a figure with no
//      source anywhere in this repo, and it read exactly as true as the rest.

import { readFileSync } from 'node:fs'
import {
  ADVANCED_FIELDS,
  INITIAL_FORM,
  PHOTO_MINIMUM,
  PHOTO_TARGET,
  SHOT_LIST,
  STEP_IDS,
  allWhyCopy,
  canPublish,
  listingStrength,
  photoCoaching,
  validateStep,
} from '../src/lib/listingWizard.ts'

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

const WIZARD_PAGE = 'src/app/(app)/landlord/listings/new/page.tsx'
const page = readFileSync(new URL(`../${WIZARD_PAGE}`, import.meta.url), 'utf8')

/** The least a landlord can type and still have a listing. */
function minimalForm(over = {}) {
  return {
    ...INITIAL_FORM,
    listing_type: 'standard_rental',
    unit_type: 'apartment',
    name: 'Sunny room near Tempe campus',
    address: '1234 Apache Blvd, Tempe, AZ 85281',
    asu_distance: '0.8',
    beds: '3',
    baths: '2',
    price: '750',
    ...over,
  }
}

const ONE_ROOM = [{ name: 'Master Bedroom', price: '700', is_available: true }]

function errorsFor(form, rooms = ONE_ROOM) {
  return STEP_IDS.flatMap(id => Object.keys(validateStep(id, form, rooms)))
}

/* ── The line between essential and advanced ──────────────────────────────── */

check('the essentials alone are enough to publish', () => {
  assert(canPublish(minimalForm(), ONE_ROOM), `blocked with: ${errorsFor(minimalForm()).join(', ')}`)
})

check('no advanced field is ever required', () => {
  // Blank every one of them on an otherwise minimal form; nothing may complain.
  const blanked = minimalForm()
  for (const field of ADVANCED_FIELDS) {
    blanked[field] = typeof INITIAL_FORM[field] === 'boolean' ? false : ''
  }
  const errs = errorsFor(blanked)
  assert(errs.length === 0, `advanced fields are being validated: ${errs.join(', ')}`)

  // And none of them is named by any validator, under any form shape.
  const shapes = [
    minimalForm({ listing_type: 'sublease', move_in_date: '2027-01-05', lease_end_date: '2027-05-31' }),
    minimalForm({ listing_type: 'lease_transfer' }),
    minimalForm({ rental_mode: 'by_room' }),
    { ...INITIAL_FORM },
  ]
  for (const shape of shapes) {
    const named = STEP_IDS.flatMap(id => Object.keys(validateStep(id, shape, [])))
    for (const field of ADVANCED_FIELDS) {
      assert(!named.includes(field), `validateStep names the advanced field "${field}"`)
    }
  }
})

check('every advanced field has a usable default', () => {
  for (const field of ADVANCED_FIELDS) {
    const v = INITIAL_FORM[field]
    assert(v !== undefined && v !== null, `"${field}" has no default in INITIAL_FORM`)
  }
  // `available` is the one with a meaning rather than an emptiness: a
  // whole-home listing is one thing to rent, and the public page reads this
  // number directly, so it may never default to 0 ("Join waitlist").
  assert(Number(INITIAL_FORM.available) >= 1, 'available defaults below 1 — the listing would publish as full')
})

check('every advanced field is actually rendered in the optional panel', () => {
  const [, panel] = page.split('Advanced details — all optional')
  assert(panel, 'the wizard page no longer has an advanced panel')
  for (const field of ADVANCED_FIELDS) {
    assert(
      panel.includes(`set('${field}'`),
      `"${field}" is advanced in the model but has no input in the panel`,
    )
  }
})

check('no advanced field is asked for before the review step', () => {
  const [beforePanel] = page.split('Advanced details — all optional')
  for (const field of ADVANCED_FIELDS) {
    // `move_in_date` is read (for the school-year hint) but must not be *set*
    // anywhere earlier.
    assert(
      !beforePanel.includes(`set('${field}'`),
      `"${field}" is collected before the review step — it belongs in the optional panel`,
    )
  }
})

/* ── The essentials are genuinely checked ─────────────────────────────────── */

check('each essential blocks the wizard when blank', () => {
  const cases = [
    ['listing_type', minimalForm({ listing_type: null })],
    ['unit_type', minimalForm({ unit_type: null })],
    ['name', minimalForm({ name: '   ' })],
    ['address', minimalForm({ address: '' })],
    ['asu_distance', minimalForm({ asu_distance: '' })],
    ['beds', minimalForm({ beds: '' })],
    ['baths', minimalForm({ baths: '' })],
    ['price', minimalForm({ price: '' })],
  ]
  for (const [field, form] of cases) {
    assert(errorsFor(form).includes(field), `a blank ${field} publishes`)
  }
})

check('a price of zero is not a price', () => {
  assert(errorsFor(minimalForm({ price: '0' })).includes('price'), '$0/mo passes as rent')
  assert(errorsFor(minimalForm({ price: 'abc' })).includes('price'), 'a non-number passes as rent')
})

check('a sublease must say when it starts AND when it ends', () => {
  // Both ends, because both are what a student actually asks of a sublease:
  // "can I move in before my own lease starts" and "am I out before the
  // fall". The end date has always been required here; the start date was
  // not, which is why most of the subleases in the database cannot say when
  // they begin.
  const noEnd = minimalForm({ listing_type: 'sublease', move_in_date: '2027-01-05', lease_end_date: '' })
  assert(errorsFor(noEnd).includes('lease_end_date'), 'a sublease with no end date publishes')

  const noStart = minimalForm({ listing_type: 'sublease', move_in_date: '', lease_end_date: '2027-05-31' })
  assert(errorsFor(noStart).includes('move_in_date'), 'a sublease with no move-in date publishes')

  const backwards = minimalForm({ listing_type: 'sublease', move_in_date: '2027-05-31', lease_end_date: '2027-01-05' })
  assert(errorsFor(backwards).includes('lease_end_date'), 'a sublease that ends before it starts publishes')

  assert(
    canPublish(minimalForm({ listing_type: 'sublease', move_in_date: '2027-01-05', lease_end_date: '2027-05-31' }), ONE_ROOM),
    'a complete sublease is blocked',
  )

  // A standard rental is nudged, never blocked: plenty are open-ended, and
  // refusing to publish one would be a policy nobody asked for.
  assert(
    canPublish(minimalForm({ move_in_date: '', lease_end_date: '' }), ONE_ROOM),
    'a standard rental with no term is blocked',
  )
})

check('a sublease is measured in bedrooms like everything else', () => {
  // It used to skip bedrooms and bathrooms entirely and ask "rooms you're
  // subleasing" into `roommates_count` — so a room in a 4-bedroom house was
  // published as a 1-bedroom home.
  const noBeds = minimalForm({
    listing_type: 'sublease', move_in_date: '2027-01-05', lease_end_date: '2027-05-31', beds: '', baths: '',
  })
  const errs = errorsFor(noBeds)
  assert(errs.includes('beds'), 'a sublease can publish without saying how many bedrooms the place has')
  assert(errs.includes('baths'), 'a sublease can publish without a bathroom count')

  // And it cannot offer more bedrooms than the place has.
  const tooMany = minimalForm({ beds: '4', bedrooms_offered: '5' })
  assert(errorsFor(tooMany).includes('bedrooms_offered'), 'a listing can offer more bedrooms than it has')
})

check('a by-room listing needs every room named and priced', () => {
  const byRoom = minimalForm({ rental_mode: 'by_room', price: '' })
  const half = [{ name: 'Room A', price: '700', is_available: true }, { name: '', price: '', is_available: true }]
  const errs = Object.keys(validateStep('essentials', byRoom, half))
  assert(errs.includes('room_name_1') && errs.includes('room_price_1'), 'a blank room row publishes')
  assert(canPublish(byRoom, ONE_ROOM), 'a fully priced by-room listing is blocked')
  // The single rent box is not asked for in by-room mode, so it must not be
  // what blocks it either.
  assert(!errs.includes('price'), 'by-room mode still demands the whole-home rent box')
})

/* ── Photos are urged, never required ─────────────────────────────────────── */

check('photos never block publishing', () => {
  assert(Object.keys(validateStep('photos', { ...INITIAL_FORM }, [])).length === 0, 'the photo step can fail')
  assert(canPublish(minimalForm(), ONE_ROOM), 'a listing with no photos cannot be published')
})

check('a listing with no photos is never called complete', () => {
  const full = minimalForm({
    description: 'x'.repeat(50), move_in_date: '2027-08-01', sqft: '1100',
    lease_term: 'twelve_months', room_share: 'entire_place',
  })
  const none = listingStrength(full, ONE_ROOM, 0)
  assert(none.pct < 75, `a photoless listing scores ${none.pct}% — too close to finished`)
  assert(none.gaps.length > 0, 'a photoless listing reports no gaps')
  assert(none.gaps[0].step === 'photos', 'the biggest gap on a photoless listing is not photos')

  const some = listingStrength(full, ONE_ROOM, PHOTO_TARGET)
  assert(some.pct > none.pct, 'uploading photos does not raise the score')
  assert(some.pct >= 90, `a complete listing only scores ${some.pct}%`)
})

check('photos outweigh every other single answer', () => {
  const items = listingStrength(minimalForm(), ONE_ROOM, 0).items
  const photo = items.find(i => i.step === 'photos')
  const heaviestOther = Math.max(...items.filter(i => i.step !== 'photos').map(i => i.weight))
  assert(photo.weight > heaviestOther, 'a text field weighs as much as the photo set')
})

check('the photo step says something different at each count', () => {
  const empty = photoCoaching(0)
  assert(empty.tone === 'empty', 'zero photos does not read as empty')
  assert(/grey/i.test(empty.detail), 'the empty case no longer says what the search card looks like')
  assert(photoCoaching(1).tone === 'thin', 'one photo reads as a finished set')
  assert(photoCoaching(PHOTO_MINIMUM).tone === 'good', `${PHOTO_MINIMUM} photos still reads as thin`)
  assert(photoCoaching(PHOTO_TARGET).tone === 'good', 'a full set does not read as good')
})

check('the shot list covers a whole home', () => {
  assert(SHOT_LIST.length >= PHOTO_TARGET, 'fewer suggested shots than the target photo count')
  const text = SHOT_LIST.map(s => s.shot.toLowerCase()).join(' ')
  for (const room of ['bedroom', 'kitchen', 'bathroom']) {
    assert(text.includes(room), `the shot list never mentions the ${room}`)
  }
  for (const s of SHOT_LIST) {
    assert(s.why.trim().length > 0, `"${s.shot}" is suggested with no reason given`)
  }
})

/* ── No invented figures ──────────────────────────────────────────────────── */

check('no "why this matters" copy claims a measured uplift', () => {
  // We publish no conversion data, so a multiplier or a percentage in this copy
  // is by definition invented.
  const banned = [
    /\d+\s*(?:×|x)\s*(?:more|as many|the)/i,
    /\d+\s*%/,
    /\d+\s*times\s+(?:more|as)/i,
    /\b(?:average|typically)\s+\d/i,
  ]
  for (const line of allWhyCopy()) {
    for (const re of banned) {
      assert(!re.test(line), `invented figure in: "${line}"`)
    }
  }
})

check('the wizard page carries no uplift claim either', () => {
  assert(!/\d+\s*(?:×|x)\s*more/i.test(page), 'the wizard page claims a multiplier on leads')
  assert(!/\d+\s*%\s*more/i.test(page), 'the wizard page claims a percentage uplift')
})

/* ── Shape of the flow ────────────────────────────────────────────────────── */

check('the flow is four steps, review last', () => {
  assert(STEP_IDS.length === 4, `the wizard has ${STEP_IDS.length} steps — it was shortened to four on purpose`)
  assert(STEP_IDS[STEP_IDS.length - 1] === 'review', 'review is not the last step')
  assert(STEP_IDS.indexOf('photos') === STEP_IDS.length - 2, 'photos is not the step before review')
})

console.log(
  failures === 0
    ? '\nAll listing-wizard checks passed.\n'
    : `\n${failures} listing-wizard check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
