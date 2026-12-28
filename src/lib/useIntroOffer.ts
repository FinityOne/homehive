'use client'

/**
 * Whether the paywall may advertise the introductory rate.
 *
 * Wraps `/api/landlord/offer`, which is the only thing that can answer it: the
 * dates are isomorphic but "does the promotion code exist in this Stripe
 * account" is a server question. See that route for why the display must fail
 * closed rather than trust the calendar.
 *
 * The in-flight promise is cached at module scope so the paywall and its plan
 * picker, which both need the answer, make one request between them rather than
 * two. The answer only changes when somebody creates a coupon, so there is
 * nothing to invalidate within a page's lifetime.
 */
import { useEffect, useState } from 'react'

export type OfferState = {
  /** True only when the code is open *and* redeemable in Stripe right now. */
  available: boolean
  code: string
  name: string
  percentOff: number
  months: number
  endsLabel: string
  daysLeft: number
}

let cached: Promise<OfferState | null> | null = null

function load(): Promise<OfferState | null> {
  cached ??= fetch('/api/landlord/offer')
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
  return cached
}

/**
 * `null` while it is being asked, which callers must treat as "no offer" —
 * rendering a discount optimistically and retracting it a moment later is worse
 * than showing the list price for one render.
 */
export function useIntroOffer(): OfferState | null {
  const [offer, setOffer] = useState<OfferState | null>(null)

  useEffect(() => {
    let cancelled = false
    load().then(o => {
      if (!cancelled && o?.available) setOffer(o)
    })
    return () => { cancelled = true }
  }, [])

  return offer
}
