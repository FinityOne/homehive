// Does the welcome letter promise exactly what the platform will deliver?
//
// The failure this guards against is not a crash — it is an email that says one
// number and a checkout that charges another. Nothing here touches the network
// or the database: it asserts the properties the copy depends on, so a change
// to the price list, the offer or the template cannot quietly desynchronise
// the inbox from the invoice.

import assert from 'node:assert/strict'
import {
  INTRO_OFFER, INTRO_COUPON_ID,
  introPriceCents, introSavingsCents, introPriceLabel, listPriceLabel,
  offerIsOpen, offerDaysLeft, offerEndsLabel, offerUrgency,
} from '../src/lib/landlordIntroOffer.ts'
import { renderWelcomeEmail, WELCOME_CATEGORY, welcomeTierFor, SENDER } from '../src/lib/landlordWelcomeEmail.ts'
import { PLANS, PLAN_ORDER, formatUsd } from '../src/lib/landlordPlans.ts'
import { looksUndeliverable, firstNameOf } from '../src/lib/emailDeliverability.ts'

process.env.EMAIL_UNSUBSCRIBE_SECRET ??= 'placeholder'

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log(`  ✓ ${name}`) }

const STATS = {
  topListingLeads: 126, medianListingLeads: 4, totalLeads: 310,
  distinctRenters: 198, siteVisits: 2014, tours: 7, liveListings: 3,
}
const ZERO_STATS = {
  topListingLeads: 0, medianListingLeads: 0, totalLeads: 0,
  distinctRenters: 0, siteVisits: 0, tours: 0, liveListings: 0,
}

const base = {
  to: 'landlord@example.com',
  firstName: 'Sam',
  site: 'https://homehive.live',
  stats: STATS,
  propertyCount: 0,
  hiddenCount: 0,
  ownLeads: 0,
  now: new Date('2026-12-11T19:00:00Z'),
}

const render = (over = {}) => renderWelcomeEmail({ ...base, ...over })

console.log('\nLandlord welcome letter\n')

// ─── THE OFFER ───────────────────────────────────────────────────────────────

check('the discount is a real fraction off the real list price', () => {
  for (const t of PLAN_ORDER) {
    const list = PLANS[t].priceCents
    const intro = introPriceCents(t)
    assert.ok(intro > 0, `${t} intro price must be positive`)
    assert.ok(intro < list, `${t} intro price must be below list`)
    // Matches Stripe's own rounding (nearest cent, half up) so the email and
    // the card statement cannot disagree by a cent.
    assert.equal(intro, Math.round(list * (1 - INTRO_OFFER.percentOff / 100)))
  }
})

check('the reference price is the live list price, never an inflated was-price', () => {
  for (const t of PLAN_ORDER) {
    assert.equal(listPriceLabel(t), `${formatUsd(PLANS[t].priceCents)}/mo`)
  }
})

check('savings are the discount times the discounted months', () => {
  for (const t of PLAN_ORDER) {
    assert.equal(introSavingsCents(t), (PLANS[t].priceCents - introPriceCents(t)) * INTRO_OFFER.months)
  }
})

check('the coupon id is versioned, so a price change cannot mutate a live coupon', () => {
  assert.match(INTRO_COUPON_ID, /_v\d+$/)
  assert.ok(INTRO_COUPON_ID.includes(String(INTRO_OFFER.percentOff)))
})

check('the deadline is a real date, and closes', () => {
  assert.match(INTRO_OFFER.endsOn, /^\d{4}-\d{2}-\d{2}$/)
  const dayBefore = new Date(`${INTRO_OFFER.endsOn}T12:00:00Z`)
  assert.equal(offerIsOpen(dayBefore), true, 'the last day must still count')
  const after = new Date(Date.parse(`${INTRO_OFFER.endsOn}T12:00:00Z`) + 2 * 86_400_000)
  assert.equal(offerIsOpen(after), false, 'the offer must actually close')
  assert.equal(offerDaysLeft(after), 0, 'days left never goes negative')
  assert.equal(offerUrgency(after), 'closed')
})

check('urgency language stays true as the deadline approaches', () => {
  const minus = d => new Date(Date.parse(`${INTRO_OFFER.endsOn}T12:00:00Z`) - d * 86_400_000)
  assert.equal(offerUrgency(minus(0)), 'today is the last day')
  assert.equal(offerUrgency(minus(5)), '5 days left')
  assert.ok(offerUrgency(minus(60)).startsWith('open until'))
})

check('the end date is written out, not numeric', () => {
  // "01/31/2027" reads as a different date in most of the world.
  assert.ok(/[A-Za-z]{3,}/.test(offerEndsLabel()), 'month must be a word')
})

// ─── THE LETTER ──────────────────────────────────────────────────────────────

check('the subject carries the offer, not a bare greeting', () => {
  const { subject } = render()
  assert.ok(subject.includes(`${INTRO_OFFER.percentOff}%`), subject)
  assert.ok(subject.length <= 90, `subject is ${subject.length} chars`)
})

check('every price in the body comes from the price list', () => {
  const { html } = render({ propertyCount: 0 })
  const tier = welcomeTierFor(0)
  assert.ok(html.includes(formatUsd(introPriceCents(tier))), 'intro price missing')
  assert.ok(html.includes(formatUsd(PLANS[tier].priceCents)), 'list price missing')
  // The list price must be struck through somewhere — that is what makes the
  // comparison honest rather than a bare "50% off" with no reference.
  assert.match(html, /<s [^>]*>\$\d/)
})

check('the code appears, and so does the deadline', () => {
  const { html } = render()
  assert.ok(html.includes(INTRO_OFFER.code), 'promotion code missing')
  assert.ok(html.includes(offerEndsLabel()), 'end date missing')
})

check('the CTA pre-applies the code rather than asking them to type it', () => {
  const { html } = render()
  assert.ok(html.includes(`/landlord/subscribe?offer=${INTRO_OFFER.code}`), 'offer link missing')
})

check('all four rental situations are named', () => {
  const { html } = render()
  for (const phrase of ['Sublease', 'Hand your lease off', 'Rent bedrooms out one at a time', 'Rent the whole place']) {
    assert.ok(html.includes(phrase), `missing situation: ${phrase}`)
  }
  // And the agent/manager case, which cuts across all four.
  assert.ok(/agent or a manager/i.test(html), 'the manager case is missing')
})

check('the quoted tier is one that actually fits their portfolio', () => {
  // Quoting Starter to somebody with three properties quotes a price that
  // cannot do what the email asks them to do.
  assert.equal(welcomeTierFor(0), 'starter')
  assert.equal(welcomeTierFor(1), 'starter')
  assert.equal(welcomeTierFor(3), 'growth')
  for (const n of [0, 1, 3, 9]) {
    const tier = welcomeTierFor(n)
    assert.ok(PLANS[tier].propertyLimit >= Math.max(1, n), `${tier} cannot hold ${n}`)
    const { html } = renderWelcomeEmail({ ...base, propertyCount: n })
    assert.ok(html.includes(formatUsd(introPriceCents(tier))), `wrong tier priced for ${n} properties`)
  }
})

check('a zero is never printed as a statistic', () => {
  const { html } = render({ stats: ZERO_STATS })
  assert.ok(!/>0<\/div>/.test(html), 'a zero reached the stat row')
  // And the letter still renders — the pitch gets quieter, it does not break.
  assert.ok(html.includes(INTRO_OFFER.code))
})

check('nothing is claimed about their own inquiries unless there are some', () => {
  const none = render({ propertyCount: 1, ownLeads: 0 }).html
  assert.ok(!/already inquired/.test(none), 'claimed inquiries that do not exist')
  const some = render({ propertyCount: 1, ownLeads: 4 }).html
  assert.ok(/4 students have<\/strong>\s*already inquired|already inquired/.test(some))
})

check('a hidden listing is explained; a visible one is not', () => {
  const hidden = render({ propertyCount: 1, hiddenCount: 1 }).html
  assert.ok(/not visible on the public site/.test(hidden))
  const visible = render({ propertyCount: 1, hiddenCount: 0 }).html
  assert.ok(!/not visible on the public site/.test(visible))
})

check('singular and plural both read correctly', () => {
  const one = render({ propertyCount: 1, hiddenCount: 1 })
  assert.ok(one.html.includes('the property you built is'))
  assert.ok(!/1 listings/.test(one.subject + one.html), one.subject)
  const many = render({ propertyCount: 3, hiddenCount: 3 })
  assert.ok(many.html.includes('the 3 properties you built are'))
})

check('the unsubscribe link is present and signed', () => {
  const { html } = render()
  assert.ok(html.includes('/api/email/unsubscribe?'), 'no unsubscribe link')
  assert.ok(html.includes(`c=${WELCOME_CATEGORY}`), 'wrong opt-out category')
  assert.match(html, /[?&]t=[A-Za-z0-9_-]+/, 'unsubscribe link is not signed')
})

check('the recipient name is escaped into the greeting', () => {
  const { html } = render({ firstName: '<script>x</script>' })
  assert.ok(!html.includes('<script>'), 'name was interpolated unescaped')
  assert.ok(html.includes('&lt;script&gt;'))
})

check('a missing name degrades to a greeting, not to a blank', () => {
  const { html } = render({ firstName: '' })
  assert.ok(html.includes('Hi there,'))
})

check('the letter is long, but not so long Gmail clips it silently', () => {
  const { html } = render({ propertyCount: 2, hiddenCount: 2, ownLeads: 9 })
  // Gmail clips above ~102KB and hides everything past it behind a link —
  // including, fatally, the unsubscribe footer.
  assert.ok(html.length < 102_000, `${html.length} bytes risks Gmail clipping`)
  assert.ok(html.length > 8_000, 'this is meant to be the long one')
})

check('the first-person voice is signed by a person, with a live reply address', () => {
  const { html } = render()
  // The letter offers to look at their photos and says a reply comes to a
  // person. Signing that as a department retracts the offer in one line.
  assert.ok(html.includes(`— ${SENDER.name}`), 'the letter is not signed by name')
  assert.ok(!/—\s*The HomeHive team/.test(html), 'signed by a department')
  assert.ok(html.includes(SENDER.replyTo), 'the reply address is missing from the sign-off')
  // The copy wraps across source lines, so whitespace is matched loosely.
  assert.ok(/comes to me,\s+not to a\s+ticket queue/.test(html), 'the reply promise went missing')
})

// ─── THE AUDIENCE GUARDS ─────────────────────────────────────────────────────

check('known typo domains are refused', () => {
  assert.equal(looksUndeliverable('jimena@gmail.con'), true)
  assert.equal(looksUndeliverable('GP85254@GMAIL.CON'.toLowerCase()), true)
  assert.equal(looksUndeliverable('someone@gmail.com'), false)
  assert.equal(looksUndeliverable('no-at-sign'), true)
  assert.equal(looksUndeliverable('trailing@dot.'), true)
})

check('a first name is found, or politely given up on', () => {
  assert.equal(firstNameOf('Genaro Perez', 'gp@x.com'), 'Genaro')
  assert.equal(firstNameOf(null, 'michelle@x.com'), 'Michelle')
  assert.equal(firstNameOf(null, 'gp85254@x.com'), 'there')
  assert.equal(firstNameOf('   ', 'nunee03@x.com'), 'there')
})

console.log(`\n${checks} checks passed\n`)
