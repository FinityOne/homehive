'use client'

/**
 * The map beside the browse list.
 *
 * It answers "where is this, relative to the things I use?" — so it draws the
 * ASU Tempe boundary, a curated set of student landmarks (see
 * `src/lib/campusMap.ts`, which owns the data and where it came from), and one
 * price pin per listing that has coordinates.
 *
 * Three rules this file exists to hold:
 *
 * 1. **The basemap is softened here, not swapped.** `TILE_URL` is keyless OSM
 *    and must stay the one tile source in the app, but OSM's standard style is
 *    loud — full-saturation parks, motorways and retail. The filter below is
 *    applied to `.leaflet-tile-pane` *only*. Putting it on the container would
 *    drain the pins and the campus outline along with the tiles.
 * 2. **Markers are HTML strings, so nothing from the stylesheet reaches them.**
 *    Leaflet's `divIcon` takes markup, not components: no CSS variable resolves
 *    inside it and no React can run. Colours therefore come from literals, and
 *    anything that changes on hover is a *class* toggled on the existing
 *    element rather than a rebuilt icon.
 * 3. **A marker's width is not known in advance.** "$650" and "$2,400" are
 *    different widths, so a fixed `iconAnchor` offset puts the tip of the pin
 *    somewhere other than the address — the old map was off by up to 20px,
 *    which at z15 is most of a block. The anchor is the top-left corner and
 *    the inner element centres itself over it with a transform.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type * as Leaflet from 'leaflet'
import type { Property } from '@/lib/properties'
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL, isMappable } from '@/lib/listingGeo'
import {
  ASU_CAMPUS_LABEL_AT,
  ASU_CAMPUS_OUTLINE,
  LANDMARK_CATEGORIES,
  STUDENT_LANDMARKS,
  categoryGlyph,
  defaultActiveCategories,
  landmarkCountsByCategory,
  type LandmarkCategoryId,
} from '@/lib/campusMap'

// Brand literals. Markers are injected HTML, where `var(--hh-primary)` is just
// an unresolvable string, so these cannot be tokens — see rule 2 above.
const MAROON = '#8C1D40'
const MAROON_DEEP = '#5E1230'
const GOLD = '#FFC627'
const INK = '#1F1517'
const INK_MUTED = '#6E5B59'

/** Labels beside the landmark glyphs appear from this zoom up. */
const LABEL_ZOOM = 15

export default function BrowseMap({
  homes,
  hoveredId,
}: {
  homes: Property[]
  hoveredId: string | null
}) {
  const router = useRouter()
  const mapRef = useRef<HTMLDivElement>(null)

  /**
   * Open a listing without reloading the site.
   *
   * The popup's "View home" is injected markup, so it has to be a real
   * `<a href>` — that is what makes it middle-clickable and crawlable. But a
   * plain left click on it used to tear down the whole app and boot it again
   * from scratch: new document, new bundle, root layout re-run, listing read
   * from the database with nothing prefetched. That is the wait people feel
   * when they click a pin. Caught here and handed to the router instead, the
   * listing is already prefetched (see `popupopen` below) and paints at once.
   */
  const onMapClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const link = (e.target as HTMLElement).closest?.('a.hp-cta') as HTMLAnchorElement | null
    if (!link) return
    // Leave every click that means "somewhere else, or another tab" alone.
    if (e.defaultPrevented || e.button !== 0) return
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (link.target && link.target !== '_self') return
    e.preventDefault()
    router.push(link.getAttribute('href') || '/homes')
  }, [router])
  // Leaflet arrives lazily, so the module itself is held beside the map it
  // built: every helper below needs both and neither exists until then.
  const mapInstanceRef = useRef<{ map: Leaflet.Map; L: typeof Leaflet } | null>(null)
  const markersRef = useRef<Map<string, Leaflet.Marker>>(new Map())
  /** One Leaflet layer group per category, added and removed by the chips. */
  const landmarkLayersRef = useRef<Map<LandmarkCategoryId, Leaflet.LayerGroup>>(new Map())
  /**
   * Which pins the view was last framed around. Without this, every filter
   * change re-runs `fitBounds` even when the same homes are still showing,
   * and the map lurches while the student is reading it.
   */
  const framedRef = useRef<string>('')

  const [active, setActive] = useState<Set<LandmarkCategoryId>>(
    () => new Set(defaultActiveCategories()),
  )
  const [panelOpen, setPanelOpen] = useState(false)

  const pinned = homes.filter(isMappable).length
  const missing = homes.length - pinned
  const counts = landmarkCountsByCategory()

  // ── Build the map once ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return
    // Captured, not read in the cleanup: these two Maps are created once and
    // only ever mutated, so holding them here is the same objects and keeps
    // the teardown from reaching through a ref it may no longer own.
    const markers = markersRef.current
    const landmarkLayers = landmarkLayersRef.current

    // Leaflet's stylesheet rides the SAME lazy chunk as Leaflet itself: it
    // used to be fetched from unpkg.com, a third-party CDN in the critical
    // path of the browse map, where a blocked or slow response renders the
    // tiles as a scrambled diagonal. Importing it here instead of at module
    // scope keeps it off the phones that never open the map.
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([L]) => {
      if (!mapRef.current || mapInstanceRef.current) return

      const map = L.map(mapRef.current, {
        zoomControl: false,
        attributionControl: false,
      })

      // The shared basemap. This used to name CARTO's tile URL inline, which
      // is how it went unnoticed when CARTO put the style behind an API key
      // and every tile here became a grey square reading "API KEY REQUIRED".
      // One constant now, in src/lib/listingGeo.ts.
      L.tileLayer(TILE_URL, { maxZoom: TILE_MAX_ZOOM }).addTo(map)

      L.control
        .attribution({ position: 'bottomleft', prefix: false })
        .addAttribution(TILE_ATTRIBUTION)
        .addTo(map)
      L.control.zoom({ position: 'bottomright' }).addTo(map)

      // ── Campus ───────────────────────────────────────────────────────────
      // Drawn before the markers so Leaflet's overlay pane keeps it under
      // every pin: a student clicks pins, never the boundary.
      const campus = L.polygon(ASU_CAMPUS_OUTLINE, {
        color: MAROON,
        weight: 1.8,
        opacity: 0.7,
        dashArray: '5 4',
        fillColor: MAROON,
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
          html:
            `<div class="campus-label">ASU Tempe` +
            `<span>campus</span></div>`,
        }),
      }).addTo(map)

      // ── Landmarks ────────────────────────────────────────────────────────
      // A group per category, so a chip adds or removes a layer instead of
      // rebuilding every marker. The groups are built up front and only the
      // active ones are put on the map.
      for (const category of LANDMARK_CATEGORIES) {
        const group = L.layerGroup()
        for (const lm of STUDENT_LANDMARKS) {
          if (lm.category !== category.id) continue
          L.marker([lm.lat, lm.lng], {
            // The old map passed `interactive: false` and then bound a
            // tooltip to it, so the tooltips never once appeared. These are
            // interactive, but sit below the price pins: a listing is always
            // the clickable thing where the two overlap.
            keyboard: false,
            zIndexOffset: -500,
            riseOnHover: true,
            icon: L.divIcon({
              className: 'lm-icon',
              iconSize: undefined,
              iconAnchor: [0, 0],
              html:
                `<div class="lm" style="--lm:${category.color}">` +
                `<span class="lm-disc">${categoryGlyph(category)}</span>` +
                `<span class="lm-name">${escapeHtml(lm.name)}</span>` +
                `</div>`,
            }),
          })
            .bindTooltip(
              `<strong>${escapeHtml(lm.name)}</strong>` +
                (lm.where ? `<span>${escapeHtml(lm.where)}</span>` : ''),
              { direction: 'top', offset: [0, -12], className: 'lm-tip' },
            )
            .addTo(group)
        }
        landmarkLayersRef.current.set(category.id, group)
      }

      // ── Labels only once the map is close enough to read them ────────────
      // Every landmark name at once, at the zoom this map opens at, is a wall
      // of overlapping text across the listings. The threshold is a class on
      // the container, not a marker rebuild, so crossing it costs one toggle.
      const syncLabelZoom = () => {
        const el = map.getContainer()
        el.classList.toggle('lm-labelled', map.getZoom() >= LABEL_ZOOM)
      }
      map.on('zoomend', syncLabelZoom)

      // Open on campus. Framing the pins comes next, but if none of them have
      // coordinates this is still a map of somewhere, not of the Atlantic.
      map.fitBounds(campus.getBounds(), { padding: [28, 28] })
      syncLabelZoom()

      mapInstanceRef.current = { map, L }
      syncLandmarkLayers(active)
      drawPins(homes)
    })

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.map.remove()
        mapInstanceRef.current = null
        markers.clear()
        landmarkLayers.clear()
        framedRef.current = ''
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Listing pins ───────────────────────────────────────────────────────────
  function pinHtml(home: Property) {
    return (
      `<div class="home-pin" data-slug="${home.slug}">` +
      `<span class="home-pin-price">$${home.price.toLocaleString()}` +
      `<span class="home-pin-per">/mo</span></span>` +
      `<span class="home-pin-tail"></span>` +
      `</div>`
    )
  }

  function drawPins(homeList: Property[]) {
    const instance = mapInstanceRef.current
    if (!instance) return
    const { L, map } = instance

    for (const marker of markersRef.current.values()) marker.remove()
    markersRef.current.clear()

    const mappable = homeList.filter(isMappable)

    for (const home of mappable) {
      const marker = L.marker([home.lat, home.lng] as [number, number], {
        zIndexOffset: 400,
        icon: L.divIcon({
          className: 'home-pin-icon',
          // Left unset deliberately: the pill is as wide as its price, and a
          // fixed size would clip "$2,400" or offset "$650". See rule 3.
          iconSize: undefined,
          iconAnchor: [0, 0],
          html: pinHtml(home),
        }),
      })
        .addTo(map)
        .bindPopup(popupHtml(home), { maxWidth: 252, className: 'home-popup' })
        // Fetch the listing the moment its card is on screen, so the click
        // that follows has nothing left to wait for.
        .on('popupopen', () => router.prefetch(`/homes/${home.slug}`))
      markersRef.current.set(home.slug, marker)
    }

    // Frame the pins that exist rather than a fixed centre and zoom: with a
    // handful of listings a fixed view strands them in a corner. Only reframe
    // when the set of pins actually changed — see `framedRef`.
    const key = mappable.map(h => h.slug).sort().join(',')
    if (key && key !== framedRef.current) {
      framedRef.current = key
      if (mappable.length > 1) {
        map.fitBounds(
          L.latLngBounds(mappable.map(h => [h.lat, h.lng] as [number, number])),
          { padding: [60, 60], maxZoom: 15 },
        )
      } else {
        map.setView([mappable[0].lat, mappable[0].lng] as [number, number], 15)
      }
    }
  }

  useEffect(() => {
    drawPins(homes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homes])

  // ── Hover, from the list or the map ────────────────────────────────────────
  // The old version rebuilt every icon's HTML on each hover. A class on the
  // container plus one on the hovered pin does the same work in CSS, and keeps
  // the markup in one place.
  useEffect(() => {
    const instance = mapInstanceRef.current
    if (!instance) return
    instance.map.getContainer().classList.toggle('has-hover', !!hoveredId)
    for (const [slug, marker] of markersRef.current) {
      const el = marker.getElement() as HTMLElement | null
      if (!el) continue
      const isActive = slug === hoveredId
      el.classList.toggle('is-active', isActive)
      marker.setZIndexOffset(isActive ? 1200 : 400)
    }
  }, [hoveredId, homes])

  // ── Category chips ─────────────────────────────────────────────────────────
  function syncLandmarkLayers(next: Set<LandmarkCategoryId>) {
    const instance = mapInstanceRef.current
    if (!instance) return
    const { map } = instance
    for (const [id, group] of landmarkLayersRef.current) {
      const shouldShow = next.has(id)
      const showing = map.hasLayer(group)
      if (shouldShow && !showing) group.addTo(map)
      else if (!shouldShow && showing) map.removeLayer(group)
    }
  }

  useEffect(() => {
    syncLandmarkLayers(active)
  }, [active])

  function toggle(id: LandmarkCategoryId) {
    setActive(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <>
      <style>{MAP_CSS}</style>
      <div className="browse-map" onClick={onMapClick}>
        <div ref={mapRef} className="browse-map-canvas" />

        {/* What is on the map besides the homes. Collapsed on a phone, where
            the map is 300px tall and a seven-row panel would be the map. */}
        <div className={`lm-panel${panelOpen ? ' is-open' : ''}`}>
          <button
            type="button"
            className="lm-panel-toggle"
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen(o => !o)}
          >
            Nearby
            <span className="lm-panel-caret" aria-hidden="true" />
          </button>
          <div className="lm-panel-body">
            {LANDMARK_CATEGORIES.map(category => {
              const on = active.has(category.id)
              return (
                <button
                  key={category.id}
                  type="button"
                  className={`lm-chip${on ? ' is-on' : ''}`}
                  style={{ '--lm': category.color } as React.CSSProperties}
                  aria-pressed={on}
                  onClick={() => toggle(category.id)}
                >
                  <span
                    className="lm-chip-glyph"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: categoryGlyph(category, 12) }}
                  />
                  {category.label}
                  <span className="lm-chip-count">{counts[category.id]}</span>
                </button>
              )
            })}
            <p className="lm-panel-foot">Names appear as you zoom in.</p>
          </div>
        </div>

        {/* The map used to drop coordinate-less listings in silence, so the
            pin count quietly disagreed with the result count beside it. Say
            which it is rather than letting the student miscount. */}
        {pinned === 0 ? (
          <div className="map-empty">
            <div className="map-empty-title">No map pins yet</div>
            <div className="map-empty-sub">
              {homes.length === 0
                ? 'No homes match these filters.'
                : `${
                    homes.length === 1 ? 'This home does not' : `None of these ${homes.length} homes`
                  } have a location set yet — use the list to browse them.`}
            </div>
          </div>
        ) : (
          missing > 0 && (
            <div className="map-note">
              {pinned} of {homes.length} on the map
              <span className="map-note-rest">
                · {missing} {missing === 1 ? 'has' : 'have'} no location yet
              </span>
            </div>
          )
        )}
      </div>
    </>
  )
}

/** Listing copy is landlord-written and goes into injected markup. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function popupHtml(home: Property): string {
  const img = home.images?.[0]
  return (
    `<div class="hp">` +
    (img ? `<img class="hp-img" src="${escapeHtml(img)}" alt="" />` : '') +
    `<div class="hp-name">${escapeHtml(home.name)}</div>` +
    `<div class="hp-addr">${escapeHtml(home.address)}</div>` +
    `<div class="hp-row">` +
    `<span class="hp-price">$${home.price.toLocaleString()}<span>/mo</span></span>` +
    `<span class="hp-open">${home.available} open</span>` +
    `</div>` +
    `<a class="hp-cta" href="/homes/${encodeURIComponent(home.slug)}">View home →</a>` +
    `</div>`
  )
}

const MAP_CSS = `
.browse-map { position: relative; width: 100%; height: 100%; }
/* The colour the basemap fades into — see the filter below. */
.browse-map-canvas { width: 100%; height: 100%; background: #F7F3F0; }

/* Rule 1: the tile pane only. OSM's standard style is drawn to be read on its
   own, with saturated landuse and its own name for every street, park and rail
   stop. Here it is the backdrop to our pins, and at full strength it competes
   with them — OSM labels the rail stops this map already labels, in a second
   voice, which is most of what made the old map feel busy.
   So the tiles are drained of colour, and opacity fades what is left into the
   container's background, leaving streets and shapes legible as a substrate
   while OSM's lettering drops back. The pins, the glyphs and the campus
   outline all live in other panes and keep their full strength; putting this
   on the container instead would wash out those too. */
.browse-map-canvas .leaflet-tile-pane {
  filter: saturate(0.16) brightness(1.07) contrast(0.88);
  opacity: 0.74;
}

/* ── Campus ──────────────────────────────────────────────────────────────── */
.campus-label-icon { pointer-events: none; }
.browse-map-canvas .campus-label {
  position: absolute; left: 0; top: 0; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center; gap: 1px;
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 12px; font-weight: 700; line-height: 1.1;
  letter-spacing: 0.09em; text-transform: uppercase;
  color: ${MAROON}; opacity: 0.72;
  text-shadow: 0 1px 0 rgba(255,255,255,0.9), 0 0 6px rgba(255,255,255,0.85);
  white-space: nowrap;
}
.browse-map-canvas .campus-label span { font-size: 10px; font-weight: 600; letter-spacing: 0.14em; }

/* ── Landmarks ───────────────────────────────────────────────────────────── */
.lm-icon { pointer-events: auto; }
.browse-map-canvas .lm {
  position: absolute; left: 0; top: 0; transform: translate(-50%, -50%);
  display: flex; align-items: center; gap: 5px;
  cursor: default;
}
.browse-map-canvas .lm-disc {
  flex: none;
  width: 23px; height: 23px; border-radius: 50%;
  display: grid; place-items: center;
  background: #fff;
  border: 1px solid color-mix(in srgb, var(--lm) 32%, #fff);
  box-shadow: 0 1px 3px rgba(31,21,23,0.16);
  transition: transform 0.15s ease;
}
.browse-map-canvas .lm:hover .lm-disc { transform: scale(1.12); }
.browse-map-canvas .lm-name {
  display: none;
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 11px; font-weight: 600; letter-spacing: -0.01em;
  color: ${INK}; white-space: nowrap;
  padding: 2px 6px; border-radius: 5px;
  background: rgba(255,252,250,0.86);
  text-shadow: 0 1px 0 rgba(255,255,255,0.8);
}
.browse-map-canvas.lm-labelled .lm-name { display: block; }
/* With a pin hovered, the landmarks step back so the price stands out. */
.browse-map-canvas.has-hover .lm { opacity: 0.45; }

.lm-tip {
  background: ${MAROON_DEEP} !important; color: #fff !important;
  border: none !important; border-radius: 7px !important;
  box-shadow: 0 4px 14px rgba(31,21,23,0.26) !important;
  font-family: var(--hh-font-ui), system-ui, sans-serif !important;
  font-size: 12px !important; line-height: 1.35 !important;
  padding: 5px 9px !important; white-space: nowrap !important;
}
.lm-tip strong { display: block; font-weight: 600; }
.lm-tip span { display: block; font-size: 10.5px; opacity: 0.72; }
.lm-tip::before { display: none !important; }

/* ── Listing pins ────────────────────────────────────────────────────────── */
.home-pin-icon { background: none; border: none; }
/* Rule 3: the anchor is this element's top-left, and the pill centres itself
   over it, so the tail lands on the address at any price width. */
.browse-map-canvas .home-pin {
  position: absolute; left: 0; top: 0;
  transform: translate(-50%, -100%);
  display: block; cursor: pointer;
  padding: 5px 11px 5px;
  border-radius: 100px;
  background: ${MAROON_DEEP};
  border: 1.5px solid rgba(255,255,255,0.82);
  box-shadow: 0 2px 7px rgba(31,21,23,0.3);
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  white-space: nowrap;
  transition: background 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease,
    border-color 0.16s ease;
}
.browse-map-canvas .home-pin-price {
  font-size: 12.5px; font-weight: 700; color: #fff; letter-spacing: -0.02em;
}
.browse-map-canvas .home-pin-per { font-size: 10px; font-weight: 500; opacity: 0.68; }
.browse-map-canvas .home-pin-tail {
  position: absolute; left: 50%; bottom: -6px;
  transform: translateX(-50%) rotate(45deg);
  width: 9px; height: 9px; border-radius: 1px;
  background: ${MAROON_DEEP};
  border-right: 1.5px solid rgba(255,255,255,0.82);
  border-bottom: 1.5px solid rgba(255,255,255,0.82);
  margin-bottom: 1px;
  transition: background 0.16s ease, border-color 0.16s ease;
}
.browse-map-canvas .home-pin:hover,
.browse-map-canvas .home-pin-icon.is-active .home-pin {
  background: ${MAROON};
  border-color: ${GOLD};
  box-shadow: 0 5px 16px rgba(140,29,64,0.42);
}
.browse-map-canvas .home-pin:hover .home-pin-tail,
.browse-map-canvas .home-pin-icon.is-active .home-pin-tail {
  background: ${MAROON};
  border-right-color: ${GOLD};
  border-bottom-color: ${GOLD};
}
/* One card hovered in the list means every other pin is, for that moment,
   not the answer. */
.browse-map-canvas.has-hover .home-pin-icon:not(.is-active) .home-pin { opacity: 0.4; }

/* ── Popup ───────────────────────────────────────────────────────────────── */
.leaflet-popup-content-wrapper {
  border-radius: 14px !important;
  box-shadow: 0 12px 40px rgba(31,21,23,0.16) !important;
  border: 1px solid var(--hh-border-faint, #E3D9D5) !important;
  padding: 0 !important; overflow: hidden;
  background: var(--hh-bg, #FFF7F2) !important;
}
.leaflet-popup-content { margin: 13px 14px !important; }
.leaflet-popup-tip-container { display: none; }
.hp { font-family: var(--hh-font-ui), system-ui, sans-serif; min-width: 212px; }
.hp-img {
  width: 100%; height: 116px; object-fit: cover;
  border-radius: 9px; margin-bottom: 10px; display: block;
}
.hp-name { font-size: 14px; font-weight: 600; color: ${INK}; line-height: 1.3; margin-bottom: 3px; }
.hp-addr { font-size: 11.5px; color: ${INK_MUTED}; margin-bottom: 9px; }
.hp-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 11px; gap: 8px; }
.hp-price { font-size: 18px; font-weight: 700; color: ${MAROON}; letter-spacing: -0.03em; }
.hp-price span { font-size: 11px; font-weight: 400; color: ${INK_MUTED}; letter-spacing: 0; }
.hp-open {
  font-size: 11px; font-weight: 600; white-space: nowrap;
  background: rgba(140,29,64,0.08); color: ${MAROON};
  padding: 3px 9px; border-radius: 20px;
}
.hp-cta {
  display: block; text-align: center; text-decoration: none;
  background: ${MAROON}; color: #fff;
  padding: 10px 12px; border-radius: 100px;
  font-size: 13px; font-weight: 600; letter-spacing: -0.01em;
}

/* ── Leaflet chrome ──────────────────────────────────────────────────────── */
.leaflet-control-zoom {
  border: 1px solid var(--hh-border-faint, #E3D9D5) !important;
  border-radius: 10px !important; overflow: hidden;
  box-shadow: 0 2px 10px rgba(31,21,23,0.08) !important;
}
.leaflet-control-zoom a {
  color: ${INK} !important; font-size: 16px !important;
  background: var(--hh-bg, #FFF7F2) !important;
}
.leaflet-control-zoom a:hover { background: var(--hh-bg-alt, #FBEFE7) !important; }
.leaflet-control-attribution {
  font-size: 9px !important;
  background: rgba(255,247,242,0.85) !important;
  backdrop-filter: blur(6px);
  border-radius: 8px !important; padding: 3px 8px !important;
  color: ${INK_MUTED} !important;
}

/* ── Overlays ────────────────────────────────────────────────────────────── */
/* Leaflet's own panes run from z-index 400 and its controls sit at 800, so
   anything drawn over a map needs a z-index of its own or it renders under
   the tiles. */
.lm-panel {
  position: absolute; left: 12px; top: 12px; z-index: 620;
  width: max-content; max-width: calc(100% - 24px);
  background: rgba(255,247,242,0.95);
  backdrop-filter: blur(8px);
  border: 1px solid var(--hh-border-faint, #E3D9D5);
  border-radius: 13px;
  box-shadow: 0 3px 14px rgba(31,21,23,0.1);
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  overflow: hidden;
}
.lm-panel-toggle {
  display: none; width: 100%;
  align-items: center; justify-content: space-between; gap: 8px;
  background: none; border: none; cursor: pointer;
  padding: 8px 12px;
  font: inherit; font-size: 12px; font-weight: 600;
  color: var(--hh-text, ${INK}); letter-spacing: -0.01em;
}
.lm-panel-caret {
  width: 7px; height: 7px; flex: none;
  border-right: 1.6px solid ${INK_MUTED};
  border-bottom: 1.6px solid ${INK_MUTED};
  transform: rotate(45deg) translateY(-1px);
  transition: transform 0.18s ease;
}
.lm-panel.is-open .lm-panel-caret { transform: rotate(-135deg) translateY(-1px); }
.lm-panel-body { display: flex; flex-wrap: wrap; gap: 5px; padding: 8px; max-width: 260px; }
.lm-chip {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 4px 8px 4px 6px;
  border-radius: 100px; cursor: pointer;
  border: 1px solid var(--hh-border-faint, #E3D9D5);
  background: #fff;
  font: inherit; font-size: 11.5px; font-weight: 500;
  color: var(--hh-text-muted, ${INK_MUTED});
  letter-spacing: -0.01em;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.lm-chip:hover { border-color: color-mix(in srgb, var(--lm) 45%, #fff); }
.lm-chip.is-on {
  background: color-mix(in srgb, var(--lm) 9%, #fff);
  border-color: color-mix(in srgb, var(--lm) 38%, #fff);
  color: var(--lm); font-weight: 600;
}
.lm-chip-glyph { display: grid; place-items: center; opacity: 0.4; transition: opacity 0.15s ease; }
.lm-chip.is-on .lm-chip-glyph { opacity: 1; }
.lm-chip-count { font-size: 10px; font-weight: 500; opacity: 0.6; font-variant-numeric: tabular-nums; }
.lm-panel-foot {
  flex-basis: 100%; margin: 2px 2px 0;
  font-size: 10.5px; line-height: 1.4;
  color: var(--hh-text-muted, ${INK_MUTED}); opacity: 0.85;
}

.map-note {
  position: absolute; right: 12px; top: 12px; z-index: 620;
  max-width: calc(100% - 24px);
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
  background: rgba(255,247,242,0.95);
  backdrop-filter: blur(6px);
  border: 1px solid var(--hh-border-faint, #E3D9D5);
  border-radius: 100px; padding: 6px 12px;
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  font-size: 11.5px; font-weight: 600;
  color: var(--hh-text-2, #4A3D3B);
  box-shadow: 0 2px 10px rgba(31,21,23,0.08);
  letter-spacing: -0.01em;
}
.map-note-rest { color: var(--hh-text-muted, ${INK_MUTED}); font-weight: 400; }

.map-empty {
  position: absolute; inset: 0; z-index: 640;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; padding: 24px; text-align: center;
  background: var(--hh-bg-alt, #FBEFE7);
  font-family: var(--hh-font-ui), system-ui, sans-serif;
}
.map-empty-title { font-size: 14px; font-weight: 600; color: var(--hh-text, ${INK}); letter-spacing: -0.01em; }
.map-empty-sub { font-size: 12.5px; color: var(--hh-text-muted, ${INK_MUTED}); line-height: 1.5; max-width: 260px; }

/* On a phone the map is 300px tall, so the panel collapses to its header and
   the chips are a tap away rather than half the map. */
@media (max-width: 900px) {
  .lm-panel-toggle { display: flex; }
  .lm-panel-body { display: none; }
  .lm-panel.is-open .lm-panel-body {
    display: flex; border-top: 1px solid var(--hh-border-faint, #E3D9D5);
    max-width: min(260px, calc(100vw - 48px));
  }
  .lm-panel-foot { display: none; }
}
`
