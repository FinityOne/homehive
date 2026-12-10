'use client'

import { useEffect, useRef } from 'react'
import {
  ASU_TEMPE,
  TILE_ATTRIBUTION,
  TILE_MAX_ZOOM,
  TILE_URL,
  isMappable,
  milesBetween,
} from '@/lib/listingGeo'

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
  const instance = useRef<{ remove: () => void } | null>(null)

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

      L.tileLayer(TILE_URL, { maxZoom: TILE_MAX_ZOOM }).addTo(map)
      L.control.attribution({ position: 'bottomleft', prefix: false })
        .addAttribution(TILE_ATTRIBUTION)
        .addTo(map)
      L.control.zoom({ position: 'bottomright' }).addTo(map)

      L.marker([ASU_TEMPE.lat, ASU_TEMPE.lng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div style="background:#4A0F22;color:#FFC627;font:600 11px/1 Geist,sans-serif;padding:5px 9px;border-radius:100px;white-space:nowrap;border:1px solid #FFC627;box-shadow:0 2px 8px rgba(0,0,0,0.2)">⚡ ASU</div>`,
          iconSize: [66, 22],
          iconAnchor: [33, 11],
        }),
      }).addTo(map)

      L.marker([lat, lng], {
        icon: L.divIcon({
          className: '',
          html: `<div style="width:20px;height:20px;border-radius:50%;background:#8C1D40;border:3px solid #fff;box-shadow:0 2px 12px rgba(140,29,64,0.55)"></div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
      })
        .addTo(map)
        .bindPopup(`<div style="font:600 13px/1.4 Geist,sans-serif;color:#1F1517">${label}</div>`)

      // Frame the home and campus together — the relationship between the two
      // is the only thing a renter is looking for here.
      map.fitBounds(
        L.latLngBounds([
          [lat, lng],
          [ASU_TEMPE.lat, ASU_TEMPE.lng],
        ]),
        { padding: [48, 48], maxZoom: 15 },
      )
    })

    return () => {
      dead = true
      instance.current?.remove()
      instance.current = null
    }
  }, [lat, lng, label])

  if (!isMappable({ lat, lng })) return null

  const straightLine = milesBetween({ lat, lng }, ASU_TEMPE)
  const dark = tone === 'dark'
  const edge = dark ? 'rgba(255,247,242,0.16)' : 'var(--hh-border-faint)'
  const muted = dark ? 'rgba(255,247,242,0.66)' : 'var(--hh-text-muted)'
  const accent = dark ? '#FFC627' : 'var(--hh-primary)'

  return (
    <div>
      <div
        ref={holder}
        style={{
          height,
          borderRadius: rounded,
          overflow: 'hidden',
          border: `1px solid ${edge}`,
          background: dark ? '#1C0A0F' : 'var(--hh-bg-alt)',
        }}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          marginTop: 8,
          fontSize: 12,
          color: muted,
        }}
      >
        <span>{straightLine.toFixed(1)} mi from campus in a straight line</span>
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: accent, fontWeight: 600, textDecoration: 'none' }}
        >
          Get directions →
        </a>
      </div>
    </div>
  )
}
