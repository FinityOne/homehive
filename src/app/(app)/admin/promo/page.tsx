'use client'

/**
 * /admin/promo — images and captions, ready to paste into an ASU Facebook
 * group.
 *
 * Two modes, because an admin posts for two different reasons:
 *
 *  • **Roundup** — several openings on one image, posted on a cadence, with
 *    HomeHive as the subject. The original page.
 *  • **Spotlight** — one listing, one landlord, with HomeHive vouching for
 *    it. This is the one that does a landlord a favour: it carries a verified
 *    badge, says whether the listing is featured, and exports at a resolution
 *    that still looks sharp after Facebook re-encodes it.
 *
 * The page itself only fetches the inventory and holds the shared stylesheet
 * — both studios read the same ranked list, so switching modes does not
 * re-query, and the two can never disagree about what is live.
 *
 * Everything either mode says about a listing comes from that listing's row
 * (see src/lib/promoPoster.ts and src/lib/promoSpotlight.ts), and every link
 * carries `utm_source=facebook`, so /admin/marketing can tell this admin
 * whether the posting is actually working.
 */

import { useEffect, useState } from 'react'
import type { RankedListing } from '@/lib/promoPoster'
import type { SpotlightListing } from '@/lib/promoSpotlight'
import RoundupStudio from './RoundupStudio'
import SpotlightStudio from './SpotlightStudio'

type Mode = 'spotlight' | 'roundup'

export default function AdminPromoPage() {
  const [ranked, setRanked] = useState<RankedListing<SpotlightListing>[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('spotlight')

  useEffect(() => { document.title = 'Social Promo — Admin | HomeHive' }, [])

  useEffect(() => {
    let live = true
    fetch('/api/admin/promo')
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
        return r.json() as Promise<{ listings: RankedListing<SpotlightListing>[] }>
      })
      .then(d => {
        if (!live) return
        setRanked(d.listings)
        setLoading(false)
      })
      .catch(e => { if (live) { setError(String(e.message ?? e)); setLoading(false) } })
    return () => { live = false }
  }, [])

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,600;1,600&family=DM+Sans:wght@400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        .pr-body { max-width: 1200px; margin: 0 auto; padding: 28px 24px 80px; font-family: 'DM Sans', sans-serif; }
        .pr-grid { display: grid; grid-template-columns: 1fr 420px; gap: 20px; align-items: start; }
        .pr-card { background: #fff; border: 1px solid #e8e4db; border-radius: 12px; padding: 18px 20px; }
        .pr-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 2px; }
        .pr-sub { font-size: 12px; color: #9b9b9b; margin-bottom: 14px; line-height: 1.5; }
        .pr-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .pr-btn { height: 38px; padding: 0 16px; border-radius: 8px; border: 1.5px solid #e8e4db; background: #fff; color: #1a1a1a; font-family: 'DM Sans', sans-serif; font-size: 13px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .pr-btn:hover { border-color: #9b9b9b; }
        .pr-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: #8c1d40; color: #fff; }
        .pr-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .pr-sel { height: 38px; border: 1.5px solid #e8e4db; border-radius: 8px; padding: 0 10px; font-family: 'DM Sans', sans-serif; font-size: 13px; background: #fff; color: #1a1a1a; cursor: pointer; }
        .pr-input { width: 100%; height: 38px; border: 1.5px solid #e8e4db; border-radius: 8px; padding: 0 12px; font-family: 'DM Sans', sans-serif; font-size: 13px; color: #1a1a1a; }
        .pr-input:focus { outline: none; border-color: #8c1d40; }
        .pr-list { display: flex; flex-direction: column; gap: 8px; max-height: 420px; overflow-y: auto; }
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
        .pr-empty { padding: 30px; text-align: center; color: #9b9b9b; font-size: 13px; }
        .pr-tabs { display: inline-flex; gap: 4px; background: #f5f4f0; border-radius: 10px; padding: 4px; margin-bottom: 18px; }
        .pr-tab { height: 34px; padding: 0 16px; border: none; border-radius: 7px; background: transparent; font-family: 'DM Sans', sans-serif; font-size: 13px; font-weight: 600; color: #6b6b6b; cursor: pointer; }
        .pr-tab.on { background: #fff; color: #8c1d40; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
        .pr-tag { font-size: 10px; font-weight: 700; letter-spacing: 0.3px; border-radius: 5px; padding: 2px 6px; }
        .pr-tag.verified { background: #ecfdf5; color: #047857; }
        .pr-tag.featured { background: #fff6dc; color: #7a5b00; }
        .pr-tag.muted { background: #f5f4f0; color: #9b9b9b; }
        .pr-check { display: flex; gap: 9px; align-items: flex-start; font-size: 12px; }
        .pr-ok { color: #047857; font-weight: 700; }
        .pr-no { color: #9f1239; font-weight: 700; }
        .pr-check-label { font-weight: 600; color: #1a1a1a; }
        .pr-check-label.bad { color: #9f1239; }
        .pr-check-why { font-size: 11px; color: #9b9b9b; margin-top: 1px; line-height: 1.45; }
        .pr-check-inline { font-size: 12px; color: #6b6b6b; display: flex; align-items: center; gap: 6px; cursor: pointer; }
        @media (max-width: 980px) { .pr-grid { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .pr-body { padding: 20px 16px; } }
      `}</style>

      <div className="pr-body">
        <div style={{ marginBottom: 18 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Social Promo
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b' }}>
            Ready-to-post images + captions for ASU Facebook groups · every link tagged <code>utm_source=facebook</code>
          </p>
        </div>

        <div className="pr-tabs">
          <button
            className={`pr-tab${mode === 'spotlight' ? ' on' : ''}`}
            onClick={() => setMode('spotlight')}
          >
            ★ Spotlight one listing
          </button>
          <button
            className={`pr-tab${mode === 'roundup' ? ' on' : ''}`}
            onClick={() => setMode('roundup')}
          >
            Weekly roundup
          </button>
        </div>

        {error && <div className="pr-err">{error}</div>}

        {mode === 'spotlight'
          ? <SpotlightStudio ranked={ranked} loading={loading} onError={setError} />
          : <RoundupStudio ranked={ranked} loading={loading} onError={setError} />}
      </div>
    </>
  )
}
