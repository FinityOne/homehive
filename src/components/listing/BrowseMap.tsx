'use client'

/**
 * The map beside the browse list.
 *
 * It answers "where is this, relative to the things I use?" — so it draws the
 * ASU Tempe boundary, a curated set of student landmarks (see
 * `src/lib/campusMap.ts`, which owns the data and where it came from), and one
 * price pin per listing we know the location of.
 *
 * Five rules this file exists to hold:
 *
 * 1. **The basemap is never named here.** It comes from `attachBasemap`
 *    (`src/lib/mapChrome.ts`), which picks the keyless vector style or the
 *    raster fallback and credits whichever one loaded. A tile URL written out
 *    beside a map is exactly how this map spent months rendering grey squares
 *    stamped "API KEY REQUIRED" with nothing failing anywhere.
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
 * 4. **Where a listing is comes from `src/lib/complexGeo.ts`, not from this
 *    file.** Most listings never typed an address, and name their apartment
 *    complex instead; that engine turns the one into the other, and the
 *    backfill script writes the same answers into the database. A listing
 *    located that way is at the complex's front door, not in its unit, and is
 *    drawn as an *area* with a soft pin rather than a sharp one. An
 *    approximate pin that looks exact is a lie a renter drives to.
 * 5. **The popup has behaviour, so it is wired on `popupopen`.** A photo
 *    slider cannot be a string. The markup is built with every photo in it and
 *    one delegated listener per open popup drives the track; each handler stops
 *    propagation, because a click that reaches Leaflet closes the thing being
 *    clicked.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type * as Leaflet from 'leaflet'
import type { Property } from '@/lib/properties'
import { ASU_TEMPE, milesBetween } from '@/lib/listingGeo'
import { resolveAll, type ResolvedGeo } from '@/lib/complexGeo'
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
import {
  MAP_CHROME_CSS,
  MAP_GOLD as GOLD,
  MAP_GOLD_BRIGHT as GOLD_BRIGHT,
  MAP_INK as INK,
  MAP_INK_MUTED as INK_MUTED,
  MAP_MAROON as MAROON,
  MAP_MAROON_DEEP as MAROON_DEEP,
  attachBasemap,
  basemapVars,
  escapeMapHtml,
  landmarkMarkerHtml,
  landmarkTooltipHtml,
} from '@/lib/mapChrome'

/** Labels beside the landmark glyphs appear from this zoom up. */
const LABEL_ZOOM = 15

/**
 * The radius, in metres, of the circle under an approximate pin.
 *
 * Roughly a large apartment complex's footprint. Big enough to read as "around
 * here" rather than "here", small enough that it does not swallow the block.
 */
const APPROX_RADIUS_M = 110

export default function BrowseMap({
  homes,
  hoveredId,
  selectedId,
  onSelect,
}: {
  homes: Property[]
  hoveredId: string | null
  /** The listing the list has selected, if any — its pin opens and leads. */
  selectedId?: string | null
  /** Clicking a pin tells the list, so the two halves stay one view. */
  onSelect?: (slug: string) => void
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
  /** The soft circle drawn under each approximate pin, removed with it. */
  const areasRef = useRef<Map<string, Leaflet.Circle>>(new Map())
  /**
   * Each pin's resting stacking order.
   *
   * `setZIndexOffset` writes through to `marker.options.zIndexOffset`, so the
   * options cannot be used to remember what a pin was before it was raised —
   * reading them back restores the raised value and every pin hovered once
   * stays permanently on top, featured or not.
   */
  const baseZRef = useRef<Map<string, number>>(new Map())
  /** One Leaflet layer group per category, added and removed by the chips. */
  const landmarkLayersRef = useRef<Map<LandmarkCategoryId, Leaflet.LayerGroup>>(new Map())
  /**
   * Which pins the view was last framed around. Without this, every filter
   * change re-runs `fitBounds` even when the same homes are still showing,
   * and the map lurches while the student is reading it.
   */
  const framedRef = useRef<string>('')
  /** The latest `onSelect`, so a marker's click handler never goes stale. */
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  const [active, setActive] = useState<Set<LandmarkCategoryId>>(
    () => new Set(defaultActiveCategories()),
  )
  const [panelOpen, setPanelOpen] = useState(false)

  // One resolution pass for the whole result set, shared by the pins, the
  // counts and the note at the top of the map. Memoised on the list itself:
  // the engine builds a directory of every complex in the feed, and redoing
  // that on an unrelated re-render is work for nothing.
  const geo = useMemo(() => resolveAll(homes), [homes])
  const geoRef = useRef<Map<string, ResolvedGeo>>(geo)
  geoRef.current = geo

  const pinned = homes.filter(h => geo.has(h.slug)).length
  const approximate = homes.filter(h => geo.get(h.slug)?.precision === 'approximate').length
  const missing = homes.length - pinned
  const counts = landmarkCountsByCategory()

  // ── Build the map once ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return
    // Captured, not read in the cleanup: these Maps are created once and only
    // ever mutated, so holding them here is the same objects and keeps the
    // teardown from reaching through a ref it may no longer own.
    const markers = markersRef.current
    const areas = areasRef.current
    const baseZ = baseZRef.current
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

      // Only reaches the raster fallback: the vector basemap draws into its
      // own canvas, not a tile pane, and is already pale.
      for (const [prop, value] of Object.entries(basemapVars('soft'))) {
        map.getContainer().style.setProperty(prop, value)
      }

      // The shared basemap: Positron where the browser can draw vector tiles,
      // raster OSM where it cannot, with the credit line naming whichever one
      // loaded. Never a tile URL written out here — that is how it went
      // unnoticed when CARTO put its style behind an API key and every tile
      // on this map became a grey square reading "API KEY REQUIRED".
      void attachBasemap(L, map)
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
          html: `<div class="campus-label">ASU Tempe<span>campus</span></div>`,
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
              html: landmarkMarkerHtml(category, lm.name),
            }),
          })
            .bindTooltip(landmarkTooltipHtml(lm.name, lm.where), {
              direction: 'top',
              offset: [0, -12],
              className: 'lm-tip',
            })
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

      // A popup's photo slider is behaviour, and behaviour cannot live in the
      // marker's HTML string. One listener per opened popup, bound here so it
      // is torn down with the map.
      map.on('popupopen', e => wireSlider((e as Leaflet.PopupEvent).popup))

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
        areas.clear()
        baseZ.clear()
        landmarkLayers.clear()
        framedRef.current = ''
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Listing pins ───────────────────────────────────────────────────────────
  function pinHtml(home: Property, resolved: ResolvedGeo) {
    const featured = home.is_featured
    const approx = resolved.precision === 'approximate'
    return (
      `<div class="home-pin${featured ? ' is-featured' : ''}${approx ? ' is-approx' : ''}" data-slug="${escapeMapHtml(home.slug)}">` +
      // A featured listing earns the one star on this map. The glyph is drawn
      // rather than typed: an emoji star renders differently on every platform
      // and is the wrong size on all of them.
      (featured
        ? `<svg class="home-pin-star" viewBox="0 0 24 24" aria-hidden="true">` +
          `<path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4 6.2 20.5l1.1-6.5L2.6 9.4l6.5-.9z"/></svg>`
        : '') +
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
    for (const area of areasRef.current.values()) area.remove()
    areasRef.current.clear()
    baseZRef.current.clear()

    const resolved = geoRef.current
    const mappable = homeList.filter(h => resolved.has(h.slug))

    // Featured pins are added last so they land on top of the maroon ones
    // wherever two listings share a building — the gold is the point.
    const ordered = [...mappable].sort(
      (a, b) => Number(a.is_featured) - Number(b.is_featured),
    )

    for (const home of ordered) {
      const geoFor = resolved.get(home.slug)!
      const at = [geoFor.lat, geoFor.lng] as [number, number]

      // The area under an approximate pin. Drawn first and non-interactive, so
      // the pin above it stays the thing you click.
      if (geoFor.precision === 'approximate') {
        areasRef.current.set(
          home.slug,
          L.circle(at, {
            radius: APPROX_RADIUS_M,
            interactive: false,
            color: MAROON,
            weight: 1,
            opacity: 0.4,
            dashArray: '3 4',
            fillColor: MAROON,
            fillOpacity: 0.07,
          }).addTo(map),
        )
      }

      const marker = L.marker(at, {
        zIndexOffset: home.is_featured ? 700 : 400,
        icon: L.divIcon({
          className: `home-pin-icon${home.is_featured ? ' is-featured-icon' : ''}`,
          // Left unset deliberately: the pill is as wide as its price, and a
          // fixed size would clip "$2,400" or offset "$650". See rule 3.
          iconSize: undefined,
          iconAnchor: [0, 0],
          html: pinHtml(home, geoFor),
        }),
      })
        .addTo(map)
        .bindPopup(popupHtml(home, geoFor), {
          maxWidth: 288,
          minWidth: 248,
          className: 'home-popup',
          // The slider is the tallest thing in the popup; without this Leaflet
          // opens it half off the top of a 300px-tall phone map.
          autoPanPadding: [16, 16],
          closeButton: true,
        })
        // Fetch the listing the moment its popup opens, so the click that
        // follows has nothing left to wait for.
        .on('popupopen', () => router.prefetch(`/homes/${home.slug}`))
      marker.on('click', () => onSelectRef.current?.(home.slug))
      markersRef.current.set(home.slug, marker)
      baseZRef.current.set(home.slug, home.is_featured ? 700 : 400)
    }

    // Frame the pins that exist rather than a fixed centre and zoom: with a
    // handful of listings a fixed view strands them in a corner. Only reframe
    // when the set of pins actually changed — see `framedRef`.
    const key = mappable.map(h => h.slug).sort().join(',')
    if (key && key !== framedRef.current) {
      framedRef.current = key
      if (mappable.length > 1) {
        map.fitBounds(
          L.latLngBounds(mappable.map(h => [resolved.get(h.slug)!.lat, resolved.get(h.slug)!.lng] as [number, number])),
          { padding: [60, 60], maxZoom: 15 },
        )
      } else {
        const only = resolved.get(mappable[0].slug)!
        map.setView([only.lat, only.lng] as [number, number], 15)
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
      marker.setZIndexOffset(isActive ? 1200 : (baseZRef.current.get(slug) ?? 400))
    }
  }, [hoveredId, homes])

  // ── Selection, from the list ───────────────────────────────────────────────
  // Clicking a card on the list opens that listing's popup and brings the pin
  // into view — the half of the Redfin/Zillow two-pane behaviour that the list
  // drives. The map only pans if the pin is off screen, because yanking the
  // viewport under someone reading it is worse than a pin near the edge.
  useEffect(() => {
    const instance = mapInstanceRef.current
    if (!instance || !selectedId) return
    const marker = markersRef.current.get(selectedId)
    if (!marker) return
    const { map } = instance
    if (!map.getBounds().pad(-0.12).contains(marker.getLatLng())) {
      map.panTo(marker.getLatLng(), { animate: true })
    }
    marker.openPopup()
  }, [selectedId, homes])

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
      <style>{MAP_CHROME_CSS}</style>
      <style>{MAP_CSS}</style>
      <div className="browse-map" onClick={onMapClick}>
        <div ref={mapRef} className="browse-map-canvas map-chrome" />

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
            which it is rather than letting the student miscount — and say how
            many of the pins are the complex rather than the unit, because that
            is the difference between a pin and an area on this map. */}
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
          (missing > 0 || approximate > 0) && (
            <div className="map-note">
              {pinned} of {homes.length} on the map
              <span className="map-note-rest">
                {missing > 0 && (
                  <>
                    {' '}· {missing} {missing === 1 ? 'has' : 'have'} no location yet
                  </>
                )}
                {approximate > 0 && (
                  <>
                    {' '}· {approximate} shown at {approximate === 1 ? 'its' : 'their'} complex
                  </>
                )}
              </span>
            </div>
          )
        )}
      </div>
    </>
  )
}

// ── The popup ────────────────────────────────────────────────────────────────

/**
 * How many photos a popup slider holds.
 *
 * A listing can carry twenty, and a popup that preloads twenty full-size
 * images on a click is a map that stutters every time one is opened. Five is
 * enough to tell whether it is worth opening the listing, which is all a popup
 * is for.
 */
const POPUP_PHOTOS = 5

function popupHtml(home: Property, resolved: ResolvedGeo): string {
  const photos = (home.images ?? []).filter(Boolean).slice(0, POPUP_PHOTOS)
  const miles = milesBetween({ lat: resolved.lat, lng: resolved.lng }, ASU_TEMPE)
  const isSub = home.listing_type === 'sublease' || home.listing_type === 'lease_transfer'
  const kind =
    home.listing_type === 'sublease'
      ? 'Sublease'
      : home.listing_type === 'lease_transfer'
        ? 'Lease transfer'
        : 'For rent'

  const slides = photos.length
    ? `<div class="hps" data-count="${photos.length}">` +
      `<div class="hps-track">` +
      photos
        .map(
          (url, i) =>
            `<img class="hps-img" src="${escapeMapHtml(url)}" alt="" ` +
            // Only the first photo is worth fetching eagerly: the rest are
            // behind a tap that most people never make.
            `loading="${i === 0 ? 'eager' : 'lazy'}" draggable="false" />`,
        )
        .join('') +
      `</div>` +
      (photos.length > 1
        ? `<button class="hps-nav hps-prev" type="button" aria-label="Previous photo">‹</button>` +
          `<button class="hps-nav hps-next" type="button" aria-label="Next photo">›</button>` +
          `<div class="hps-dots">` +
          photos
            .map((_, i) => `<button class="hps-dot${i === 0 ? ' is-on' : ''}" type="button" data-i="${i}" aria-label="Photo ${i + 1}"></button>`)
            .join('') +
          `</div>` +
          `<div class="hps-count"><span class="hps-at">1</span>/${photos.length}</div>`
        : '') +
      `</div>`
    : `<div class="hps hps-empty">No photos yet</div>`

  const badges =
    `<span class="hp-badge${home.is_featured ? ' is-featured' : ''}">${home.is_featured ? '★ Featured' : escapeMapHtml(kind)}</span>` +
    (home.listing_status === 'rented' ? `<span class="hp-badge is-rented">Rented · waitlist</span>` : '')

  return (
    `<div class="hp">` +
    slides +
    `<div class="hp-body">` +
    `<div class="hp-badges">${badges}</div>` +
    `<div class="hp-name">${escapeMapHtml(home.name)}</div>` +
    // An approximate pin says so here, in the one place a renter is deciding
    // whether to drive over. "Tempe, AZ" as an address line would be worse
    // than useless; the complex it matched is the actual information.
    (resolved.precision === 'approximate'
      ? `<div class="hp-addr is-approx">Approximate — at ${escapeMapHtml(resolved.label ?? 'the complex it names')}</div>`
      : `<div class="hp-addr">${escapeMapHtml(home.address)}</div>`) +
    `<div class="hp-facts">` +
    `<span>${home.beds} bed</span><span>${home.baths} bath</span>` +
    `<span>${miles.toFixed(1)} mi to ASU</span>` +
    (isSub ? '' : `<span>${home.available} open</span>`) +
    `</div>` +
    `<div class="hp-row">` +
    `<span class="hp-price">$${home.price.toLocaleString()}<span>/mo</span></span>` +
    `</div>` +
    `<a class="hp-cta" href="/homes/${encodeURIComponent(home.slug)}">View home →</a>` +
    `</div>` +
    `</div>`
  )
}

/**
 * Give an open popup's photo slider its behaviour.
 *
 * Runs on every `popupopen` because Leaflet rebuilds the popup's DOM each time
 * it opens, so there is nothing to bind to until then. Everything is read off
 * the element — no state is held between opens, and a popup that closes takes
 * its listeners with it.
 */
function wireSlider(popup: Leaflet.Popup) {
  const root = popup.getElement()?.querySelector<HTMLElement>('.hps')
  if (!root) return
  const track = root.querySelector<HTMLElement>('.hps-track')
  const count = Number(root.dataset.count ?? '1')
  if (!track || count < 2) return

  let at = 0
  const dots = Array.from(root.querySelectorAll<HTMLElement>('.hps-dot'))
  const readout = root.querySelector<HTMLElement>('.hps-at')

  const show = (next: number) => {
    at = (next + count) % count
    track.style.transform = `translateX(-${at * 100}%)`
    dots.forEach((d, i) => d.classList.toggle('is-on', i === at))
    if (readout) readout.textContent = String(at + 1)
  }

  // Every handler stops propagation: a click that reaches the map closes the
  // popup, so without this the first tap on "next" dismisses the thing being
  // navigated.
  const on = (el: Element | null, fn: () => void) => {
    el?.addEventListener('click', e => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    })
  }
  on(root.querySelector('.hps-prev'), () => show(at - 1))
  on(root.querySelector('.hps-next'), () => show(at + 1))
  for (const dot of dots) on(dot, () => show(Number(dot.dataset.i ?? '0')))
}

const MAP_CSS = `
/* Everything Leaflet draws carries a z-index of its own — panes from 200 to
   700, controls at 800, the corner containers at 1000 — and none of that is
   contained unless the element wrapping the map is a stacking context. Without
   one, the map paints OVER the page's own fixed chrome: on /homes the floating
   Map/List pill rendered underneath the tile pane, which is why opening the
   map left no way back to the list, and on a listing the sticky phone CTA bar
   went the same way. Isolating here keeps the map's internal stack inside the
   map. */
.browse-map { position: relative; isolation: isolate; z-index: 0; width: 100%; height: 100%; }
/* The colour the basemap fades into — see the filter below. */
.browse-map-canvas { width: 100%; height: 100%; background: #F7F3F0; }

/* The basemap treatment, the campus label, the landmark discs and Leaflet's
   own chrome are shared with the listing map and live in MAP_CHROME_CSS
   (src/lib/mapChrome.ts). Only what is particular to browsing is below. */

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
  display: flex; align-items: center; gap: 3px; cursor: pointer;
  padding: 5px 11px 5px;
  border-radius: 100px;
  background: ${MAROON_DEEP};
  border: 1.5px solid rgba(255,255,255,0.82);
  box-shadow: 0 2px 7px rgba(31,21,23,0.3);
  font-family: var(--hh-font-ui), system-ui, sans-serif;
  white-space: nowrap;
  transition: background 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease,
    border-color 0.16s ease, transform 0.16s ease;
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

/* ── Featured: the one gold thing on this map ────────────────────────────── */
/* Gold is a FILL here and never the lettering — the ink on it stays maroon,
   because gold text on gold is the contrast trap this palette is full of.
   The glow is what makes it read as premium rather than as a second colour of
   pin; it is drawn with two shadows so it survives on a pale basemap. */
.browse-map-canvas .home-pin.is-featured {
  background: linear-gradient(180deg, ${GOLD_BRIGHT} 0%, ${GOLD} 100%);
  border-color: #fff;
  box-shadow: 0 2px 10px rgba(31,21,23,0.26), 0 0 0 4px rgba(255,216,77,0.34);
  padding-left: 8px;
}
.browse-map-canvas .home-pin.is-featured .home-pin-price { color: ${MAROON_DEEP}; }
.browse-map-canvas .home-pin.is-featured .home-pin-per { color: ${MAROON}; opacity: 0.75; }
.browse-map-canvas .home-pin.is-featured .home-pin-tail {
  background: ${GOLD};
  border-right-color: #fff; border-bottom-color: #fff;
}
.browse-map-canvas .home-pin-star {
  width: 11px; height: 11px; flex: none;
  fill: ${MAROON_DEEP};
}

/* ── Approximate: a listing located at its complex, not at its door ──────── */
/* A dashed edge is the only honest difference available at this size, and it
   reads the same way on a map as it does on a boundary: "about here". The
   circle under it is drawn in Leaflet, not here. */
.browse-map-canvas .home-pin.is-approx {
  border-style: dashed;
  border-color: rgba(255,255,255,0.7);
  box-shadow: 0 2px 6px rgba(31,21,23,0.22);
}
.browse-map-canvas .home-pin.is-approx .home-pin-price { opacity: 0.93; }

/* ── Hover and selection ─────────────────────────────────────────────────── */
.browse-map-canvas .home-pin:hover,
.browse-map-canvas .home-pin-icon.is-active .home-pin {
  background: ${MAROON};
  border-color: ${GOLD};
  box-shadow: 0 5px 16px rgba(140,29,64,0.42);
  transform: translate(-50%, -100%) scale(1.06);
}
.browse-map-canvas .home-pin:hover .home-pin-tail,
.browse-map-canvas .home-pin-icon.is-active .home-pin-tail {
  background: ${MAROON};
  border-right-color: ${GOLD};
  border-bottom-color: ${GOLD};
}
/* A featured pin stays gold when it is the hovered one — losing the gold on
   hover would mean the premium treatment disappears exactly when someone is
   looking at it. */
.browse-map-canvas .home-pin.is-featured:hover,
.browse-map-canvas .home-pin-icon.is-active .home-pin.is-featured {
  background: linear-gradient(180deg, #FFE487 0%, ${GOLD_BRIGHT} 100%);
  border-color: #fff;
  box-shadow: 0 6px 18px rgba(31,21,23,0.3), 0 0 0 6px rgba(255,216,77,0.4);
}
.browse-map-canvas .home-pin-icon.is-active .home-pin.is-featured .home-pin-tail,
.browse-map-canvas .home-pin.is-featured:hover .home-pin-tail {
  background: ${GOLD_BRIGHT};
  border-right-color: #fff; border-bottom-color: #fff;
}
/* One card hovered in the list means every other pin is, for that moment,
   not the answer. */
.browse-map-canvas.has-hover .home-pin-icon:not(.is-active) .home-pin { opacity: 0.4; }

/* ── Popup ───────────────────────────────────────────────────────────────── */
.leaflet-popup-content-wrapper {
  border-radius: 16px !important;
  box-shadow: 0 14px 44px rgba(31,21,23,0.18) !important;
  border: 1px solid var(--hh-border-faint, #E3D9D5) !important;
  padding: 0 !important; overflow: hidden;
  background: var(--hh-bg, #FFF7F2) !important;
}
/* The slider is flush to the popup's edges, so the usual margin moves onto
   the body instead of the wrapper. */
.leaflet-popup-content { margin: 0 !important; width: auto !important; }
.leaflet-popup-tip-container { display: none; }
.home-popup .leaflet-popup-close-button {
  top: 6px !important; right: 7px !important;
  width: 24px; height: 24px; line-height: 22px !important;
  border-radius: 100px; color: #fff !important;
  background: rgba(31,21,23,0.46); backdrop-filter: blur(3px);
  font-size: 17px; font-weight: 400;
  z-index: 3;
}
.home-popup .leaflet-popup-close-button:hover { background: rgba(31,21,23,0.68); }

.hp { font-family: var(--hh-font-ui), system-ui, sans-serif; min-width: 248px; }
.hp-body { padding: 11px 13px 13px; }

/* ── Photo slider ────────────────────────────────────────────────────────── */
.hps { position: relative; overflow: hidden; background: var(--hh-bg-alt, #FBEFE7); }
.hps-track {
  display: flex; width: 100%;
  transition: transform 0.26s cubic-bezier(0.25,0.46,0.45,0.94);
}
.hps-img {
  width: 100%; height: 150px; flex: 0 0 100%;
  object-fit: cover; display: block;
  -webkit-user-select: none; user-select: none;
}
.hps-empty {
  height: 64px; display: grid; place-items: center;
  font-size: 11.5px; color: ${INK_MUTED};
}
.hps-nav {
  position: absolute; top: 50%; transform: translateY(-50%);
  width: 26px; height: 26px; border-radius: 100px;
  border: none; cursor: pointer; z-index: 2;
  background: rgba(255,255,255,0.9); color: ${INK};
  font: inherit; font-size: 17px; line-height: 1;
  display: grid; place-items: center;
  box-shadow: 0 1px 5px rgba(31,21,23,0.22);
  opacity: 0; transition: opacity 0.16s ease, background 0.16s ease;
  padding: 0 0 2px;
}
.hps:hover .hps-nav { opacity: 1; }
.hps-nav:hover { background: #fff; }
.hps-prev { left: 7px; }
.hps-next { right: 7px; }
.hps-dots {
  position: absolute; left: 0; right: 0; bottom: 7px; z-index: 2;
  display: flex; justify-content: center; gap: 5px;
}
.hps-dot {
  width: 6px; height: 6px; padding: 0; border: none; border-radius: 100px;
  background: rgba(255,255,255,0.55); cursor: pointer;
  box-shadow: 0 0 3px rgba(31,21,23,0.4);
  transition: background 0.16s ease, width 0.16s ease;
}
.hps-dot.is-on { background: #fff; width: 14px; }
.hps-count {
  position: absolute; right: 8px; top: 8px; z-index: 2;
  background: rgba(31,21,23,0.5); color: #fff;
  border-radius: 100px; padding: 2px 8px;
  font-size: 10.5px; font-weight: 600; letter-spacing: 0.01em;
  backdrop-filter: blur(3px);
}
/* The nav arrows never fade in on a touch screen, where there is no hover —
   leaving them permanently visible is the only way they can be used. */
@media (hover: none) {
  .hps-nav { opacity: 1; }
}

/* ── Popup body ──────────────────────────────────────────────────────────── */
.hp-badges { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 7px; }
.hp-badge {
  font-size: 10.5px; font-weight: 600; letter-spacing: -0.01em;
  padding: 2.5px 8px; border-radius: 100px;
  background: rgba(140,29,64,0.08); color: ${MAROON};
  border: 1px solid rgba(140,29,64,0.16);
}
/* Dark ink on the bright gold, never gold lettering. */
.hp-badge.is-featured {
  background: linear-gradient(180deg, ${GOLD_BRIGHT} 0%, ${GOLD} 100%);
  color: ${MAROON_DEEP}; border-color: rgba(140,29,64,0.2);
}
.hp-badge.is-rented { background: rgba(31,21,23,0.06); color: ${INK_MUTED}; border-color: rgba(31,21,23,0.1); }
.hp-name { font-size: 14px; font-weight: 600; color: ${INK}; line-height: 1.3; margin-bottom: 3px; }
.hp-addr { font-size: 11.5px; color: ${INK_MUTED}; margin-bottom: 8px; }
.hp-addr.is-approx { font-style: italic; }
.hp-facts {
  display: flex; flex-wrap: wrap; gap: 4px 6px; margin-bottom: 9px;
}
.hp-facts span {
  font-size: 11px; color: var(--hh-text-2, #4A3D3B);
  background: var(--hh-bg-alt, #FBEFE7);
  border: 1px solid var(--hh-border-faint, #E3D9D5);
  border-radius: 100px; padding: 2.5px 8px; white-space: nowrap;
}
.hp-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; }
.hp-price { font-size: 19px; font-weight: 700; color: ${MAROON}; letter-spacing: -0.03em; }
.hp-price span { font-size: 11px; font-weight: 400; color: ${INK_MUTED}; letter-spacing: 0; }
.hp-cta {
  display: block; text-align: center; text-decoration: none;
  background: ${MAROON}; color: #fff;
  padding: 10px 12px; border-radius: 100px;
  font-size: 13px; font-weight: 600; letter-spacing: -0.01em;
}
.hp-cta:hover { background: ${MAROON_DEEP}; }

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
