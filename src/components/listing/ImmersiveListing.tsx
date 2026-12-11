'use client'

/**
 * The immersive listing read.
 *
 * One continuous scroll: the home pinned on a map, a descent from street grid
 * to roof, then the photos floating through space with the property's facts
 * popping in and out beside them, and finally the inquiry form on solid ground.
 *
 * Three decisions carry the whole file:
 *
 *  1. **Real scroll, never hijacked.** The track is a tall element and the
 *     stage is `position: sticky` inside it. The reader's wheel, trackpad,
 *     touch, Page Down, scrollbar and Find-on-page all keep working, and the
 *     back button lands where they left. Intercepting wheel events to "drive"
 *     the animation is what makes these pages feel broken.
 *  2. **No React state per frame.** A scroll handler that calls `setState` at
 *     60fps re-renders twenty photos a second. The frame loop writes
 *     `style.transform` / `style.opacity` on nodes it holds in refs; React
 *     renders the stage exactly once. The only state the loop touches is the
 *     HUD's photo counter, and only when the whole number changes.
 *  3. **Photos load as they are approached.** Every beat lives inside the
 *     viewport, so `loading="lazy"` would not defer a single one of them — the
 *     browser would fetch all twenty on open. The loop assigns `src` a couple
 *     of beats ahead instead.
 *
 * Readers who ask for less motion get the same content as a plain stacked
 * document; see `StaticRead` below.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { Map as LeafletMap } from 'leaflet'
import type { Property } from '@/lib/properties'
import type { PropertyFaq } from '@/lib/faqs'
import type { SocialProof } from '@/lib/listingPulse'
import {
  type Beat,
  type Panel,
  availabilityLine,
  beatProgress,
  type QuickLink,
  buildImmersiveScript,
  buildQuickLinks,
  photoOpacity,
  photoProgress,
} from '@/lib/immersiveListing'
import {
  TILE_ATTRIBUTION,
  TILE_MAX_ZOOM,
  TILE_URL,
  arcBetween,
  tileUrlsAround,
} from '@/lib/listingGeo'
import { trackListingEvent } from '@/lib/listingEvents'
import SaveButton from '@/components/SaveButton'
import ListingMap from '@/components/listing/ListingMap'

// ── Easing ───────────────────────────────────────────────────────────────────
const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)
/** 0 below `a`, 1 above `b`, smooth in between. */
function smoothstep(a: number, b: number, x: number): number {
  if (b === a) return x >= b ? 1 : 0
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export default function ImmersiveListing({
  home,
  faqs,
  socialProof,
  iconFor,
  form,
  onUseClassic,
  onPhotoClick,
}: {
  home: Property
  faqs: PropertyFaq[]
  socialProof: SocialProof | null
  iconFor: (tag: string) => string
  /** The page's own inquiry form, rendered on solid ground after the scroll. */
  form: React.ReactNode
  onUseClassic: () => void
  onPhotoClick?: (index: number) => void
}) {
  const script = useMemo(() => buildImmersiveScript(home, faqs, iconFor), [home, faqs, iconFor])
  const { approach, beats, stageVh } = script

  const trackRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const spaceRef = useRef<HTMLDivElement>(null)
  const mapHolderRef = useRef<HTMLDivElement>(null)
  const mapWrapRef = useRef<HTMLDivElement>(null)
  const openingRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)
  const railFillRef = useRef<HTMLDivElement>(null)
  const photoRefs = useRef<(HTMLElement | null)[]>([])
  const panelRefs = useRef<(HTMLElement | null)[]>([])
  const imgRefs = useRef<(HTMLImageElement | null)[]>([])

  const mapRef = useRef<LeafletMap | null>(null)
  const mapZoomRef = useRef<HTMLDivElement>(null)
  // Leaflet renders at whole zoom levels only; everything between them is a
  // CSS scale on `mapZoomRef`. See the map-act effect for why.
  const renderedZoomRef = useRef(0)
  const routeElRef = useRef<SVGPathElement | null>(null)
  const glowElRef = useRef<SVGPathElement | null>(null)
  const routeLenRef = useRef(0)
  const routeShownRef = useRef(0)
  const routePointsRef = useRef<[number, number][]>([])
  const headRef = useRef<{ setLatLng: (p: [number, number]) => void; setOpacity: (o: number) => void } | null>(null)
  const routeLabelRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef(0)
  const primedRef = useRef<Set<number>>(new Set())
  const galleryFiredRef = useRef(false)
  // On a wide screen the facts sit beside the photo, so the photo steps aside
  // to make room; on a phone they are stacked and it must not move.
  const wideRef = useRef(true)

  // `static` is the reduced-motion read: the same beats as ordinary stacked
  // blocks. Resolved in an effect so the first paint is identical on server and
  // client.
  const [staticMode, setStaticMode] = useState(false)
  // The photo counter is the only thing the frame loop hands to React, and only
  // when the whole number changes. The ref mirrors it so `draw` does not have
  // to depend on the state it sets.
  const [current, setCurrent] = useState(0)
  const currentRef = useRef(0)

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 861px)')
    const sync = () => { wideRef.current = mq.matches }
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setStaticMode(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // ── The map act ────────────────────────────────────────────────────────────
  //
  // Two moves in one: the gold route draws from ASU Tempe down to the front
  // door while both ends are still in frame, and only then does the map
  // descend to the roof.
  //
  // **Leaflet is never asked for a fractional zoom.** It was, once, and a
  // fractional `setView` per scroll frame made it rebuild its entire tile grid
  // every frame — measured at ~27 tile elements created and destroyed per
  // frame, 2,399 over one descent, with frames as long as 136ms. The descent
  // now renders at whole zoom levels only, which Leaflet changes about six
  // times in the whole act, and the motion in between is a CSS `scale()` on a
  // wrapper: one compositor property, no layout, no tiles.
  useEffect(() => {
    if (staticMode || !approach || !mapHolderRef.current) return
    let dead = false
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([L]) => {
      if (dead || !mapHolderRef.current) return
      const home0 = { lat: approach.lat, lng: approach.lng }
      const zStart = Math.round(approach.zoomFrom)

      const map = L.map(mapHolderRef.current, {
        center: [approach.lat, approach.lng],
        zoom: zStart,
        zoomControl: false,
        attributionControl: false,
        // The map must not consume the scroll that is driving it, and it must
        // not be draggable — the pin is the subject, not a starting point.
        scrollWheelZoom: false,
        dragging: false,
        touchZoom: false,
        doubleClickZoom: false,
        keyboard: false,
        fadeAnimation: false,
        zoomAnimation: false,
      })
      mapRef.current = map
      renderedZoomRef.current = zStart

      L.tileLayer(TILE_URL, {
        maxZoom: TILE_MAX_ZOOM,
        // Hold on to a wide margin of tiles: the stage is a window onto a
        // deliberately oversized map, and the CSS scale shows more of it than
        // Leaflet thinks is visible.
        keepBuffer: 4,
        updateWhenZooming: false,
      }).addTo(map)
      L.control.attribution({ position: 'bottomright', prefix: false })
        .addAttribution(TILE_ATTRIBUTION)
        .addTo(map)

      // ── The route, campus → door ──────────────────────────────────────────
      // Drawn from ASU so it travels the way the reader does.
      const points = arcBetween(approach.campus, home0)
      const glow = L.polyline(points, {
        color: '#FFC627', weight: 16, opacity: 0.2, lineCap: 'round', interactive: false,
      }).addTo(map)
      const route = L.polyline(points, {
        color: '#FFC627', weight: 5, opacity: 1, lineCap: 'round', interactive: false,
      }).addTo(map)

      // Revealed by stroke-dashoffset rather than by re-feeding the polyline a
      // longer slice of points each frame: one style write beats rebuilding an
      // SVG path's geometry sixty times a second.
      const syncRouteLength = () => {
        const el = route.getElement() as SVGPathElement | null
        const glowEl = glow.getElement() as SVGPathElement | null
        if (!el) return
        const len = el.getTotalLength()
        routeLenRef.current = len
        routeElRef.current = el
        glowElRef.current = glowEl
        for (const node of [el, glowEl]) {
          if (!node) continue
          node.style.strokeDasharray = String(len)
          node.style.strokeDashoffset = String(len * (1 - routeShownRef.current))
        }
      }
      map.on('zoomend viewreset', syncRouteLength)

      // ── Campus, and the door ──────────────────────────────────────────────
      L.marker([approach.campus.lat, approach.campus.lng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div class="imm-campus"><span class="imm-campus-ring"></span><span class="imm-campus-pill">⚡ ASU Tempe</span></div>`,
          iconSize: [120, 34],
          iconAnchor: [60, 17],
        }),
      }).addTo(map)

      L.marker([approach.lat, approach.lng], {
        interactive: false,
        zIndexOffset: 1000,
        icon: L.divIcon({
          className: '',
          html: `<div class="imm-pin"><span class="imm-pin-dot"></span><span class="imm-pin-ring"></span></div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      }).addTo(map)

      // The travelling head of the route.
      const head = L.marker(points[0] as [number, number], {
        interactive: false,
        zIndexOffset: 900,
        opacity: 0,
        icon: L.divIcon({ className: '', html: `<div class="imm-route-head"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }),
      }).addTo(map)
      routePointsRef.current = points
      headRef.current = head

      // The stage is sized in vh and Leaflet measured it before layout settled.
      requestAnimationFrame(() => {
        map.invalidateSize()
        syncRouteLength()
      })

      // Warm the cache for the zoom levels the descent is about to cross. Each
      // crossing asks for a whole new grid; fetched at the moment of the
      // crossing, the map blinks empty under the reader.
      for (let z = zStart; z <= Math.round(approach.zoomTo); z++) {
        for (const url of tileUrlsAround(approach.lat, approach.lng, z)) {
          const img = new Image()
          img.decoding = 'async'
          img.src = url
        }
      }
    })
    return () => {
      dead = true
      mapRef.current?.remove()
      mapRef.current = null
      routeElRef.current = null
      glowElRef.current = null
      headRef.current = null
    }
  }, [approach, staticMode])

  // ── Frame loop ─────────────────────────────────────────────────────────────

  /**
   * Give a beat's photo its `src`. Every beat sits inside the viewport, so the
   * browser's own lazy loading would defer none of them — it would fetch all
   * twenty on open. The loop calls this a couple of beats ahead instead.
   */
  const prime = useCallback(
    (i: number) => {
      if (i < 0 || i >= beats.length || primedRef.current.has(i)) return
      const img = imgRefs.current[i]
      const url = beats[i]?.photo?.url
      if (!img || !url) return
      primedRef.current.add(i)
      img.src = url
    },
    [beats],
  )

  const draw = useCallback(() => {
    frameRef.current = 0
    const track = trackRef.current
    const stage = stageRef.current
    if (!track || !stage) return

    // The stage pins once the track's top edge passes the sticky offset, so
    // scrolled distance is measured from that point, not from the viewport top.
    const stickyTop = parseFloat(getComputedStyle(stage).top) || 0
    const travel = track.offsetHeight - stage.offsetHeight
    if (travel <= 0) return
    const prog = clamp01((stickyTop - track.getBoundingClientRect().top) / travel)

    if (railFillRef.current) railFillRef.current.style.transform = `scaleY(${prog})`
    if (hintRef.current) hintRef.current.style.opacity = String(1 - smoothstep(0.01, 0.08, prog))

    // The map act.
    if (approach) {
      const lp = clamp01(prog / Math.max(0.0001, approach.end))
      // Phase one: the route draws, at a fixed zoom, with campus and door both
      // in frame. Phase two: the descent.
      const routeT = smoothstep(0.05, approach.routeEnd, lp)
      const descent = clamp01((lp - approach.routeEnd) / Math.max(0.0001, 1 - approach.routeEnd))
      routeShownRef.current = routeT

      const map = mapRef.current
      if (map) {
        const z = lerp(approach.zoomFrom, approach.zoomTo, descent * descent * (3 - 2 * descent))
        // Leaflet only ever sees a whole zoom level, and only when the rounded
        // value actually changes — about six times across the whole act
        // instead of once per frame. Rounding keeps the CSS scale that covers
        // the difference within 2^±0.5, so the tiles are never stretched more
        // than about 40%.
        const want = Math.min(TILE_MAX_ZOOM, Math.max(1, Math.round(z)))
        if (want !== renderedZoomRef.current) {
          renderedZoomRef.current = want
          map.setZoom(want, { animate: false })
        }
        if (mapZoomRef.current) {
          mapZoomRef.current.style.transform = `scale(${2 ** (z - renderedZoomRef.current)})`
        }
      }

      // The route reveal: one style write per frame.
      const offset = routeLenRef.current * (1 - routeT)
      if (routeElRef.current) routeElRef.current.style.strokeDashoffset = String(offset)
      if (glowElRef.current) glowElRef.current.style.strokeDashoffset = String(offset)
      const pts = routePointsRef.current
      if (headRef.current && pts.length) {
        const at = pts[Math.min(pts.length - 1, Math.round(routeT * (pts.length - 1)))]
        headRef.current.setLatLng(at)
        // The head only exists while the line is moving.
        headRef.current.setOpacity(routeT > 0.02 && routeT < 0.995 ? 1 : 0)
      }
      if (routeLabelRef.current) {
        routeLabelRef.current.style.opacity = String(
          smoothstep(0.45, 0.8, routeT) * (1 - smoothstep(0.25, 0.6, descent)),
        )
      }

      if (mapWrapRef.current) {
        // The map hands over to the first photo: it scales past the viewer and
        // blurs out rather than cutting.
        const exit = smoothstep(0.82, 1, lp)
        const el = mapWrapRef.current
        el.style.opacity = String(1 - exit)
        el.style.transform = `scale(${1 + exit * 0.5})`
        el.style.filter = exit > 0.01 ? `blur(${exit * 14}px)` : 'none'
        el.style.visibility = prog > approach.end + 0.02 ? 'hidden' : 'visible'
      }
      if (openingRef.current) {
        // Full strength from the first frame — the name of the home is the
        // first thing a reader should see — and gone only once the descent is
        // nearly over and the first photo is arriving.
        openingRef.current.style.opacity = String(1 - smoothstep(0.78, 0.96, lp))
        openingRef.current.style.transform = `translateY(${lerp(0, -26, lp)}px)`
      }
      if (spaceRef.current) spaceRef.current.style.opacity = String(smoothstep(0.68, 0.98, lp))
    }

    // Which beat the reader is in. Found up front rather than tracked through
    // the loop, so priming can reach *ahead* of the active beat.
    let activeIdx = beats.findIndex(b => prog >= b.start && prog < b.end)
    if (activeIdx === -1) activeIdx = prog >= 1 ? beats.length - 1 : 0

    for (let i = 0; i < beats.length; i++) {
      const beat = beats[i]
      const lp = beatProgress(beat, prog)

      const photoEl = photoRefs.current[i]
      if (photoEl) {
        // Photos run on the overlapping window that `photoOpacity` defines;
        // panels run on the beat's own, so two photos cross in space while
        // only one panel is ever readable.
        const pp = photoProgress(beat, prog)
        const vis = photoOpacity(beat, prog)
        photoEl.style.opacity = String(vis)
        photoEl.style.visibility = vis < 0.01 ? 'hidden' : 'visible'
        // Drifting through space: each photo arrives from below and behind and
        // leaves past the viewer. The per-beat offsets alternate so the flight
        // never looks like a slideshow on rails.
        const drift = beat.side === 'right' ? -1 : 1
        // Step aside for the facts card rather than letting it cover the
        // photo's edge — only where the two share a row.
        const makeRoom = beat.panel && wideRef.current ? drift * 118 : 0
        // Out of focus exactly when it is faint, whichever end it is at — and
        // squared, so a photo is sharp for almost all of its beat. A linear
        // falloff left both photos visibly soft through every crossing, which
        // on a phone reads as a dirty screen rather than depth.
        const soft = 1 - vis
        const blur = soft * soft * 11
        photoEl.style.transform =
          `translate3d(${makeRoom + drift * lerp(26, -26, pp)}px, ${lerp(90, -90, pp)}px, 0)` +
          ` scale(${lerp(0.78, 1.26, pp)}) rotate(${drift * lerp(2.6, -2.6, pp)}deg)`
        photoEl.style.filter = blur > 0.3 ? `blur(${blur}px)` : 'none'
      }

      const panelEl = panelRefs.current[i]
      if (panelEl) {
        // The facts land just after the photo and hold for the rest of the
        // beat. Every beat carries one panel, so these windows are what makes
        // the promise true: leaving early (it used to fade at 0.62) left the
        // back third of every beat as a wordless photo.
        const arrive = smoothstep(0.06, 0.26, lp)
        const leave = smoothstep(0.84, 0.99, lp)
        const vis = arrive * (1 - leave)
        panelEl.style.opacity = String(vis)
        panelEl.style.visibility = vis < 0.01 ? 'hidden' : 'visible'
        panelEl.style.pointerEvents = vis > 0.6 ? 'auto' : 'none'
        const from = beat.side === 'right' ? 1 : -1
        panelEl.style.transform =
          `translate3d(${from * (lerp(64, -10, arrive) + leave * 44)}px, ${lerp(16, 0, arrive)}px, 0)`
      }
    }

    for (let i = activeIdx - 1; i <= activeIdx + 2; i++) prime(i)

    const shownPhoto = beats[activeIdx]?.photo
    if (shownPhoto) {
      if (shownPhoto.index !== currentRef.current) {
        currentRef.current = shownPhoto.index
        setCurrent(shownPhoto.index)
      }
      if (!galleryFiredRef.current) {
        galleryFiredRef.current = true
        trackListingEvent({ property_slug: home.slug, event_type: 'gallery_open', surface: 'listing' })
      }
    }
  }, [approach, beats, prime, home.slug])

  useEffect(() => {
    if (staticMode) return
    const onScroll = () => {
      if (!frameRef.current) frameRef.current = requestAnimationFrame(draw)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    // Draw once on mount so a deep link or a restored scroll position doesn't
    // open on a blank stage.
    onScroll()
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
    }
  }, [draw, staticMode])

  // In the static read every photo is in the document, so hand them all over
  // to the browser's own lazy loading.
  useEffect(() => {
    if (!staticMode) return
    beats.forEach((_, i) => prime(i))
  }, [staticMode, beats, prime])

  // ── Jumping between beats ──────────────────────────────────────────────────
  const toOutro = useCallback(() => {
    document.getElementById('imm-outro')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  /** What follows the last beat: the gallery if the listing has one, else the form. */
  const toAfterFlight = useCallback(() => {
    const el = document.getElementById('imm-gallery') ?? document.getElementById('imm-outro')
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  /**
   * Arrow keys step whole beats. Each target is an act's *hold centre*, never a
   * boundary: on a boundary two beats are both half-faded and nothing on screen
   * is legible.
   */
  const centres = useMemo(() => {
    const cs: number[] = []
    if (approach) cs.push(approach.end * 0.62)
    beats.forEach(b => cs.push(b.start + (b.end - b.start) * 0.5))
    return cs
  }, [approach, beats])

  const jump = useCallback(
    (dir: 1 | -1) => {
      const track = trackRef.current
      const stage = stageRef.current
      if (!track || !stage) return
      const travel = track.offsetHeight - stage.offsetHeight
      if (travel <= 0) return
      const stickyTop = parseFloat(getComputedStyle(stage).top) || 0
      const base = track.getBoundingClientRect().top + window.scrollY - stickyTop
      const prog = clamp01((window.scrollY - base) / travel)
      const target =
        dir === 1
          ? centres.find(c => c > prog + 0.004)
          : [...centres].reverse().find(c => c < prog - 0.004)
      if (target == null) {
        // Past the last beat the next step is the gallery (or the form, when
        // every photo was in the flight); before the first, the reader is
        // already at the top.
        if (dir === 1) toAfterFlight()
        return
      }
      window.scrollTo({ top: base + target * travel, behavior: 'smooth' })
    },
    [centres, toAfterFlight],
  )

  // ── Quick links ────────────────────────────────────────────────────────────
  const quickLinks = useMemo(() => buildQuickLinks(script), [script])

  const goTo = useCallback(
    (link: QuickLink) => {
      if (link.anchor) {
        document.getElementById(link.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
      // The reduced-motion read is a document, not a stage: its sections are
      // real anchors, so scroll to the element rather than to a scroll offset.
      if (staticMode) {
        const el = link.beatId ? document.getElementById(link.beatId) : null
        ;(el ?? document.querySelector('.imm-static'))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
      const track = trackRef.current
      const stage = stageRef.current
      if (!track || !stage) return
      const travel = track.offsetHeight - stage.offsetHeight
      if (travel <= 0) return
      const stickyTop = parseFloat(getComputedStyle(stage).top) || 0
      const base = track.getBoundingClientRect().top + window.scrollY - stickyTop
      window.scrollTo({ top: base + link.progress * travel, behavior: 'smooth' })
    },
    [staticMode],
  )

  useEffect(() => {
    if (staticMode) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      if (e.key === 'ArrowRight') { e.preventDefault(); jump(1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); jump(-1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [jump, staticMode])

  const priceLabel =
    home.rental_mode === 'by_room'
      ? `$${home.price.toLocaleString()}/mo · per room`
      : `$${home.price.toLocaleString()}/mo`

  // ───────────────────────────────────────────────────────────────────────────
  return (
    <div className="imm">
      <style>{CSS}</style>

      {/* The reel: chrome plus the pinned stage. The chrome is sticky within
          THIS element rather than the page, so a dark bar does not ride on
          over the cream form at the end of the scroll. */}
      <div className="imm-reel">
      {/* Top chrome: always reachable, never part of the animation.
          The price and photo count live up here rather than in the bottom bar
          because the site's concierge launcher sits in the bottom-left corner
          of every page and would cover them. */}
      <div className="imm-chrome">
        <div className="imm-chrome-left">
          <Link className="imm-back" href="/homes">← All homes</Link>
          <span className="imm-chrome-price">{priceLabel}</span>
          {script.photoCount > 0 && (
            <span className="imm-chrome-count">
              {Math.min(current + 1, script.photoCount)} / {script.photoCount}
            </span>
          )}
        </div>
        {/* Quick links: the way out of a long scroll. A reader who only
            wants the rent should not have to fly past twenty photos to find
            it. Built from the script, so a chip can never point at a section
            this listing does not have. */}
        <nav className="imm-jump" aria-label="Jump to section">
          {quickLinks.map(link => (
            <button key={link.id} className="imm-jump-chip" onClick={() => goTo(link)}>
              {link.label}
            </button>
          ))}
        </nav>
        <div className="imm-chrome-right">
          {/* SaveButton positions itself in the top-right of a relative
              parent, so it needs a box of its own to sit in. */}
          <span className="imm-save"><SaveButton slug={home.slug} /></span>
          <button className="imm-toggle" onClick={onUseClassic}>
            Classic view
          </button>
        </div>
      </div>

      {staticMode ? (
        <StaticRead
          home={home}
          beats={beats}
          script={script}
          imgRefs={imgRefs}
          onPhotoClick={onPhotoClick}
        />
      ) : (
        <div className="imm-track" ref={trackRef} style={{ height: `${stageVh}vh` }}>
          <div className="imm-stage" ref={stageRef}>
            {/* Deep space behind the photos; fades up as the map act ends. */}
            <div className="imm-space" ref={spaceRef} style={{ opacity: approach ? 0 : 1 }}>
              <div className="imm-space-glow" />
            </div>

            {approach && (
              <div className="imm-map-wrap" ref={mapWrapRef}>
                {/* The zoom layer is what moves between whole zoom levels, and
                    it is deliberately larger than the stage: scaled below 1 it
                    still has to cover the screen. */}
                <div className="imm-map-zoom" ref={mapZoomRef}>
                  <div className="imm-map" ref={mapHolderRef} />
                </div>
                <div className="imm-map-veil" />
                <div className="imm-route-label" ref={routeLabelRef}>
                  <span className="imm-route-label-dot" />
                  {home.asu_distance != null
                    ? `${home.asu_distance} mi to ASU Tempe`
                    : 'To ASU Tempe'}
                </div>
                <div className="imm-opening" ref={openingRef}>
                  <div className="imm-opening-eyebrow">{availabilityLine(home)}</div>
                  <h1 className="imm-opening-name">{home.name}</h1>
                  {script.openingLines.map(line => (
                    <div className="imm-opening-line" key={line}>{line}</div>
                  ))}
                  <div className="imm-opening-price">{priceLabel}</div>
                  {socialProof && <div className="imm-opening-proof">👀 {socialProof.text}</div>}
                </div>
              </div>
            )}

            {/* Beats. Rendered once; the frame loop moves them. */}
            {beats.map((beat, i) => (
              <div className="imm-beat" key={beat.id}>
                {beat.photo && (
                  <figure
                    className="imm-photo"
                    ref={el => { photoRefs.current[i] = el }}
                    style={{ opacity: 0, visibility: 'hidden' }}
                    onClick={() => onPhotoClick?.(beat.photo!.index)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      ref={el => { imgRefs.current[i] = el }}
                      alt={`${home.name} — photo ${beat.photo.index + 1}`}
                      decoding="async"
                    />
                  </figure>
                )}
                {beat.panel && (
                  <aside
                    className={`imm-panel imm-panel-${beat.side}`}
                    ref={el => { panelRefs.current[i] = el }}
                    style={{ opacity: 0, visibility: 'hidden' }}
                  >
                    <PanelBody panel={beat.panel} />
                  </aside>
                )}
              </div>
            ))}

            {/* The one action, bottom-right and out of the concierge
                launcher's corner. */}
            <div className="imm-hud">
              <button className="imm-hud-cta" onClick={toOutro}>Check availability →</button>
            </div>

            <div className="imm-rail" aria-hidden="true">
              <div className="imm-rail-fill" ref={railFillRef} />
            </div>

            <div className="imm-hint" ref={hintRef}>
              <span>Scroll to arrive</span>
              <span className="imm-hint-arrow">↓</span>
            </div>
          </div>
        </div>
      )}

      </div>{/* /imm-reel */}

      {/* The rest of the photos.
          The flight is as long as the listing has things to say, so on a
          well-photographed home most of the pictures never reach it. They are
          not lost — they land here, where looking at them is the only job on
          screen: a grid the reader clicks through and zooms into, rather than
          twelve more scrolls of wordless slideshow. */}
      {script.gallery.length > 0 && (
        <section className="imm-gallery" id="imm-gallery">
          <div className="imm-gallery-inner">
            <div className="imm-gallery-head">
              <h2 className="imm-gallery-title">See the rest of it</h2>
              <p className="imm-gallery-sub">
                {script.gallery.length} more {script.gallery.length === 1 ? 'photo' : 'photos'}
                {' · tap one to open it full size and zoom in'}
              </p>
            </div>
            <div className="imm-gallery-grid">
              {script.gallery.map(photo => (
                <button
                  key={`${photo.index}-${photo.url}`}
                  type="button"
                  className="imm-gallery-cell"
                  onClick={() => onPhotoClick?.(photo.index)}
                  aria-label={`Open photo ${photo.index + 1} of ${script.photoCount}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.url}
                    alt={`${home.name} — photo ${photo.index + 1}`}
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="imm-gallery-mark" aria-hidden="true">⤢</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Solid ground: the form, and the way back to the conventional page. */}
      <section className="imm-outro" id="imm-outro">
        <div className="imm-outro-inner">
          <div className="imm-outro-copy">
            <div className="imm-outro-eyebrow">{availabilityLine(home)}</div>
            <h2 className="imm-outro-name">{home.name}</h2>
            <p className="imm-outro-addr">{home.address}</p>
            <div className="imm-outro-links">
              <button className="imm-outro-link" onClick={onUseClassic}>
                Read the conventional listing page →
              </button>
              <Link className="imm-outro-link" href="/homes">Browse more homes near ASU →</Link>
            </div>
          </div>
          <div className="imm-outro-form">{form}</div>
        </div>
      </section>
    </div>
  )
}

// ── Panels ───────────────────────────────────────────────────────────────────
function PanelBody({ panel }: { panel: Panel }) {
  return (
    <>
      <div className="imm-panel-title">{panel.title}</div>
      {panel.kind === 'facts' && (
        <dl className="imm-facts">
          {panel.facts.map(f => (
            <div className="imm-fact" key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {panel.kind === 'prose' && <p className="imm-prose">{panel.body}</p>}
      {panel.kind === 'list' && (
        <ul className="imm-list">
          {panel.items.map((item, i) => (
            <li key={item}>
              <span className="imm-list-icon">{panel.icons?.[i] ?? '✓'}</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
      {panel.kind === 'rooms' && (
        <ul className="imm-rooms">
          {panel.rooms.map(r => (
            <li key={r.id}>
              <span className={`imm-room-dot${r.available ? ' open' : ''}`} />
              <span className="imm-room-name">{r.name}</span>
              <span className="imm-room-price">${r.price.toLocaleString()}/mo</span>
              <span className="imm-room-state">{r.available ? 'Open' : 'Filled'}</span>
            </li>
          ))}
        </ul>
      )}
      {panel.kind === 'pricing' && (
        <>
          <dl className="imm-facts">
            {panel.rows.map(r => (
              <div className="imm-fact" key={r.label}>
                <dt>{r.label}</dt>
                <dd className={r.good ? 'good' : undefined}>{r.value}</dd>
              </div>
            ))}
          </dl>
          {panel.total && (
            <div className="imm-total">
              <span>{panel.total.label}</span>
              <strong>{panel.total.value}</strong>
            </div>
          )}
          <p className="imm-note">{panel.note}</p>
        </>
      )}
      {panel.kind === 'nearby' && (
        <ul className="imm-nearby">
          {panel.items.map(n => (
            <li key={n.place}>
              <span>{n.place}</span>
              <strong>{n.travel_time}</strong>
            </li>
          ))}
        </ul>
      )}
      {panel.kind === 'faq' && (
        <>
          <ul className="imm-faq">
            {panel.items.map(f => (
              <li key={f.question}>
                <div className="imm-faq-q">{f.question}</div>
                <div className="imm-faq-a">{f.answer}</div>
              </li>
            ))}
          </ul>
          {panel.moreHref && (
            <a className="imm-note imm-faq-more" href={panel.moreHref}>All questions →</a>
          )}
        </>
      )}
    </>
  )
}

// ── Reduced-motion read ──────────────────────────────────────────────────────
// Same beats, same order, no pinning and no transforms. A reader who has asked
// their system for less motion gets the content, not an apology.
function StaticRead({
  home,
  beats,
  script,
  imgRefs,
  onPhotoClick,
}: {
  home: Property
  beats: Beat[]
  script: ReturnType<typeof buildImmersiveScript>
  imgRefs: React.RefObject<(HTMLImageElement | null)[]>
  onPhotoClick?: (index: number) => void
}) {
  return (
    <div className="imm-static">
      <header className="imm-static-head">
        <div className="imm-opening-eyebrow">{availabilityLine(home)}</div>
        <h1 className="imm-opening-name">{home.name}</h1>
        {script.openingLines.map(line => (
          <div className="imm-opening-line" key={line}>{line}</div>
        ))}
      </header>
      {/* The descent cannot be shown without motion, but the place it arrives
          at can: the same pin, as a still map. It renders nothing when the
          listing has no coordinates. */}
      <div className="imm-static-map">
        <ListingMap lat={home.lat} lng={home.lng} label={home.name} height={300} rounded={18} tone="dark" />
      </div>
      {beats.map((beat, i) => (
        // The id is what a quick link scrolls to in this read.
        <section className="imm-static-beat" id={beat.id} key={beat.id}>
          {beat.photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              ref={el => { imgRefs.current[i] = el }}
              alt={`${home.name} — photo ${beat.photo.index + 1}`}
              loading="lazy"
              decoding="async"
              onClick={() => onPhotoClick?.(beat.photo!.index)}
            />
          )}
          {beat.panel && (
            <aside className="imm-panel imm-panel-static">
              <PanelBody panel={beat.panel} />
            </aside>
          )}
        </section>
      ))}
    </div>
  )
}

// ── Styles ───────────────────────────────────────────────────────────────────
// The stage is the one dark surface in the public site, so it carries the
// logo palette inverted: maroon structure, cream type, gold for the single
// action. Gold fills only on dark — never gold text on the cream outro.
const CSS = `
.imm {
  /* The site nav is sticky at the top of every page; the stage has to pin
     below it and below this view's own chrome bar, or the first thing the
     reader sees is a cream strip over a dark photo. */
  --imm-nav: 72px;
  --imm-chrome: 56px;
  --imm-ink: #140507;
  --imm-maroon: #4A0F22;
  --imm-cream: #FFF7F2;
  --imm-gold: #FFC627;
  background: var(--imm-ink);
  color: var(--imm-cream);
  font-family: var(--hh-font-ui);
}
/* Two rows on a phone: the chips need a line of their own, or they are
   squeezed to one chip between the price and the buttons. */
@media (max-width: 860px) { .imm { --imm-nav: 58px; --imm-chrome: 94px; } }

/* ── Chrome ─────────────────────────────────────────────────────────── */
.imm-chrome {
  position: sticky; top: var(--imm-nav); z-index: 30;
  height: var(--imm-chrome);
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 0 20px;
  background: linear-gradient(to bottom, rgba(20,5,7,0.92), rgba(20,5,7,0));
  pointer-events: none;
}
.imm-chrome > *, .imm-chrome-left > *, .imm-chrome-right > *, .imm-jump > * { pointer-events: auto; }
.imm-jump { pointer-events: auto; flex: 1 1 auto; justify-content: center; }
.imm-chrome-left  { display: flex; align-items: center; gap: 14px; min-width: 0; flex: 0 0 auto; }
.imm-chrome-right { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.imm-chrome-price {
  font-family: var(--hh-font-display); font-size: 18px; color: #fff;
  letter-spacing: -0.02em; white-space: nowrap;
}
.imm-chrome-count {
  font-size: 12px; color: rgba(255,247,242,0.6); font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.imm-save { position: relative; width: 44px; height: 44px; flex-shrink: 0; }
.imm-back {
  font-size: 13px; font-weight: 500; color: rgba(255,247,242,0.78);
  white-space: nowrap;
  text-decoration: none; padding: 7px 13px; border-radius: 100px;
  background: rgba(255,247,242,0.08); border: 1px solid rgba(255,247,242,0.14);
  backdrop-filter: blur(8px);
}
.imm-back:hover { color: #fff; background: rgba(255,247,242,0.14); }
.imm-toggle {
  font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  color: var(--imm-ink); background: var(--imm-cream); border: none;
  padding: 8px 15px; border-radius: 100px; white-space: nowrap;
}
.imm-toggle:hover { background: #fff; }

/* Quick links. On a narrow screen the row scrolls sideways rather than
   wrapping into a second bar — the stage's height is the whole point of the
   page, and a two-line header eats it. */
.imm-jump {
  display: flex; align-items: center; gap: 7px;
  min-width: 0; overflow-x: auto; overflow-y: hidden;
  scrollbar-width: none; -ms-overflow-style: none;
  padding: 0 2px;
  mask-image: linear-gradient(to right, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%);
}
.imm-jump::-webkit-scrollbar { display: none; }
.imm-jump-chip {
  flex: 0 0 auto;
  font-family: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer;
  color: rgba(255,247,242,0.86); background: rgba(255,247,242,0.1);
  border: 1px solid rgba(255,247,242,0.16);
  padding: 7px 13px; border-radius: 100px; white-space: nowrap;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.imm-jump-chip:hover { background: var(--imm-gold); color: var(--imm-ink); border-color: var(--imm-gold); }
.imm-jump-chip:focus-visible { outline: 2px solid var(--imm-gold); outline-offset: 2px; }

/* ── Track + stage ──────────────────────────────────────────────────── */
.imm-reel  { position: relative; }
.imm-track { position: relative; }
.imm-stage {
  position: sticky; top: calc(var(--imm-nav) + var(--imm-chrome));
  height: calc(100dvh - var(--imm-nav) - var(--imm-chrome));
  overflow: hidden;
  /* The photos sit in a shallow 3D space; without a perspective the
     scale/rotate reads as a flat zoom. */
  perspective: 1400px;
}
.imm-space {
  position: absolute; inset: 0;
  background:
    radial-gradient(1200px 700px at 50% 18%, #3A0C1A 0%, transparent 70%),
    radial-gradient(900px 600px at 20% 88%, #241019 0%, transparent 72%),
    var(--imm-ink);
}
.imm-space-glow {
  position: absolute; inset: 0;
  background: radial-gradient(520px 320px at 50% 50%, rgba(255,198,39,0.07) 0%, transparent 70%);
}

/* ── Map act ────────────────────────────────────────────────────────── */
.imm-map-wrap { position: absolute; inset: 0; transform-origin: 50% 50%; will-change: transform, opacity, filter; }
/* The zoom layer carries the motion between whole zoom levels. It is bigger
   than the stage on every side because at the bottom of its range it is
   scaled below 1 and still has to cover the screen. Rounding the zoom puts
   the floor at 2^-0.5, so 1/0.707 = 142% is the minimum that never shows an
   edge; the few points above that are margin. Bigger would only mean more
   tiles to rebuild at every zoom change. The will-change hint is right here
   and nowhere else: this one element transforms every frame. */
.imm-map-zoom {
  position: absolute; inset: -23%;
  transform-origin: 50% 50%;
  will-change: transform;
}
.imm-map { position: absolute; inset: 0; background: #EFE6DC; }
/* The map is meant to be the bright thing on the page, so the tiles are shown
   close to as they come — lifted in colour and contrast so streets read at a
   glance, with no tint. (An earlier version inverted them to near-black, which
   read as "the map failed to load", and a sepia wash after that just made it
   hazy.) */
.imm-map .leaflet-tile-pane {
  filter: saturate(1.3) contrast(1.1) brightness(1.02);
}
/* Leaflet gives its own panes z-indexes from 400 up, so anything drawn over a
   map needs to say where it sits or it ends up under the tiles. The veil sits
   above the tiles but below the marker pane (600) so the pins stay crisp; the
   opening card sits above everything Leaflet owns. */
.imm-map-veil {
  position: absolute; inset: 0; pointer-events: none; z-index: 500;
  /* Only enough shading to seat the chrome at the top and the card at the
     bottom. The middle of the map — where campus, the route and the door are —
     is left completely alone. */
  background:
    linear-gradient(to bottom, rgba(36,10,19,0.42) 0%, transparent 14%, transparent 62%, rgba(36,10,19,0.55) 100%);
}

/* The route's gold has to hold up on a light map, so it is drawn twice: a wide
   soft underlay and a crisp line on top, both revealed by stroke-dashoffset. */
.imm-map .leaflet-overlay-pane path {
  filter: drop-shadow(0 1px 2px rgba(36,10,19,0.45));
}
.imm-route-head {
  width: 16px; height: 16px; border-radius: 50%;
  background: #fff; border: 3px solid var(--imm-gold);
  box-shadow: 0 0 16px rgba(255,198,39,0.95), 0 2px 6px rgba(0,0,0,0.3);
}
.imm-route-label {
  position: absolute; left: 50%; top: 18%; translate: -50% 0; z-index: 900;
  display: inline-flex; align-items: center; gap: 8px;
  padding: 8px 15px; border-radius: 100px;
  background: rgba(36,10,19,0.92); color: #fff;
  font-size: 13px; font-weight: 600; white-space: nowrap;
  border: 1px solid rgba(255,198,39,0.5);
  box-shadow: 0 8px 28px rgba(36,10,19,0.4);
  opacity: 0; pointer-events: none;
}
.imm-route-label-dot {
  width: 8px; height: 8px; border-radius: 50%; background: var(--imm-gold);
  box-shadow: 0 0 10px rgba(255,198,39,0.9);
}

/* Campus: the loudest thing on the map after the route itself. */
.imm-campus {
  position: relative; display: flex; align-items: center; justify-content: center;
  width: 120px; height: 34px;
}
.imm-campus-pill {
  position: relative; z-index: 2;
  background: var(--imm-maroon); color: var(--imm-gold);
  font: 700 12px/1 var(--hh-font-ui, system-ui);
  letter-spacing: 0.02em;
  padding: 8px 13px; border-radius: 100px; white-space: nowrap;
  border: 1.5px solid var(--imm-gold);
  box-shadow: 0 4px 16px rgba(36,10,19,0.45), 0 0 22px rgba(255,198,39,0.35);
}
.imm-campus-ring {
  position: absolute; left: 50%; top: 50%; width: 34px; height: 34px;
  margin: -17px 0 0 -17px; border-radius: 50%;
  border: 2px solid rgba(255,198,39,0.8);
  animation: immPulse 2.8s ease-out infinite;
}

.imm-pin { position: relative; width: 26px; height: 26px; }
.imm-pin-dot {
  position: absolute; inset: 6px; border-radius: 50%;
  background: var(--imm-gold);
  border: 2px solid #fff;
  box-shadow: 0 0 18px rgba(255,198,39,0.95), 0 2px 8px rgba(36,10,19,0.5);
}
.imm-pin-ring {
  position: absolute; inset: 0; border-radius: 50%;
  border: 2px solid rgba(255,198,39,0.8); animation: immPulse 2.4s ease-out infinite;
}
@keyframes immPulse {
  0%   { transform: scale(0.7); opacity: 0.9; }
  100% { transform: scale(2.3); opacity: 0; }
}

/* Centred with the CSS translate property rather than a transform: the frame
   loop writes transform every frame, so a translateX(-50%) living there would
   be wiped out and the card would drift off to the right. */
.imm-opening {
  /* Low and compact: the top two thirds of the map belong to the route, and a
     card in the middle of them covers the one thing the act is about — the
     line arriving at the door. */
  position: absolute; left: 50%; bottom: 4.5vh; translate: -50% 0; z-index: 900;
  width: min(480px, calc(100% - 32px)); text-align: center;
  /* A solid card, because it sits over a bright map: cream type floating on
     open sky was unreadable the moment the tiles stopped being near-black. */
  background: rgba(36,10,19,0.93);
  border: 1px solid rgba(255,198,39,0.32);
  border-radius: 18px; padding: 16px 20px 18px;
  box-shadow: 0 24px 70px rgba(36,10,19,0.5);
  backdrop-filter: blur(6px);
  will-change: transform, opacity;
}
.imm-opening-eyebrow {
  display: inline-block; font-size: 10.5px; font-weight: 700; letter-spacing: 0.1em;
  text-transform: uppercase; color: var(--imm-gold);
  border: 1px solid rgba(255,198,39,0.4); border-radius: 100px; padding: 4px 11px;
  background: rgba(255,198,39,0.1); margin-bottom: 10px;
}
.imm-opening-name {
  font-family: var(--hh-font-display); font-weight: 400;
  font-size: clamp(24px, 3.4vw, 36px); line-height: 1.1; letter-spacing: -0.025em;
  color: #fff; margin-bottom: 8px;
}
.imm-opening-line { font-size: 14px; color: rgba(255,247,242,0.72); line-height: 1.6; }
.imm-opening-price {
  font-family: var(--hh-font-display); font-size: 22px; color: var(--imm-gold);
  margin-top: 8px; letter-spacing: -0.02em;
}
.imm-opening-proof { font-size: 12.5px; color: rgba(255,247,242,0.6); margin-top: 10px; }

/* ── Beats ──────────────────────────────────────────────────────────── */
.imm-beat { position: absolute; inset: 0; pointer-events: none; }
.imm-photo {
  position: absolute; top: 50%; left: 50%; margin: 0;
  width: min(62vw, 880px); height: min(68vh, 620px);
  translate: -50% -50%;
  border-radius: 20px; overflow: hidden; background: #1C0A0F;
  box-shadow: 0 40px 120px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,247,242,0.08);
  transform-origin: 50% 50%;
  pointer-events: auto; cursor: zoom-in;
}
.imm-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }

.imm-panel {
  position: absolute; top: 50%; translate: 0 -50%;
  width: min(360px, calc(100vw - 44px));
  max-height: 74vh; overflow-y: auto; overscroll-behavior: contain;
  /* Opaque enough to read against a bright photo: these cards sit over the
     listing's own pictures, and a lighter glass left the text fighting a
     sunlit stucco wall. */
  background: rgba(26,8,13,0.9);
  border: 1px solid rgba(255,247,242,0.16);
  backdrop-filter: blur(18px);
  border-radius: 18px; padding: 22px 22px 24px;
  box-shadow: 0 30px 90px rgba(0,0,0,0.5);
}
.imm-panel-right { right: 4vw; }
.imm-panel-left  { left: 4vw; }
.imm-panel-title {
  font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--imm-gold); margin-bottom: 14px;
}
.imm-facts { display: flex; flex-direction: column; gap: 1px; }
.imm-fact {
  display: flex; align-items: baseline; justify-content: space-between; gap: 14px;
  padding: 9px 0; border-bottom: 1px solid rgba(255,247,242,0.1);
}
.imm-fact:last-child { border-bottom: none; }
.imm-fact dt { font-size: 13px; color: rgba(255,247,242,0.62); }
.imm-fact dd { font-size: 14px; font-weight: 600; color: #fff; text-align: right; }
.imm-fact dd.good { color: #6EE7A8; }
.imm-prose { font-size: 14px; line-height: 1.75; color: rgba(255,247,242,0.9); white-space: pre-wrap; }
.imm-list { list-style: none; display: flex; flex-direction: column; gap: 10px; }
.imm-list li { display: flex; gap: 10px; align-items: flex-start; font-size: 13.5px; line-height: 1.6; color: rgba(255,247,242,0.86); }
.imm-list-icon { flex-shrink: 0; width: 18px; text-align: center; }
.imm-rooms { list-style: none; display: flex; flex-direction: column; gap: 2px; }
.imm-rooms li {
  display: grid; grid-template-columns: 8px 1fr auto auto; align-items: center; gap: 9px;
  padding: 10px 0; border-bottom: 1px solid rgba(255,247,242,0.1);
}
.imm-rooms li:last-child { border-bottom: none; }
.imm-room-dot { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,247,242,0.3); }
.imm-room-dot.open { background: #6EE7A8; }
.imm-room-name { font-size: 13.5px; color: rgba(255,247,242,0.9); }
.imm-room-price { font-size: 13.5px; font-weight: 600; color: #fff; }
.imm-room-state { font-size: 11px; color: rgba(255,247,242,0.55); min-width: 42px; text-align: right; }
.imm-total {
  display: flex; align-items: baseline; justify-content: space-between; gap: 14px;
  margin-top: 12px; padding-top: 12px; border-top: 1.5px solid rgba(255,198,39,0.5);
  font-size: 14px; color: rgba(255,247,242,0.82);
}
.imm-total strong { font-family: var(--hh-font-display); font-size: 22px; color: var(--imm-gold); font-weight: 400; }
.imm-note { font-size: 11.5px; line-height: 1.6; color: rgba(255,247,242,0.55); margin-top: 12px; }
.imm-faq-more { display: inline-block; color: var(--imm-gold); text-decoration: none; font-weight: 600; font-size: 12.5px; }
.imm-nearby { list-style: none; display: flex; flex-direction: column; gap: 2px; }
.imm-nearby li {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 0; border-bottom: 1px solid rgba(255,247,242,0.1); font-size: 13.5px;
  color: rgba(255,247,242,0.86);
}
.imm-nearby li:last-child { border-bottom: none; }
.imm-nearby strong { color: var(--imm-gold); font-weight: 600; font-size: 12.5px; }
.imm-faq { list-style: none; display: flex; flex-direction: column; gap: 14px; }
.imm-faq-q { font-size: 13.5px; font-weight: 600; color: #fff; margin-bottom: 5px; }
.imm-faq-a { font-size: 13px; line-height: 1.65; color: rgba(255,247,242,0.74); white-space: pre-wrap; }

/* ── HUD ────────────────────────────────────────────────────────────── */
.imm-hud {
  position: absolute; left: 0; right: 0; bottom: 0; z-index: 20;
  display: flex; align-items: center; justify-content: flex-end;
  padding: 16px 20px 20px;
  background: linear-gradient(to top, rgba(20,5,7,0.78), rgba(20,5,7,0));
  pointer-events: none;
}
.imm-hud-cta {
  pointer-events: auto;
  font-family: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
  color: var(--imm-ink); background: var(--imm-gold); border: none;
  padding: 12px 20px; border-radius: 100px; white-space: nowrap;
  box-shadow: 0 6px 24px rgba(255,198,39,0.34);
}
.imm-hud-cta:hover { filter: brightness(1.06); }

.imm-rail {
  position: absolute; right: 10px; top: 24%; bottom: 24%; width: 3px; z-index: 20;
  background: rgba(255,247,242,0.14); border-radius: 100px; overflow: hidden;
}
.imm-rail-fill {
  width: 100%; height: 100%; background: var(--imm-gold);
  transform-origin: top; transform: scaleY(0);
}
.imm-hint {
  position: absolute; left: 50%; bottom: 16px; translate: -50% 0; z-index: 25;
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase;
  color: rgba(255,247,242,0.66);
}
.imm-hint-arrow { animation: immBob 1.8s ease-in-out infinite; font-size: 15px; }
@keyframes immBob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(5px); } }

/* ── Gallery ────────────────────────────────────────────────────────── */
/* Still the dark surface of the stage, so the photos keep the frame they had
   in the flight; the cream outro below is what ends the reel. */
.imm-gallery { background: var(--imm-ink); padding: 54px 24px 60px; }
.imm-gallery-inner { max-width: 1120px; margin: 0 auto; }
.imm-gallery-head { margin-bottom: 22px; }
.imm-gallery-title {
  font-family: var(--hh-font-display); font-weight: 400; font-size: clamp(22px, 3vw, 31px);
  line-height: 1.12; letter-spacing: -0.02em; color: var(--imm-cream); margin: 0 0 7px;
}
.imm-gallery-sub { font-size: 13.5px; color: rgba(255,247,242,0.62); margin: 0; }
.imm-gallery-grid {
  display: grid; gap: 12px;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
}
.imm-gallery-cell {
  position: relative; display: block; padding: 0; overflow: hidden;
  border: 1px solid rgba(255,247,242,0.1); border-radius: 14px;
  background: #1C0A0F; cursor: zoom-in; aspect-ratio: 4 / 3;
  transition: border-color 0.18s ease, transform 0.18s ease;
}
.imm-gallery-cell img {
  width: 100%; height: 100%; object-fit: cover; display: block;
  transition: transform 0.4s ease;
}
.imm-gallery-cell:hover { border-color: var(--imm-gold); transform: translateY(-2px); }
.imm-gallery-cell:hover img { transform: scale(1.045); }
.imm-gallery-cell:focus-visible { outline: 2px solid var(--imm-gold); outline-offset: 2px; }
.imm-gallery-mark {
  position: absolute; right: 9px; bottom: 9px;
  width: 28px; height: 28px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-size: 13px; color: var(--imm-cream);
  background: rgba(28,10,15,0.62); backdrop-filter: blur(6px);
  border: 1px solid rgba(255,247,242,0.18);
  opacity: 0; transition: opacity 0.18s ease;
}
.imm-gallery-cell:hover .imm-gallery-mark,
.imm-gallery-cell:focus-visible .imm-gallery-mark { opacity: 1; }

/* ── Outro ──────────────────────────────────────────────────────────── */
.imm-outro { background: var(--hh-bg); color: var(--hh-text); padding: 56px 24px 100px; }
.imm-outro-inner {
  max-width: 1080px; margin: 0 auto;
  display: grid; grid-template-columns: 1fr 380px; gap: 40px; align-items: start;
}
.imm-outro-eyebrow {
  font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--hh-accent-strong); margin-bottom: 10px;
}
.imm-outro-name {
  font-family: var(--hh-font-display); font-weight: 400; font-size: clamp(26px, 4vw, 40px);
  line-height: 1.1; letter-spacing: -0.025em; color: var(--hh-text); margin-bottom: 8px;
}
.imm-outro-addr { font-size: 14px; color: var(--hh-text-muted); }
.imm-outro-links { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; margin-top: 22px; }
.imm-outro-link {
  font-family: inherit; font-size: 14px; font-weight: 600; color: var(--hh-primary);
  background: none; border: none; padding: 0; cursor: pointer; text-decoration: none; text-align: left;
}
.imm-outro-link:hover { text-decoration: underline; }
.imm-outro-form {
  background: #fff; border-radius: 20px; padding: 24px;
  border: 1px solid var(--hh-border-faint);
  box-shadow: 0 4px 32px rgba(31,21,23,0.09), 0 1px 4px rgba(31,21,23,0.05);
}

/* ── Reduced motion ─────────────────────────────────────────────────── */
.imm-static { max-width: 900px; margin: 0 auto; padding: 8px 20px 60px; }
.imm-static-head { padding: 24px 0 24px; text-align: center; }
.imm-static-map { margin-bottom: 36px; }
.imm-static-beat { display: flex; flex-direction: column; gap: 16px; margin-bottom: 40px; }
.imm-static-beat img { width: 100%; border-radius: 18px; display: block; background: #1C0A0F; }
.imm-panel-static {
  position: static; translate: none; width: auto; max-height: none;
  opacity: 1 !important; visibility: visible !important;
}

/* ── Phone ──────────────────────────────────────────────────────────── */
@media (max-width: 860px) {
  /* On a phone the bar has room for the price, the heart and the way out —
     nothing else fits without wrapping into two lines. */
  .imm-chrome {
    padding: 8px 14px; gap: 8px;
    flex-wrap: wrap; align-content: center;
  }
  .imm-chrome-left { gap: 10px; order: 1; flex: 1 1 auto; }
  .imm-chrome-right { order: 2; }
  .imm-jump { order: 3; flex: 1 0 100%; justify-content: flex-start; }
  .imm-back, .imm-chrome-count { display: none; }
  .imm-jump-chip { font-size: 12px; padding: 6px 11px; }
  .imm-chrome-price { font-size: 16px; }
  .imm-toggle { font-size: 12px; padding: 7px 12px; }
  .imm-save { width: 38px; height: 38px; }

  .imm-photo { width: calc(100vw - 28px); height: 50vh; top: 40%; }
  /* The facts become a sheet under the photo. It clears both the action
     button and the concierge launcher, which own the bottom-right corner. */
  .imm-panel {
    top: auto; bottom: 148px; translate: none;
    left: 14px; right: 14px; width: auto; max-height: 30vh;
  }
  .imm-panel-right, .imm-panel-left { left: 16px; right: 16px; }
  .imm-rail { display: none; }
  /* Above the concierge launcher, which owns the bottom-right of every page.
     On a 390px screen there is no horizontal room to dodge it, only vertical. */
  .imm-opening { bottom: 178px; padding: 13px 15px 14px; }
  .imm-opening-proof { display: none; }
  .imm-hint { display: none; }
  .imm-gallery { padding: 36px 16px 42px; }
  .imm-gallery-grid { grid-template-columns: 1fr 1fr; gap: 8px; }
  .imm-gallery-mark { opacity: 1; }
  .imm-outro-inner { grid-template-columns: 1fr; }
  .imm-hud-cta { padding: 11px 16px; font-size: 13px; }
}
`
