/**
 * The bank-transfer deadline, asserted.
 *
 * One rule — a transfer must be submitted at least ACH_LEAD_DAYS days before
 * the due date — in one function, read by the payment sheet, the payment API
 * and four email templates. These are the cases that have to keep holding:
 *
 *   • The boundary is inclusive and counted in calendar days in the property's
 *     timezone. Rent due 1 March may be sent by bank transfer on 24 February
 *     and not on the 25th. An off-by-one here is either a tenant refused the
 *     cheap option they were entitled to, or a debit that cannot land in time.
 *   • Past due is closed. That is most of the money this platform chases.
 *   • A late fee has no due date, and a basket containing one is card only —
 *     one payment is one debit, so the soonest deadline governs the whole
 *     selection. This is the case a stale page would otherwise use to smuggle
 *     an overdue month through behind a future one.
 *   • The timezone is Phoenix, not UTC. `toISOString()` on the evening of the
 *     24th is already the 25th, which would close the window half a day early
 *     for every tenant on the west coast.
 *
 * And the one-time allowance on top of it (see ACH_GRACE_UNTIL):
 *
 *   • While it runs, a charge with a due date is payable by bank transfer
 *     however close or past that date is — and `grace` says so, so no surface
 *     quotes the 5-day rule at a tenant it is not being applied to.
 *   • It never reaches a late fee. Clearing time is not why those are card
 *     only.
 *   • It expires on its own. The standing rule has to be back in force the day
 *     after, with no code change — so the tests below check the same dates on
 *     both sides of it.
 */
const {
  achEligibility, achAllowedForDueDate, achCutoffDate, daysUntilDue,
  achEmailNote, achFooterNote, achGraceActive, achPolicyNotice,
  ACH_LEAD_DAYS, ACH_GRACE_UNTIL, ACH_POLICY_EFFECTIVE_FROM,
} = await import('../src/lib/rentPayments.ts')

let failures = 0
const ok = (name, cond, detail = '') => {
  if (cond) { console.log(`  ✓ ${name}`) }
  else { failures += 1; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}

/** Noon Phoenix on a given date, so the day is unambiguous. */
const at = (d) => new Date(`${d}T19:00:00Z`)

console.log('\nBank-transfer window')
console.log(`  lead days: ${ACH_LEAD_DAYS}   allowance through: ${ACH_GRACE_UNTIL}`)

// ── The standing rule ──────────────────────────────────────────────────────
// Deliberately tested on a cycle *after* the allowance, which is the regime
// that outlives it. March rent, judged in February 2027.
ok('cutoff for Mar 1 is Feb 24', achCutoffDate('2027-03-01') === '2027-02-24',
  achCutoffDate('2027-03-01'))
ok('allowed exactly 5 days out', achAllowedForDueDate('2027-03-01', at('2027-02-24')))
ok('closed 4 days out', !achAllowedForDueDate('2027-03-01', at('2027-02-25')))
ok('allowed well ahead', achAllowedForDueDate('2027-03-01', at('2027-02-01')))
ok('closed on the due date itself', !achAllowedForDueDate('2027-03-01', at('2027-03-01')))
ok('closed past due', !achAllowedForDueDate('2027-02-01', at('2027-02-06')))
ok('no due date is never allowed', !achAllowedForDueDate(null, at('2027-02-01')))

// ── Phoenix, not UTC ───────────────────────────────────────────────────────
// 7pm Phoenix on 24 February is 02:00Z on the 25th. The window is open: the
// date where the rent is due is still the 24th.
ok('late evening on the cutoff day is still open',
  achAllowedForDueDate('2027-03-01', new Date('2027-02-25T02:00:00Z')))
ok('daysUntilDue counts calendar days in Phoenix',
  daysUntilDue('2027-03-01', new Date('2027-02-25T02:00:00Z')) === 5,
  String(daysUntilDue('2027-03-01', new Date('2027-02-25T02:00:00Z'))))

// ── A whole basket ─────────────────────────────────────────────────────────
const far = achEligibility(['2027-04-01', '2027-05-01'], at('2027-02-06'))
ok('a basket of future months is allowed', far.allowed === true)
ok('… and reports the soonest as the governing date', far.soonestDueDate === '2027-04-01')
ok('… with no reason attached', far.reason === null)
ok('… and is not leaning on the allowance', far.grace === false)

const mixed = achEligibility(['2027-04-01', null], at('2027-02-06'))
ok('a late fee in the basket closes it', mixed.allowed === false)
ok('… and says why', typeof mixed.reason === 'string' && mixed.reason.includes('owed now'),
  String(mixed.reason))

const soon = achEligibility(['2027-02-08'], at('2027-02-06'))
ok('rent due in 2 days is card only', soon.allowed === false)
ok('… and the refusal names the date it closed',
  typeof soon.reason === 'string' && soon.reason.includes('February 3'), String(soon.reason))

const overdue = achEligibility(['2027-01-01'], at('2027-02-06'))
ok('overdue rent is card only', overdue.allowed === false)
ok('… and says it is already past due',
  typeof overdue.reason === 'string' && overdue.reason.includes('past due'), String(overdue.reason))

ok('an empty basket is not payable by transfer',
  achEligibility([], at('2027-02-06')).allowed === false)

// ── The one-time allowance ─────────────────────────────────────────────────
console.log('\nThe final allowance')

ok('the allowance is running on its last day', achGraceActive(at(ACH_GRACE_UNTIL)))
ok('… and over the day after', !achGraceActive(at('2027-01-03')))
ok('… and the policy date is the day it ends',
  ACH_POLICY_EFFECTIVE_FROM === ACH_GRACE_UNTIL,
  `${ACH_POLICY_EFFECTIVE_FROM} vs ${ACH_GRACE_UNTIL}`)

// January rent, judged on each day of the allowance. All of these would be
// refused by the standing rule — the cutoff was 27 December.
const janEve = achEligibility(['2027-01-01'], at('2026-12-31'))
ok('rent due tomorrow is allowed inside the allowance', janEve.allowed === true)
ok('… and is flagged as grace', janEve.grace === true)
ok('… with no refusal to print', janEve.reason === null)

const janDue = achEligibility(['2027-01-01'], at('2027-01-01'))
ok('rent due today is allowed inside the allowance', janDue.allowed === true)

const janLast = achEligibility(['2027-01-01'], at('2027-01-02'))
ok('rent one day past due is allowed on the last day of the allowance',
  janLast.allowed === true && janLast.grace === true)

const janAfter = achEligibility(['2027-01-01'], at('2027-01-03'))
ok('… and refused the day after it expires', janAfter.allowed === false)
ok('… with the past-due wording back',
  typeof janAfter.reason === 'string' && janAfter.reason.includes('past due'),
  String(janAfter.reason))

// The allowance waives clearing time and nothing else.
const janFee = achEligibility(['2027-01-01', null], at('2026-12-31'))
ok('a late fee is still card only inside the allowance', janFee.allowed === false)
ok('… and is not flagged as grace', janFee.grace === false)
ok('nothing with no due date is allowed inside the allowance',
  !achAllowedForDueDate(null, at('2026-12-31')))
ok('an empty basket is still not payable inside the allowance',
  achEligibility([], at('2026-12-31')).allowed === false)

// A month already comfortably ahead is allowed on its own merits, not grace.
const ahead = achEligibility(['2027-02-01'], at('2026-12-31'))
ok('a month still outside the window is allowed without grace',
  ahead.allowed === true && ahead.grace === false)

// ── The sentences the emails print ─────────────────────────────────────────
console.log('\nWhat the tenant is told')

const openNote = achEmailNote('2027-03-01', at('2027-02-06'))
ok('email note quotes the cutoff while the window is open',
  openNote.includes('February 24'), openNote)
ok('email note names the 2% saving', openNote.includes('2%'), openNote)

const shutNote = achEmailNote(null, at('2027-02-06'))
ok('email note for money owed now says card only',
  shutNote.includes('Card only') || shutNote.includes('only option'), shutNote)
ok('email note always explains the clearing window',
  shutNote.includes('business days') && openNote.includes('business days'))

ok('footer quotes a date while open',
  achFooterNote('2027-03-01', at('2027-02-06')).includes('February 24'))
ok('footer says card only when shut',
  achFooterNote(null, at('2027-02-06')).toLowerCase().includes('card only'))

// Inside the allowance the note must not quote a cutoff that has passed.
const graceNote = achEmailNote('2027-01-01', at('2026-12-31'))
ok('email note inside the allowance names its last date',
  graceNote.includes('January 2, 2027'), graceNote)
ok('… and does not claim card is the only option',
  !graceNote.includes('Card only'), graceNote)
const graceFooter = achFooterNote('2027-01-01', at('2026-12-31'))
ok('footer inside the allowance offers bank transfer',
  graceFooter.includes('bank transfer') && graceFooter.includes('January 2, 2027'), graceFooter)

// ── The banner ─────────────────────────────────────────────────────────────
const bannerNow = achPolicyNotice(at('2026-12-31'))
ok('the banner runs the allowance copy while it is open', bannerNow.grace === true)
ok('… states the 5-day rule', bannerNow.headline.includes(`${ACH_LEAD_DAYS} days`), bannerNow.headline)
ok('… names the date it takes effect',
  bannerNow.headline.includes('January 2, 2027'), bannerNow.headline)
ok('… and names the last day a bank payment is accepted',
  bannerNow.detail.includes('January 2, 2027'), bannerNow.detail)

const bannerAfter = achPolicyNotice(at('2027-02-06'))
ok('the banner drops to the standing rule afterwards', bannerAfter.grace === false)
ok('… still states the 5-day rule',
  bannerAfter.headline.includes(`${ACH_LEAD_DAYS} days`), bannerAfter.headline)
ok('… and stops naming a date that has passed',
  !bannerAfter.headline.includes('January 2'), bannerAfter.headline)

// ── The due date is not what is moving ─────────────────────────────────────
//
// The rule is one careless reading away from "your rent is now due five days
// earlier", which would have tenants paying a month early or writing in to ask
// what happened to their lease. Both phases must lead with what is unchanged,
// and must not hardcode a due date — they are shown to every tenant on the
// platform and each lease sets its own.
console.log('\nThe due date is not changing')

for (const [label, n] of [['during the allowance', bannerNow], ['afterwards', bannerAfter]]) {
  ok(`${label}: the assurance leads with the due date not changing`,
    /due date is not changing/i.test(n.assurance), n.assurance)
  ok(`${label}: it says only the start of a bank payment moves`,
    /start a bank payment/i.test(n.assurance), n.assurance)
  ok(`${label}: the detail repeats that rent is due on the same day`,
    /still due on the same day/i.test(n.detail), n.detail)
  ok(`${label}: the detail says the whole of that day is still theirs`,
    /whole\s+of that day/i.test(n.detail), n.detail)
  ok(`${label}: the detail says credit lands on submission, not clearing`,
    /credited the day you submit it/i.test(n.detail), n.detail)
  ok(`${label}: the rule is about starting a payment, not about the due date moving`,
    /start it with your bank|started at least/i.test(n.headline), n.headline)
  ok(`${label}: no hardcoded due date in any of it`,
    !/\bdue on the 1st\b|\bthe 1st of\b/i.test(`${n.assurance} ${n.headline} ${n.detail}`))
}

// The email that offers a pay link has to agree with the banner.
const openNote2 = achEmailNote('2027-03-01', at('2027-02-06'))
ok('the open-window email says the rent is still due on its own date',
  openNote2.includes('still due March 1'), openNote2)
const graceNote2 = achEmailNote('2027-01-01', at('2026-12-31'))
ok('the allowance email says the due date itself is not changing',
  /due date itself is not changing/i.test(graceNote2), graceNote2)

console.log(failures === 0 ? '\nAll bank-transfer window checks passed.\n' : `\n${failures} failed.\n`)
process.exit(failures === 0 ? 0 : 1)
