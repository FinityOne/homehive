'use client'

/**
 * Where the site's visitors were, on a map.
 *
 * Three rules, two of which this codebase has learned the hard way:
 *
 * 1. **The basemap is never named here.** It comes from `attachBasemap`
 *    (`src/lib/mapChrome.ts`), which picks the keyless vector style or the
 *    raster fallback and credits whichever one loaded. Writing a tile URL
 *    beside a map is how the listing maps spent months rendering grey squares.
 * 2. **A dot never looks more certain than its source.** A consented
 *    coordinate is a filled dot with its stated accuracy drawn around it; an
 *    IP's guess is a hollow ring with no radius at all, because an IP has no
 *    accuracy to state. Drawing both as the same dot is the "approximate pin
 *    that looks exact" problem, and a reader who cannot tell them apart will
 *    read a VPN exit node as a student.
 * 3. **Nothing is drawn at full precision.** Points arrive already rounded to
 *    a ~110m cell by `visitorGeography.ts`. This file cannot un-round them,
 *    which is the point.
 *
 * Leaflet is imported lazily, so none of it reaches an admin who never opens
 * this tab.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type * as Leaflet from 'leaflet'

import { ASU_CAMPUS_OUTLINE } from '@/lib/campusMap'
import { ASU_TEMPE } from '@/lib/listingGeo'
import { attachBasemap, escapeMapHtml } from '@/lib/mapChrome'
import type { MapPoint } from '@/lib/visitorGeography'

const MAROON = '#8C1D40'
const TEAL = '#146b7d'

/** How far out the map opens, in miles from campus, per zoom choice. */
type Frame = 'campus' | 'metro' | 'all'

const FRAMES: { id: Frame; label: string; miles: number | null }[] = [
  { id: 'campus', label: 'Near campus', miles: 8 },
  { id: 'metro', label: 'Greater Phoenix', miles: 30 },
  { id: 'all', label: 'Everywhere', miles: null },
]

export default function VisitorMap({
  points,
  truncated,
  days,
}: {
  points: MapPoint[]
  truncated: boolean
  days: number
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<{ map: Leaflet.Map; L: typeof Leaflet } | null>(null)
  const layerRef = useRef<Leaflet.LayerGroup | null>(null)
  const [frame, setFrame] = useState<Frame>('metro')
  const [ready, setReady] = useState(false)

  const shown = useMemo(() => {
    const limit = FRAMES.find(f => f.id === frame)?.miles
    return limit == null ? points : points.filter(p => p.milesFromCampus <= limit)
  }, [points, frame])

  const hidden = points.length - shown.length

  // ── Build the map once ────────────────────────────────────────────────────
  useEffect(() => {
    const box = boxRef.current
    if (!box || mapRef.current) return

    let cancelled = false
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([L]) => {
      if (cancelled || !boxRef.current || mapRef.current) return

      const map = L.map(boxRef.current, {
        center: [ASU_TEMPE.lat, ASU_TEMPE.lng],
        zoom: 10,
        scrollWheelZoom: false,
        attributionControl: true,
      })
      mapRef.current = { map, L }
      void attachBasemap(L, map)

      // Campus, so every dot has something to be "near" or "far from".
      L.polygon(ASU_CAMPUS_OUTLINE, {
        color: MAROON,
        weight: 1.5,
        opacity: 0.8,
        fillColor: MAROON,
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(map)

      layerRef.current = L.layerGroup().addTo(map)
      setReady(true)
    })

    return () => {
      cancelled = true
      mapRef.current?.map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  // ── Redraw the dots whenever the data or the frame changes ────────────────
  useEffect(() => {
    const held = mapRef.current
    const layer = layerRef.current
    if (!ready || !held || !layer) return
    const { L, map } = held

    layer.clearLayers()

    const maxHits = Math.max(1, ...shown.map(p => p.hits))

    for (const p of shown) {
      const consented = p.source === 'consented'
      // Area, not radius, scales with hits: a dot with four times the traffic
      // reads as four times as busy only if its area is four times as large.
      const radius = 4 + Math.sqrt(p.hits / maxHits) * 12

      // The accuracy the browser itself stated, drawn to scale. Only consented
      // points have one; an IP's guess gets no circle because it has no
      // number behind it, and a circle we invented would be the lie.
      if (consented && p.accuracyM != null && p.accuracyM > 100) {
        L.circle([p.lat, p.lng], {
          radius: p.accuracyM,
          color: TEAL,
          weight: 1,
          opacity: 0.35,
          fillColor: TEAL,
          fillOpacity: 0.07,
          interactive: false,
        }).addTo(layer)
      }

      const marker = L.circleMarker([p.lat, p.lng], {
        radius,
        color: consented ? TEAL : '#9b9b9b',
        weight: consented ? 1.5 : 1.5,
        opacity: 1,
        // Filled = they told us. Hollow = we guessed from the network.
        fillColor: consented ? TEAL : '#fff',
        fillOpacity: consented ? 0.55 : 0.85,
      })

      const where = p.label ? escapeMapHtml(p.label) : 'Unnamed place'
      const accuracy =
        consented && p.accuracyM != null
          ? `±${Math.round(p.accuracyM).toLocaleString('en-US')}m as reported by the browser`
          : consented
            ? 'accuracy not reported'
            : 'city-level guess from the IP — no accuracy to report'

      marker.bindTooltip(
        `<strong>${where}</strong><br>` +
        `${p.hits.toLocaleString('en-US')} view${p.hits === 1 ? '' : 's'} · ` +
        `${p.visitors.toLocaleString('en-US')} visitor${p.visitors === 1 ? '' : 's'}<br>` +
        `${p.milesFromCampus} mi from campus<br>` +
        `<span style="opacity:0.75">${consented ? 'Shared by the visitor' : 'From their IP address'} · ${accuracy}</span>`,
        { direction: 'top', opacity: 0.96 },
      )
      marker.addTo(layer)
    }

    // Frame the dots that are actually on screen, campus included so the view
    // never drifts somewhere with no reference point.
    const bounds = L.latLngBounds([[ASU_TEMPE.lat, ASU_TEMPE.lng]])
    for (const p of shown) bounds.extend([p.lat, p.lng])
    if (shown.length > 0) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 })
    } else {
      map.setView([ASU_TEMPE.lat, ASU_TEMPE.lng], 11)
    }
  }, [ready, shown])

  return (
    <div style={{ background: '#fff', border: '1px solid #ece9e2', borderRadius: 14, overflow: 'hidden' }}>
      <div style={{ padding: '16px 18px 12px', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#1a1a1a' }}>Visitor map</div>
          <div style={{ fontSize: 12.5, color: '#6b6b6b', marginTop: 2 }}>
            Each dot is a ~110m area, not a person · last {days} days
          </div>
        </div>
        <div style={{ display: 'inline-flex', border: '1px solid #d9d5cc', borderRadius: 9, overflow: 'hidden', height: 34 }}>
          {FRAMES.map(f => (
            <button
              key={f.id}
              onClick={() => setFrame(f.id)}
              style={{
                padding: '0 12px', fontSize: 12.5, fontWeight: 700, border: 'none', cursor: 'pointer',
                background: frame === f.id ? MAROON : '#fff',
                color: frame === f.id ? '#fff' : '#6b6b6b',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{ display: 'flex', gap: 16, flexWrap: 'wrap', padding: '0 18px 10px', fontSize: 12, color: '#6b6b6b' }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: 999, background: TEAL, opacity: 0.6, border: `1.5px solid ${TEAL}` }} />
          Shared by the visitor
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: 999, background: '#fff', border: '1.5px solid #9b9b9b' }} />
          Guessed from their IP
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: 3, background: MAROON, opacity: 0.25, border: `1px solid ${MAROON}` }} />
          ASU Tempe campus
        </span>
      </div>

      <div ref={boxRef} style={{ height: 420, width: '100%', background: '#f4f2ec' }} />

      <div style={{ padding: '10px 18px 14px', fontSize: 12, color: '#9b9b9b' }}>
        {shown.length === 0
          ? 'No located visits in this window.'
          : `${shown.length.toLocaleString('en-US')} area${shown.length === 1 ? '' : 's'} drawn`}
        {hidden > 0 && ` · ${hidden.toLocaleString('en-US')} outside this frame`}
        {truncated && ' · showing the busiest 400 areas only'}
      </div>
    </div>
  )
}
