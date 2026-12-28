/**
 * Featured Boost — $4.99, once, for one listing.
 *
 * ── What it is ─────────────────────────────────────────────────────────────
 *
 * The one paid thing on this platform a landlord can buy without a plan. A
 * listing publishes free (see 20261208000000_free_public_listings.sql) and
 * `/landlord/promote` hands over the tools to distribute it free. Boost is the
 * step past that: the distribution we do ourselves, on the three channels a
 * landlord cannot reach from their own address book.
 *
 *   1. The home page shelf — `properties.is_featured`, which is the *only*
 *      thing the shelf reads (see src/lib/homeData.ts). Live the moment the
 *      payment clears, for `BOOST_DAYS` days.
 *   2. One email to the students who have asked us for housing.
 *   3. One pinned post in the ASU housing groups we post in.
 *
 * Channels 2 and 3 do not fire on payment. Payment buys a place in a queue an
 * admin reads, because an email about somebody's house goes to real students
 * and a bad one costs more than $4.99 earns. The receipt says so in those
 * words — see `src/lib/featuredBoostEmails.ts`.
 *
 * ── Why it is this cheap ───────────────────────────────────────────────────
 *
 * Most of the people listing here are not property companies. A good share are
 * students subleasing the room they are moving out of, and the landlords are
 * mostly one- and two-door owners near campus. A promotion priced at $29 is a
 * promotion a student does not buy — they post in the group themselves for
 * free and we never see them again. So the price is set at the floor: $4.99
 * covers the card fee (`BOOST_FEE_CENTS` of it goes straight to Stripe) and
 * leaves the slot scarce enough that the shelf stays worth looking at. It is
 * not a margin business and the copy never pretends it is.
 *
 * ── Why it expires ────────────────────────────────────────────────────────
 *
 * A permanent slot for $4.99 is two bad things at once: the shelf silts up
 * with places that let months ago, and the fifteenth buyer gets a fifteenth of
 * the attention the first one got. Thirty days, stated in the offer, stated in
 * the receipt, and reversed by a cron — not by anybody remembering.
 *
 * This file is pure. No Supabase, no Stripe, no Resend — the server half lives
 * in `featuredBoostServer.ts` and the templates in `featuredBoostEmails.ts`,
 * so the rules below can be asserted by `npm run verify:boost` without a
 * database.
 */

/** Whole cents. One charge, not a subscription. */
export const BOOST_PRICE_CENTS = 499

/**
 * What Stripe keeps of it: 2.9% + 30¢, rounded to the cent.
 *
 * Quoted in the pitch because "we priced it at cost" is a claim, and a claim
 * about money should come with the arithmetic. At $4.99 the fee is about 9% of
 * the ticket, which is the honest reason the price is not $1.99.
 */
export const BOOST_FEE_CENTS = Math.round(BOOST_PRICE_CENTS * 0.029) + 30

/** Net to HomeHive per boost, after the card fee. */
export const BOOST_NET_CENTS = BOOST_PRICE_CENTS - BOOST_FEE_CENTS

/** How long the home-page slot lasts. */
export const BOOST_DAYS = 30

/** Stripe `lookup_key`. Versioned — a price is immutable once created. */
export const BOOST_LOOKUP_KEY = 'homehive_featured_boost_v1'

/** Opt-out category for the offer email. Transactional mail is never in it. */
export const BOOST_OFFER_CATEGORY = 'featured_boost_offer'

/** Opt-out category for the student-facing spotlight blast. */
export const BOOST_SPOTLIGHT_CATEGORY = 'listing_spotlight'

/** The offer campaign. New copy means a new campaign, not a resend. */
export const BOOST_OFFER_CAMPAIGN = 'featured_boost_v1'

/** A landlord counts as a "recent lister" for this long. */
export const OFFER_WINDOW_DAYS = 30

/**
 * The combined membership of the ASU housing groups we post in.
 *
 * **This is a counted number, not a marketing one.** It is the sum of the
 * member counts shown on the group pages themselves, and it is the only figure
 * in this feature that is not read out of our own database — which is exactly
 * why it is a named constant with a date on it rather than a string typed into
 * an email template. Re-count it before changing it, and move the date when
 * you do.
 *
 * What the copy is allowed to say about it matters as much as the number. It
 * describes *the size of the rooms we post in*, never an audience we promise to
 * deliver — "groups with a combined 25,000+ members" is checkable by anyone who
 * opens them; "reaches 25,000 students" would not be true and is never written.
 * `groupReachLine()` below is the only sanctioned phrasing.
 */
export const GROUP_REACH = {
  members: 25_000,
  countedOn: '2026-12-28',
  /** How many groups that is spread across. */
  groups: 6,
} as const

/** The one sanctioned way to say the group number. See `GROUP_REACH`. */
export function groupReachLine(): string {
  return `ASU housing and marketplace groups with a combined ${GROUP_REACH.members.toLocaleString('en-US')}+ members`
}

/** "$4.99" */
export function formatBoostPrice(cents: number = BOOST_PRICE_CENTS): string {
  return `$${(cents / 100).toFixed(2)}`
}

// ─── STATUS ──────────────────────────────────────────────────────────────────

/** Where the money is. Set by Stripe, never by an admin. */
export type BoostPaymentStatus = 'pending' | 'paid' | 'refunded'

/**
 * Where the student email is.
 *
 * `queued` is the state a paid boost lands in. Nothing leaves it without an
 * admin, and `declined` is a real end state — a boost whose email we will not
 * send is a boost we owe an explanation and a refund for, not one we quietly
 * forget.
 */
export type BoostEmailStatus = 'queued' | 'sent' | 'declined'

/** Where the group post is. Manual work, so it is tracked, not automated. */
export type BoostSocialStatus = 'todo' | 'posted' | 'skipped'

export type FeaturedBoost = {
  id: string
  property_id: string
  landlord_id: string
  amount_cents: number
  status: BoostPaymentStatus
  paid_at: string | null
  featured_from: string | null
  featured_until: string | null
  email_status: BoostEmailStatus
  email_subject: string | null
  email_intro: string | null
  email_sent_at: string | null
  email_recipients: number | null
  social_status: BoostSocialStatus
  social_posted_at: string | null
  created_at: string
}

// ─── THE WINDOW ──────────────────────────────────────────────────────────────

/**
 * The featured window for a payment that cleared at `paidAt`.
 *
 * Returned as ISO instants rather than dates: the shelf is read continuously
 * and a boost bought at 11pm should not lose a day to a date boundary in a
 * timezone the buyer is not in. (Rent is the opposite and keys on Phoenix
 * calendar days — that is `billingToday`, and this is deliberately not it.)
 */
export function boostWindow(paidAt: Date): { from: string; until: string } {
  const until = new Date(paidAt.getTime() + BOOST_DAYS * 24 * 60 * 60 * 1000)
  return { from: paidAt.toISOString(), until: until.toISOString() }
}

/** Is this boost's home-page slot live right now? */
export function boostIsActive(
  b: Pick<FeaturedBoost, 'status' | 'featured_until'>,
  now: Date = new Date(),
): boolean {
  if (b.status !== 'paid') return false
  if (!b.featured_until) return false
  return new Date(b.featured_until).getTime() > now.getTime()
}

/** Whole days left on the slot, floored at 0. */
export function boostDaysLeft(
  b: Pick<FeaturedBoost, 'featured_until'>,
  now: Date = new Date(),
): number {
  if (!b.featured_until) return 0
  const ms = new Date(b.featured_until).getTime() - now.getTime()
  return ms <= 0 ? 0 : Math.ceil(ms / (24 * 60 * 60 * 1000))
}

// ─── ELIGIBILITY ─────────────────────────────────────────────────────────────

/**
 * The shape the eligibility check needs of a listing.
 *
 * These are the same columns `PUBLIC_STATUS_FILTER` and the marketing feed
 * read, plus the ones that decide whether the home page would actually show it.
 */
export type BoostCandidate = {
  id: string
  slug: string | null
  name: string | null
  is_active: boolean | null
  admin_status: string | null
  is_test: boolean | null
  archived_at: string | null
  listing_status: string | null
  marketing_enabled: boolean | null
  show_when_rented?: boolean | null
}

export type BoostEligibility =
  | { ok: true }
  | { ok: false; reason: string; fixable: boolean }

/**
 * May this listing be boosted?
 *
 * The question is not "does it exist" — it is **"would a student who clicks the
 * home page actually land on this"**. Selling a home-page slot to a listing the
 * home page filters out is selling nothing, and the refund conversation that
 * follows costs more than the sale. So this check is the home page's own query
 * (`getHomeCardsServer({ marketingOnly: true })`), spelled out one condition at
 * a time so the refusal can name which one failed and whether the landlord can
 * fix it themselves.
 *
 * `fixable` drives the button: a listing that is merely paused gets "turn
 * marketing back on and come back", an archived one gets a dead end.
 */
export function boostEligibility(p: BoostCandidate): BoostEligibility {
  if (p.archived_at) {
    return { ok: false, reason: 'This listing is archived. Restore it first and it can be boosted.', fixable: true }
  }
  if (p.is_test) {
    return { ok: false, reason: 'Test listings are never shown to students, so there is nothing to boost.', fixable: false }
  }
  if (p.admin_status !== 'active') {
    return { ok: false, reason: 'This listing is not active on HomeHive yet.', fixable: false }
  }
  if (!p.is_active) {
    return { ok: false, reason: 'This listing is switched off, so students cannot open it.', fixable: true }
  }
  if (p.listing_status !== 'active') {
    const label = p.listing_status === 'rented' ? 'marked rented' : 'inactive'
    return {
      ok: false,
      reason: `This listing is ${label}. The home page only features places students can still apply for.`,
      fixable: true,
    }
  }
  if (!p.marketing_enabled) {
    return {
      ok: false,
      reason: 'Promotion is turned off for this listing, which keeps it off the home page. Turn it on and it can be boosted.',
      fixable: true,
    }
  }
  if (!p.slug) {
    return { ok: false, reason: 'This listing has no public address yet.', fixable: false }
  }
  return { ok: true }
}

/** The three things the money buys, in the order they happen. Used by the UI and the emails. */
export const BOOST_INCLUDES: string[] = [
  `Featured on the HomeHive home page for ${BOOST_DAYS} days — the shelf students land on first`,
  'One email to the students who have told us what they are looking for',
  `A pinned post as an official HomeHive listing in ${groupReachLine()}`,
]
