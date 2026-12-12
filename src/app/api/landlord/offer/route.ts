/**
 * GET /api/landlord/offer
 *
 * Is the introductory rate on, and can Stripe actually honour it?
 *
 * Two separate questions, and the second one is the point. `offerIsOpen()` is
 * arithmetic on a date and will happily answer yes in an environment where the
 * promotion code has never been created — which is exactly the state a fresh
 * production deploy is in. A paywall that quotes a discounted price while
 * Stripe would reject the code is the precise failure this whole feature is
 * built to avoid, and it would be live for every visitor the moment the branch
 * ships, before a single email went out.
 *
 * So the page asks here, and the answer is `available: false` until the coupon
 * is genuinely redeemable in whichever Stripe mode this environment talks to.
 * The display fails closed: the worst case is a landlord briefly seeing the
 * list price and being pleasantly surprised at the checkout, which is the right
 * direction for that error to point.
 *
 * Read-only — `createIfMissing: false` — because a page load is not an occasion
 * to create a coupon. The send route does that, deliberately and once.
 */
import Stripe from 'stripe'
import { stripeSecretKey } from '@/lib/stripeEnv'
import { INTRO_OFFER, offerIsOpen, offerEndsLabel, offerDaysLeft } from '@/lib/landlordIntroOffer'
import { ensureIntroPromotionCode } from '@/lib/landlordIntroOfferServer'

/** A minute of edge caching: the answer changes when a coupon is created, not per request. */
export const revalidate = 60

export async function GET() {
  const open = offerIsOpen()

  let available = false
  if (open) {
    try {
      const { promotionCodeId } = await ensureIntroPromotionCode(
        new Stripe(stripeSecretKey()),
        { createIfMissing: false },
      )
      available = !!promotionCodeId
    } catch (err) {
      // A Stripe outage or a missing key means we cannot promise the discount,
      // so we do not promise it.
      console.warn('[offer] could not confirm the intro offer in Stripe', err)
      available = false
    }
  }

  return Response.json({
    available,
    open,
    code: INTRO_OFFER.code,
    name: INTRO_OFFER.name,
    percentOff: INTRO_OFFER.percentOff,
    months: INTRO_OFFER.months,
    endsOn: INTRO_OFFER.endsOn,
    endsLabel: offerEndsLabel(),
    daysLeft: offerDaysLeft(),
  })
}
