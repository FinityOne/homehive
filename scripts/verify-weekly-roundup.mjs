/**
 * Proves the policy behind the weekly roundup.
 *
 * Worth a script rather than a reading, because every way of getting this wrong
 * is a wrong email to a stranger, every week, and none of them raise an error:
 *
 *   • mailing listings to somebody who has already signed a lease — the single
 *     most obviously wrong email this app could send, and the only thing
 *     stopping it is a date comparison
 *   • selling a plan to a landlord who is already paying for one
 *   • two emails in one week, because the week rolled over on the server's
 *     clock instead of Tempe's
 *   • mailing the same address forever with no ceiling
 *   • landing on top of the activation sequence's pitch
 *   • sending "nothing happened this week", which is how a sending domain
 *     stops being delivered
 *   • telling a landlord "0 students started looking" — a zero in a subject
 *     line, in the one email that is asking somebody for money
 *   • leading with a true but tiny figure ("1 inquiry ... none to yours"),
 *     which reads as "nobody wants your house" during a week that actually
 *     served hundreds of listing views
 *   • "fixing" that by inventing a bigger number, which is a false statement
 *     of fact in a commercial email and checkable by the recipient
 *   • promising a renter matches when the email contains none
 *   • claiming supply is scarce when it is not
 *
 * `chooseWeeklyRoundup` is the only thing that decides, so proving it here
 * proves the cron. The render checks are narrower but just as load-bearing:
 * they pin the claims the copy makes to the facts that were passed in.
 *
 * Run: npm run verify:roundup
 */
const {
  chooseWeeklyRoundup,
  renderWeeklyRoundup,
  weekStartOf,
  ROUNDUP_CATEGORY,
  MAX_SENDS,
  MIN_AGE_DAYS,
  MAX_RENTER_AGE_DAYS,
  ACTIVATION_QUIET_DAYS,
  SCARCE_LISTING_CEILING,
  OWN_LEADS_WINDOW_DAYS,
  EMPTY_FACTS,
  subjectFor,
  SUBJECT_FLOOR,
} = await import('../src/lib/weeklyRoundup.ts')

// Read as text as well as imported: two of the checks below are about what the
// module may not contain (randomness, a hardcoded floor-raiser), which cannot
// be asked of the exported functions.
const { readFileSync } = await import('node:fs')
const ROUNDUP_SOURCE = readFileSync(
  new URL('../src/lib/weeklyRoundup.ts', import.meta.url), 'utf8')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const checkTrue = (name, got) => check(name, !!got, true)

// ── FIXTURES ────────────────────────────────────────────────────────────────

/** A week where plenty happened. Every figure counted, none of them zero. */
const busy = {
  newListings: 3,
  liveListings: 7,
  newRequests: 11,
  newInquiries: 24,
  newTours: 2,
}

/** A week where nothing happened at all. */
const dead = { ...EMPTY_FACTS }

const renterBase = {
  audience: 'renter',
  email: 'student@asu.edu',
  deliverable: true,
  optedOut: false,
  inActiveLease: false,
  hasActivePlan: false,
  accountAgeDays: 30,
  mailedThisWeek: false,
  priorSends: 0,
  daysSinceActivationEmail: null,
  newListingCount: 3,
  matchCount: 2,
  facts: busy,
  ownWaitingLeads: 0,
}

const landlordBase = {
  ...renterBase,
  audience: 'landlord',
  email: 'owner@example.com',
  matchCount: 0,
}

const outcome = ctx => {
  const d = chooseWeeklyRoundup(ctx)
  return d.send ? d.audience : `skip:${d.reason}`
}
const renter = (over = {}) => outcome({ ...renterBase, ...over })
const landlord = (over = {}) => outcome({ ...landlordBase, ...over })

// ── THE HAPPY PATHS ─────────────────────────────────────────────────────────

check('a student still looking, in a busy week, gets it', renter(), 'renter')
check('an unsubscribed landlord, in a busy week, gets it', landlord(), 'landlord')

// ── REACHABILITY AND CONSENT ────────────────────────────────────────────────

check('no address', renter({ email: '' }), 'skip:no email address')
check('dead domain', renter({ deliverable: false }), 'skip:undeliverable address')
check('opted out (renter)', renter({ optedOut: true }), 'skip:opted out')
check('opted out (landlord)', landlord({ optedOut: true }), 'skip:opted out')

// ── THE EXCLUSION THE WHOLE FEATURE RESTS ON ────────────────────────────────

check('a housed student is never mailed', renter({ inActiveLease: true }), 'skip:in an active lease')
check(
  'a landlord who is themselves on a lease is never mailed',
  landlord({ inActiveLease: true }),
  'skip:in an active lease',
)
// The order of the checks matters for the dry-run report: a skip must name the
// real reason, so a tenant in a quiet week is reported as a tenant.
check(
  'a housed student in a dead week is reported as housed, not as a quiet week',
  renter({ inActiveLease: true, facts: dead, newListingCount: 0, matchCount: 0 }),
  'skip:in an active lease',
)

// ── A CUSTOMER IS NOT A PROSPECT ────────────────────────────────────────────

check('a paying landlord', landlord({ hasActivePlan: true }), 'skip:has an active plan')
// The flag is meaningless for a renter and must not be read as an exclusion.
check('a renter is not excluded by the plan flag', renter({ hasActivePlan: true }), 'renter')

// ── FREQUENCY ───────────────────────────────────────────────────────────────

check('brand new account', renter({ accountAgeDays: MIN_AGE_DAYS - 1 }), 'skip:too new')
check('old enough', renter({ accountAgeDays: MIN_AGE_DAYS }), 'renter')
// A missing timestamp must not be treated as "brand new" — that would silently
// exclude every row whose created_at we could not read.
check('unknown account age counts as old enough', renter({ accountAgeDays: null }), 'renter')

// The ceiling the first dry run against real data showed was missing: without
// it this cron mails somebody who inquired eighteen months ago, every week,
// because nothing ever closed their row.
check(
  'a search from last year is not still live',
  renter({ accountAgeDays: MAX_RENTER_AGE_DAYS + 1 }),
  'skip:search is too old to still be live',
)
check('a search inside the season is live', renter({ accountAgeDays: MAX_RENTER_AGE_DAYS }), 'renter')
// Owning a property near campus does not go stale the way a search does, so
// the ceiling must not leak across to the other audience.
check(
  'a long-standing landlord account is not aged out',
  landlord({ accountAgeDays: MAX_RENTER_AGE_DAYS * 4 }),
  'landlord',
)

check('already mailed this week', renter({ mailedThisWeek: true }), 'skip:already mailed this week')

check(
  'a renter one short of the ceiling still gets it',
  renter({ priorSends: MAX_SENDS.renter - 1 }),
  'renter',
)
check(
  'a renter at the ceiling never hears from this again',
  renter({ priorSends: MAX_SENDS.renter }),
  'skip:reached the send ceiling',
)
check(
  'a landlord one short of the ceiling still gets it',
  landlord({ priorSends: MAX_SENDS.landlord - 1 }),
  'landlord',
)
check(
  'a landlord at the ceiling never hears from this again',
  landlord({ priorSends: MAX_SENDS.landlord }),
  'skip:reached the send ceiling',
)
// The ceilings are per audience, so a landlord must not inherit the renter's.
checkTrue('the landlord ceiling is the lower of the two', MAX_SENDS.landlord < MAX_SENDS.renter)
check(
  'a landlord past their own ceiling but under the renter one is still stopped',
  landlord({ priorSends: MAX_SENDS.landlord + 1 }),
  'skip:reached the send ceiling',
)

// ── NOT ON TOP OF THE ACTIVATION SEQUENCE ───────────────────────────────────

check(
  'a landlord who just had an activation email waits',
  landlord({ daysSinceActivationEmail: ACTIVATION_QUIET_DAYS - 1 }),
  'skip:just had an activation email',
)
check(
  'once the quiet period is up, they get it',
  landlord({ daysSinceActivationEmail: ACTIVATION_QUIET_DAYS }),
  'landlord',
)

// ── NEVER AN EMAIL THAT SAYS NOTHING HAPPENED ───────────────────────────────

check(
  'a renter with no listings and no matches is not mailed',
  renter({ newListingCount: 0, matchCount: 0 }),
  'skip:nothing new to show them',
)
check('a renter with matches but no new listings is mailed', renter({ newListingCount: 0 }), 'renter')
check('a renter with new listings but no matches is mailed', renter({ matchCount: 0 }), 'renter')

check(
  'a landlord in a week with no demand at all is not mailed',
  landlord({ facts: dead, ownWaitingLeads: 0 }),
  'skip:no demand to report',
)
// The one that is easy to get wrong: other landlords listing their places is
// competitive pressure, not demand. An email whose only content is that would
// be telling somebody to pay us because our other customers did.
check(
  'new listings alone are not demand',
  landlord({ facts: { ...dead, newListings: 5, liveListings: 5 }, ownWaitingLeads: 0 }),
  'skip:no demand to report',
)
check(
  'their own waiting inquiries are enough on their own',
  landlord({ facts: dead, ownWaitingLeads: 2 }),
  'landlord',
)
check(
  'students arriving are enough on their own',
  landlord({ facts: { ...dead, newRequests: 1 }, ownWaitingLeads: 0 }),
  'landlord',
)
check(
  'tours booked are enough on their own',
  landlord({ facts: { ...dead, newTours: 1 }, ownWaitingLeads: 0 }),
  'landlord',
)

// ── THE WEEK, IN PHOENIX ────────────────────────────────────────────────────

check('a Wednesday resolves to that Monday', weekStartOf(new Date('2026-12-16T23:00:00Z')), '2026-12-14')
check('the Monday itself resolves to itself', weekStartOf(new Date('2026-12-14T20:00:00Z')), '2026-12-14')
check('a Sunday resolves back to the Monday before', weekStartOf(new Date('2026-12-20T20:00:00Z')), '2026-12-14')

// The bug this exists to stop: Phoenix is UTC-7 all year, so late Sunday
// afternoon in Tempe is already Monday in UTC. A week computed from the
// server's clock would roll over there and send a second email the next day.
check(
  'Sunday 6pm in Tempe is still last week, not the new one',
  weekStartOf(new Date('2026-12-21T01:00:00Z')),
  '2026-12-14',
)
check(
  'Monday 00:30 in Tempe is the new week',
  weekStartOf(new Date('2026-12-21T07:30:00Z')),
  '2026-12-21',
)

// ── THE COPY ────────────────────────────────────────────────────────────────

process.env.EMAIL_UNSUBSCRIBE_SECRET ??= 'placeholder'

const listing = (slug, name, price = 900) => ({
  id: slug,
  slug,
  name,
  address: '123 Apache Blvd, Tempe AZ',
  description: '',
  price,
  beds: 2,
  baths: 1,
  asu_distance: 1.2,
  rental_mode: 'whole_home',
  images: [`https://example.com/${slug}.jpg`],
  rooms: [],
  available: 1,
  total_rooms: 2,
})

const criteria = {
  request_type: 'room',
  space_type: 'private_room',
  budget_min: null,
  budget_max: 1200,
  budget_includes_utilities: null,
  move_in_from: null,
  move_in_flexible: true,
  move_out_by: null,
  lease_length: 'academic_year',
  commute_mode: 'bike',
  max_commute_minutes: 20,
  areas: [],
  occupants: 1,
  open_to_strangers: true,
  has_pets: false,
  parking: 'not_needed',
  furnished: 'either',
  laundry: 'either',
  gender_preference: null,
  must_haves: [],
}

const match = (slug, name) => ({
  property: listing(slug, name),
  score: 82,
  tier: 'strong',
  reasons: ['Under your budget', '8 min by bike'],
  misses: ['No parking spot'],
  commuteMinutes: 8,
})

const render = over =>
  renderWeeklyRoundup({
    to: 'student@asu.edu',
    firstName: 'Sam',
    site: 'https://homehive.live',
    facts: busy,
    newListings: [listing('casa-del-rio', 'Casa del Rio')],
    ...over,
  })

// — the renter's email —
const renterMail = render({
  audience: 'renter',
  matches: [match('palm-ash', 'Palm & Ash')],
  criteria,
})
checkTrue('a renter with matches is told so in the subject', /fit what you asked for/.test(renterMail.subject))
checkTrue('the matched listing is in the body', renterMail.html.includes('Palm &amp; Ash'))
checkTrue(
  'the honest miss survives into the body',
  renterMail.html.includes('No parking spot'),
)
checkTrue('the other new listing is still shown', renterMail.html.includes('Casa del Rio'))
checkTrue(
  'the unsubscribe link carries this category',
  renterMail.html.includes(`c=${ROUNDUP_CATEGORY}`),
)

// The claim must follow the facts: no matches, no promise of matches.
const renterNoMatches = render({ audience: 'renter', matches: [], criteria: null })
checkTrue(
  'with no matches the subject promises new places, not matches',
  /new place near ASU this week/.test(renterNoMatches.subject),
)
checkTrue(
  'with no filed request the email asks for one',
  renterNoMatches.html.includes('Want this matched to you?'),
)
checkTrue(
  'with no filed request no match card is drawn',
  !renterNoMatches.html.includes('Matched to what you asked for'),
)

// A listing must not appear twice under two headings.
const dupe = render({
  audience: 'renter',
  matches: [match('casa-del-rio', 'Casa del Rio')],
  criteria,
})
check(
  'a listing that is both a match and new is printed once',
  (dupe.html.match(/Casa del Rio<\/div>/g) ?? []).length,
  1,
)

// — the landlord's email —
const hiddenOne = render({
  audience: 'landlord',
  hiddenPropertyCount: 1,
  propertyName: 'Palm & Ash',
  ownWaitingLeads: 0,
})
checkTrue(
  'the landlord subject leads with the largest figure of the week',
  /24 inquiries went out near ASU this week — none to yours/.test(hiddenOne.subject),
)
checkTrue(
  'the demand is divided by the supply, which is the whole argument',
  hiddenOne.html.includes('places</strong> to choose from'),
)
checkTrue(
  'their hidden listing is named',
  hiddenOne.html.includes('Palm &amp; Ash'),
)
checkTrue(
  'the price quoted is the one-property plan',
  hiddenOne.html.includes('$19.99'),
)
checkTrue(
  'the competing listing that went live is shown',
  hiddenOne.html.includes('Casa del Rio'),
)

// Their own waiting inquiries outrank the platform figure, because they are
// about *them* — and they are the one fact in this email that already happened.
const waiting = render({
  audience: 'landlord',
  hiddenPropertyCount: 1,
  propertyName: 'Palm & Ash',
  ownWaitingLeads: 3,
})
checkTrue(
  'waiting inquiries take the subject line',
  /3 students inquired — and can't see your place/.test(waiting.subject),
)
// The claim is windowed, and the window is stated. An all-time count would be
// a bigger number and a weaker sentence: "students have inquired about your
// place" implies a live opportunity, which a two-year-old lead is not.
checkTrue(
  'the body names the window the figure was counted over',
  waiting.html.includes(`in the last ${OWN_LEADS_WINDOW_DAYS} days`),
)
checkTrue(
  'a single waiting inquiry reads in the singular',
  render({
    audience: 'landlord',
    hiddenPropertyCount: 1,
    propertyName: 'Palm & Ash',
    ownWaitingLeads: 1,
  }).html.includes('That inquiry is sitting in your portal'),
)

// Six properties is past the five-property tier, so it must be quoted the plan
// that actually covers six — not the cheapest one, which they would find out
// about at the checkout.
const portfolio = render({
  audience: 'landlord',
  hiddenPropertyCount: 6,
  propertyName: 'Palm & Ash',
  ownWaitingLeads: 0,
})
checkTrue(
  'a six-property portfolio is quoted the plan that fits, not the cheapest',
  portfolio.html.includes('Unlimited — $199.99/mo') && !portfolio.html.includes('$19.99'),
)
checkTrue('and is addressed in the plural', portfolio.html.includes('6 properties</strong> are'))

// A landlord with nothing listed gets the other argument and the free CTA.
const noProperty = render({ audience: 'landlord', hiddenPropertyCount: 0, ownWaitingLeads: 0 })
checkTrue(
  'a landlord with nothing listed is pointed at the free listing form',
  noProperty.html.includes('/landlord/listings/new'),
)
checkTrue(
  'and is told building one is free',
  noProperty.html.includes('free and takes about ten minutes'),
)

// ── NO ZERO MAY EVER REACH A SUBJECT LINE ───────────────────────────────────
//
// Each subject branch guards its own figure, so a figure that is zero should
// fall through to the next one rather than printing. Walked here one fact at a
// time, because this is the failure that would be most embarrassing in an
// inbox.
// Goes through the whole render rather than calling `subjectFor` directly, so
// this proves the wiring as well as the rule.
const renderedSubject = facts =>
  render({ audience: 'landlord', facts, hiddenPropertyCount: 1, propertyName: 'X', ownWaitingLeads: 0 })
    .subject

const subjects = [
  renderedSubject(busy),
  renderedSubject({ ...busy, newInquiries: 0 }),
  renderedSubject({ ...busy, newInquiries: 0, newRequests: 0 }),
  renderedSubject({ ...busy, newInquiries: 0, newRequests: 0, newTours: 0 }),
  renderedSubject(dead),
]
check(
  'no landlord subject line contains a zero quantity',
  subjects.filter(s => /\b0\b/.test(s)),
  [],
)
check(
  'and each one still says something',
  subjects.filter(s => !s || s.length < 12),
  [],
)

const renterSubjects = [
  render({ audience: 'renter', matches: [match('a', 'A')], criteria }).subject,
  render({ audience: 'renter', matches: [], criteria: null }).subject,
]
check(
  'no renter subject line contains a zero quantity',
  renterSubjects.filter(s => /\b0\b/.test(s)),
  [],
)

// ── SCARCITY IS ONLY CLAIMED WHILE IT IS TRUE ───────────────────────────────

const crowded = { ...busy, liveListings: SCARCE_LISTING_CEILING + 1 }
checkTrue(
  'above the ceiling the landlord email drops the "handful of listings" line',
  !render({
    audience: 'landlord',
    facts: crowded,
    hiddenPropertyCount: 1,
    propertyName: 'X',
    ownWaitingLeads: 0,
  }).html.includes('to choose from'),
)
checkTrue(
  'at the ceiling it still makes the claim',
  render({
    audience: 'landlord',
    facts: { ...busy, liveListings: SCARCE_LISTING_CEILING },
    hiddenPropertyCount: 1,
    propertyName: 'X',
    ownWaitingLeads: 0,
  }).html.includes('to choose from'),
)
checkTrue(
  'above the ceiling the renter email drops the "same short list" line',
  !render({ audience: 'renter', facts: crowded, matches: [], criteria: null }).html.includes(
    'same short list',
  ),
)

// A dead week must not print a stat row of zeros.
checkTrue(
  'a quiet week prints no zero stat cells',
  !render({ audience: 'renter', facts: dead, matches: [], criteria: null }).html.includes(
    '>0<',
  ),
)


// ── WHICH FIGURE LEADS THE SUBJECT ────────────────────────────────────────────
// A landlord wrote in about an email subject-lined "1 inquiry went out near ASU
// this week — none to yours". It was accurate. It also reads as "nobody wants
// your house", in the one email that is asking somebody for money, during a
// week when the same platform served a few hundred listing views.
//
// The fix was to count what actually happened and to stop a tiny figure
// leading. The fix that was asked for first — print a random number above 100
// when the real one is small — is what these checks exist to make impossible:
// it is a false statement of fact in a commercial email, checkable by any
// landlord against their own leads board.

const facts = (over = {}) => ({ ...EMPTY_FACTS, ...over })

// The reported week, near enough: one inquiry, nothing else windowed, and real
// all-time numbers behind it.
const quietWeek = facts({
  newInquiries: 1,
  newListingViews: 297,
  totalInquiries: 202,
  totalRenters: 167,
  totalListingViews: 2201,
})

checkTrue('a one-inquiry week does not lead with the one inquiry',
  !subjectFor({ facts: quietWeek, waiting: 0, many: false }).startsWith('1 inquiry'))
checkTrue('it leads with the views that week actually produced',
  subjectFor({ facts: quietWeek, waiting: 0, many: false }).includes('297'))

// With nothing windowed at all, the all-time figures carry it — and must say so.
const noWindow = facts({ totalInquiries: 202, totalRenters: 167, totalListingViews: 2201 })
const allTimeSubject = subjectFor({ facts: noWindow, waiting: 0, many: false })
checkTrue('with no windowed figure, an all-time figure leads',
  /2,?201|167|202/.test(allTimeSubject))
checkTrue('and it is labelled as all-time, never as this week',
  !allTimeSubject.includes('this week'))

// THE RULE. No figure below the floor may lead, from either bucket.
for (const n of [1, 2, 5, 9]) {
  const only = subjectFor({
    facts: facts({ newInquiries: n, newRequests: n, newTours: n, totalInquiries: n, totalRenters: n }),
    waiting: 0,
    many: false,
  })
  checkTrue(`a figure of ${n} never reaches the subject line`, !only.includes(String(n)))
  check(`and ${n} falls back to the figureless subject`, only, 'What happened near ASU this week')
}

// A zero never appears, which was already true and stays true.
checkTrue('an all-zero week still yields no figure',
  subjectFor({ facts: EMPTY_FACTS, waiting: 0, many: false }) === 'What happened near ASU this week')
checkTrue('and prints no zero anywhere in the subject',
  !/\b0\b/.test(subjectFor({ facts: EMPTY_FACTS, waiting: 0, many: false })))

// Their own waiting inquiries outrank everything and are exempt from the floor:
// one student waiting in *their* portal is actionable in a way that one inquiry
// elsewhere on the platform is not.
check('one waiting inquiry still leads, floor notwithstanding',
  subjectFor({ facts: quietWeek, waiting: 1, many: false }),
  "1 student inquired — and can't see your place")

// Largest windowed figure wins, not a fixed order.
checkTrue('the largest windowed figure leads',
  subjectFor({ facts: facts({ newRequests: 40, newListingViews: 12 }), waiting: 0, many: false })
    .includes('40'))

// ── NOTHING IS INVENTED ───────────────────────────────────────────────────────
// Every figure in the subject must be traceable to a fact that was passed in.
// This is the check that fails if anybody ever reintroduces a floor-raising
// fudge, a `Math.random()`, or a "minimum believable number".
const traceable = facts({
  newListingViews: 297, newRequests: 31, newInquiries: 1,
  totalInquiries: 202, totalRenters: 167, totalListingViews: 2201,
})
const allowed = new Set(Object.values(traceable).map(Number).filter(n => n > 0).map(String))
for (const w of [0, 1, 2, 3]) {
  const subj = subjectFor({ facts: traceable, waiting: w, many: false })
  const printed = (subj.match(/\d[\d,]*/g) ?? []).map(x => x.replace(/,/g, ''))
  const invented = printed.filter(x => !allowed.has(x) && x !== String(w))
  checkTrue(`no invented number in the subject (waiting=${w})`, invented.length === 0)
}

// And the module must contain no randomness at all. A subject line is a factual
// claim; a random one cannot be a factual claim.
checkTrue('the roundup module draws no random numbers',
  !ROUNDUP_SOURCE.includes('Math.random'))
checkTrue('and has no floor-raising fudge dressed up as a minimum',
  !/Math\.max\(\s*1\d\d/.test(ROUNDUP_SOURCE))

// ── VIEWS ARE NOT PEOPLE ──────────────────────────────────────────────────────
// `newListingViews` counts page opens; one student comparing four places is
// four. Calling them students would overstate demand, which is the same failure
// in a smaller coat.
const viewsSubject = subjectFor({ facts: facts({ newListingViews: 297 }), waiting: 0, many: false })
checkTrue('a views figure is not described as students',
  !/\d[\d,]*\s+students/.test(viewsSubject), viewsSubject)
checkTrue('a views figure says opened or views', /opened|views/.test(viewsSubject))
// The distinct-renter figure is the one that may say "students", because it is
// counted over addresses rather than rows.
checkTrue('the distinct-renter figure may say students',
  subjectFor({ facts: facts({ totalRenters: 167 }), waiting: 0, many: false }).includes('students'))


// ── REPORT ──────────────────────────────────────────────────────────────────

console.log(`\n  weekly roundup — ${pass.length} passed, ${fail.length} failed\n`)
if (fail.length) {
  for (const f of fail) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
for (const p of pass) console.log(`  ✓ ${p.split(' — ')[0]}`)
console.log('')
