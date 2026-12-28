/**
 * The single-listing spotlight.
 *
 * `promoPoster.ts` builds a *roundup* — four listings on one image, posted on
 * a schedule, with HomeHive as the subject. This module builds the other
 * thing an admin needs: one listing, one landlord, posted into a group with
 * HomeHive vouching for it. The difference is not layout. It is that a
 * spotlight makes a claim the roundup does not — "this one is verified" — and
 * a claim is the kind of thing that has to be earned by columns rather than
 * typed by whoever is posting.
 *
 * So the centre of this file is `verifyListing`, and the rule it enforces is
 * that the badge is NOT a checkbox. An admin cannot tick "verified" on a
 * listing that does not satisfy every check; the UI can only show which check
 * is missing. The reason is that the badge is the entire value of the post —
 * an ASU group has a scam problem, a post from an account that vouches for
 * things is read differently from a landlord's own post, and that is worth
 * exactly as much as it is reliable. One spotlight on a listing nobody
 * reviewed spends the whole balance.
 *
 * Everything else inherits `promoPoster.ts`'s rule unchanged: nothing on the
 * image or in the caption is estimated. A missing distance prints no distance
 * line; it never becomes "minutes from campus".
 */

import {
  DAY_NAMES, POSTER_THEMES, formatMiles, milesOf, prettyDate, promoToday,
  promoWeekday, rngFrom, trimTitle, listingUrl,
  type DayIndex, type PosterTheme, type PromoListing,
} from './promoPoster'
import {
  b, blank, line, raw, t,
  type CaptionLine, type RichCaption,
} from './richCaption'
import { availabilitySummary, isWholePlace, shareChip, termSummary } from './leaseTerms'

const pick = <T,>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length) % xs.length]

// ─── THE LISTING SHAPE ────────────────────────────────────────────────────────

/**
 * A `PromoListing` plus the columns the *badge* depends on.
 *
 * These are separated out rather than folded into `PromoListing` because they
 * are not printed. They decide whether a sentence may be said at all, which
 * is a different job from supplying its words.
 */
export type SpotlightListing = PromoListing & {
  unit_type: 'room_in_house' | 'apartment' | 'condo' | 'studio' | null
  /** The landlord this listing belongs to. Null = unowned, which blocks the badge. */
  landlord_name: string | null
  owner_id: string | null
  admin_status: 'pending' | 'active' | 'inactive' | 'test' | 'flagged' | 'rejected' | null
  is_test: boolean | null
  /** Derived in the DB from the owner's plan. Never written by app code. */
  owner_plan_active: boolean | null
  is_active: boolean | null
  archived_at: string | null
  /** How many photos exist, not just the cover. A one-photo listing is thin. */
  photo_count: number
}

// ─── WHAT "VERIFIED" IS ALLOWED TO MEAN ───────────────────────────────────────

export type VerifyCheck = {
  key: 'reviewed' | 'landlord' | 'reachable' | 'priced' | 'photographed'
  /** Shown beside the tick in the admin UI. */
  label: string
  /** Why this check exists, so an admin can fix the listing rather than guess. */
  detail: string
  ok: boolean
}

/**
 * The five things that must be true before the word "verified" goes in a post.
 *
 * Each one maps to something a student in the group would reasonably assume
 * the badge covers. Nothing here is a quality judgement — HomeHive is not
 * saying the house is nice. It is saying: a real, named landlord owns this,
 * we looked at it, the page opens, and the rent and the photos on it are
 * real. That is a claim this data can actually support.
 */
export function verifyListing(l: SpotlightListing): { verified: boolean; checks: VerifyCheck[] } {
  const checks: VerifyCheck[] = [
    {
      key: 'reviewed',
      label: 'Reviewed by HomeHive',
      detail: 'Admin status is active and the listing is not test data.',
      ok: l.admin_status === 'active' && l.is_test !== true,
    },
    {
      key: 'landlord',
      label: 'Named landlord on file',
      detail: 'The listing has an owner account with a name we can stand behind.',
      ok: !!l.owner_id && !!(l.landlord_name && l.landlord_name.trim()),
    },
    {
      key: 'reachable',
      label: 'Live and openable right now',
      detail: 'Active, not archived, and the owner’s plan is current — so the link in the post works.',
      ok: l.is_active === true && !l.archived_at && l.owner_plan_active === true,
    },
    {
      key: 'priced',
      label: 'Rent on file',
      detail: 'A spotlight that will not say the rent reads like a bait post.',
      ok: typeof l.price === 'number' && l.price > 0,
    },
    {
      key: 'photographed',
      label: 'Real photos on the listing',
      detail: 'At least one photograph the student will see when they open the page.',
      ok: l.photo_count > 0 && !!l.image,
    },
  ]
  return { verified: checks.every(c => c.ok), checks }
}

// ─── WHAT A SPOTLIGHT NEEDS BEFORE IT CAN BE DRAWN AT ALL ─────────────────────

/**
 * Whether this listing can carry a spotlight, which is a *lower* bar than the
 * roundup's.
 *
 * `rankPromoListings` treats a missing photo as a blocker, and it is right to
 * for a roundup: that poster is four small square crops, and one grey hole
 * among them makes the whole image look broken. A spotlight is one listing
 * with a full-width hero, so a missing photograph has somewhere honest to go
 * — the branded scene in `PhotoPlaceholder`, captioned "Photos coming soon",
 * which is what the listing's own page already shows. An admin doing a
 * landlord a favour should not be blocked by an upload that landlord has not
 * got round to.
 *
 * The rent stays a hard blocker. A spotlight that will not say the rent reads
 * like a bait post, and the panel is built around the figure.
 *
 * Nothing here loosens the badge: `verifyListing` still requires a real
 * photograph, so a placeholder spotlight goes out unbadged, which is exactly
 * the claim the image can support.
 */
export function spotlightReadiness(l: SpotlightListing): {
  postable: boolean
  blockers: string[]
  /** Said out loud in the studio, so nobody posts a drawn scene unknowingly. */
  notes: string[]
} {
  const blockers: string[] = []
  const notes: string[] = []
  if (!l.price) blockers.push('no rent set')
  if (!l.image) notes.push('no photos — the image will use HomeHive’s drawn placeholder')
  return { postable: blockers.length === 0, blockers, notes }
}

/** The badge line's small print, stated so the claim is bounded, not vague. */
export const VERIFIED_MEANING =
  'Verified means HomeHive has confirmed the landlord and the listing details, and the page is live right now.'

// ─── WHAT KIND OF PLACE THIS IS ───────────────────────────────────────────────

/**
 * "4 bd / 2 ba apartment", "studio sublease", "room in a 4 bd house",
 * "lease takeover".
 *
 * A spotlight has to say what it is in the first line, because the four
 * things this product lists are four different commitments: a 12-month lease
 * on a whole home, an apartment, somebody's spring sublease, and a lease
 * takeover are not interchangeable, and a student who works that out in the
 * DMs is a student who stops trusting the posts. The noun therefore comes
 * from `listing_type` when it is one of the transfers, and from `unit_type`
 * otherwise — never from the listing's name, which landlords write freely.
 */
export function kindNoun(l: Pick<SpotlightListing, 'listing_type' | 'unit_type' | 'rental_mode'>): string {
  if (l.listing_type === 'sublease') return 'sublease'
  if (l.listing_type === 'lease_transfer') return 'lease takeover'
  switch (l.unit_type) {
    case 'apartment': return 'apartment'
    case 'condo': return 'condo'
    case 'studio': return 'studio'
    case 'room_in_house': return 'room in a house'
    default: return l.rental_mode === 'by_room' ? 'house (by the room)' : 'home'
  }
}

/** The headline's descriptor: size + kind, with only the parts on file. */
export function kindLine(l: SpotlightListing): string {
  const noun = kindNoun(l)
  // A room in a house already says "room"; prefixing it with the whole
  // house's bed count ("4 bd / 2 ba room in a house") prices the room like
  // the house, which is the single most expensive misread on this page.
  if (l.unit_type === 'room_in_house') {
    return l.beds ? `Room in a ${l.beds} bd house` : 'Room in a house'
  }
  // Same misread, one level up: a single bedroom of a four-bedroom apartment
  // was reading as "4 BD / 1 BA SUBLEASE" over a one-room rent. If the
  // listing says it is offering fewer bedrooms than the place has, the
  // descriptor has to say which of the two is for rent.
  if (!isWholePlace(l) && l.beds && (l.available ?? 0) > 0 && (l.available ?? 0) < l.beds) {
    const what = l.room_share === 'shared_room' ? 'Shared room' : 'Room'
    return `${what} in a ${l.beds} bd ${noun}`
  }
  const size = [l.beds ? `${l.beds} bd` : null, l.baths ? `${l.baths} ba` : null].filter(Boolean).join(' / ')
  return size ? `${size} ${noun}` : noun.charAt(0).toUpperCase() + noun.slice(1)
}

/** "/mo per room" is not a flourish — see the comment in promoPoster. */
const perMonth = (l: SpotlightListing): string => (l.rental_mode === 'by_room' ? '/mo per room' : '/mo')

function daysSince(ymd: string, todayYmd: string): number {
  const from = Date.parse(`${ymd}T00:00:00Z`)
  const to = Date.parse(`${todayYmd}T00:00:00Z`)
  if (Number.isNaN(from) || Number.isNaN(to)) return 0
  return Math.round((to - from) / 86_400_000)
}

/** "Opens Jan 15", or null when the date has already passed. */
function moveInLabel(l: SpotlightListing, today: string): string | null {
  if (!l.available_from) return null
  return daysSince(l.available_from, today) >= 0 ? null : `Opens ${prettyDate(l.available_from)}`
}

// ─── COPY BANKS ───────────────────────────────────────────────────────────────

const SPOT_HOOKS = [
  'Putting one place in front of you today 👇',
  'One listing worth a look near campus 👇',
  'Spotlighting a place that just opened up near ASU 👇',
  'Found a good one near campus — sharing it here 👇',
  'One opening near ASU Tempe, details below 👇',
  'Sharing a single listing today instead of a list 👇',
] as const

const SPOT_BADGES = [
  'Verified listing',
  'HomeHive verified',
  'Verified by HomeHive',
] as const

const SPOT_CTAS = [
  'Photos, full details and a tour booking are on the link. Comment if you want me to put you in touch.',
  'Everything is on the page — photos, rent, the landlord. Comment and I can set up a tour.',
  'Tap through for the photos and to book a time to see it. Questions go in the comments.',
  'Full details and tour times are on the link. Happy to answer anything below.',
] as const

const SPOT_SIGNOFFS = [
  'Good luck out there, Sun Devils 🔆',
  'Hope it helps someone 🏠',
  'More verified listings going up every week 🔱',
  'Ask away in the comments 👇',
] as const

export const SPOTLIGHT_HASHTAGS = [
  '#ASU', '#SunDevils', '#ASUHousing', '#TempeHousing', '#OffCampusHousing',
] as const

/** Hashtags that are only true for a sublease/takeover post. */
export function spotlightHashtags(l: Pick<SpotlightListing, 'listing_type'>): string[] {
  const tags: string[] = [...SPOTLIGHT_HASHTAGS]
  if (l.listing_type === 'sublease') tags.push('#ASUSublease')
  if (l.listing_type === 'lease_transfer') tags.push('#LeaseTakeover')
  return tags
}

// ─── THE SPEC ─────────────────────────────────────────────────────────────────

/** One fact on the image's detail list. */
export type SpotlightFact = { icon: string; text: string }

export type SpotlightSpec = {
  seed: number
  weekday: DayIndex
  dateLabel: string
  theme: PosterTheme
  /** Drawn only when every check passed — never a free-text toggle. */
  verified: boolean
  /** `is_featured` on the row, and nothing else. */
  featured: boolean
  badgeLabel: string
  title: string
  kind: string
  /** "$1,450" — a spotlight without it is not postable. */
  price: string
  priceNote: string
  facts: SpotlightFact[]
  /** Landlord-written amenity tags, capped. Never invented. */
  highlights: string[]
  landlordLine: string | null
  path: string
  cover: string | null
  slug: string
}

export type SpotlightSize = { key: 'portrait' | 'square' | 'story'; label: string; w: number; h: number }

/**
 * The three frames a group post actually gets shown in.
 *
 * Portrait 4:5 is what Facebook serves uncropped in a feed; square is the
 * safe one for a shared or reposted image; story 9:16 is for the admin who
 * reposts it to an Instagram story. All three are drawn from the same spec,
 * so the words cannot drift between them.
 */
export const SPOTLIGHT_SIZES: readonly SpotlightSize[] = [
  { key: 'portrait', label: 'Portrait 4:5 — Facebook feed', w: 1080, h: 1350 },
  { key: 'square', label: 'Square 1:1', w: 1080, h: 1080 },
  { key: 'story', label: 'Story 9:16 — Instagram', w: 1080, h: 1920 },
]

/**
 * Export resolution.
 *
 * The default is 2×. Facebook re-encodes every upload, and it re-encodes a
 * 1080px image hard enough that 20px type on a poster comes back with visible
 * ringing — the same poster rendered at 2160px survives that pass looking
 * printed, because the re-encode is downscaling rather than guessing. 3× is
 * there for a landlord who wants the file for a flyer.
 */
export type ExportScale = { key: '1x' | '2x' | '3x'; label: string; scale: number }
export const EXPORT_SCALES: readonly ExportScale[] = [
  { key: '1x', label: '1× — 1080px wide', scale: 1 },
  { key: '2x', label: '2× — high quality (recommended)', scale: 2 },
  { key: '3x', label: '3× — print / flyer', scale: 3 },
]
export const DEFAULT_EXPORT_SCALE: ExportScale['key'] = '2x'

const MAX_HIGHLIGHTS = 4

/**
 * Everything the spotlight says, decided from the listing and the seed.
 *
 * Pure, for the same reason the roundup's builder is: the canvas draws from
 * this, the caption is written from this, and `verify:spotlight` asserts both
 * off one spec — so the image and the clipboard can never disagree about what
 * the rent is.
 */
export function buildSpotlight(args: {
  listing: SpotlightListing
  seed: number
  weekday?: DayIndex
  today?: string
  themeKey?: PosterTheme['key']
}): SpotlightSpec {
  const l = args.listing
  const today = args.today ?? promoToday()
  const weekday = args.weekday ?? promoWeekday()
  const rng = rngFrom(args.seed)

  const theme = args.themeKey
    ? POSTER_THEMES.find(th => th.key === args.themeKey) ?? POSTER_THEMES[0]
    : pick(rng, POSTER_THEMES)

  const miles = milesOf(l)
  const moveIn = moveInLabel(l, today)

  // Ordered by what a student decides on. The renderer draws until it runs
  // out of room, so the order here is the priority order — and the move-in
  // date sits above the amenities for the same reason it does on a roundup
  // card: it changes whether they should click at all.
  const facts: SpotlightFact[] = []
  if (miles !== null) facts.push({ icon: '📍', text: `${formatMiles(miles)} to ASU Tempe` })

  // When it starts and how long it runs — the two questions a post about
  // somebody else's lease exists to answer. Both come from `leaseTerms`, the
  // one module that decides how a term is worded anywhere in the product, so
  // the image cannot word it differently from the listing page it links to.
  //
  // `moveIn` is kept ahead of them for an opening still in the future, because
  // "Opens Jan 15" is the fact that decides whether a student should click at
  // all; `availabilitySummary` covers everything else, including "Available
  // now" for a date that has already passed.
  let startShown = false
  if (moveIn) {
    facts.push({ icon: '📅', text: moveIn })
    startShown = true
  } else {
    const avail = availabilitySummary(l, today)
    if (avail) {
      facts.push({ icon: '📅', text: avail })
      // "Available now" is a state, not the date — the term line may still
      // print the start. "Available Aug 15" is the date, and it may not.
      startShown = avail !== 'Available now'
    }
  }

  const term = termSummary(l, { startShown })
  if (term) facts.push({ icon: '📝', text: term })

  // "1 of 4 bd" — the difference between a room and the house it is in, which
  // a rent figure on its own cannot tell anybody.
  const share = shareChip(l)
  if (share) facts.push({ icon: '🚪', text: share })

  if (l.nearby[0]) facts.push({ icon: '🚲', text: `${l.nearby[0].travel_time} to ${l.nearby[0].place}` })

  if ((l.roommates_count ?? 0) > 0) {
    facts.push({ icon: '👥', text: `${l.roommates_count} roommate${l.roommates_count === 1 ? '' : 's'} already there` })
  }
  if (l.rental_mode === 'by_room' && (l.available ?? 0) > 0) {
    facts.push({ icon: '🔑', text: `${l.available} room${l.available === 1 ? '' : 's'} open` })
  }
  if (l.utilities_included) facts.push({ icon: '💡', text: 'Utilities included' })
  if (l.sqft && l.sqft.trim()) facts.push({ icon: '📐', text: `${l.sqft} sqft` })

  const { verified } = verifyListing(l)

  return {
    seed: args.seed,
    weekday,
    dateLabel: `${DAY_NAMES[weekday]}, ${prettyDate(today)}`,
    theme,
    verified,
    featured: l.is_featured === true,
    badgeLabel: pick(rng, SPOT_BADGES),
    // 56 rather than 40: a spotlight gives the name the full width of the
    // frame over as many as three lines, and at 40 a perfectly ordinary name
    // was cut mid-word — "Spacious 1 Bed / 1 Bath Apartment Near A…" — which
    // removes the one word ("ASU") somebody skimming the group looks for.
    title: trimTitle(l.name, 56),
    kind: kindLine(l),
    price: l.price ? `$${l.price.toLocaleString('en-US')}` : '',
    priceNote: perMonth(l),
    facts,
    highlights: l.tags.slice(0, MAX_HIGHLIGHTS),
    landlordLine: l.landlord_name?.trim() ? `Listed by ${l.landlord_name.trim()}` : null,
    path: `homehive.live/homes/${l.slug}`,
    cover: l.image,
    slug: l.slug,
  }
}

// ─── THE CAPTION ──────────────────────────────────────────────────────────────

/**
 * The post text, as styled segments.
 *
 * Bold is spent on four things and no others: the badge row, the listing
 * name, the rent, and the "see photos" label above the link. That is the skim
 * path — a group member reading at speed should be able to take the whole
 * post from those four runs. Everything else stays plain so it is searchable
 * and so a screen reader can read it (see the note at the top of
 * richCaption.ts).
 *
 * The link itself is `raw()`: never styled, under any setting.
 */
export function buildSpotlightCaption(spec: SpotlightSpec, args: {
  listing: SpotlightListing
  siteUrl: string
  campaign: string
  includeHashtags?: boolean
  includeVerifiedNote?: boolean
}): RichCaption {
  const l = args.listing
  // Offset so the caption's hook and the image's badge wording are not drawn
  // from the same roll; the same seed still gives the same pair.
  const rng = rngFrom(spec.seed ^ 0x5ca1e)

  const url = listingUrl(l.slug, { siteUrl: args.siteUrl, campaign: args.campaign })
  const lines: CaptionLine[] = []

  // ── Badge row. Only what is true. ──
  const badges: string[] = []
  if (spec.verified) badges.push(`✅ ${spec.badgeLabel}`)
  if (spec.featured) badges.push('⭐ Featured on HomeHive')
  if (badges.length) {
    lines.push(line(b(badges.join('  ·  '))))
    lines.push(blank())
  }

  lines.push(line(t(pick(rng, SPOT_HOOKS))))
  lines.push(blank())

  // ── The listing. ──
  lines.push(line(b(l.name), t(` — ${spec.kind}`)))
  if (spec.landlordLine) lines.push(line(t(spec.landlordLine)))
  lines.push(blank())

  if (spec.price) lines.push(line(t('💰 '), b(`${spec.price}${spec.priceNote}`)))
  for (const f of spec.facts) lines.push(line(t(`${f.icon} ${f.text}`)))

  // The bed/bath line is already inside `kind` for a room-in-house, where
  // repeating it would be the whole house's count under a room's rent.
  const size = [l.beds ? `${l.beds} bd` : null, l.baths ? `${l.baths} ba` : null].filter(Boolean).join(' · ')
  if (size && l.unit_type !== 'room_in_house') lines.push(line(t(`🛏 ${size}`)))

  if (spec.highlights.length) {
    lines.push(blank())
    lines.push(line(t(`✨ ${spec.highlights.join(' · ')}`)))
  }

  // ── The link. ──
  lines.push(blank())
  lines.push(line(b('See the photos and book a tour:')))
  lines.push(line(raw(url)))

  // ── What the badge means. ──
  //
  // A trust claim with no definition attached is the kind of thing a group
  // admin removes, and reasonably. Saying what was checked is both the
  // honest version and the more persuasive one.
  if (spec.verified && args.includeVerifiedNote !== false) {
    lines.push(blank())
    lines.push(line(t(VERIFIED_MEANING)))
  }

  lines.push(blank())
  lines.push(line(t(pick(rng, SPOT_CTAS))))
  lines.push(blank())
  lines.push(line(t(pick(rng, SPOT_SIGNOFFS))))

  if (args.includeHashtags !== false) {
    lines.push(blank())
    lines.push(line(t(spotlightHashtags(l).join(' '))))
  }

  return { lines }
}

/** A filename an admin can find again, naming the listing rather than a seed. */
export function spotlightFilename(
  spec: SpotlightSpec, size: SpotlightSize, scale: ExportScale, today = promoToday(),
): string {
  const slug = spec.slug.replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'listing'
  return `homehive-${slug}-${today}-${size.key}@${scale.key}.png`
}

/**
 * The campaign tag for a single-listing post.
 *
 * Kept distinct from the roundup's `fb-group-…` so /admin/marketing can tell
 * the admin which of the two kinds of post is actually earning the traffic —
 * the whole reason to spend an afternoon on spotlights rather than roundups.
 * The source stays `facebook` (set in `listingUrl`), which is what the Meta
 * detector on that dashboard matches.
 */
export function spotlightCampaign(today = promoToday()): string {
  return `fb-spotlight-${today}`
}
