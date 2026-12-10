'use client'

/**
 * /landlord/promote/links — did any of that posting work?
 *
 * The share pack hands a landlord something to post. This page is the only
 * reason posting it is worth doing twice: without a tracked link every arrival
 * lands as "direct", so the group post that filled the house and the flyer
 * nobody scanned look identical, and next semester the landlord does both again
 * or neither.
 *
 * ── What it reports, and what it refuses to ──────────────────────────────────
 *
 *  • **Arrivals, never leads.** Leads are the paid product. This page is free,
 *    and quoting a lead count here would be both a leak and a tease. "How many
 *    people did that post send me" is the honest free answer and happens to be
 *    the question being asked.
 *  • **Whole-window uniques.** `visitors` is distinct sessions across the whole
 *    window, not a sum of per-day uniques — the same student opening the link
 *    on Monday and again on Thursday is one person who has seen it.
 *  • **No verdict off one visitor.** `promoteVerdict` will not name a best
 *    channel until there is enough to compare. A page that confidently crowns
 *    Instagram on the strength of a single arrival teaches a landlord to ignore
 *    everything else it says.
 */

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  channelTotals, promoteVerdict, LANDLORD_CHANNELS, type PromoteLink,
} from '@/lib/landlordPromote'

type Listing = { id: string; slug: string; name: string }
type Row = PromoteLink & { propertyId: string | null }

type Payload = {
  site: string
  days: number
  listings: Listing[]
  links: Row[]
  countsFailed: boolean
}

function timeAgo(iso: string | null) {
  if (!iso) return 'never'
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

const channelLabel = (id: string) =>
  LANDLORD_CHANNELS.find(c => c.id === id)?.label ?? id

export default function PromoteLinksPage() {
  const router = useRouter()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [days, setDays] = useState<30 | 90>(30)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => { document.title = 'Share links — Landlord | HomeHive' }, [])

  const load = async (window: number) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login?next=/landlord/promote/links'); return }
    const res = await fetch(`/api/landlord/promote?days=${window}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error || 'Could not load your share links.'); return }
    setError(null)
    setData(json as Payload)
  }

  useEffect(() => { void load(days) }, [days]) // eslint-disable-line react-hooks/exhaustive-deps

  const setArchived = async (id: string, archived: boolean) => {
    setBusy(id)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const res = await fetch('/api/landlord/promote', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ id, archived }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setError(json.error || 'Could not update that link.')
        return
      }
      setData(d => d && ({ ...d, links: d.links.map(l => (l.id === id ? { ...l, isArchived: archived } : l)) }))
    } finally {
      setBusy(null)
    }
  }

  const copy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(c => (c === key ? null : c)), 1600)
  }

  const live = useMemo(() => (data?.links ?? []).filter(l => !l.isArchived), [data])
  const shown = useMemo(
    () => (showArchived ? data?.links ?? [] : live).slice().sort((a, b) => b.visitors - a.visitors || b.views - a.views),
    [data, live, showArchived],
  )
  const totals = useMemo(() => channelTotals(live), [live])
  const verdict = useMemo(
    () => promoteVerdict({ links: data?.links ?? [], windowDays: days }),
    [data, days],
  )
  const listingName = (id: string | null) =>
    data?.listings.find(l => l.id === id)?.name ?? 'This listing'

  if (error && !data) {
    return (
      <div className="pl-body">
        <style>{CSS}</style>
        <h1 className="pl-h1">Share links</h1>
        <div className="pl-err">{error}</div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="pl-body">
        <style>{CSS}</style>
        <h1 className="pl-h1">Share links</h1>
        <div className="pl-empty">Counting arrivals…</div>
      </div>
    )
  }

  const archivedCount = data.links.length - live.length

  return (
    <div className="pl-body">
      <style>{CSS}</style>

      <div className="pl-head">
        <div>
          <h1 className="pl-h1">Share links</h1>
          <p className="pl-sub">
            One link per place you post, and how many people each one actually brought. Make them
            on <Link href="/landlord/promote" className="pl-ln">Promote</Link> — this page is where
            you find out which ones were worth the effort.
          </p>
        </div>
        <div className="pl-free">Free · no plan needed</div>
      </div>

      {error && <div className="pl-err">{error}</div>}
      {data.countsFailed && (
        <div className="pl-warn">
          Your links are all here, but the arrival counts could not be read just now. The numbers
          below will be low until that clears — nothing has been lost.
        </div>
      )}

      <div className="pl-filters">
        <div className="pl-seg">
          {([30, 90] as const).map(d => (
            <button key={d} className={`pl-segb${days === d ? ' on' : ''}`} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
        {archivedCount > 0 && (
          <button className="pl-toggle" onClick={() => setShowArchived(v => !v)}>
            {showArchived ? 'Hide' : 'Show'} {archivedCount} stopped
          </button>
        )}
      </div>

      <div className={`pl-verdict ${verdict.tone}`}>
        <div className="pl-vh">{verdict.headline}</div>
        <div className="pl-vd">{verdict.detail}</div>
      </div>

      {!data.links.length ? (
        <div className="pl-empty">
          <strong>No links yet.</strong>
          <div style={{ marginTop: 6 }}>
            Pick a listing and a channel on Promote and one gets made for you. It takes a few
            seconds and it is the difference between knowing which post worked and guessing.
          </div>
          <Link href="/landlord/promote" className="pl-btn primary" style={{ marginTop: 14, display: 'inline-block' }}>
            Make your first link
          </Link>
        </div>
      ) : (
        <>
          {totals.length > 1 && (
            <div className="pl-chan">
              <div className="pl-ct">By channel · last {data.days} days</div>
              <div className="pl-crows">
                {totals.map(t => {
                  const max = Math.max(1, ...totals.map(x => x.visitors))
                  return (
                    <div className="pl-crow" key={t.channel}>
                      <div className="pl-cname">{t.label}</div>
                      <div className="pl-cbar">
                        <div className="pl-cfill" style={{ width: `${(t.visitors / max) * 100}%` }} />
                      </div>
                      <div className="pl-cnum">
                        {t.visitors} <span className="pl-cmuted">
                          {t.visitors === 1 ? 'person' : 'people'}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="pl-cfoot">
                Counted as distinct visits over the whole window, not added up day by day. Someone
                who arrives through two different channels counts in both.
              </div>
            </div>
          )}

          <div className="pl-list">
            {shown.map(l => (
              <div className={`pl-link${l.isArchived ? ' off' : ''}`} key={l.id}>
                <div className="pl-ltop">
                  <div style={{ minWidth: 0 }}>
                    <div className="pl-lpills">
                      <span className="pl-pill">{channelLabel(l.channel)}</span>
                      {l.isArchived && <span className="pl-pill ghost">Stopped</span>}
                    </div>
                    <div className="pl-lname">{listingName(l.propertyId)}</div>
                    <div className="pl-lcode">{l.shortUrl}</div>
                  </div>
                  <div className="pl-lnums">
                    <div>
                      <div className="pl-n">{l.visitors}</div>
                      <div className="pl-nk">{l.visitors === 1 ? 'person' : 'people'}</div>
                    </div>
                    <div>
                      <div className="pl-n">{l.views}</div>
                      <div className="pl-nk">opens</div>
                    </div>
                    <div>
                      <div className="pl-n small">{timeAgo(l.lastTouch)}</div>
                      <div className="pl-nk">last one</div>
                    </div>
                  </div>
                </div>
                <div className="pl-lacts">
                  <button className="pl-btn tiny" onClick={() => copy(l.shortUrl, l.id)}>
                    {copied === l.id ? 'Copied' : 'Copy link'}
                  </button>
                  <a className="pl-btn tiny" href={l.shortUrl} target="_blank" rel="noreferrer">Open</a>
                  <button
                    className="pl-btn tiny flat"
                    disabled={busy === l.id}
                    onClick={() => setArchived(l.id, !l.isArchived)}
                  >
                    {l.isArchived ? 'Start using again' : 'Stop using'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <p className="pl-foot">
            A stopped link keeps working. Anything you printed is on a wall somewhere for good, so
            the code never breaks — stopping it only means you have finished posting it, and the
            arrivals it still brings stay counted against it.
          </p>
        </>
      )}
    </div>
  )
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&display=swap');

  .pl-body { max-width: 900px; margin: 0 auto; padding: 28px 20px 90px; font-family: 'DM Sans', sans-serif; }
  .pl-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
  .pl-h1 { font-size: 24px; font-weight: 700; color: #0f172a; letter-spacing: -0.4px; }
  .pl-sub { font-size: 13px; color: #64748b; margin-top: 5px; max-width: 600px; line-height: 1.6; }
  .pl-ln { color: #0f7a43; font-weight: 600; text-decoration: none; }
  .pl-ln:hover { text-decoration: underline; }
  .pl-free { flex-shrink: 0; background: #ecfdf5; border: 1.5px solid #a7f3d0; color: #065f46; border-radius: 20px; padding: 6px 14px; font-size: 11.5px; font-weight: 700; }

  .pl-filters { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
  .pl-seg { display: inline-flex; background: #f1f5f9; border-radius: 9px; padding: 3px; }
  .pl-segb { background: none; border: none; border-radius: 7px; padding: 6px 14px; font-size: 12.5px; font-weight: 600; color: #64748b; cursor: pointer; font-family: inherit; }
  .pl-segb.on { background: #fff; color: #0f172a; box-shadow: 0 1px 3px rgba(15,23,42,0.08); }
  .pl-toggle { background: none; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 6px 12px; font-family: inherit; font-size: 12px; font-weight: 600; color: #64748b; cursor: pointer; }

  .pl-verdict { border: 1.5px solid #e2e8f0; border-left-width: 4px; border-radius: 12px; padding: 14px 17px; margin-bottom: 16px; background: #fff; }
  .pl-verdict.read { border-left-color: #10b981; background: #f0fdf4; }
  .pl-verdict.early { border-left-color: #94a3b8; background: #f8fafc; }
  .pl-verdict.empty { border-left-color: #cbd5e1; background: #f8fafc; }
  .pl-vh { font-size: 15px; font-weight: 700; color: #0f172a; letter-spacing: -0.2px; }
  .pl-vd { font-size: 12.5px; color: #475569; line-height: 1.65; margin-top: 5px; max-width: 640px; }

  .pl-chan { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; margin-bottom: 16px; }
  .pl-ct { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #94a3b8; margin-bottom: 12px; }
  .pl-crows { display: flex; flex-direction: column; gap: 9px; }
  .pl-crow { display: grid; grid-template-columns: 150px 1fr 110px; gap: 12px; align-items: center; }
  .pl-cname { font-size: 12.5px; font-weight: 600; color: #0f172a; }
  .pl-cbar { background: #f1f5f9; border-radius: 6px; height: 10px; overflow: hidden; }
  .pl-cfill { background: #10b981; height: 100%; border-radius: 6px; min-width: 2px; }
  .pl-cnum { font-size: 13px; font-weight: 700; color: #0f172a; text-align: right; }
  .pl-cmuted { font-size: 11px; font-weight: 500; color: #94a3b8; }
  .pl-cfoot { font-size: 11px; color: #94a3b8; line-height: 1.55; margin-top: 12px; }

  .pl-list { display: flex; flex-direction: column; gap: 11px; }
  .pl-link { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 15px 17px; }
  .pl-link.off { background: #fbfcfd; border-style: dashed; }
  .pl-ltop { display: flex; gap: 16px; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; }
  .pl-lpills { display: flex; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
  .pl-pill { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 3px 9px; border-radius: 20px; background: #ecfdf5; color: #065f46; }
  .pl-pill.ghost { background: #f1f5f9; color: #64748b; }
  .pl-lname { font-size: 15px; font-weight: 700; color: #0f172a; letter-spacing: -0.2px; }
  .pl-lcode { font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; color: #64748b; margin-top: 3px; word-break: break-all; }
  .pl-lnums { display: flex; gap: 22px; flex-shrink: 0; }
  .pl-n { font-size: 19px; font-weight: 700; color: #0f172a; line-height: 1.1; }
  .pl-n.small { font-size: 13px; padding-top: 5px; }
  .pl-nk { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #94a3b8; margin-top: 3px; }
  .pl-lacts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }

  .pl-btn { border: 1.5px solid #e2e8f0; background: #fff; border-radius: 9px; padding: 8px 14px; font-size: 12.5px; font-weight: 700; color: #0f172a; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .pl-btn:hover { border-color: #cbd5e1; }
  .pl-btn.primary { background: #0f7a43; border-color: #0f7a43; color: #fff; }
  .pl-btn.tiny { padding: 5px 11px; font-size: 11.5px; }
  .pl-btn.flat { color: #94a3b8; border-style: dashed; }
  .pl-btn:disabled { opacity: 0.55; cursor: progress; }

  .pl-err { background: #fef2f2; border: 1.5px solid #fecaca; color: #991b1b; border-radius: 10px; padding: 11px 14px; font-size: 13px; margin-bottom: 14px; }
  .pl-warn { background: #fffbeb; border: 1.5px solid #fde68a; color: #92400e; border-radius: 10px; padding: 11px 14px; font-size: 12.5px; line-height: 1.6; margin-bottom: 14px; }
  .pl-empty { background: #fff; border: 1.5px dashed #cbd5e1; border-radius: 13px; padding: 26px 22px; font-size: 13.5px; color: #475569; line-height: 1.65; }
  .pl-foot { font-size: 11.5px; color: #94a3b8; line-height: 1.6; margin-top: 18px; max-width: 620px; }

  @media (max-width: 680px) {
    .pl-crow { grid-template-columns: 110px 1fr 80px; }
    .pl-lnums { gap: 16px; }
  }
`
