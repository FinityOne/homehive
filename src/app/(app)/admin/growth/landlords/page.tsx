'use client'

/**
 * /admin/growth/landlords — who on this platform is being reached, and who is
 * sitting in silence.
 *
 * The row that matters is the first one: a landlord with a live listing that
 * has never been distributed anywhere. That is the state nothing else in the
 * product can show, and the one that ends in a cancelled plan and a landlord
 * who concludes the platform does not work — when in fact nobody ever put their
 * building in front of a student.
 *
 * Two actions per row, in the order they should be reached for:
 *
 *   • **Print or post it ourselves** — straight through to the materials page
 *     with that listing selected.
 *   • **Send them the share kit** — their own short links and the words to put
 *     around them, because a landlord's own network reaches people we cannot.
 *     Previewed before it sends, every time: this is mail to a paying customer,
 *     and a one-month cooldown and an opt-out stand behind it.
 */

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

type Row = {
  landlordId: string
  name: string
  email: string | null
  planActive: boolean
  liveListings: number
  undistributed: number
  undistributedNames: string[]
  channels: string[]
  campaigns: number
  daysSinceLastPush: number | null
  isStale: boolean
  views: number
  visitors: number
  leads: number
  daysSinceShareKit: number | null
  canSendShareKit: boolean
  headline: string
  priority: number
}

type Preview = {
  canSend: boolean
  reason: string | null
  email?: string
  subject?: string
  html?: string
  listings?: Array<{ name: string; shortUrl: string; facts: string[]; views: number; leads: number }>
  daysSinceLastSend?: number | null
}

export default function GrowthLandlordsPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [board, setBoard] = useState<Row[]>([])
  const [days, setDays] = useState<30 | 90>(90)
  const [filter, setFilter] = useState<'all' | 'gaps' | 'stale'>('all')

  const [open, setOpen] = useState<Row | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [sending, setSending] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  useEffect(() => { document.title = 'Landlord Reach — Admin | HomeHive' }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) router.push('/login')
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const load = (window: number) => {
    setLoading(true)
    fetch(`/api/admin/growth/landlords?days=${window}`)
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
        return r.json()
      })
      .then(d => { setBoard(d.board); setError(null) })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load(days) }, [days])

  const openKit = (row: Row) => {
    setOpen(row)
    setPreview(null)
    setPreviewing(true)
    fetch(`/api/admin/growth/share-kit?landlordId=${row.landlordId}`)
      .then(async r => {
        const b = await r.json()
        if (!r.ok) throw new Error(b.error ?? `HTTP ${r.status}`)
        return b as Preview
      })
      .then(setPreview)
      .catch(e => setPreview({ canSend: false, reason: e.message }))
      .finally(() => setPreviewing(false))
  }

  const send = async () => {
    if (!open) return
    setSending(true)
    try {
      const res = await fetch('/api/admin/growth/share-kit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ landlordId: open.landlordId }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'Could not send')
      setSentTo(body.to)
      setOpen(null)
      load(days)
    } catch (e) {
      setPreview(p => ({ ...(p ?? { canSend: false, reason: null }), canSend: false, reason: e instanceof Error ? e.message : 'Could not send' }))
    } finally {
      setSending(false)
    }
  }

  const rows = board.filter(r =>
    filter === 'all' ? true : filter === 'gaps' ? r.undistributed > 0 : r.isStale,
  )
  const gaps = board.filter(r => r.undistributed > 0)
  const undistributedListings = gaps.reduce((a, r) => a + r.undistributed, 0)

  return (
    <>
      <style>{`
        .lr-body { padding: 28px 28px 60px; max-width: 1400px; }
        .lr-card { background: #fff; border: 1.5px solid #e8e4db; border-radius: 13px; padding: 18px; }
        .lr-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 3px; }
        .lr-sub { font-size: 11.5px; color: #9b9b9b; line-height: 1.55; }
        .lr-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .lr-btn { border: 1.5px solid #e8e4db; background: #fff; border-radius: 9px; padding: 7px 13px; font-size: 12px; font-weight: 700; color: #1a1a1a; cursor: pointer; font-family: inherit; }
        .lr-btn:hover { border-color: #8C1D40; color: #8C1D40; }
        .lr-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: transparent; color: #fff; }
        .lr-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .lr-tab { border: 1.5px solid #e8e4db; background: #fff; border-radius: 999px; padding: 6px 13px; font-size: 12px; font-weight: 700; color: #6b6b6b; cursor: pointer; font-family: inherit; }
        .lr-tab.on { background: #1a1a1a; border-color: #1a1a1a; color: #fff; }
        .lr-stat { background: #faf9f6; border: 1px solid #e8e4db; border-radius: 10px; padding: 12px 14px; flex: 1; min-width: 110px; }
        .lr-stat .n { font-size: 22px; font-weight: 800; letter-spacing: -0.6px; color: #1a1a1a; }
        .lr-stat .l { font-size: 10.5px; color: #9b9b9b; margin-top: 2px; line-height: 1.4; }
        .lr-item { border: 1.5px solid #e8e4db; border-radius: 12px; padding: 15px 16px; margin-bottom: 10px; }
        .lr-item.gap { border-color: #fecdd3; background: #fffafb; }
        .lr-item.stale { border-color: #fde68a; background: #fffdf5; }
        .lr-name { font-size: 14.5px; font-weight: 700; color: #1a1a1a; }
        .lr-head { font-size: 12.5px; line-height: 1.55; color: #3a3a3a; margin-top: 3px; }
        .lr-meta { font-size: 11px; color: #9b9b9b; margin-top: 7px; line-height: 1.5; }
        .lr-pill { display: inline-block; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; margin-right: 5px; text-transform: uppercase; letter-spacing: 0.4px; }
        .lr-pill.gap { background: #fff1f2; color: #9f1239; }
        .lr-pill.stale { background: #fffbeb; color: #92400e; }
        .lr-pill.ok { background: #f0fdf4; color: #166534; }
        .lr-pill.none { background: #f1ede6; color: #6b6b6b; }
        .lr-err { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
        .lr-ok { background: #f0fdf4; border: 1.5px solid #bbf7d0; color: #166534; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
        .lr-modal { position: fixed; inset: 0; background: rgba(26,26,26,0.45); display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 100; }
        .lr-sheet { background: #fff; border-radius: 14px; max-width: 680px; width: 100%; max-height: 88vh; overflow-y: auto; padding: 22px; }
        .lr-code { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
        .lr-frame { width: 100%; height: 420px; border: 1.5px solid #e8e4db; border-radius: 10px; background: #f8f9fa; }
        @media (max-width: 600px) { .lr-body { padding: 20px 16px 50px; } }
      `}</style>

      <div className="lr-body">
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Landlord Reach
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b', lineHeight: 1.6, maxWidth: 800 }}>
            What has actually been done for each landlord&apos;s listings, worst first. Only listings a
            student can open count as a gap — a rented house nobody flyered is not a problem.
          </p>
        </div>

        {error && <div className="lr-err">{error}</div>}
        {sentTo && <div className="lr-ok">Share kit sent to {sentTo}.</div>}

        <div className="lr-row" style={{ marginBottom: 16 }}>
          <div className="lr-stat">
            <div className="n">{board.length}</div>
            <div className="l">Landlords with listings</div>
          </div>
          <div className="lr-stat">
            <div className="n" style={{ color: gaps.length ? '#9f1239' : '#1a1a1a' }}>{gaps.length}</div>
            <div className="l">Have a listing nobody has distributed</div>
          </div>
          <div className="lr-stat">
            <div className="n" style={{ color: undistributedListings ? '#9f1239' : '#1a1a1a' }}>{undistributedListings}</div>
            <div className="l">Live listings never distributed</div>
          </div>
          <div className="lr-stat">
            <div className="n">{board.filter(r => r.isStale).length}</div>
            <div className="l">Gone quiet for over a month</div>
          </div>
        </div>

        <div className="lr-card">
          <div className="lr-row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <div className="lr-h2">The board</div>
              <div className="lr-sub">Traffic and leads over the last {days} days.</div>
            </div>
            <div className="lr-row">
              {([['all', 'Everyone'], ['gaps', 'Gaps only'], ['stale', 'Gone quiet']] as const).map(([k, l]) => (
                <button key={k} className={`lr-tab${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
              ))}
              {([30, 90] as const).map(d => (
                <button key={d} className={`lr-tab${days === d ? ' on' : ''}`} onClick={() => setDays(d)}>{d}d</button>
              ))}
            </div>
          </div>

          {loading ? (
            <div style={{ padding: 34, textAlign: 'center', color: '#9b9b9b', fontSize: 13 }}>Loading…</div>
          ) : rows.length === 0 ? (
            <div style={{ padding: 34, textAlign: 'center', color: '#9b9b9b', fontSize: 13, lineHeight: 1.6 }}>
              {filter === 'all'
                ? 'No landlord owns a listing yet.'
                : filter === 'gaps'
                  ? 'Every live listing on the platform has been distributed at least once.'
                  : 'Nobody has gone quiet for over a month.'}
            </div>
          ) : (
            rows.map(r => (
              <div key={r.landlordId} className={`lr-item${r.undistributed > 0 ? ' gap' : r.isStale ? ' stale' : ''}`}>
                <div className="lr-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <div className="lr-row" style={{ gap: 7 }}>
                      <span className="lr-name">{r.name}</span>
                      {r.undistributed > 0 && <span className="lr-pill gap">Gap</span>}
                      {r.isStale && <span className="lr-pill stale">Quiet</span>}
                      {r.liveListings === 0 && <span className="lr-pill none">Nothing live</span>}
                      {r.undistributed === 0 && r.liveListings > 0 && !r.isStale && <span className="lr-pill ok">Covered</span>}
                      {!r.planActive && <span className="lr-pill none">No plan</span>}
                    </div>
                    <div className="lr-head">{r.headline}</div>
                    <div className="lr-meta">
                      {r.liveListings} live · {r.campaigns} campaign{r.campaigns === 1 ? '' : 's'}
                      {r.channels.length > 0 && <> · {r.channels.map(c => c.replace(/_/g, ' ')).join(', ')}</>}
                      {' · '}{r.views} visit{r.views === 1 ? '' : 's'} · {r.leads} lead{r.leads === 1 ? '' : 's'}
                      {r.daysSinceShareKit !== null && <> · kit sent {r.daysSinceShareKit}d ago</>}
                      {r.email && <> · <span className="lr-code">{r.email}</span></>}
                    </div>
                  </div>
                  <div className="lr-row" style={{ justifyContent: 'flex-end' }}>
                    <button
                      className="lr-btn"
                      onClick={() => router.push('/admin/growth/materials')}
                      title="Print a flyer for this landlord's listing"
                    >
                      Print for them
                    </button>
                    <button
                      className="lr-btn primary"
                      disabled={!r.canSendShareKit}
                      title={
                        !r.email ? 'No email address on file'
                          : r.liveListings === 0 ? 'Nothing live to share'
                            : !r.canSendShareKit ? `A kit went out ${r.daysSinceShareKit}d ago` : undefined
                      }
                      onClick={() => openKit(r)}
                    >
                      Send share kit
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}

          <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 14, lineHeight: 1.65, borderTop: '1px solid #f1ede6', paddingTop: 12 }}>
            A share kit is marketing mail to a paying customer, so it is previewed before it sends, carries a
            one-click unsubscribe, and will not go to the same landlord twice inside a month. Unsubscribing
            from kits never affects rent, lease or maintenance email.
          </div>
        </div>
      </div>

      {/* ── PREVIEW BEFORE SEND ──────────────────────────────────────────────
          Never a blind send. The admin reads the actual message — same code path
          that will deliver it — and the links in it are the ones the landlord
          will get. */}
      {open && (
        <div className="lr-modal" onClick={e => { if (e.target === e.currentTarget) setOpen(null) }}>
          <div className="lr-sheet">
            <div className="lr-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <div className="lr-h2" style={{ fontSize: 15 }}>Share kit → {open.name}</div>
              <button className="lr-btn" onClick={() => setOpen(null)}>Close</button>
            </div>
            <div className="lr-sub" style={{ marginBottom: 14 }}>
              {previewing ? 'Building the kit…' : preview?.email ? `To ${preview.email}` : 'Could not build the kit.'}
            </div>

            {preview?.reason && (
              <div className={preview.canSend ? 'lr-ok' : 'lr-err'}>{preview.reason}</div>
            )}

            {preview?.listings && preview.listings.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, color: '#9b9b9b', marginBottom: 6 }}>
                  Links in the kit
                </div>
                {preview.listings.map(l => (
                  <div key={l.shortUrl} style={{ fontSize: 12, marginBottom: 5, lineHeight: 1.5 }}>
                    <strong>{l.name}</strong> — <span className="lr-code">{l.shortUrl}</span>
                    <span style={{ color: '#9b9b9b' }}> · {l.views} visits, {l.leads} leads</span>
                  </div>
                ))}
              </div>
            )}

            {preview?.html && (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, color: '#9b9b9b', marginBottom: 6 }}>
                  Exactly what they will receive
                </div>
                <iframe
                  className="lr-frame"
                  title="Share kit preview"
                  // The template is ours, but it is still rendered sandboxed:
                  // an email preview has no business running script or
                  // navigating the admin away from this page.
                  sandbox=""
                  srcDoc={preview.html}
                />
                <div style={{ fontSize: 11.5, color: '#9b9b9b', margin: '8px 0 14px' }}>
                  Subject: {preview.subject}
                </div>
              </>
            )}

            <div className="lr-row" style={{ justifyContent: 'flex-end' }}>
              <button className="lr-btn" onClick={() => setOpen(null)}>Cancel</button>
              <button
                className="lr-btn primary"
                disabled={!preview?.canSend || sending || previewing}
                onClick={send}
              >
                {sending ? 'Sending…' : 'Send it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
