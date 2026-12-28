'use client'

import { useEffect, useRef } from 'react'
import type * as Leaflet from 'leaflet'
import { ASU_TEMPE, isMappable, milesBetween } from '@/lib/listingGeo'
import {
  ASU_CAMPUS_LABEL_AT,
  ASU_CAMPUS_OUTLINE,
  CATEGORY_BY_ID,
  categoryGlyph,
  formatMiles,
  landmarksNear,
  nearestPerCategory,
} from '@/lib/campusMap'
import {
  MAP_CHROME_CSS,
  MAP_GOLD,
  MAP_MAROON,
  attachBasemap,
  basemapVars,
  escapeMapHtml,
  landmarkMarkerHtml,
  landmarkTooltipHtml,
} from '@/lib/mapChrome'

/**
 * How close campus has to be before it is allowed to widen the view.
 *
 * Beyond roughly this, pulling campus into frame costs the whole neighbourhood
 * — street names and all — to show a boundary the line under the map already
 * puts a number on.
 */
const CAMPUS_IN_FRAME_MILES = 1.2

/**
 * How far out the opening view reaches.
 *
 * Markers are drawn for everything within a mile, but the *frame* is tighter,
 * because zoom is what decides whether the basemap prints street names at all.
 * Fit a mile into a map this shape and Positron gives you freeway shields and
 * the word "Tempe"; fit half of one and the arterials get named, which is the
 * context a renter is actually reading the map for. Anything outside the
 * opening frame is a scroll away, and the row of chips under the map names it
 * with a distance regardless.
 */
const FRAME_MILES = 0.55

/**
 * The map on a single listing page.
 *
 * Before this existed the page's only map was an `<iframe src={map_embed_url}>`
 * — a column six of thirty-nine rows have filled in, so the Location section
 * (map *and* the nearby-places list beside it) was hidden on nearly every
 * listing. This draws the location from the `lat`/`lng` the row already has,
 * with no API key: Leaflet plus the shared keyless tiles, like the browse map.
 *
 * It renders nothing at all when the coordinates are unset — see `isMappable`.
 * A pin at 0,0 is not a worse pin, it is a different continent.
 *
 * ## What this map is for, and how it differs from the browse map
 *
 * The browse map asks "which of these is well placed?". This one asks the
 * opposite question about one address: *what is around it?* So where browse
 * shows all 42 landmarks behind category chips, this shows only the handful
 * within walking distance of this door, plus a row underneath naming the
 * closest of each kind with its distance — which is the part a renter
 * actually reads.
 *
 * Two things it deliberately does not do:
 *
 * - **It never states a walking time.** Minutes imply a route, and every
 *   distance here is a straight line over the top of whatever is in the way.
 *   The label says "straight line" for the same reason the campus arc on the
 *   immersive page is a bow and not a road.
 * - **It opens close in.** Street names are the context a renter is reading a
 *   location for — which road am I on, what is the cross street — and whether
 *   the basemap prints them at all is decided by zoom. See `FRAME_MILES`. (If
 *   the browser cannot draw vector tiles and the raster fallback loads, it
 *   gets the `street` fade rather than browse's `soft` one, for the same
 *   reason; on a dark page it gets `bright`, because the immersive map learned
 *   the hard way that a dimmed basemap there reads as one that failed.)
 */
export default function ListingMap({
  lat,
  lng,
  label,
  height = 260,
  rounded = 14,
  tone = 'light',
}: {
  lat: number
  lng: number
  label: string
  height?: number
  rounded?: number
  /** `dark` for the immersive page's near-black background. */
  tone?: 'light' | 'dark'
}) {
  const holder = useRef<HTMLDivElement>(null)
  const instance = useRef<Leaflet.Map | null>(null)
  const dark = tone === 'dark'

  useEffect(() => {
    if (!holder.current || !isMappable({ lat, lng })) return
    let dead = false

    // Leaflet and its CSS are imported here rather than at module scope so the
    // ~40KB never reaches a reader who closes the page above the fold.
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([L]) => {
      if (dead || !holder.current) return

      const map = L.map(holder.current, {
        center: [lat, lng],
        zoom: 15,
        zoomControl: false,
        attributionControl: false,
        scrollWheelZoom: false, // a map must never eat the page's scroll
      })
      instance.current = map

      const container = map.getContainer()
      container.classList.add('map-chrome')
      for (const [prop, value] of Object.entries(basemapVars(dark ? 'bright' : 'street'))) {
        container.style.setProperty(prop, value)
      }

      // Positron if the browser can draw it, raster OSM if not. Either way
      // the credit line names whichever one actually loaded.
      void attachBasemap(L, map)
      L.control.zoom({ position: 'bottomright' }).addTo(map)

      // ── Campus ───────────────────────────────────────────────────────────
      // The real boundary, not a pin on the middle of it. "Four blocks from
      // the edge of campus" is a different fact from "0.8 miles from a point
      // someone picked as the centre", and it is the one that decides a lease.
      L.polygon(ASU_CAMPUS_OUTLINE, {
        color: MAP_MAROON,
        weight: 1.8,
        opacity: dark ? 0.85 : 0.7,
        dashArray: '5 4',
        fillColor: MAP_MAROON,
        fillOpacity: 0.06,
        interactive: false,
      }).addTo(map)

      L.marker([ASU_CAMPUS_LABEL_AT.lat, ASU_CAMPUS_LABEL_AT.lng], {
        interactive: false,
        keyboard: false,
        zIndexOffset: -1000,
        icon: L.divIcon({
          className: 'campus-label-icon',
          iconSize: undefined,
          iconAnchor: [0, 0],
          html: `<div class="campus-label">ASU Tempe<span>campus</span></div>`,
        }),
      }).addTo(map)

      // ── What is within walking distance of this door ─────────────────────
      const near = landmarksNear({ lat, lng })
      for (const lm of near) {
        const category = CATEGORY_BY_ID[lm.category]
        L.marker([lm.lat, lm.lng], {
          keyboard: false,
          zIndexOffset: -500,
          riseOnHover: true,
          icon: L.divIcon({
            className: 'lm-icon',
            iconSize: undefined,
            iconAnchor: [0, 0],
            html: landmarkMarkerHtml(category, lm.name),
          }),
        })
          .bindTooltip(
            landmarkTooltipHtml(lm.name, `${lm.where ? `${lm.where} · ` : ''}${formatMiles(lm.miles)}`),
            { direction: 'top', offset: [0, -12], className: 'lm-tip' },
          )
          .addTo(map)
      }

      // ── The home ─────────────────────────────────────────────────────────
      // Last, and above everything: on a map that now has a dozen other marks
      // on it, the one a reader must never lose is the address they came for.
      L.marker([lat, lng], {
        zIndexOffset: 1000,
        icon: L.divIcon({
          className: 'home-dot-icon',
          iconSize: undefined,
          iconAnchor: [0, 0],
          html: `<div class="home-dot"><span class="home-dot-core"></span></div>`,
        }),
      })
        .addTo(map)
        .bindPopup(`<div class="home-dot-pop">${escapeMapHtml(label)}</div>`)

      // ── Framing ──────────────────────────────────────────────────────────
      // This used to fit the home and campus into the same view, always. For
      // a home two miles out that zooms to the whole of Tempe, where the
      // basemap has room for freeway shields and nothing else: no street
      // names, no neighbourhood, and the landmark discs piled into one corner.
      // The distance to campus is a *number*, and the line under the map
      // states it; the map's job is the neighbourhood.
      //
      // So: frame the home and the places near it. Campus joins the frame only
      // when it is close enough to be part of that same neighbourhood, which
      // is exactly when seeing it is worth the zoom it costs.
      const frame = L.latLngBounds([[lat, lng]])
      for (const lm of near) {
        if (lm.miles <= FRAME_MILES) frame.extend([lm.lat, lm.lng])
      }
      if (milesBetween({ lat, lng }, ASU_TEMPE) <= CAMPUS_IN_FRAME_MILES) {
        frame.extend([ASU_TEMPE.lat, ASU_TEMPE.lng])
      }
      map.fitBounds(frame, { padding: [52, 52], maxZoom: 16 })
      // A home with nothing mapped near it would otherwise frame a single
      // point, which Leaflet reads as "zoom all the way in".
      if (map.getZoom() > 16) map.setZoom(16)

      // Landmark names are in the markup from the start and revealed by a
      // class, so crossing the threshold costs one toggle rather than
      // rebuilding every icon. 15 is where there is room for them to not
      // overlap each other.
      const syncLabelZoom = () => container.classList.toggle('lm-labelled', map.getZoom() >= 15)
      map.on('zoomend', syncLabelZoom)
      syncLabelZoom()
    })

    return () => {
      dead = true
      instance.current?.remove()
      instance.current = null
    }
  }, [lat, lng, label, dark])

  if (!isMappable({ lat, lng })) return null

  const straightLine = milesBetween({ lat, lng }, ASU_TEMPE)
  const nearest = nearestPerCategory({ lat, lng })
  const edge = dark ? 'rgba(255,247,242,0.16)' : 'var(--hh-border-faint)'
  const muted = dark ? 'rgba(255,247,242,0.66)' : 'var(--hh-text-muted)'
  const accent = dark ? MAP_GOLD : 'var(--hh-primary)'

  return (
    <div className={`lmap${dark ? ' lmap-dark' : ''}`}>
      <style>{MAP_CHROME_CSS}</style>
      <style>{LISTING_MAP_CSS}</style>
      <div
        ref={holder}
        className="lmap-canvas"
        style={{
          height,
          borderRadius: rounded,
          border: `1px solid ${edge}`,
          background: dark ? '#1C0A0F' : 'var(--hh-bg-alt)',
        }}
      />

      {/* The closest of each kind, with how far. This is the part of a
          location section people actually read, and it is derived rather than
          typed in: the landlord's own "nearby" list sits below and says what
          they want to say about the neighbourhood. */}
      {nearest.length > 0 && (
        <ul className="lmap-near" aria-label="Closest places, in a straight line">
          {nearest.map(lm => {
            const category = CATEGORY_BY_ID[lm.category]
            return (
              <li
                key={lm.category}
                className="lmap-near-item"
                style={{ '--lm': category.color } as React.CSSProperties}
                title={`${lm.name}${lm.where ? ` — ${lm.where}` : ''}`}
              >
                <span
                  className="lmap-near-glyph"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: categoryGlyph(category, 12) }}
                />
                <span className="lmap-near-name">{lm.name}</span>
                <span className="lmap-near-miles">{formatMiles(lm.miles)}</span>
              </li>
            )
          })}
        </ul>
      )}

      <div className="lmap-foot" style={{ color: muted }}>
        <span>{straightLine.toFixed(1)} mi from campus in a straight line</span>
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: accent }}
        >
          Get directions →
        </a>
      </div>
    </div>
  )
}

const LISTING_MAP_CSS = `
/* Everything Leaflet draws carries a z-index of its own — panes from 200 to
   700, controls at 800, the corner containers at 1000 — and none of that is
   contained unless the element wrapping the map is a stacking context. Without
   one, the map paints OVER the page's own fixed chrome: on /homes the floating
   Map/List pill rendered underneath the tile pane, which is why opening the
   map left no way back to the list, and on a listing the sticky phone CTA bar
   went the same way. Isolating here keeps the map's internal stack inside the
   map. */
.lmap-canvas { position: relative; isolation: isolate; z-index: 0; width: 100%; overflow: hidden; }

/* The home. A ring rather than a teardrop, because this marker sits ON the
   address rather than pointing down at it, and a dot's centre is unambiguous
   at any size. */
.home-dot-icon { pointer-events: auto; }
.map-chrome .home-dot {
  position: absolute; left: 0; top: 0; transform: translate(-50%, -50%);
  width: 26px; height: 26px; border-radius: 50%;
  display: grid; place-items: center;
  background: rgba(140,29,64,0.18);
  cursor: pointer;
}
.map-chrome .home-dot-core {
  width: 15px; height: 15px; border-radius: 50%;
  background: ${MAP_MAROON};
  border: 3px solid #fff;
  box-shadow: 0 2px 9px rgba(140,29,64,0.5);
}
.home-dot-pop {
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 13px; font-weight: 600; line-height: 1.4; color: #1F1517;
}

/* ── The nearest-of-each-kind row ────────────────────────────────────────── */
.lmap-near {
  display: flex; flex-wrap: wrap; gap: 6px;
  margin: 9px 0 0; padding: 0; list-style: none;
}
.lmap-near-item {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 4px 9px 4px 7px;
  border-radius: 100px;
  border: 1px solid var(--hh-border-faint, #E3D9D5);
  background: var(--hh-bg, #FFF7F2);
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 11.5px; font-weight: 500;
  color: var(--hh-text-2, #4A3D3B);
  letter-spacing: -0.01em;
  max-width: 100%;
}
.lmap-near-glyph { display: grid; place-items: center; flex: none; }
.lmap-near-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lmap-near-miles {
  font-weight: 600; color: var(--lm); white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* On the immersive page this row sits on near-black, where a cream pill would
   punch a hole in the section. */
.lmap-dark .lmap-near-item {
  background: rgba(255,247,242,0.07);
  border-color: rgba(255,247,242,0.16);
  color: rgba(255,247,242,0.82);
}
.lmap-dark .lmap-near-miles { color: ${MAP_GOLD}; }
.lmap-dark .lmap-near-glyph { filter: brightness(1.7) saturate(0.7); }

.lmap-foot {
  display: flex; align-items: center; justify-content: space-between;
  gap: 10px; flex-wrap: wrap; margin-top: 8px;
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 12px;
}
.lmap-foot a { font-weight: 600; text-decoration: none; }
.lmap-foot a:hover { text-decoration: underline; }
`
