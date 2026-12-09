'use client'

/**
 * /admin/content — a week of posts about HomeHive itself, ready to go out.
 *
 * The sibling page `/admin/promo` posts *inventory*: four listings, their real
 * rent, their real distance. This page posts the *product* — what HomeHive is,
 * who it is for, what it costs a student — on a different angle each day of the
 * week. Both exist because they answer different questions: a listing poster
 * only works on someone already looking for a room, and most of the feed is not
 * looking yet.
 *
 * Two things about this page are worth knowing before changing it:
 *
 *  • **Every figure and every quote on these cards is invented**, and all of it
 *    lives in `src/lib/weeklyContent.ts`, which explains why and what the rules
 *    are. This page surfaces that rather than hiding it: each post lists the
 *    fenced figures it quotes, and the testimonial card is labelled as
 *    illustrative in the UI. An admin should never be unsure whether a number
 *    they are about to post is real.
 *  • **It talks to nothing.** No API route, no Supabase read, no listing photo.
 *    The whole week is derived from a seed, and the only async step is the
 *    webfont. That is what makes "download all seven" a button rather than a
 *    job.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildWeek, contentCampaign, contentFilename, CONTENT_CHANNELS,
  PROMO_FIGURES, type ContentChannelKey,
} from '@/lib/weeklyContent'
import { newSeed, promoToday, promoWeekday, type DayIndex, type PosterTheme } from '@/lib/promoPoster'
import { SITE_URL } from '@/lib/siteUrl'
import { CARD_SIZES, CARD_THEMES, drawCard, ensureCardFonts, type CardSize } from './drawCard'

type Copied = 'caption' | 'short' | 'image' | null

export default function AdminContentPage() {
  const [seed, setSeed] = useState(1)
  const [day, setDay] = useState<DayIndex>(1)
  const [sizeKey, setSizeKey] = useState<CardSize['key']>('portrait')
  const [themeKey, setThemeKey] = useState(CARD_THEMES[0].key)
  const [channel, setChannel] = useState<ContentChannelKey>('facebook')
  const [hashtags, setHashtags] = useState(true)
  const [copied, setCopied] = useState<Copied>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [fontsReady, setFontsReady] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const today = useMemo(() => promoToday(), [])
  const campaign = useMemo(() => contentCampaign(today), [today])

  useEffect(() => { document.title = 'Content Studio — Admin | HomeHive' }, [])

  // The seed is random and the weekday comes off the clock — neither is
  // anything the server shares, so doing this during render would hand
  // hydration a different week than the one the server rendered.
  useEffect(() => {
    setSeed(newSeed())
    setDay(promoWeekday())
  }, [])

  // The fonts gate the first draw. Canvas does not wait for a webfont, so
  // drawing before they land silently produces a card set in Times.
  useEffect(() => {
    let live = true
    void ensureCardFonts().then(() => { if (live) setFontsReady(true) })
    return () => { live = false }
  }, [])

  const week = useMemo(
    () => buildWeek({ seed, siteUrl: SITE_URL, channel, campaign, includeHashtags: hashtags }),
    [seed, channel, campaign, hashtags],
  )

  const post = week.find(p => p.day === day) ?? week[0]
  const size = CARD_SIZES.find(s => s.key === sizeKey)!
  const theme = CARD_THEMES.find(t => t.key === themeKey) ?? CARD_THEMES[0]

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !fontsReady) return
    drawCard(canvas, post.card, size, theme)
  }, [post, size, theme, fontsReady])

  // ─── EXPORT ─────────────────────────────────────────────────────────────────

  const blobOf = (canvas: HTMLCanvasElement): Promise<Blob | null> =>
    new Promise(res => canvas.toBlob(res, 'image/png'))

  const saveBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    // Revoking in the same tick cancels the download in Safari.
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  const download = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const blob = await blobOf(canvas)
    if (blob) saveBlob(blob, contentFilename(post, size))
  }

  const copyImage = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const blob = await blobOf(canvas)
      if (!blob) return
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      flash('image')
    } catch {
      // Safari and any non-secure context refuse an image clipboard write. The
      // download button always works, so say so rather than failing silently.
      setNote('This browser blocks copying images — use Download PNG instead.')
    }
  }

  /**
   * All seven days as PNGs.
   *
   * Drawn into one offscreen canvas in sequence rather than seven live ones:
   * seven 1080×1920 canvases mounted at once is ~60MB of backing store, and
   * the preview is the only one that needs to be on screen. The small pause
   * between saves is not cosmetic — Chrome drops simultaneous programmatic
   * downloads past the first two or three.
   */
  const downloadWeek = async () => {
    setBusy(true)
    setNote(null)
    try {
      const off = document.createElement('canvas')
      for (const p of week) {
        drawCard(off, p.card, size, theme)
        const blob = await blobOf(off)
        if (blob) saveBlob(blob, contentFilename(p, size))
        await new Promise(r => setTimeout(r, 350))
      }
      setNote(`Saved 7 PNGs at ${size.w}×${size.h} — one per day.`)
    } finally {
      setBusy(false)
    }
  }

  /** The whole week's copy as one text file, for scheduling it elsewhere. */
  const downloadCopy = () => {
    const body = week.map(p => [
      `${'='.repeat(60)}`,
      `${p.dayName.toUpperCase()} — ${p.angle.angle}`,
      `Why this day: ${p.angle.rationale}`,
      `Card: ${p.card.kind} · variant ${p.variant} of ${p.variants} · seed ${p.seed}`,
      p.figuresUsed.length ? `Promotional figures quoted: ${p.figuresUsed.join(' · ')}` : 'Promotional figures quoted: none',
      '',
      '--- CAPTION ---',
      p.caption,
      '',
      '--- SHORT (story / X) ---',
      p.shortCaption,
      '',
    ].join('\n')).join('\n')

    const header = [
      `HomeHive — week of ${today} · campaign ${campaign}`,
      `Channel: ${CONTENT_CHANNELS.find(c => c.key === channel)?.label}`,
      '',
      'NOTE: the figures and testimonials in this file are promotional and were',
      'written for marketing, not counted from platform data. They are defined in',
      'src/lib/weeklyContent.ts. Do not quote them in a landlord agreement, an',
      'invoice, an email to a specific landlord, or anywhere a reader would take',
      'them for a measurement.',
      '',
    ].join('\n')

    saveBlob(new Blob([header + body], { type: 'text/plain;charset=utf-8' }),
      `homehive-content-week-${today}.txt`)
  }

  const flash = (what: Exclude<Copied, null>) => {
    setCopied(what)
    setTimeout(() => setCopied(null), 1800)
  }

  const copyText = async (text: string, what: Exclude<Copied, null>) => {
    try {
      await navigator.clipboard.writeText(text)
      flash(what)
    } catch { /* the textareas are selectable as a fallback */ }
  }

  const isToday = promoWeekday() === day

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,600;1,600&family=DM+Sans:wght@400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        .cs-body { max-width: 1200px; margin: 0 auto; padding: 28px 24px 80px; font-family: 'DM Sans', sans-serif; }
        .cs-grid { display: grid; grid-template-columns: 1fr 420px; gap: 20px; align-items: start; }
        .cs-card { background: #fff; border: 1px solid #e8e4db; border-radius: 12px; padding: 18px 20px; }
        .cs-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 2px; }
        .cs-sub { font-size: 12px; color: #9b9b9b; margin-bottom: 14px; line-height: 1.5; }
        .cs-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .cs-btn { height: 38px; padding: 0 16px; border-radius: 8px; border: 1.5px solid #e8e4db; background: #fff; color: #1a1a1a; font-family: 'DM Sans', sans-serif; font-size: 13px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .cs-btn:hover { border-color: #9b9b9b; }
        .cs-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: #8c1d40; color: #fff; }
        .cs-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .cs-sel { height: 38px; border: 1.5px solid #e8e4db; border-radius: 8px; padding: 0 10px; font-family: 'DM Sans', sans-serif; font-size: 13px; background: #fff; color: #1a1a1a; cursor: pointer; }
        .cs-week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; }
        .cs-day { border: 1.5px solid #e8e4db; border-radius: 10px; padding: 10px 8px; cursor: pointer; text-align: center; background: #fff; font-family: 'DM Sans', sans-serif; }
        .cs-day:hover { border-color: #9b9b9b; }
        .cs-day.on { border-color: #8c1d40; background: #fdf6f8; }
        .cs-day-name { font-size: 12px; font-weight: 700; color: #1a1a1a; }
        .cs-day-kind { font-size: 10px; color: #6b6b6b; margin-top: 3px; text-transform: capitalize; }
        .cs-today { font-size: 9px; font-weight: 700; color: #8c1d40; margin-top: 3px; letter-spacing: 0.4px; }
        .cs-angle { font-family: 'Fraunces', serif; font-size: 20px; color: #1a1a1a; }
        .cs-why { font-size: 12px; color: #6b6b6b; margin-top: 4px; line-height: 1.55; }
        .cs-ta { width: 100%; border: 1.5px solid #e8e4db; border-radius: 10px; padding: 12px; font-family: ui-monospace, Menlo, monospace; font-size: 12px; line-height: 1.6; color: #1a1a1a; resize: vertical; white-space: pre-wrap; background: #fff; }
        .cs-canvas { width: 100%; height: auto; border-radius: 10px; border: 1px solid #e8e4db; display: block; background: #faf8f4; }
        .cs-note { font-size: 11px; color: #9b9b9b; margin-top: 8px; line-height: 1.55; }
        .cs-warn { background: #fffbeb; border: 1.5px solid #fde68a; color: #713f12; border-radius: 10px; padding: 12px 14px; font-size: 12.5px; line-height: 1.6; margin-bottom: 16px; }
        .cs-flash { background: #f0fdf4; border: 1.5px solid #bbf7d0; color: #166534; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
        .cs-fig { display: inline-block; font-family: ui-monospace, Menlo, monospace; font-size: 11px; background: #fbeef2; color: #8c1d40; border-radius: 6px; padding: 3px 8px; margin: 3px 4px 0 0; }
        .cs-chip { display: inline-block; font-size: 11px; background: #f5f4f0; color: #6b6b6b; border-radius: 6px; padding: 3px 8px; }
        @media (max-width: 980px) { .cs-grid { grid-template-columns: 1fr; } .cs-week { grid-template-columns: repeat(4, 1fr); } }
        @media (max-width: 600px) { .cs-body { padding: 20px 16px; } .cs-week { grid-template-columns: repeat(2, 1fr); } }
      `}</style>

      <div className="cs-body">
        <div style={{ marginBottom: 22 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Content Studio
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b' }}>
            A post for every day of the week explaining HomeHive · image + caption, copyable and
            downloadable · tagged <code>{campaign}</code>
          </p>
        </div>

        {/*
          The disclosure is at the top, not in a footnote. Everything this page
          produces is promotional copy with invented figures in it, and the
          person about to post it is the only person who can keep it away from
          the places it must not go.
        */}
        <div className="cs-warn">
          <strong>These are promotional figures and invented testimonials.</strong> Nothing on these
          cards is counted from platform data — the numbers and the student quotes are marketing
          copy, defined in one file (<code>src/lib/weeklyContent.ts</code>). They are fine in a
          feed. Do not put them in a landlord agreement, an invoice, a one-to-one email, or
          anywhere a reader would reasonably take them for a measurement. For real numbers to
          quote a paying landlord, use <code>/admin/marketing</code> and the platform stats on the
          pricing page.
        </div>

        {note && <div className="cs-flash">{note}</div>}

        {/* ── The week ─────────────────────────────────────────────────────── */}
        <div className="cs-card" style={{ marginBottom: 16 }}>
          <div className="cs-h2">The week</div>
          <div className="cs-sub">
            One angle per day, in the order a student&apos;s week actually runs. Pick a day to
            write it; shuffle to re-roll every day onto a different variant.
          </div>
          <div className="cs-week">
            {week.map(p => (
              <button
                key={p.day}
                className={`cs-day${p.day === day ? ' on' : ''}`}
                onClick={() => setDay(p.day)}
              >
                <div className="cs-day-name">{p.dayName.slice(0, 3)}</div>
                <div className="cs-day-kind">{p.card.kind}</div>
                {promoWeekday() === p.day && <div className="cs-today">TODAY</div>}
              </button>
            ))}
          </div>

          <div className="cs-row" style={{ marginTop: 16 }}>
            <button className="cs-btn primary" onClick={() => setSeed(newSeed())}>🎲 Shuffle week</button>
            <select className="cs-sel" value={channel} onChange={e => setChannel(e.target.value as ContentChannelKey)}>
              {CONTENT_CHANNELS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            <select className="cs-sel" value={themeKey} onChange={e => setThemeKey(e.target.value as PosterTheme['key'])}>
              {CARD_THEMES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <select className="cs-sel" value={sizeKey} onChange={e => setSizeKey(e.target.value as CardSize['key'])}>
              {CARD_SIZES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <span style={{ fontSize: 11, color: '#9b9b9b' }}>seed {seed}</span>
          </div>

          <div className="cs-row" style={{ marginTop: 10 }}>
            <button className="cs-btn" onClick={downloadWeek} disabled={busy || !fontsReady}>
              {busy ? 'Saving…' : `⬇ All 7 PNGs (${size.w}×${size.h})`}
            </button>
            <button className="cs-btn" onClick={downloadCopy}>⬇ All 7 captions (.txt)</button>
            <span className="cs-note" style={{ marginTop: 0 }}>
              Your browser may ask once to allow multiple downloads.
            </span>
          </div>
        </div>

        <div className="cs-grid">
          {/* ── LEFT: the day, and its words ──────────────────────────────── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="cs-card">
              <div className="cs-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <div className="cs-angle">
                  {post.dayName} — {post.angle.angle}
                </div>
                <span className="cs-chip">
                  variant {post.variant}/{post.variants}
                  {isToday ? ' · today' : ''}
                </span>
              </div>
              <div className="cs-why">{post.angle.rationale}</div>

              <div style={{ marginTop: 14 }}>
                <div className="cs-h2">Promotional figures this post quotes</div>
                <div className="cs-sub" style={{ marginBottom: 6 }}>
                  Every one of these is invented. If a post should not carry a number, shuffle it.
                </div>
                {post.figuresUsed.length === 0
                  ? <span className="cs-chip">None — this one makes no numerical claim</span>
                  : post.figuresUsed.map(f => <span key={f} className="cs-fig">{f}</span>)}
              </div>

              {post.card.quote && (
                <div style={{ marginTop: 14 }}>
                  <div className="cs-h2">The student on this card</div>
                  <div className="cs-sub" style={{ marginBottom: 6 }}>
                    Not a real student and not a real quote — written to be plausible. Shuffle for
                    a different one.
                  </div>
                  <div style={{ fontSize: 12.5, color: '#1a1a1a', lineHeight: 1.6 }}>
                    <em>“{post.card.quote.quote}”</em>
                    <div style={{ color: '#6b6b6b', marginTop: 4 }}>
                      — {post.card.quote.name}, {post.card.quote.study}, {post.card.quote.area}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="cs-card">
              <div className="cs-h2">Caption · Facebook, LinkedIn, Reddit</div>
              <div className="cs-sub">
                Paste under the image. The link is tagged so <code>/admin/marketing</code>
                {' '}attributes the traffic to this day of this week.
              </div>
              <textarea className="cs-ta" style={{ minHeight: 300 }} value={post.caption} readOnly />
              <div className="cs-row" style={{ marginTop: 10 }}>
                <button className="cs-btn primary" onClick={() => copyText(post.caption, 'caption')}>
                  {copied === 'caption' ? '✓ Copied' : 'Copy caption'}
                </button>
                <label style={{ fontSize: 12, color: '#6b6b6b', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={hashtags} onChange={e => setHashtags(e.target.checked)} />
                  Hashtags
                </label>
                <span style={{ fontSize: 11, color: post.caption.length > 1800 ? '#9f1239' : '#9b9b9b' }}>
                  {post.caption.length} characters
                  {post.caption.length > 1800 ? ' — some feeds will clip this' : ''}
                </span>
              </div>
              <div className="cs-note">
                Links inside an image are not clickable anywhere, which is why the card prints the
                bare domain and the caption carries the tagged link.
              </div>
            </div>

            <div className="cs-card">
              <div className="cs-h2">Short version · story, X, caption-under-a-reel</div>
              <div className="cs-sub">The hook and the ask, nothing else.</div>
              <textarea className="cs-ta" style={{ minHeight: 120 }} value={post.shortCaption} readOnly />
              <div className="cs-row" style={{ marginTop: 10 }}>
                <button className="cs-btn" onClick={() => copyText(post.shortCaption, 'short')}>
                  {copied === 'short' ? '✓ Copied' : 'Copy short version'}
                </button>
              </div>
            </div>

            <div className="cs-card">
              <div className="cs-h2">The figures, as posted</div>
              <div className="cs-sub">
                Every number this page can print, in one list. Changing one here changes every
                post that quotes it — edit <code>PROMO_FIGURES</code> in{' '}
                <code>src/lib/weeklyContent.ts</code>.
              </div>
              <div>
                {Object.entries(PROMO_FIGURES).map(([k, v]) => (
                  <span key={k} className="cs-fig">{k}: {v}</span>
                ))}
              </div>
            </div>
          </div>

          {/* ── RIGHT: the card ──────────────────────────────────────────────── */}
          <div className="cs-card" style={{ position: 'sticky', top: 16 }}>
            <div className="cs-h2">Preview · {size.w}×{size.h}</div>
            <div className="cs-sub">
              {post.dayName} · {post.card.kind} card · {theme.label}
            </div>
            <canvas ref={canvasRef} className="cs-canvas" />
            <div className="cs-row" style={{ marginTop: 12 }}>
              <button className="cs-btn primary" onClick={download} disabled={!fontsReady}>
                ⬇ Download PNG
              </button>
              <button className="cs-btn" onClick={copyImage} disabled={!fontsReady}>
                {copied === 'image' ? '✓ Copied' : 'Copy image'}
              </button>
            </div>
            <div className="cs-note">
              {fontsReady
                ? 'Copy drops the PNG straight on your clipboard — paste it into the post box. Download gives you the file to schedule.'
                : 'Loading the fonts — the card draws in a moment.'}
            </div>
            <div className="cs-note">
              Switch size and the card re-lays out rather than scaling: a 9:16 story keeps its
              headline clear of the account name and the reply bar.
            </div>
          </div>
        </div>

        {/* A pointer to the other half of the job, since the two pages are
            easily confused and an admin opening the wrong one wastes a post. */}
        <div className="cs-note" style={{ marginTop: 24 }}>
          Posting actual listings instead? <strong>Social Promo</strong> builds a poster from the
          live inventory, where every rent and distance is printed from the listing row.
        </div>
      </div>
    </>
  )
}
