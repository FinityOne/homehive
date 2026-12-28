/**
 * Proves a listing says what a renter is signing up for — and that every door
 * into the product asks the same questions in the same words.
 *
 * Three failures this exists to stop coming back.
 *
 * **The dropped answers.** The public form collected a lease length and a room
 * share from the day it shipped, and `publishDraftForOwner` threw both away
 * because `properties` had no column for either. Nothing failed, nothing
 * logged, and the data simply did not arrive. So the mapping is asserted
 * field by field: if a column stops being carried across, this fails.
 *
 * **The two columns.** `available_from` and `sublease_start_date` were the
 * same fact under two names, so a surface reading one of them showed nothing
 * for half the catalogue, and the landlord's own page wrote whichever one the
 * listing type picked — blanking the date when the type changed. Nothing may
 * reference the dropped names again.
 *
 * **The misused one.** `roommates_count` means "people already living there"
 * everywhere except the landlord wizard, which labelled it "rooms you're
 * subleasing" — publishing a room in a 4-bedroom house as a 1-bedroom home.
 *
 * Run: npm run verify:lease-terms
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const {
  LEASE_TERMS, ROOM_SHARE_OPTIONS, hasFixedTerm, leaseGaps, leaseFactsComplete,
  occupancySummary, shareChip, termAdvice, termMonths, termOrderError,
  termSummary, availabilitySummary, formatTermDate, leaseTermLabel,
} = await import('../src/lib/leaseTerms.ts')

const { draftToPropertyInput, validateDraft, EMPTY_DRAFT, LEASE_LENGTHS, ROOM_SHARES } =
  await import('../src/lib/listingDrafts.ts')

const { validateStep, INITIAL_FORM } = await import('../src/lib/listingWizard.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const checkThat = (name, ok, detail = '') => {
  ;(ok ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}

// ── THE VOCABULARY IS SHARED, NOT COPIED ─────────────────────────────────────

check('the lease lengths are the public form\'s, exactly',
  [...LEASE_TERMS].map(t => t.value).sort(),
  [...LEASE_LENGTHS].map(o => o.value).sort())

check('the room shares are too',
  [...ROOM_SHARE_OPTIONS].map(o => o.value).sort(),
  [...ROOM_SHARES].map(o => o.value).sort())

// Every value has to survive the database's check constraint, which is the
// one place the words are pinned outside TypeScript.
const MIGRATION = readFileSync(
  new URL('../supabase/migrations/20261229000000_lease_terms_and_sharing.sql', import.meta.url), 'utf8')

for (const t of LEASE_TERMS) {
  checkThat(`the database allows the lease term "${t.value}"`, MIGRATION.includes(`'${t.value}'`))
}
for (const o of ROOM_SHARE_OPTIONS) {
  checkThat(`the database allows the room share "${o.value}"`, MIGRATION.includes(`'${o.value}'`))
}

// ── THE DROPPED ANSWERS ──────────────────────────────────────────────────────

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
  lease_length: 'semester',
  room_share: 'private_room',
  asu_distance: 1.3,
  roommates_staying: 3,
  title: 'Room in a 4bd apartment',
  address: '123 E Apache Blvd, Tempe',
  complex_name: null,
  description: '',
  ...over,
})

{
  const p = draftToPropertyInput(draft())
  check('the lease length reaches the property', p.lease_term, 'semester')
  check('the room share reaches the property', p.room_share, 'private_room')
  check('the move-in date reaches the property', p.available_from, '2027-01-05')
  check('the end date reaches the property', p.lease_end_date, '2027-08-01')
  // The fraction that tells a room from the house it is in.
  check('the whole place\'s bedroom count survives', p.beds, 4)
  check('…and so does the part of it on offer', p.available, 1)
  // The one that was being misused.
  check('roommates_count is PEOPLE, not rooms', p.roommates_count, 3)
}

{
  // A standard rental answers "how long" with a named term, not with the
  // sublease form's end date.
  const p = draftToPropertyInput(draft({ post_kind: 'whole_place', lease_length: 'twelve_months' }))
  check('a whole-place post carries its named term', p.lease_term, 'twelve_months')
  check('…and invents no end date', p.lease_end_date, null)
}

// ── WHAT A SUBLEASE MAY NOT LEAVE OUT ────────────────────────────────────────

const sub = (over = {}) => ({
  listing_type: 'sublease',
  available_from: '2027-01-05',
  lease_end_date: '2027-05-31',
  ...over,
})

check('a complete sublease has no gaps', leaseGaps(sub()).map(g => g.field), [])
check('a sublease with no start date is blocked',
  leaseGaps(sub({ available_from: null })).map(g => g.field), ['available_from'])
check('a sublease with no end date is blocked',
  leaseGaps(sub({ lease_end_date: null })).map(g => g.field), ['lease_end_date'])
check('a lease takeover is held to the same bar',
  leaseGaps({ listing_type: 'lease_transfer' }).map(g => g.field),
  ['available_from', 'lease_end_date'])

// The line that is the product promise: a standard rental is nudged, never
// blocked. Plenty of them are genuinely open-ended.
check('a standard rental with no term is NOT blocked',
  leaseGaps({ listing_type: 'standard_rental' }).map(g => g.field), [])
checkThat('…but it is told what it is missing',
  termAdvice({ listing_type: 'standard_rental' }).length >= 2)
checkThat('a complete listing is advised of nothing about its term',
  !termAdvice({
    listing_type: 'standard_rental', available_from: '2027-08-01',
    lease_term: 'twelve_months', room_share: 'entire_place',
  }).some(a => a.includes('how long')))

checkThat('leaseFactsComplete agrees with leaseGaps', leaseFactsComplete(sub()))

check('a term that ends before it starts is caught',
  termOrderError({ available_from: '2027-08-01', lease_end_date: '2027-01-05' }) !== null, true)
check('…and one that ends on the day it starts is too',
  termOrderError({ available_from: '2027-08-01', lease_end_date: '2027-08-01' }) !== null, true)
check('a sane term passes', termOrderError(sub()), null)

// ── EVERY DOOR ASKS THE SAME QUESTIONS ───────────────────────────────────────

{
  // The landlord wizard.
  const form = {
    ...INITIAL_FORM,
    listing_type: 'sublease', unit_type: 'apartment',
    name: 'Room near campus', address: '1 E Apache Blvd, Tempe',
    asu_distance: '0.8', beds: '4', baths: '2', price: '650',
  }
  const errs = Object.keys(validateStep('essentials', form, []))
  checkThat('the wizard blocks a sublease with no move-in date', errs.includes('move_in_date'))
  checkThat('…and with no end date', errs.includes('lease_end_date'))

  const done = Object.keys(validateStep('essentials', {
    ...form, move_in_date: '2027-01-05', lease_end_date: '2027-05-31',
  }, []))
  check('…and lets a complete one through', done, [])
}

{
  // The public form.
  const filled = {
    ...EMPTY_DRAFT,
    post_kind: 'sublease', total_bedrooms: 4, bedrooms_offered: 1, rent: 650,
    address: '123 E Apache Blvd, Tempe', first_name: 'Maya', email: 'maya@asu.edu',
    available_from: '2027-01-05', term_end: '2027-05-31',
  }
  check('the public form lets a complete sublease through', Object.keys(validateDraft(filled)), [])
  checkThat('…blocks one with no move-in date',
    'available_from' in validateDraft({ ...filled, available_from: '' }))
  checkThat('…and blocks one with no end date',
    'term_end' in validateDraft({ ...filled, term_end: '' }))
}

// ── HOW IT READS ─────────────────────────────────────────────────────────────

check('both dates read as a span and its length',
  termSummary({ available_from: '2027-08-15', lease_end_date: '2028-05-20' }),
  'Aug 15 → May 20 · 9 months')
check('an academic year says so instead of counting',
  termSummary({ available_from: '2027-08-15', lease_end_date: '2028-05-20', lease_term: 'academic_year' }),
  'Aug 15 → May 20 · Academic year')
check('an end alone', termSummary({ lease_end_date: '2028-05-20' }), 'Through May 20')
check('a start alone', termSummary({ available_from: '2027-08-15' }), 'From Aug 15')
check('a name alone', termSummary({ lease_term: 'twelve_months' }), '12 months')
check('nothing prints nothing, never a dash', termSummary({}), '')

// A surface that already printed the move-in date does not print it twice.
check('a shown start is not repeated',
  termSummary({ available_from: '2027-08-15', lease_end_date: '2028-05-20' }, { startShown: true }),
  'Through May 20 · 9 months')
check('…and a start-only term collapses to its name',
  termSummary({ available_from: '2027-08-15', lease_term: 'twelve_months' }, { startShown: true }),
  '12 months')
check('…to nothing when there is no name either',
  termSummary({ available_from: '2027-08-15' }, { startShown: true }), '')

check('9 whole months, not 9-and-a-bit', termMonths('2027-08-15', '2028-05-20'), 9)
check('a backwards span has no length', termMonths('2028-05-20', '2027-08-15'), null)

// The date bug this codebase has hit before: `new Date('2027-08-15')` is
// midnight UTC, which is the 14th in Phoenix.
check('a date is not shifted a day by the reader\'s timezone',
  formatTermDate('2027-08-15'), 'Aug 15')

check('a past move-in date is "available now"',
  availabilitySummary({ available_from: '2020-01-01' }, '2027-01-01'), 'Available now')
check('a future one names the day',
  availabilitySummary({ available_from: '2027-08-15' }, '2027-01-01'), 'Available Aug 15')

// ── ONE OF FOUR ──────────────────────────────────────────────────────────────

check('a room in a house says which fraction of it',
  occupancySummary({ beds: 4, available: 1, room_share: 'private_room', roommates_count: 3 }),
  '1 of 4 bedrooms · private bedroom · 3 roommates')
check('…and the chip says it shorter', shareChip({ beds: 4, available: 1 }), '1 of 4 bd')
check('a whole place says it is whole',
  occupancySummary({ beds: 2, available: 1, room_share: 'entire_place' }), 'Entire 2 bedroom')
check('"1 of 1" is noise and is not printed',
  shareChip({ beds: 1, available: 1, room_share: 'private_room' }), 'Private room')
check('a listing that never said prints nothing', occupancySummary({}), '')
check('…and offers no chip', shareChip({}), null)

// ── THE OLD COLUMN NAMES ARE GONE ────────────────────────────────────────────

const SKIP = new Set(['node_modules', '.next', '.git', 'dist', '.claude'])
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|mjs|sql)$/.test(entry)) out.push(full)
  }
  return out
}

const repoRoot = new URL('..', import.meta.url).pathname
const offenders = []
for (const file of [...walk(join(repoRoot, 'src')), ...walk(join(repoRoot, 'scripts'))]) {
  // This file names the old columns on purpose, to look for them.
  if (file.endsWith('verify-lease-terms.mjs')) continue
  const text = readFileSync(file, 'utf8')
  // A comment explaining the consolidation is allowed to name the old column;
  // reading one is not. Only non-comment lines count.
  for (const [i, line] of text.split('\n').entries()) {
    const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '')
    if (/sublease_start_date|sublease_end_date/.test(code)) {
      offenders.push(`${file.replace(repoRoot, '')}:${i + 1}`)
    }
  }
}
checkThat('nothing reads the pre-consolidation column names',
  offenders.length === 0, offenders.slice(0, 5).join(', '))

// And the wizard must not label `roommates_count` as a room count again.
const WIZARD_PAGE = readFileSync(
  new URL('../src/app/(app)/landlord/listings/new/page.tsx', import.meta.url), 'utf8')
// The LABEL, not a comment explaining why the label changed.
checkThat('the wizard no longer calls roommates_count a room count',
  !/field-label">\s*Rooms you/i.test(WIZARD_PAGE))
checkThat('…and asks for bedrooms on every listing type',
  /Bedrooms in the whole place/.test(WIZARD_PAGE))

// ── REPORT ───────────────────────────────────────────────────────────────────

console.log(`\n✅ ${pass.length} passed`)
if (fail.length) {
  console.log(`\n❌ ${fail.length} FAILED:\n`)
  for (const f of fail) console.log(`   • ${f}`)
  process.exit(1)
}
console.log('\nA listing says when it starts, when it ends, how long it runs and how much of the place it is.\n')
