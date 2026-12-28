// Server-only data access for the visitor-tracking system.
// site_visits has RLS that blocks anon reads, so every read here goes through
// the service-role key. Never import this into a client component.

import { createClient } from '@supabase/supabase-js'

import { personKey } from './listingPulse'
import {
  milesFromCampus,
  placeLabel,
  resolveLocation,
  type ConsentRow,
  type LocationSource,
} from './visitorGeography'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export type SiteVisit = {
  id: string
  created_at: string
  anonymous_id: string | null
  session_id: string | null
  path: string | null
  property_slug: string | null
  referrer: string | null
  utm_source: string | null
  utm_medium: string | null
  utm_campaign: string | null
  utm_content: string | null
  ip: string | null
  ip_country: string | null
  ip_region: string | null
  ip_city: string | null
  user_agent: string | null
  device_type: string | null
  email: string | null
  full_name: string | null
  identified_via: string | null
  identified_at: string | null

  // ── Geography ──────────────────────────────────────────────────────────────
  // Two sources that are never mixed: `ip_*` is the edge network's guess from
  // the IP, `geo_*` is the browser's own answer with the visitor's permission.
  // `src/lib/visitorGeography.ts` owns the rule for preferring one over the
  // other and always reports which one it used.
  ip_postal: string | null
  ip_timezone: string | null
  ip_continent: string | null
  ip_latitude: number | null
  ip_longitude: number | null

  geo_lat: number | null
  geo_lng: number | null
  geo_accuracy_m: number | null
  geo_captured_at: string | null
  geo_city: string | null
  geo_region: string | null
  geo_country: string | null
  geo_postal: string | null
  geo_neighborhood: string | null
  /** What the visitor said when asked. See `GeoStatus` in `geoConsent.ts`. */
  geo_consent: string | null

  browser_timezone: string | null
  browser_locale: string | null
}

// A visitor = all hits sharing one anonymous_id (falls back to ip when cookie absent).
export type Visitor = {
  key: string
  anonymous_id: string | null
  email: string | null
  full_name: string | null
  identified_via: string | null
  ip: string | null
  ip_location: string | null
  device_type: string | null
  first_seen: string
  last_seen: string
  visit_count: number
  utm_source: string | null
  utm_campaign: string | null
  paths: string[]
  visits: SiteVisit[]

  // ── Where this person is, as well as we know it ────────────────────────────
  // `ip_location` above is kept as the IP's own guess, unmixed. These carry
  // the *resolved* answer and, crucially, which source produced it — a city
  // shown without that is an IP's opinion passing as a fact.
  /** "Tempe, Arizona, United States", from the best source available. */
  location: string | null
  location_source: LocationSource
  /** What they said when asked. Null means we have no record of asking. */
  geo_consent: string | null
  /** Rounded to a ~110m cell before it ever leaves the server. */
  point: { lat: number; lng: number } | null
  miles_from_campus: number | null
  /** The browser's own timezone — no permission, hard to fake. */
  timezone: string | null
  browser_locale: string | null
  /** Metres, and only ever from a consented fix. */
  accuracy_m: number | null
}

// `getRecentVisits(limit)` used to live here and is deliberately gone: its one
// caller rendered `visits.length` as "total hits", which made the headline
// figure a property of the fetch size. Read a window with `getVisitsSince` or
// the whole log with `getVisitIndex` — both of those can be counted honestly.

// Group raw hits into per-visitor journeys (most recently active first).
export function groupVisitors(visits: SiteVisit[]): Visitor[] {
  const map = new Map<string, Visitor>()

  // Oldest → newest so first_seen / utm-first-touch land correctly.
  const ordered = [...visits].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  )

  for (const v of ordered) {
    const key = v.anonymous_id || `ip:${v.ip ?? 'unknown'}`
    const loc = [v.ip_city, v.ip_region, v.ip_country].filter(Boolean).join(', ') || null

    // The resolved answer, which may come from the browser or from the IP.
    const resolved = resolveLocation(v)
    const place = placeLabel(resolved)
    // Rounded to the same ~110m cell the map draws, here rather than in the
    // UI: a full-precision coordinate must not be in the API response at all.
    const point = resolved.point
      ? { lat: Number(resolved.point.lat.toFixed(3)), lng: Number(resolved.point.lng.toFixed(3)) }
      : null
    const miles = resolved.point ? Math.round(milesFromCampus(resolved.point) * 10) / 10 : null

    const existing = map.get(key)

    if (!existing) {
      map.set(key, {
        key,
        anonymous_id: v.anonymous_id,
        email: v.email,
        full_name: v.full_name,
        identified_via: v.identified_via,
        ip: v.ip,
        ip_location: loc,
        device_type: v.device_type,
        first_seen: v.created_at,
        last_seen: v.created_at,
        visit_count: 1,
        utm_source: v.utm_source,
        utm_campaign: v.utm_campaign,
        paths: v.path ? [v.path] : [],
        visits: [v],
        location: place,
        location_source: resolved.source,
        geo_consent: v.geo_consent,
        point,
        miles_from_campus: miles,
        timezone: v.browser_timezone || v.ip_timezone,
        browser_locale: v.browser_locale,
        accuracy_m: resolved.accuracyM,
      })
    } else {
      existing.last_seen = v.created_at
      existing.visit_count += 1
      existing.visits.push(v)
      if (v.path) existing.paths.push(v.path)
      // Keep the freshest known identity / IP / device.
      if (v.email) {
        existing.email = v.email
        existing.full_name = v.full_name ?? existing.full_name
        existing.identified_via = v.identified_via ?? existing.identified_via
      }
      if (v.ip) existing.ip = v.ip
      if (loc) existing.ip_location = loc
      if (v.device_type) existing.device_type = v.device_type

      // A consented location replaces a network one outright, and between two
      // of the same kind the newer wins — we are iterating oldest to newest,
      // so "newer" is simply "later in this loop". A network guess must never
      // overwrite a coordinate the visitor actually gave us.
      const upgrade =
        resolved.source === 'consented' ||
        (resolved.source === 'network' && existing.location_source !== 'consented')
      if (upgrade && resolved.source !== 'none') {
        existing.location_source = resolved.source
        if (place) existing.location = place
        if (point) {
          existing.point = point
          existing.miles_from_campus = miles
        }
        existing.accuracy_m = resolved.accuracyM
      }
      // The latest answer on record, including a later refusal.
      if (v.geo_consent) existing.geo_consent = v.geo_consent
      if (v.browser_timezone || v.ip_timezone) existing.timezone = v.browser_timezone || v.ip_timezone
      if (v.browser_locale) existing.browser_locale = v.browser_locale
    }
  }

  return [...map.values()].sort(
    (a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime()
  )
}

// ── Windowed + lifetime reads ────────────────────────────────────────────────
//
// The admin page used to fetch the last 1,500 hits and call that length "total
// hits", which made the headline figure a property of the fetch rather than of
// the traffic. These two reads replace that: one pulls every hit in a
// window (so a count means something), the other pulls the whole log at a few
// columns (so "new visitor" can mean *new to the site*, not new to the fetch).
//
// Both page through PostgREST in 1,000-row chunks because a single `.limit()`
// is capped server-side, and both stop at a hard cap so one pathological
// crawler cannot turn an admin page load into a half-million-row download.
// When a read hits that cap it says so, and the page reports its lifetime
// counts as floors rather than quietly under-reporting them.

const CHUNK = 1000
const MAX_CHUNKS = 60

/** Every hit at or after `start`, newest first. */
export async function getVisitsSince(
  start: Date
): Promise<{ visits: SiteVisit[]; truncated: boolean }> {
  const out: SiteVisit[] = []
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const { data, error } = await admin
      .from('site_visits')
      .select('*')
      .gte('created_at', start.toISOString())
      .order('created_at', { ascending: false })
      .range(i * CHUNK, i * CHUNK + CHUNK - 1)

    if (error) {
      console.error('Error fetching site_visits window:', error)
      return { visits: out, truncated: true }
    }
    const rows = (data ?? []) as SiteVisit[]
    out.push(...rows)
    if (rows.length < CHUNK) return { visits: out, truncated: false }
  }
  return { visits: out, truncated: true }
}

export type VisitIndex = {
  /** Person key → their first-ever hit, ISO. */
  firstSeen: Map<string, string>
  totalHits: number
  identified: number
  firstHit: string | null
  truncated: boolean
}

/**
 * The whole log at five columns: enough to know how many hits the site has ever
 * taken, how many distinct people that was, and when each of them first
 * arrived. Deliberately excludes IP, path and user-agent — this read exists to
 * be cheap, and none of it is ever rendered.
 */
export async function getVisitIndex(): Promise<VisitIndex> {
  const firstSeen = new Map<string, string>()
  const identifiedKeys = new Set<string>()
  let totalHits = 0
  let firstHit: string | null = null
  let truncated = true

  for (let i = 0; i < MAX_CHUNKS; i++) {
    const { data, error } = await admin
      .from('site_visits')
      .select('id, created_at, anonymous_id, session_id, email')
      .order('created_at', { ascending: true })
      .range(i * CHUNK, i * CHUNK + CHUNK - 1)

    if (error) {
      console.error('Error fetching site_visits index:', error)
      break
    }
    const rows = (data ?? []) as Array<
      Pick<SiteVisit, 'id' | 'created_at' | 'anonymous_id' | 'session_id' | 'email'>
    >
    for (const r of rows) {
      totalHits += 1
      if (!firstHit) firstHit = r.created_at
      const key = personKey(r)
      // Ascending order, so the first sighting of a key IS their first hit.
      if (!firstSeen.has(key)) firstSeen.set(key, r.created_at)
      if (r.email) identifiedKeys.add(key)
    }
    if (rows.length < CHUNK) {
      truncated = false
      break
    }
  }

  return { firstSeen, totalHits, identified: identifiedKeys.size, firstHit, truncated }
}

// ── Location consent ─────────────────────────────────────────────────────────
//
// One row per browser, holding what it said when asked and the last position
// it shared. Read whole rather than windowed, because this is the denominator
// of the consent rate and because it is small: one row per browser that has
// ever seen the card, not one per page view.
//
// It is read with the service role and never leaves this process with its
// coordinates intact — `buildVisitorGeography` rounds every point to a ~110m
// cell before the API responds with it.

export async function getConsentRows(): Promise<{ rows: ConsentRow[]; truncated: boolean }> {
  const out: ConsentRow[] = []
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const { data, error } = await admin
      .from('visitor_geo_consent')
      .select('anonymous_id, status, first_asked_at, decided_at, ask_count, last_lat, last_lng, last_accuracy_m, city, region, country, browser_timezone, email, updated_at')
      .order('updated_at', { ascending: false })
      .range(i * CHUNK, i * CHUNK + CHUNK - 1)

    if (error) {
      console.error('Error fetching visitor_geo_consent:', error)
      return { rows: out, truncated: true }
    }
    const rows = (data ?? []) as ConsentRow[]
    out.push(...rows)
    if (rows.length < CHUNK) return { rows: out, truncated: false }
  }
  return { rows: out, truncated: true }
}
