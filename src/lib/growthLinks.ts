/**
 * Tracked destinations — the one place a link that goes out into the world is
 * named, tagged and later judged.
 *
 * The problem this solves is not "we need UTM parameters". It is that reach
 * work on this platform is currently unaccountable. An admin posts into a
 * Facebook group (`/admin/promo` tags those), and everything else — a flyer on
 * the MU board, a QR code on a table tent at an off-campus housing fair, a
 * link in a partner's newsletter, the link in the Instagram bio — goes out
 * untagged. `/admin/marketing` then buckets traffic by `utm_source` and
 * truthfully reports that almost everything is `(direct)`, which is the same
 * as reporting nothing. The first flyer run gets no credit, so the second one
 * never happens.
 *
 * Two decisions hold the whole thing together:
 *
 *  1. **The channel owns the source and medium; the human owns the label.**
 *     An admin naming a campaign cannot invent a `utm_source`, because the
 *     dashboard that has to group by it already exists and matches on
 *     particular words — its Meta detector looks for "facebook" and
 *     "instagram" (see `isMetaSource` in /admin/marketing). A free-text source
 *     is how a channel silently becomes invisible.
 *  2. **What gets printed is a short code, not the tagged URL.** The UTM
 *     parameters are added by the redirect at `/g/<code>`, not carried on the
 *     paper. A printed `homehive.live/g/k3f9p2` is typeable by a student who
 *     cannot be bothered to scan, encodes into a much smaller QR symbol — which
 *     is what lets a code be read from across a corridor — and lets the
 *     destination of an already-printed flyer be corrected later.
 */

// ─── CHANNELS ─────────────────────────────────────────────────────────────────

export type ChannelKind = 'print' | 'social' | 'direct' | 'partner'

export type Channel = {
  id: string
  label: string
  kind: ChannelKind
  /** Fixed. The dashboard groups on this, so it is not the admin's to choose. */
  utm_source: string
  utm_medium: string
  /** What this channel is for, in the admin's words. */
  blurb: string
}

/**
 * The sources here are chosen to be legible to `/admin/marketing`, which
 * colours and groups known source names. `facebook_group` reports itself as
 * `facebook` / `group_post` — the same pair `/admin/promo` stamps — so a link
 * built here and a poster posted there land in one bucket instead of competing.
 */
export const CHANNELS: readonly Channel[] = [
  {
    id: 'flyer', label: 'Flyer / campus board', kind: 'print',
    utm_source: 'flyer', utm_medium: 'print',
    blurb: 'Paper on a noticeboard — MU, dorm lobbies, laundry rooms, coffee shops.',
  },
  {
    id: 'tear_off', label: 'Tear-off tab', kind: 'print',
    utm_source: 'flyer', utm_medium: 'tear_off',
    blurb: 'The strip a student rips off the bottom of a flyer and texts later.',
  },
  {
    id: 'table_tent', label: 'Table tent / handout', kind: 'print',
    utm_source: 'table_tent', utm_medium: 'print',
    blurb: 'A housing fair table, an orientation desk, a leasing-office counter.',
  },
  {
    id: 'facebook_group', label: 'Facebook group', kind: 'social',
    utm_source: 'facebook', utm_medium: 'group_post',
    blurb: 'ASU housing and sublease groups. Same tags as the Social Promo poster.',
  },
  {
    id: 'instagram', label: 'Instagram', kind: 'social',
    utm_source: 'instagram', utm_medium: 'social',
    blurb: 'Bio link, story sticker, or a post caption.',
  },
  {
    id: 'tiktok', label: 'TikTok', kind: 'social',
    utm_source: 'tiktok', utm_medium: 'social',
    blurb: 'Bio link or a comment pin on a tour video.',
  },
  {
    id: 'email', label: 'Email / newsletter', kind: 'direct',
    utm_source: 'email', utm_medium: 'newsletter',
    blurb: 'A send of our own — not a transactional email, which needs no tag.',
  },
  {
    id: 'partner', label: 'Partner / referral', kind: 'partner',
    utm_source: 'partner', utm_medium: 'referral',
    blurb: 'A club, a fraternity, a department, an off-campus housing office.',
  },
] as const

export function channelById(id: string): Channel {
  const found = CHANNELS.find(c => c.id === id)
  if (!found) throw new Error(`unknown channel: ${id}`)
  return found
}

/** Channels whose whole point is a printed artefact. */
export const PRINT_CHANNELS = CHANNELS.filter(c => c.kind === 'print').map(c => c.id)

// ─── DESTINATIONS ─────────────────────────────────────────────────────────────

export type Destination = {
  id: string
  label: string
  /** Path on our own site. A destination is never an external URL. */
  path: string
  blurb: string
  /** True when the path is a template needing a listing slug. */
  needsListing?: boolean
}

/**
 * Where a campaign can point. A closed list on purpose: a tracked link to a
 * page that does not exist is worse than no tracking, and these four are the
 * only entry points the platform actually has.
 */
export const DESTINATIONS: readonly Destination[] = [
  { id: 'listing', label: 'One listing', path: '/homes/:slug', blurb: 'Straight to a single place.', needsListing: true },
  { id: 'browse', label: 'Browse all homes', path: '/homes', blurb: 'The whole feed — best when inventory is deep.' },
  { id: 'looking', label: 'Tell us what you need', path: '/looking', blurb: 'Demand capture. Works when we are short on inventory.' },
  { id: 'list_your_place', label: 'List your place', path: '/list-your-place', blurb: 'The supply side — subleases, rooms, whole places.' },
] as const

export function destinationById(id: string): Destination {
  const found = DESTINATIONS.find(d => d.id === id)
  if (!found) throw new Error(`unknown destination: ${id}`)
  return found
}

/** Fill a destination template with a listing slug. */
export function destinationPath(destination: string, slug?: string | null): string {
  const dest = destinationById(destination)
  if (!dest.needsListing) return dest.path
  if (!slug) throw new Error(`destination ${destination} needs a listing slug`)
  return dest.path.replace(':slug', slug)
}

// ─── SLUGS AND CODES ──────────────────────────────────────────────────────────

/**
 * A human label reduced to something safe in a UTM value and in a URL.
 *
 * Accents are folded rather than dropped, so "Café Row" and "Cafe Row" do not
 * become two campaigns that each look half as effective as the one thing they
 * are.
 */
export function normaliseUtm(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * The campaign value: channel, label, and the month it went out.
 *
 * The month is in the slug because the same flyer goes up again next semester
 * and the two runs have to be comparable rather than merged. Day-level would
 * fragment a week of putting up posters into five campaigns.
 */
export function campaignSlug(args: { label: string; channel: string; today?: string }): string {
  const month = (args.today ?? new Date().toISOString().slice(0, 10)).slice(0, 7)
  const parts = [normaliseUtm(args.channel), normaliseUtm(args.label), month].filter(Boolean)
  return parts.join('-')
}

/**
 * A short, stable code for a campaign — what gets printed and typed.
 *
 * Derived from the campaign slug rather than random so the same campaign gets
 * the same code on every machine and in every preview, which matters when a
 * flyer is laid out in one session and printed in another. Collisions are
 * caught by the unique index on `growth_campaigns.short_code`, not here.
 *
 * Deliberately avoids 0/o/1/l/i: this is read off paper and typed by hand.
 */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function shortCodeOf(campaignSlugValue: string, salt = 0): string {
  // FNV-1a, 32-bit. Not a security boundary — a guessed code reaches a public
  // page with a marketing tag on it.
  let h = 0x811c9dc5
  for (const ch of `${campaignSlugValue}#${salt}`) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[h % CODE_ALPHABET.length]
    // Re-mix between characters rather than dividing down, so all six come
    // from the full hash instead of its low bits.
    h = Math.imul(h ^ (h >>> 13), 0x01000193) >>> 0
  }
  return out
}

// ─── URLS ─────────────────────────────────────────────────────────────────────

/**
 * The tagged URL a campaign resolves to.
 *
 * Built with `URLSearchParams` on top of whatever query the path already
 * carries, because `/homes?beds=4` is a legitimate destination and appending
 * `?utm_...` to it would produce a URL with two question marks that silently
 * drops the filter.
 */
export function buildTrackedUrl(args: {
  siteUrl: string
  path: string
  channel: string
  campaign: string
  content?: string | null
}): string {
  const channel = channelById(args.channel)
  const base = args.siteUrl.replace(/\/+$/, '')
  const url = new URL(`${base}${args.path.startsWith('/') ? '' : '/'}${args.path}`)
  url.searchParams.set('utm_source', channel.utm_source)
  url.searchParams.set('utm_medium', channel.utm_medium)
  url.searchParams.set('utm_campaign', args.campaign)
  if (args.content) url.searchParams.set('utm_content', args.content)
  return url.toString()
}

/** The short link that goes on paper. */
export function shortUrl(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/g/${code}`
}

// ─── PERFORMANCE ──────────────────────────────────────────────────────────────

export type PerfCampaign = { id: string; utm_campaign: string }
export type PerfView = { utm_campaign: string | null; session_id: string | null; created_at: string }
export type PerfLead = { utm_campaign: string | null; created_at: string }

export type CampaignPerformance = {
  id: string
  utm_campaign: string
  /** Page views carrying this campaign. */
  views: number
  /**
   * Distinct sessions, over the whole window.
   *
   * Not a sum of per-day uniques — the same student opening a flyer link on
   * Monday and again on Thursday is one person who has seen the flyer, and
   * adding the days would report two.
   */
  visitors: number
  leads: number
  /** The most recent event of any kind, or null if nobody has arrived yet. */
  lastTouch: string | null
}

/**
 * Views and leads attributed to each campaign.
 *
 * Matched case-insensitively: a UTM value that has been through a link
 * shortener, a QR app or an email client may come back upper-cased, and a
 * campaign that reads zero because of letter case is the exact failure this
 * whole module exists to prevent.
 *
 * A campaign nobody has reached stays in the result with zeroes. Dropping it
 * would quietly hide the most actionable row on the page: the thing we printed
 * and nobody scanned.
 */
export function rollupPerformance(args: {
  campaigns: PerfCampaign[]
  views: PerfView[]
  leads: PerfLead[]
}): CampaignPerformance[] {
  const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

  const viewsBy = new Map<string, PerfView[]>()
  for (const v of args.views) {
    const k = key(v.utm_campaign)
    if (!k) continue
    const list = viewsBy.get(k)
    if (list) list.push(v)
    else viewsBy.set(k, [v])
  }
  const leadsBy = new Map<string, PerfLead[]>()
  for (const l of args.leads) {
    const k = key(l.utm_campaign)
    if (!k) continue
    const list = leadsBy.get(k)
    if (list) list.push(l)
    else leadsBy.set(k, [l])
  }

  return args.campaigns.map(c => {
    const k = key(c.utm_campaign)
    const views = viewsBy.get(k) ?? []
    const leads = leadsBy.get(k) ?? []
    const sessions = new Set(views.map(v => v.session_id).filter((s): s is string => !!s))
    const stamps = [...views.map(v => v.created_at), ...leads.map(l => l.created_at)].sort()
    return {
      id: c.id,
      utm_campaign: c.utm_campaign,
      views: views.length,
      visitors: sessions.size,
      leads: leads.length,
      lastTouch: stamps.length ? stamps[stamps.length - 1] : null,
    }
  })
}
