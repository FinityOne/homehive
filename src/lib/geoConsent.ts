/**
 * Asking a visitor where they are — and taking no for an answer.
 *
 * The browser's Geolocation API is the only way to know where somebody
 * actually is, and it costs a permission prompt. That prompt is a one-shot
 * resource: Chrome and Safari both remember a denial more or less forever, and
 * a site that fires it on page load gets denied by reflex and never gets to
 * ask again. So the native prompt is never triggered by this module on its
 * own. It fires on a click, on a card that has already explained what the
 * location is for — and after that click, whatever the answer, the answer is
 * recorded and respected.
 *
 * ## The rules
 *
 * 1. **The native prompt only ever follows a deliberate click.** `askBrowser`
 *    is the one function that calls `getCurrentPosition`, and nothing in this
 *    file calls it for you.
 * 2. **No is permanent; dismissed is not.** A denial is never re-asked. A
 *    dismissal ("Not now") is re-asked at most once, two weeks later, and
 *    never again after that.
 * 3. **Granted means we stop asking and start refreshing.** Once permission is
 *    held, a stale fix is refreshed silently — no prompt is shown, because the
 *    browser no longer shows one.
 * 4. **Every outcome is reported, including the refusals.** A consent *rate*
 *    needs the denominator. `denied`, `dismissed` and `unsupported` are posted
 *    to the tracker exactly like `granted` is; the only difference is that
 *    they carry no coordinate.
 *
 * The decision rules below are pure and take the clock as an argument, so
 * `npm run verify:visitor-geo` can hold them to all of this without a browser.
 */

// ── Vocabulary ───────────────────────────────────────────────────────────────

/**
 * What the visitor said, or why they were never asked.
 *
 * `prompt` is "asked, no answer yet" — the state a card sits in while it is on
 * screen. `unavailable` is the browser agreeing to answer and then failing to
 * (no fix indoors, a timeout); it is not a refusal, so it is re-askable.
 */
export type GeoStatus =
  | 'granted'
  | 'denied'
  | 'dismissed'
  | 'prompt'
  | 'unsupported'
  | 'unavailable'

export const GEO_STATUSES: readonly GeoStatus[] = [
  'granted', 'denied', 'dismissed', 'prompt', 'unsupported', 'unavailable',
]

/** A position the browser gave us. Metres for accuracy, ISO for the clock. */
export type GeoFix = {
  lat: number
  lng: number
  accuracy_m: number | null
  at: string
}

/** Everything this browser remembers about the question. */
export type GeoState = {
  status: GeoStatus | null
  /** How many times the card has been *shown*. */
  askCount: number
  /** ISO of the last time the card was shown. */
  lastAskedAt: string | null
  fix: GeoFix | null
}

export const EMPTY_GEO_STATE: GeoState = {
  status: null,
  askCount: 0,
  lastAskedAt: null,
  fix: null,
}

// ── Tuning ───────────────────────────────────────────────────────────────────

/** A dismissal buys this long before the card may return. */
export const DISMISS_COOLDOWN_DAYS = 14

/** Times the card may be shown in total. The third ask is nagging. */
export const MAX_ASKS = 2

/** A held permission is re-read when the fix is older than this. */
export const FIX_STALE_HOURS = 12

/** How long we wait for a fix before calling it `unavailable`. */
export const FIX_TIMEOUT_MS = 12_000

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

// ── The decision ─────────────────────────────────────────────────────────────

/**
 * What the browser's own permission store says, independently of ours.
 *
 * It matters because the two can disagree: a visitor who cleared site data,
 * or who granted location to the site from the URL bar, has a browser that
 * says `granted` while our localStorage says nothing at all. The browser is
 * the authority on whether a prompt would appear; we are the authority on
 * whether we have asked nicely yet.
 */
export type BrowserPermission = 'granted' | 'denied' | 'prompt' | 'unknown'

export type AskDecision =
  /** Show the card and wait for a click. */
  | { action: 'ask'; reason: string }
  /** Permission is already held: take a fix without showing anything. */
  | { action: 'refresh'; reason: string }
  /** Do nothing, and say why — the reason is what the verify script asserts. */
  | { action: 'silent'; reason: string }

/**
 * Should we put the question to this visitor right now?
 *
 * Pure: everything it needs is an argument, including the clock.
 */
export function decideLocationAsk(input: {
  state: GeoState
  permission: BrowserPermission
  /** False on a browser with no Geolocation API at all. */
  supported: boolean
  /** True where a location genuinely changes what the page can show. */
  relevantPage: boolean
  now: Date
}): AskDecision {
  const { state, permission, supported, relevantPage, now } = input

  if (!supported) return { action: 'silent', reason: 'no geolocation api' }

  // The browser's denial outranks everything: the prompt would not appear and
  // the card would be a button that does nothing.
  if (permission === 'denied') return { action: 'silent', reason: 'browser has denied' }
  if (state.status === 'denied') return { action: 'silent', reason: 'visitor said no' }

  // Permission in hand. Never show the card again; just keep the fix fresh.
  if (permission === 'granted' || state.status === 'granted') {
    const fresh =
      state.fix !== null &&
      now.getTime() - new Date(state.fix.at).getTime() < FIX_STALE_HOURS * HOUR_MS
    return fresh
      ? { action: 'silent', reason: 'fix is fresh' }
      : { action: 'refresh', reason: 'permission held, fix is stale' }
  }

  // A page where the answer would not be used does not get to spend the ask.
  if (!relevantPage) return { action: 'silent', reason: 'page does not use a location' }

  if (state.askCount >= MAX_ASKS) return { action: 'silent', reason: 'asked enough' }

  if (state.status === 'dismissed' && state.lastAskedAt) {
    const waited = now.getTime() - new Date(state.lastAskedAt).getTime()
    if (waited < DISMISS_COOLDOWN_DAYS * DAY_MS) {
      return { action: 'silent', reason: 'dismissed recently' }
    }
    return { action: 'ask', reason: 'cooldown elapsed since dismissal' }
  }

  // `unavailable` is a failed attempt, not a refusal — a visitor who was
  // indoors with wifi off deserves another go.
  if (state.status === 'unavailable' && state.lastAskedAt) {
    const waited = now.getTime() - new Date(state.lastAskedAt).getTime()
    if (waited < DAY_MS) return { action: 'silent', reason: 'fix failed recently' }
    return { action: 'ask', reason: 'retry after a failed fix' }
  }

  return { action: 'ask', reason: 'never asked' }
}

/**
 * Pages where knowing the visitor's location changes what we can show them —
 * distance to campus on a listing, "homes near you" on browse, the map itself.
 *
 * Deliberately not the whole site. Asking on `/terms` is asking for a denial
 * we then have to live with everywhere.
 */
export function isLocationRelevantPage(path: string | null | undefined): boolean {
  if (!path) return false
  const clean = path.split('?')[0]
  if (clean === '/') return true
  return /^\/(homes|looking|saved|map)(\/|$)/.test(clean)
}

// ── How well do we know it ───────────────────────────────────────────────────

/**
 * A stated accuracy turned into something a reader can judge.
 *
 * The browser reports metres, and the spread is enormous: a phone with GPS
 * says 10–30m, a laptop triangulating wifi says 500–3,000m, and an IP-derived
 * fallback inside the browser can say 50,000m. Drawing all three as the same
 * dot is the "approximate pin that looks exact" mistake the listing maps had.
 */
export type GeoPrecision = 'pinpoint' | 'block' | 'neighborhood' | 'city' | 'coarse'

export function precisionOf(accuracyM: number | null | undefined): GeoPrecision {
  if (accuracyM == null || !Number.isFinite(accuracyM)) return 'coarse'
  if (accuracyM <= 50) return 'pinpoint'
  if (accuracyM <= 250) return 'block'
  if (accuracyM <= 1_500) return 'neighborhood'
  if (accuracyM <= 10_000) return 'city'
  return 'coarse'
}

export const PRECISION_LABEL: Record<GeoPrecision, string> = {
  pinpoint: 'Pinpoint (±50m)',
  block: 'Street level (±250m)',
  neighborhood: 'Neighborhood (±1.5km)',
  city: 'City level (±10km)',
  coarse: 'Very approximate',
}

// ── Browser storage ──────────────────────────────────────────────────────────
//
// Every accessor below guards on `window` and swallows its own errors: in a
// private window, or with site data blocked, `localStorage` throws on access
// rather than returning null, and a tracker must never be the thing that
// breaks a page.

const STATUS_KEY = 'hh_geo_status'
const COUNT_KEY = 'hh_geo_ask_count'
const ASKED_KEY = 'hh_geo_asked_at'
const FIX_KEY = 'hh_geo_fix'

function read(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, value)
  } catch {
    /* blocked storage: the ask simply repeats next session */
  }
}

export function readGeoState(): GeoState {
  const raw = read(STATUS_KEY)
  const status = (GEO_STATUSES as readonly string[]).includes(raw ?? '')
    ? (raw as GeoStatus)
    : null

  let fix: GeoFix | null = null
  const rawFix = read(FIX_KEY)
  if (rawFix) {
    try {
      const parsed = JSON.parse(rawFix) as Partial<GeoFix>
      if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number' && parsed.at) {
        fix = {
          lat: parsed.lat,
          lng: parsed.lng,
          accuracy_m: typeof parsed.accuracy_m === 'number' ? parsed.accuracy_m : null,
          at: parsed.at,
        }
      }
    } catch {
      /* corrupt entry reads as no fix */
    }
  }

  return {
    status,
    askCount: Number(read(COUNT_KEY)) || 0,
    lastAskedAt: read(ASKED_KEY),
    fix,
  }
}

/** Record that the card went on screen. Counts against `MAX_ASKS`. */
export function noteAsked(now = new Date()) {
  const next = (Number(read(COUNT_KEY)) || 0) + 1
  write(COUNT_KEY, String(next))
  write(ASKED_KEY, now.toISOString())
  // Shown but not answered. Overwritten the moment they click.
  if (read(STATUS_KEY) !== 'granted') write(STATUS_KEY, 'prompt')
}

export function saveGeoStatus(status: GeoStatus) {
  write(STATUS_KEY, status)
}

export function saveGeoFix(fix: GeoFix) {
  write(FIX_KEY, JSON.stringify(fix))
}

/** The fix the rest of the app may read — e.g. to sort homes by distance. */
export function currentFix(): GeoFix | null {
  return readGeoState().fix
}

// ── Talking to the browser ───────────────────────────────────────────────────

export function geolocationSupported(): boolean {
  return typeof window !== 'undefined' && 'geolocation' in navigator
}

/**
 * What the browser's permission store says, without asking anybody anything.
 *
 * `navigator.permissions` is missing on older Safari and can throw on a name
 * it does not know, so every failure reads as `unknown` — which the decision
 * above treats as "our own record is the only thing we know", not as a denial.
 */
export async function browserPermission(): Promise<BrowserPermission> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown'
  try {
    const res = await navigator.permissions.query({ name: 'geolocation' as PermissionName })
    return res.state === 'granted' || res.state === 'denied' || res.state === 'prompt'
      ? res.state
      : 'unknown'
  } catch {
    return 'unknown'
  }
}

export type AskResult = { status: GeoStatus; fix: GeoFix | null }

/**
 * Fire the native prompt and wait for the answer.
 *
 * THE ONE PLACE `getCurrentPosition` IS CALLED. Call it from a click handler,
 * never from an effect — see the header.
 */
export async function askBrowser(now = () => new Date()): Promise<AskResult> {
  if (!geolocationSupported()) return { status: 'unsupported', fix: null }

  return new Promise<AskResult>(resolve => {
    navigator.geolocation.getCurrentPosition(
      pos => {
        const fix: GeoFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy_m: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          at: new Date(pos.timestamp || now().getTime()).toISOString(),
        }
        resolve({ status: 'granted', fix })
      },
      err => {
        // PERMISSION_DENIED is the only refusal. POSITION_UNAVAILABLE and
        // TIMEOUT mean the browser tried and could not — a different thing,
        // and one worth retrying tomorrow.
        resolve({
          status: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable',
          fix: null,
        })
      },
      { enableHighAccuracy: true, timeout: FIX_TIMEOUT_MS, maximumAge: 5 * 60_000 },
    )
  })
}

// ── Reporting ────────────────────────────────────────────────────────────────

/** The timezone and language the browser hands over without being asked. */
export function browserContext(): { timezone: string | null; locale: string | null } {
  if (typeof window === 'undefined') return { timezone: null, locale: null }
  let timezone: string | null = null
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    timezone = null
  }
  return { timezone, locale: navigator.language || null }
}
