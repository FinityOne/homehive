/**
 * How far each landlord's listings have actually travelled, and who to help next.
 *
 * The platform already measures demand (`/admin/leads`), supply
 * (`/admin/properties`) and traffic (`/admin/marketing`). What nothing measures
 * is *distribution* — whether a given landlord's live listing has ever been put
 * in front of anybody. That gap has a specific failure mode: a landlord pays
 * for a plan, publishes, waits, gets nothing, and churns, while an admin who
 * would gladly have printed fifty flyers for them never knew which building was
 * sitting in silence. The listing was never bad. It was never distributed.
 *
 * So this board answers one question per landlord — *what has been done for
 * this account, and when* — and ranks by the answer.
 *
 * ── What counts, and what does not ───────────────────────────────────────────
 *
 *  • **Only a publicly reachable listing can be a gap.** `public` here is the
 *    caller's job to compute, from the same filter the public feed uses
 *    (`PUBLIC_STATUS_FILTER`): approved, live, not test, owner's plan paid, not
 *    archived. A rented house that nobody has flyered is not a problem, and an
 *    admin who spends a morning promoting one has been actively misled by this
 *    page. This is the same trap `properties.available` sets elsewhere, and the
 *    reason occupancy is derived from leases rather than a marketing column.
 *  • **A campaign is the unit of distribution**, not a page view. Views are
 *    reported alongside, because "we flyered it and still nothing came" is a
 *    different problem from "we never flyered it", and the two need different
 *    work.
 *  • **A landlord with no live listing is never accused of a gap.** Their row
 *    says so instead, which is a listing problem for a different page.
 */

/** Past this many days with no campaign, a landlord's reach has gone cold. */
export const REACH_STALE_DAYS = 30

/**
 * How long before the same landlord may be sent another share kit.
 *
 * The kit is marketing mail to someone who is paying us, so the cooldown is
 * the same month as the staleness window: a landlord hears from this feature at
 * most once a month, and `email_opt_outs` can stop it entirely.
 */
export const SHARE_KIT_COOLDOWN_DAYS = 30

export type ReachLandlord = {
  id: string
  email: string | null
  full_name: string | null
  plan_active: boolean
}

export type ReachListing = {
  id: string
  slug: string
  name: string
  /** Reachable by a student right now. Computed by the caller, not inferred here. */
  public: boolean
}

export type ReachCampaign = {
  property_id: string | null
  channel: string
  created_at: string
}

export type ReachView = { property_slug: string | null; session_id: string | null; created_at: string }
/** `property` on a lead is the listing slug the enquiry came through. */
export type ReachLead = { property: string | null; created_at: string }
export type ReachShareSend = { sent_at: string }

export type LandlordReach = {
  landlordId: string
  name: string
  email: string | null
  planActive: boolean

  liveListings: number
  /** Live listings with no campaign ever. The number the board ranks on. */
  undistributed: number
  undistributedNames: string[]
  /** Distinct channels any of this landlord's listings have gone out through. */
  channels: string[]
  campaigns: number
  daysSinceLastPush: number | null
  isStale: boolean

  views: number
  visitors: number
  leads: number

  daysSinceShareKit: number | null
  canSendShareKit: boolean

  /** One sentence an admin can act on, naming the actual state. */
  headline: string
  /** Higher means more worth doing something about. */
  priority: number
}

function daysBetween(fromIso: string, today: string): number {
  const a = Date.parse(`${today}T12:00:00Z`)
  const b = Date.parse(fromIso)
  if (!Number.isFinite(b)) return 0
  return Math.max(0, Math.floor((a - b) / 86_400_000))
}

/**
 * One landlord's row. Inputs are already scoped to that landlord — `reachBoard`
 * does the grouping, so this function never has to be trusted with a filter.
 */
export function landlordReach(args: {
  landlord: ReachLandlord
  listings: ReachListing[]
  campaigns: ReachCampaign[]
  views: ReachView[]
  leads: ReachLead[]
  shareSends: ReachShareSend[]
  today: string
}): LandlordReach {
  const live = args.listings.filter(l => l.public)
  const pushedIds = new Set(args.campaigns.map(c => c.property_id).filter((v): v is string => !!v))

  // A campaign with no property_id is a portfolio-wide push (browse, /looking),
  // which does not clear any particular listing's gap — it is reach for the
  // platform, not for this house.
  const undistributed = live.filter(l => !pushedIds.has(l.id))

  const stamps = args.campaigns.map(c => c.created_at).sort()
  const lastPush = stamps.length ? stamps[stamps.length - 1] : null
  const daysSinceLastPush = lastPush ? daysBetween(lastPush, args.today) : null

  const slugs = new Set(args.listings.map(l => l.slug.toLowerCase()))
  const views = args.views.filter(v => v.property_slug && slugs.has(v.property_slug.toLowerCase()))
  const leads = args.leads.filter(l => l.property && slugs.has(l.property.toLowerCase()))
  const visitors = new Set(views.map(v => v.session_id).filter((s): s is string => !!s)).size

  const sends = args.shareSends.map(s => s.sent_at).sort()
  const lastSend = sends.length ? sends[sends.length - 1] : null
  const daysSinceShareKit = lastSend ? daysBetween(lastSend, args.today) : null

  const canSendShareKit =
    !!args.landlord.email &&
    live.length > 0 &&
    (daysSinceShareKit === null || daysSinceShareKit >= SHARE_KIT_COOLDOWN_DAYS)

  // Staleness is about having stopped, so it needs a start: a landlord nobody
  // has ever pushed for is a gap, which is a stronger and differently-worded
  // problem than one who has gone quiet.
  const isStale =
    live.length > 0 && daysSinceLastPush !== null && daysSinceLastPush > REACH_STALE_DAYS

  const channels = [...new Set(args.campaigns.map(c => c.channel))].sort()

  return {
    landlordId: args.landlord.id,
    name: args.landlord.full_name || args.landlord.email || 'Unnamed landlord',
    email: args.landlord.email,
    planActive: args.landlord.plan_active,

    liveListings: live.length,
    undistributed: undistributed.length,
    undistributedNames: undistributed.map(l => l.name),
    channels,
    campaigns: args.campaigns.length,
    daysSinceLastPush,
    isStale,

    views: views.length,
    visitors,
    leads: leads.length,

    daysSinceShareKit,
    canSendShareKit,

    headline: headlineFor({
      liveListings: live.length,
      undistributed: undistributed.length,
      undistributedNames: undistributed.map(l => l.name),
      daysSinceLastPush,
      isStale,
      views: views.length,
      leads: leads.length,
      channels,
    }),
    priority: priorityFor({
      liveListings: live.length,
      undistributed: undistributed.length,
      isStale,
      daysSinceLastPush,
      views: views.length,
    }),
  }
}

/**
 * The sentence on the row.
 *
 * Ordered by what an admin should do about it, and it names listings rather
 * than counts where it can — "The Del Rio has never been distributed" sends
 * someone to a page, "1 gap" does not.
 */
function headlineFor(r: {
  liveListings: number
  undistributed: number
  undistributedNames: string[]
  daysSinceLastPush: number | null
  isStale: boolean
  views: number
  leads: number
  channels: string[]
}): string {
  if (r.liveListings === 0) {
    return 'No live listings to promote — nothing to distribute until one is published.'
  }
  if (r.undistributed === r.liveListings) {
    const names = r.undistributedNames.slice(0, 2).join(', ')
    const rest = r.undistributedNames.length > 2 ? ` and ${r.undistributedNames.length - 2} more` : ''
    return r.liveListings === 1
      ? `${names} has never been distributed anywhere.`
      : `${r.liveListings} live listings, never distributed anywhere — ${names}${rest}.`
  }
  if (r.undistributed > 0) {
    const names = r.undistributedNames.slice(0, 2).join(', ')
    return `${r.undistributed} of ${r.liveListings} live listings never distributed — ${names}.`
  }
  if (r.isStale) {
    return `Covered on ${r.channels.length} channel${r.channels.length === 1 ? '' : 's'}, but nothing new in ${r.daysSinceLastPush} days.`
  }
  if (r.views === 0) {
    return `Distributed ${r.daysSinceLastPush === 0 ? 'today' : `${r.daysSinceLastPush}d ago`}, but no tracked visits yet — the channel may be wrong, not the listing.`
  }
  return `Covered — last push ${r.daysSinceLastPush === 0 ? 'today' : `${r.daysSinceLastPush}d ago`}, ${r.views} tracked visit${r.views === 1 ? '' : 's'}, ${r.leads} lead${r.leads === 1 ? '' : 's'}.`
}

/**
 * Ranking.
 *
 * A never-distributed live listing outranks everything, because it is the only
 * state on this page where the work has simply not been done. Staleness comes
 * next, then distributed-but-silent, then everything that is fine. A landlord
 * with nothing live scores zero: there is no reach work to do for them.
 */
function priorityFor(r: {
  liveListings: number
  undistributed: number
  isStale: boolean
  daysSinceLastPush: number | null
  views: number
}): number {
  if (r.liveListings === 0) return 0
  let score = 0
  if (r.undistributed > 0) score += 1000 + Math.min(r.undistributed, 20) * 10
  if (r.isStale) score += 400 + Math.min(r.daysSinceLastPush ?? 0, 180)
  if (r.undistributed === 0 && !r.isStale && r.views === 0) score += 200
  return score
}

/**
 * The board: one row per landlord, worst first.
 *
 * Grouping happens here so every caller gets the same scoping. Listings,
 * campaigns and sends arrive flat with a `landlord_id`, exactly as the queries
 * return them.
 */
export function reachBoard(args: {
  landlords: ReachLandlord[]
  listings: Array<ReachListing & { landlord_id: string }>
  campaigns: Array<ReachCampaign & { landlord_id: string | null }>
  views: ReachView[]
  leads: ReachLead[]
  shareSends: Array<ReachShareSend & { landlord_id: string }>
  today: string
}): LandlordReach[] {
  const by = <T,>(rows: T[], key: (row: T) => string | null) => {
    const map = new Map<string, T[]>()
    for (const row of rows) {
      const k = key(row)
      if (!k) continue
      const list = map.get(k)
      if (list) list.push(row)
      else map.set(k, [row])
    }
    return map
  }

  const listingsBy = by(args.listings, l => l.landlord_id)
  const campaignsBy = by(args.campaigns, c => c.landlord_id)
  const sendsBy = by(args.shareSends, s => s.landlord_id)

  const rows = args.landlords.map(landlord => {
    const listings = listingsBy.get(landlord.id) ?? []
    const slugs = new Set(listings.map(l => l.slug.toLowerCase()))
    return landlordReach({
      landlord,
      listings,
      campaigns: campaignsBy.get(landlord.id) ?? [],
      // Views and leads are pre-filtered to this landlord's slugs here so the
      // single-landlord function never has to scan the whole platform's traffic.
      views: args.views.filter(v => v.property_slug && slugs.has(v.property_slug.toLowerCase())),
      leads: args.leads.filter(l => l.property && slugs.has(l.property.toLowerCase())),
      shareSends: sendsBy.get(landlord.id) ?? [],
      today: args.today,
    })
  })

  return rows.sort((a, b) =>
    b.priority - a.priority ||
    b.undistributed - a.undistributed ||
    b.liveListings - a.liveListings ||
    a.name.localeCompare(b.name),
  )
}
