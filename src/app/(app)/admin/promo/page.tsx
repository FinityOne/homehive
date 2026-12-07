'use client'

/**
 * /admin/promo — one image and one caption, ready to paste into an ASU
 * Facebook group.
 *
 * The job this page does is narrow on purpose: pick the listings, press
 * shuffle until the post looks different from last week's, download the PNG,
 * copy the caption. Everything it says about a listing comes from that
 * listing's row (see src/lib/promoPoster.ts), and every link it writes carries
 * `utm_source=facebook`, so /admin/marketing can tell this admin whether the
 * posting is actually working.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildCaption, buildPoster, newSeed, posterFilename, promoCampaign,
  promoToday, promoWeekday, POSTER_SIZES, POSTER_THEMES, DAY_NAMES,
  type DayIndex, type PosterSize, type PosterTheme, type PromoListing,
  type RankedListing,
} from '@/lib/promoPoster'
import { SITE_URL } from '@/lib/siteUrl'
import { drawPoster, ensurePosterFonts, loadImage, photoProxyUrl } from './drawPoster'

const MAX_CARDS = 4

export default function AdminPromoPage() {
  const [ranked, setRanked] = useState<RankedListing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selected, setSelected] = useState<string[]>([])
  const [seed, setSeed] = useState(1)
  const [sizeKey, setSizeKey] = useState<PosterSize['key']>('portrait')
  const [themeKey, setThemeKey] = useState<PosterTheme['key'] | 'auto'>('auto')
  const [weekday, setWeekday] = useState<DayIndex>(0)
  const [hashtags, setHashtags] = useState(true)
  const [copied, setCopied] = useState<'caption' | 'image' | null>(null)
  /** Which poster the canvas currently holds; `''` until the first draw. */
  const [drawnKey, setDrawnKey] = useState('')

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const today = useMemo(() => promoToday(), [])

  useEffect(() => { document.title = 'Social Promo — Admin | HomeHive' }, [])

  // The seed and the weekday are read off the clock and the random source,
  // neither of which the server shares — doing it during render would hand
  // hydration two different posters. They land with the inventory instead.
  useEffect(() => {
    let live = true
    fetch('/api/admin/promo')
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
        return r.json() as Promise<{ listings: RankedListing[] }>
      })
      .then(d => {
        if (!live) return
        setSeed(newSeed())
        setWeekday(promoWeekday())
        setRanked(d.listings)
        // Default to the top three that can actually carry a card.
        setSelected(d.listings.filter(r => r.postable).slice(0, 3).map(r => r.listing.id))
        setLoading(false)
      })
      .catch(e => { if (live) { setError(String(e.message ?? e)); setLoading(false) } })
    return () => { live = false }
  }, [])

  const chosen: PromoListing[] = useMemo(
    () => selected
      .map(id => ranked.find(r => r.listing.id === id)?.listing)
      .filter((l): l is PromoListing => !!l),
    [selected, ranked],
  )

  const size = POSTER_SIZES.find(s => s.key === sizeKey)!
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
  const specKey = `${spec.seed}|${spec.theme.key}|${spec.motif}|${spec.weekday}|${size.key}|${spec.cards.map(c => c.slug).join(',')}`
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

      drawPoster(canvas, spec, size, photoCache.current)
      setDrawnKey(specKey)
    })()
    return () => { live = false }
  }, [spec, size, specKey])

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
      setError('Copying images is blocked in this browser — use Download PNG.')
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
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,600;1,600&family=DM+Sans:wght@400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        .pr-body { max-width: 1200px; margin: 0 auto; padding: 28px 24px 80px; font-family: 'DM Sans', sans-serif; }
        .pr-grid { display: grid; grid-template-columns: 1fr 420px; gap: 20px; align-items: start; }
        .pr-card { background: #fff; border: 1px solid #e8e4db; border-radius: 12px; padding: 18px 20px; }
        .pr-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 2px; }
        .pr-sub { font-size: 12px; color: #9b9b9b; margin-bottom: 14px; }
        .pr-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .pr-btn { height: 38px; padding: 0 16px; border-radius: 8px; border: 1.5px solid #e8e4db; background: #fff; color: #1a1a1a; font-family: 'DM Sans', sans-serif; font-size: 13px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .pr-btn:hover { border-color: #9b9b9b; }
        .pr-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: #8c1d40; color: #fff; }
        .pr-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .pr-sel { height: 38px; border: 1.5px solid #e8e4db; border-radius: 8px; padding: 0 10px; font-family: 'DM Sans', sans-serif; font-size: 13px; background: #fff; color: #1a1a1a; cursor: pointer; }
        .pr-list { display: flex; flex-direction: column; gap: 8px; max-height: 520px; overflow-y: auto; }
        .pr-item { display: flex; gap: 10px; align-items: flex-start; border: 1.5px solid #e8e4db; border-radius: 10px; padding: 10px 12px; cursor: pointer; }
        .pr-item.on { border-color: #8c1d40; background: #fdf6f8; }
        .pr-item.off { opacity: 0.55; cursor: not-allowed; }
        .pr-item-name { font-size: 13px; font-weight: 600; color: #1a1a1a; }
        .pr-item-meta { font-size: 11px; color: #6b6b6b; margin-top: 2px; }
        .pr-why { font-size: 11px; color: #8c1d40; margin-top: 3px; }
        .pr-block { font-size: 11px; color: #9f1239; margin-top: 3px; font-weight: 600; }
        .pr-thumb { width: 44px; height: 44px; border-radius: 8px; object-fit: cover; background: #f5f4f0; flex-shrink: 0; }
        .pr-canvas { width: 100%; height: auto; border-radius: 10px; border: 1px solid #e8e4db; display: block; }
        .pr-cap { width: 100%; min-height: 320px; border: 1.5px solid #e8e4db; border-radius: 10px; padding: 12px; font-family: ui-monospace, Menlo, monospace; font-size: 12px; line-height: 1.55; color: #1a1a1a; resize: vertical; white-space: pre-wrap; }
        .pr-note { font-size: 11px; color: #9b9b9b; margin-top: 8px; line-height: 1.5; }
        .pr-err { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
        @media (max-width: 980px) { .pr-grid { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .pr-body { padding: 20px 16px; } }
      `}</style>

      <div className="pr-body">
        <div style={{ marginBottom: 22 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Social Promo
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b' }}>
            A ready-to-post image + caption for ASU Facebook groups · every link tagged <code>utm_source=facebook</code>
          </p>
        </div>

        {error && <div className="pr-err">{error}</div>}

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
                <div style={{ padding: 30, textAlign: 'center', color: '#9b9b9b', fontSize: 13 }}>Loading inventory…</div>
              ) : ranked.length === 0 ? (
                <div style={{ padding: 30, textAlign: 'center', color: '#9b9b9b', fontSize: 13 }}>
                  No publicly visible listings right now.
                </div>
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
                <label style={{ fontSize: 12, color: '#6b6b6b', display: 'flex', alignItems: 'center', gap: 6 }}>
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
            <div className="pr-h2">Preview · {size.w}×{size.h}</div>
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
            <div className="pr-note">
              Rent, distance, bed/bath counts and room availability are printed straight from
              each listing — nothing on the image is estimated. A listing with no distance on
              file simply gets no distance line.
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
