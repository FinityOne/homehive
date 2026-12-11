/**
 * Proves the school-year pill names the year the landlord picked, and that the
 * year a date falls in is computed the same way everywhere.
 *
 * Worth a script because both halves fail silently. The pill is a confident
 * sentence on a public listing — "2027–2028 school year" — and nothing on the
 * page contradicts it when it is a year off. A student who signs for the wrong
 * August does not discover it until they arrive.
 *
 * The trap it pins: `new Date('2027-07-01')` is parsed as UTC midnight, which
 * in Phoenix is June 30th — one day earlier, and across the July boundary that
 * is a different *school year*. Anything deriving a year from a bare date
 * column has to parse the string, not hand it to the Date constructor.
 *
 * Run: npm run verify:school-year
 */
const {
  schoolYearLabel, schoolYearLongLabel, schoolYearForDate,
  schoolYearForDateString, schoolYearOptions, schoolYearOptionsFor,
} = await import('../src/lib/schoolYear.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

// ── Labels are derived, never stored ────────────────────────────────────────

check('a start year names its span',        schoolYearLabel(2027), '2027–2028')
check('the long form says what it is',      schoolYearLongLabel(2027), '2027–2028 school year')
check('and it rolls over a decade',         schoolYearLabel(2029), '2029–2030')
check('en dash, not a hyphen',              schoolYearLabel(2027).includes('–'), true)

// ── Which school year a day belongs to ──────────────────────────────────────

check('August starts the new year',   schoolYearForDateString('2027-08-09'), 2027)
check('so does July',                 schoolYearForDateString('2027-07-01'), 2027)
check('June still belongs to the old one', schoolYearForDateString('2027-06-30'), 2026)
check('and the spring term does too', schoolYearForDateString('2028-01-09'), 2027)
check('as does graduation in May',    schoolYearForDateString('2028-05-11'), 2027)

// The UTC trap: a bare date must not be run through `new Date(str)`, which
// would read July 1st as June 30th for anyone west of Greenwich and hand back
// the previous school year.
check('July 1st is not dragged back a year by UTC', schoolYearForDateString('2027-07-01'), 2027)
check('…which is what the Date constructor would have done',
  schoolYearForDate(new Date('2027-07-01')) === 2027, false)

check('no date is no answer, not this year', schoolYearForDateString(null), null)
check('nor is an empty string',              schoolYearForDateString(''), null)
check('a stored label is not a date',        schoolYearForDateString('2027-2028'), null)
check('and neither is junk',                 schoolYearForDateString('not a date'), null)

// ── The dropdown moves forward on its own ───────────────────────────────────

const inTerm = new Date('2026-12-11T12:00:00Z')
check('a December in the 2026-2027 year offers it, one back and three on',
  schoolYearOptions(inTerm), [2025, 2026, 2027, 2028, 2029])
check('and come the next August the window has moved',
  schoolYearOptions(new Date('2027-08-20T12:00:00Z')), [2026, 2027, 2028, 2029, 2030])

// A year already on a listing stays selectable even once it ages out, or
// opening the editor would quietly repoint the pill at a different year.
check('an aged-out stored year is still offered',
  schoolYearOptionsFor(2019, inTerm), [2019, 2025, 2026, 2027, 2028, 2029])
check('a stored year inside the window is not duplicated',
  schoolYearOptionsFor(2027, inTerm), [2025, 2026, 2027, 2028, 2029])
check('and no stored year changes nothing',
  schoolYearOptionsFor(null, inTerm), [2025, 2026, 2027, 2028, 2029])

// ── Report ──────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ the pill label is derived from the stored start year, and a bare date never slips a school year via UTC')
