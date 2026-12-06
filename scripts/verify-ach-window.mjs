/**
 * The bank-transfer deadline, asserted.
 *
 * One rule — a transfer must be submitted at least ACH_LEAD_DAYS days before
 * the due date — in one function, read by the payment sheet, the payment API
 * and four email templates. These are the cases that have to keep holding:
 *
 *   • The boundary is inclusive and counted in calendar days in the property's
 *     timezone. Rent due 1 January may be sent by bank transfer on 27 December
 *     and not on the 28th. An off-by-one here is either a tenant refused the
 *     cheap option they were entitled to, or a debit that cannot land in time.
 *   • Past due is closed. That is most of the money this platform chases.
 *   • A late fee has no due date, and a basket containing one is card only —
 *     one payment is one debit, so the soonest deadline governs the whole
 *     selection. This is the case a stale page would otherwise use to smuggle
 *     an overdue month through behind a future one.
 *   • The timezone is Phoenix, not UTC. `toISOString()` on the evening of the
 *     27th is already the 28th, which would close the window half a day early
 *     for every tenant on the west coast.
 */
const {
  achEligibility, achAllowedForDueDate, achCutoffDate, daysUntilDue,
  achEmailNote, achFooterNote, ACH_LEAD_DAYS,
} = await import('../src/lib/rentPayments.ts')

let failures = 0
const ok = (name, cond, detail = '') => {
  if (cond) { console.log(`  ✓ ${name}`) }
  else { failures += 1; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}

/** Noon Phoenix on a given date, so the day is unambiguous. */
const at = (d) => new Date(`${d}T19:00:00Z`)

console.log('\nBank-transfer window')
console.log(`  lead days: ${ACH_LEAD_DAYS}`)

// ── The boundary ───────────────────────────────────────────────────────────
ok('cutoff for Jan 1 is Dec 27', achCutoffDate('2027-01-01') === '2026-12-27',
  achCutoffDate('2027-01-01'))
ok('allowed exactly 5 days out', achAllowedForDueDate('2027-01-01', at('2026-12-27')))
ok('closed 4 days out', !achAllowedForDueDate('2027-01-01', at('2026-12-28')))
ok('allowed well ahead', achAllowedForDueDate('2027-01-01', at('2026-12-01')))
ok('closed on the due date itself', !achAllowedForDueDate('2027-01-01', at('2027-01-01')))
ok('closed past due', !achAllowedForDueDate('2026-12-01', at('2026-12-06')))
ok('no due date is never allowed', !achAllowedForDueDate(null, at('2026-12-01')))

// ── Phoenix, not UTC ───────────────────────────────────────────────────────
// 7pm Phoenix on 27 December is 02:00Z on the 28th. The window is open: the
// date where the rent is due is still the 27th.
ok('late evening on the cutoff day is still open',
  achAllowedForDueDate('2027-01-01', new Date('2026-12-28T02:00:00Z')))
ok('daysUntilDue counts calendar days in Phoenix',
  daysUntilDue('2027-01-01', new Date('2026-12-28T02:00:00Z')) === 5,
  String(daysUntilDue('2027-01-01', new Date('2026-12-28T02:00:00Z'))))

// ── A whole basket ─────────────────────────────────────────────────────────
const far = achEligibility(['2027-02-01', '2027-03-01'], at('2026-12-06'))
ok('a basket of future months is allowed', far.allowed === true)
ok('… and reports the soonest as the governing date', far.soonestDueDate === '2027-02-01')
ok('… with no reason attached', far.reason === null)

const mixed = achEligibility(['2027-02-01', null], at('2026-12-06'))
ok('a late fee in the basket closes it', mixed.allowed === false)
ok('… and says why', typeof mixed.reason === 'string' && mixed.reason.includes('owed now'),
  String(mixed.reason))

const soon = achEligibility(['2026-12-08'], at('2026-12-06'))
ok('rent due in 2 days is card only', soon.allowed === false)
ok('… and the refusal names the date it closed',
  typeof soon.reason === 'string' && soon.reason.includes('December 3'), String(soon.reason))

const overdue = achEligibility(['2026-11-01'], at('2026-12-06'))
ok('overdue rent is card only', overdue.allowed === false)
ok('… and says it is already past due',
  typeof overdue.reason === 'string' && overdue.reason.includes('past due'), String(overdue.reason))

ok('an empty basket is not payable by transfer',
  achEligibility([], at('2026-12-06')).allowed === false)

// ── The sentences the emails print ─────────────────────────────────────────
const openNote = achEmailNote('2027-01-01', at('2026-12-06'))
ok('email note quotes the cutoff while the window is open',
  openNote.includes('December 27'), openNote)
ok('email note names the 2% saving', openNote.includes('2%'), openNote)

const shutNote = achEmailNote(null, at('2026-12-06'))
ok('email note for money owed now says card only',
  shutNote.includes('Card only') || shutNote.includes('only option'), shutNote)
ok('email note always explains the clearing window',
  shutNote.includes('business days') && openNote.includes('business days'))

ok('footer quotes a date while open',
  achFooterNote('2027-01-01', at('2026-12-06')).includes('December 27'))
ok('footer says card only when shut',
  achFooterNote(null, at('2026-12-06')).toLowerCase().includes('card only'))

console.log(failures === 0 ? '\nAll bank-transfer window checks passed.\n' : `\n${failures} failed.\n`)
process.exit(failures === 0 ? 0 : 1)
