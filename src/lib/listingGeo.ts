/**
 * Where a listing is, and whether we actually know.
 *
 * `properties.lat` / `properties.lng` are NOT NULL with a default of `0`, and
 * 0,0 is a genuine point in the Atlantic. An unset row therefore pins to
 * "Null Island" off the coast of Africa — on the browse map it drags the whole
 * viewport out to sea, and on a listing page it would claim a student's home is
 * in the ocean. `isMappable` is the one shared guard; every pin, pin count,
 * map act and "distance from" line must go through it.
 */

export type Geo = { lat: number; lng: number }

/** ASU Tempe campus — the reference point every listing is described against. */
export const ASU_TEMPE: Geo = { lat: 33.4242, lng: -111.9281 }

export function isMappable(h: Partial<Geo>): boolean {
  return !!h.lat && !!h.lng
}

/**
 * Great-circle miles between two points. Used only to label a map, never to
 * overwrite `properties.asu_distance` — that column is the landlord's own
 * number, and a straight line is not a walk.
 */
export function milesBetween(a: Geo, b: Geo): number {
  const R = 3958.8
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/**
 * The basemap every map in the app draws on, and the one place to change it.
 *
 * **It is no longer CARTO.** The app used `basemaps.cartocdn.com/light_all`,
 * which was keyless when it was written; CARTO has since put every style
 * behind a key and now answers an unkeyed request with a 200 and a grey tile
 * stamped "API KEY REQUIRED". Nothing errored — the maps simply turned into a
 * watermarked grid, on the browse page and everywhere else.
 *
 * OpenStreetMap's own tiles are keyless and render properly. Their usage
 * policy is written for light, attributed, browser-driven traffic, which is
 * what this is: no bulk fetching, no proxying, attribution shown on every map.
 * If HomeHive's traffic ever outgrows that, the fix is a keyed provider
 * (CARTO, MapTiler, Stadia) swapped in *here*, plus its key in the env — not a
 * second tile URL hardcoded next to some other map.
 *
 * There is deliberately no dark variant: the one dark map in the app (the
 * immersive listing's descent) is this tile set inverted in CSS.
 */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_ATTRIBUTION =
  '© <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> contributors'
/** OSM's standard style has no tiles beyond z19. */
export const TILE_MAX_ZOOM = 19

/**
 * Which tile covers a point at a given zoom, in the standard slippy-map
 * scheme every XYZ tile server uses (including the one above).
 *
 * Used to warm the browser's cache for tiles a scroll is about to need. The
 * immersive descent crosses six zoom levels, and each crossing asks for a
 * fresh grid; fetched at the moment of the crossing, the map flashes empty.
 * Fetched a second earlier, it does not.
 */
export function tileXY(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom
  const latRad = (lat * Math.PI) / 180
  const x = Math.floor(((lng + 180) / 360) * n)
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
  // A point can sit on the antimeridian, or beyond Mercator's latitude cutoff.
  const clamp = (v: number) => Math.min(n - 1, Math.max(0, v))
  return { x: clamp(x), y: clamp(y) }
}

/** The tile URLs around a point at one zoom, for the cache warming above. */
export function tileUrlsAround(
  lat: number,
  lng: number,
  zoom: number,
  spanX = 2,
  spanY = 1,
): string[] {
  const n = 2 ** zoom
  const { x, y } = tileXY(lat, lng, zoom)
  const urls: string[] = []
  for (let dx = -spanX; dx <= spanX; dx++) {
    for (let dy = -spanY; dy <= spanY; dy++) {
      const tx = x + dx
      const ty = y + dy
      if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue
      urls.push(
        TILE_URL.replace('{z}', String(zoom)).replace('{x}', String(tx)).replace('{y}', String(ty)),
      )
    }
  }
  return urls
}

/**
 * A gently bowed line between two points, as a list of positions.
 *
 * This is deliberately **not** a street route. Turn-by-turn geometry would
 * mean calling a routing service on every listing view, and a line drawn
 * along roads is a promise about distance and time that a straight bow does
 * not make. The arc says "these two places, this far apart"; the distance
 * beside it is the honest number (`milesBetween`, or the landlord's own
 * `asu_distance` where the page shows that).
 *
 * `bow` is the sideways offset at the midpoint as a fraction of the span.
 */
export function arcBetween(a: Geo, b: Geo, bow = 0.16, steps = 96): [number, number][] {
  const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }
  // Perpendicular to the span, in degrees, corrected for longitude narrowing
  // with latitude so the bow looks the same amount sideways on screen.
  const cos = Math.cos((mid.lat * Math.PI) / 180) || 1
  const dLat = b.lat - a.lat
  const dLng = (b.lng - a.lng) * cos
  const len = Math.hypot(dLat, dLng) || 1
  const control = {
    lat: mid.lat + (dLng / len) * len * bow,
    lng: mid.lng - ((dLat / len) * len * bow) / cos,
  }
  const points: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    // Quadratic Bézier through the offset control point.
    points.push([
      u * u * a.lat + 2 * u * t * control.lat + t * t * b.lat,
      u * u * a.lng + 2 * u * t * control.lng + t * t * b.lng,
    ])
  }
  return points
}
