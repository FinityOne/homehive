/**
 * What goes on paper, and what may be said on it.
 *
 * `/admin/promo` makes a screen artefact: an image sized for a Facebook group.
 * This module makes the physical ones — the flyer with tear-off tabs that goes
 * on the board outside the MU, the half-sheet handed out at an off-campus
 * housing fair, the table tent on a leasing-office counter, the one-pager an
 * admin leaves with a landlord who has not signed up yet.
 *
 * ── The rule this file inherits ───────────────────────────────────────────────
 *
 * Nothing is invented. It is the same discipline as `src/lib/promoPoster.ts`
 * and for a sharper reason: a poster in a group can be edited or deleted within
 * the hour, and two hundred printed flyers cannot. Rent, distance, bed and bath
 * counts, rooms open, utilities and move-in dates are printed only when the
 * listing row actually carries them, and omitted — never estimated, never
 * rounded, never softened into "from $X" — when it does not.
 *
 * Two traps specifically, both of which `verify:growth` asserts:
 *
 *   • `asu_distance = 0` is an *unset* distance, not a house on campus. A flyer
 *     that says "0.0 miles to ASU" is a lie printed two hundred times.
 *   • Scarcity language comes only from `properties.available`, and only for
 *     by-room listings, where that column means "rooms still open". Nothing
 *     here ever says "going fast" on its own authority.
 *
 * ── Why print CSS rather than a canvas ───────────────────────────────────────
 *
 * The poster generator draws to a canvas because its output is a PNG for an
 * upload box. These are going through a printer, where a canvas is the wrong
 * tool: it bakes in a resolution, renders type with no hinting, and cannot
 * hold a crop mark or a cut line. The materials below are laid out in HTML at
 * real paper dimensions and printed by the browser, so the QR code stays
 * vector-sharp at any printer DPI and the tear-off tabs line up with scissors.
 */

import { PLANS, PLAN_ORDER, UNLIMITED_PROPERTIES, formatMonthly } from './landlordPlans'

// ─── MATERIALS ────────────────────────────────────────────────────────────────

export type Paper = 'letter-portrait' | 'letter-landscape' | 'half-letter'

export type Material = {
  id: string
  label: string
  paper: Paper
  /** How many of this material print on one sheet. */
  perSheet: number
  /** Tear-off strips along the bottom. 0 for materials without them. */
  tearOffs: number
  /** False for materials about HomeHive itself rather than one listing. */
  needsListing: boolean
  /** Where this is meant to physically end up. */
  blurb: string
  /** The channel these are tagged as, so the print run is measurable. */
  channel: string
}

export const MATERIALS: readonly Material[] = [
  {
    id: 'flyer', label: 'Campus flyer', paper: 'letter-portrait', perSheet: 1,
    tearOffs: 8, needsListing: true, channel: 'flyer',
    blurb: 'Full page with eight tear-off tabs. Noticeboards, laundry rooms, dorm lobbies.',
  },
  {
    id: 'half-sheet', label: 'Half-sheet handout', paper: 'half-letter', perSheet: 2,
    tearOffs: 0, needsListing: true, channel: 'flyer',
    blurb: 'Two to a page, cut once. For handing to people rather than pinning up.',
  },
  {
    id: 'table-tent', label: 'Table tent', paper: 'letter-portrait', perSheet: 1,
    tearOffs: 0, needsListing: true, channel: 'table_tent',
    blurb: 'Folds into a standing triangle. Housing fair tables, counters, orientation desks.',
  },
  {
    id: 'qr-cards', label: 'QR card sheet', paper: 'letter-portrait', perSheet: 8,
    tearOffs: 0, needsListing: false, channel: 'table_tent',
    blurb: 'Eight business-card QRs to a page. The thing you hand someone who asks.',
  },
  {
    id: 'landlord-pitch', label: 'Landlord one-pager', paper: 'letter-portrait', perSheet: 1,
    tearOffs: 0, needsListing: false, channel: 'partner',
    blurb: 'What HomeHive does for an owner, and what it costs. To leave behind after a conversation.',
  },
] as const

export function materialById(id: string): Material {
  const found = MATERIALS.find(m => m.id === id)
  if (!found) throw new Error(`unknown material: ${id}`)
  return found
}

export function tearOffCount(materialId: string): number {
  return materialById(materialId).tearOffs
}

// ─── LISTING FACTS ────────────────────────────────────────────────────────────

/**
 * The listing columns a material may speak from. Anything not in this shape
 * cannot reach a printed page, which is the point of naming it.
 */
export type KitListing = {
  name: string
  slug: string
  price: number | null
  beds: number | null
  baths: number | null
  asu_distance: number | null
  rental_mode: string | null
  available: number | null
  utilities_included: boolean | null
  available_from: string | null
}

const isByRoom = (l: KitListing) => l.rental_mode === 'by_room'

/** Miles to campus, or null when the column is unset — and 0 is unset. */
export function milesToCampus(l: KitListing): number | null {
  const d = l.asu_distance
  if (d === null || d === undefined || d <= 0) return null
  return d
}

export function formatMiles(miles: number): string {
  return miles < 1 ? `${Math.round(miles * 10) / 10} mi` : `${miles % 1 === 0 ? miles : miles.toFixed(1)} mi`
}

export function formatRent(l: KitListing): string | null {
  if (!l.price) return null
  return `$${l.price.toLocaleString('en-US')}${isByRoom(l) ? '/mo per room' : '/mo'}`
}

/**
 * The short detail line every material shares, as a list of already-true
 * fragments. The caller joins them; what matters here is that a fragment only
 * exists when its column does.
 */
export function factLine(l: KitListing, today?: string): string[] {
  const miles = milesToCampus(l)
  const rent = formatRent(l)
  const facts: string[] = []
  if (rent) facts.push(rent)
  if (miles !== null) facts.push(`${formatMiles(miles)} to ASU`)
  if (l.beds) facts.push(`${l.beds} bd${l.baths ? `/${l.baths} ba` : ''}`)
  if (isByRoom(l) && (l.available ?? 0) > 0) {
    facts.push(`${l.available} room${l.available === 1 ? '' : 's'} open`)
  }
  if (l.utilities_included) facts.push('utilities included')
  const moveIn = moveInLine(l, today)
  if (moveIn) facts.push(moveIn)
  return facts
}

/**
 * The move-in line, and only when the date is in the future.
 *
 * A flyer that advertises an August move-in in October is a flyer advertising
 * something that already happened.
 */
export function moveInLine(l: KitListing, today?: string): string | null {
  if (!l.available_from) return null
  const day = today ?? new Date().toISOString().slice(0, 10)
  if (l.available_from <= day) return null
  const d = new Date(`${l.available_from}T12:00:00Z`)
  return `available ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`
}

// ─── COPY BLOCKS ──────────────────────────────────────────────────────────────

export type CopyBlock = {
  id: string
  label: string
  /** Where this is meant to be pasted. */
  blurb: string
  text: string
}

/**
 * Paste-ready text for the channels that are typed rather than printed.
 *
 * Four blocks because four different lengths get used: a group post, a one-line
 * DM, an email a partner can forward, and a text message. They are generated
 * from the same facts as the printed materials so the flyer on the wall and the
 * message in the group cannot disagree about the rent.
 *
 * No greeting-shuffling here, unlike the Facebook poster: these are sent to one
 * person or one partner at a time, where repetition is not the tell it is in a
 * group feed, and an admin editing before sending is expected.
 */
export function buildCopyBlocks(args: {
  listing: KitListing
  /** The tracked link. Printed verbatim — never shortened in the copy. */
  url: string
  today?: string
}): CopyBlock[] {
  const l = args.listing
  const facts = factLine(l, args.today)
  const detail = facts.join(' · ')
  const rent = formatRent(l)
  const miles = milesToCampus(l)

  const groupLines = [
    `${l.name} — open now on HomeHive`,
    detail ? detail : null,
    '',
    args.url,
    '',
    'Tour requests and questions go through the listing page. No application fee to ask.',
  ].filter(v => v !== null)

  const dm = [
    `Saw you're looking near campus — ${l.name}`,
    detail ? ` (${detail})` : '',
    ` is on HomeHive: ${args.url}`,
  ].join('')

  const emailLines = [
    `Subject: Student housing near ASU — ${l.name}`,
    '',
    'Hi,',
    '',
    `We have ${l.name} open on HomeHive${rent ? ` at ${rent}` : ''}${
      miles !== null ? `, ${formatMiles(miles)} from campus` : ''
    }.`,
    detail ? `Details: ${detail}.` : null,
    '',
    `Listing and tour requests: ${args.url}`,
    '',
    'Happy to be forwarded to anyone still looking.',
    '',
    'HomeHive · hello@homehive.live',
  ].filter(v => v !== null)

  const sms = [
    `${l.name}${rent ? ` — ${rent}` : ''}${miles !== null ? `, ${formatMiles(miles)} to ASU` : ''}`,
    args.url,
  ].join(' · ')

  return [
    { id: 'group-post', label: 'Group post', blurb: 'Facebook housing and sublease groups, Discord servers, GroupMe.', text: groupLines.join('\n') },
    { id: 'dm', label: 'Direct message', blurb: 'A reply to someone who posted that they are looking.', text: dm },
    { id: 'email', label: 'Partner email', blurb: 'A club, department or off-campus housing office that will forward it.', text: emailLines.join('\n') },
    { id: 'sms', label: 'Text message', blurb: 'Short enough to send without being a wall of text.', text: sms },
  ]
}

// ─── THE LANDLORD PITCH ───────────────────────────────────────────────────────

export type PitchPoint = { title: string; body: string }

/**
 * The one-pager's claims.
 *
 * Every line here is either a description of software that exists in this
 * repository or brand voice. There is no survey, no ranking, no "landlords save
 * X hours", and no figure that a reader could ask us to source and we could
 * not. Prices are not written here at all — `src/lib/landlordPlans.ts` is the
 * one price list in the app, and the page interpolates from it.
 */
export const PITCH_POINTS: readonly PitchPoint[] = [
  {
    title: 'Students find you where they already look',
    body: 'Your listing goes on HomeHive and into the ASU housing groups, campus boards and search results students are already using — not behind a login.',
  },
  {
    title: 'Leads arrive with context',
    body: 'Every enquiry carries where it came from, what the student asked about and what they have already seen, so you are not starting from "hi, is this available".',
  },
  {
    title: 'Tours, screening and leases in one place',
    body: 'Share your calendar and let students book. Run background checks on applicants and co-signers. Send a lease, collect signatures, and renew without rebuilding anything.',
  },
  {
    title: 'Rent collected online, with the arithmetic done',
    body: 'Card or bank transfer, split per roommate, utilities and late fees applied by rule rather than by memory. You see what is paid, what is short and what is coming.',
  },
  {
    title: 'You keep the relationship',
    body: 'Your tenants pay you, your property stays yours, and you can take your listing down whenever you want.',
  },
] as const

/**
 * The pitch's pricing line.
 *
 * Read from `landlordPlans.ts` rather than written out here. That file is the
 * one price list in the app and `npm run verify:pricing` guards it; a number
 * typed into a printed one-pager is a number that goes out of date silently and
 * then gets quoted back to us by a landlord holding the paper.
 */
export function pitchPricingLine(): string {
  const cheapest = PLAN_ORDER.map(t => PLANS[t]).sort((a, b) => a.priceCents - b.priceCents)[0]
  const limit = cheapest.propertyLimit
  const scope = limit >= UNLIMITED_PROPERTIES
    ? 'any number of properties'
    : `${limit} ${limit === 1 ? 'property' : 'properties'}`
  return (
    `Building your listing is free. Publishing starts at ${formatMonthly(cheapest.priceCents)} ` +
    `on ${cheapest.name}, for ${scope}.`
  )
}
