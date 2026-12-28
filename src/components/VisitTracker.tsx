'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { getAnonId, getSessionId } from '@/lib/visitorId'
import { browserContext, readGeoState } from '@/lib/geoConsent'

// Logs one server-side hit per page view. The server reads the real IP from the
// request headers; we only supply the cookie id, session, path and attribution.
//
// Geography rides along in three parts, and the distinction matters:
//
//   • The **IP's guess** is added server-side from the edge headers. We send
//     nothing for it and it is approximate by nature.
//   • The **browser's timezone and language** come free with every hit, need no
//     permission, and are the best out-of-state signal we have without one.
//   • The **consented coordinate**, if there is one, is read back out of
//     localStorage and sent with every hit, so each page view records where it
//     was read from. No permission prompt is involved here — asking is
//     `LocationPrompt`'s job, and it only ever asks on a click.
export default function VisitTracker() {
  const pathname = usePathname()

  useEffect(() => {
    if (!pathname) return

    // A listing page is /homes/<slug>.
    const slugMatch = pathname.match(/^\/homes\/([^/]+)/)

    // Prefer this navigation's ?utm=, fall back to the values UtmCapture stored.
    // Read from window (not useSearchParams) so pages stay statically renderable.
    const params = new URLSearchParams(window.location.search)
    const utm = (key: string) =>
      params.get(key) || localStorage.getItem(key) || undefined

    const knownEmail =
      localStorage.getItem('hh_identified_email') || undefined

    const geo = readGeoState()
    const { timezone, locale } = browserContext()

    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        anonymous_id: getAnonId(),
        session_id: getSessionId(),
        path: pathname,
        property_slug: slugMatch ? slugMatch[1] : undefined,
        referrer: document.referrer || localStorage.getItem('utm_referrer') || undefined,
        utm_source: utm('utm_source'),
        utm_medium: utm('utm_medium'),
        utm_campaign: utm('utm_campaign'),
        utm_content: utm('utm_content'),
        device_type: /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
        email: knownEmail,
        identified_via: knownEmail ? 'known' : undefined,

        // Where they are, as well as we know it.
        geo_consent: geo.status || undefined,
        geo_lat: geo.fix?.lat,
        geo_lng: geo.fix?.lng,
        geo_accuracy_m: geo.fix?.accuracy_m ?? undefined,
        geo_captured_at: geo.fix?.at,
        browser_timezone: timezone || undefined,
        browser_locale: locale || undefined,
      }),
      keepalive: true,
    }).catch(() => {})
    // Re-fire on every path change.
  }, [pathname])

  return null
}
