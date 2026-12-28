// Does Featured Boost keep the promises it makes?
//
// Four kinds of claim are asserted here, and each one exists because getting it
// wrong costs money or trust rather than a rendering glitch:
//
//   1. **The price arithmetic.** The pitch quotes the card fee as the reason
//      the price is $4.99. If the fee number drifts from the price, the
//      justification becomes a lie in an email that has already been sent.
//   2. **Eligibility is the home page's own filter.** Selling a slot to a
//      listing the home page would drop is selling nothing. Every condition the
//      marketing feed applies has to refuse a boost.
//   3. **The window.** `BOOST_DAYS` is stated in three places; a boost must be
//      active for exactly that long and not a day more.
//   4. **The copy's honesty.** No invented figures, the group number only in
//      its sanctioned phrasing, and a working unsubscribe on everything
//      non-transactional.
//
// Nothing here touches the database or the network.

import assert from 'node:assert/strict'
import {
  BOOST_PRICE_CENTS, BOOST_FEE_CENTS, BOOST_NET_CENTS, BOOST_DAYS,
  BOOST_INCLUDES, GROUP_REACH, BOOST_OFFER_CATEGORY, BOOST_SPOTLIGHT_CATEGORY,
  boostEligibility, boostWindow, boostIsActive, boostDaysLeft,
  formatBoostPrice, groupReachLine,
} from '../src/lib/featuredBoost.ts'
import {
  renderBoostOfferEmail, renderBoostReceiptEmail, renderSpotlightEmail,
  spotlightSubject, spotlightIntro, listingFactLine,
} from '../src/lib/featuredBoostEmails.ts'
import { groupPostCaption } from '../src/lib/featuredBoostSocial.ts'
import { SOURCE_META } from '../src/lib/platformFees.ts'
import { EMPTY_STATS } from '../src/lib/platformStats.ts'

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log(`  ✓ ${name}`) }

const LISTING = {
  name: 'Villas on Apache',
  slug: 'villas-on-apache',
  address: '1020 E Apache Blvd, Tempe',
  price: 950,
  beds: 4,
  baths: 2,
  available: 2,
  asuDistance: 0.4,
  availableFrom: '2027-08-01',
  imageUrl: 'https://example.com/a.jpg',
}

/** A listing the home page would show. Each test breaks exactly one thing. */
const LIVE = {
  id: 'p1',
  slug: 'villas-on-apache',
  name: 'Villas on Apache',
  is_active: true,
  admin_status: 'active',
  is_test: false,
  archived_at: null,
  listing_status: 'active',
  marketing_enabled: true,
  show_when_rented: false,
}

const SITE = 'https://homehive.live'

console.log('\nFeatured Boost\n')

// ─── PRICE ───────────────────────────────────────────────────────────────────

check('the price is the one the copy quotes', () => {
  assert.equal(BOOST_PRICE_CENTS, 499)
  assert.equal(formatBoostPrice(), '$4.99')
})

check('the card fee is real arithmetic, and smaller than the price', () => {
  // 2.9% + 30c on $4.99 = 44.47c → 44c. The pitch says "about $0.44 of the
  // $4.99 goes to the card processor", so this has to stay true.
  assert.equal(BOOST_FEE_CENTS, 44)
  assert.ok(BOOST_FEE_CENTS < BOOST_PRICE_CENTS, 'the fee cannot exceed the price')
  assert.equal(BOOST_NET_CENTS, BOOST_PRICE_CENTS - BOOST_FEE_CENTS)
  assert.ok(BOOST_NET_CENTS > 0, 'a boost must not lose money')
})

check('the fee is a big enough share of the ticket to justify the floor', () => {
  // The honesty of "we set it at the floor" rests on the fee being a material
  // share. If a price change made it trivial, the paragraph needs rewriting.
  const share = BOOST_FEE_CENTS / BOOST_PRICE_CENTS
  assert.ok(share > 0.05, `the fee is only ${(share * 100).toFixed(1)}% — the pricing paragraph no longer holds`)
})

check('Featured Boost is its own revenue source in the books', () => {
  // Folded into another source, the one-off would be invisible in the P&L and
  // the admin could not reconcile a purchase against the approval queue.
  assert.ok(SOURCE_META.featured_boost, 'no revenue source for boosts')
  assert.equal(SOURCE_META.featured_boost.group, 'saas')
})

// ─── THE WINDOW ──────────────────────────────────────────────────────────────

check('a boost lasts exactly BOOST_DAYS', () => {
  const paid = new Date('2027-01-10T18:00:00Z')
  const w = boostWindow(paid)
  const days = (new Date(w.until) - new Date(w.from)) / 86400000
  assert.equal(days, BOOST_DAYS)
})

check('an active boost reads active, and an expired one does not', () => {
  const paid = new Date('2027-01-10T18:00:00Z')
  const w = boostWindow(paid)
  const row = { status: 'paid', featured_until: w.until }
  assert.equal(boostIsActive(row, new Date('2027-01-20T00:00:00Z')), true)
  assert.equal(boostIsActive(row, new Date('2027-03-01T00:00:00Z')), false)
  // The boundary: the instant it ends, it has ended.
  assert.equal(boostIsActive(row, new Date(w.until)), false)
})

check('an unpaid boost is never active, whatever its window says', () => {
  const w = boostWindow(new Date('2027-01-10T18:00:00Z'))
  for (const status of ['pending', 'refunded']) {
    assert.equal(boostIsActive({ status, featured_until: w.until }, new Date('2027-01-11T00:00:00Z')), false)
  }
})

check('days left never goes negative', () => {
  const w = boostWindow(new Date('2027-01-10T18:00:00Z'))
  assert.equal(boostDaysLeft({ featured_until: w.until }, new Date('2027-06-01T00:00:00Z')), 0)
  assert.equal(boostDaysLeft({ featured_until: null }), 0)
  assert.ok(boostDaysLeft({ featured_until: w.until }, new Date('2027-01-11T18:00:00Z')) <= BOOST_DAYS)
})

// ─── ELIGIBILITY ─────────────────────────────────────────────────────────────

check('a live, promoted, active listing can be boosted', () => {
  assert.equal(boostEligibility(LIVE).ok, true)
})

check('every filter the home page applies also refuses a boost', () => {
  // This is the list from getHomeCardsServer({ marketingOnly: true }). A
  // listing that fails any of them never reaches the shelf, so a slot sold
  // against it is a slot that does not exist.
  const breakers = [
    ['archived', { archived_at: '2027-01-01T00:00:00Z' }],
    ['a test listing', { is_test: true }],
    ['not admin-active', { admin_status: 'pending' }],
    ['switched off', { is_active: false }],
    ['marked rented', { listing_status: 'rented' }],
    ['inactive', { listing_status: 'inactive' }],
    ['promotion turned off', { marketing_enabled: false }],
    ['no public address', { slug: null }],
  ]
  for (const [why, patch] of breakers) {
    const result = boostEligibility({ ...LIVE, ...patch })
    assert.equal(result.ok, false, `${why} should not be boostable`)
    assert.ok(result.reason.length > 20, `${why} needs a reason a landlord can act on`)
    assert.equal(typeof result.fixable, 'boolean')
  }
})

check('a rented listing is refused even when it is shown on the browse page', () => {
  // `show_when_rented` keeps a rented listing visible under PUBLIC_STATUS_FILTER,
  // which is right for browse and wrong for the home page — featuring a place
  // nobody can apply for is the worst slot we could sell.
  const r = boostEligibility({ ...LIVE, listing_status: 'rented', show_when_rented: true })
  assert.equal(r.ok, false)
})

// ─── THE COPY ────────────────────────────────────────────────────────────────

check('the three things it buys are stated, and only three', () => {
  assert.equal(BOOST_INCLUDES.length, 3)
  assert.ok(BOOST_INCLUDES[0].includes(String(BOOST_DAYS)))
})

check('the group figure only ever appears in its sanctioned phrasing', () => {
  const line = groupReachLine()
  assert.ok(line.includes('combined'), 'the number must describe group size, not an audience we deliver')
  assert.ok(line.includes('25,000+'))
  // Every surface that mentions the groups must go through that helper, so the
  // raw number can never be promised as a reach.
  const surfaces = [
    renderBoostOfferEmail({ to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 0, site: SITE, stats: EMPTY_STATS }).html,
    renderBoostReceiptEmail({ to: 'a@b.com', firstName: 'Sam', listing: LISTING, site: SITE, featuredUntil: boostWindow(new Date()).until, audienceSize: 12 }).html,
    groupPostCaption(LISTING, SITE).instructions.join(' '),
  ]
  for (const html of surfaces) {
    if (!html.includes('25,000')) continue
    assert.ok(html.includes('combined'), 'a bare 25,000 escaped without the "combined members" framing')
  }
  assert.match(GROUP_REACH.countedOn, /^\d{4}-\d{2}-\d{2}$/, 'the counted date must be a real date')
})

check('no email invents a figure when there is no data behind it', () => {
  // EMPTY_STATS is what a failed read returns. Lines whose figure is missing
  // must drop, not render a zero and not reach for an adjective.
  const { html } = renderBoostOfferEmail({
    to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 0, site: SITE, stats: EMPTY_STATS,
  })
  assert.ok(!/\b0 (students|renters|inquiries|views)\b/i.test(html), 'a zero was rendered as a figure')
  for (const banned of ['thousands of students', 'hundreds of students', 'guaranteed']) {
    assert.ok(!html.toLowerCase().includes(banned), `the offer email claims "${banned}"`)
  }
})

check('the offer email names the listing and links straight to checkout', () => {
  const { subject, html } = renderBoostOfferEmail({
    to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 2, site: SITE, stats: EMPTY_STATS,
  })
  assert.ok(subject.includes(LISTING.name), 'the subject must name their place')
  assert.ok(subject.includes('$4.99'))
  // The deep link is what makes the email land on a page with that listing
  // already selected.
  assert.ok(html.includes(`/landlord/boost?listing=${LISTING.slug}`), 'no deep link to the buy page')
  assert.ok(html.includes('card processor'), 'the price justification was dropped')
})

check('the offer never tells a months-old listing that it was listed "recently"', () => {
  // The opener is the one line that has to be true about the reader rather
  // than about the product. A landlord who listed in August and is told they
  // listed recently has no reason to believe the figures underneath it.
  const recent = renderBoostOfferEmail({
    to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 0,
    site: SITE, stats: EMPTY_STATS, listedDaysAgo: 3,
  }).html
  assert.ok(recent.includes('recently'), 'a genuinely new listing should get the "recently" opener')

  for (const days of [31, 126, 281]) {
    const old = renderBoostOfferEmail({
      to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 0,
      site: SITE, stats: EMPTY_STATS, listedDaysAgo: days,
    }).html
    assert.ok(!old.includes('recently'), `a ${days}-day-old listing was called "recently"`)
    assert.ok(old.includes('is live on HomeHive'), 'the older-listing opener went missing')
  }

  // Unknown age takes the wording that is true either way.
  for (const unknown of [null, undefined]) {
    const html = renderBoostOfferEmail({
      to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 0,
      site: SITE, stats: EMPTY_STATS, listedDaysAgo: unknown,
    }).html
    assert.ok(!html.includes('recently'), 'an unknown listing age claimed "recently"')
  }
})

check('every non-transactional email carries a working unsubscribe', () => {
  process.env.EMAIL_UNSUBSCRIBE_SECRET ??= 'placeholder'
  const offer = renderBoostOfferEmail({
    to: 'a@b.com', firstName: 'Sam', listing: LISTING, otherListings: 0, site: SITE, stats: EMPTY_STATS,
  }).html
  const spotlight = renderSpotlightEmail({
    to: 'student@asu.edu', firstName: 'Jordan', listing: LISTING, site: SITE, intro: null,
  }).html
  assert.ok(offer.includes(`c=${BOOST_OFFER_CATEGORY}`), 'the offer email has no unsubscribe')
  assert.ok(spotlight.includes(`c=${BOOST_SPOTLIGHT_CATEGORY}`), 'the spotlight email has no unsubscribe')
  for (const html of [offer, spotlight]) {
    assert.ok(html.includes('/api/email/unsubscribe?'), 'the unsubscribe link is not the real one')
    assert.ok(html.includes('&t='), 'the unsubscribe link is unsigned')
  }
})

check('the receipt is transactional — no unsubscribe on a payment receipt', () => {
  const { html } = renderBoostReceiptEmail({
    to: 'a@b.com', firstName: 'Sam', listing: LISTING, site: SITE,
    featuredUntil: boostWindow(new Date()).until, audienceSize: 40,
  })
  assert.ok(!html.includes('/api/email/unsubscribe'), 'nobody may opt out of being told what they bought')
  // And it must set the sequence straight, or a buyer reads silence as nothing
  // having happened.
  assert.ok(/home page/i.test(html))
  assert.ok(/read/i.test(html), 'the receipt must explain that a person reads the email first')
})

check('the spotlight email says what "verified" means where it claims it', () => {
  const { html } = renderSpotlightEmail({
    to: 'student@asu.edu', firstName: 'Jordan', listing: LISTING, site: SITE, intro: null,
  })
  assert.ok(html.includes('HomeHive verified'))
  assert.ok(html.includes('not inspected') || html.includes('have not inspected'),
    'the badge is only honest beside its disclaimer')
})

check('an admin can override the subject and the intro, and empty means default', () => {
  const custom = renderSpotlightEmail({
    to: 's@asu.edu', firstName: 'Jordan', listing: LISTING, site: SITE,
    intro: 'Two rooms just opened in a house my friend lived in.',
    subjectOverride: 'Two rooms, four minutes from campus',
  })
  assert.equal(custom.subject, 'Two rooms, four minutes from campus')
  assert.ok(custom.html.includes('Two rooms just opened'))

  // Blank, or whitespace, falls back rather than sending an empty paragraph.
  const blank = renderSpotlightEmail({
    to: 's@asu.edu', firstName: 'Jordan', listing: LISTING, site: SITE, intro: '   ', subjectOverride: '  ',
  })
  assert.equal(blank.subject, spotlightSubject(LISTING))
  assert.ok(blank.html.includes(spotlightIntro(LISTING).slice(0, 30)))
})

check('user-supplied prose is escaped, never interpolated raw', () => {
  const { html } = renderSpotlightEmail({
    to: 's@asu.edu', firstName: 'Jordan', listing: LISTING, site: SITE,
    intro: '<script>alert(1)</script>',
  })
  assert.ok(!html.includes('<script>alert(1)</script>'), 'an admin intro reached the body unescaped')
  assert.ok(html.includes('&lt;script&gt;'))
})

check('a listing with almost no facts still renders', () => {
  // A listing row can be this thin, and an email that throws is worse than a
  // short one. Every optional line must simply vanish.
  const thin = {
    name: 'A place', slug: 'a-place', address: null, price: null, beds: null,
    baths: null, available: null, asuDistance: null, availableFrom: null, imageUrl: null,
  }
  assert.equal(listingFactLine(thin), '')
  for (const render of [
    () => renderSpotlightEmail({ to: 's@asu.edu', firstName: 'Jordan', listing: thin, site: SITE, intro: null }),
    () => renderBoostOfferEmail({ to: 'a@b.com', firstName: 'Sam', listing: thin, otherListings: 0, site: SITE, stats: EMPTY_STATS }),
    () => renderBoostReceiptEmail({ to: 'a@b.com', firstName: 'Sam', listing: thin, site: SITE, featuredUntil: boostWindow(new Date()).until, audienceSize: 0 }),
  ]) {
    const out = render()
    assert.ok(out.html.length > 500)
    assert.ok(out.subject.length > 0)
  }
})

// ─── THE GROUP POST ──────────────────────────────────────────────────────────

check('the pasted caption keeps its bold and its link', () => {
  const post = groupPostCaption(LISTING, SITE)
  // Bold survives a plain-text composer only as the Unicode block.
  assert.notEqual(post.unicode, post.plain, 'nothing was bolded')
  assert.ok(/[\u{1D5D4}-\u{1D607}]/u.test(post.unicode), 'the bold is not the Unicode sans-bold block')
  // And the link must NOT be in it — a transliterated URL is a 404.
  assert.ok(post.unicode.includes(post.url), 'the URL was mangled by the bold transliteration')
  assert.ok(post.plain.includes(post.url))
})

check('the group post is attributed and carries the tracking params', () => {
  const post = groupPostCaption(LISTING, SITE)
  assert.ok(post.url.includes('utm_source=facebook'))
  assert.ok(post.url.includes(`/homes/${LISTING.slug}`))
  assert.ok(post.unicode.includes('HomeHive'))
  assert.ok(post.instructions.length >= 3, 'the admin needs to be told what to do with it')
})

console.log(`\n${checks} checks passed\n`)
