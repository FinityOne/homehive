/**
 * Proves the Facebook-group poster says only true things.
 *
 * Worth a script rather than a reading, because this is the one surface where
 * HomeHive's own copy goes out over a listing's numbers, into a group of a few
 * thousand students, with no landlord and no tenant checking it on the way.
 * Every way of getting it wrong is quiet and public at the same time: a
 * missing `asu_distance` reading as "0 mi to ASU Tempe" is a house on the
 * football field, a by-room rent printed without "per room" underprices a
 * four-bedroom by a factor of four, and a "2 rooms open" on a listing with no
 * room data is an invented vacancy.
 *
 * The cases below therefore assert absence as hard as they assert presence.
 *
 * The second thing they pin down is attribution: the links in a caption are
 * the only evidence that any of this posting works, and /admin/marketing
 * buckets traffic by `utm_source` with a Meta detector that matches the word
 * "facebook". A caption tagged anything else is invisible on the dashboard
 * that exists to measure it.
 *
 * Run: npm run verify:promo
 */

const {
  buildPoster, buildCaption, rankPromoListings, milesOf, formatMiles,
  listingUrl, browseUrl, promoCampaign, promoToday, promoWeekday, prettyDate,
  trimTitle, posterFilename, rngFrom, GREETINGS, POSTER_THEMES, POSTER_SIZES,
  DAY_NAMES, PROMO_HASHTAGS, photoHostAllowlist, isAllowedPhotoUrl, DEFAULT_PHOTO_HOSTS,
} = await import('../src/lib/promoPoster.ts')

const pass = []
const fail = []

const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const checkThat = (name, ok, detail = '') => {
  ;(ok ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}

const SITE = 'https://homehive.live'
const TODAY = '2026-12-07' // a Monday
const MONDAY = 1

// ── FIXTURES ──────────────────────────────────────────────────────────────────

/** A listing row, with only the columns the poster reads. */
const listing = (over = {}) => ({
  id: 'p1',
  slug: 'del-rio-house',
  name: 'Del Rio House',
  address: '123 E Del Rio Dr, Tempe',
  price: 1450,
  beds: 4,
  baths: 2,
  sqft: '1,600',
  asu_distance: 0.8,
  rental_mode: 'whole_home',
  listing_type: 'standard_rental',
  utilities_included: false,
  available_from: '2026-11-01',
  available: 0,
  is_featured: false,
  created_at: '2026-11-20T18:00:00Z',
  image: 'https://x.supabase.co/storage/v1/object/public/property-images/a.jpg',
  nearby: [{ place: 'Hayden Library', travel_time: '12 min bike' }],
  tags: [],
  ...over,
})

const poster = (listings, over = {}) =>
  buildPoster({ listings, seed: 12345, weekday: MONDAY, today: TODAY, ...over })

// ── NOTHING IS INVENTED ───────────────────────────────────────────────────────
// `asu_distance` defaults to 0 in the database for every row nobody filled in,
// which is the same trap the browse map has with lat/lng: an unset number that
// formats perfectly. 0 is "we don't know", never "on campus".

check('an unset distance is null, not zero', milesOf({ asu_distance: 0 }), null)
check('a null distance is null', milesOf({ asu_distance: null }), null)
check('a real distance survives', milesOf({ asu_distance: 1.2 }), 1.2)
check('NaN is not a distance', milesOf({ asu_distance: NaN }), null)

{
  const spec = poster([listing({ asu_distance: 0 })])
  check('a card with no distance on file prints no proximity line', spec.cards[0].proximity, null)
}
{
  const spec = poster([listing()])
  check('a card with a distance prints it', spec.cards[0].proximity, '0.8 mi to ASU Tempe')
  check('the commute line is quoted from the landlord, not derived',
    spec.cards[0].commute, '12 min bike to Hayden Library')
}
{
  const spec = poster([listing({ nearby: [] })])
  check('no nearby row means no commute line', spec.cards[0].commute, null)
}

check('a sub-mile distance keeps one decimal', formatMiles(0.8), '0.8 mi')
check('a round distance drops the decimal', formatMiles(2.0), '2 mi')
check('a long distance rounds to whole miles', formatMiles(12.4), '12 mi')

// ── RENT IS NEVER AMBIGUOUS ───────────────────────────────────────────────────
// The same $650 means "a room" or "a whole house" depending on `rental_mode`
// alone, which is the single cheapest way to misprice a listing in public.

{
  const whole = poster([listing({ price: 2400 })]).cards[0]
  check('a whole-home rent is per month', [whole.price, whole.priceNote], ['$2,400', '/mo'])

  const room = poster([listing({ price: 650, rental_mode: 'by_room' })]).cards[0]
  check('a by-room rent says per room', [room.price, room.priceNote], ['$650', '/mo per room'])
}
{
  const spec = poster([listing({ price: 1450 })])
  const cap = buildCaption(spec, { listings: [listing({ price: 1450 })], siteUrl: SITE, today: TODAY })
  checkThat('the caption prints the rent with a thousands separator',
    cap.text.includes('$1,450/mo'), cap.text.slice(0, 120))
}
{
  const byRoom = listing({ price: 650, rental_mode: 'by_room', available: 2 })
  const cap = buildCaption(poster([byRoom]), { listings: [byRoom], siteUrl: SITE, today: TODAY })
  checkThat('a by-room caption line says per room', cap.text.includes('$650/mo per room'))
}

// ── SCARCITY IS ONLY EVER REAL SCARCITY ───────────────────────────────────────

{
  const spec = poster([listing({ rental_mode: 'by_room', available: 2 })])
  checkThat('rooms left are printed when the row has them',
    spec.cards[0].flags.includes('2 rooms open'), JSON.stringify(spec.cards[0].flags))
}
{
  const spec = poster([listing({ rental_mode: 'by_room', available: 1 })])
  checkThat('one room is singular', spec.cards[0].flags.includes('1 room open'))
}
{
  const spec = poster([listing({ rental_mode: 'by_room', available: 0 })])
  checkThat('no rooms-left claim when the count is zero',
    !spec.cards[0].flags.some(f => f.includes('room')), JSON.stringify(spec.cards[0].flags))
}
{
  // A whole-home listing's `available` counts rooms in a column that means
  // nothing for it — printing it would invent a vacancy.
  const spec = poster([listing({ rental_mode: 'whole_home', available: 3 })])
  checkThat('a whole-home listing never claims rooms left',
    !spec.cards[0].flags.some(f => f.includes('room')), JSON.stringify(spec.cards[0].flags))

  const cap = buildCaption(spec, {
    listings: [listing({ rental_mode: 'whole_home', available: 3 })], siteUrl: SITE, today: TODAY,
  })
  checkThat('and its caption does not either', !cap.text.includes('rooms open'))
}
{
  const spec = poster([listing({ beds: null, baths: null, sqft: '' })])
  check('specs absent from the row are absent from the card', spec.cards[0].specs, '')
}
{
  const spec = poster([listing({ utilities_included: true })])
  checkThat('utilities are flagged only when the column says so',
    spec.cards[0].flags.includes('Utilities included'))
  checkThat('and not when it does not',
    !poster([listing()]).cards[0].flags.includes('Utilities included'))
}

// ── A FUTURE MOVE-IN IS NEVER HIDDEN ──────────────────────────────────────────
// Every headline in the file says a version of "open near campus". Over a
// listing that opens in six weeks that is a half-truth, and the student only
// finds out after clicking — so the date goes on the card and in the caption.

{
  const later = listing({ available_from: '2027-01-15' })
  const spec = poster([later])
  checkThat('a future move-in is flagged on the card',
    spec.cards[0].flags.includes('Opens Jan 15'), JSON.stringify(spec.cards[0].flags))
  check('and it leads the flags, being the one that decides whether to click',
    spec.cards[0].flags[0], 'Opens Jan 15')

  const cap = buildCaption(spec, { listings: [later], siteUrl: SITE, today: TODAY })
  checkThat('and it is in the caption line too', cap.text.includes('opens jan 15'), cap.text.slice(0, 220))
}
{
  const open = listing({ available_from: '2026-10-01' })
  const spec = poster([open])
  checkThat('a move-in date already passed is not printed — "open" is simply true',
    !spec.cards[0].flags.some(f => f.startsWith('Opens')), JSON.stringify(spec.cards[0].flags))
  checkThat('nor in the caption',
    !buildCaption(spec, { listings: [open], siteUrl: SITE, today: TODAY }).text.includes('opens'))
}
{
  const spec = poster([listing({ available_from: null })])
  checkThat('no date on file means no date claimed',
    !spec.cards[0].flags.some(f => f.startsWith('Opens')))
}

// ── A TAKEOVER IS NOT A LEASE ────────────────────────────────────────────────
{
  const takeover = listing({ listing_type: 'lease_transfer' })
  check('a lease takeover says so on the card', poster([takeover]).cards[0].flags, ['Lease takeover'])
  checkThat('and in the caption',
    buildCaption(poster([takeover]), { listings: [takeover], siteUrl: SITE, today: TODAY })
      .text.includes('lease takeover'))

  const sub = listing({ listing_type: 'sublease' })
  check('a sublease says so too', poster([sub]).cards[0].flags, ['Sublease'])
  checkThat('and in its caption',
    buildCaption(poster([sub]), { listings: [sub], siteUrl: SITE, today: TODAY }).text.includes('sublease'))

  check('a standard rental claims no special term', poster([listing()]).cards[0].flags, [])
}

// ── THE DAY IS RIGHT, AND PERSONAL ────────────────────────────────────────────
// "Almost the weekend" on a Tuesday is the exact tell a group post dies of.

checkThat('every weekday has a greeting bank at least six deep',
  DAY_NAMES.every((_, i) => GREETINGS[i].length >= 6),
  DAY_NAMES.map((d, i) => `${d}:${GREETINGS[i].length}`).join(' '))

checkThat('no greeting is reused across two different days', (() => {
  const seen = new Map()
  for (let d = 0; d < 7; d++) for (const g of GREETINGS[d]) {
    if (seen.has(g) && seen.get(g) !== d) return false
    seen.set(g, d)
  }
  return true
})())

for (let d = 0; d < 7; d++) {
  const spec = buildPoster({ listings: [listing()], seed: 7, weekday: d, today: TODAY })
  checkThat(`${DAY_NAMES[d]}'s greeting comes from ${DAY_NAMES[d]}'s bank`,
    GREETINGS[d].includes(spec.greeting), spec.greeting)
  check(`${DAY_NAMES[d]} names itself in the date label`, spec.dateLabel, `${DAY_NAMES[d]}, Dec 7`)
}

check('the date label reads off the YMD with no timezone shift', prettyDate('2027-01-05'), 'Jan 5')
checkThat('today in Phoenix is a YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(promoToday()))
checkThat('the Phoenix weekday is one of seven', promoWeekday() >= 0 && promoWeekday() <= 6)
check('a Monday instant is Monday in Phoenix, not Sunday',
  // 2026-12-07 00:30Z is still Sunday evening in Phoenix (UTC-7).
  [promoWeekday(new Date('2026-12-07T00:30:00Z')), promoWeekday(new Date('2026-12-07T18:00:00Z'))],
  [0, 1])

// ── EVERY EXPORT LOOKS DIFFERENT, BUT THE PAIR STAYS IN SYNC ──────────────────

{
  const a = poster([listing()])
  const b = poster([listing()])
  check('the same seed gives the same poster', [a.greeting, a.headline, a.theme.key], [b.greeting, b.headline, b.theme.key])

  const capA = buildCaption(a, { listings: [listing()], siteUrl: SITE, today: TODAY })
  const capB = buildCaption(b, { listings: [listing()], siteUrl: SITE, today: TODAY })
  check('and the same caption', capA.text, capB.text)
}
{
  // The caption opens with the poster's own greeting: image and words are one
  // post, and a mismatch there is what makes a repost look automated.
  const spec = poster([listing()])
  const cap = buildCaption(spec, { listings: [listing()], siteUrl: SITE, today: TODAY })
  checkThat('the caption opens with the greeting printed on the image',
    cap.text.startsWith(spec.greeting), cap.text.slice(0, 60))
}
{
  const combos = new Set()
  for (let s = 0; s < 60; s++) {
    const spec = buildPoster({ listings: [listing()], seed: s, weekday: MONDAY, today: TODAY })
    combos.add(`${spec.greeting}|${spec.headline}|${spec.theme.key}|${spec.motif}`)
  }
  checkThat('sixty seeds give at least thirty visibly different posters',
    combos.size >= 30, `${combos.size} distinct`)
}
{
  const greetings = new Set()
  for (let s = 0; s < 40; s++) {
    greetings.add(buildPoster({ listings: [listing()], seed: s, weekday: MONDAY, today: TODAY }).greeting)
  }
  checkThat('every Monday greeting is reachable', greetings.size === GREETINGS[MONDAY].length,
    `${greetings.size} of ${GREETINGS[MONDAY].length}`)
}
{
  const r = rngFrom(99)
  const first = [r(), r(), r()]
  const r2 = rngFrom(99)
  check('the rng is deterministic', [r2(), r2(), r2()], first)
  checkThat('and stays inside [0,1)', first.every(x => x >= 0 && x < 1))
}
{
  // Pinning a theme is how an admin matches a group's look; it must win over
  // the shuffle.
  const spec = buildPoster({ listings: [listing()], seed: 3, weekday: MONDAY, today: TODAY, themeKey: 'night' })
  check('a pinned theme is honoured', spec.theme.key, 'night')
}
checkThat('every theme keeps gold off a light surface', POSTER_THEMES.every(t =>
  // Gold is 1.6:1 on cream, so it may only ever be a fill on the dark band.
  t.bandAccent === '#FFC627' && t.band !== t.bg && (t.key === 'night' || t.price !== t.bandAccent)))

// ── THE LINKS ARE THE ONLY EVIDENCE ANY OF THIS WORKS ─────────────────────────

{
  const url = listingUrl('del-rio-house', { siteUrl: SITE, campaign: 'fb-group-2026-12-07' })
  check('a listing link points at the public page', url.split('?')[0], 'https://homehive.live/homes/del-rio-house')
  const q = new URLSearchParams(url.split('?')[1])
  check('tagged as facebook, which is what /admin/marketing buckets on', q.get('utm_source'), 'facebook')
  check('with the group-post medium', q.get('utm_medium'), 'group_post')
  check('the campaign carries the day', q.get('utm_campaign'), 'fb-group-2026-12-07')
  check('and the slug, so one listing can be told from another', q.get('utm_content'), 'del-rio-house')
}
check('the campaign name is dated', promoCampaign('2026-12-07'), 'fb-group-2026-12-07')
check('a trailing slash on the site url does not double up',
  listingUrl('x', { siteUrl: 'https://homehive.live/', campaign: 'c' }).split('?')[0],
  'https://homehive.live/homes/x')
check('the browse link is tagged too',
  new URLSearchParams(browseUrl({ siteUrl: SITE, campaign: 'c' }).split('?')[1]).get('utm_source'),
  'facebook')

{
  const three = [
    listing({ id: '1', slug: 'a', name: 'A House' }),
    listing({ id: '2', slug: 'b', name: 'B House' }),
    listing({ id: '3', slug: 'c', name: 'C House' }),
  ]
  const cap = buildCaption(poster(three), { listings: three, siteUrl: SITE, today: TODAY })
  for (const l of three) {
    checkThat(`the caption carries a link for ${l.slug}`,
      cap.text.includes(`/homes/${l.slug}?utm_source=facebook`))
    checkThat(`and names ${l.name}`, cap.text.includes(l.name))
  }
  checkThat('the caption also offers everything else', cap.text.includes('/homes?utm_source=facebook'))
  checkThat('the hashtags are there by default', cap.text.includes(PROMO_HASHTAGS[0]))
  checkThat('a group-sized caption stays short enough not to clip',
    cap.length < 1800, `${cap.length} chars`)
  check('the character count matches the text', cap.length, cap.text.length)
}
{
  const cap = buildCaption(poster([listing()]), {
    listings: [listing()], siteUrl: SITE, today: TODAY, includeHashtags: false,
  })
  checkThat('hashtags can be turned off', !cap.text.includes('#ASU'))
}
{
  // An un-named listing in the caption would be a bare link in a group — the
  // kind of post moderators remove.
  const cap = buildCaption(poster([]), { listings: [], siteUrl: SITE, today: TODAY })
  checkThat('an empty selection still produces a postable caption',
    cap.text.includes('homehive.live') && cap.length > 60)
}

// ── THE PHOTO PROXY REACHES THE PHOTOS THAT EXIST ─────────────────────────────
// A host missing from the allowlist does not throw. The proxy refuses it, the
// image never loads, and the card draws "no photo" over a listing with twenty
// photographs — which is exactly what happened to the best-ranked listing on
// the platform, whose photos are all on Cloudflare R2 rather than Supabase.

{
  const allow = photoHostAllowlist({ supabaseUrl: 'https://qllfaqkfjaedrqqqtqlm.supabase.co' })

  checkThat('a Supabase storage photo is fetchable', isAllowedPhotoUrl(
    'https://qllfaqkfjaedrqqqtqlm.supabase.co/storage/v1/object/public/property-images/a.jpg', allow))
  checkThat('an R2 photo is fetchable — most listing photos are there', isAllowedPhotoUrl(
    'https://pub-b618eaa9a61944b2914b207473180569.r2.dev/listing/a.jpg', allow))
  checkThat('an Unsplash photo is fetchable', isAllowedPhotoUrl(
    'https://images.unsplash.com/photo-123', allow))

  // The proxy runs server side behind an admin cookie, so "refuse by default"
  // is what keeps it from being an open fetch proxy into the private network.
  checkThat('an arbitrary host is refused', !isAllowedPhotoUrl('https://evil.example.com/a.jpg', allow))
  checkThat('plain http is refused', !isAllowedPhotoUrl(
    'http://qllfaqkfjaedrqqqtqlm.supabase.co/a.jpg', allow))
  checkThat('localhost is refused', !isAllowedPhotoUrl('https://localhost/a.jpg', allow))
  checkThat('the metadata address is refused', !isAllowedPhotoUrl('https://169.254.169.254/latest/meta-data/', allow))
  checkThat('a host that merely ends with an allowed one is refused',
    !isAllowedPhotoUrl('https://evil-r2.dev.attacker.com/a.jpg', allow))
  checkThat('garbage is refused', !isAllowedPhotoUrl('not a url', allow))

  checkThat('a new host can be added by env without a deploy', isAllowedPhotoUrl(
    'https://cdn.example.com/a.jpg',
    photoHostAllowlist({ extraHosts: 'cdn.example.com, other.example.com' })))
  checkThat('an unparseable supabase url does not break the list',
    photoHostAllowlist({ supabaseUrl: 'nonsense' }).length === DEFAULT_PHOTO_HOSTS.length)
}

// ── RANKING PUTS THE POSTABLE ONES FIRST ──────────────────────────────────────
// A card needs a photo and a rent. A listing missing either is still returned,
// because that is a gap the admin should fix, but it can never be picked.

{
  const rows = [
    listing({ id: 'far', slug: 'far', name: 'Far House', asu_distance: 6 }),
    listing({ id: 'near', slug: 'near', name: 'Near House', asu_distance: 0.4 }),
    listing({ id: 'nophoto', slug: 'nophoto', name: 'No Photo', image: null }),
    listing({ id: 'noprice', slug: 'noprice', name: 'No Price', price: null }),
  ]
  const ranked = rankPromoListings(rows, { today: TODAY })

  check('the closest listing leads', ranked[0].listing.id, 'near')
  check('the unpostable ones sink', ranked.slice(-2).map(r => r.listing.id).sort(), ['nophoto', 'noprice'])

  const byId = Object.fromEntries(ranked.map(r => [r.listing.id, r]))
  check('a photoless listing is not postable', [byId.nophoto.postable, byId.nophoto.blockers], [false, ['no photo']])
  check('an unpriced listing is not postable', [byId.noprice.postable, byId.noprice.blockers], [false, ['no rent set']])
  check('a complete listing is postable', [byId.near.postable, byId.near.blockers], [true, []])
  checkThat('and says why it ranked', byId.near.reasons.includes('0.4 mi to campus'),
    byId.near.reasons.join(' · '))
  check('nothing is dropped from the list', ranked.length, rows.length)
  // The specific regression: an unpriced listing half a mile from campus
  // scores higher on every other axis than a priced one six miles out, and
  // used to lead the list an admin picks the first three from.
  checkThat('a postable listing always outranks an unpostable one, however it scores',
    ranked.findIndex(r => r.listing.id === 'far') < ranked.findIndex(r => r.listing.id === 'noprice'))
}
{
  const ranked = rankPromoListings([
    listing({ id: 'future', slug: 'f', name: 'Opens Later', available_from: '2027-08-01' }),
    listing({ id: 'now', slug: 'n', name: 'Open Now', available_from: '2026-10-01' }),
  ], { today: TODAY })
  check('something available now outranks something that opens in August', ranked[0].listing.id, 'now')
  checkThat('and the later one says when it opens',
    ranked[1].reasons.some(r => r.startsWith('opens ')), ranked[1].reasons.join(' · '))
}
{
  const ranked = rankPromoListings([
    listing({ id: 'plain', slug: 'p', name: 'Plain' }),
    listing({ id: 'star', slug: 's', name: 'Starred', is_featured: true }),
  ], { today: TODAY })
  check('a featured listing outranks an identical plain one', ranked[0].listing.id, 'star')
}
{
  // Ties must not reorder between two renders of the same page — a list that
  // shuffles itself on every refresh is a list nobody trusts.
  const rows = [listing({ id: 'b', slug: 'b', name: 'B' }), listing({ id: 'a', slug: 'a', name: 'A' })]
  const once = rankPromoListings(rows, { today: TODAY }).map(r => r.listing.id)
  const twice = rankPromoListings([...rows].reverse(), { today: TODAY }).map(r => r.listing.id)
  check('ties break on name, stably', [once, twice], [['a', 'b'], ['a', 'b']])
}

// ── THE IMAGE FITS WHERE IT IS GOING ──────────────────────────────────────────

check('the feed size is the 4:5 Facebook serves uncropped',
  POSTER_SIZES.map(s => `${s.w}x${s.h}`), ['1080x1350', '1080x1080'])
check('a long listing name is trimmed, not overflowed',
  trimTitle('The Extremely Long Name Of A House Near Campus That Will Not Fit'),
  'The Extremely Long Name Of A Hous…')
check('a short name is left alone', trimTitle('Del Rio House'), 'Del Rio House')
{
  const spec = poster([listing()])
  checkThat('the filename says which export it was',
    posterFilename(spec, POSTER_SIZES[0], TODAY)
      === `homehive-${TODAY}-${spec.theme.key}-portrait-${spec.seed}.png`,
    posterFilename(spec, POSTER_SIZES[0], TODAY))
}
{
  // The path under each card is what gets typed in by whoever screenshots the
  // image without the caption.
  check('each card shows a typeable path', poster([listing()]).cards[0].path, 'homehive.live/homes/del-rio-house')
}
{
  const four = ['a', 'b', 'c', 'd'].map((s, i) => listing({ id: String(i), slug: s, name: `House ${s}` }))
  check('four picks make four cards', poster(four).cards.length, 4)
  checkThat('a count headline only appears with three or more',
    [1, 2].every(n => {
      const spec = poster(four.slice(0, n))
      return !/^\d+ /.test(spec.headline)
    }))
}

// ── REPORT ────────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
for (const line of fail) console.log(`  FAIL ${line}`)
console.log(`\n${pass.length} passed, ${fail.length} failed`)
process.exit(fail.length === 0 ? 0 : 1)
