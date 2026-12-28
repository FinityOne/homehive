'use client'

/**
 * Spotlight — one listing, one landlord, ready to post.
 *
 * The roundup studio next door answers "what should HomeHive post this
 * week". This answers a different question: an admin has decided to do a
 * landlord a favour, and wants the asset for it in two clicks — a
 * high-resolution image in the Downloads folder and a caption on the
 * clipboard that still has its bold when it lands in a Facebook group.
 *
 * Three decisions here are worth knowing about.
 *
 * **The verified badge is not a toggle.** It is drawn when
 * `verifyListing` passes and cannot be turned on otherwise. The checklist in
 * the sidebar exists to tell the admin what to go and fix, not to be
 * overridden. A badge an admin can tick is worth nothing the first time
 * somebody ticks it on a listing they had not looked at.
 *
 * **Auto-download is keyed on the listing, not the seed.** It fires once
 * when a listing's poster first settles, which is the moment the admin
 * wanted the file. Re-rolling the copy or recolouring deliberately does NOT
 * re-download: an admin who shuffles ten times should not find ten PNGs.
 *
 * **The caption is copied in two flavours at once.** `text/plain` carries
 * the Unicode-bold glyphs that survive Facebook's plain-text box, and
 * `text/html` carries real `<strong>` for anywhere that understands rich
 * text. See src/lib/richCaption.ts for why that is the only bold that works.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  POSTER_THEMES, newSeed, promoToday, promoWeekday,
  type DayIndex, type PosterTheme,
} from '@/lib/promoPoster'
import type { RankedListing } from '@/lib/promoPoster'
import {
  DEFAULT_EXPORT_SCALE, EXPORT_SCALES, SPOTLIGHT_SIZES, VERIFIED_MEANING,
  buildSpotlight, buildSpotlightCaption, spotlightCampaign, spotlightFilename,
  spotlightReadiness, verifyListing,
  type ExportScale, type SpotlightListing, type SpotlightSize,
} from '@/lib/promoSpotlight'
import { captionLength, html, plainText, unicodeText } from '@/lib/richCaption'
import { SITE_URL } from '@/lib/siteUrl'
import { ensurePosterFonts, loadImage, photoProxyUrl } from './drawPoster'
import { drawSpotlight } from './drawSpotlight'

type Props = {
  ranked: RankedListing<SpotlightListing>[]
  loading: boolean
  onError: (message: string) => void
}

export default function SpotlightStudio({ ranked, loading, onError }: Props) {
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [seed, setSeed] = useState(1)
  const [weekday, setWeekday] = useState<DayIndex>(0)
  const [sizeKey, setSizeKey] = useState<SpotlightSize['key']>('portrait')
  const [scaleKey, setScaleKey] = useState<ExportScale['key']>(DEFAULT_EXPORT_SCALE)
  const [themeKey, setThemeKey] = useState<PosterTheme['key'] | 'auto'>('auto')
  const [styledBold, setStyledBold] = useState(true)
  const [hashtags, setHashtags] = useState(true)
  const [autoDownload, setAutoDownload] = useState(true)
  const [copied, setCopied] = useState<'caption' | 'image' | null>(null)
  const [drawnKey, setDrawnKey] = useState('')

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const today = useMemo(() => promoToday(), [])

  // Seed and weekday come off the random source and the clock, neither of
  // which the server shares — deciding them during render would hand
  // hydration two different posters.
  useEffect(() => {
    setSeed(newSeed())
    setWeekday(promoWeekday())
  }, [])

  // Ranked for a *spotlight*, which is a lower bar than the roundup's: a
  // listing with no photograph is postable here, because the hero has an
  // honest thing to draw in its place. `rankPromoListings` sorts its own
  // blockers to the bottom, so the order is rebuilt rather than inherited —
  // otherwise the photo-less listing an admin came here to promote sits
  // underneath every listing they did not.
  const rankedForSpotlight = useMemo(() => {
    const scored = ranked.map(r => ({ ...r, ready: spotlightReadiness(r.listing) }))
    return scored.sort((a, b) =>
      Number(b.ready.postable) - Number(a.ready.postable) ||
      b.score - a.score ||
      a.listing.name.localeCompare(b.listing.name))
  }, [ranked])

  // Default to the best-ranked listing that can actually carry a card, so the
  // page is useful before anything is clicked.
  useEffect(() => {
    if (pickedId || rankedForSpotlight.length === 0) return
    setPickedId((rankedForSpotlight.find(r => r.ready.postable) ?? rankedForSpotlight[0]).listing.id)
  }, [rankedForSpotlight, pickedId])

  const picked = useMemo(
    () => rankedForSpotlight.find(r => r.listing.id === pickedId)?.listing ?? null,
    [rankedForSpotlight, pickedId],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rankedForSpotlight
    return rankedForSpotlight.filter(r =>
      r.listing.name.toLowerCase().includes(q) ||
      (r.listing.address ?? '').toLowerCase().includes(q) ||
      (r.listing.landlord_name ?? '').toLowerCase().includes(q))
  }, [rankedForSpotlight, query])

  const size = SPOTLIGHT_SIZES.find(s => s.key === sizeKey)!
  const scale = EXPORT_SCALES.find(s => s.key === scaleKey)!
  const campaign = useMemo(() => spotlightCampaign(today), [today])

  const spec = useMemo(
    () => picked && buildSpotlight({
      listing: picked,
      seed,
      weekday,
      today,
      themeKey: themeKey === 'auto' ? undefined : themeKey,
    }),
    [picked, seed, weekday, today, themeKey],
  )

  const checks = useMemo(() => (picked ? verifyListing(picked) : null), [picked])

  const caption = useMemo(
    () => (spec && picked
      ? buildSpotlightCaption(spec, {
        listing: picked,
        siteUrl: SITE_URL,
        campaign,
        includeHashtags: hashtags,
      })
      : null),
    [spec, picked, campaign, hashtags],
  )

  const captionText = caption ? (styledBold ? unicodeText(caption) : plainText(caption)) : ''
  const captionChars = caption ? captionLength(caption, styledBold) : 0

  // ── Draw ──────────────────────────────────────────────────────────────────
  const photoCache = useRef(new Map<string, HTMLImageElement>())

  const specKey = spec
    ? `${spec.slug}|${spec.seed}|${spec.theme.key}|${spec.weekday}|${size.key}|${scale.key}|${spec.verified}|${spec.featured}`
    : ''
  const rendering = !spec || drawnKey !== specKey

  useEffect(() => {
    if (!spec) return
    let live = true
    void (async () => {
      await ensurePosterFonts()
      const canvas = canvasRef.current
      if (!live || !canvas) return

      let cover = photoCache.current.get(spec.slug) ?? null
      if (!cover && spec.cover) {
        const img = await loadImage(photoProxyUrl(spec.cover))
        if (img) { photoCache.current.set(spec.slug, img); cover = img }
      }
      if (!live) return

      drawSpotlight(canvas, spec, size, cover, scale.scale)
      setDrawnKey(specKey)
    })()
    return () => { live = false }
  }, [spec, size, scale, specKey])

  // ── Export ────────────────────────────────────────────────────────────────
  const download = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !spec) return
    canvas.toBlob(blob => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = spotlightFilename(spec, size, scale, today)
      a.click()
      URL.revokeObjectURL(url)
    // PNG, not JPEG: the poster is flat colour and type over one photograph,
    // and JPEG's ringing lands hardest on exactly the small white-on-maroon
    // text in the footer. Facebook will re-encode it either way; handing it a
    // lossless source is the only part of that we control.
    }, 'image/png')
  }, [spec, size, scale, today])

  // Auto-download, once per listing/size/resolution. Shuffling the copy or
  // recolouring is explicitly not in this key — see the note at the top.
  const autoKey = spec ? `${spec.slug}|${size.key}|${scale.key}` : ''
  const autoDone = useRef(new Set<string>())
  useEffect(() => {
    if (!autoDownload || rendering || !autoKey) return
    if (autoDone.current.has(autoKey)) return
    autoDone.current.add(autoKey)
    download()
  }, [autoDownload, rendering, autoKey, download])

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
      onError('Copying images is blocked in this browser — use Download PNG.')
    }
  }

  /**
   * Both flavours in one clipboard write.
   *
   * A destination that understands HTML takes the `text/html` item and keeps
   * real bold; Facebook's composer ignores it and takes `text/plain`, which
   * is why the plain item carries the Unicode glyphs rather than being
   * actually plain. `ClipboardItem` is unavailable in some browsers and
   * refused outside a secure context, so the plain-text path is the fallback
   * rather than an error.
   */
  const copyCaption = async () => {
    if (!caption) return
    const text = styledBold ? unicodeText(caption) : plainText(caption)
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html(caption)], { type: 'text/html' }),
        })])
      } else {
        await navigator.clipboard.writeText(text)
      }
      setCopied('caption')
      setTimeout(() => setCopied(null), 1800)
    } catch {
      try {
        await navigator.clipboard.writeText(text)
        setCopied('caption')
        setTimeout(() => setCopied(null), 1800)
      } catch { /* the textarea is selectable as a last resort */ }
    }
  }

  const promote = async () => {
    download()
    await copyCaption()
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="pr-grid">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* ── Pick the listing ───────────────────────────────────────────── */}
        <div className="pr-card">
          <div className="pr-h2">Which listing are you promoting?</div>
          <div className="pr-sub">
            Live listings only — a spotlight that leads to a dead page costs more than it earns.
            A listing with no photos is still postable: the image falls back to HomeHive&apos;s
            drawn scene, captioned so nobody mistakes it for the home. Only a missing rent
            blocks a post.
          </div>
          <input
            className="pr-input"
            placeholder="Search by listing, address or landlord…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {loading ? (
            <div className="pr-empty">Loading inventory…</div>
          ) : filtered.length === 0 ? (
            <div className="pr-empty">
              {ranked.length === 0 ? 'No publicly visible listings right now.' : 'Nothing matches that search.'}
            </div>
          ) : (
            <div className="pr-list" style={{ marginTop: 10 }}>
              {filtered.map(r => {
                const l = r.listing
                const on = l.id === pickedId
                const v = verifyListing(l)
                return (
                  <div
                    key={l.id}
                    className={`pr-item${on ? ' on' : ''}${r.ready.postable ? '' : ' off'}`}
                    onClick={() => r.ready.postable && setPickedId(l.id)}
                  >
                    {l.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="pr-thumb" src={l.image} alt="" />
                    ) : <div className="pr-thumb" />}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="pr-item-name">{l.name}</div>
                      <div className="pr-item-meta">
                        {l.price ? `$${l.price.toLocaleString()}/mo` : 'no rent'}
                        {l.landlord_name ? ` · ${l.landlord_name}` : ' · no landlord on file'}
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
                        {v.verified
                          ? <span className="pr-tag verified">✓ Verified</span>
                          : <span className="pr-tag muted">Not verifiable</span>}
                        {l.is_featured && <span className="pr-tag featured">★ Featured</span>}
                      </div>
                      {r.ready.blockers.length > 0 && (
                        <div className="pr-block">Can&apos;t post: {r.ready.blockers.join(', ')}</div>
                      )}
                      {r.ready.notes.map(n => <div key={n} className="pr-why">{n}</div>)}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* ── The badge ──────────────────────────────────────────────────── */}
        {picked && checks && (
          <div className="pr-card">
            <div className="pr-h2">
              {checks.verified ? '✅ This listing can carry the verified badge' : 'Not verifiable yet'}
            </div>
            <div className="pr-sub">{VERIFIED_MEANING}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {checks.checks.map(c => (
                <div key={c.key} className="pr-check">
                  <span className={c.ok ? 'pr-ok' : 'pr-no'}>{c.ok ? '✓' : '✕'}</span>
                  <div>
                    <div className={`pr-check-label${c.ok ? '' : ' bad'}`}>{c.label}</div>
                    {!c.ok && <div className="pr-check-why">{c.detail}</div>}
                  </div>
                </div>
              ))}
            </div>
            {!checks.verified && (
              <div className="pr-note">
                The badge can&apos;t be switched on by hand. Fix the listing and it appears —
                a badge an admin can tick is worth nothing the first time someone ticks it
                on a listing they hadn&apos;t looked at.
              </div>
            )}
          </div>
        )}

        {/* ── The caption ────────────────────────────────────────────────── */}
        <div className="pr-card">
          <div className="pr-h2">The caption</div>
          <div className="pr-sub">
            Copy pastes with its <strong>bold intact</strong> — into Facebook, Instagram,
            a Google Doc or an email. The link is tagged so /admin/marketing attributes
            the traffic to <code>{campaign}</code>.
          </div>
          <textarea className="pr-cap" value={captionText} readOnly />
          <div className="pr-row" style={{ marginTop: 10 }}>
            <button className="pr-btn primary" onClick={copyCaption} disabled={!caption}>
              {copied === 'caption' ? '✓ Copied' : 'Copy caption'}
            </button>
            <label className="pr-check-inline">
              <input type="checkbox" checked={styledBold} onChange={e => setStyledBold(e.target.checked)} />
              Bold that survives a paste
            </label>
            <label className="pr-check-inline">
              <input type="checkbox" checked={hashtags} onChange={e => setHashtags(e.target.checked)} />
              Hashtags
            </label>
            <span style={{ fontSize: 11, color: captionChars > 1800 ? '#9f1239' : '#9b9b9b' }}>
              {captionChars} characters{captionChars > 1800 ? ' — groups may clip this' : ''}
            </span>
          </div>
          <div className="pr-note">
            Facebook&apos;s box has no bold button, so the bold is made of Unicode letters that
            are already bold — nothing can strip it. The cost is that a screen reader can&apos;t
            read those letters and Facebook&apos;s search won&apos;t match them, so only the
            badge, the name, the rent and the link label use it, and never the link itself.
            Untick to post in plain letters.
          </div>
        </div>
      </div>

      {/* ── The image ────────────────────────────────────────────────────── */}
      <div className="pr-card" style={{ position: 'sticky', top: 16 }}>
        <div className="pr-h2">
          Preview · {size.w * scale.scale}×{size.h * scale.scale}
        </div>
        <div className="pr-sub">
          {spec ? `${spec.dateLabel} · ${spec.theme.label}` : 'Pick a listing'}
        </div>

        <canvas ref={canvasRef} className="pr-canvas" />

        <div className="pr-row" style={{ marginTop: 12 }}>
          <button className="pr-btn primary" onClick={promote} disabled={rendering}>
            ⬇ Download + copy caption
          </button>
          <button className="pr-btn" onClick={copyImage} disabled={rendering}>
            {copied === 'image' ? '✓ Copied' : 'Copy image'}
          </button>
        </div>

        <div className="pr-row" style={{ marginTop: 10 }}>
          <select className="pr-sel" value={sizeKey} onChange={e => setSizeKey(e.target.value as SpotlightSize['key'])}>
            {SPOTLIGHT_SIZES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select className="pr-sel" value={scaleKey} onChange={e => setScaleKey(e.target.value as ExportScale['key'])}>
            {EXPORT_SCALES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>

        <div className="pr-row" style={{ marginTop: 10 }}>
          <button className="pr-btn" onClick={() => setSeed(newSeed())}>🎲 Shuffle copy</button>
          <select className="pr-sel" value={themeKey} onChange={e => setThemeKey(e.target.value as PosterTheme['key'] | 'auto')}>
            <option value="auto">Colours: shuffle</option>
            {POSTER_THEMES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </div>

        <label className="pr-check-inline" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={autoDownload} onChange={e => setAutoDownload(e.target.checked)} />
          Download automatically when I pick a listing
        </label>

        <div className="pr-note">
          Saved at {scale.scale}× so it still looks sharp after Facebook re-encodes it.
          Auto-download fires once per listing and resolution — shuffling the copy
          won&apos;t fill your Downloads folder.
        </div>
      </div>
    </div>
  )
}
