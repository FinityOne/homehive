/**
 * Proves the roommate matcher.
 *
 * This engine decides which strangers we suggest a 19-year-old sign a year-long
 * lease with, and every way of getting it wrong is silent. The two that would
 * actually hurt somebody:
 *
 *   • **A hard filter checked in one direction only.** A student who said
 *     "women only" must not be shown men, AND must not be shown *to* men who
 *     said the same. Only checking the viewer's side is the classic version of
 *     this bug, it halves the protection, and nothing about the resulting page
 *     looks wrong.
 *
 *   • **A profile's contact details leaking before consent.** `publicCard` is
 *     the one place that decides it, so it is proved here too: a card built
 *     without an accepted connection must carry no surname, no email and no
 *     phone, whatever else is on it. `directoryCard` — the one the public
 *     board on `/roommates` is served, to signed-out readers included — is
 *     proved to be a strict subset of that, which is the only reason showing
 *     students to the open internet is safe at all.
 *
 * The rest are the judgements a human would argue about: budgets that do not
 * overlap, a half-filled form that should not be punished for the blanks, and
 * a high score that must not be called "strong" when the thing it misses is
 * one of the three that matter.
 *
 * Run: npm run verify:roommates
 */

const {
  scoreRoommate, rankRoommates, blockingReasons, genderPreferenceAllows,
  profileStrength, parseMoveIn, sharedInterests, STRONG_SCORE, CLOSE_SCORE,
} = await import('../src/lib/roommateMatch.ts')
const {
  publicCard, budgetLabel, parseBudgetBand, budgetBandFor, isListed,
  directoryCard, activityBucket, ACTIVITY_COPY,
} = await import('../src/lib/roommateProfile.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const checkThat = (name, ok, detail = '') => {
  ;(ok ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}

// ── FIXTURES ──────────────────────────────────────────────────────────────────

/** A complete, agreeable profile. Overrides are what each case is about. */
const profile = (over = {}) => ({
  id: over.id ?? 'a',
  first_name: 'Jordan',
  grad_semester: 'Spring 2028',
  major: 'Computer Science',
  campus: 'Tempe',
  housing_type: 'Room in shared house',
  move_in_month: 'Aug 2026',
  budget_min: 650,
  budget_max: 850,
  roommates_wanted: 2,
  sleep_schedule: 'Before midnight',
  cleanliness: 'Tidy',
  noise_preference: 'Background noise ok',
  guests_frequency: 'Sometimes',
  pets: 'Love pets',
  smoking: 'No please',
  gender: null,
  gender_preference: 'No preference',
  interests: ['Gym', 'Cooking'],
  ...over,
})

/** A full DB row, for the projection checks. */
const row = (over = {}) => ({
  id: 'r1', created_at: '', updated_at: null, last_active_at: null, user_id: null,
  first_name: 'Jordan', last_name: 'Lee', email: 'jordan@asu.edu', phone: '+14805550100',
  grad_semester: 'Spring 2028', major: 'CS', campus: 'Tempe',
  housing_type: 'Room in shared house', move_in_month: 'Aug 2026',
  budget_min: 650, budget_max: 850, roommates_wanted: 2,
  sleep_schedule: 'Before midnight', cleanliness: 'Tidy',
  noise_preference: 'Background noise ok', guests_frequency: 'Sometimes',
  pets: 'Love pets', smoking: 'No please', gender: null, gender_preference: 'No preference',
  headline: 'CS junior, early riser', about_me: 'I cook on Sundays.',
  interests: ['Gym'], photo_url: null, photo_updated_at: null,
  visibility: 'matches', status: 'active',
  ...over,
})

// ── THE CONSENT BOUNDARY ──────────────────────────────────────────────────────
// The single most damaging bug this feature could ship.

const unconnected = publicCard(row(), false)
checkThat('an unconnected card carries no contact block', unconnected.contact === null)
checkThat('an unconnected card shows a first name and an initial only',
  unconnected.displayName === 'Jordan L.', unconnected.displayName)
checkThat('no field of an unconnected card contains the email address',
  !JSON.stringify(unconnected).includes('jordan@asu.edu'))
checkThat('no field of an unconnected card contains the phone number',
  !JSON.stringify(unconnected).includes('4805550100'))
checkThat('no field of an unconnected card contains the surname',
  !JSON.stringify(unconnected).includes('Lee'))

const connected = publicCard(row(), true)
checkThat('an accepted connection releases the full name, email and phone',
  connected.contact?.fullName === 'Jordan Lee'
  && connected.contact?.email === 'jordan@asu.edu'
  && connected.contact?.phone === '+14805550100')

// A student with no surname on file must not become "Jordan undefined."
check('a card with no surname is just the first name',
  publicCard(row({ last_name: '' }), false).displayName, 'Jordan')

// ── THE PUBLIC DIRECTORY ──────────────────────────────────────────────────────
// A second, wider audience: `/roommates` shows this board to anyone, signed in
// or not. The card it is given must be strictly *less* than the one a matched,
// signed-in student gets, and that is what these prove — including the fields
// the first boundary is allowed to release and this one is not.

const dir = directoryCard(row())

checkThat('a directory card carries no contact block', dir.contact === undefined)
checkThat('no field of a directory card contains the email address',
  !JSON.stringify(dir).includes('jordan@asu.edu'))
checkThat('no field of a directory card contains the phone number',
  !JSON.stringify(dir).includes('4805550100'))
checkThat('no field of a directory card contains the surname',
  !JSON.stringify(dir).includes('Lee'))

// The three this boundary holds back that `publicCard` does not.
checkThat('a directory card has no last initial — first name alone',
  dir.firstName === 'Jordan' && !JSON.stringify(dir).includes('Jordan L.'))
checkThat('a directory card never carries the written intro',
  !JSON.stringify(dir).includes('I cook on Sundays'))

const dirWithPhoto = directoryCard(row({ photo_url: 'https://example.test/face.jpg' }))
checkThat('a directory card says a photo exists', dirWithPhoto.hasPhoto === true)
checkThat('but never serves the photo itself',
  !JSON.stringify(dirWithPhoto).includes('face.jpg'))
checkThat('and a student with no photo is reported honestly', dir.hasPhoto === false)

// Belt and braces: the directory card's key set is a subset of the safe card's,
// plus the two fields it computes itself. A column added to the row tomorrow
// cannot appear on the public board without this failing first.
const safeKeys = new Set(Object.keys(publicCard(row(), false)))
const OWN_KEYS = new Set(['hasPhoto', 'activity'])
const strays = Object.keys(dir).filter(k => !safeKeys.has(k) && !OWN_KEYS.has(k))
checkThat('a directory card invents no field of its own', strays.length === 0, strays.join(', '))

// Activity is a bucket, never a timestamp — a precise `last_active_at` on a
// public page is a log of when a named student opens their laptop.
const DAY = 86_400_000
check('today is today', activityBucket(new Date().toISOString()), 'today')
check('three days ago is this week',
  activityBucket(new Date(Date.now() - 3 * DAY).toISOString()), 'week')
check('a fortnight ago is this month',
  activityBucket(new Date(Date.now() - 14 * DAY).toISOString()), 'month')
check('six months ago is older',
  activityBucket(new Date(Date.now() - 180 * DAY).toISOString()), 'older')
check('and a profile that has never been active is not called recent',
  activityBucket(null), 'older')
checkThat('no bucket leaks the timestamp it came from',
  !Object.values(ACTIVITY_COPY).some(v => /\d/.test(v)))

// ── HARD FILTERS, BOTH WAYS ───────────────────────────────────────────────────

const woman = profile({ id: 'w', gender: 'female', gender_preference: 'Women only' })
const man = profile({ id: 'm', gender: 'male', gender_preference: 'No preference' })

checkThat('a women-only student is not shown a man', scoreRoommate(woman, man) === null)
checkThat('a man is not shown to a women-only student — the preference is checked from HIS side too',
  scoreRoommate(man, woman) === null)
checkThat('two women-only students match each other',
  scoreRoommate(woman, profile({ id: 'w2', gender: 'female', gender_preference: 'Women only' })) !== null)

// An unstated gender is admitted rather than filtered. Documented behaviour:
// filtering it would empty the board for everyone who stated a preference.
checkThat('an unstated gender is admitted, not filtered out',
  genderPreferenceAllows('Women only', null) === true)
check('a stated preference still excludes the stated opposite',
  genderPreferenceAllows('Women only', 'male'), false)
check('"No preference" admits everybody', genderPreferenceAllows('No preference', 'male'), true)
check('a null preference admits everybody', genderPreferenceAllows(null, 'male'), true)

const nonSmoker = profile({ id: 'ns', smoking: 'No please' })
checkThat('"outside only" is still a smoker to someone who asked for none',
  scoreRoommate(nonSmoker, profile({ id: 's', smoking: 'Outside only' })) === null)
checkThat('and it is blocked from the smoker\'s side as well',
  scoreRoommate(profile({ id: 's', smoking: 'Outside only' }), nonSmoker) === null)

checkThat('a pet owner is blocked from a pet-free home',
  scoreRoommate(profile({ id: 'np', pets: 'No pets please' }), profile({ id: 'p', pets: 'I have a pet' })) === null)
checkThat('but "love pets" and "no pets please" is just a home with no pets',
  scoreRoommate(profile({ id: 'np', pets: 'No pets please' }), profile({ id: 'l', pets: 'Love pets' })) !== null)

check('blocking reasons name the side they came from',
  blockingReasons(nonSmoker, profile({ id: 's', smoking: 'Yes' })),
  ['They smoke or vape and you asked for a smoke-free home'])

// ── SCORING ───────────────────────────────────────────────────────────────────

const twins = scoreRoommate(profile({ id: 'a' }), profile({ id: 'b' }))
checkThat('two identical profiles score at the top', twins.score === 100, String(twins.score))
check('and are presented as a strong match', twins.tier, 'strong')
checkThat('the agreements are printed, not just the number', twins.agreements.length >= 4,
  JSON.stringify(twins.agreements))

// Budgets that cannot meet. This is the case a scorer that averages everything
// gets wrong: they agree on all seven other questions.
const poor = profile({ id: 'poor', budget_min: 0, budget_max: 650 })
const rich = profile({ id: 'rich', budget_min: 1100, budget_max: null })
const stretched = scoreRoommate(poor, rich)
checkThat('two students whose budgets are $450 apart are not a strong match',
  stretched && stretched.tier === 'close', JSON.stringify(stretched && { s: stretched.score, t: stretched.tier }))
checkThat('and the reason is printed',
  stretched.differences.some(d => d.includes('budgets do not overlap')),
  JSON.stringify(stretched.differences))

// Touching bands DO overlap — $650–$850 and $850–$1,100 can share an $850 place.
checkThat('bands that touch count as overlapping',
  scoreRoommate(profile({ id: 'x', budget_min: 650, budget_max: 850 }),
                profile({ id: 'y', budget_min: 850, budget_max: 1100 }))
    .agreements.some(a => a.includes('budgets overlap')))

// Move-in. A semester apart is the main thing wrong, not a rounding error.
const offSeason = scoreRoommate(profile({ id: 'a' }), profile({ id: 'b', move_in_month: 'Jan 2026' }))
checkThat('an eight-month gap in move-in is named as a difference',
  offSeason.differences.some(d => d.includes('Aug 2026')), JSON.stringify(offSeason.differences))
checkThat('"Flexible" fits anything without pretending to be a perfect match',
  scoreRoommate(profile({ id: 'a' }), profile({ id: 'b', move_in_month: 'Flexible' })).score < 100)
check('a month label parses', parseMoveIn('Aug 2026'), 2026 * 12 + 7)
check('and nonsense does not', parseMoveIn('sometime'), null)

// Cleanliness is a ladder, not an equality test.
const oneStep = scoreRoommate(profile({ id: 'a', cleanliness: 'Spotless' }), profile({ id: 'b', cleanliness: 'Tidy' }))
const threeSteps = scoreRoommate(profile({ id: 'a', cleanliness: 'Spotless' }), profile({ id: 'b', cleanliness: 'Chaotic is fine' }))
checkThat('a one-step difference in cleanliness beats a three-step one',
  oneStep.score > threeSteps.score, `${oneStep.score} vs ${threeSteps.score}`)
checkThat('opposite ends of the cleanliness ladder are not a strong match',
  threeSteps.tier === 'close', `${threeSteps.score}/${threeSteps.tier}`)

// "Varies" sits in the middle of the sleep ladder, so it is compatible with both.
const variesVsOwl = scoreRoommate(profile({ id: 'a', sleep_schedule: 'Varies' }), profile({ id: 'b', sleep_schedule: 'Night owl (1am+)' }))
const earlyVsOwl = scoreRoommate(profile({ id: 'a', sleep_schedule: 'Before midnight' }), profile({ id: 'b', sleep_schedule: 'Night owl (1am+)' }))
checkThat('a "varies" sleeper is a better fit for a night owl than an early riser is',
  variesVsOwl.score > earlyVsOwl.score, `${variesVsOwl.score} vs ${earlyVsOwl.score}`)

// A half-filled form must not be punished for its blanks.
const sparse = profile({
  id: 'sparse',
  major: null, campus: null, noise_preference: null, guests_frequency: null,
  roommates_wanted: null, interests: null,
})
const sparseMatch = scoreRoommate(profile({ id: 'a' }), sparse)
checkThat('unanswered questions are left out of the denominator, not scored zero',
  sparseMatch.score >= STRONG_SCORE, String(sparseMatch.score))
checkThat('and the response reports how much of the form it is working from',
  sparseMatch.knownShare < 1, String(sparseMatch.knownShare))

// A profile with nothing in common to judge on is not a 0 — it is a no-show.
checkThat('two blank profiles are not shown to each other at all',
  scoreRoommate(
    profile({ id: 'a', cleanliness: null, budget_min: null, budget_max: null, move_in_month: null, housing_type: null, sleep_schedule: null, noise_preference: null, guests_frequency: null, roommates_wanted: null }),
    profile({ id: 'b', cleanliness: null, budget_min: null, budget_max: null, move_in_month: null, housing_type: null, sleep_schedule: null, noise_preference: null, guests_frequency: null, roommates_wanted: null }),
  ) === null)

// The tier guard: a high score that misses on one of the three heavy questions
// is "close", never "strong".
const highButBroke = scoreRoommate(
  profile({ id: 'a' }),
  profile({ id: 'b', budget_min: 1100, budget_max: null }),
)
checkThat('a high score with a named miss on budget is close, not strong',
  highButBroke.tier === 'close', `${highButBroke.score}/${highButBroke.tier}`)

// Interests are a bonus, never a judgement.
check('shared interests are matched case-insensitively',
  sharedInterests(['Gym', 'Cooking'], ['gym', 'Hiking']), ['Gym'])
checkThat('no shared interests does not stop a strong match',
  scoreRoommate(profile({ id: 'a', interests: ['Gym'] }), profile({ id: 'b', interests: ['Anime'] })).tier === 'strong')

// ── RANKING ───────────────────────────────────────────────────────────────────

const ranked = rankRoommates(profile({ id: 'me' }), [
  profile({ id: 'me' }),                                     // self
  profile({ id: 'perfect' }),
  profile({ id: 'blocked', smoking: 'Yes' }),                // hard miss
  profile({ id: 'weak', cleanliness: 'Chaotic is fine', budget_min: 1100, budget_max: null, move_in_month: 'Jan 2026', housing_type: 'Full apartment', sleep_schedule: 'Night owl (1am+)', noise_preference: 'Lively is fine', guests_frequency: 'Often social', roommates_wanted: 0 }),
])
check('the viewer is never in their own match list', ranked.some(m => m.profileId === 'me'), false)
check('a hard-blocked profile is dropped rather than ranked last',
  ranked.some(m => m.profileId === 'blocked'), false)
check('a profile below the floor is dropped', ranked.some(m => m.profileId === 'weak'), false)
check('the best match comes first', ranked[0]?.profileId, 'perfect')

// A tie breaks on who was here most recently — a stale profile is a wasted message.
const tie = rankRoommates(profile({ id: 'me' }), [
  profile({ id: 'stale', last_active_at: '2026-03-01T00:00:00Z' }),
  profile({ id: 'fresh', last_active_at: '2026-12-01T00:00:00Z' }),
])
check('equal scores break toward the student who was here most recently',
  tie.map(m => m.profileId), ['fresh', 'stale'])
checkThat('and the sort key does not leak into the response', !('activeAt' in (tie[0] ?? {})))

checkThat('the floor is below the strong line', CLOSE_SCORE < STRONG_SCORE)

// ── PROFILE STRENGTH ──────────────────────────────────────────────────────────
// What makes the flow advise a photo, so it is the thing that must not drift.

const empty = profileStrength({})
check('an empty profile is at zero', empty.percent, 0)
check('and the first thing it asks for is a photo', empty.next?.id, 'photo')
checkThat('the photo is the single heaviest item',
  empty.items.every(i => i.id === 'photo' || i.weight < empty.items.find(x => x.id === 'photo').weight))
checkThat('every item says why it matters, in the student\'s terms',
  empty.items.every(i => i.why.length > 30))

const withPhoto = profileStrength({ photo_url: 'https://x/y.jpg' })
checkThat('adding a photo moves the meter by the most of any single item',
  withPhoto.percent === 30, String(withPhoto.percent))
checkThat('and it is no longer the next thing asked for', withPhoto.next?.id !== 'photo')

const complete = profileStrength({
  photo_url: 'https://x/y.jpg', headline: 'CS junior, early riser',
  about_me: 'I keep the kitchen clean and I am usually in class until three in the afternoon.',
  interests: ['Gym', 'Cooking', 'Coffee'], major: 'CS', campus: 'Tempe',
  cleanliness: 'Tidy', sleep_schedule: 'Before midnight',
  move_in_month: 'Aug 2026', budget_min: 650, budget_max: 850,
})
check('a complete profile reaches 100', complete.percent, 100)
check('and has nothing left to ask for', complete.next, null)

// A two-word intro is not an intro.
check('a three-character intro does not count as written',
  profileStrength({ about_me: 'hi' }).items.find(i => i.id === 'about').done, false)

// ── BUDGET LABELS ─────────────────────────────────────────────────────────────
// The form stores two integers and every surface has to rebuild the same words.

check('a stored band renders as the label the student picked',
  budgetLabel(650, 850), '$650–$850')
check('an open-ended band keeps its plus', budgetLabel(1100, null), '$1,100+')
check('the bottom band reads as a ceiling', budgetLabel(0, 650), 'Under $650')
check('an unanswered budget has no label', budgetLabel(null, null), null)
check('a label round-trips through the parser',
  parseBudgetBand('$850–$1,100'), { budget_min: 850, budget_max: 1100 })
check('and back out again for re-selecting the pill',
  budgetBandFor(850, 1100), '$850–$1,100')
check('an unrecognised label does not invent a range',
  parseBudgetBand('cheap'), { budget_min: null, budget_max: null })

// ── POOL MEMBERSHIP ───────────────────────────────────────────────────────────

checkThat('a hidden profile is not in the pool', isListed({ status: 'active', visibility: 'hidden' }) === false)
checkThat('a superseded duplicate is not in the pool', isListed({ status: 'superseded', visibility: 'matches' }) === false)
checkThat('an active listed profile is', isListed({ status: 'active', visibility: 'matches' }) === true)

// ── REPORT ────────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ✓ ${line.split(' — ')[0]}`)
if (fail.length) {
  console.error(`\n✗ ${fail.length} of ${pass.length + fail.length} checks failed:\n`)
  for (const line of fail) console.error(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n✓ the roommate matcher holds — ${pass.length} checks`)
