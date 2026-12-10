// Can a landlord promote their own place, and does the public page tell the
// truth about what that costs?
//
// Two features and one page landed together, and all three have a way of
// failing quietly rather than loudly:
//
//   1. **The free claim.** /features prints a Free or Plan badge on every row.
//      If `landlordAccess.ts` ever moves the paywall over a row this page calls
//      free, the portal locks a feature our marketing promised — the worst
//      failure available here, because it is a promise broken in the first
//      thirty seconds of use. `assertMatrixMatchesAccess` holds every claim
//      against the real gate.
//   2. **The allow-lists.** `landlordPromote.ts` names channels and materials
//      by id out of `growthLinks.ts` and `distributionKits.ts`. Renaming one
//      there would throw at import — which is the point — so this asserts the
//      import works and the lists are what the UI expects.
//   3. **The honesty of the numbers.** `promoteVerdict` must not crown a best
//      channel off one visitor, and `channelTotals` must not turn two links
//      into two channels. Both are arithmetic over fabricated rows here; no
//      database is touched.

import assert from 'node:assert/strict'
import {
  LANDLORD_CHANNELS, LANDLORD_CHANNEL_IDS, LANDLORD_MATERIALS, LANDLORD_MATERIAL_IDS,
  CHANNEL_GUIDANCE, isLandlordChannel, isLandlordMaterial,
  promoteCampaignTag, promoteLabel, channelTotals, promoteVerdict,
  buildLandlordCopy, VERDICT_MIN_VISITORS,
} from '../src/lib/landlordPromote.ts'
import { CHANNELS } from '../src/lib/growthLinks.ts'
import {
  FEATURE_GROUPS, groupsFor, countBy, matrixProblems, assertMatrixMatchesAccess,
} from '../src/lib/featureMatrix.ts'
import { isFreeLandlordPath } from '../src/lib/landlordAccess.ts'

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log(`  ✓ ${name}`) }

const link = (over = {}) => ({
  id: 'l1', channel: 'facebook_group', label: 'x', shortUrl: 'https://h/g/abc',
  targetUrl: 'https://h/homes/x', createdAt: '2026-12-01T00:00:00Z', isArchived: false,
  views: 0, visitors: 0, lastTouch: null, ...over,
})

console.log('\nLandlord promotion\n')

// ─── THE ALLOW-LISTS ──────────────────────────────────────────────────────────

check('every landlord channel resolves to a real channel', () => {
  assert.equal(LANDLORD_CHANNELS.length, LANDLORD_CHANNEL_IDS.length)
  for (const c of LANDLORD_CHANNELS) {
    assert.ok(CHANNELS.some(x => x.id === c.id), `${c.id} is not in CHANNELS`)
    assert.ok(c.utm_source && c.utm_medium, `${c.id} has no UTM pair`)
  }
})

check('every landlord channel has landlord-voiced guidance', () => {
  for (const id of LANDLORD_CHANNEL_IDS) {
    const g = CHANNEL_GUIDANCE[id]
    assert.ok(g && g.length > 20, `${id} has no guidance`)
    // The admin vocabulary must not leak into a landlord's portal.
    assert.ok(!/Social Promo|admin/i.test(g), `${id} guidance leaks internal wording`)
  }
})

check('the platform-only channels stay out of the landlord picker', () => {
  // `email` is OUR newsletter; `tear_off` is part of the flyer, not a choice.
  assert.equal(isLandlordChannel('email'), false)
  assert.equal(isLandlordChannel('tear_off'), false)
  assert.equal(isLandlordChannel('nonsense'), false)
  assert.equal(isLandlordChannel('facebook_group'), true)
})

check('every landlord material is about a listing', () => {
  assert.equal(LANDLORD_MATERIALS.length, LANDLORD_MATERIAL_IDS.length)
  for (const m of LANDLORD_MATERIALS) {
    assert.equal(m.needsListing, true, `${m.id} is not about a listing`)
  }
  // The two that advertise HomeHive rather than a house are ours, not theirs.
  assert.equal(isLandlordMaterial('qr-cards'), false)
  assert.equal(isLandlordMaterial('landlord-pitch'), false)
  assert.equal(isLandlordMaterial('flyer'), true)
})

// ─── NAMING AND REUSE ─────────────────────────────────────────────────────────

check('the campaign tag is month-grained, so one push is one row', () => {
  const a = promoteCampaignTag({ listingSlug: 'del-rio', channel: 'instagram', today: '2026-12-01' })
  const b = promoteCampaignTag({ listingSlug: 'del-rio', channel: 'instagram', today: '2026-12-28' })
  assert.equal(a, b, 'two posts in one month must reuse one campaign')
  const next = promoteCampaignTag({ listingSlug: 'del-rio', channel: 'instagram', today: '2027-01-04' })
  assert.notEqual(a, next, 'a new month must be a new, comparable run')
})

check('the tag separates listings, channels and owners from our own campaigns', () => {
  const one = promoteCampaignTag({ listingSlug: 'del-rio', channel: 'instagram', today: '2026-12-01' })
  const other = promoteCampaignTag({ listingSlug: 'cedar-row', channel: 'instagram', today: '2026-12-01' })
  const tiktok = promoteCampaignTag({ listingSlug: 'del-rio', channel: 'tiktok', today: '2026-12-01' })
  assert.notEqual(one, other)
  assert.notEqual(one, tiktok)
  // `owner-` is how /admin/marketing tells a landlord's push from ours.
  assert.ok(one.includes('owner-'), 'an owner tag must be identifiable as one')
  assert.ok(/^[a-z0-9-]+$/.test(one), 'a tag must be URL-safe')
})

check('the label names the place and the channel, not a blank field', () => {
  const label = promoteLabel({ listingName: 'Del Rio', channel: LANDLORD_CHANNELS[0] })
  assert.ok(label.includes('Del Rio'))
  assert.ok(label.includes(LANDLORD_CHANNELS[0].label))
})

// ─── WHAT CAME BACK ───────────────────────────────────────────────────────────

check('two links on one channel roll up to one channel row', () => {
  const totals = channelTotals([
    link({ id: 'a', channel: 'instagram', visitors: 3, views: 5, lastTouch: '2026-12-01T00:00:00Z' }),
    link({ id: 'b', channel: 'instagram', visitors: 2, views: 4, lastTouch: '2026-12-05T00:00:00Z' }),
    link({ id: 'c', channel: 'flyer', visitors: 1, views: 1 }),
  ])
  assert.equal(totals.length, 2)
  const ig = totals.find(t => t.channel === 'instagram')
  assert.equal(ig.links, 2)
  assert.equal(ig.visitors, 5)
  assert.equal(ig.views, 9)
  assert.equal(ig.lastTouch, '2026-12-05T00:00:00Z', 'the newest touch wins')
  assert.equal(totals[0].channel, 'instagram', 'busiest channel first')
})

check('a channel nobody reached keeps its zeroes instead of vanishing', () => {
  const totals = channelTotals([link({ channel: 'flyer' })])
  assert.equal(totals.length, 1)
  assert.equal(totals[0].visitors, 0)
})

check('no verdict is reached on too little traffic', () => {
  assert.equal(promoteVerdict({ links: [], windowDays: 30 }).tone, 'empty')

  const thin = promoteVerdict({
    links: [link({ visitors: VERDICT_MIN_VISITORS - 1, views: 20 })],
    windowDays: 30,
  })
  assert.equal(thin.tone, 'early')
  assert.ok(!/best|working channel/i.test(thin.headline), 'must not crown a channel yet')

  const enough = promoteVerdict({
    links: [
      link({ id: 'a', channel: 'instagram', visitors: 9, views: 20 }),
      link({ id: 'b', channel: 'flyer', visitors: 4, views: 6 }),
    ],
    windowDays: 30,
  })
  assert.equal(enough.tone, 'read')
  assert.ok(enough.headline.includes('Instagram'), 'the top channel is named once it can be')
})

check('an archived link counts for nothing in the verdict', () => {
  const v = promoteVerdict({
    links: [link({ visitors: 50, isArchived: true })],
    windowDays: 30,
  })
  assert.equal(v.tone, 'empty', 'only live links can produce a reading')
})

// ─── THE COPY ─────────────────────────────────────────────────────────────────

const LISTING = {
  name: 'Del Rio', slug: 'del-rio', price: 850, beds: 4, baths: 2,
  asu_distance: 0.8, rental_mode: 'by_room', available: 2,
  utilities_included: true, available_from: '2027-08-01',
}

check('every copy block carries the tracked link verbatim', () => {
  const blocks = buildLandlordCopy({ listing: LISTING, url: 'https://h/g/abc123', today: '2026-12-01' })
  assert.ok(blocks.length >= 4)
  for (const b of blocks) {
    assert.ok(b.text.includes('https://h/g/abc123'), `${b.id} lost the link`)
    assert.ok(b.label && b.blurb, `${b.id} has no label or blurb`)
  }
})

check('the copy speaks as the owner, never as the platform', () => {
  const blocks = buildLandlordCopy({ listing: LISTING, url: 'https://h/g/abc', today: '2026-12-01' })
  for (const b of blocks) {
    assert.ok(!/hello@homehive\.live/.test(b.text), `${b.id} signs off as us`)
    assert.ok(!/\bwe have\b/i.test(b.text), `${b.id} speaks as the platform`)
  }
})

check('an unset distance is never printed as a distance', () => {
  // `asu_distance = 0` means unknown, not "on campus". A flyer that claims
  // 0.0 miles is a lie printed two hundred times.
  const blocks = buildLandlordCopy({
    listing: { ...LISTING, asu_distance: 0 }, url: 'https://h/g/abc', today: '2026-12-01',
  })
  for (const b of blocks) {
    assert.ok(!/0 mi|0\.0 mi/.test(b.text), `${b.id} printed a zero distance`)
    assert.ok(/near campus/.test(b.text) || !/from campus/.test(b.text), `${b.id} implied a distance`)
  }
})

check('a listing with nothing set says nothing it cannot support', () => {
  const bare = {
    name: 'Unnamed Place', slug: 'unnamed', price: null, beds: null, baths: null,
    asu_distance: null, rental_mode: null, available: null,
    utilities_included: null, available_from: null,
  }
  const blocks = buildLandlordCopy({ listing: bare, url: 'https://h/g/abc', today: '2026-12-01' })
  for (const b of blocks) {
    assert.ok(!/\$/.test(b.text), `${b.id} invented a rent`)
    assert.ok(!/rooms? open|utilities included/.test(b.text), `${b.id} invented an amenity`)
  }
})

check('a move-in date in the past is never advertised', () => {
  const blocks = buildLandlordCopy({
    listing: { ...LISTING, available_from: '2026-08-01' },
    url: 'https://h/g/abc',
    today: '2026-12-01',
  })
  for (const b of blocks) {
    assert.ok(!/available Aug/.test(b.text), `${b.id} advertised a date that has passed`)
  }
})

// ─── THE PUBLIC PAGE'S CLAIMS ─────────────────────────────────────────────────

console.log('\nFeature matrix\n')

check('no feature claims to be free that the portal locks', () => {
  const problems = matrixProblems()
  assert.deepEqual(problems, [], `/features disagrees with the paywall:\n${JSON.stringify(problems, null, 2)}`)
  assertMatrixMatchesAccess()
})

check('the promotion features are on the free side of the gate', () => {
  const market = groupsFor('landlord').find(g => g.id === 'market')
  assert.ok(market, 'the Market your place group is missing')
  assert.ok(market.features.length >= 3)
  for (const f of market.features) {
    assert.equal(f.access, 'free', `${f.id} must be free`)
    assert.ok(f.path, `${f.id} needs a path so its claim is checkable`)
    assert.equal(isFreeLandlordPath(f.path), true, `${f.path} is gated`)
  }
})

check('every student feature is free, with no path to gate', () => {
  for (const g of groupsFor('student')) {
    for (const f of g.features) {
      assert.equal(f.access, 'free', `${f.id} must be free for students`)
    }
  }
  assert.equal(countBy('student', 'plan'), 0, 'there is no student tier to sell')
})

check('ids are unique, so React keys and anchors cannot collide', () => {
  const ids = FEATURE_GROUPS.flatMap(g => g.features.map(f => f.id))
  assert.equal(new Set(ids).size, ids.length, 'two features share an id')
  const groups = FEATURE_GROUPS.map(g => g.id)
  assert.equal(new Set(groups).size, groups.length, 'two groups share an id')
})

check('every row has a label and a sentence, and quotes no price', () => {
  for (const g of FEATURE_GROUPS) {
    assert.ok(g.label && g.blurb, `${g.id} has no label or blurb`)
    for (const f of g.features) {
      assert.ok(f.label && f.label.length > 2, `${f.id} has no label`)
      assert.ok(f.detail && f.detail.length > 20, `${f.id} has no detail`)
      // Prices live in landlordPlans.ts and nowhere else; a figure typed into
      // a feature line is a figure that goes stale silently.
      assert.ok(!/\$\d/.test(f.detail), `${f.id} quotes a price — read it from landlordPlans`)
    }
  }
})

check('there is a free landlord story worth printing on the page', () => {
  // The hero interpolates this count. Zero would read as "free: nothing".
  assert.ok(countBy('landlord', 'free') >= 8, 'the free tier should be worth describing')
  assert.ok(countBy('landlord', 'plan') > 0, 'something has to be worth paying for')
})

console.log(`\n${checks} checks passed\n`)
