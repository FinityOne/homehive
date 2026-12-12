/**
 * The founding-landlord introductory rate.
 *
 * ── Why this file exists at all ────────────────────────────────────────────
 *
 * A discount is the easiest thing in a product to lie about by accident. The
 * failure mode is well known and it is not subtle: an email says "50% off",
 * the landlord clicks through, Stripe charges the list price, and the one
 * impression you get with somebody you are asking for money is spent proving
 * you cannot be trusted with a number. So the discount is defined in exactly
 * one place — here — and three separate things read it:
 *
 *   • `landlordWelcomeEmail.ts`, for the price in the inbox
 *   • `PlanPicker`, for the price on the paywall
 *   • `landlordIntroOfferServer.ts`, which makes it true in Stripe
 *
 * ── The reference price is the real one ───────────────────────────────────
 *
 * `percentOff` applies to `PLANS[tier].priceCents`, which is what Stripe
 * actually charges today and has charged all along. We do not invent a higher
 * "normal rate" to discount from. Inflating a was-price is both the oldest
 * trick in retail and, in the US, an FTC matter; it is also unnecessary, since
 * half of a real price is a real saving.
 *
 * ── The deadline is enforced, not decorative ──────────────────────────────
 *
 * `endsOn` is a Phoenix date, the same day boundary rent and late fees use. It
 * is pushed to Stripe as the promotion code's `expires_at`, and the send route
 * refuses to mail the offer after it passes. Urgency is only persuasive when
 * it is real; a countdown to a deadline that never arrives is the thing that
 * teaches a reader to ignore every future one.
 */
import { PLANS, type PlanTier, formatUsd } from '@/lib/landlordPlans'
import { billingToday, BILLING_TIME_ZONE } from '@/lib/rentPayments'

export type IntroOffer = {
  /** The code a landlord types at checkout, and the Stripe promotion code. */
  code: string
  /** Percent off the list price. Stripe computes the charge from this too. */
  percentOff: number
  /** How many billing periods the discount survives. */
  months: number
  /** Last Phoenix day the code may be redeemed, `YYYY-MM-DD`. */
  endsOn: string
  /** What it is called in copy — capitalised as a name, because it is one. */
  name: string
}

export const INTRO_OFFER: IntroOffer = {
  code: 'FOUNDING50',
  percentOff: 50,
  months: 6,
  // Six weeks out, and deliberately before the spring leasing rush rather than
  // after it: a landlord who takes the offer in January is listed while
  // students are actually signing for the next academic year, which is the
  // only version of this where they renew at full price.
  endsOn: '2027-01-31',
  name: 'Founding Landlord rate',
}

/** The Stripe coupon id derived from the offer. Versioned like a price key. */
export const INTRO_COUPON_ID = 'homehive_founding_50_6mo_v1'

// ─── WHAT IT COSTS ───────────────────────────────────────────────────────────

/**
 * The discounted monthly charge, in cents.
 *
 * `Math.round` on purpose: Stripe rounds a percentage discount to the nearest
 * cent, half up, so $19.99 at 50% off is $10.00 on their side. Matching the
 * rounding means the figure in the email is the figure on the card statement,
 * down to the cent, and nobody has to explain a one-cent difference.
 */
export function introPriceCents(tier: PlanTier): number {
  const list = PLANS[tier].priceCents
  return Math.round(list * (1 - INTRO_OFFER.percentOff / 100))
}

/** What they keep over the whole discounted run, in cents. */
export function introSavingsCents(tier: PlanTier): number {
  return (PLANS[tier].priceCents - introPriceCents(tier)) * INTRO_OFFER.months
}

/** "$10.00/mo" at the intro rate. */
export const introPriceLabel = (tier: PlanTier): string =>
  `${formatUsd(introPriceCents(tier))}/mo`

/** "$19.99/mo" — the list price it is struck through from. */
export const listPriceLabel = (tier: PlanTier): string =>
  `${formatUsd(PLANS[tier].priceCents)}/mo`

// ─── WHETHER IT IS STILL ON ──────────────────────────────────────────────────

/** `YYYY-MM-DD` in Phoenix — never the server's idea of today. */
export const offerToday = (now = new Date()): string => billingToday(now)

/** True while the code can still be redeemed. The last day counts. */
export function offerIsOpen(now = new Date()): boolean {
  return offerToday(now) <= INTRO_OFFER.endsOn
}

/**
 * Whole Phoenix days left, floored at zero.
 *
 * Both sides are date-only strings, so this is a calendar-day difference and
 * cannot drift by one because the send happened at 11pm.
 */
export function offerDaysLeft(now = new Date()): number {
  const ms = Date.parse(`${INTRO_OFFER.endsOn}T00:00:00Z`) - Date.parse(`${offerToday(now)}T00:00:00Z`)
  return Math.max(0, Math.round(ms / 86_400_000))
}

/** "31 January 2027" — written out, because 01/31 reads as a different date abroad. */
export function offerEndsLabel(): string {
  return new Date(`${INTRO_OFFER.endsOn}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: BILLING_TIME_ZONE,
  })
}

/**
 * The deadline as a sentence fragment that stays honest as it gets close.
 *
 * "in 6 days" is more motivating than a date, but only while it is plural and
 * true. On the last day it says so, and after it there is no urgency language
 * left to use.
 */
export function offerUrgency(now = new Date()): string {
  // Asked of `offerIsOpen` rather than of the day count, because the last day
  // is a day on which the offer is open and zero days remain. Deriving
  // "closed" from `days <= 0` would have declared it over on the one day the
  // urgency is at its most honest.
  if (!offerIsOpen(now)) return 'closed'
  const days = offerDaysLeft(now)
  if (days === 0) return 'today is the last day'
  if (days === 1) return '1 day left'
  if (days <= 14) return `${days} days left`
  return `open until ${offerEndsLabel()}`
}
