/**
 * The landlord's own marketing: what they may send out, and what came back.
 *
 * A listing on HomeHive publishes for free. That makes the tools that get it
 * *seen* the difference between a free listing and a free listing nobody opens,
 * which is why everything described in this file sits on the free side of
 * `landlordAccess.ts` — the paid line stays where it was, at the leads the
 * traffic produces.
 *
 * Two surfaces read from here:
 *
 *   • **Share pack** (`/landlord/promote`) — paste-ready copy and printable
 *     paper for one listing, every piece of it carrying a tracked short link.
 *   • **Share links** (`/landlord/promote/links`) — the links they have minted
 *     and how many people each one actually brought.
 *
 * ── What this module will not do ─────────────────────────────────────────────
 *
 * It inherits the discipline of `distributionKits.ts` wholesale, because the
 * output ends up on paper and in group chats where it cannot be edited after
 * the fact. Every fact comes from the listing row or is omitted: no rounding,
 * no "from $X", no estimated distance, and no scarcity language the row does
 * not support. `milesToCampus` is reused rather than re-derived specifically so
 * that `asu_distance = 0` keeps meaning *unknown* rather than "on campus".
 *
 * It also reports **arrivals, never leads**. Leads are the paid product, and a
 * free page quoting a lead count would be both a leak and a tease. The honest
 * free answer is how many people the link brought, which is exactly the
 * question "did posting in that group do anything" is asking.
 */

import { CHANNELS, type Channel, normaliseUtm, campaignSlug } from './growthLinks'
import {
  MATERIALS, type Material, type KitListing,
  factLine, formatRent, milesToCampus, formatMiles,
} from './distributionKits'

// ─── WHAT A LANDLORD MAY USE ──────────────────────────────────────────────────

/**
 * The channels offered to a landlord, as an explicit allow-list.
 *
 * Narrower than `CHANNELS` for one reason per omission, not for tidiness:
 *
 *   • `email` is *our* newsletter — a send from the platform. A landlord
 *     emailing their own contacts is the `partner` channel, below.
 *   • `tear_off` is not a channel a landlord picks; it is part of the flyer,
 *     and the flyer's tabs carry the flyer's own code so a reprint does not
 *     split the credit across two rows.
 *
 * Order is the order the picker shows, least effort first — a group post takes
 * a minute, paper takes an afternoon.
 */
export const LANDLORD_CHANNEL_IDS = [
  'facebook_group',
  'instagram',
  'tiktok',
  'partner',
  'flyer',
  'table_tent',
] as const

export type LandlordChannelId = typeof LANDLORD_CHANNEL_IDS[number]

export const isLandlordChannel = (id: unknown): id is LandlordChannelId =>
  typeof id === 'string' && (LANDLORD_CHANNEL_IDS as readonly string[]).includes(id)

/** The channel definitions, in picker order. */
export const LANDLORD_CHANNELS: readonly Channel[] = LANDLORD_CHANNEL_IDS.map(id => {
  const found = CHANNELS.find(c => c.id === id)
  // A channel renamed out of growthLinks.ts has to fail loudly at import time
  // rather than quietly shrink the picker to five options nobody notices.
  if (!found) throw new Error(`landlordPromote: unknown channel ${id}`)
  return found
})

/**
 * How each channel reads to the landlord, rather than to an admin.
 *
 * `Channel.blurb` is written for someone running platform outreach ("ASU
 * housing and sublease groups. Same tags as the Social Promo poster."). The
 * landlord needs to know where to put the thing and why it works, so the copy
 * is re-written here instead of leaking internal vocabulary into their portal.
 */
export const CHANNEL_GUIDANCE: Record<LandlordChannelId, string> = {
  facebook_group:
    'The ASU housing, sublease and class-year groups. Post it yourself — the groups that remove '
    + 'agent spam keep posts from an owner with a real address.',
  instagram:
    'Your bio link, or a story with the link sticker. Lands best the week new photos go up.',
  tiktok:
    'A walkthrough video with the link pinned in the first comment and in your bio.',
  partner:
    'Anyone who will forward it: current tenants, a department, a club, a Greek chapter, '
    + 'an off-campus housing office.',
  flyer:
    'Paper on a board — laundry rooms, dorm lobbies, the MU, coffee shops near campus. '
    + 'The tear-off tabs are the part that goes home with someone.',
  table_tent:
    'A standing card for a counter or a housing-fair table. Folds from one sheet.',
}

/**
 * The printables a landlord gets.
 *
 * `qr-cards` and `landlord-pitch` are left out because they advertise HomeHive
 * rather than a listing: a landlord printing our sales one-pager is a landlord
 * doing our job instead of filling their house.
 */
export const LANDLORD_MATERIAL_IDS = ['flyer', 'half-sheet', 'table-tent'] as const

export type LandlordMaterialId = typeof LANDLORD_MATERIAL_IDS[number]

export const isLandlordMaterial = (id: unknown): id is LandlordMaterialId =>
  typeof id === 'string' && (LANDLORD_MATERIAL_IDS as readonly string[]).includes(id)

export const LANDLORD_MATERIALS: readonly Material[] = LANDLORD_MATERIAL_IDS.map(id => {
  const found = MATERIALS.find(m => m.id === id)
  if (!found) throw new Error(`landlordPromote: unknown material ${id}`)
  // Every landlord material is about one listing. A printable that is not would
  // have nothing to put on it here.
  if (!found.needsListing) throw new Error(`landlordPromote: material ${id} is not about a listing`)
  return found
})

// ─── NAMING A CAMPAIGN ────────────────────────────────────────────────────────

/**
 * The label a landlord's campaign carries.
 *
 * Generated rather than typed. An admin naming a campaign is choosing how a
 * dashboard will group a print run; a landlord posting in a Facebook group has
 * no reason to name anything, and a free-text field there buys a mandatory
 * decision in exchange for nothing. The channel and the listing are the whole
 * identity of the thing.
 */
export function promoteLabel(args: { listingName: string; channel: Channel }): string {
  return `${args.listingName} · ${args.channel.label}`
}

/**
 * The UTM campaign value, which is also the reuse key.
 *
 * Month-grained, exactly as `campaignSlug` is for admin campaigns: the same
 * landlord posting in the same group again next semester is a second run worth
 * comparing, and the same landlord posting twice in one month is one run whose
 * credit must not be split in half.
 *
 * Prefixed `owner-` so an admin reading `/admin/marketing` can tell a
 * landlord's own push from ours without joining back to the campaign row.
 */
export function promoteCampaignTag(args: {
  listingSlug: string
  channel: LandlordChannelId
  today?: string
}): string {
  return campaignSlug({
    label: `owner-${normaliseUtm(args.listingSlug)}`,
    channel: args.channel,
    today: args.today,
  })
}

// ─── WHAT CAME BACK ───────────────────────────────────────────────────────────

/** One minted link, with the arrivals measured against it. */
export type PromoteLink = {
  id: string
  channel: string
  label: string
  shortUrl: string
  targetUrl: string
  createdAt: string
  isArchived: boolean
  /** Page views carrying this campaign's tag, inside the window. */
  views: number
  /** Distinct sessions over the WHOLE window — never a sum of daily uniques. */
  visitors: number
  /** Most recent arrival, or null when nobody has opened it yet. */
  lastTouch: string | null
}

export type ChannelTotal = {
  channel: string
  label: string
  links: number
  views: number
  visitors: number
  lastTouch: string | null
}

/**
 * Arrivals per channel, so "is posting in the groups doing anything" has a
 * one-line answer.
 *
 * Visitors are summed across a channel's links rather than de-duplicated
 * across them, and that is a real limit worth stating: a student who scanned
 * the flyer and later tapped the Instagram link counts once in each channel.
 * De-duplicating would need the session ids here, and the number being read is
 * "how many arrivals did each channel send me", for which per-link sessions is
 * the right unit. Within one link the count is whole-window distinct, which is
 * the trap that actually bites.
 */
export function channelTotals(links: PromoteLink[]): ChannelTotal[] {
  const by = new Map<string, ChannelTotal>()
  for (const l of links) {
    const channel = LANDLORD_CHANNELS.find(c => c.id === l.channel)
    const row = by.get(l.channel) ?? {
      channel: l.channel,
      label: channel?.label ?? l.channel,
      links: 0, views: 0, visitors: 0, lastTouch: null,
    }
    row.links += 1
    row.views += l.views
    row.visitors += l.visitors
    if (l.lastTouch && (!row.lastTouch || l.lastTouch > row.lastTouch)) row.lastTouch = l.lastTouch
    by.set(l.channel, row)
  }
  return [...by.values()].sort((a, b) => b.visitors - a.visitors || b.views - a.views)
}

/**
 * The one thing to say above the table.
 *
 * Deliberately refuses to advise off a single visitor. "Instagram is your best
 * channel" on the strength of one arrival is the kind of confident nonsense
 * that teaches a landlord to ignore the whole page; with nothing to compare,
 * the honest sentence is that there is nothing to compare yet. The threshold is
 * a floor on *arrivals across all channels*, not per channel, because the
 * comparison is the claim that needs the evidence.
 */
export const VERDICT_MIN_VISITORS = 10

export type PromoteVerdict = {
  tone: 'empty' | 'early' | 'read'
  headline: string
  detail: string
}

export function promoteVerdict(args: {
  links: PromoteLink[]
  windowDays: number
}): PromoteVerdict {
  const live = args.links.filter(l => !l.isArchived)
  if (!live.length) {
    return {
      tone: 'empty',
      headline: 'No share links yet',
      detail:
        'Make one per place you post. The link is what tells you which post actually sent people — '
        + 'without it every arrival reads as "direct", which is the same as knowing nothing.',
    }
  }

  const totals = channelTotals(live)
  const visitors = totals.reduce((n, t) => n + t.visitors, 0)
  if (visitors < VERDICT_MIN_VISITORS) {
    return {
      tone: 'early',
      headline: visitors === 0
        ? 'Nobody has opened your links yet'
        : `${visitors} ${visitors === 1 ? 'person has' : 'people have'} arrived so far`,
      detail:
        'Too few to compare channels — keep posting and check back. '
        + `At ${VERDICT_MIN_VISITORS} arrivals this line names the channel that is working.`,
    }
  }

  const top = totals[0]
  const rest = totals.slice(1).reduce((n, t) => n + t.visitors, 0)
  return {
    tone: 'read',
    headline: `${top.label} is bringing the most people`,
    detail:
      `${top.visitors} of ${visitors} arrivals in the last ${args.windowDays} days came through `
      + `${top.label}${rest === 0 ? ', and nothing else has brought anybody yet' : ''}. `
      + 'Do more of that before adding another channel.',
  }
}

// ─── PASTE-READY COPY ─────────────────────────────────────────────────────────

export type LandlordCopyBlock = {
  id: string
  label: string
  /** Where this is meant to be pasted. */
  blurb: string
  text: string
}

/**
 * The same facts as the paper, in the landlord's own voice.
 *
 * `distributionKits.buildCopyBlocks` exists and is not reused verbatim because
 * it speaks as HomeHive — "we have X open", signed off with our address. A
 * landlord pasting that into a Facebook group is posting a message that reads
 * like a platform advert, which is precisely what those groups delete. These
 * are first person with no sign-off, so what goes out is a person with a house
 * rather than a brand with inventory.
 *
 * The fact fragments come from `factLine`, so a flyer and a group post can
 * never disagree about the rent, and neither can say anything the row does not.
 */
export function buildLandlordCopy(args: {
  listing: KitListing
  /** The tracked link. Pasted verbatim, never shortened inside the text. */
  url: string
  today?: string
}): LandlordCopyBlock[] {
  const l = args.listing
  const facts = factLine(l, args.today)
  const detail = facts.join(' · ')
  const rent = formatRent(l)
  const miles = milesToCampus(l)
  const near = miles !== null ? `${formatMiles(miles)} from campus` : 'near campus'

  const group = [
    `${l.name} — available for students`,
    detail || null,
    '',
    `Full photos, floor plan and tour booking: ${args.url}`,
    '',
    'I own it and answer the messages myself. No fee to ask a question.',
  ].filter(v => v !== null).join('\n')

  const dm = [
    `Hi — saw you're looking for a place near ASU. I have ${l.name}`,
    detail ? ` (${detail})` : '',
    `, ${near}. Photos and tour booking here: ${args.url}`,
  ].join('')

  const forward = [
    `Subject: Student housing ${near} — ${l.name}`,
    '',
    'Hi,',
    '',
    `I have ${l.name} open to students${rent ? ` at ${rent}` : ''}, ${near}.`,
    detail ? `Details: ${detail}.` : null,
    '',
    `Photos, floor plan and tour booking: ${args.url}`,
    '',
    'Please pass this on to anyone still looking — happy to answer questions directly.',
  ].filter(v => v !== null).join('\n')

  const sms = [
    `${l.name}${rent ? ` — ${rent}` : ''}, ${near}`,
    args.url,
  ].join(' · ')

  return [
    { id: 'group-post', label: 'Group post', blurb: 'ASU housing and sublease groups, Discord, GroupMe.', text: group },
    { id: 'dm', label: 'Reply to someone looking', blurb: 'A direct reply to a student who posted that they need a place.', text: dm },
    { id: 'forward', label: 'Email to forward', blurb: 'Current tenants, a department, a club, an off-campus housing office.', text: forward },
    { id: 'sms', label: 'Text message', blurb: 'Short enough to send without being a wall of text.', text: sms },
  ]
}
