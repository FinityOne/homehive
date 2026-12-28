/**
 * The three emails Featured Boost sends.
 *
 *   1. `renderBoostOfferEmail`    → the landlord, selling the thing.
 *   2. `renderBoostReceiptEmail`  → the landlord, the moment the card clears.
 *   3. `renderSpotlightEmail`     → the students, once an admin approves it.
 *
 * ── The rule every one of them obeys ──────────────────────────────────────
 *
 * Nothing in here invents a number. Every figure is either counted from our own
 * data (`getPlatformStats`, the listing row itself) or is the one audited
 * constant in `featuredBoost.ts` — and any line whose figure is missing or zero
 * is **dropped**, not shown as a zero and not padded with an adjective. A
 * landlord deciding whether to spend money is owed the real demand, and "reach
 * thousands of students!" is both unfalsifiable and the sentence that makes a
 * careful person close the tab. This is the same discipline as
 * `landlordActivationEmails.ts`, for the same reason.
 *
 * Two claims get special care because they are the ones the pitch leans on:
 *
 *   • **Group reach.** Only ever `groupReachLine()`, which describes the size
 *     of the groups we post in. We never promise an audience we cannot count.
 *   • **Verification.** The spotlight email calls a listing "HomeHive
 *     verified", and that word is doing work — it means an admin read this
 *     listing before the email went out, which is literally true because an
 *     admin approving it in the queue is the only way the email exists. It is
 *     not a claim about inspecting the building, and the footer says so.
 */
import {
  emailShell,
  emailButton,
  emailChecklist,
  emailStatRow,
  esc,
} from '@/lib/emailShell'
import { formatCount, formatFloor, type PlatformStats } from '@/lib/platformStats'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'
import {
  BOOST_DAYS,
  BOOST_FEE_CENTS,
  BOOST_OFFER_CATEGORY,
  BOOST_SPOTLIGHT_CATEGORY,
  formatBoostPrice,
  groupReachLine,
} from '@/lib/featuredBoost'

/** Replies come to a person. Every one of these invites one. */
export const BOOST_SENDER = {
  from: 'HomeHive <hello@homehive.live>',
  replyTo: 'hello@homehive.live',
} as const

/** The listing facts these templates are allowed to state. All from the row. */
export type BoostListing = {
  name: string
  slug: string
  address: string | null
  price: number | null
  beds: number | null
  baths: number | null
  available: number | null
  asuDistance: number | null
  availableFrom: string | null
  imageUrl: string | null
}

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

/** "$950/mo · 4 bed · 2 bath · 1.2 mi from ASU" — only the facts we hold. */
export function listingFactLine(l: BoostListing): string {
  const parts: string[] = []
  if (l.price) parts.push(`${money(l.price)}/mo`)
  if (l.beds) parts.push(`${l.beds} bed`)
  if (l.baths) parts.push(`${l.baths} bath`)
  if (l.asuDistance != null) parts.push(`${l.asuDistance} mi from ASU`)
  return parts.join(' · ')
}

/** "Available from 1 Aug" or nothing. */
function availabilityLine(l: BoostListing): string {
  if (!l.availableFrom) return ''
  const d = new Date(`${l.availableFrom}T12:00:00`)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
}

const P = (html: string, extra = '') =>
  `<p style="font-size:13.5px;color:#4a4a4a;line-height:1.7;margin:0 0 16px;${extra}">${html}</p>`

const H = (text: string) =>
  `<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#8C1D40;margin:0 0 10px;">${esc(text)}</div>`

/** The unsubscribe footer. Non-negotiable on anything non-transactional. */
function unsubFooter(site: string, email: string, category: string, what: string): string {
  const url = unsubscribeUrl(site, email, category)
  return (
    `<p style="margin:20px 0 0;font-size:11.5px;color:#9b9b9b;line-height:1.6;border-top:1px solid #f1ede6;padding-top:14px;">` +
    `${esc(what)} <a href="${url}" style="color:#8C1D40;">Unsubscribe from these</a> and it stops — ` +
    `it never affects anything about your account, your listings or your rent.` +
    `</p>`
  )
}

// ─── 1. THE OFFER ────────────────────────────────────────────────────────────

export type OfferEmailOpts = {
  to: string
  firstName: string
  /** The listing the pitch is built around — theirs, live, most recent. */
  listing: BoostListing
  /** How many other live listings they have, so the copy can say "any of them". */
  otherListings: number
  site: string
  stats: PlatformStats
  /**
   * How long ago they put this listing up, in whole days.
   *
   * Only one sentence depends on it, and that sentence is the first one in the
   * email: "you listed this recently" is a good opener for somebody who did,
   * and a small lie to somebody who listed in August. A reader who catches the
   * opening line being wrong about their own listing has no reason to believe
   * the figures further down — which is the whole asset this email spends.
   *
   * Null when we cannot tell, which takes the wording that is true either way.
   */
  listedDaysAgo?: number | null
}

/** Past this, "recently" is not a word we may use about their listing. */
const RECENT_DAYS = 30

/**
 * The email that sells a boost to somebody who listed in the last month.
 *
 * It is built around **one of their listings by name**, not around the product.
 * A landlord who has just put a house on a new platform does not want to read
 * about a promotion tier; they want to know whether anybody has seen their
 * house. So the email answers that first, with the real number, and the offer
 * is what follows from it.
 *
 * The price paragraph is the one most likely to be cut by somebody later, and
 * it should not be: a $4.99 price tag reads as a trick unless you say why it is
 * $4.99, and the honest reason — most people listing here are students
 * subleasing a room, and the fee is most of the price — is more persuasive than
 * any discount framing.
 */
export function renderBoostOfferEmail(o: OfferEmailOpts): { subject: string; html: string } {
  const { listing, stats } = o
  const facts = listingFactLine(listing)
  const listingUrl = `${o.site}/homes/${listing.slug}`
  const buyUrl = `${o.site}/landlord/boost?listing=${encodeURIComponent(listing.slug)}&utm_source=email&utm_medium=offer&utm_campaign=featured_boost`

  const subject = `Put ${listing.name} on the HomeHive home page for ${formatBoostPrice()}`

  // Counted, never written. A missing figure drops its cell rather than
  // rendering a zero.
  const cells: Array<[string, string]> = []
  if (stats.topListingLeads) cells.push(['Inquiries one HomeHive listing has taken', formatCount(stats.topListingLeads)])
  if (stats.distinctRenters) cells.push(['ASU & Tempe renters who have inquired', formatFloor(stats.distinctRenters)])
  if (stats.siteVisits) cells.push(['Listing views so far', formatFloor(stats.siteVisits)])

  // The opener is the one line that has to be true about *them*, not about the
  // product. A landlord who listed in August must not be told they listed
  // recently — see `listedDaysAgo`.
  const isRecent = o.listedDaysAgo != null && o.listedDaysAgo <= RECENT_DAYS
  const opener = isRecent
    ? `you listed <strong>${esc(listing.name)}</strong> on HomeHive recently, and it is live and open to students right now.`
    : `your listing <strong>${esc(listing.name)}</strong> is live on HomeHive and open to students right now.`

  // And the paragraph under it leans on newness, which is only the right
  // diagnosis for a new listing. For a listing that has been up for months the
  // honest framing is the opposite: it is not new, and it is still sitting
  // there, which is a better reason to act rather than a worse one.
  const diagnosis = isRecent
    ? `Being live is the first half. The second half is being <em>found</em>, and that is the part a new listing struggles with: students who open HomeHive see the home page first, and the home page shows featured places.`
    : `Being live is the first half. The second half is being <em>found</em> — and a listing that has been up a while is the one that most needs it, because students who open HomeHive see the home page first, and the home page shows featured places.`

  const body =
    H('Featured Boost') +
    P(`Hi ${esc(o.firstName)} — ${opener}${facts ? ` ${esc(facts)}.` : ''}`) +
    P(diagnosis) +
    (cells.length ? emailStatRow(cells) : '') +
    H(`What ${formatBoostPrice()} does`) +
    emailChecklist([
      `<strong>${esc(listing.name)} goes on the HomeHive home page</strong> for ${BOOST_DAYS} days — the shelf every student lands on first.`,
      `<strong>We email the students who told us what they are looking for.</strong> Not a list we bought: people who filled in a housing request or inquired about a place near campus.`,
      `<strong>We post it as an official HomeHive listing</strong> — pinned and featured — in ${esc(groupReachLine())}.`,
      `<strong>It goes out verified.</strong> A person here reads the listing before any of it is sent, and the post and the email say so.`,
    ], '#8C1D40') +
    H('Why it only costs five dollars') +
    P(
      `Because of who actually lists here. A lot of our landlords own one house near campus, and a lot of our listings are students subleasing the room they are moving out of. ` +
      `A promotion priced at $29 is a promotion a student does not buy — so we set it at the floor instead. ` +
      `Of the ${formatBoostPrice()}, about ${formatBoostPrice(BOOST_FEE_CENTS)} goes straight to the card processor. ` +
      `The rest keeps the home page shelf short enough to still be worth looking at. It is not where HomeHive makes its money, and we would rather your place got seen.`,
    ) +
    P(
      `One charge. Not a subscription, nothing to cancel, and it does not require a plan — ` +
      `your listing stays free either way.`,
      'background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:13px 15px;font-size:13px;',
    ) +
    `<div style="margin:24px 0 8px;">${emailButton({ label: `Feature ${listing.name.length > 22 ? 'this listing' : listing.name} — ${formatBoostPrice()}`, url: buyUrl })}</div>` +
    `<div style="margin:0 0 4px;">${emailButton({ label: 'See the listing as a student sees it', url: listingUrl, secondary: true })}</div>` +
    (o.otherListings > 0
      ? P(`You have ${o.otherListings} other live listing${o.otherListings === 1 ? '' : 's'} — you can pick any of them on the same page.`, 'margin-top:18px;')
      : '') +
    P(`If you would rather we just looked at the listing and told you what is holding it back, reply to this email and we will. That part is free and always has been.`) +
    unsubFooter(o.site, o.to, BOOST_OFFER_CATEGORY, 'You are getting this because you have a listing on HomeHive.')

  return {
    subject,
    html: emailShell({
      banner: 'Featured Boost',
      bannerSubject: listing.name,
      tone: 'action',
      hero: listing.imageUrl ?? undefined,
      heroAlt: `${listing.name} — ${facts}`,
      body,
    }),
  }
}

// ─── 2. THE RECEIPT ──────────────────────────────────────────────────────────

export type ReceiptEmailOpts = {
  to: string
  firstName: string
  listing: BoostListing
  site: string
  /** When the slot ends, as an ISO instant. */
  featuredUntil: string
  /** Students currently in the audience the spotlight email would reach. */
  audienceSize: number
}

/**
 * The thank-you, sent the moment the payment clears.
 *
 * Its real job is to set the sequence straight, because one of the three things
 * they bought is already done and two are not. A landlord who pays and then
 * sees nothing in their inbox about a group post for two days assumes they were
 * charged for nothing. So this email says plainly: the home page is live now —
 * go and look — and the email and the post go out after a person here has read
 * them, which is deliberate and is the reason the email is any good.
 *
 * It is transactional. There is no unsubscribe link: this is the receipt for a
 * payment they just made, and nobody may opt out of being told what they bought.
 */
export function renderBoostReceiptEmail(o: ReceiptEmailOpts): { subject: string; html: string } {
  const { listing } = o
  const facts = listingFactLine(listing)
  const until = new Date(o.featuredUntil).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
  })

  const subject = `${listing.name} is on the HomeHive home page`

  const body =
    H('Payment received') +
    P(`Thanks ${esc(o.firstName)} — <strong>${esc(listing.name)}</strong> is featured on the HomeHive home page as of right now, and stays there until <strong>${esc(until)}</strong>.`) +
    `<div style="margin:0 0 20px;">${emailButton({ label: 'See it on the home page', url: o.site })}</div>` +
    H('What happens next, in order') +
    emailChecklist([
      `<strong>Done — the home page.</strong> Your listing is on the shelf students land on first. Go and look; it is there.`,
      o.audienceSize > 0
        ? `<strong>Next — the student email.</strong> We write to the students who have told us what they are looking for near campus. ${formatCount(o.audienceSize)} of them are on that list today.`
        : `<strong>Next — the student email.</strong> We write to the students who have told us what they are looking for near campus.`,
      `<strong>Then — the group post.</strong> Pinned and featured as an official HomeHive listing in ${esc(groupReachLine())}.`,
    ], '#16a34a') +
    H('Why the email and the post take a day') +
    P(
      `Both of them go in front of real students, with your name and your address on them. So a person here reads yours before it leaves — checks the photos are the right way up, that the rent and the move-in date match what you have in the portal, and that it reads like somewhere you would want to live. ` +
      `That is the whole reason it works: students open mail from HomeHive because what we send them has been read first. Usually it goes out the same day, never later than two.`,
    ) +
    P(
      `<strong>Keep your listing accurate while it is up.</strong> If the rooms go, mark the listing rented in the portal — a featured place that is already let is the one thing that costs you a reply next time. ` +
      `And if anything changes before we send, reply to this email and we will hold it.`,
      'background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:13px 15px;font-size:13px;',
    ) +
    P(
      `Your receipt is on the card statement as HomeHive. If the email and the post have not happened within two days, reply here and we will either fix it or refund the ${formatBoostPrice()} — the home page slot is yours either way.`,
    )

  return {
    subject,
    html: emailShell({
      banner: 'Featured & live',
      bannerSubject: listing.name,
      tone: 'good',
      hero: listing.imageUrl ?? undefined,
      heroAlt: `${listing.name} — ${facts}`,
      body,
    }),
  }
}

// ─── 3. THE SPOTLIGHT ────────────────────────────────────────────────────────

export type SpotlightEmailOpts = {
  to: string
  firstName: string
  listing: BoostListing
  site: string
  /** The admin's replacement opening paragraph, or null for the generated one. */
  intro: string | null
  /** The admin's replacement subject, or null for the generated one. */
  subjectOverride?: string | null
}

/** The generated subject. The admin may replace it; this is what they start from. */
export function spotlightSubject(l: BoostListing): string {
  const price = l.price ? `${money(l.price)}/mo` : null
  const near = l.asuDistance != null ? `${l.asuDistance} mi from ASU` : 'near ASU'
  return price ? `${l.name} — ${price}, ${near}` : `${l.name} — ${near}`
}

/** The generated opening paragraph. The admin may replace it; this is the default. */
export function spotlightIntro(l: BoostListing): string {
  const bits: string[] = []
  if (l.beds) bits.push(`${l.beds} bedroom${l.beds === 1 ? '' : 's'}`)
  if (l.available) bits.push(`${l.available} still open`)
  const when = availabilityLine(l)
  const shape = bits.length ? bits.join(', ') : 'a place near campus'
  return (
    `A new place has been featured on HomeHive: ${l.name}` +
    (l.address ? `, ${l.address}` : '') +
    `. ${shape.charAt(0).toUpperCase()}${shape.slice(1)}` +
    (when ? `, available from ${when}` : '') +
    `.`
  )
}

/**
 * The email that goes to the students.
 *
 * Short on purpose. A student reading this on a phone between classes wants
 * four things — where, how much, when, and is it still available — and then a
 * link. Everything else is in the listing. The persuasion is the facts being
 * complete, not the adjectives.
 *
 * "HomeHive verified" appears here and means one specific thing, spelled out in
 * the footer: a person at HomeHive read this listing before this email was
 * sent. That is true by construction — an admin approving it in the queue is
 * the only path to this email existing — and it is not a claim to have
 * inspected the property. Keep the footer; the badge is only honest with it.
 */
export function renderSpotlightEmail(o: SpotlightEmailOpts): { subject: string; html: string } {
  const { listing } = o
  const facts = listingFactLine(listing)
  const url = `${o.site}/homes/${listing.slug}?utm_source=email&utm_medium=spotlight&utm_campaign=featured_boost`
  const intro = (o.intro ?? '').trim() || spotlightIntro(listing)

  const cells: Array<[string, string]> = []
  if (listing.price) cells.push(['Per month', money(listing.price)])
  if (listing.beds) cells.push(['Bedrooms', String(listing.beds)])
  if (listing.available) cells.push(['Rooms open', String(listing.available)])
  if (listing.asuDistance != null) cells.push(['From ASU', `${listing.asuDistance} mi`])

  const when = availabilityLine(listing)

  const body =
    H('Featured listing') +
    P(`Hi ${esc(o.firstName)} — ${esc(intro)}`) +
    (cells.length ? emailStatRow(cells) : '') +
    (when ? P(`<strong>Available from ${esc(when)}.</strong> Places this close to campus go in days rather than weeks at this time of year, so it is worth asking early even if you are not ready to sign.`) : '') +
    `<div style="margin:20px 0 10px;">${emailButton({ label: 'See photos, map and the full listing', url })}</div>` +
    P(
      `<strong>What "HomeHive verified" means here:</strong> somebody at HomeHive read this listing before this email went out — the photos, the rent, the move-in date and the rooms still open. ` +
      `You will always be able to message the landlord through HomeHive, so you never have to hand over a deposit to reach somebody. ` +
      `We have not inspected the building, and we will never tell you a place is good when all we know is that it is accurate.`,
      'background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:13px 15px;font-size:12.5px;',
    ) +
    P(`Not the right one? <a href="${o.site}/homes" style="color:#8C1D40;font-weight:600;">Everything else near campus is here</a> — and if nothing fits, <a href="${o.site}/looking" style="color:#8C1D40;font-weight:600;">tell us what you are looking for</a> and we will go and find it.`) +
    unsubFooter(o.site, o.to, BOOST_SPOTLIGHT_CATEGORY, 'You are getting this because you asked HomeHive to help you find a place near ASU.')

  return {
    subject: (o.subjectOverride ?? '').trim() || spotlightSubject(listing),
    html: emailShell({
      banner: 'HomeHive verified · Featured',
      bannerSubject: listing.name,
      tone: 'good',
      hero: listing.imageUrl ?? undefined,
      heroAlt: `${listing.name} — ${facts}`,
      body,
    }),
  }
}
