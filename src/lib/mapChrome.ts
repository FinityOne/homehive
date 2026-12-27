/**
 * The parts of a map that every map in the app should draw the same way.
 *
 * There are three Leaflet maps on the public site — the browse map, the
 * listing page's map and the immersive descent — and before this they agreed
 * on the tile URL and nothing else. The browse map grew a campus outline and
 * landmark discs; copying that markup to the listing page would have been the
 * second copy of a disc, a tooltip and a basemap filter, which is how the
 * tile URL came to be pasted in three places and then silently rot.
 *
 * So the shared pieces live here: the basemap treatment, the landmark marker
 * and its tooltip, and Leaflet's own chrome. What stays with each map is what
 * only that map has — price pins and category chips on browse, the home pin
 * and the nearby strip on a listing.
 *
 * ## Why markers are strings
 *
 * Leaflet's `divIcon` takes HTML, not components. Nothing in here can be a
 * React element, and no `var(--hh-…)` resolves inside a marker, so marker
 * colour arrives as a literal or as a custom property set on the marker's own
 * inline style. The stylesheet below is injected by whichever component owns
 * the map; it is a plain string for the same reason.
 */

import type * as Leaflet from 'leaflet'
import { categoryGlyph, type LandmarkCategory } from './campusMap'
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from './listingGeo'

/** Brand literals, for the injected markup that cannot read a token. */
export const MAP_INK = '#1F1517'
export const MAP_INK_MUTED = '#6E5B59'
export const MAP_MAROON = '#8C1D40'
export const MAP_MAROON_DEEP = '#5E1230'
export const MAP_GOLD = '#FFC627'
/**
 * The brighter gold a featured pin wears.
 *
 * The brand gold is a tone for accents on cream; against a pale basemap, under
 * a drop shadow, it reads as dull mustard and a featured listing looked like a
 * cheaper version of the maroon pins around it. This is the same hue lifted far
 * enough to be the first thing the eye lands on. It is only ever a *fill* —
 * the text on top of it stays maroon ink, because gold lettering on gold is the
 * 1.6:1 contrast trap this palette is full of.
 */
export const MAP_GOLD_BRIGHT = '#FFD84D'

/**
 * How hard the **raster fallback** is pushed into the background.
 *
 * This is scoped to `.leaflet-tile-pane`, which only exists when the raster
 * layer is the one that loaded — MapLibre draws into its own canvas, so none
 * of this reaches the vector basemap, which is already pale by design and
 * would be washed out twice if it did.
 *
 * OSM's standard style is drawn to be read on its own: saturated landuse, and
 * its own name for every street, park and rail stop. Under our own markers it
 * competes with them, and on the browse map it was labelling the same rail
 * stops we label, in a second voice.
 *
 * - `soft` — for a map zoomed out far enough to show a city. The tiles become
 *   a pale substrate: shapes and arterials still read, OSM's lettering drops
 *   back behind ours.
 * - `street` — for a map at z14 and in, where there is room for OSM's street
 *   names and a renter genuinely wants them: *which* road am I on, what is the
 *   cross street. Faded enough to sit behind our markers, not enough to make
 *   "Rural Rd" unreadable.
 * - `bright` — tiles close to as they come, for a map on a dark page where it
 *   is meant to be the lit object. Fading these would read as a broken tile
 *   layer rather than a design, which is what happened when the immersive
 *   map's tiles were inverted.
 */
export type BasemapTone = 'soft' | 'street' | 'bright'

export function basemapVars(tone: BasemapTone): Record<string, string> {
  switch (tone) {
    case 'soft':
      return { '--bm-filter': 'saturate(0.16) brightness(1.07) contrast(0.88)', '--bm-opacity': '0.74' }
    case 'street':
      return { '--bm-filter': 'saturate(0.34) brightness(1.04) contrast(0.95)', '--bm-opacity': '0.92' }
    case 'bright':
      return { '--bm-filter': 'saturate(1.15) brightness(1.02) contrast(1.06)', '--bm-opacity': '1' }
  }
}

/**
 * One landmark marker, as `divIcon` HTML.
 *
 * `--lm` carries the category colour into the CSS below, which is the only way
 * a stylesheet rule and an injected marker can agree on a colour. The name is
 * always in the markup and hidden by CSS until the map says it is zoomed in
 * far enough; showing it is then one class on the container rather than
 * rebuilding every icon.
 */
export function landmarkMarkerHtml(category: LandmarkCategory, name: string): string {
  return (
    `<div class="lm" style="--lm:${category.color}">` +
    `<span class="lm-disc">${categoryGlyph(category)}</span>` +
    `<span class="lm-name">${escapeMapHtml(name)}</span>` +
    `</div>`
  )
}

/** A landmark's tooltip: its name, and which branch of a chain it is. */
export function landmarkTooltipHtml(name: string, where?: string): string {
  return (
    `<strong>${escapeMapHtml(name)}</strong>` + (where ? `<span>${escapeMapHtml(where)}</span>` : '')
  )
}

/** Listing copy is landlord-written and goes straight into injected markup. */
export function escapeMapHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * The stylesheet every map shares.
 *
 * Scoped to `.map-chrome`, which the owning component puts on the Leaflet
 * container, so none of this leaks into a page that merely sits near a map.
 */
export const MAP_CHROME_CSS = `
/* The basemap. The filter is on the tile pane ONLY: on the container it would
   drain the pins, the glyphs and the campus outline along with the tiles.
   Opacity fades what is left into the container's own background colour, so
   that colour is part of the treatment, not decoration behind an opaque grid. */
.map-chrome .leaflet-tile-pane {
  filter: var(--bm-filter, saturate(0.34) brightness(1.04) contrast(0.95));
  opacity: var(--bm-opacity, 0.92);
}

/* ── Campus ──────────────────────────────────────────────────────────────── */
.campus-label-icon { pointer-events: none; }
.map-chrome .campus-label {
  position: absolute; left: 0; top: 0; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center; gap: 1px;
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 12px; font-weight: 700; line-height: 1.1;
  letter-spacing: 0.09em; text-transform: uppercase;
  color: ${MAP_MAROON}; opacity: 0.72;
  text-shadow: 0 1px 0 rgba(255,255,255,0.9), 0 0 6px rgba(255,255,255,0.85);
  white-space: nowrap;
}
.map-chrome .campus-label span { font-size: 10px; font-weight: 600; letter-spacing: 0.14em; }

/* ── Landmarks ───────────────────────────────────────────────────────────── */
.lm-icon { pointer-events: auto; }
.map-chrome .lm {
  position: absolute; left: 0; top: 0; transform: translate(-50%, -50%);
  display: flex; align-items: center; gap: 5px;
  cursor: default;
}
.map-chrome .lm-disc {
  flex: none;
  width: 23px; height: 23px; border-radius: 50%;
  display: grid; place-items: center;
  background: #fff;
  border: 1px solid color-mix(in srgb, var(--lm) 32%, #fff);
  box-shadow: 0 1px 3px rgba(31,21,23,0.16);
  transition: transform 0.15s ease;
}
.map-chrome .lm:hover .lm-disc { transform: scale(1.12); }
.map-chrome .lm-name {
  display: none;
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 11px; font-weight: 600; letter-spacing: -0.01em;
  color: ${MAP_INK}; white-space: nowrap;
  padding: 2px 6px; border-radius: 5px;
  background: rgba(255,252,250,0.86);
  text-shadow: 0 1px 0 rgba(255,255,255,0.8);
}
.map-chrome.lm-labelled .lm-name { display: block; }

.lm-tip {
  background: ${MAP_MAROON_DEEP} !important; color: #fff !important;
  border: none !important; border-radius: 7px !important;
  box-shadow: 0 4px 14px rgba(31,21,23,0.26) !important;
  font-family: var(--hh-font-ui), system-ui, sans-serif !important;
  font-size: 12px !important; line-height: 1.35 !important;
  padding: 5px 9px !important; white-space: nowrap !important;
}
.lm-tip strong { display: block; font-weight: 600; }
.lm-tip span { display: block; font-size: 10.5px; opacity: 0.72; }
.lm-tip::before { display: none !important; }

/* ── Leaflet's own chrome ────────────────────────────────────────────────── */
.map-chrome .leaflet-control-zoom {
  border: 1px solid var(--hh-border-faint, #E3D9D5) !important;
  border-radius: 10px !important; overflow: hidden;
  box-shadow: 0 2px 10px rgba(31,21,23,0.08) !important;
}
.map-chrome .leaflet-control-zoom a {
  color: ${MAP_INK} !important; font-size: 16px !important;
  background: var(--hh-bg, #FFF7F2) !important;
}
.map-chrome .leaflet-control-zoom a:hover { background: var(--hh-bg-alt, #FBEFE7) !important; }
.map-chrome .leaflet-control-attribution {
  font-size: 9px !important;
  background: rgba(255,247,242,0.85) !important;
  backdrop-filter: blur(6px);
  border-radius: 8px !important; padding: 3px 8px !important;
  color: ${MAP_INK_MUTED} !important;
}
/* MapLibre renders into its own canvas under Leaflet's panes. It must not
   catch pointer events, or it eats every click meant for a marker. */
.map-chrome .leaflet-gl-layer canvas { pointer-events: none; }
`

// ─── THE BASEMAP ─────────────────────────────────────────────────────────────

/**
 * The basemap the search maps draw on, and why it is not a raster tile.
 *
 * OSM's standard raster style is built to be read on its own: every building
 * footprint, every service road, saturated landuse, and its own label for
 * everything — including the rail stops we label ourselves. Under our markers
 * that is noise, and no amount of CSS fixes it, because the detail is *baked
 * into the image*. Fading it only turns a busy map into a faint busy map.
 *
 * This is OpenFreeMap's Positron: a vector style that draws the arterials, the
 * water, the parks and the neighbourhood names, and leaves out nearly
 * everything else. It is the look a property search is read on — near-white,
 * with the pins the only strong thing on the page — and the whole point is
 * that the map recedes so the listings do not have to compete with it.
 *
 * **Keyless, like everything else here.** OpenFreeMap serves this with no key
 * and no account (OpenMapTiles schema over OSM data, ODbL). Do not go looking
 * for a Mapbox or Google key, and do not reach for CARTO's Positron — the same
 * look, but behind an API key since 2026, where an unkeyed request answers
 * HTTP 200 with a grey tile stamped "API KEY REQUIRED", so nothing errors and
 * the map silently becomes a watermarked grid.
 *
 * The raster OSM constants (`TILE_URL` and friends) have NOT gone away. They
 * are the fallback below, and they are still what the immersive listing's
 * descent draws on: that map is deliberately bright and photographic, and it
 * pre-warms raster tiles by URL as it crosses zoom levels, which a vector
 * source has no equivalent of.
 */
export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'

/**
 * Where MapLibre's tile-parsing worker is served from.
 *
 * Written by `scripts/sync-maplibre-worker.mjs`, which runs before `dev` and
 * before `build`, so it always matches the installed maplibre-gl. If this 404s
 * the map goes blank-grey without throwing — see the note at the call site.
 */
export const MAPLIBRE_WORKER_URL = '/maplibre/maplibre-gl-worker.mjs'

/**
 * Credit for the vector basemap. Required, and not the same text as the
 * raster one: the data is OSM's, the schema OpenMapTiles', the serving
 * OpenFreeMap's, and all three ask to be named.
 */
export const BASEMAP_ATTRIBUTION =
  '© <a href="https://openfreemap.org">OpenFreeMap</a> ' +
  '© <a href="https://openmaptiles.org">OpenMapTiles</a> ' +
  '© <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> contributors'

/**
 * Vector tiles need WebGL, and a browser without it must still get a map.
 *
 * Not a theoretical case: WebGL is off in some hardened browser
 * configurations, missing from older embedded webviews, and blocked outright
 * by a few privacy extensions. The honest fallback is the raster basemap the
 * app already used — busier than intended, but a map.
 */
function supportsWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

/**
 * Put a basemap under a Leaflet map, and say which one it got.
 *
 * MapLibre renders into its own canvas beneath Leaflet's panes, so every
 * marker, polygon, tooltip and popup on top keeps working exactly as before:
 * this swaps the thing being drawn on, not the thing drawing.
 *
 * Both libraries are imported here, inside the caller's own lazy chunk, so
 * none of it reaches a reader who never scrolls as far as a map.
 */
export async function attachBasemap(
  L: typeof Leaflet,
  map: Leaflet.Map,
): Promise<'vector' | 'raster'> {
  if (supportsWebGl()) {
    try {
      const [maplibre, , shim] = await Promise.all([
        import('maplibre-gl'),
        import('maplibre-gl/dist/maplibre-gl.css'),
        import('@maplibre/maplibre-gl-leaflet'),
      ])
      // MapLibre parses tiles in a web worker whose URL it derives from its
      // own module URL. Bundled by Turbopack, that sibling file is never
      // emitted and the URL 404s — and the failure is silent in the worst
      // way: the canvas initialises, the style and sprites load, and then no
      // tile is ever *requested*, because nothing exists to parse one. The
      // result is a blank grey rectangle. `scripts/sync-maplibre-worker.mjs`
      // copies the worker into public/ on every dev start and build, and this
      // points MapLibre at that copy.
      maplibre.setWorkerUrl(MAPLIBRE_WORKER_URL)
      // The shim's own export, NOT `L.maplibreGL`. It tries to attach itself
      // to Leaflet, but guards that with `Object.isExtensible(L)` — and an ES
      // module namespace is frozen, so under a bundler it quietly attaches to
      // nothing. Reading `L.maplibreGL` therefore finds `undefined` and the
      // map falls back to raster with no error anywhere, which is exactly the
      // kind of silent downgrade this file exists to stop.
      const maplibreGL = shim.maplibreGL ?? shim.default
      if (typeof maplibreGL === 'function') {
        // MapLibre draws its own attribution inside its canvas, which would
        // sit alongside Leaflet's and credit the same three projects twice.
        // Leaflet's is the one styled to match the page, so MapLibre's goes.
        const layer = maplibreGL({ style: BASEMAP_STYLE_URL, attributionControl: false })
        layer.addTo(map)
        const creditLine = credit(L, map, BASEMAP_ATTRIBUTION)

        // The vector basemap can fail *after* it has been accepted, and when
        // it does it fails silently: a missing worker, an unreachable style or
        // a lost WebGL context all leave a blank grey rectangle with the map
        // still "working" as far as Leaflet is concerned. Nothing above would
        // catch that, because nothing throws. So the first error MapLibre
        // reports tears the layer back out and puts the raster basemap up
        // instead — a busier map, but a map.
        let fellBack = false
        layer.getMaplibreMap?.().on('error', () => {
          if (fellBack) return
          fellBack = true
          map.removeLayer(layer)
          map.removeControl(creditLine)
          L.tileLayer(TILE_URL, { maxZoom: TILE_MAX_ZOOM }).addTo(map)
          credit(L, map, TILE_ATTRIBUTION)
          mark(map, 'raster-after-vector-failed')
        })
        // Which basemap a map ended up on is otherwise invisible: the vector
        // and raster paths both produce "a map", and the fallback is silent
        // by design. Recording it on the container means a bug report, a
        // screenshot test or a console poke can all tell them apart.
        mark(map, 'vector')
        layer.getMaplibreMap?.().once('idle', () => mark(map, 'vector-idle'))
        return 'vector'
      }
    } catch {
      // Any failure at all — the style is unreachable, the shim did not load,
      // a WebGL context threw late — falls through to raster.
    }
  }
  L.tileLayer(TILE_URL, { maxZoom: TILE_MAX_ZOOM }).addTo(map)
  credit(L, map, TILE_ATTRIBUTION)
  mark(map, 'raster')
  return 'raster'
}

/** `data-basemap` on the container: which one loaded, and whether it drew. */
function mark(map: Leaflet.Map, state: string): void {
  map.getContainer().dataset.basemap = state
}

/** The credit line, which must name whichever basemap actually loaded. */
function credit(
  L: typeof Leaflet,
  map: Leaflet.Map,
  attribution: string,
): Leaflet.Control.Attribution {
  const control = L.control.attribution({ position: 'bottomleft', prefix: false })
  control.addAttribution(attribution)
  control.addTo(map)
  return control
}
