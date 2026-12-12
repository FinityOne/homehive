/**
 * The Stripe half of the founding-landlord offer.
 *
 * Split from `landlordIntroOffer.ts` for one blunt reason: that module is read
 * by `PlanPicker`, which is a client component, and importing the Stripe node
 * SDK from a client component drags the whole thing into the browser bundle.
 * The offer's *facts* — the percentage, the deadline, the arithmetic — have to
 * be isomorphic so the price on the paywall and the price in the email come
 * from one definition. The code that talks to Stripe does not, so it lives
 * here, server-side only.
 */
import Stripe from 'stripe'
import { INTRO_OFFER, INTRO_COUPON_ID } from '@/lib/landlordIntroOffer'

export type IntroCodeState = {
  /** The promotion code id checkout applies, or null when it does not exist yet. */
  promotionCodeId: string | null
  /** True when this call brought it into existence. */
  created: boolean
}

/**
 * Find or create the coupon and promotion code behind the offer.
 *
 * Idempotent, and called before a single email goes out. The order matters: an
 * email promising `FOUNDING50` must never leave the building before Stripe
 * will accept `FOUNDING50`, because the gap between those two events is
 * entirely populated by landlords discovering the code does not work.
 *
 * The coupon id is fixed and versioned, so a second run finds the first run's
 * coupon rather than making a near-duplicate. Changing the discount means a new
 * id, not an edit — Stripe coupons are immutable in the ways that matter.
 *
 * Returns the promotion code id, which checkout applies directly.
 */
export async function ensureIntroPromotionCode(
  stripe: Stripe,
  /**
   * `false` makes the whole call read-only, for a dry run. It reports what is
   * missing instead of creating it, so previewing a broadcast never leaves a
   * coupon behind in a live Stripe account.
   */
  { createIfMissing = true }: { createIfMissing?: boolean } = {},
): Promise<IntroCodeState> {
  // ── The coupon: the discount itself ──
  let coupon: Stripe.Coupon | null = null
  try {
    coupon = await stripe.coupons.retrieve(INTRO_COUPON_ID)
  } catch {
    coupon = null
  }

  if (!coupon) {
    if (!createIfMissing) return { promotionCodeId: null, created: false }
    coupon = await stripe.coupons.create({
      id: INTRO_COUPON_ID,
      percent_off: INTRO_OFFER.percentOff,
      duration: 'repeating',
      duration_in_months: INTRO_OFFER.months,
      name: `${INTRO_OFFER.name} — ${INTRO_OFFER.percentOff}% off for ${INTRO_OFFER.months} months`,
      metadata: { source: 'landlordIntroOffer', endsOn: INTRO_OFFER.endsOn },
    })
  }

  // A coupon that exists but does not say what the email says is worse than
  // none — it would quietly charge a different number. Refuse rather than
  // patch, since the fix is a new version, not a mutation.
  if (coupon.percent_off !== INTRO_OFFER.percentOff || coupon.duration_in_months !== INTRO_OFFER.months) {
    throw new Error(
      `Stripe coupon ${INTRO_COUPON_ID} is ${coupon.percent_off}% for ${coupon.duration_in_months} months, ` +
      `but the offer says ${INTRO_OFFER.percentOff}% for ${INTRO_OFFER.months}. ` +
      `Bump INTRO_COUPON_ID rather than editing the coupon.`
    )
  }

  // ── The promotion code: the string a human types ──
  const existing = await stripe.promotionCodes.list({ code: INTRO_OFFER.code, limit: 1 })
  const found = existing.data[0]
  if (found) {
    // `promotion.coupon` is a string when unexpanded and a Coupon object when
    // expanded, so both shapes are narrowed rather than assumed — reading `.id`
    // off a bare string id is how this check silently passes for ever.
    const attached = found.promotion?.coupon
    const attachedId = typeof attached === 'string' ? attached : attached?.id ?? null
    if (attachedId !== INTRO_COUPON_ID) {
      throw new Error(
        `Promotion code ${INTRO_OFFER.code} already points at coupon ${attachedId ?? 'nothing'}. ` +
        `Pick a different code or archive that one in Stripe.`
      )
    }
    if (!found.active) {
      throw new Error(`Promotion code ${INTRO_OFFER.code} exists but is inactive in Stripe.`)
    }
    return { promotionCodeId: found.id, created: false }
  }

  if (!createIfMissing) return { promotionCodeId: null, created: false }

  const created = await stripe.promotionCodes.create({
    // Nested under `promotion` on this API version, not a top-level `coupon`.
    promotion: { type: 'coupon', coupon: INTRO_COUPON_ID },
    code: INTRO_OFFER.code,
    // Midnight Phoenix at the end of the last day: MST is UTC-7 year round, so
    // the day after, 07:00 UTC. Phoenix does not observe DST, which is the
    // reason every date in this product is decided there.
    expires_at: Math.floor(Date.parse(`${INTRO_OFFER.endsOn}T07:00:00Z`) / 1000) + 86_400,
    metadata: { source: 'landlordIntroOffer' },
  })
  return { promotionCodeId: created.id, created: true }
}
