/**
 * Proves the policy behind the automatic two-day housing-request follow-up.
 *
 * Worth a script rather than a reading, because every way of getting this wrong
 * is a wrong email to a stranger, and none of them raise an error:
 *
 *   • mailing a request from last spring (the ceiling)
 *   • mailing someone an admin has already hand-matched or housed
 *   • telling a student places are new when they are the same ones we already
 *     showed them — the one claim this email exists to make
 *   • sending "we still have nothing for you", which is the email that gets a
 *     sender ignored
 *   • offering listings to someone who asked for a roommate, which the matcher
 *     never returns any for
 *   • sending the same nudge twice
 *
 * `chooseRequestFollowup` is the only thing that decides, so proving it here
 * proves the cron. The render checks are narrower but just as load-bearing:
 * they pin the claims the copy makes — "new since you asked", "still live" — to
 * the facts that were passed in, and check the honest misses survive into the
 * body.
 *
 * Run: npm run verify:request-followups
 */
const {
  chooseRequestFollowup,
  renderRequestFollowupEmail,
  MIN_AGE_DAYS,
  MAX_AGE_DAYS,
  REQUEST_FOLLOWUP_CATEGORY,
  MAX_CARDS,
} = await import('../src/lib/housingRequestFollowups.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

/** A room request three days old with matches but nothing new: the core case. */
const base = {
  ageDays: 3,
  status: 'new',
  requestType: 'room',
  email: 'student@asu.edu',
  deliverable: true,
  optedOut: false,
  newMatchCount: 0,
  currentMatchCount: 2,
  hasRoommateProfile: false,
  alreadySent: [],
  addressMailedRecently: false,
}
const ctx = (over = {}) => ({ ...base, ...over })
const kindOf = (over = {}) => {
  const d = chooseRequestFollowup(ctx(over))
  return d.send ? d.kind : `skip:${d.reason}`
}

// ── The three things it will send ─────────────────────────────────────────
check('matches but nothing new → explore', kindOf(), 'explore')
check('a listing new since they asked → new_matches', kindOf({ newMatchCount: 1 }), 'new_matches')
check(
  'a roommate request with no profile → roommate_profile',
  kindOf({ requestType: 'roommate', currentMatchCount: 0 }),
  'roommate_profile',
)

// `new_matches` outranks `explore` — the news is the better email, and the one
// the confirmation email actually promised.
check(
  'news beats a re-show even with many old matches',
  kindOf({ newMatchCount: 1, currentMatchCount: 9 }),
  'new_matches',
)

// ── The restraint: never mail to say nothing happened ────────────────────
check('no matches at all → nothing is sent', kindOf({ currentMatchCount: 0 }), 'skip:nothing to show yet')
check(
  'and that holds however old the request is',
  kindOf({ currentMatchCount: 0, ageDays: 9 }),
  'skip:nothing to show yet',
)

// ── A roommate request is never answered with listings ───────────────────
// The matcher returns no listings for these at any score, so a roommate request
// must never fall through to the listing emails even if inventory looks like it
// fits. If this check ever flips, the email is lying about what it has.
check(
  'a roommate request is never sent listings',
  kindOf({ requestType: 'roommate', currentMatchCount: 5, newMatchCount: 3 }),
  'roommate_profile',
)
check(
  'and is skipped once the profile exists',
  kindOf({ requestType: 'roommate', hasRoommateProfile: true }),
  'skip:already built a roommate profile',
)
// A profile on file is irrelevant to someone looking for a place.
check(
  'a place-seeker with a roommate profile still hears about places',
  kindOf({ hasRoommateProfile: true, newMatchCount: 2 }),
  'new_matches',
)

// ── The window, at both edges ────────────────────────────────────────────
check('the ticket is two days, not one', kindOf({ ageDays: MIN_AGE_DAYS - 0.5 }), 'skip:too new')
check('exactly two days qualifies', kindOf({ ageDays: MIN_AGE_DAYS }), 'explore')
check('a fortnight old still qualifies', kindOf({ ageDays: MAX_AGE_DAYS }), 'explore')
check(
  'a day past the ceiling does not',
  kindOf({ ageDays: MAX_AGE_DAYS + 1 }),
  'skip:outside the follow-up window',
)
check('a request submitted today is left alone', kindOf({ ageDays: 0 }), 'skip:too new')
check('no created_at is never guessed at', kindOf({ ageDays: null }), 'skip:no created_at')
check('the ceiling is wider than the lead window', MAX_AGE_DAYS > 7, true)

// ── Verdicts a human already reached ────────────────────────────────────
check('an admin-matched request is left alone', kindOf({ status: 'matched' }), 'skip:status is matched')
check('a housed student is left alone', kindOf({ status: 'housed' }), 'skip:status is housed')
check('a closed request is left alone', kindOf({ status: 'closed' }), 'skip:status is closed')
check('being under review is not a verdict', kindOf({ status: 'reviewing' }), 'explore')

// ── Deliverability and consent come first ───────────────────────────────
check('no address, no email', kindOf({ email: '' }), 'skip:no email address')
check('a dead domain is not mailed', kindOf({ deliverable: false }), 'skip:undeliverable address')
check('an opt-out is honoured', kindOf({ optedOut: true }), 'skip:opted out')
// Consent outranks everything, including the best news we have.
check(
  'an opt-out outranks a brand new match',
  kindOf({ optedOut: true, newMatchCount: 4 }),
  'skip:opted out',
)
check(
  'and outranks a roommate nudge',
  kindOf({ optedOut: true, requestType: 'roommate' }),
  'skip:opted out',
)
check('the category is the scoped key the unsubscribe route allows',
  REQUEST_FOLLOWUP_CATEGORY, 'housing_request_followup')

// ── Send-once, and the address cooldown ─────────────────────────────────
check('the same kind is never sent twice', kindOf({ alreadySent: ['explore'] }), 'skip:already sent explore')
check(
  'news is still allowed after an explore went out',
  kindOf({ alreadySent: ['explore'], newMatchCount: 1 }),
  'new_matches',
)
check(
  'but not twice either',
  kindOf({ alreadySent: ['explore', 'new_matches'], newMatchCount: 1 }),
  'skip:already sent new_matches',
)
check(
  'one follow-up per address per week',
  kindOf({ addressMailedRecently: true }),
  'skip:address had a follow-up this week',
)

// ── THE RENDER ──────────────────────────────────────────────────────────
//
// The copy makes exactly two factual claims — that something is new, and that
// something is still live — and both must come from the data rather than the
// template. These check the words follow the facts.

const property = (slug, name, price) => ({
  id: slug,
  slug,
  name,
  address: `${name}, Tempe`,
  price,
  beds: 2,
  baths: 1,
  images: [`https://img.test/${slug}.jpg`],
  asu_distance: 1.2,
  rental_mode: 'whole',
  unit_type: 'apartment',
  tags: [],
  rooms: [],
})

const match = (slug, name, price, over = {}) => ({
  property: property(slug, name, price),
  score: 82,
  tier: 'strong',
  reasons: ['Under your budget', '8 min to campus'],
  misses: [],
  commuteMinutes: 8,
  ...over,
})

const criteria = {
  request_type: 'room',
  space_type: 'private_room',
  budget_min: 600,
  budget_max: 1000,
  budget_includes_utilities: null,
  move_in_from: '2027-01-10',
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

const opts = {
  kind: 'new_matches',
  to: 'student@asu.edu',
  firstName: 'Maya',
  criteria,
  matches: [match('sol', 'Sol Apartments', 900), match('delrio', 'Del Rio House', 850)],
  newMatches: [match('sol', 'Sol Apartments', 900)],
  site: 'https://homehive.live',
}

const news = renderRequestFollowupEmail(opts)
check('the news subject counts only what is new', news.subject.includes('1 new place'), true)
check('and says it fits what they asked for', news.subject.includes('what you asked for'), true)
check('the news body names the new listing', news.html.includes('Sol Apartments'), true)
// The whole point: an `explore` listing must not be smuggled into a "new" email.
check('the news body does not show the one they already saw', news.html.includes('Del Rio House'), false)
check('it greets them by name', news.html.includes('Maya'), true)
check('it reads their request back to them', news.html.includes('What you asked for'), true)

const explore = renderRequestFollowupEmail({ ...opts, kind: 'explore', newMatches: [] })
check('the explore subject does not claim anything is new', explore.subject.includes('new'), false)
check('it says they are still live', explore.subject.includes('Still looking'), true)
check('and never says a place went live since they asked', explore.html.includes('went live since you asked'), false)
check('the explore body shows every current match', explore.html.includes('Del Rio House'), true)

// Singular vs plural, because "1 new places" is the detail that makes an
// automated email read as automated.
const two = renderRequestFollowupEmail({
  ...opts,
  newMatches: [match('sol', 'Sol Apartments', 900), match('delrio', 'Del Rio House', 850)],
})
check('two new places pluralise', two.subject.includes('2 new places'), true)
check('and the verb agrees', two.subject.includes('that fit what'), true)
check('one new place takes the singular verb', news.subject.includes('that fits what'), true)
check('one new place does not', news.subject.includes('places'), false)

// The card count is capped: past a handful this is a search results page, not a
// nudge, and a 60KB email gets clipped by Gmail anyway.
const many = renderRequestFollowupEmail({
  ...opts,
  kind: 'explore',
  newMatches: [],
  matches: Array.from({ length: 9 }, (_, i) => match(`p${i}`, `Place ${i}`, 900)),
})
check('no more than MAX_CARDS listings are shown', many.html.includes('Place 8'), false)
check('and the subject counts what was shown, not what was found',
  many.subject.includes(`${MAX_CARDS} place`), true)

// Honesty: the misses the matcher found must survive into the email. The
// confirmation email prints them and so does this one — an email that shows a
// place $150 over budget and calls it a match is the last one that gets opened.
const withMiss = renderRequestFollowupEmail({
  ...opts,
  newMatches: [match('sol', 'Sol Apartments', 1150, { misses: ['$150 over your budget'] })],
})
check('a miss is printed, not hidden', withMiss.html.includes('$150 over your budget'), true)

// ── The roommate nudge ───────────────────────────────────────────────────
const roommate = renderRequestFollowupEmail({
  ...opts,
  kind: 'roommate_profile',
  matches: [],
  newMatches: [],
})
check('the roommate email points at the profile', roommate.html.includes('/roommates'), true)
check('and offers no listings at all', roommate.html.includes('/homes/'), false)
check('and claims no matches in the subject', /\d/.test(roommate.subject), false)

// ── Every email carries its way out ──────────────────────────────────────
for (const [name, rendered] of [['news', news], ['explore', explore], ['roommate', roommate]]) {
  check(`the ${name} email carries an unsubscribe link`,
    rendered.html.includes(`c=${REQUEST_FOLLOWUP_CATEGORY}`), true)
  check(`the ${name} email has a subject`, rendered.subject.length > 10, true)
  check(`the ${name} email leaves no unrendered template hole`,
    rendered.html.includes('undefined') || rendered.html.includes('null'), false)
}

// ── Report ───────────────────────────────────────────────────────────────
console.log(`\n${pass.length} passed`)
if (fail.length) {
  console.log(`\n${fail.length} FAILED:`)
  for (const f of fail) console.log(`  ✗ ${f}`)
  process.exit(1)
}
console.log('✓ the two-day request follow-up only mails who it should, and only claims what it was given\n')
