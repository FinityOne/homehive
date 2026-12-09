'use client'

/**
 * /admin/growth/links — mint a tracked destination, then find out what it did.
 *
 * The page is two halves and the order is the argument: you make a link on the
 * left, and on the right every link we have ever made is listed with what it
 * actually earned. Reach work on this platform has been unaccountable — a flyer
 * run, a partner newsletter and an Instagram bio link all arrive as
 * `(direct)` on /admin/marketing — and the fix is not a dashboard, it is that
 * nothing leaves the building untagged.
 *
 * What an admin takes away from here is the short link and its QR code. Both
 * resolve through `/g/<code>`, which adds the UTM parameters server-side, so
 * what goes on paper stays short and stays correctable after it is printed.
 */

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import QrCode from '@/components/growth/QrCode'
import { DESTINATIONS, type Channel } from '@/lib/growthLinks'

type Listing = { id: string; slug: string; name: string }

type Campaign = {
  id: string
  created_at: string
  label: string
  channel: string
  destination: string
  path: string
  property_id: string | null
  utm_source: string
  utm_medium: string
  utm_campaign: string
  utm_content: string | null
  short_code: string
  notes: string | null
  is_archived: boolean
  shortUrl: string
  targetUrl: string
  performance: { views: number; visitors: number; leads: number; lastTouch: string | null }
}

function timeAgo(iso: string | null) {
  if (!iso) return 'never'
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export default function GrowthLinksPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [site, setSite] = useState('')
  const [channels, setChannels] = useState<Channel[]>([])
  const [listings, setListings] = useState<Listing[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [days, setDays] = useState<30 | 90 | 365>(90)
  const [showArchived, setShowArchived] = useState(false)

  // The form
  const [label, setLabel] = useState('')
  const [channel, setChannel] = useState('flyer')
  const [destination, setDestination] = useState('listing')
  const [propertyId, setPropertyId] = useState('')
  const [content, setContent] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const [selected, setSelected] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => { document.title = 'Links & QR — Admin | HomeHive' }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) router.push('/login')
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const load = (window: number) => {
    setLoading(true)
    fetch(`/api/admin/growth/campaigns?days=${window}`)
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
        return r.json()
      })
      .then(d => {
        setSite(d.site)
        setChannels(d.channels)
        setListings(d.listings)
        setCampaigns(d.campaigns)
        setError(null)
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load(days) }, [days])

  const needsListing = useMemo(
    () => DESTINATIONS.find(d => d.id === destination)?.needsListing ?? false,
    [destination],
  )

  const create = async () => {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/growth/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label, channel, destination,
          propertyId: needsListing ? propertyId || null : null,
          content: content || null,
          notes: notes || null,
        }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'Could not create that link')
      setLabel(''); setContent(''); setNotes('')
      setSelected(body.campaign.id)
      load(days)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create that link')
    } finally {
      setSaving(false)
    }
  }

  const patch = async (id: string, body: Record<string, unknown>) => {
    const res = await fetch('/api/admin/growth/campaigns', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...body }),
    })
    if (!res.ok) {
      const b = await res.json().catch(() => ({}))
      setError(b.error ?? 'Could not update that link')
      return
    }
    load(days)
  }

  const copy = (text: string, key: string) => {
    void navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(c => (c === key ? null : c)), 1600)
  }

  const visible = campaigns.filter(c => showArchived || !c.is_archived)
  const chosen = visible.find(c => c.id === selected) ?? visible[0] ?? null
  const totals = visible.reduce(
    (a, c) => ({
      views: a.views + c.performance.views,
      visitors: a.visitors + c.performance.visitors,
      leads: a.leads + c.performance.leads,
    }),
    { views: 0, visitors: 0, leads: 0 },
  )

  return (
    <>
      <style>{`
        .gl-body { padding: 28px 28px 60px; max-width: 1400px; }
        .gl-grid { display: grid; grid-template-columns: 380px 1fr; gap: 18px; align-items: start; }
        .gl-card { background: #fff; border: 1.5px solid #e8e4db; border-radius: 13px; padding: 18px; }
        .gl-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 3px; }
        .gl-sub { font-size: 11.5px; color: #9b9b9b; line-height: 1.55; margin-bottom: 14px; }
        .gl-lab { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #9b9b9b; margin: 13px 0 5px; }
        .gl-in, .gl-sel { width: 100%; border: 1.5px solid #e8e4db; border-radius: 9px; padding: 9px 11px; font-size: 13px; color: #1a1a1a; background: #fff; font-family: inherit; }
        .gl-in:focus, .gl-sel:focus { outline: none; border-color: #8C1D40; }
        .gl-btn { border: 1.5px solid #e8e4db; background: #fff; border-radius: 9px; padding: 8px 14px; font-size: 12.5px; font-weight: 700; color: #1a1a1a; cursor: pointer; font-family: inherit; }
        .gl-btn:hover { border-color: #8C1D40; color: #8C1D40; }
        .gl-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: transparent; color: #fff; }
        .gl-btn.primary:disabled { opacity: 0.5; cursor: not-allowed; }
        .gl-btn.tiny { padding: 5px 9px; font-size: 11px; }
        .gl-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .gl-tabs { display: flex; gap: 6px; margin-bottom: 14px; }
        .gl-tab { border: 1.5px solid #e8e4db; background: #fff; border-radius: 999px; padding: 6px 13px; font-size: 12px; font-weight: 700; color: #6b6b6b; cursor: pointer; font-family: inherit; }
        .gl-tab.on { background: #1a1a1a; border-color: #1a1a1a; color: #fff; }
        .gl-tbl { width: 100%; border-collapse: collapse; }
        .gl-tbl th { text-align: left; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #9b9b9b; padding: 0 10px 8px; border-bottom: 1.5px solid #e8e4db; white-space: nowrap; }
        .gl-tbl td { padding: 11px 10px; border-bottom: 1px solid #f1ede6; font-size: 13px; color: #1a1a1a; vertical-align: top; }
        .gl-tbl tr.sel td { background: #fdf6f8; }
        .gl-tbl tr:hover td { background: #faf9f6; cursor: pointer; }
        .gl-code { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
        .gl-pill { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: #f1ede6; color: #6b6b6b; }
        .gl-num { font-size: 15px; font-weight: 800; letter-spacing: -0.3px; }
        .gl-stat { background: #faf9f6; border: 1px solid #e8e4db; border-radius: 10px; padding: 11px 13px; flex: 1; min-width: 92px; }
        .gl-stat .n { font-size: 20px; font-weight: 800; letter-spacing: -0.5px; color: #1a1a1a; }
        .gl-stat .l { font-size: 10.5px; color: #9b9b9b; margin-top: 2px; }
        .gl-err { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
        .gl-empty { padding: 34px; text-align: center; color: #9b9b9b; font-size: 13px; line-height: 1.6; }
        @media (max-width: 1080px) { .gl-grid { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .gl-body { padding: 20px 16px 50px; } }
      `}</style>

      <div className="gl-body">
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Links &amp; QR
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b', lineHeight: 1.6, maxWidth: 760 }}>
            A tracked destination per channel, with a short link and a QR code for the printed ones.
            The tags live on the campaign, not the paper — so a flyer stays correctable after it is pinned up,
            and <span className="gl-code">/admin/marketing</span> can finally tell you which channel earned what.
          </p>
        </div>

        {error && <div className="gl-err">{error}</div>}

        <div className="gl-grid">
          {/* ── LEFT: mint one ─────────────────────────────────────────────── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="gl-card">
              <div className="gl-h2">New tracked link</div>
              <div className="gl-sub">
                The channel decides the <span className="gl-code">utm_source</span> and
                <span className="gl-code"> utm_medium</span> — those are what the dashboard groups by,
                so they are not free text. You name the run.
              </div>

              <label className="gl-lab" htmlFor="gl-label">What is this run</label>
              <input
                id="gl-label" className="gl-in" value={label} maxLength={80}
                placeholder="MU board, spring push"
                onChange={e => setLabel(e.target.value)}
              />

              <label className="gl-lab" htmlFor="gl-channel">Channel</label>
              <select id="gl-channel" className="gl-sel" value={channel} onChange={e => setChannel(e.target.value)}>
                {channels.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 5, lineHeight: 1.5 }}>
                {channels.find(c => c.id === channel)?.blurb}
              </div>

              <label className="gl-lab" htmlFor="gl-dest">Where it goes</label>
              <select id="gl-dest" className="gl-sel" value={destination} onChange={e => setDestination(e.target.value)}>
                {DESTINATIONS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
              <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 5, lineHeight: 1.5 }}>
                {DESTINATIONS.find(d => d.id === destination)?.blurb}
              </div>

              {needsListing && (
                <>
                  <label className="gl-lab" htmlFor="gl-listing">Listing</label>
                  <select id="gl-listing" className="gl-sel" value={propertyId} onChange={e => setPropertyId(e.target.value)}>
                    <option value="">Choose a listing…</option>
                    {listings.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                  <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 5, lineHeight: 1.5 }}>
                    Only listings a student can actually open are here — a tracked link to a rented
                    or off-market listing is a printed dead end.
                  </div>
                </>
              )}

              <label className="gl-lab" htmlFor="gl-content">Variant (optional)</label>
              <input
                id="gl-content" className="gl-in" value={content} maxLength={40}
                placeholder="tear-off, poster-a, bio-link"
                onChange={e => setContent(e.target.value)}
              />
              <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 5, lineHeight: 1.5 }}>
                Becomes <span className="gl-code">utm_content</span>. Use it to tell two versions of the
                same run apart.
              </div>

              <label className="gl-lab" htmlFor="gl-notes">Note to yourself (optional)</label>
              <input
                id="gl-notes" className="gl-in" value={notes} maxLength={200}
                placeholder="40 printed, pinned Tue — MU, Hayden, Palo Verde"
                onChange={e => setNotes(e.target.value)}
              />

              <div className="gl-row" style={{ marginTop: 16 }}>
                <button
                  className="gl-btn primary"
                  disabled={saving || !label.trim() || (needsListing && !propertyId)}
                  onClick={create}
                >
                  {saving ? 'Creating…' : 'Create tracked link'}
                </button>
              </div>
            </div>

            {chosen && (
              <div className="gl-card">
                <div className="gl-h2">{chosen.label}</div>
                <div className="gl-sub">
                  {chosen.is_archived ? 'Archived — still resolves, because the tag is on paper somewhere.' : 'Print or paste either of these.'}
                </div>

                <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <QrCode text={chosen.shortUrl} size={150} title={`QR code for ${chosen.label}`} />
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div className="gl-lab" style={{ marginTop: 0 }}>Short link</div>
                    <div className="gl-code" style={{ fontWeight: 700, fontSize: 14, marginBottom: 7, wordBreak: 'break-all' }}>
                      {chosen.shortUrl}
                    </div>
                    <div className="gl-row">
                      <button className="gl-btn tiny" onClick={() => copy(chosen.shortUrl, 'short')}>
                        {copied === 'short' ? 'Copied' : 'Copy short link'}
                      </button>
                      <button className="gl-btn tiny" onClick={() => copy(chosen.targetUrl, 'full')}>
                        {copied === 'full' ? 'Copied' : 'Copy tagged URL'}
                      </button>
                    </div>
                    <div className="gl-lab">Resolves to</div>
                    <div className="gl-code" style={{ fontSize: 11, color: '#6b6b6b', wordBreak: 'break-all', lineHeight: 1.5 }}>
                      {chosen.targetUrl}
                    </div>
                  </div>
                </div>

                <div className="gl-row" style={{ marginTop: 16, borderTop: '1px solid #f1ede6', paddingTop: 14 }}>
                  {/* Only the portfolio-wide destinations: re-pointing is for
                      when the flyered listing is gone, so sending the codes to
                      a *different* listing is rarely what anyone means, and
                      offering it would need a second listing picker here. */}
                  <select
                    className="gl-sel" style={{ width: 'auto', flex: 1, minWidth: 180 }}
                    value=""
                    onChange={e => { if (e.target.value) void patch(chosen.id, { destination: e.target.value }) }}
                  >
                    <option value="">Re-point these codes…</option>
                    {DESTINATIONS.filter(d => !d.needsListing && d.id !== chosen.destination).map(d => (
                      <option key={d.id} value={d.id}>to {d.label}</option>
                    ))}
                  </select>
                  <button className="gl-btn tiny" onClick={() => patch(chosen.id, { archived: !chosen.is_archived })}>
                    {chosen.is_archived ? 'Un-archive' : 'Archive'}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 9, lineHeight: 1.55 }}>
                  Re-pointing keeps the UTM tag, so everything this run has already earned stays attributed
                  to it — and the codes already on walls start landing somewhere useful.
                </div>
              </div>
            )}
          </div>

          {/* ── RIGHT: what they did ───────────────────────────────────────── */}
          <div className="gl-card">
            <div className="gl-row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <div className="gl-h2">Every link we have made</div>
                <div className="gl-sub" style={{ marginBottom: 0 }}>
                  Views and leads carrying each campaign tag, last {days} days.
                </div>
              </div>
              <div className="gl-tabs" style={{ marginBottom: 0 }}>
                {([30, 90, 365] as const).map(d => (
                  <button key={d} className={`gl-tab${days === d ? ' on' : ''}`} onClick={() => setDays(d)}>
                    {d === 365 ? '1y' : `${d}d`}
                  </button>
                ))}
              </div>
            </div>

            <div className="gl-row" style={{ marginBottom: 16 }}>
              <div className="gl-stat"><div className="n">{visible.length}</div><div className="l">Tracked links</div></div>
              <div className="gl-stat"><div className="n">{totals.views}</div><div className="l">Tagged views</div></div>
              <div className="gl-stat"><div className="n">{totals.visitors}</div><div className="l">Unique visitors</div></div>
              <div className="gl-stat"><div className="n">{totals.leads}</div><div className="l">Leads</div></div>
            </div>

            {loading ? (
              <div className="gl-empty">Loading…</div>
            ) : visible.length === 0 ? (
              <div className="gl-empty">
                Nothing tracked yet.<br />
                Make the first one on the left — then anything that goes out carries a tag,
                and this table stops being empty for the right reason.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="gl-tbl">
                  <thead>
                    <tr>
                      <th>Run</th>
                      <th>Channel</th>
                      <th>Short code</th>
                      <th style={{ textAlign: 'right' }}>Views</th>
                      <th style={{ textAlign: 'right' }}>Visitors</th>
                      <th style={{ textAlign: 'right' }}>Leads</th>
                      <th>Last touch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(c => (
                      <tr
                        key={c.id}
                        className={chosen?.id === c.id ? 'sel' : ''}
                        onClick={() => setSelected(c.id)}
                      >
                        <td>
                          <div style={{ fontWeight: 700 }}>{c.label}</div>
                          <div className="gl-code" style={{ fontSize: 10.5, color: '#9b9b9b', marginTop: 2 }}>
                            {c.utm_campaign}
                          </div>
                          {c.is_archived && <span className="gl-pill" style={{ marginTop: 4 }}>Archived</span>}
                        </td>
                        <td>
                          <div style={{ fontSize: 12 }}>{c.channel.replace(/_/g, ' ')}</div>
                          <div style={{ fontSize: 10.5, color: '#9b9b9b' }}>{c.utm_source} · {c.utm_medium}</div>
                        </td>
                        <td className="gl-code">{c.short_code}</td>
                        <td style={{ textAlign: 'right' }} className="gl-num">{c.performance.views}</td>
                        <td style={{ textAlign: 'right' }} className="gl-num">{c.performance.visitors}</td>
                        <td style={{ textAlign: 'right' }} className="gl-num">{c.performance.leads}</td>
                        <td style={{ fontSize: 12, color: c.performance.lastTouch ? '#6b6b6b' : '#c44' }}>
                          {timeAgo(c.performance.lastTouch)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="gl-row" style={{ marginTop: 14 }}>
              <label style={{ fontSize: 12, color: '#6b6b6b', display: 'flex', gap: 7, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
                Show archived runs
              </label>
            </div>
            <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 10, lineHeight: 1.6 }}>
              A run showing <strong>never</strong> under last touch is the most useful row here: it was
              printed or posted and nobody arrived. That is a channel problem, not a listing problem.
              {site && <> Short links resolve through <span className="gl-code">{site}/g/…</span>.</>}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
