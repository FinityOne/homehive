/**
 * Proves the locked-lead email withholds what it promises to withhold.
 *
 * This email is the only thing the free tier sells with, and it fails in two
 * opposite directions. Leak a contact detail and the plan has nothing left to
 * sell; blank the email so thoroughly that it reads as a marketing drip and the
 * landlord stops opening it. So the masks are tested as code rather than read
 * as copy: the student's name, email local-part and phone digits must not
 * appear in the rendered HTML, and the parts that make it believable — the
 * email domain, the area code, the move-in month, the listing — must.
 *
 * Run: npm run verify:lead-teaser
 */
const { renderLeadTeaserEmail, maskName, maskEmail, maskPhone, maskMoveIn } =
  await import('../src/lib/leadInterestEmails.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

// ── The masks themselves ───────────────────────────────────────────────────
check('a name keeps only its initial', maskName('Jordan'), 'J•••••')
check('a one-letter name still masks', maskName('J'), 'J•••')
check('a missing name is all blanks', maskName(undefined), '•••••')
check('a long name does not leak its length', maskName('Bartholomew'), 'B••••••')

check('an email keeps its domain', maskEmail('jordan@asu.edu'), 'j•••••@asu.edu')
check('a short local part still masks', maskEmail('j@asu.edu'), 'j•••@asu.edu')
check('junk is fully blank', maskEmail('not-an-email'), '•••••@•••••')
check('an absent email is fully blank', maskEmail(undefined), '•••••@•••••')

check('a phone keeps its area code', maskPhone('(480) 555-1234'), '(480) •••-••••')
check('formatting does not matter', maskPhone('480-555-1234'), '(480) •••-••••')
check('a +1 number reads from the end', maskPhone('+1 480 555 1234'), '(480) •••-••••')
check('too few digits is fully blank', maskPhone('5551234'), '•••-•••-••••')
check('no phone is fully blank', maskPhone(''), '•••-•••-••••')

check('a move-in softens to its month', maskMoveIn('2027-08-14'), 'August 2027')
check('and does not drift a timezone', maskMoveIn('2027-01-01'), 'January 2027')
check('free text is kept as written', maskMoveIn('ASAP'), 'ASAP')
check('nothing stated says so', maskMoveIn(''), 'Not stated')

// ── The rendered email ─────────────────────────────────────────────────────
const opts = {
  to: 'owner@example.com',
  landlordFirstName: 'Priya',
  propertyName: 'Palm & Ash',
  propertyAddress: '1402 S Ash Ave, Tempe',
  leadFirstName: 'Jordan',
  leadEmail: 'jordan.reyes@asu.edu',
  leadPhone: '(480) 555-1234',
  moveInDate: '2027-08-14',
  waitingLeads: 3,
  subscribeUrl: 'https://homehive.live/landlord/subscribe?from=lead',
  listingUrl: 'https://homehive.live/homes/palm-ash',
  stats: {
    topListingLeads: 0, medianListingLeads: 0, totalLeads: 0,
    distinctRenters: 214, siteVisits: 0, tours: 0, liveListings: 0,
  },
}
const { subject, html } = renderLeadTeaserEmail(opts)

// Nothing identifying survives. Each of these is a separate check so a
// failure names the field that leaked.
for (const [what, needle] of [
  ['the first name', 'Jordan'],
  ['the email local part', 'jordan.reyes'],
  ['the whole email', 'jordan.reyes@asu.edu'],
  ['the phone digits', '555-1234'],
  ['the exact move-in day', '2027-08-14'],
]) {
  check(`${what} never appears`, html.includes(needle), false)
}

// ...but the believable parts do.
for (const [what, needle] of [
  ['the masked email keeps asu.edu', 'asu.edu'],
  ['the area code', '(480)'],
  ['the move-in month', 'August 2027'],
  ['the listing name', 'Palm &amp; Ash'],
  ['the subscribe link', 'subscribe?from=lead'],
  ['the public listing link', '/homes/palm-ash'],
  ['the real platform figure', '214'],
]) {
  check(what, html.includes(needle), true)
}

check('the subject names the landlord and the home',
  subject, 'Priya, someone wants Palm & Ash')
check('three waiting leads are counted in the button',
  html.includes('Unlock all 3 leads'), true)

// A single lead must not be pluralised, and must not claim a queue.
const one = renderLeadTeaserEmail({ ...opts, waitingLeads: 1 })
check('one lead reads as one', one.html.includes('Unlock this lead'), true)
check('and claims no queue', one.html.includes('inquiries waiting'), false)

// With no stats we say nothing about the platform rather than rounding up.
const bare = renderLeadTeaserEmail({ ...opts, stats: undefined })
check('no figure means no claim', bare.html.includes('students have inquired'), false)

// The escape hatch: a listing name with HTML in it must not render as HTML.
const hostile = renderLeadTeaserEmail({ ...opts, propertyName: '<script>x</script>' })
check('a listing name cannot inject markup', hostile.html.includes('<script>x'), false)

// ── Report ────────────────────────────────────────────────────────────────
console.log(`\n${pass.length} passed`)
if (fail.length) {
  console.log(`\n${fail.length} FAILED:`)
  for (const f of fail) console.log(`  ✗ ${f}`)
  process.exit(1)
}
console.log('✓ the locked-lead email withholds the contact details and keeps the proof\n')
