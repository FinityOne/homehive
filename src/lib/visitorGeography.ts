/**
 * Where the site's visitors actually are.
 *
 * The visitors page could already say "Tempe, AZ — 41 views". That is one line
 * of a demographic, and it is built on the weakest source we have. This module
 * is the whole model, and it exists to hold four rules that a geography
 * assembled casually always gets wrong.
 *
 * ## 1. Two sources, never mixed, never equal
 *
 * A hit can carry a location from two places:
 *
 *   • **Consented** — the browser's Geolocation API, with permission, with a
 *     stated accuracy in metres. This is where the *person* is.
 *   • **Network** — the edge network's guess from the IP. This is where their
 *     *connection* comes out, which a VPN, a phone carrier's gateway or a
 *     university's egress can put in another state. ASU's own network has
 *     historically resolved to Phoenix, Scottsdale and Tucson on the same day.
 *
 * `resolveLocation` prefers the consented one, falls back to the network one,
 * and always says which it used. Every figure built on top carries that split,
 * so nobody reads "1,100 visitors in Tempe" without seeing that 1,040 of them
 * are an IP's opinion.
 *
 * ## 2. A rate needs its denominator
 *
 * The consent rate is grants ÷ *people who were asked* — never ÷ all traffic,
 * which measures how often the card appeared as much as how persuasive it is.
 * The two are reported side by side (`grantRate` and `reach`) precisely so
 * neither can be mistaken for the other.
 *
 * ## 3. A person is counted once
 *
 * Like `visitorAnalytics.ts`: every breakdown counts distinct people across
 * the whole window, not the sum of anything daily. A visitor who browsed from
 * Tempe on Monday and from Phoenix on Thursday is one person in each of two
 * cities, and the city counts therefore do not sum to the visitor total. That
 * is correct and is stated in the UI.
 *
 * ## 4. Nothing is reported that was not measured
 *
 * No projection, no "estimated reach", no filled-in country for a hit that had
 * no location. Hits without one are counted as exactly that — `noLocation` —
 * and the coverage figure is shown next to every geographic claim. A map point
 * is never drawn at a precision the source does not support: consented points
 * are rounded to a ~110m cell before they leave the server, and network points
 * are drawn as the city-scale guesses they are.
 */

import { personKey, phoenixDay } from './listingPulse'
import { ASU_TEMPE, milesBetween, type Geo } from './listingGeo'
import { precisionOf, type GeoPrecision, type GeoStatus } from './geoConsent'

// ── Inputs ───────────────────────────────────────────────────────────────────

/** The geography fields of a `site_visits` row. A superset is fine. */
export type GeoRow = {
  id: string
  created_at: string
  anonymous_id: string | null
  session_id: string | null
  email: string | null
  device_type: string | null
  path: string | null
  property_slug: string | null

  ip_city: string | null
  ip_region: string | null
  ip_country: string | null
  ip_postal: string | null
  ip_timezone: string | null
  ip_latitude: number | null
  ip_longitude: number | null

  geo_lat: number | null
  geo_lng: number | null
  geo_accuracy_m: number | null
  geo_city: string | null
  geo_region: string | null
  geo_country: string | null
  geo_postal: string | null
  geo_neighborhood: string | null
  geo_consent: string | null

  browser_timezone: string | null
  browser_locale: string | null
}

/** One row of `visitor_geo_consent` — the per-browser record of the question. */
export type ConsentRow = {
  anonymous_id: string
  status: string
  first_asked_at: string
  decided_at: string | null
  ask_count: number
  last_lat: number | null
  last_lng: number | null
  last_accuracy_m: number | null
  city: string | null
  region: string | null
  country: string | null
  browser_timezone: string | null
  email: string | null
  updated_at: string
}

// ── Resolving one hit ────────────────────────────────────────────────────────

export type LocationSource = 'consented' | 'network' | 'none'

export type ResolvedLocation = {
  source: LocationSource
  point: Geo | null
  /** Metres, and only ever present for a consented point. */
  accuracyM: number | null
  precision: GeoPrecision | null
  city: string | null
  region: string | null
  country: string | null
  postal: string | null
  neighborhood: string | null
}

const NO_LOCATION: ResolvedLocation = {
  source: 'none',
  point: null,
  accuracyM: null,
  precision: null,
  city: null,
  region: null,
  country: null,
  postal: null,
  neighborhood: null,
}

/** On Earth, and not the `|| 0` that lands everything in the Gulf of Guinea. */
function usableCoord(lat: number | null, lng: number | null): Geo | null {
  if (lat == null || lng == null) return null
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  if (lat === 0 && lng === 0) return null
  return { lat, lng }
}

/**
 * The best location this hit has, and where it came from.
 *
 * The consented branch wins even when it carries no place names — a coordinate
 * with no reverse-geocode yet is still a better answer about where somebody is
 * than a city derived from their IP, and the map needs the point more than the
 * tables need the label.
 */
export function resolveLocation(row: GeoRow): ResolvedLocation {
  const consented = usableCoord(row.geo_lat, row.geo_lng)
  if (consented) {
    return {
      source: 'consented',
      point: consented,
      accuracyM: row.geo_accuracy_m,
      precision: precisionOf(row.geo_accuracy_m),
      city: row.geo_city,
      region: row.geo_region,
      country: row.geo_country,
      postal: row.geo_postal,
      neighborhood: row.geo_neighborhood,
    }
  }

  const network = usableCoord(row.ip_latitude, row.ip_longitude)
  const hasNetworkNames = !!(row.ip_city || row.ip_region || row.ip_country)
  if (network || hasNetworkNames) {
    return {
      source: 'network',
      point: network,
      // An IP's coordinate has no accuracy to report. Calling it "city level"
      // would be inventing a figure; it is labelled by its source instead.
      accuracyM: null,
      precision: null,
      city: row.ip_city,
      region: row.ip_region,
      country: row.ip_country,
      postal: row.ip_postal,
      neighborhood: null,
    }
  }

  return NO_LOCATION
}

/** "Tempe, Arizona, United States" from whatever parts exist. */
export function placeLabel(loc: ResolvedLocation): string | null {
  const parts = [loc.city, loc.region, loc.country].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

// ── Distance from campus ─────────────────────────────────────────────────────

/**
 * How far out a visitor is, in the bands a housing decision actually turns on.
 *
 * These are not even bands, and deliberately: the difference between 0.4 and
 * 1.2 miles from campus decides whether somebody walks, and the difference
 * between 30 and 300 miles decides nothing at all. `ASU_TEMPE` is the anchor,
 * from `listingGeo.ts`, which is the same point every listing distance is
 * measured from.
 */
export type DistanceBand =
  | 'on_campus'
  | 'walk'
  | 'bike'
  | 'short_drive'
  | 'metro'
  | 'in_state'
  | 'far'

export const DISTANCE_BANDS: readonly DistanceBand[] = [
  'on_campus', 'walk', 'bike', 'short_drive', 'metro', 'in_state', 'far',
]

export const DISTANCE_BAND_LABEL: Record<DistanceBand, string> = {
  on_campus: 'On campus (under 0.5 mi)',
  walk: 'Walking distance (0.5–1.5 mi)',
  bike: 'Biking distance (1.5–3 mi)',
  short_drive: 'Short drive (3–8 mi)',
  metro: 'Greater Phoenix (8–30 mi)',
  in_state: 'Elsewhere in the region (30–300 mi)',
  far: 'Out of the region (300+ mi)',
}

export function distanceBand(miles: number): DistanceBand {
  if (miles < 0.5) return 'on_campus'
  if (miles < 1.5) return 'walk'
  if (miles < 3) return 'bike'
  if (miles < 8) return 'short_drive'
  if (miles < 30) return 'metro'
  if (miles < 300) return 'in_state'
  return 'far'
}

export function milesFromCampus(point: Geo): number {
  return milesBetween(point, ASU_TEMPE)
}

// ── Breakdowns ───────────────────────────────────────────────────────────────

export type GeoBreakdown = {
  key: string
  label: string
  hits: number
  visitors: number
  /** Share of the located hits, 0–100. Never of all hits. */
  pct: number
  /** How many of these hits came from a consented coordinate. */
  consentedHits: number
}

type Tally = { hits: number; people: Set<string>; consented: number }

function bump(map: Map<string, Tally>, key: string, person: string, consented: boolean) {
  const e = map.get(key)
  if (e) {
    e.hits += 1
    e.people.add(person)
    if (consented) e.consented += 1
  } else {
    map.set(key, { hits: 1, people: new Set([person]), consented: consented ? 1 : 0 })
  }
}

function rank(map: Map<string, Tally>, total: number, limit: number): GeoBreakdown[] {
  return [...map.entries()]
    .map(([key, v]) => ({
      key,
      label: key,
      hits: v.hits,
      visitors: v.people.size,
      pct: total > 0 ? Math.round((v.hits / total) * 1000) / 10 : 0,
      consentedHits: v.consented,
    }))
    .sort((a, b) => b.hits - a.hits || b.visitors - a.visitors || a.label.localeCompare(b.label))
    .slice(0, limit)
}

// ── Map points ───────────────────────────────────────────────────────────────

/**
 * One dot on the admin map: a ~110m cell, not a person.
 *
 * Points are aggregated into cells before they leave the server for two
 * reasons. A thousand overlapping dots is not a map, and a dot at full
 * precision is somebody's front door rendered in a browser tab. The cell is
 * the same 3dp grid the geocode cache uses.
 */
export type MapPoint = {
  lat: number
  lng: number
  hits: number
  visitors: number
  source: LocationSource
  /** Worst (largest) accuracy radius contributing to this cell, in metres. */
  accuracyM: number | null
  label: string | null
  milesFromCampus: number
}

const CELL_DP = 3

function cellKey(point: Geo, source: LocationSource): string {
  return `${source}:${point.lat.toFixed(CELL_DP)},${point.lng.toFixed(CELL_DP)}`
}

// ── The consent funnel ───────────────────────────────────────────────────────

export type ConsentFunnel = {
  /** Visitors in the window we have any record of having asked. */
  asked: number
  granted: number
  denied: number
  dismissed: number
  /** Asked, never answered — the card was shown and the page was left. */
  pending: number
  /** Browsers with no Geolocation API, or with it switched off. */
  unsupported: number
  /** The browser agreed and then could not produce a fix. Not a refusal. */
  unavailable: number
  /** Window visitors who were never asked at all. */
  neverAsked: number
  /** granted ÷ asked, 0–100. Null when nobody has been asked yet. */
  grantRate: number | null
  /** asked ÷ window visitors, 0–100 — how far the card is reaching. */
  reach: number | null
}

// ── Output ───────────────────────────────────────────────────────────────────

export type GeoCoverage = {
  hits: number
  /** Hits whose location came from the visitor's own browser. */
  consentedHits: number
  /** Hits located only by their IP. */
  networkHits: number
  /** Hits with no location at all — no consent and no edge headers. */
  noLocationHits: number
  /** Distinct people with at least one consented coordinate. */
  consentedVisitors: number
  /** Distinct people with any location at all. */
  locatedVisitors: number
  visitors: number
  /** locatedVisitors ÷ visitors, 0–100. Null with no visitors. */
  locatedPct: number | null
}

export type DistanceRow = {
  band: DistanceBand
  label: string
  visitors: number
  hits: number
  pct: number
}

export type VisitorGeography = {
  days: number
  coverage: GeoCoverage
  consent: ConsentFunnel
  /** Countries, then regions, then cities, then neighbourhoods. */
  countries: GeoBreakdown[]
  regions: GeoBreakdown[]
  cities: GeoBreakdown[]
  neighborhoods: GeoBreakdown[]
  /** From the browser, needs no permission, and hardest to fake. */
  timezones: GeoBreakdown[]
  languages: GeoBreakdown[]
  /** How precisely the consented points are known. Empty with no consent. */
  precision: GeoBreakdown[]
  /** Only from located visitors; the bands never cover the unlocated ones. */
  distance: DistanceRow[]
  /** Median miles from campus across located visitors. Null when none. */
  medianMilesFromCampus: number | null
  /**
   * Visitors whose best-known location is inside Arizona, and those outside
   * it. `unknownRegion` is everybody we could not place — it is reported
   * rather than split between the two.
   */
  inState: number
  outOfState: number
  unknownRegion: number
  /** Cells for the map, biggest first, capped. */
  points: MapPoint[]
  /** True when `points` was cut — the map shows the busiest cells only. */
  pointsTruncated: boolean
}

const MAX_POINTS = 400

/** The region the site is for. Everything else is "out of state". */
const HOME_REGION_RE = /^(arizona|az)$/i

function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return Math.round(value * 10) / 10
}

/**
 * The whole geography of one window.
 *
 * `rows` must already be cut to the window — this function does no date
 * filtering of its own beyond the Phoenix-day set it is handed, because the
 * caller's window fetch deliberately overshoots to cover the previous period
 * for the deltas and those rows must not land in these breakdowns.
 */
export function buildVisitorGeography(input: {
  rows: GeoRow[]
  consent: ConsentRow[]
  days: number
  /** `YYYY-MM-DD` Phoenix days that make up the window. */
  windowDays: Set<string>
}): VisitorGeography {
  const { rows, consent, days, windowDays } = input

  const countries = new Map<string, Tally>()
  const regions = new Map<string, Tally>()
  const cities = new Map<string, Tally>()
  const neighborhoods = new Map<string, Tally>()
  const timezones = new Map<string, Tally>()
  const languages = new Map<string, Tally>()
  const precisions = new Map<string, Tally>()
  const cells = new Map<string, {
    lat: number; lng: number; hits: number; people: Set<string>
    source: LocationSource; accuracyM: number | null; label: string | null
  }>()

  const people = new Set<string>()
  const locatedPeople = new Set<string>()
  const consentedPeople = new Set<string>()
  /** person → their best (most recently consented, else network) point. */
  const personPoint = new Map<string, { point: Geo; source: LocationSource; at: number }>()
  const personRegion = new Map<string, { region: string | null; source: LocationSource }>()

  let hits = 0
  let consentedHits = 0
  let networkHits = 0
  let noLocationHits = 0
  let locatedHits = 0

  for (const r of rows) {
    if (!windowDays.has(phoenixDay(new Date(r.created_at)))) continue

    hits += 1
    const person = personKey(r)
    people.add(person)

    const loc = resolveLocation(r)

    if (loc.source === 'none') {
      noLocationHits += 1
    } else {
      locatedHits += 1
      locatedPeople.add(person)
      if (loc.source === 'consented') {
        consentedHits += 1
        consentedPeople.add(person)
      } else {
        networkHits += 1
      }

      if (loc.country) bump(countries, loc.country, person, loc.source === 'consented')
      if (loc.region) bump(regions, loc.region, person, loc.source === 'consented')
      if (loc.city) bump(cities, loc.city, person, loc.source === 'consented')
      if (loc.neighborhood) bump(neighborhoods, loc.neighborhood, person, loc.source === 'consented')
      if (loc.precision) bump(precisions, loc.precision, person, true)

      // A consented point always replaces a network one; between two of the
      // same kind the newer wins, because somebody's current location is the
      // interesting one.
      if (loc.point) {
        const at = new Date(r.created_at).getTime()
        const held = personPoint.get(person)
        const better =
          !held ||
          (loc.source === 'consented' && held.source !== 'consented') ||
          (loc.source === held.source && at > held.at)
        if (better) personPoint.set(person, { point: loc.point, source: loc.source, at })

        const key = cellKey(loc.point, loc.source)
        const cell = cells.get(key)
        if (cell) {
          cell.hits += 1
          cell.people.add(person)
          // Keep the widest radius in the cell: a dot must never look more
          // certain than its least certain contributor.
          if (loc.accuracyM != null) {
            cell.accuracyM = cell.accuracyM == null ? loc.accuracyM : Math.max(cell.accuracyM, loc.accuracyM)
          }
          if (!cell.label) cell.label = placeLabel(loc)
        } else {
          cells.set(key, {
            lat: Number(loc.point.lat.toFixed(CELL_DP)),
            lng: Number(loc.point.lng.toFixed(CELL_DP)),
            hits: 1,
            people: new Set([person]),
            source: loc.source,
            accuracyM: loc.accuracyM,
            label: placeLabel(loc),
          })
        }
      }

      const heldRegion = personRegion.get(person)
      if (!heldRegion || (loc.source === 'consented' && heldRegion.source !== 'consented')) {
        personRegion.set(person, { region: loc.region, source: loc.source })
      }
    }

    // Timezone and language are not a location, which is exactly why they are
    // counted over every hit rather than only the located ones: they are the
    // only geographic signal that survives a visitor saying no.
    if (r.browser_timezone) bump(timezones, r.browser_timezone, person, loc.source === 'consented')
    else if (r.ip_timezone) bump(timezones, r.ip_timezone, person, false)
    if (r.browser_locale) bump(languages, r.browser_locale, person, loc.source === 'consented')
  }

  // ── Consent ────────────────────────────────────────────────────────────────
  //
  // Counted from the per-browser consent table, restricted to the people who
  // appear in this window — a grant recorded in March is not this month's
  // grant rate. A browser with no anonymous_id never reaches that table, so
  // those visitors fall into `neverAsked`, which is the truth about them.
  const askedByStatus = new Map<GeoStatus, Set<string>>()
  for (const row of consent) {
    const person = `a:${row.anonymous_id}`
    if (!people.has(person)) continue
    const status = row.status as GeoStatus
    const set = askedByStatus.get(status) ?? new Set<string>()
    set.add(person)
    askedByStatus.set(status, set)
  }
  const count = (s: GeoStatus) => askedByStatus.get(s)?.size ?? 0
  const granted = count('granted')
  const denied = count('denied')
  const dismissed = count('dismissed')
  const pending = count('prompt')
  const unsupported = count('unsupported')
  const unavailable = count('unavailable')
  // `unsupported` is not an ask: nothing was shown and nobody decided
  // anything, so including it would deflate the grant rate with browsers that
  // were never in a position to say yes.
  const asked = granted + denied + dismissed + pending + unavailable

  const consentFunnel: ConsentFunnel = {
    asked,
    granted,
    denied,
    dismissed,
    pending,
    unsupported,
    unavailable,
    neverAsked: Math.max(0, people.size - asked - unsupported),
    grantRate: asked > 0 ? Math.round((granted / asked) * 1000) / 10 : null,
    reach: people.size > 0 ? Math.round((asked / people.size) * 1000) / 10 : null,
  }

  // ── Distance ───────────────────────────────────────────────────────────────

  const bandPeople = new Map<DistanceBand, Set<string>>()
  const bandHits = new Map<DistanceBand, number>()
  const distances: number[] = []
  for (const [person, held] of personPoint) {
    const miles = milesFromCampus(held.point)
    distances.push(miles)
    const band = distanceBand(miles)
    const set = bandPeople.get(band) ?? new Set<string>()
    set.add(person)
    bandPeople.set(band, set)
  }
  // Hits per band are counted from the cells so a person who moved between
  // bands contributes their page views to each, rather than all of them to
  // whichever band their latest point fell in.
  for (const cell of cells.values()) {
    const band = distanceBand(milesFromCampus({ lat: cell.lat, lng: cell.lng }))
    bandHits.set(band, (bandHits.get(band) ?? 0) + cell.hits)
  }

  const locatedWithPoint = personPoint.size
  const distance: DistanceRow[] = DISTANCE_BANDS.map(band => {
    const visitors = bandPeople.get(band)?.size ?? 0
    return {
      band,
      label: DISTANCE_BAND_LABEL[band],
      visitors,
      hits: bandHits.get(band) ?? 0,
      pct: locatedWithPoint > 0 ? Math.round((visitors / locatedWithPoint) * 1000) / 10 : 0,
    }
  }).filter(r => r.visitors > 0 || r.hits > 0)

  // ── In state ───────────────────────────────────────────────────────────────

  let inState = 0
  let outOfState = 0
  for (const person of people) {
    const held = personRegion.get(person)
    if (!held || !held.region) continue
    if (HOME_REGION_RE.test(held.region.trim())) inState += 1
    else outOfState += 1
  }

  // ── Points ─────────────────────────────────────────────────────────────────

  const allPoints: MapPoint[] = [...cells.values()]
    .map(c => ({
      lat: c.lat,
      lng: c.lng,
      hits: c.hits,
      visitors: c.people.size,
      source: c.source,
      accuracyM: c.accuracyM,
      label: c.label,
      milesFromCampus: Math.round(milesFromCampus({ lat: c.lat, lng: c.lng }) * 10) / 10,
    }))
    .sort((a, b) => b.hits - a.hits || b.visitors - a.visitors)

  return {
    days,
    coverage: {
      hits,
      consentedHits,
      networkHits,
      noLocationHits,
      consentedVisitors: consentedPeople.size,
      locatedVisitors: locatedPeople.size,
      visitors: people.size,
      locatedPct: people.size > 0 ? Math.round((locatedPeople.size / people.size) * 1000) / 10 : null,
    },
    consent: consentFunnel,
    countries: rank(countries, locatedHits, 8),
    regions: rank(regions, locatedHits, 8),
    cities: rank(cities, locatedHits, 10),
    neighborhoods: rank(neighborhoods, locatedHits, 8),
    timezones: rank(timezones, hits, 8),
    languages: rank(languages, hits, 6),
    precision: rank(precisions, consentedHits, 5),
    distance,
    medianMilesFromCampus: median([...distances].sort((a, b) => a - b)),
    inState,
    outOfState,
    unknownRegion: Math.max(0, people.size - inState - outOfState),
    points: allPoints.slice(0, MAX_POINTS),
    pointsTruncated: allPoints.length > MAX_POINTS,
  }
}

/** The all-time consent picture, straight from the per-browser table. */
export type ConsentLifetime = {
  browsers: number
  granted: number
  denied: number
  dismissed: number
  pending: number
  unsupported: number
  unavailable: number
  grantRate: number | null
  /** Browsers holding a usable coordinate right now. */
  withFix: number
  /** Of those, how many we can also put a name to. */
  identified: number
}

export function summariseConsent(rows: ConsentRow[]): ConsentLifetime {
  const by = (s: string) => rows.filter(r => r.status === s).length
  const granted = by('granted')
  const denied = by('denied')
  const dismissed = by('dismissed')
  const pending = by('prompt')
  const unsupported = by('unsupported')
  const unavailable = by('unavailable')
  const asked = granted + denied + dismissed + pending + unavailable
  return {
    browsers: rows.length,
    granted,
    denied,
    dismissed,
    pending,
    unsupported,
    unavailable,
    grantRate: asked > 0 ? Math.round((granted / asked) * 1000) / 10 : null,
    withFix: rows.filter(r => usableCoord(r.last_lat, r.last_lng) !== null).length,
    identified: rows.filter(r => r.email && usableCoord(r.last_lat, r.last_lng) !== null).length,
  }
}
