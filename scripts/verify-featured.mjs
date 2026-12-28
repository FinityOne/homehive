/**
 * Proves the home page's featured shelf is ordered by the date a student could
 * actually move in, and that featuring never widens what the public can see.
 *
 * Worth a script because both failures are silent. An order that quietly reads
 * only `available_from` still renders a perfectly good-looking grid — it just
 * buries every sublease at the bottom, in August, when subleases are the whole
 * market. And a shelf that falls back to "show everything" when nothing is
 * featured looks identical to a correctly curated one, so an admin whose
 * toggle stopped working would never find out.
 *
 * Run: npm run verify:featured
 */
const {
  moveInDate, byMoveInSoonest, featuredHomes, heroSlides, moveInLabel, HERO_SLIDE_LIMIT,
} = await import('../src/lib/featuredHomes.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const home = (over = {}) => ({
  slug: 'a', name: 'A', is_featured: true, asu_score: 5,
  listing_type: 'standard_rental', available_from: null,
  ...over,
})

// ── Which column is the move-in date ────────────────────────────────────────

check('a standard rental moves in on available_from',
  moveInDate(home({ available_from: '2027-01-10' })), '2027-01-10')

// The bug this used to guard — reading only `available_from` and dropping
// every sublease to the bottom — is gone by construction: a sublease's start
// date IS `available_from` now, in one column, so there is no second column
// left to forget. What is still worth asserting is that a sublease sorts by
// the same date as everything else rather than falling out of the shelf.
// Historical note: reading only `available_from` used to drop every sublease to
// the bottom of the shelf, because subleases carry their start date in a
// different column and leave that one null.
check('a sublease moves in on its start date',
  moveInDate(home({ listing_type: 'sublease', available_from: '2027-05-15' })), '2027-05-15')
check('a lease transfer does too',
  moveInDate(home({ listing_type: 'lease_transfer', available_from: '2027-05-15' })), '2027-05-15')

check('a timestamp is truncated to its day',
  moveInDate(home({ available_from: '2027-01-10T00:00:00+00:00' })), '2027-01-10')
check('a listing that never said has no date', moveInDate(home()), null)
check('and neither does a malformed one',
  moveInDate(home({ available_from: 'soon' })), null)

// ── The ordering ────────────────────────────────────────────────────────────

{
  const list = [
    home({ slug: 'late', available_from: '2027-08-01' }),
    home({ slug: 'sub', listing_type: 'sublease', available_from: '2027-02-01' }),
    home({ slug: 'now', available_from: '2020-01-01' }),
    home({ slug: 'undated' }),
  ]
  check('soonest move-in first, subleases included',
    featuredHomes(list).map(h => h.slug), ['now', 'sub', 'late', 'undated'])
}

// "No date given" is not "available today". Sorting an undated listing to the
// front of a shelf ordered by move-in date is the one ordering mistake a
// student would read as a lie.
check('an undated listing goes last, not first',
  [home({ slug: 'x' }), home({ slug: 'y', available_from: '2030-01-01' })]
    .sort(byMoveInSoonest).map(h => h.slug), ['y', 'x'])

{
  // Same date on both: the order still has to be total, or the shelf
  // reshuffles on every ISR revalidation and a listing that was third is
  // suddenly first for no reason anybody can explain.
  const tie = [
    home({ slug: 'b', available_from: '2027-03-01', asu_score: 9 }),
    home({ slug: 'a', available_from: '2027-03-01', asu_score: 9 }),
  ]
  check('ties break on slug, so the order is stable between renders',
    [...tie].sort(byMoveInSoonest).map(h => h.slug),
    [...tie].reverse().sort(byMoveInSoonest).map(h => h.slug))
  check('a better ASU score breaks a date tie first',
    [home({ slug: 'a', available_from: '2027-03-01', asu_score: 2 }),
     home({ slug: 'z', available_from: '2027-03-01', asu_score: 9 })]
      .sort(byMoveInSoonest).map(h => h.slug), ['z', 'a'])
}

// ── What reaches the shelf ──────────────────────────────────────────────────

check('unfeatured listings are not on the shelf',
  featuredHomes([home({ slug: 'in' }), home({ slug: 'out', is_featured: false })]).map(h => h.slug),
  ['in'])

// A fallback to "everything" here would make a forgotten toggle invisible: the
// home page would look exactly the same curated or not.
check('nothing featured means an empty shelf, never a fallback to everything',
  featuredHomes([home({ is_featured: false }), home({ slug: 'b', is_featured: false })]), [])

// ── The hero slider ─────────────────────────────────────────────────────────

{
  const list = [
    home({ slug: 'first', available_from: '2027-01-01' }),
    home({ slug: 'delrio-house', available_from: '2027-09-01' }),
  ]
  check('the preferred slug leads when it is on the shelf',
    heroSlides(list, 'delrio-house').map(h => h.slug), ['delrio-house', 'first'])

  // A slug is a preference, never a reference. Pinning one and then trusting
  // it is how a hero ends up advertising a home whose plan lapsed.
  check('and is silently ignored when it is not',
    heroSlides(list, 'gone').map(h => h.slug), ['first', 'delrio-house'])
  check('an unfeatured preferred slug does not sneak onto the shelf',
    heroSlides([home({ slug: 'delrio-house', is_featured: false }), home({ slug: 'ok' })], 'delrio-house')
      .map(h => h.slug), ['ok'])
  check('the slider is capped',
    heroSlides(Array.from({ length: 12 }, (_, i) =>
      home({ slug: `s${i}`, available_from: `2027-01-${String(i + 1).padStart(2, '0')}` }))).length,
    HERO_SLIDE_LIMIT)
  check('an empty shelf gives an empty hero, not an unfeatured home',
    heroSlides([home({ is_featured: false })], 'delrio-house'), [])
}

// ── The label ───────────────────────────────────────────────────────────────

check('a future date is named', moveInLabel(home({ available_from: '2027-08-15' }), '2027-06-01'), 'Available Aug 15')
check('a date in another year says which', moveInLabel(home({ available_from: '2028-01-05' }), '2027-06-01'), 'Available Jan 5, 2028')
// Printing a move-in date that has already passed reads as a stale listing.
check('a past date reads as available now', moveInLabel(home({ available_from: '2025-01-01' }), '2027-06-01'), 'Available now')
check('today reads as available now', moveInLabel(home({ available_from: '2027-06-01' }), '2027-06-01'), 'Available now')
check('no date prints nothing at all', moveInLabel(home(), '2027-06-01'), null)

// ── Report ──────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ the featured shelf is ordered by real move-in date, caps the hero, and never falls back to showing everything')
