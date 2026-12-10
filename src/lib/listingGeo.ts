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
