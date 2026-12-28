// site_visits holds visitor IPs + emails (PII), so this endpoint is admin-only.
//
// It answers three different questions in one response, because they are read
// together and splitting them would make the page paint in three stages:
//
//   • `analytics` — the window's figures, day series and breakdowns, measured
//     against the equal window before it. Rules live in `visitorAnalytics.ts`.
//   • `lifetime` — the whole log, so "this month" has something to sit against.
//   • `visitors` + `page` — ONE page of the visitor table. The journey (the
//     per-hit list) is attached only to the rows on that page; sending every
//     hit for every visitor was most of the old payload.
//
// Paging and searching are server-side. The page used to ship every visitor to
// the browser and filter there, which got slower every week and meant the
// figures at the top were bounded by the fetch limit rather than by the traffic.

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import {
  getVisitsSince,
  getVisitIndex,
  getConsentRows,
  groupVisitors,
  type SiteVisit,
  type Visitor,
  type VisitIndex,
} from '@/lib/visits'
import {
  buildVisitorGeography,
  summariseConsent,
  type ConsentRow,
} from '@/lib/visitorGeography'
import { phoenixDay } from '@/lib/listingPulse'
import {
  buildVisitorAnalytics,
  parseWindow,
  windowFetchStart,
  type VisitorWindow,
} from '@/lib/visitorAnalytics'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

/** Hits shown inside one visitor's journey. A crawler can have thousands. */
const MAX_JOURNEY_HITS = 60

const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_PAGE_SIZE = 25

/**
 * Clicking "next page" must not re-scan the log. Reads are cached per window
 * for a minute — long enough to make paging, searching and sorting free, short
 * enough that ↻ Refresh after the cache expires shows live traffic. The window
 * rows and the lifetime index are cached separately because the index is the
 * same work for every window.
 */
const TTL_MS = 60_000
type Cached<T> = { at: number; value: T }
const windowCache = new Map<VisitorWindow, Cached<{ visits: SiteVisit[]; truncated: boolean }>>()
let indexCache: Cached<VisitIndex> | null = null
/** One row per browser that has seen the location card. Window-independent. */
let consentCache: Cached<{ rows: ConsentRow[]; truncated: boolean }> | null = null

function fresh<T>(c: Cached<T> | null | undefined): T | null {
  return c && Date.now() - c.at < TTL_MS ? c.value : null
}

async function loadWindow(days: VisitorWindow, now: Date) {
  const hit = fresh(windowCache.get(days))
  if (hit) return hit
  const value = await getVisitsSince(windowFetchStart(now, days))
  windowCache.set(days, { at: Date.now(), value })
  return value
}

async function loadIndex() {
  const hit = fresh(indexCache)
  if (hit) return hit
  const value = await getVisitIndex()
  indexCache = { at: Date.now(), value }
  return value
}

async function loadConsent() {
  const hit = fresh(consentCache)
  if (hit) return hit
  const value = await getConsentRows()
  consentCache = { at: Date.now(), value }
  return value
}

function matchesQuery(v: Visitor, q: string): boolean {
  return [
    v.email, v.full_name, v.ip, v.ip_location, v.utm_source, v.utm_campaign,
    // Searchable by the resolved place and by timezone, so "Chicago",
    // "America/Denver" and "California" all find the visitors behind them.
    v.location, v.timezone, v.browser_locale, v.geo_consent,
    ...v.paths,
  ].some(field => field?.toLowerCase().includes(q))
}

export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()
  if (profile?.role !== 'admin') {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const params = new URL(req.url).searchParams
  const days = parseWindow(params.get('window'))
  const filter = params.get('filter') === 'identified' ? 'identified' : 'all'
  const query = (params.get('q') || '').trim().toLowerCase()
  const requestedSize = Number(params.get('pageSize'))
  const pageSize = (PAGE_SIZES as readonly number[]).includes(requestedSize)
    ? requestedSize
    : DEFAULT_PAGE_SIZE
  const requestedPage = Math.max(1, Math.floor(Number(params.get('page')) || 1))

  const now = new Date()
  const [{ visits, truncated }, index, consent] = await Promise.all([
    loadWindow(days, now),
    loadIndex(),
    loadConsent(),
  ])

  const analytics = buildVisitorAnalytics({
    rows: visits,
    days,
    now,
    firstSeen: index.firstSeen,
  })

  // The table lists the people active in the selected window — the same
  // population the figures above it describe. `visits` also covers the previous
  // window (the deltas need it), so the list is cut back to the window itself.
  const windowDates = new Set(analytics.series.map(d => d.date))
  const windowVisits = visits.filter(v => windowDates.has(phoenixDay(new Date(v.created_at))))

  // Geography is built from the same window as the figures above it. It is
  // handed `visits` (which overshoots into the previous window for the deltas)
  // plus the day set, and filters internally — see the note on that function.
  const geography = buildVisitorGeography({
    rows: visits,
    consent: consent.rows,
    days,
    windowDays: windowDates,
  })

  const all = groupVisitors(windowVisits)
  const filtered = all.filter(v => {
    if (filter === 'identified' && !v.email) return false
    if (query && !matchesQuery(v, query)) return false
    return true
  })

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(requestedPage, totalPages)
  const start = (page - 1) * pageSize

  // Only this page's rows carry their journey, and only the newest hits of it.
  const rows = filtered.slice(start, start + pageSize).map(v => ({
    ...v,
    visits: v.visits
      .slice()
      .reverse()
      .slice(0, MAX_JOURNEY_HITS)
      .map(h => ({
        id: h.id,
        created_at: h.created_at,
        path: h.path,
        property_slug: h.property_slug,
        referrer: h.referrer,
        utm_source: h.utm_source,
        utm_campaign: h.utm_campaign,
      })),
    journeyTruncated: v.visits.length > MAX_JOURNEY_HITS,
  }))

  return Response.json({
    window: days,
    analytics,
    geography,
    // The consent picture since the card went up, which is what tells you
    // whether the ask is working — a 30-day grant rate on a week-old feature
    // is a rate over whoever happened to visit last week.
    consentLifetime: summariseConsent(consent.rows),
    consentTruncated: consent.truncated,
    lifetime: {
      hits: index.totalHits,
      visitors: index.firstSeen.size,
      identified: index.identified,
      firstHit: index.firstHit,
      truncated: index.truncated,
    },
    visitors: rows,
    page: {
      page,
      pageSize,
      pageSizes: PAGE_SIZES,
      total: filtered.length,
      totalPages,
      // How many of the window's visitors the filter/search removed.
      unfilteredTotal: all.length,
    },
    windowTruncated: truncated,
  })
}
