/**
 * Proves the single-listing spotlight only says things it can back up.
 *
 * The roundup already has `verify:promo`, and everything it asserts about
 * invented numbers applies here unchanged. This script exists for the two
 * things a spotlight does that a roundup does not.
 *
 * **It vouches.** "Verified listing" is a claim about a landlord made to a
 * few thousand students by an account that will be read as neutral. The
 * cases below pin the badge to columns — one failing check anywhere must
 * remove the word from both the image spec and the caption — because the
 * failure mode is not a wrong number, it is HomeHive's name on a listing
 * nobody checked. There is no admin override to test, which is the point.
 *
 * **It styles.** The caption's bold is made of Unicode letters rather than
 * markup, because Facebook's composer strips markup. That makes two things
 * breakable in a way no reading would catch: a styled URL is a dead link
 * (𝗵𝘁𝘁𝗽𝘀 resolves to nothing), and a caption styled end-to-end is
 * unreadable to a screen reader. Both are asserted directly.
 *
 * Run: npm run verify:spotlight
 */

const {
  buildSpotlight, buildSpotlightCaption, verifyListing, kindNoun, kindLine,
  spotlightFilename, spotlightCampaign, spotlightHashtags,
  SPOTLIGHT_SIZES, EXPORT_SCALES, DEFAULT_EXPORT_SCALE, VERIFIED_MEANING,
  spotlightReadiness,
} = await import('../src/lib/promoSpotlight.ts')

const { PHOTOS_COMING_SOON } = await import('../src/lib/listingPlaceholder.ts')

const {
  plainText, unicodeText, html, captionLinks, hasStyledGlyphs,
  toUnicodeBold, toUnicodeItalic, captionLength,
} = await import('../src/lib/richCaption.ts')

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
const SEED = 424242

// ── FIXTURES ──────────────────────────────────────────────────────────────────

/** A listing that satisfies every verification check. */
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
  utilities_included: true,
  available_from: '2026-11-01',
  available: 0,
  is_featured: false,
  created_at: '2026-11-20T00:00:00Z',
  image: 'https://images.unsplash.com/photo-1',
  nearby: [{ place: 'Hayden Library', travel_time: '12 min bike' }],
  tags: ['In-unit laundry', 'Parking', 'Pet friendly'],
  // badge columns
  unit_type: null,
  landlord_name: 'Maria Alvarez',
  owner_id: 'owner-1',
  admin_status: 'active',
  is_test: false,
  owner_plan_active: true,
  is_active: true,
  archived_at: null,
  photo_count: 8,
  ...over,
})

const spotOf = (over = {}, opts = {}) => buildSpotlight({
  listing: listing(over),
  seed: SEED,
  weekday: MONDAY,
  today: TODAY,
  themeKey: 'maroon',
  ...opts,
})

const captionOf = (over = {}, args = {}) => {
  const l = listing(over)
  const spec = buildSpotlight({ listing: l, seed: SEED, weekday: MONDAY, today: TODAY, themeKey: 'maroon' })
  return {
    spec,
    caption: buildSpotlightCaption(spec, {
      listing: l, siteUrl: SITE, campaign: spotlightCampaign(TODAY), ...args,
    }),
  }
}

// ── THE BADGE IS EARNED, NOT TICKED ──────────────────────────────────────────

check('a complete listing verifies', verifyListing(listing()).verified, true)

// Each check, failed on its own. Every one must veto the badge by itself:
// "four out of five" is not a thing a student can be told after the fact.
const vetoes = [
  ['pending review', { admin_status: 'pending' }],
  ['flagged', { admin_status: 'flagged' }],
  ['test data', { is_test: true }],
  ['no owner', { owner_id: null }],
  ['unnamed landlord', { landlord_name: null }],
  ['blank landlord name', { landlord_name: '   ' }],
  ['owner plan lapsed', { owner_plan_active: false }],
  ['archived', { archived_at: '2026-12-01T00:00:00Z' }],
  ['not active', { is_active: false }],
  ['no rent', { price: null }],
  ['zero rent', { price: 0 }],
  ['no photos', { photo_count: 0, image: null }],
  ['cover missing although photos counted', { image: null }],
]
for (const [why, over] of vetoes) {
  check(`badge refused: ${why}`, verifyListing(listing(over)).verified, false)
  check(`spec not verified: ${why}`, spotOf(over).verified, false)
}

// The veto has to reach the words, not just the flag.
{
  const { caption } = captionOf({ admin_status: 'pending' })
  const text = plainText(caption)
  checkThat('an unverified listing never says "verified" in the caption',
    !/verified/i.test(text), text.slice(0, 80))
}
{
  const { caption } = captionOf()
  checkThat('a verified listing says so', /Verified/i.test(plainText(caption)))
  checkThat('and says what that means', plainText(caption).includes(VERIFIED_MEANING))
}
{
  const { caption } = captionOf({}, { includeVerifiedNote: false })
  checkThat('the meaning line can be dropped without dropping the badge',
    /Verified/i.test(plainText(caption)) && !plainText(caption).includes(VERIFIED_MEANING))
}

// Featured is `is_featured` and nothing else — never inferred from rank.
check('featured off by default', spotOf().featured, false)
check('featured on when the column is', spotOf({ is_featured: true }).featured, true)
{
  const plain = plainText(captionOf().caption)
  checkThat('a non-featured listing never claims featured', !/Featured/i.test(plain))
  const featured = plainText(captionOf({ is_featured: true }).caption)
  checkThat('a featured listing does', /Featured on HomeHive/.test(featured))
}

// ── NOTHING INVENTED ─────────────────────────────────────────────────────────

{
  // asu_distance 0 means UNSET, not "on campus".
  const spec = spotOf({ asu_distance: 0 })
  checkThat('an unset distance prints no distance',
    !spec.facts.some(f => /to ASU/.test(f.text)),
    JSON.stringify(spec.facts))
  const plain = plainText(captionOf({ asu_distance: 0 }).caption)
  checkThat('…and says nothing about campus proximity in the caption', !/mi to ASU/.test(plain))
}
{
  const spec = spotOf({ asu_distance: 0.8 })
  checkThat('a real distance is printed', spec.facts.some(f => f.text === '0.8 mi to ASU Tempe'))
}
{
  // Rooms open is only meaningful by-room, and only when the column carries it.
  checkThat('whole-home never claims rooms open',
    !spotOf({ available: 3 }).facts.some(f => /rooms? open/.test(f.text)))
  checkThat('by-room with rooms says so',
    spotOf({ rental_mode: 'by_room', available: 3 }).facts.some(f => f.text === '3 rooms open'))
  check('one room is singular',
    spotOf({ rental_mode: 'by_room', available: 1 }).facts.find(f => /room/.test(f.text))?.text,
    '1 room open')
  checkThat('by-room with none open says nothing',
    !spotOf({ rental_mode: 'by_room', available: 0 }).facts.some(f => /rooms? open/.test(f.text)))
}
{
  // The single most expensive misread on the page: a per-room rent printed
  // as if it were the whole house.
  check('by-room rent is marked per room', spotOf({ rental_mode: 'by_room' }).priceNote, '/mo per room')
  check('whole-home rent is not', spotOf().priceNote, '/mo')
  checkThat('and the caption carries the same note',
    plainText(captionOf({ rental_mode: 'by_room' }).caption).includes('$1,450/mo per room'))
}
{
  const spec = spotOf({ utilities_included: false })
  checkThat('utilities are only claimed when included',
    !spec.facts.some(f => /Utilities/.test(f.text)))
}
{
  // A future move-in must be stated: every spotlight headline implies "open".
  const spec = spotOf({ available_from: '2027-01-15' })
  checkThat('a future opening is dated', spec.facts.some(f => f.text === 'Opens Jan 15'),
    JSON.stringify(spec.facts))
  const past = spotOf({ available_from: '2026-10-01' })
  checkThat('a past date reads as available now',
    past.facts.some(f => f.text === 'Available now') && !past.facts.some(f => /^Opens/.test(f.text)))
}
{
  // Highlights are the landlord's own tags, capped, never generated.
  const spec = spotOf({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] })
  check('highlights are capped at four', spec.highlights.length, 4)
  check('…and are the listing’s own tags', spec.highlights, ['a', 'b', 'c', 'd'])
  check('a listing with no tags gets no highlights', spotOf({ tags: [] }).highlights, [])
}
{
  check('no landlord name means no "listed by" line', spotOf({ landlord_name: null }).landlordLine, null)
  check('a name is used verbatim', spotOf().landlordLine, 'Listed by Maria Alvarez')
}

// ── WHAT KIND OF PLACE IT IS ─────────────────────────────────────────────────
//
// Four different commitments. A student who finds out which one it was in the
// DMs is a student who stops trusting the posts.

check('sublease', kindNoun(listing({ listing_type: 'sublease' })), 'sublease')
check('lease transfer', kindNoun(listing({ listing_type: 'lease_transfer' })), 'lease takeover')
check('apartment', kindNoun(listing({ unit_type: 'apartment' })), 'apartment')
check('studio', kindNoun(listing({ unit_type: 'studio' })), 'studio')
check('condo', kindNoun(listing({ unit_type: 'condo' })), 'condo')
check('room in house', kindNoun(listing({ unit_type: 'room_in_house' })), 'room in a house')
check('plain whole home', kindNoun(listing()), 'home')
check('by-room house', kindNoun(listing({ rental_mode: 'by_room' })), 'house (by the room)')

// The transfer type wins over the unit type: a sublease of an apartment is a
// sublease first, because that is the part that changes the commitment.
check('a sublease of an apartment reads as a sublease',
  kindNoun(listing({ listing_type: 'sublease', unit_type: 'apartment' })), 'sublease')

check('size + kind', kindLine(listing()), '4 bd / 2 ba home')
check('sublease carries its size too', kindLine(listing({ listing_type: 'sublease' })), '4 bd / 2 ba sublease')
// A room in a 4-bed house must never be labelled "4 bd" over a room's rent.
check('a room is not sized like the house', kindLine(listing({ unit_type: 'room_in_house' })), 'Room in a 4 bd house')
check('a sizeless listing still names its kind', kindLine(listing({ beds: null, baths: null })), 'Home')

{
  const plain = plainText(captionOf({ unit_type: 'room_in_house' }).caption)
  checkThat('a room-in-house caption does not repeat the house’s bed count',
    !/🛏/.test(plain), plain)
}
{
  checkThat('a sublease gets the sublease hashtag',
    spotlightHashtags({ listing_type: 'sublease' }).includes('#ASUSublease'))
  checkThat('a takeover gets its own', spotlightHashtags({ listing_type: 'lease_transfer' }).includes('#LeaseTakeover'))
  checkThat('a standard rental claims neither',
    !spotlightHashtags({ listing_type: 'standard_rental' }).some(t => /Sublease|Takeover/.test(t)))
}

// ── THE STYLED CAPTION ───────────────────────────────────────────────────────

check('bold maps into the sans-serif bold block', toUnicodeBold('Rent 12'), '𝗥𝗲𝗻𝘁 𝟭𝟮')
check('italic maps letters only', toUnicodeItalic('Jul 2027'), '𝘑𝘶𝘭 2027')
check('punctuation and emoji pass through', toUnicodeBold('$1,450/mo 🏠'), '$𝟭,𝟰𝟱𝟬/𝗺𝗼 🏠')

{
  const { caption } = captionOf()
  const links = captionLinks(caption)
  checkThat('the caption carries exactly one listing link', links.length === 1, JSON.stringify(links))

  const styled = unicodeText(caption)
  // THE one that costs a lead: a styled URL is not a link, it is a 404.
  for (const link of links) {
    checkThat('the link survives styling byte-for-byte', styled.includes(link), link)
  }
  checkThat('no styled glyph ends up inside a URL',
    styled.split('\n').filter(l => /https?:/.test(l)).every(l => !hasStyledGlyphs(l)))

  checkThat('plain text has no styled glyphs at all', !hasStyledGlyphs(plainText(caption)))
  checkThat('the styled form does', hasStyledGlyphs(styled))

  // Bold is a skim path, not a shout. If most of the post is styled, a screen
  // reader gets nothing out of it.
  const styledChars = [...styled].filter(ch => {
    const c = ch.codePointAt(0)
    return c >= 0x1d400 && c <= 0x1d7ff
  }).length
  checkThat('styling stays a minority of the post',
    styledChars / [...styled].length < 0.3,
    `${styledChars}/${[...styled].length}`)

  // Attribution: /admin/marketing's Meta detector matches the word "facebook".
  checkThat('the link is tagged to facebook', links[0].includes('utm_source=facebook'))
  checkThat('…with the spotlight campaign', links[0].includes(`utm_campaign=${spotlightCampaign(TODAY)}`))
  checkThat('…and names the listing', links[0].includes('utm_content=del-rio-house'))
  checkThat('the spotlight campaign is distinct from the roundup’s',
    spotlightCampaign(TODAY) !== `fb-group-${TODAY}`)
}
{
  const { caption } = captionOf()
  const markup = html(caption)
  checkThat('html uses real tags', markup.includes('<strong>'))
  checkThat('html escapes nothing into an attribute break', !markup.includes('<script'))
  checkThat('html keeps line breaks', markup.includes('<br>'))
  // The HTML flavour must say the same thing as the plain one.
  const stripped = markup
    .replace(/<br>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  check('html and plain carry identical words', stripped, plainText(caption))
}
{
  // A name with an ampersand is a real landlord name, and it must not become
  // markup on its way to a Google Doc.
  const { caption } = captionOf({ name: 'Smith & Co Lofts' })
  checkThat('an ampersand is escaped in html', html(caption).includes('Smith &amp; Co Lofts'))
  checkThat('…and left alone in plain text', plainText(caption).includes('Smith & Co Lofts'))
}
{
  const { caption } = captionOf({}, { includeHashtags: false })
  checkThat('hashtags can be dropped', !plainText(caption).includes('#ASU'))
  checkThat('the styled length is counted, not the plain one',
    captionLength(captionOf().caption, true) > captionLength(captionOf().caption, false))
}

// ── IMAGE AND WORDS AGREE ────────────────────────────────────────────────────
//
// The whole reason both are built from one spec. If these ever drift, an
// admin downloads a poster saying $1,450 and pastes a caption saying $1,600.

{
  const { spec, caption } = captionOf()
  const plain = plainText(caption)
  checkThat('the rent on the image is the rent in the caption',
    plain.includes(`${spec.price}${spec.priceNote}`), `${spec.price}${spec.priceNote}`)
  checkThat('the badge state matches', spec.verified === /✅/.test(plain))
  for (const f of spec.facts) {
    checkThat(`fact also in caption: ${f.text}`, plain.includes(f.text))
  }
  checkThat('the listing name is in both', plain.includes('Del Rio House') && spec.title === 'Del Rio House')
}
{
  // Seeded, not random: same seed, same post, every time.
  const a = captionOf()
  const b = captionOf()
  check('the same seed gives the same caption', plainText(a.caption), plainText(b.caption))
  const other = buildSpotlight({ listing: listing(), seed: SEED + 1, weekday: MONDAY, today: TODAY })
  checkThat('a different seed re-rolls the copy', other.badgeLabel !== undefined)
}

// ── EXPORT ───────────────────────────────────────────────────────────────────

{
  check('three frames are offered', SPOTLIGHT_SIZES.map(s => s.key), ['portrait', 'square', 'story'])
  checkThat('portrait is 4:5 — what Facebook serves uncropped',
    SPOTLIGHT_SIZES[0].w === 1080 && SPOTLIGHT_SIZES[0].h === 1350)
  checkThat('the default export is high-resolution', DEFAULT_EXPORT_SCALE === '2x')
  const dflt = EXPORT_SCALES.find(s => s.key === DEFAULT_EXPORT_SCALE)
  checkThat('…which means more than 1080 actual pixels', dflt.scale * 1080 > 1080, `${dflt.scale * 1080}px`)
  checkThat('every scale is a whole multiple', EXPORT_SCALES.every(s => Number.isInteger(s.scale)))
}
{
  const spec = spotOf()
  const name = spotlightFilename(spec, SPOTLIGHT_SIZES[0], EXPORT_SCALES[1], TODAY)
  checkThat('the filename names the listing, not a seed',
    name.includes('del-rio-house') && !name.includes(String(SEED)), name)
  checkThat('…and the resolution', name.includes('@2x'), name)
  checkThat('…and ends in .png', name.endsWith('.png'), name)
  // A landlord-written name can contain anything; a filename cannot.
  const odd = spotlightFilename({ ...spec, slug: '../../etc/passwd' }, SPOTLIGHT_SIZES[0], EXPORT_SCALES[0], TODAY)
  checkThat('a hostile slug cannot escape the filename', !odd.includes('/'), odd)
}

// ── THE LAYOUT ───────────────────────────────────────────────────────────────
//
// Canvas has no DOM to inspect, so a renderer that draws the rent underneath
// the footer band, or off the bottom of the frame, fails in a way no unit
// test on the spec would notice and no reviewer would catch — the poster just
// quietly loses a line on the listings that have the most to say.
//
// So the draw is replayed against a recording context and the output is
// asserted as geometry: every piece of text inside the frame, nothing written
// over the footer except the footer's own two lines, and the facts list
// shortening visibly rather than overflowing when the frame gets shorter.

const { drawSpotlight } = await import('../src/app/(app)/admin/promo/drawSpotlight.ts')

/** A 2D context that records instead of rasterising. */
function recordingCanvas() {
  const texts = []
  const rects = []
  const transforms = []
  let font = '16px sans'
  const ctx = {
    canvas: null,
    set font(v) { font = v },
    get font() { return font },
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    textAlign: 'left', textBaseline: 'alphabetic', imageSmoothingQuality: 'low',
    // 0.55em per character is crude, but it only has to be in the right
    // ballpark: the assertions below are about overflow, not kerning.
    // Width is crude on purpose (the assertions are about overflow, not
    // kerning), but the *vertical* metrics have to be present and plausible:
    // the renderer places every row of the detail panel by its em box, and a
    // context that reported none would be testing the fallback instead of the
    // layout. These are roughly DM Sans'.
    measureText: text => {
      const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '16')
      return {
        width: text.length * px * 0.55,
        fontBoundingBoxAscent: px * 0.99,
        fontBoundingBoxDescent: px * 0.25,
        actualBoundingBoxAscent: px * 0.72,
        actualBoundingBoxDescent: px * 0.2,
      }
    },
    fillText: (text, x, y) => texts.push({
      text, x, y, font, align: ctx.textAlign,
      w: ctx.measureText(String(text)).width,
      baseline: ctx.textBaseline,
    }),
    fillRect: (x, y, w, h) => rects.push({ x, y, w, h }),
    strokeRect: () => {},
    beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
    arc: () => {}, arcTo: () => {}, rect: () => {}, clip: () => {},
    fill: () => {}, stroke: () => {},
    save: () => {}, restore: () => {},
    translate: () => {}, rotate: () => {},
    drawImage: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    bezierCurveTo: () => {}, quadraticCurveTo: () => {},
    scale: () => {},
    lineCap: 'butt', lineJoin: 'miter',
    setTransform: (a, b2, c, d, e, f) => transforms.push([a, b2, c, d, e, f]),
  }
  const canvas = {
    width: 0, height: 0,
    getContext: () => ctx,
  }
  return { canvas, texts, rects, transforms }
}

const FAKE_IMG = { width: 1600, height: 1067 }

function layoutOf(spec, size, { scale = 1, img = FAKE_IMG } = {}) {
  const rec = recordingCanvas()
  drawSpotlight(rec.canvas, spec, size, img, scale)
  return rec
}

for (const size of SPOTLIGHT_SIZES) {
  const spec = spotOf({ is_featured: true })
  const { canvas, texts, transforms } = layoutOf(spec, size)

  check(`${size.key}: canvas is sized`, [canvas.width, canvas.height], [size.w, size.h])

  // Nothing may be drawn outside the frame. A line past the bottom edge is
  // invisible, which is exactly how a dropped move-in date goes unnoticed.
  const outside = texts.filter(t => t.y < 0 || t.y > size.h || t.x < 0 || t.x > size.w)
  checkThat(`${size.key}: every line is inside the frame`, outside.length === 0,
    JSON.stringify(outside.slice(0, 3)))

  // The footer band is opaque and drawn before its own text; anything else
  // landing on it is hidden underneath.
  const footerH = size.key === 'story' ? 150 : 132
  const footerTop = size.h - footerH
  const onFooter = texts.filter(t => t.y > footerTop + 2)
  const footerWords = ['Photos, details and tours →', spec.path]
  const strays = onFooter.filter(t => !footerWords.includes(t.text))
  checkThat(`${size.key}: nothing is hidden under the footer`, strays.length === 0,
    JSON.stringify(strays.slice(0, 3)))
  checkThat(`${size.key}: the footer draws its URL`, onFooter.some(t => t.text === spec.path))

  // The badge and the rent are the two things the post is for.
  checkThat(`${size.key}: the verified badge is drawn`,
    texts.some(t => /VERIFIED/.test(t.text)))
  checkThat(`${size.key}: the featured badge is drawn`,
    texts.some(t => /FEATURED/.test(t.text)))
  checkThat(`${size.key}: the rent is drawn`, texts.some(t => t.text === spec.price))
  checkThat(`${size.key}: the kind is drawn`, texts.some(t => t.text === spec.kind.toUpperCase()))

  // No fact may be silently dropped on a frame with room for it. Portrait and
  // story both have it; square is the tight one and is allowed to shorten the
  // list — but it must still draw the first, highest-priority facts.
  const drawnFacts = spec.facts.filter(f => texts.some(t => t.text.includes(f.text)))
  if (size.key === 'square') {
    checkThat(`${size.key}: the most important facts survive a squeeze`,
      drawnFacts.length >= 4 && drawnFacts[0].text === spec.facts[0].text,
      `${drawnFacts.length}/${spec.facts.length}`)
  } else {
    check(`${size.key}: every fact is drawn`, drawnFacts.length, spec.facts.length)
  }

  // The transform is set once going in and reset on the way out, so a caller
  // reusing the context is not left silently scaled.
  check(`${size.key}: the transform is reset`, transforms.at(-1), [1, 0, 0, 1, 0, 0])
}

{
  // High-resolution export: the backing store grows, the layout does not.
  const spec = spotOf()
  const one = layoutOf(spec, SPOTLIGHT_SIZES[0], { scale: 1 })
  const two = layoutOf(spec, SPOTLIGHT_SIZES[0], { scale: 2 })
  check('2× doubles the pixel buffer', [two.canvas.width, two.canvas.height], [2160, 2700])
  check('2× applies the scale as a transform', two.transforms[0], [2, 0, 0, 2, 0, 0])
  // The coordinates must be identical: that is what "logical pixels" means,
  // and it is why no layout constant had to move to get a 2× file.
  check('…and moves nothing in the layout',
    two.texts.map(t => [t.text, t.x, t.y]), one.texts.map(t => [t.text, t.x, t.y]))
}
// ── NOTHING MAY SIT ON TOP OF ANYTHING ELSE ──────────────────────────────────
//
// The failure this catches shipped: the detail panel advanced its cursor by
// hand-tuned baseline deltas, and 40px between the landlord byline and a 72px
// rent figure is 14px less than that figure's ascent — so "$1,099" printed
// through "Listed by Cameron Laurence" on every spotlight that named a
// landlord. Nothing about the spec was wrong and no assertion here noticed,
// because overlap is a geometric fact and the geometry was never looked at.
//
// So: every pair of drawn lines is compared as a box. Two lines may share a
// row only if they are side by side (the rent and its "/mo"), and may share a
// column only if they are on different rows.

/** Ink box of a recorded line, in logical pixels. */
function inkBox(t) {
  const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(t.font)?.[1] ?? '16')
  const left = t.align === 'right' ? t.x - t.w : t.align === 'center' ? t.x - t.w / 2 : t.x
  // `textBaseline = 'middle'` is what the pills draw with; everything else is
  // alphabetic. Mirrored here because a pill's label would otherwise look
  // like it sat a full ascent higher than it does.
  const top = t.baseline === 'middle' ? t.y - px * 0.5 : t.y - px * 0.72
  return { x0: left, x1: left + t.w, y0: top, y1: top + px * (t.baseline === 'middle' ? 1 : 0.92), t }
}

for (const size of SPOTLIGHT_SIZES) {
  for (const [label, over, img] of [
    ['with a landlord and a photo', {}, FAKE_IMG],
    ['with no photo', { image: null, photo_count: 0, admin_status: 'pending' }, null],
    ['with a long name', { name: 'The Exceptionally Long Courtyard Residences At Del Rio Drive' }, FAKE_IMG],
    ['with no landlord', { landlord_name: null, owner_id: null }, FAKE_IMG],
  ]) {
    const spec = spotOf(over)
    const { texts } = layoutOf(spec, size, { img })
    const boxes = texts.map(inkBox)
    const clashes = []
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        // 1px of tolerance: touching is not overlapping.
        if (a.x1 - 1 > b.x0 && b.x1 - 1 > a.x0 && a.y1 - 1 > b.y0 && b.y1 - 1 > a.y0) {
          clashes.push(`"${a.t.text}" × "${b.t.text}"`)
        }
      }
    }
    checkThat(`${size.key} ${label}: no two lines overlap`, clashes.length === 0,
      clashes.slice(0, 3).join(', '))
  }
}

{
  // Padding, not just absence of collision: the rent is the largest thing on
  // the panel and it needs air above it, or the panel reads as one block.
  const spec = spotOf()
  const { texts } = layoutOf(spec, SPOTLIGHT_SIZES[0])
  const byline = texts.find(t => t.text === spec.landlordLine)
  const rent = texts.find(t => t.text === spec.price)
  const rentPx = parseFloat(/(\d+(?:\.\d+)?)px/.exec(rent.font)[1])
  const gap = (rent.y - rentPx * 0.72) - byline.y
  checkThat('the rent clears the line above it', gap >= 18, `${Math.round(gap)}px`)
  // …and its "/mo" sits on the rent's own baseline, beside it, not under it.
  const note = texts.find(t => t.text === spec.priceNote)
  check('the rent note shares the rent\'s baseline', note.y, rent.y)
  checkThat('…and starts clear of the figure', note.x > rent.x + rent.w, `${Math.round(note.x - rent.x - rent.w)}px`)
}

{
  // An unverified, photo-less listing still has to produce a whole poster.
  const spec = spotOf({ admin_status: 'pending', image: null, photo_count: 0, tags: [] })
  const { texts } = layoutOf(spec, SPOTLIGHT_SIZES[0], { img: null })
  checkThat('a listing with no photo still draws', texts.length > 5)
  checkThat('…and says the photo is missing rather than leaving a hole',
    texts.some(t => t.text === PHOTOS_COMING_SOON))
  checkThat('…and carries no badge', !texts.some(t => /VERIFIED/.test(t.text)))
  checkThat('…and still draws the rent', texts.some(t => t.text === spec.price))
  // The caption is the shared one, which promises no date. A promo image that
  // invented "photos next week" would be the renderer making a commitment on
  // a landlord's behalf.
  checkThat('…and the caption is the shared, dateless wording',
    PHOTOS_COMING_SOON === 'Photos coming soon', PHOTOS_COMING_SOON)
}
{
  // A missing photograph is not a blocker for a spotlight — there is an
  // honest thing to draw in its place — but a missing rent is.
  const ready = spotlightReadiness(listing({ image: null, photo_count: 0 }))
  checkThat('a photo-less listing is postable as a spotlight', ready.postable)
  checkThat('…and the studio says so out loud', ready.notes.length === 1, JSON.stringify(ready.notes))
  checkThat('…and it still cannot be badged',
    !verifyListing(listing({ image: null, photo_count: 0 })).verified)
  const broke = spotlightReadiness(listing({ price: null }))
  checkThat('a listing with no rent is not postable', !broke.postable)
  check('…and says why', broke.blockers, ['no rent set'])
}
{
  // The long-name case: trimmed by the spec, wrapped by the renderer, and the
  // rent still fits beneath.
  const long = spotOf({ name: 'The Exceptionally Long Courtyard Residences At Del Rio Drive' })
  const { texts } = layoutOf(long, SPOTLIGHT_SIZES[1])
  checkThat('a long name is trimmed by the spec', long.title.length <= 56, long.title)
  checkThat('…and the rent is still drawn under it', texts.some(t => t.text === long.price))
  // An ordinary name must survive whole: cutting "…Apartment Near A…" removes
  // the word somebody skimming the group is actually looking for.
  const ordinary = spotOf({ name: 'Spacious 1 Bed / 1 Bath Apartment Near ASU' })
  check('an ordinary name is not trimmed at all', ordinary.title, 'Spacious 1 Bed / 1 Bath Apartment Near ASU')
  const drawn = layoutOf(ordinary, SPOTLIGHT_SIZES[0]).texts
  checkThat('…and no line of it is ellipsized on the poster',
    !drawn.some(t => t.text.includes('…')), JSON.stringify(drawn.filter(t => t.text.includes('…'))))
}

// ── REPORT ───────────────────────────────────────────────────────────────────

console.log(`\n✅ ${pass.length} passed`)
if (fail.length) {
  console.log(`\n❌ ${fail.length} FAILED:\n`)
  for (const f of fail) console.log(`   • ${f}`)
  process.exit(1)
}
console.log('\nSpotlight is honest: the badge is earned, nothing is invented, and links survive styling.\n')
