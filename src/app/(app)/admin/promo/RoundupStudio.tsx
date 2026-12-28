'use client'

/**
 * Roundup — several listings on one image, HomeHive as the subject.
 *
 * This was `/admin/promo` in its entirety; it moved into a component when the
 * page grew a second mode (see SpotlightStudio.tsx). Behaviour is unchanged
 * apart from the export resolution, which is now chosen rather than fixed at
 * 1080 — Facebook's re-encode is unkind to a 1080px source, and the layout is
 * written in logical pixels so nothing had to move to render it at 2×.
 *
 * The job it does is narrow on purpose: pick the listings, press shuffle
 * until the post looks different from last week's, download the PNG, copy
 * the caption.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildCaption, buildPoster, newSeed, posterFilename, promoCampaign,
  promoToday, promoWeekday, POSTER_SIZES, POSTER_THEMES, DAY_NAMES,
  type DayIndex, type PosterSize, type PosterTheme, type PromoListing,
  type RankedListing,
} from '@/lib/promoPoster'
import { EXPORT_SCALES, DEFAULT_EXPORT_SCALE, type ExportScale } from '@/lib/promoSpotlight'
import { SITE_URL } from '@/lib/siteUrl'
import { drawPoster, ensurePosterFonts, loadImage, photoProxyUrl } from './drawPoster'

const MAX_CARDS = 4

type Props = {
  ranked: RankedListing<PromoListing>[]
  loading: boolean
  onError: (message: string) => void
}

export default function RoundupStudio({ ranked, loading, onError }: Props) {
  const [selected, setSelected] = useState<string[]>([])
  const [seed, setSeed] = useState(1)
  const [sizeKey, setSizeKey] = useState<PosterSize['key']>('portrait')
  const [scaleKey, setScaleKey] = useState<ExportScale['key']>(DEFAULT_EXPORT_SCALE)
  const [themeKey, setThemeKey] = useState<PosterTheme['key'] | 'auto'>('auto')
  const [weekday, setWeekday] = useState<DayIndex>(0)
  const [hashtags, setHashtags] = useState(true)
  const [copied, setCopied] = useState<'caption' | 'image' | null>(null)
  /** Which poster the canvas currently holds; `''` until the first draw. */
  const [drawnKey, setDrawnKey] = useState('')

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const today = useMemo(() => promoToday(), [])

  // The seed and the weekday are read off the clock and the random source,
  // neither of which the server shares — doing it during render would hand
  // hydration two different posters.
  useEffect(() => {
    setSeed(newSeed())
    setWeekday(promoWeekday())
  }, [])

  // Default to the top three that can actually carry a card.
  const seeded = useRef(false)
  useEffect(() => {
    if (seeded.current || ranked.length === 0) return
    seeded.current = true
    setSelected(ranked.filter(r => r.postable).slice(0, 3).map(r => r.listing.id))
  }, [ranked])

  const chosen: PromoListing[] = useMemo(
    () => selected
      .map(id => ranked.find(r => r.listing.id === id)?.listing)
      .filter((l): l is PromoListing => !!l),
    [selected, ranked],
  )

  const size = POSTER_SIZES.find(s => s.key === sizeKey)!
  const scale = EXPORT_SCALES.find(s => s.key === scaleKey)!

  const spec = useMemo(
    () => buildPoster({
      listings: chosen,
      seed,
      weekday,
      today,
      themeKey: themeKey === 'auto' ? undefined : themeKey,
    }),
    [chosen, seed, weekday, today, themeKey],
  )

  const caption = useMemo(
    () => buildCaption(spec, {
      listings: chosen,
      siteUrl: SITE_URL,
      today,
      includeHashtags: hashtags,
    }),
    [spec, chosen, today, hashtags],
  )

  // ── Draw ──────────────────────────────────────────────────────────────────
  // Photos are fetched through our own origin and cached across redraws, so
  // shuffling the copy does not re-download four images.
  const photoCache = useRef(new Map<string, HTMLImageElement>())

  // Identifies the poster now on screen. Every state write below happens after
  // an await, so the draw never cascades renders out of the effect body — and
  // comparing this to the current spec is what tells the buttons whether the
  // canvas they would export is the one being previewed.
  const specKey = `${spec.seed}|${spec.theme.key}|${spec.motif}|${spec.weekday}|${size.key}|${scale.key}|${spec.cards.map(c => c.slug).join(',')}`
  const rendering = drawnKey !== specKey

  useEffect(() => {
    let live = true
    void (async () => {
      await ensurePosterFonts()
      const canvas = canvasRef.current
      if (!live || !canvas) return

      const needed = spec.cards.filter(c => c.image && !photoCache.current.has(c.slug))
      await Promise.all(needed.map(async c => {
        const img = await loadImage(photoProxyUrl(c.image!))
        if (img) photoCache.current.set(c.slug, img)
      }))
      if (!live) return

      drawPoster(canvas, spec, size, photoCache.current, scale.scale)
      setDrawnKey(specKey)
    })()
    return () => { live = false }
  }, [spec, size, scale, specKey])

  const download = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob(blob => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = posterFilename(spec, size, today)
      a.click()
      URL.revokeObjectURL(url)
    }, 'image/png')
  }

  const copyImage = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'))
      if (!blob) return
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setCopied('image')
      setTimeout(() => setCopied(null), 1800)
    } catch {
      // Safari and any non-secure context refuse image writes; the download
      // button is always there, so say so rather than failing silently.
      onError('Copying images is blocked in this browser — use Download PNG.')
    }
  }

  const copyCaption = async () => {
    try {
      await navigator.clipboard.writeText(caption.text)
      setCopied('caption')
      setTimeout(() => setCopied(null), 1800)
    } catch { /* the textarea is selectable as a fallback */ }
  }

  const toggle = (id: string) => setSelected(prev =>
    prev.includes(id) ? prev.filter(x => x !== id)
      : prev.length >= MAX_CARDS ? prev
        : [...prev, id])

  return (
    <div className="pr-grid">
      {/* ── LEFT: pick + preview ───────────────────────────────────────── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="pr-card">
          <div className="pr-h2">Make it look different</div>
          <div className="pr-sub">
            Greeting, headline, sign-off and colours are re-rolled from one seed —
            shuffle until it doesn&apos;t look like last week&apos;s post.
          </div>
          <div className="pr-row">
            <button className="pr-btn primary" onClick={() => setSeed(newSeed())}>🎲 Shuffle</button>
            <select className="pr-sel" value={weekday} onChange={e => setWeekday(Number(e.target.value) as DayIndex)}>
              {DAY_NAMES.map((d, i) => (
                <option key={d} value={i}>{d}{i === promoWeekday() ? ' (today)' : ''}</option>
              ))}
            </select>
            <select className="pr-sel" value={themeKey} onChange={e => setThemeKey(e.target.value as PosterTheme['key'] | 'auto')}>
              <option value="auto">Colours: shuffle</option>
              {POSTER_THEMES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <select className="pr-sel" value={sizeKey} onChange={e => setSizeKey(e.target.value as PosterSize['key'])}>
              {POSTER_SIZES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <span style={{ fontSize: 11, color: '#9b9b9b' }}>seed {spec.seed}</span>
          </div>
        </div>

        <div className="pr-card">
          <div className="pr-h2">Listings on the image ({selected.length}/{MAX_CARDS})</div>
          <div className="pr-sub">
            Ranked by how well they&apos;ll do in a group: close to campus, available now,
            photographed, priced. Only listings a student can actually open are here.
          </div>
          {loading ? (
            <div className="pr-empty">Loading inventory…</div>
          ) : ranked.length === 0 ? (
            <div className="pr-empty">No publicly visible listings right now.</div>
          ) : (
            <div className="pr-list">
              {ranked.map(r => {
                const on = selected.includes(r.listing.id)
                const full = !on && selected.length >= MAX_CARDS
                return (
                  <div
                    key={r.listing.id}
                    className={`pr-item${on ? ' on' : ''}${!r.postable || full ? ' off' : ''}`}
                    onClick={() => r.postable && toggle(r.listing.id)}
                  >
                    <input type="checkbox" checked={on} readOnly disabled={!r.postable} style={{ marginTop: 3 }} />
                    {r.listing.image ? (
                      // A 44px thumbnail off a remote host, re-rendered on
                      // every keystroke — next/image's optimiser would be
                      // billed per listing to serve it.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="pr-thumb" src={r.listing.image} alt="" />
                    ) : <div className="pr-thumb" />}
                    <div style={{ minWidth: 0 }}>
                      <div className="pr-item-name">{r.listing.name}</div>
                      <div className="pr-item-meta">
                        {r.listing.price ? `$${r.listing.price.toLocaleString()}/mo` : 'no rent'}
                        {r.listing.asu_distance ? ` · ${r.listing.asu_distance} mi to ASU` : ''}
                        {r.listing.beds ? ` · ${r.listing.beds} bd` : ''}
                      </div>
                      {r.reasons.length > 0 && <div className="pr-why">{r.reasons.join(' · ')}</div>}
                      {r.blockers.length > 0 && <div className="pr-block">Can&apos;t post: {r.blockers.join(', ')}</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="pr-card">
          <div className="pr-h2">The caption</div>
          <div className="pr-sub">
            Paste under the image. Links are tagged so /admin/marketing attributes the
            traffic to campaign <code>{promoCampaign(today)}</code>.
          </div>
          <textarea className="pr-cap" value={caption.text} readOnly />
          <div className="pr-row" style={{ marginTop: 10 }}>
            <button className="pr-btn primary" onClick={copyCaption}>
              {copied === 'caption' ? '✓ Copied' : 'Copy caption'}
            </button>
            <label className="pr-check-inline">
              <input type="checkbox" checked={hashtags} onChange={e => setHashtags(e.target.checked)} />
              Hashtags
            </label>
            <span style={{ fontSize: 11, color: caption.length > 1800 ? '#9f1239' : '#9b9b9b' }}>
              {caption.length} characters{caption.length > 1800 ? ' — groups may clip this' : ''}
            </span>
          </div>
          <div className="pr-note">
            Facebook groups don&apos;t make links in an image clickable, which is why every
            listing&apos;s link is in the text as well as its path on the poster.
          </div>
        </div>
      </div>

      {/* ── RIGHT: the poster ──────────────────────────────────────────── */}
      <div className="pr-card" style={{ position: 'sticky', top: 16 }}>
        <div className="pr-h2">Preview · {size.w * scale.scale}×{size.h * scale.scale}</div>
        <div className="pr-sub">{spec.dateLabel} · {spec.theme.label}</div>
        <canvas ref={canvasRef} className="pr-canvas" />
        <div className="pr-row" style={{ marginTop: 12 }}>
          <button className="pr-btn primary" onClick={download} disabled={rendering || chosen.length === 0}>
            ⬇ Download PNG
          </button>
          <button className="pr-btn" onClick={copyImage} disabled={rendering || chosen.length === 0}>
            {copied === 'image' ? '✓ Copied' : 'Copy image'}
          </button>
        </div>
        <div className="pr-row" style={{ marginTop: 10 }}>
          <select className="pr-sel" value={scaleKey} onChange={e => setScaleKey(e.target.value as ExportScale['key'])}>
            {EXPORT_SCALES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <div className="pr-note">
          Rent, distance, bed/bath counts and room availability are printed straight from
          each listing — nothing on the image is estimated. A listing with no distance on
          file simply gets no distance line.
        </div>
      </div>
    </div>
  )
}
