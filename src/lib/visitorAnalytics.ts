// What the admin visitors page is actually asking of the traffic log.
//
// The page used to answer one question — "who came by?" — as a flat list of the
// last 1,500 hits. Three things were wrong with that:
//
//   • "Total hits" was the length of the fetch, not the traffic. Raise the limit
//     and the number went up; the site had not got busier.
//   • There was no sense of time. 400 hits is a great month and an alarming
//     quarter, and the list could not tell you which one you were looking at.
//   • Every visitor ever rendered in one table, so the page got slower every
//     week and nobody could find a specific one.
//
// This module is the model behind the rebuilt page. It is pure: it takes counted
// rows and returns figures, a day series and breakdowns. The route and the UI
// both reason about the same rules, and nothing here touches the database.
//
// Two rules are load-bearing:
//
//   • A unique visitor is a PERSON, counted distinctly across the WHOLE window —
//     never the sum of the daily uniques, which counts a student who came back
//     on Tuesday and Thursday as two people. The day series still carries a
//     per-day unique count because the shape of it is interesting, but the
//     headline figure is computed over the window in one pass, and the two are
//     deliberately not expected to add up.
//   • Days are bucketed in America/Phoenix, the same boundary rent and late
//     fees use. Bucketing by UTC files a 6pm Phoenix visit under tomorrow.
//
// Every delta is measured against the equal window immediately before this one.
// When that window has no traffic at all there is no percentage to report and
// the delta is null — "+100%" against zero is a fabricated figure.

import { personKey, phoenixDay, windowDayKeys } from './listingPulse'

// ── Windows ──────────────────────────────────────────────────────────────────

/**
 * The windows the page offers.
 *
 * 30 is the default: it is long enough that a quiet Tuesday does not read as a
 * dead site, and it is the window the listing-performance page judges on, so
 * the two screens can be held against each other. 7 is there for "what is
 * happening right now", 90 for "is this a trend or a week".
 */
export const VISITOR_WINDOWS = [7, 30, 90] as const
export type VisitorWindow = (typeof VISITOR_WINDOWS)[number]
export const DEFAULT_VISITOR_WINDOW: VisitorWindow = 30

export function parseWindow(raw: string | null): VisitorWindow {
  const n = Number(raw)
  return (VISITOR_WINDOWS as readonly number[]).includes(n)
    ? (n as VisitorWindow)
    : DEFAULT_VISITOR_WINDOW
}

// ── Inputs ───────────────────────────────────────────────────────────────────

/** The fields the analytics need. A superset of these is fine. */
export type AnalyticsRow = {
  id: string
  created_at: string
  anonymous_id: string | null
  session_id: string | null
  ip: string | null
  ip_city: string | null
  ip_region: string | null
  ip_country: string | null
  email: string | null
  path: string | null
  device_type: string | null
  utm_source: string | null
  referrer: string | null
}

export type AnalyticsInput = {
  /** Hits covering this window AND the previous equal window. Any order. */
  rows: AnalyticsRow[]
  days: VisitorWindow
  now: Date
  /**
   * Lifetime first-hit timestamp per person key, from the whole log — not just
   * the fetched window. Without it a returning visitor whose first visit was in
   * March would be counted as "new" the moment they came back.
   */
  firstSeen: Map<string, string>
}

// ── Output ───────────────────────────────────────────────────────────────────

export type Metric = {
  value: number
  prev: number
  /** Fractional change vs the previous equal window; null when prev was zero. */
  deltaPct: number | null
}

export type VisitorDay = {
  /** `YYYY-MM-DD` in America/Phoenix. */
  date: string
  /** "Mon 3" — the axis tick. */
  label: string
  /** "Monday, Nov 3" — the tooltip. */
  full: string
  hits: number
  /** Distinct people seen on this day. Daily uniques never sum to the window's. */
  visitors: number
  newVisitors: number
}

export type Breakdown = {
  key: string
  label: string
  hits: number
  visitors: number
  /** Share of the window's hits, 0–100. */
  pct: number
}

export type VisitorAnalytics = {
  days: VisitorWindow
  /** Oldest → newest, one entry per day in the window, zero-filled. */
  series: VisitorDay[]
  hits: Metric
  visitors: Metric
  /** Visitors whose first-ever hit on the site landed inside this window. */
  newVisitors: Metric
  /** Visitors who told us who they are (email captured at any point). */
  identified: Metric
  /** Window visitors who had been here before it started. */
  returningVisitors: number
  /** Hits ÷ visitors — how deep a typical visit goes. Null with no visitors. */
  pagesPerVisitor: number | null
  /** Share of window visitors with an email, 0–100. */
  identifiedPct: number
  busiestDay: VisitorDay | null
  topPaths: Breakdown[]
  topSources: Breakdown[]
  devices: Breakdown[]
  topLocations: Breakdown[]
}

/** Figures that are not about a window: the whole log, since the first hit. */
export type LifetimeStats = {
  hits: number
  visitors: number
  identified: number
  firstHit: string | null
  /** True when the log was long enough to hit the read cap, so counts are floors. */
  truncated: boolean
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000

function metric(value: number, prev: number): Metric {
  return { value, prev, deltaPct: prev > 0 ? (value - prev) / prev : null }
}

function dayLabels(key: string): { label: string; full: string } {
  // Noon UTC read back as UTC: the date cannot shift under the admin's own
  // timezone the way a midnight timestamp can.
  const d = new Date(`${key}T12:00:00Z`)
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
  const day = d.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'UTC' })
  return {
    label: `${weekday} ${day}`,
    full: d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }),
  }
}

/** Where a hit came from, in one label: campaign tag, else referring host, else Direct. */
export function sourceLabel(row: Pick<AnalyticsRow, 'utm_source' | 'referrer'>): string {
  if (row.utm_source) return row.utm_source
  if (!row.referrer) return 'Direct'
  try {
    const host = new URL(row.referrer).hostname.replace(/^www\./, '')
    return host || 'Direct'
  } catch {
    return 'Direct'
  }
}

export function locationLabel(row: Pick<AnalyticsRow, 'ip_city' | 'ip_region' | 'ip_country'>): string | null {
  return [row.ip_city, row.ip_region, row.ip_country].filter(Boolean).join(', ') || null
}

/**
 * Collapse a path to the thing it is, so `/homes/casa-del-rio` and
 * `/homes/vista-verde` read as one row ("a listing page") instead of as the
 * long tail that buries every other page in the table.
 */
export function pathGroup(path: string | null): string {
  if (!path) return '(unknown)'
  const clean = path.split('?')[0].replace(/\/+$/, '') || '/'
  if (clean === '/') return '/ (home)'
  const parts = clean.split('/').filter(Boolean)
  // Two-segment paths under a known collection are one instance of that
  // collection; deeper admin/portal paths keep their first two segments.
  if (parts.length >= 2) return `/${parts[0]}/…`
  return `/${parts[0]}`
}

function rank(
  counts: Map<string, { hits: number; people: Set<string> }>,
  totalHits: number,
  limit: number
): Breakdown[] {
  return [...counts.entries()]
    .map(([key, v]) => ({
      key,
      label: key,
      hits: v.hits,
      visitors: v.people.size,
      pct: totalHits > 0 ? Math.round((v.hits / totalHits) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.hits - a.hits || a.label.localeCompare(b.label))
    .slice(0, limit)
}

function bump(
  map: Map<string, { hits: number; people: Set<string> }>,
  key: string,
  person: string
) {
  const e = map.get(key)
  if (e) {
    e.hits += 1
    e.people.add(person)
  } else {
    map.set(key, { hits: 1, people: new Set([person]) })
  }
}

// ── The model ────────────────────────────────────────────────────────────────

export function buildVisitorAnalytics(input: AnalyticsInput): VisitorAnalytics {
  const { rows, days, now, firstSeen } = input

  const keys = windowDayKeys(now, days)
  const prevKeys = windowDayKeys(now, days, days)
  const inWindow = new Set(keys)
  const inPrev = new Set(prevKeys)

  const perDay = new Map<string, { hits: number; people: Set<string>; fresh: Set<string> }>()
  for (const k of keys) perDay.set(k, { hits: 0, people: new Set(), fresh: new Set() })

  // Window totals, counted over the whole window rather than summed per day.
  let hits = 0
  let prevHits = 0
  const people = new Set<string>()
  const prevPeople = new Set<string>()
  const identified = new Set<string>()
  const prevIdentified = new Set<string>()
  const fresh = new Set<string>()
  const prevFresh = new Set<string>()

  const paths = new Map<string, { hits: number; people: Set<string> }>()
  const sources = new Map<string, { hits: number; people: Set<string> }>()
  const devices = new Map<string, { hits: number; people: Set<string> }>()
  const locations = new Map<string, { hits: number; people: Set<string> }>()

  for (const r of rows) {
    const day = phoenixDay(new Date(r.created_at))
    const person = personKey(r)
    const firstEver = firstSeen.get(person)
    const isNew = firstEver ? inWindow.has(phoenixDay(new Date(firstEver))) : true
    const wasNewInPrev = firstEver ? inPrev.has(phoenixDay(new Date(firstEver))) : false

    if (inPrev.has(day)) {
      prevHits += 1
      prevPeople.add(person)
      if (r.email) prevIdentified.add(person)
      if (wasNewInPrev) prevFresh.add(person)
      continue
    }
    if (!inWindow.has(day)) continue

    hits += 1
    people.add(person)
    if (r.email) identified.add(person)
    if (isNew) fresh.add(person)

    const bucket = perDay.get(day)!
    bucket.hits += 1
    bucket.people.add(person)
    if (isNew && firstEver && phoenixDay(new Date(firstEver)) === day) bucket.fresh.add(person)

    bump(paths, pathGroup(r.path), person)
    bump(sources, sourceLabel(r), person)
    bump(devices, r.device_type || 'unknown', person)
    const loc = locationLabel(r)
    if (loc) bump(locations, loc, person)
  }

  const series: VisitorDay[] = keys.map(k => {
    const b = perDay.get(k)!
    return {
      date: k,
      ...dayLabels(k),
      hits: b.hits,
      visitors: b.people.size,
      newVisitors: b.fresh.size,
    }
  })

  const busiestDay = series.reduce<VisitorDay | null>(
    (best, d) => (d.hits > 0 && (!best || d.hits > best.hits) ? d : best),
    null
  )

  return {
    days,
    series,
    hits: metric(hits, prevHits),
    visitors: metric(people.size, prevPeople.size),
    newVisitors: metric(fresh.size, prevFresh.size),
    identified: metric(identified.size, prevIdentified.size),
    returningVisitors: people.size - fresh.size,
    pagesPerVisitor: people.size > 0 ? Math.round((hits / people.size) * 10) / 10 : null,
    identifiedPct: people.size > 0 ? Math.round((identified.size / people.size) * 100) : 0,
    busiestDay,
    topPaths: rank(paths, hits, 6),
    topSources: rank(sources, hits, 6),
    devices: rank(devices, hits, 4),
    topLocations: rank(locations, hits, 6),
  }
}

/** The oldest timestamp the window needs fetched: this window plus the one before it. */
export function windowFetchStart(now: Date, days: VisitorWindow): Date {
  const oldestKey = windowDayKeys(now, days, days)[0]
  // Phoenix is UTC−7 year round, so the Phoenix day starts at 07:00Z.
  return new Date(`${oldestKey}T07:00:00Z`)
}

export { DAY_MS }
