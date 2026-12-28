// Turning a coordinate into a place name, without a key and without abuse.
//
// A latitude and longitude is not a demographic. "33.4255, -111.9400" tells an
// admin nothing; "Tempe, Arizona" tells them the visitor is local, and
// "Chandler, Arizona" tells them they are a 20-minute drive out. So every
// consented fix is reverse-geocoded once and the answer is stored beside it.
//
// ## Why Nominatim, and what that obliges us to do
//
// The rest of the app's mapping is keyless on purpose (OpenFreeMap tiles,
// OpenStreetMap data — see `src/lib/mapChrome.ts`), and reverse geocoding
// follows the same rule: OSM's own Nominatim, no account, no key, no bill.
//
// The price is its usage policy: roughly one request per second, a real
// User-Agent identifying the application, and no bulk querying. A page view is
// not allowed to cost a request, so:
//
//   • **Every lookup is cached in `geocode_cache`**, keyed on the coordinate
//     rounded to three decimal places — about a 110m cell. One cell serves
//     every visitor in a block, forever. It also means the cache itself cannot
//     be used to recover anybody's exact position.
//   • **Failures are cached too**, for a week, so an unmapped cell is not
//     re-asked on every hit.
//   • **Nothing here ever blocks a response.** The tracker awaits it, but with
//     a hard timeout, and a timeout simply means the row keeps its coordinate
//     and gets its place name the next time that cell is seen.
//
// Server-only: it writes to a table and sets a User-Agent. Do not import it
// into a client component.

export type GeoPlace = {
  city: string | null
  region: string | null
  country: string | null
  country_code: string | null
  postal: string | null
  neighborhood: string | null
  display_name: string | null
}

export const EMPTY_PLACE: GeoPlace = {
  city: null,
  region: null,
  country: null,
  country_code: null,
  postal: null,
  neighborhood: null,
  display_name: null,
}

/** 110m-ish. Fine enough to name a neighbourhood, coarse enough to hide a door. */
const CELL_DP = 3

/** A cell whose lookup failed is retried after this long, not on the next hit. */
const FAILURE_TTL_MS = 7 * 86_400_000

const LOOKUP_TIMEOUT_MS = 2_500

/**
 * The cache key for a coordinate: both parts rounded to 3dp.
 *
 * Pure, and exported because the verify script holds it to the rounding — a
 * cell key built at full precision would make the cache a per-visitor table
 * and send one Nominatim request per page view.
 */
export function geoCell(lat: number, lng: number): string {
  return `${lat.toFixed(CELL_DP)},${lng.toFixed(CELL_DP)}`
}

/** A coordinate that is actually on Earth, and is not Null Island. */
export function isRealCoordinate(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' && typeof lng === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
    // (0, 0) is in the Gulf of Guinea and is what a missing coordinate looks
    // like once it has been through a `|| 0`. See `isMappable` in listingGeo.
    !(lat === 0 && lng === 0)
  )
}

/**
 * Nominatim's `address` object, flattened to the fields a demographic needs.
 *
 * The city is the awkward one: OSM calls it `city` in a city, `town` in a
 * town, `village` in a village and `municipality` in parts of Europe, and a
 * reader who sees a blank column for every visitor outside a metro will
 * conclude the geocoder is broken. All of them mean "the settlement".
 */
function flatten(raw: Record<string, unknown>): GeoPlace {
  const addr = (raw.address ?? {}) as Record<string, string | undefined>
  const pick = (...keys: string[]) => {
    for (const k of keys) if (addr[k]) return addr[k]!
    return null
  }
  return {
    city: pick('city', 'town', 'village', 'municipality', 'hamlet', 'suburb'),
    region: pick('state', 'province', 'region', 'state_district'),
    country: pick('country'),
    country_code: addr.country_code ? addr.country_code.toUpperCase() : null,
    postal: pick('postcode'),
    neighborhood: pick('neighbourhood', 'quarter', 'residential', 'suburb', 'city_district'),
    display_name: typeof raw.display_name === 'string' ? raw.display_name : null,
  }
}

type CacheRow = {
  cell: string
  city: string | null
  region: string | null
  country: string | null
  country_code: string | null
  postal: string | null
  neighborhood: string | null
  display_name: string | null
  fetched_at: string
}

/**
 * The minimum this module needs of a Supabase client, so the caller can hand
 * it whichever one it already holds and this file imports no client at all.
 */
export type GeocodeStore = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        maybeSingle: () => Promise<{ data: CacheRow | null; error: unknown }>
      }
    }
    upsert: (rows: Record<string, unknown>[], opts?: { onConflict?: string }) => Promise<{ error: unknown }>
  }
}

/** Ask OSM. Returns null on anything at all going wrong. */
async function askNominatim(lat: number, lng: number): Promise<GeoPlace | null> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse')
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('lat', String(lat))
  url.searchParams.set('lon', String(lng))
  // 14 ≈ suburb/neighbourhood. Asking for a building would be both slower and
  // more than we are willing to store about anyone.
  url.searchParams.set('zoom', '14')
  url.searchParams.set('addressdetails', '1')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        // Nominatim's policy requires an identifying User-Agent with a way to
        // get hold of whoever is making the requests.
        'User-Agent': 'HomeHive/1.0 (student housing; heran@finityone.com)',
        'Accept-Language': 'en',
      },
    })
    if (!res.ok) return null
    const raw = (await res.json()) as Record<string, unknown>
    if (!raw || raw.error) return null
    return flatten(raw)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The place a coordinate is in: cache first, OSM once, cache again.
 *
 * Never throws, and never reports a place it did not get — a failed lookup
 * returns `EMPTY_PLACE`, which stores the fix with no name rather than a
 * guessed one.
 */
export async function reverseGeocode(
  store: GeocodeStore,
  lat: number,
  lng: number,
): Promise<GeoPlace> {
  if (!isRealCoordinate(lat, lng)) return EMPTY_PLACE

  const cell = geoCell(lat, lng)

  const { data: cached } = await store
    .from('geocode_cache')
    .select('cell, city, region, country, country_code, postal, neighborhood, display_name, fetched_at')
    .eq('cell', cell)
    .maybeSingle()

  if (cached) {
    const isFailure = !cached.display_name
    const stale = Date.now() - new Date(cached.fetched_at).getTime() > FAILURE_TTL_MS
    // A hit with a name is good forever; a cached failure expires so an
    // unmapped cell gets another chance eventually.
    if (!isFailure || !stale) {
      return {
        city: cached.city,
        region: cached.region,
        country: cached.country,
        country_code: cached.country_code,
        postal: cached.postal,
        neighborhood: cached.neighborhood,
        display_name: cached.display_name,
      }
    }
  }

  const place = (await askNominatim(lat, lng)) ?? EMPTY_PLACE

  // Store the cell centre, not the visitor's coordinate.
  const [cellLat, cellLng] = cell.split(',').map(Number)
  await store.from('geocode_cache').upsert(
    [{ cell, lat: cellLat, lng: cellLng, ...place, provider: 'nominatim', fetched_at: new Date().toISOString() }],
    { onConflict: 'cell' },
  )

  return place
}
