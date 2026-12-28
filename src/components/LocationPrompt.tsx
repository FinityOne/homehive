'use client'

/**
 * The card that asks a visitor to share their location.
 *
 * ## Why this is a card and not a `getCurrentPosition` call
 *
 * The browser's permission prompt can be spent exactly once. Fire it on page
 * load and the visitor, who has no idea what a housing site wants with their
 * location, clicks Block — and Chrome remembers that essentially forever, for
 * every future visit, with no way for us to ask again. A site that asks badly
 * does not get a second attempt.
 *
 * So the native prompt is only ever reached through the "Share my location"
 * button below, on a card that has already said what the location is for. The
 * rules about when the card may appear at all — never twice to someone who
 * said no, at most twice in total, only on pages where a location changes what
 * we can show — live in `src/lib/geoConsent.ts` and are verified by
 * `npm run verify:visitor-geo`.
 *
 * ## The promise is kept inside the card
 *
 * The card says we will use the location to show how far they are from campus,
 * and then it shows exactly that, immediately, in the card itself. A permission
 * asked for a benefit that never materialises is the thing that teaches people
 * to press Block on everything.
 *
 * ## Refusals are data too
 *
 * Every outcome is posted to `/api/track` — granted, denied, dismissed, or a
 * browser with no Geolocation API at all. A consent rate computed only from
 * the visitors who agreed is 100% every time.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'

import { getAnonId, getSessionId } from '@/lib/visitorId'
import { ASU_TEMPE, milesBetween } from '@/lib/listingGeo'
import {
  askBrowser,
  browserContext,
  browserPermission,
  decideLocationAsk,
  geolocationSupported,
  isLocationRelevantPage,
  noteAsked,
  precisionOf,
  PRECISION_LABEL,
  readGeoState,
  saveGeoFix,
  saveGeoStatus,
  type GeoFix,
  type GeoStatus,
} from '@/lib/geoConsent'

/** Long enough that the page has painted and been read, short enough to be in context. */
const APPEAR_AFTER_MS = 9_000

/** How long the "thanks" state stays up before the card retires itself. */
const CLOSE_AFTER_MS = 4_200

/**
 * While the card is open it holds the one bottom-left slot, so the email
 * capture card does not stack on top of it. Session-scoped: two asks in one
 * sitting is one too many, two across two visits is fine.
 */
export const ASK_SLOT_KEY = 'hh_ask_slot'

function takeSlot(held: boolean) {
  try {
    if (held) sessionStorage.setItem(ASK_SLOT_KEY, '1')
    else sessionStorage.removeItem(ASK_SLOT_KEY)
  } catch {
    /* blocked storage just means the slot is not reserved */
  }
}

/** Tell the server what happened. Fire-and-forget, like every other hit. */
function report(status: GeoStatus, fix: GeoFix | null, askCount: number) {
  const { timezone, locale } = browserContext()
  let email: string | null = null
  try {
    email = localStorage.getItem('hh_identified_email')
  } catch {
    email = null
  }

  fetch('/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'geo',
      anonymous_id: getAnonId(),
      session_id: getSessionId(),
      status,
      ask_count: askCount,
      geo_lat: fix?.lat,
      geo_lng: fix?.lng,
      geo_accuracy_m: fix?.accuracy_m ?? undefined,
      geo_captured_at: fix?.at,
      browser_timezone: timezone || undefined,
      browser_locale: locale || undefined,
      email: email || undefined,
    }),
    keepalive: true,
  }).catch(() => {})
}

type Phase = 'hidden' | 'asking' | 'working' | 'thanks' | 'refused'

export default function LocationPrompt() {
  const pathname = usePathname()
  const [phase, setPhase] = useState<Phase>('hidden')
  const [milesToCampus, setMilesToCampus] = useState<number | null>(null)
  const [accuracyM, setAccuracyM] = useState<number | null>(null)

  /** One decision per page view; a re-render must not re-run the clock. */
  const settled = useRef(false)

  const finish = useCallback((status: GeoStatus, fix: GeoFix | null) => {
    const state = readGeoState()
    saveGeoStatus(status)
    if (fix) saveGeoFix(fix)
    report(status, fix, Math.max(1, state.askCount))
  }, [])

  // ── Should the card appear at all? ────────────────────────────────────────
  useEffect(() => {
    if (settled.current) return
    if (!pathname) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    ;(async () => {
      const supported = geolocationSupported()
      const permission = await browserPermission()
      if (cancelled) return

      const decision = decideLocationAsk({
        state: readGeoState(),
        permission,
        supported,
        relevantPage: isLocationRelevantPage(pathname),
        now: new Date(),
      })

      if (decision.action === 'silent') {
        // A browser that cannot do this at all is worth recording once, so the
        // admin's "never asked" bucket is not padded with iPhones in Lockdown
        // Mode. Only once: the status is then on file and the decision above
        // returns 'silent' for a different reason next time.
        if (!supported && readGeoState().status === null) {
          settled.current = true
          finish('unsupported', null)
        }
        return
      }

      settled.current = true

      if (decision.action === 'refresh') {
        // Permission is already held, so no prompt appears and no card is
        // shown — this is a silent re-read of a position they already agreed
        // to share, because a fix from last week is not where they are now.
        const { status, fix } = await askBrowser()
        if (cancelled) return
        finish(status, fix)
        return
      }

      // decision.action === 'ask'
      timer = setTimeout(() => {
        if (cancelled) return
        // Another card may have taken the slot while we were waiting.
        try {
          if (sessionStorage.getItem(ASK_SLOT_KEY)) return
        } catch {
          /* no storage: go ahead */
        }
        takeSlot(true)
        noteAsked()
        setPhase('asking')
        // Record the ask itself, so the denominator of the consent rate is the
        // people who were actually asked rather than all of our traffic.
        report('prompt', null, readGeoState().askCount)
      }, APPEAR_AFTER_MS)
    })()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [pathname, finish])

  // Never leave the slot held by an unmounted card.
  useEffect(() => () => takeSlot(false), [])

  // ── The answers ───────────────────────────────────────────────────────────

  async function allow() {
    setPhase('working')
    const { status, fix } = await askBrowser()
    finish(status, fix)

    if (status === 'granted' && fix) {
      setMilesToCampus(milesBetween({ lat: fix.lat, lng: fix.lng }, ASU_TEMPE))
      setAccuracyM(fix.accuracy_m)
      setPhase('thanks')
      setTimeout(() => {
        takeSlot(false)
        setPhase('hidden')
      }, CLOSE_AFTER_MS)
      return
    }

    // Denied, or the browser tried and could not get a fix. Either way the
    // card closes; it does not argue.
    setPhase('refused')
    setTimeout(() => {
      takeSlot(false)
      setPhase('hidden')
    }, 2_600)
  }

  function dismiss() {
    finish('dismissed', null)
    takeSlot(false)
    setPhase('hidden')
  }

  if (phase === 'hidden') return null

  const distanceLine =
    milesToCampus === null
      ? null
      : milesToCampus < 0.6
        ? 'You’re on campus.'
        : `You’re ${milesToCampus.toFixed(1)} miles from ASU’s Tempe campus.`

  return (
    <>
      <style>{CARD_CSS}</style>
      <div className="hh-loc" role="dialog" aria-label="Share your location">
        {phase === 'thanks' ? (
          <>
            <p className="hh-loc-title">✓ Got it</p>
            <p className="hh-loc-body">
              {distanceLine}
              {accuracyM !== null && (
                <span className="hh-loc-fine"> {PRECISION_LABEL[precisionOf(accuracyM)]}.</span>
              )}
            </p>
          </>
        ) : phase === 'refused' ? (
          <>
            <p className="hh-loc-title">No problem</p>
            <p className="hh-loc-body">
              We&apos;ll keep showing distances from ASU&apos;s Tempe campus instead.
            </p>
          </>
        ) : (
          <>
            <button className="hh-loc-x" onClick={dismiss} aria-label="Not now">
              ×
            </button>
            <p className="hh-loc-title">How far is this from you?</p>
            <p className="hh-loc-body">
              Share your location and we&apos;ll show how far you are from campus and from
              the homes you&apos;re looking at. You can turn it off in your browser any time.
            </p>
            <div className="hh-loc-actions">
              <button className="hh-loc-go" onClick={allow} disabled={phase === 'working'}>
                {phase === 'working' ? 'Waiting for your browser…' : 'Share my location'}
              </button>
              <button className="hh-loc-no" onClick={dismiss}>
                Not now
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}

/**
 * Plain `<style>` rather than styled-jsx: the card has to clear the mobile
 * bottom tab bar, which needs a media query and `env(safe-area-inset-bottom)`,
 * and inline styles can express neither.
 *
 * Colours are the logo palette — cream surface, maroon structure, and maroon
 * (not gold) behind the primary button's white text. Gold on a light surface
 * is 1.6:1, which is unreadable; it is a fill on dark, never text on cream.
 */
const CARD_CSS = `
.hh-loc {
  position: fixed;
  left: 20px;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  z-index: 1000;
  max-width: 340px;
  background: #fff;
  border: 1px solid #ece9e2;
  border-radius: 14px;
  padding: 18px 18px 16px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.18);
  animation: hh-loc-in 260ms ease-out;
}
@keyframes hh-loc-in {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  .hh-loc { animation: none; }
}
@media (max-width: 720px) {
  .hh-loc {
    left: 14px;
    right: 14px;
    max-width: none;
    /* The bottom tab bar this used to clear was deleted in PR #139 — mobile is
       one door now, the right-hand hamburger — so the card sits at the bottom
       edge. Honey's launcher is bottom-RIGHT at 18px and this is a full-width
       band, so it is lifted just clear of it. */
    bottom: calc(76px + env(safe-area-inset-bottom, 0px));
  }
}
.hh-loc-title {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 700;
  color: #1a1a1a;
}
.hh-loc-body {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.45;
  color: #6b6b6b;
}
.hh-loc-fine { color: #9b9b9b; }
.hh-loc-actions { display: flex; gap: 8px; align-items: center; }
.hh-loc-go {
  flex: 1;
  padding: 9px 14px;
  border: none;
  border-radius: 9px;
  background: #8C1D40;
  color: #fff;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
}
.hh-loc-go[disabled] { opacity: 0.7; cursor: default; }
.hh-loc-no {
  padding: 9px 10px;
  border: none;
  background: none;
  color: #6b6b6b;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.hh-loc-x {
  position: absolute;
  top: 8px;
  right: 10px;
  border: none;
  background: none;
  font-size: 20px;
  line-height: 1;
  color: #9b9b9b;
  cursor: pointer;
}
`
