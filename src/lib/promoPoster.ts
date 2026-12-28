/**
 * The Facebook-group poster.
 *
 * One admin posts HomeHive's openings into ASU student groups by hand. Those
 * groups punish two things: a post that looks like an ad, and the same post
 * twice. So this module exists to make every export *look* hand-made — a
 * different greeting, headline, sign-off and colour way each time — while the
 * numbers on it stay exactly what the database says.
 *
 * Two rules the whole file is built around:
 *
 *  1. **Nothing is invented.** Rent, distance to campus, bed/bath counts,
 *     rooms left and travel times are printed only when the listing row
 *     actually carries them, and omitted — never estimated, never rounded up
 *     into a claim — when it does not. A listing with `asu_distance = 0` has an
 *     unset distance, not a house on Mill Ave, so it gets no proximity line.
 *     `travel_time` strings come from the landlord (`property_nearby`), which
 *     is why they can be quoted; a bike time derived from miles could not.
 *
 *  2. **The variation is seeded, not random.** `buildPoster` and
 *     `buildCaption` take the same seed and are pure, so the caption in the
 *     clipboard always describes the image on disk. Shuffling is re-seeding.
 *
 * The copy below is brand voice — puffery, which is fine. It never claims a
 * survey, a ranking, a fee policy or a vacancy that no column here can back up.
 */

// ─── SEEDED RANDOMNESS ────────────────────────────────────────────────────────

/** mulberry32 — small, fast, and identical across runs for a given seed. */
export function rngFrom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length) % xs.length]

/** A fresh seed for the "shuffle" button. Not used inside any pure builder. */
export function newSeed(): number {
  return Math.floor(Math.random() * 2_147_483_647)
}

// ─── DATES, IN PHOENIX ────────────────────────────────────────────────────────

/**
 * Arizona does not observe daylight saving, so for four months of the year the
 * server's idea of the weekday and a Tempe student's disagree for seven hours
 * of the evening. A poster that says "Happy Friday" on a Thursday night is the
 * exact tell we are trying to avoid, so the weekday is resolved in
 * America/Phoenix — the same timezone every other date in this product is
 * decided in.
 */
export const PROMO_TZ = 'America/Phoenix'

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
export type DayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6

/** `YYYY-MM-DD` in Phoenix. */
export function promoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PROMO_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)
}

/** 0 = Sunday … 6 = Saturday, in Phoenix. */
export function promoWeekday(now = new Date()): DayIndex {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: PROMO_TZ, weekday: 'long' }).format(now)
  const i = DAY_NAMES.indexOf(name as typeof DAY_NAMES[number])
  return (i < 0 ? 0 : i) as DayIndex
}

/** "Dec 8" — read off a `YYYY-MM-DD`, with no timezone re-interpretation. */
export function prettyDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  if (!y || !m || !d) return ymd
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${months[m - 1]} ${d}`
}

/** Days from `ymd` to `todayYmd`, both `YYYY-MM-DD`. Negative = in the future. */
function daysSince(ymd: string, todayYmd: string): number {
  const a = Date.parse(`${ymd}T00:00:00Z`)
  const b = Date.parse(`${todayYmd}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b)) return 0
  return Math.round((b - a) / 86_400_000)
}

// ─── THE LISTING SHAPE THIS MODULE READS ──────────────────────────────────────

export type PromoNearby = { place: string; travel_time: string }

/**
 * Only the columns the poster prints. Deliberately a narrow subset of
 * `Property`: whatever is not here cannot end up on an image.
 */
export type PromoListing = {
  id: string
  slug: string
  name: string
  address: string | null
  price: number | null
  beds: number | null
  baths: number | null
  sqft: string | null
  /** Miles to ASU Tempe. 0 / null means UNSET — never "on campus". */
  asu_distance: number | null
  rental_mode: 'whole_home' | 'by_room' | null
  listing_type: 'standard_rental' | 'sublease' | 'lease_transfer' | null
  utilities_included: boolean | null
  /** Move-in date, and the start of the term. See src/lib/leaseTerms.ts. */
  available_from: string | null
  /** When the term ends. NULL = open-ended. */
  lease_end_date: string | null
  /** Named length, for a listing with no fixed end date. */
  lease_term: string | null
  /** Private bedroom, shared bedroom, or the whole place. */
  room_share: string | null
  /** How many people already live there. Never a count of rooms. */
  roommates_count: number | null
  /** Bedrooms on offer — `properties.available`. With `beds`: "1 of 4". */
  available: number | null
  is_featured: boolean | null
  created_at: string
  /** First general photo, already resolved. */
  image: string | null
  nearby: PromoNearby[]
  tags: string[]
}

// ─── RANKING ──────────────────────────────────────────────────────────────────

/**
 * Generic over the listing shape so the spotlight can rank its own richer
 * rows (`SpotlightListing`, which carries the columns the verified badge
 * depends on) through this same function without those columns being erased
 * on the way out.
 */
export type RankedListing<T extends PromoListing = PromoListing> = {
  listing: T
  score: number
  /** Why it scored — shown next to the checkbox so the pick is explainable. */
  reasons: string[]
  /** Can it carry a poster card at all? */
  postable: boolean
  /** If not, what is missing. */
  blockers: string[]
}

/**
 * Orders the live inventory by how well it will do in a student group.
 *
 * The weights are a judgement, not a measurement, and they are deliberately
 * dominated by the two things that decide whether a card can exist at all: a
 * photo and a rent figure. A listing missing either is still returned — the
 * admin should see that it is missing, and fix it — but it is marked
 * unpostable rather than silently dropped.
 */
export function rankPromoListings<T extends PromoListing>(
  rows: T[], opts: { today?: string } = {},
): RankedListing<T>[] {
  const today = opts.today ?? promoToday()

  return rows
    .map(listing => {
      let score = 0
      const reasons: string[] = []
      const blockers: string[] = []

      if (!listing.image) blockers.push('no photo')
      if (!listing.price) blockers.push('no rent set')

      const miles = milesOf(listing)
      if (miles !== null) {
        score += miles <= 0.5 ? 30 : miles <= 1 ? 26 : miles <= 1.5 ? 20 : miles <= 2.5 ? 12 : 5
        if (miles <= 1.5) reasons.push(`${formatMiles(miles)} to campus`)
      }

      if (listing.is_featured) { score += 12; reasons.push('featured') }

      // A move-in date in the future is not a disqualification — ASU students
      // pre-lease a semester ahead, and a fall opening posted in December is a
      // real lead. It is worth less than something open today, and it must
      // *say* when it opens: a card that reads "open near campus" over an
      // August move-in is the one complaint a group will remember.
      const avail = listing.available_from
      const daysOut = avail ? -daysSince(avail, today) : 0
      if (!avail || daysOut <= 0) { score += 14; reasons.push('available now') }
      else {
        score += daysOut <= 120 ? 8 : 3
        reasons.push(`opens ${prettyDate(avail)}`)
      }

      const age = daysSince(listing.created_at.slice(0, 10), today)
      if (age <= 14) { score += 10; reasons.push('new this fortnight') }
      else if (age <= 45) score += 5

      if (isByRoom(listing) && (listing.available ?? 0) > 0) {
        score += 6
        reasons.push(`${listing.available} room${listing.available === 1 ? '' : 's'} open`)
      }
      if (listing.nearby.length) { score += 4; reasons.push('commute times on file') }
      if (listing.price) score += 8
      if (listing.image) score += 40
      if (listing.listing_type === 'sublease') reasons.push('sublease')

      return { listing, score, reasons, postable: blockers.length === 0, blockers }
    })
    // Postable first, unconditionally. Score alone put a photogenic listing
    // with no rent on it above a priced one two miles further out — top of a
    // list whose entire purpose is "pick the first three", and unpickable.
    // Whether a card can exist is not a matter of degree.
    .sort((a, b) =>
      Number(b.postable) - Number(a.postable) ||
      b.score - a.score ||
      a.listing.name.localeCompare(b.listing.name))
}

const isByRoom = (l: Pick<PromoListing, 'rental_mode'>) => l.rental_mode === 'by_room'

/** Miles to campus, or null when the column is unset. 0 is unset, not zero. */
export function milesOf(l: Pick<PromoListing, 'asu_distance'>): number | null {
  const d = l.asu_distance
  if (d === null || d === undefined) return null
  if (!Number.isFinite(d) || d <= 0) return null
  return d
}

export function formatMiles(miles: number): string {
  return `${miles < 10 ? miles.toFixed(1).replace(/\.0$/, '') : Math.round(miles)} mi`
}

// ─── COPY BANKS ───────────────────────────────────────────────────────────────

/**
 * Greetings, by weekday.
 *
 * Each day gets its own bank so the line is both personal and *correct* —
 * "almost the weekend" on a Tuesday reads like a bot. Every bank is at least
 * six lines deep, which is what makes a daily post look different for a week
 * without repeating itself. `verify:promo` asserts the depth.
 */
export const GREETINGS: Record<DayIndex, readonly string[]> = {
  0: [
    'Sunday reset, Sun Devils ☕',
    'Lazy Sunday scroll? Here you go, ASU',
    'Sunday housing check, Sun Devils',
    'One Sunday job: sort your housing 🗓️',
    'Hey ASU — Sunday openings 👋',
    'Sunday evening, before the week eats you',
  ],
  1: [
    'Happy Monday, Sun Devils ☀️',
    'New week, new place? 👀',
    'Monday, ASU — fresh openings',
    'Morning Sun Devils! Monday picks 🏠',
    'Start the week with a lead, ASU',
    'Monday reset, Sun Devils',
  ],
  2: [
    'Tuesday check-in, Sun Devils 🔆',
    'Hey ASU — Tuesday openings',
    'Taco Tuesday deserves a better kitchen 🌮',
    'Tuesday, Sun Devils — still open near campus',
    'Quick Tuesday list for you, ASU 📋',
    'Tuesday tour-booking energy, Sun Devils',
  ],
  3: [
    'Halfway there, Sun Devils 🐾',
    'Happy Wednesday, ASU ☀️',
    'Midweek openings near campus 🏠',
    'Wednesday wind-down, Sun Devils',
    'Hey ASU — hump-day housing list',
    'Wednesday, and these are still open',
  ],
  4: [
    'Thursday, ASU — almost the weekend 🎒',
    'Hey Sun Devils! Thursday openings',
    'Thursday list, tour it this weekend 🚲',
    'Happy Thursday, ASU ☀️',
    'One day to Friday, Sun Devils',
    'Thursday drop for you, ASU 🏠',
  ],
  5: [
    'Happy Friday, Sun Devils 🎉',
    'Friday plans: go see a place 🚗',
    'Hey ASU — weekend tour list 🗝️',
    'TGIF, Sun Devils ☀️',
    'Friday openings near campus',
    'Finish the week with a signed lease, ASU',
  ],
  6: [
    'Saturday tour day, ASU 🚲',
    'Weekend open-house energy, Sun Devils',
    'Happy Saturday, ASU ☀️',
    'Hey Sun Devils — Saturday list 🏠',
    'Free Saturday? Go look at a place',
    'Saturday, and these are still open',
  ],
}

const HEADLINES = [
  'Open near ASU right now',
  'Still open near campus',
  "This week's picks near ASU",
  'Places near ASU Tempe',
  'Open for the next move-in',
  'Rooms + homes near campus',
] as const

const HEADLINES_WITH_COUNT = [
  (n: number) => `${n} open near ASU`,
  (n: number) => `${n} places near campus`,
  (n: number) => `${n} picks near ASU Tempe`,
] as const

const SUBHEADS = [
  'Browse, tour and apply in one place.',
  'Real listings, real landlords, no scrolling 40 posts.',
  'Photos, rent and commute times on every page.',
  'All the details — and the landlord — in one place.',
  'Everything on one page: photos, rent, commute.',
  'Tour it this week. Links below 👇',
] as const

const FOOTERS = [
  'See every opening → homehive.live',
  'Full photos + details → homehive.live',
  'More near campus → homehive.live',
  'Tour any of these → homehive.live',
  'Browse them all → homehive.live',
] as const

const CAPTION_HOOKS = [
  'Posting the places still open near campus this week 👇',
  "Here's what's actually still available near ASU right now 👇",
  'A few openings near campus worth a look this week 👇',
  'Still looking for a place near ASU? These are open 👇',
  "Fresh list of what's open near campus 👇",
  "Dropping this week's openings near ASU Tempe 👇",
] as const

const CAPTION_CTAS = [
  "Tap a link for photos, rent and the full details — or comment and I'll send it over.",
  'All the photos and details are on each link. Comment if you want help narrowing it down.',
  'Links have photos, rent and commute times. Drop a comment if you want a tour set up.',
  'Hit a link to see the photos and book a tour. Questions? Comment below.',
  "Each link has the full page — photos, rent, who the landlord is. Comment with what you're after.",
] as const

const CAPTION_SIGNOFFS = [
  'Good luck with the search, Sun Devils 🔆',
  'Hope it helps — go Devils 🔱',
  'Happy to answer questions in the comments 👇',
  'More going up every week 🏠',
] as const

export const PROMO_HASHTAGS = [
  '#ASU', '#SunDevils', '#ASUHousing', '#TempeHousing',
  '#OffCampusHousing', '#TempeApartments', '#ASUSublease',
] as const

// ─── THEMES ───────────────────────────────────────────────────────────────────

/**
 * Three colour ways, drawn from the logo palette the public site runs on:
 * cream page, MAROON structure, gold for action.
 *
 * The one hard constraint is contrast: gold (#FFC627) is 1.6:1 on cream, so it
 * is only ever a FILL on a dark or maroon band here — never text on a light
 * surface. Each theme names its own band ink for exactly that reason.
 */
export type PosterTheme = {
  key: 'maroon' | 'night' | 'cream'
  label: string
  bg: string
  band: string
  onBand: string
  bandAccent: string
  card: string
  line: string
  ink: string
  inkSoft: string
  price: string
  chipBg: string
  chipInk: string
}

export const POSTER_THEMES: readonly PosterTheme[] = [
  {
    key: 'maroon', label: 'Maroon band',
    bg: '#FBF8F5', band: '#8C1D40', onBand: '#FFFFFF', bandAccent: '#FFC627',
    card: '#FFFFFF', line: '#E3D9D5', ink: '#1F1517', inkSoft: '#6E5B59',
    price: '#8C1D40', chipBg: '#FBEEF2', chipInk: '#8C1D40',
  },
  {
    key: 'night', label: 'Night',
    bg: '#1F1517', band: '#120C0D', onBand: '#FFFFFF', bandAccent: '#FFC627',
    card: '#2C1F21', line: '#43302F', ink: '#FFF8F3', inkSoft: '#C6ADA8',
    price: '#FFC627', chipBg: '#3A2A2B', chipInk: '#FFC627',
  },
  {
    key: 'cream', label: 'Ink on cream',
    // Warmer than the cards sitting on it: at #FFFDF8 the white cards were
    // invisible against the page and the poster read as one undivided block.
    bg: '#FBF5EA', band: '#1F1517', onBand: '#FFFFFF', bandAccent: '#FFC627',
    card: '#FFFFFF', line: '#E8E4DB', ink: '#1F1517', inkSoft: '#6E5B59',
    price: '#8C1D40', chipBg: '#FFF6DC', chipInk: '#7A5B00',
  },
]

// ─── POSTER SPEC ──────────────────────────────────────────────────────────────

export type PosterCard = {
  slug: string
  image: string | null
  title: string
  /** "$1,450" — never empty: an unpriced listing is not postable. */
  price: string
  /** "/mo" or "/mo per room". */
  priceNote: string
  /** "0.8 mi to ASU Tempe", or null when the distance is unset. */
  proximity: string | null
  /** Landlord-entered commute, e.g. "12 min bike to Hayden Library". */
  commute: string | null
  /** "4 bd · 2 ba · 1,400 sqft" — only the parts that exist. */
  specs: string
  /** "2 rooms open" / "Utilities included" / "Sublease" — real flags only. */
  flags: string[]
  /** The path a student types, shown under each card. */
  path: string
}

export type PosterSpec = {
  seed: number
  weekday: DayIndex
  dayName: string
  dateLabel: string
  greeting: string
  headline: string
  subhead: string
  footer: string
  theme: PosterTheme
  /** 0–2: which decorative motif the header band wears. */
  motif: number
  cards: PosterCard[]
}

export type PosterSize = { key: 'portrait' | 'square'; label: string; w: number; h: number }
export const POSTER_SIZES: readonly PosterSize[] = [
  { key: 'portrait', label: 'Portrait 4:5 — feed', w: 1080, h: 1350 },
  { key: 'square', label: 'Square 1:1', w: 1080, h: 1080 },
]

/** Trims a long listing name so it fits a card without wrapping. */
export function trimTitle(name: string, max = 34): string {
  const t = name.trim()
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

/**
 * "Opens Jan 15" when the move-in date has not arrived yet, otherwise null.
 *
 * This is the one fact a poster must never leave out. Every headline in this
 * file says some version of "open near campus", and over a listing that opens
 * in six weeks that is a half-truth a student finds out about only after
 * clicking — which is exactly the reputation a group post cannot afford. A
 * date in the past is not printed, because then "open" is simply true.
 */
function moveInFlag(l: Pick<PromoListing, 'available_from'>, today: string): string | null {
  if (!l.available_from) return null
  return daysSince(l.available_from, today) >= 0 ? null : `Opens ${prettyDate(l.available_from)}`
}

/** "Sublease" / "Lease takeover" — a standard rental says nothing. */
function typeFlag(l: Pick<PromoListing, 'listing_type'>): string | null {
  if (l.listing_type === 'sublease') return 'Sublease'
  if (l.listing_type === 'lease_transfer') return 'Lease takeover'
  return null
}

function cardFor(l: PromoListing, today: string): PosterCard {
  const miles = milesOf(l)
  const specs = [
    l.beds ? `${l.beds} bd` : null,
    l.baths ? `${l.baths} ba` : null,
    l.sqft && l.sqft.trim() ? `${l.sqft} sqft` : null,
  ].filter(Boolean).join(' · ')

  // Move-in date first: it is the one that changes whether a student should
  // click at all, and the one the card has the least room for.
  const flags = [
    moveInFlag(l, today),
    isByRoom(l) && (l.available ?? 0) > 0 ? `${l.available} room${l.available === 1 ? '' : 's'} open` : null,
    l.utilities_included ? 'Utilities included' : null,
    typeFlag(l),
  ].filter((f): f is string => f !== null)

  return {
    slug: l.slug,
    image: l.image,
    title: trimTitle(l.name),
    price: l.price ? `$${l.price.toLocaleString('en-US')}` : '',
    priceNote: isByRoom(l) ? '/mo per room' : '/mo',
    proximity: miles === null ? null : `${formatMiles(miles)} to ASU Tempe`,
    commute: l.nearby[0] ? `${l.nearby[0].travel_time} to ${l.nearby[0].place}` : null,
    specs,
    flags,
    path: `homehive.live/homes/${l.slug}`,
  }
}

/**
 * Everything printed on one poster, decided from the seed alone.
 *
 * Pure on purpose: the page draws from this, the caption is written from this,
 * and `verify:promo` asserts both off the same spec. Nothing here reads the
 * clock — `weekday` and `today` are arguments so a Friday poster can be
 * checked on a Tuesday.
 */
export function buildPoster(args: {
  listings: PromoListing[]
  seed: number
  weekday?: DayIndex
  today?: string
  themeKey?: PosterTheme['key']
}): PosterSpec {
  const today = args.today ?? promoToday()
  const weekday = args.weekday ?? promoWeekday()
  const rng = rngFrom(args.seed)

  const greeting = pick(rng, GREETINGS[weekday])
  const n = args.listings.length
  // A count only goes in the headline when it is worth saying out loud; "1
  // open near ASU" reads thinner than the plain line.
  const headline = n >= 3 && rng() < 0.5
    ? pick(rng, HEADLINES_WITH_COUNT)(n)
    : pick(rng, HEADLINES)
  const subhead = pick(rng, SUBHEADS)
  const footer = pick(rng, FOOTERS)
  const theme = args.themeKey
    ? POSTER_THEMES.find(t => t.key === args.themeKey) ?? POSTER_THEMES[0]
    : pick(rng, POSTER_THEMES)
  const motif = Math.floor(rng() * 3)

  return {
    seed: args.seed,
    weekday,
    dayName: DAY_NAMES[weekday],
    dateLabel: `${DAY_NAMES[weekday]}, ${prettyDate(today)}`,
    greeting,
    headline,
    subhead,
    footer,
    theme,
    motif,
    cards: args.listings.map(l => cardFor(l, today)),
  }
}

// ─── WHERE LISTING PHOTOS LIVE ────────────────────────────────────────────────

/**
 * Hosts the poster's photo proxy will fetch from.
 *
 * This list is load-bearing and it is not obvious. Listing photos are not all
 * in Supabase storage: a meaningful share sit on a Cloudflare R2 public bucket
 * (including, when this was written, *every* photo on the single best-ranked
 * listing on the platform). A host missing here does not error — the proxy
 * refuses it, the image never loads, and the card draws "no photo" over a
 * listing with twenty photographs. Quiet, and precisely on the listing you
 * most wanted to post.
 *
 * It stays an allowlist rather than becoming "any https URL" because the proxy
 * sits behind an admin cookie and fetches server side: an open one would let a
 * crafted URL make the server fetch anything it can reach, internal addresses
 * included. `PROMO_PHOTO_HOSTS` (comma-separated) extends it without a code
 * change when photos move again.
 */
export const DEFAULT_PHOTO_HOSTS = [
  'images.unsplash.com',
  'pub-b618eaa9a61944b2914b207473180569.r2.dev',
] as const

export function photoHostAllowlist(env: {
  supabaseUrl?: string
  extraHosts?: string
} = {}): string[] {
  const hosts = new Set<string>(DEFAULT_PHOTO_HOSTS)
  if (env.supabaseUrl) {
    try { hosts.add(new URL(env.supabaseUrl).host) } catch { /* unparseable: just don't add it */ }
  }
  for (const h of (env.extraHosts ?? '').split(',')) {
    const t = h.trim()
    if (t) hosts.add(t)
  }
  return [...hosts]
}

/** Is `rawUrl` an https URL on an allowed host? Everything else is refused. */
export function isAllowedPhotoUrl(rawUrl: string, allowlist: string[]): boolean {
  let u: URL
  try { u = new URL(rawUrl) } catch { return false }
  return u.protocol === 'https:' && allowlist.includes(u.host)
}

// ─── LINKS ────────────────────────────────────────────────────────────────────

/**
 * The campaign tag every link in a caption carries.
 *
 * `/admin/marketing` buckets traffic by `utm_source`, and its Meta detector
 * matches on the word "facebook", so that is the source here — a post tagged
 * anything else is invisible on the dashboard that exists to tell this admin
 * whether the posting is working.
 */
export function promoCampaign(today = promoToday()): string {
  return `fb-group-${today}`
}

export function promoUrl(path: string, opts: { siteUrl: string; campaign: string; content?: string }): string {
  const base = opts.siteUrl.replace(/\/+$/, '')
  const qs = new URLSearchParams({
    utm_source: 'facebook',
    utm_medium: 'group_post',
    utm_campaign: opts.campaign,
  })
  if (opts.content) qs.set('utm_content', opts.content)
  return `${base}${path}?${qs.toString()}`
}

export function listingUrl(slug: string, opts: { siteUrl: string; campaign: string }): string {
  return promoUrl(`/homes/${slug}`, { ...opts, content: slug })
}

export function browseUrl(opts: { siteUrl: string; campaign: string }): string {
  return promoUrl('/homes', { ...opts, content: 'all' })
}

// ─── CAPTION ──────────────────────────────────────────────────────────────────

export type Caption = {
  text: string
  /** Length, so the UI can warn before a group truncates the post. */
  length: number
}

/**
 * The words that go in the post box, built from the same seed as the image.
 *
 * Shape is deliberate: greeting, one hook, then one line per listing carrying
 * the three things a student decides on (rent, distance, size) followed by its
 * own link, then a CTA, a sign-off and hashtags. Group readers skim — the rent
 * and the distance are first on every line for that reason.
 *
 * Scarcity language is only ever real scarcity: "2 rooms open" comes from
 * `properties.available` and appears only for by-room listings that have it.
 * Nothing says "going fast".
 */
export function buildCaption(spec: PosterSpec, args: {
  listings: PromoListing[]
  siteUrl: string
  campaign?: string
  today?: string
  includeHashtags?: boolean
}): Caption {
  const today = args.today ?? promoToday()
  const campaign = args.campaign ?? promoCampaign(today)
  // Offset from the poster's seed so the caption's hook and the image's
  // headline are not drawn from the same roll — the same seed still gives the
  // same pair, which is what keeps image and words in sync.
  const rng = rngFrom(spec.seed ^ 0x5eed)

  const lines: string[] = []
  lines.push(spec.greeting)
  lines.push('')
  lines.push(pick(rng, CAPTION_HOOKS))
  lines.push('')

  for (const l of args.listings) {
    const miles = milesOf(l)
    const moveIn = moveInFlag(l, today)
    const kind = typeFlag(l)
    const bits = [
      l.price ? `$${l.price.toLocaleString('en-US')}${isByRoom(l) ? '/mo per room' : '/mo'}` : null,
      miles === null ? null : `${formatMiles(miles)} to ASU`,
      l.beds ? `${l.beds} bd${l.baths ? `/${l.baths} ba` : ''}` : null,
      isByRoom(l) && (l.available ?? 0) > 0 ? `${l.available} room${l.available === 1 ? '' : 's'} open` : null,
      l.utilities_included ? 'utilities included' : null,
      // Lower-cased to sit in a run of details, but never dropped: a takeover
      // and a sublease are different commitments from a 12-month lease, and a
      // student who finds that out in the DMs is a student who stops trusting
      // the posts.
      kind ? kind.toLowerCase() : null,
      moveIn ? moveIn.toLowerCase() : null,
    ].filter(Boolean)

    lines.push(`🏠 ${l.name}`)
    if (bits.length) lines.push(`   ${bits.join(' · ')}`)
    if (l.nearby[0]) lines.push(`   📍 ${l.nearby[0].travel_time} to ${l.nearby[0].place}`)
    lines.push(`   ${listingUrl(l.slug, { siteUrl: args.siteUrl, campaign })}`)
    lines.push('')
  }

  lines.push(pick(rng, CAPTION_CTAS))
  lines.push('')
  lines.push(`Everything else that's open: ${browseUrl({ siteUrl: args.siteUrl, campaign })}`)
  lines.push('')
  lines.push(pick(rng, CAPTION_SIGNOFFS))

  if (args.includeHashtags !== false) {
    lines.push('')
    lines.push(PROMO_HASHTAGS.join(' '))
  }

  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return { text, length: text.length }
}

/** A filename an admin can find again in their Downloads folder. */
export function posterFilename(spec: PosterSpec, size: PosterSize, today = promoToday()): string {
  return `homehive-${today}-${spec.theme.key}-${size.key}-${spec.seed}.png`
}
