'use client'

// The admin visitors page.
//
// Everything numeric here is computed on the server (`src/lib/visitorAnalytics.ts`)
// over a real window of traffic, and the table arrives one page at a time. This
// file only draws.
//
// Two display rules worth keeping:
//
//   • A delta is shown only when the previous window had traffic to compare
//     against. "+100%" against a zero week is a number we made up.
//   • Unique visitors are counted across the whole window, so the chart's daily
//     visitor points deliberately do not sum to the headline figure. The
//     tooltip says "people that day" for exactly that reason.

import { useEffect, useState, useCallback, useRef, Fragment } from 'react'
import { supabase } from '@/lib/supabase'
import { useRouter } from 'next/navigation'

type Visit = {
  id: string
  created_at: string
  path: string | null
  property_slug: string | null
  referrer: string | null
  utm_source: string | null
  utm_campaign: string | null
}

type Visitor = {
  key: string
  email: string | null
  full_name: string | null
  identified_via: string | null
  ip: string | null
  ip_location: string | null
  device_type: string | null
  first_seen: string
  last_seen: string
  visit_count: number
  utm_source: string | null
  utm_campaign: string | null
  paths: string[]
  visits: Visit[]
  journeyTruncated?: boolean
}

type Metric = { value: number; prev: number; deltaPct: number | null }

type Day = {
  date: string
  label: string
  full: string
  hits: number
  visitors: number
  newVisitors: number
}

type Breakdown = { key: string; label: string; hits: number; visitors: number; pct: number }

type Analytics = {
  days: number
  series: Day[]
  hits: Metric
  visitors: Metric
  newVisitors: Metric
  identified: Metric
  returningVisitors: number
  pagesPerVisitor: number | null
  identifiedPct: number
  busiestDay: Day | null
  topPaths: Breakdown[]
  topSources: Breakdown[]
  devices: Breakdown[]
  topLocations: Breakdown[]
}

type Lifetime = {
  hits: number
  visitors: number
  identified: number
  firstHit: string | null
  truncated: boolean
}

type PageInfo = {
  page: number
  pageSize: number
  pageSizes: number[]
  total: number
  totalPages: number
  unfilteredTotal: number
}

const WINDOWS = [7, 30, 90] as const
type Window = (typeof WINDOWS)[number]

// Brand tokens. Hits wear the maroon the rest of the admin uses for its primary
// series; visitors wear the portal teal. The pair separates under deutan and
// tritan simulation, and the two series are shaped differently (filled area vs
// line with markers) so identity never rests on colour alone.
const INK = '#1a1a1a'
const MUTED = '#6b6b6b'
const FAINT = '#9b9b9b'
const LINE = '#ece9e2'
const HITS = '#8C1D40'
const VISITORS = '#146b7d'

function timeAgo(d: string) {
  const diff = Date.now() - new Date(d).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function fmt(d: string) {
  return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const n = (v: number) => v.toLocaleString('en-US')

const VIA_LABEL: Record<string, string> = {
  one_tap: '◈ Google One Tap',
  lead_form: '✎ Inquiry form',
  email_gate: '✉ Email alert',
  login: '↪ Logged in',
  known: '• Returning',
  unknown: '• Identified',
}

// ─── Hero figures ────────────────────────────────────────────────────────────

function DeltaChip({ metric, days }: { metric: Metric; days: number }) {
  if (metric.deltaPct === null) {
    return (
      <span style={{ fontSize: 12, color: FAINT }}>
        {metric.prev === 0 && metric.value > 0 ? `none in the previous ${days}d` : `no prior ${days}d to compare`}
      </span>
    )
  }
  const up = metric.deltaPct >= 0
  const pct = Math.abs(Math.round(metric.deltaPct * 100))
  const flat = pct === 0
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700,
        padding: '3px 8px', borderRadius: 999,
        background: flat ? '#f1efe9' : up ? '#e8f3ec' : '#fdeceb',
        color: flat ? MUTED : up ? '#166534' : '#b91c1c',
      }}
      title={`${n(metric.value)} this ${days}d vs ${n(metric.prev)} in the previous ${days}d`}
    >
      {flat ? '→' : up ? '↑' : '↓'} {pct}%
      <span style={{ fontWeight: 500, opacity: 0.8 }}>vs prev {days}d</span>
    </span>
  )
}

function StatTile({
  label, metric, days, accent, foot,
}: { label: string; metric: Metric; days: number; accent: string; foot: string }) {
  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 14, padding: '18px 20px', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: accent }} />
      <div style={{ fontSize: 11.5, fontWeight: 700, color: FAINT, textTransform: 'uppercase', letterSpacing: 0.7 }}>{label}</div>
      <div style={{ fontSize: 40, fontWeight: 800, color: INK, lineHeight: 1.1, margin: '6px 0 8px', fontVariantNumeric: 'tabular-nums' }}>
        {n(metric.value)}
      </div>
      <DeltaChip metric={metric} days={days} />
      <div style={{ fontSize: 12, color: MUTED, marginTop: 8 }}>{foot}</div>
    </div>
  )
}

// ─── Traffic chart ───────────────────────────────────────────────────────────

function TrafficChart({ series, days }: { series: Day[]; days: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const count = series.length
  const totalHits = series.reduce((s, d) => s + d.hits, 0)
  const maxV = Math.max(1, ...series.map(d => d.hits))
  const niceMax = maxV <= 4 ? maxV : Math.ceil(maxV / 4) * 4

  const W = 760, H = 230, padL = 34, padR = 14, padT = 16, padB = 28
  const innerW = W - padL - padR, innerH = H - padT - padB
  const x = (i: number) => padL + (count <= 1 ? innerW / 2 : (i / (count - 1)) * innerW)
  const y = (v: number) => padT + innerH - (v / niceMax) * innerH

  const pathFor = (pick: (d: Day) => number) =>
    series.map((d, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(pick(d)).toFixed(1)}`).join(' ')

  const hitsLine = pathFor(d => d.hits)
  const hitsArea = `${hitsLine} L ${x(count - 1).toFixed(1)} ${y(0).toFixed(1)} L ${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`
  const visitorsLine = pathFor(d => d.visitors)
  const grid = [0, niceMax / 2, niceMax]
  const labelEvery = days <= 7 ? 1 : days <= 30 ? 5 : 15

  const onMove = (e: React.MouseEvent) => {
    const box = boxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    const rel = ((e.clientX - rect.left) / rect.width) * W
    const frac = (rel - padL) / innerW
    setHover(Math.max(0, Math.min(count - 1, Math.round(frac * (count - 1)))))
  }

  const hd = hover === null ? null : series[hover]

  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 14, padding: '18px 20px 12px', marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: INK }}>Traffic over time</div>
          <div style={{ fontSize: 13, color: MUTED, marginTop: 2 }}>
            {n(totalHits)} page view{totalHits === 1 ? '' : 's'} across the last {days} days, by day (Phoenix time)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 14, fontSize: 12, color: MUTED, paddingTop: 4 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 11, height: 11, borderRadius: 3, background: HITS, opacity: 0.85 }} /> Page views
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 14, height: 3, borderRadius: 2, background: VISITORS }} /> Unique visitors
          </span>
        </div>
      </div>

      <div ref={boxRef} style={{ position: 'relative' }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img"
          aria-label={`Page views and unique visitors per day over the last ${days} days`}>
          <defs>
            <linearGradient id="visitHitsFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={HITS} stopOpacity="0.20" />
              <stop offset="100%" stopColor={HITS} stopOpacity="0" />
            </linearGradient>
          </defs>

          {grid.map((v, i) => (
            <g key={i}>
              <line x1={padL} y1={y(v)} x2={W - padR} y2={y(v)} stroke="#f2efe9" strokeWidth="1" />
              <text x={padL - 7} y={y(v) + 3} textAnchor="end" fontSize="9.5" fill="#c9c4b9">{Math.round(v)}</text>
            </g>
          ))}

          <path d={hitsArea} fill="url(#visitHitsFill)" />
          <path d={hitsLine} fill="none" stroke={HITS} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <path d={visitorsLine} fill="none" stroke={VISITORS} strokeWidth="2" strokeDasharray="5 3" strokeLinejoin="round" strokeLinecap="round" />

          {hover !== null && (
            <g>
              <line x1={x(hover)} y1={padT} x2={x(hover)} y2={padT + innerH} stroke="#d9d5cc" strokeWidth="1" />
              <circle cx={x(hover)} cy={y(series[hover].hits)} r="4.5" fill={HITS} stroke="#fff" strokeWidth="2" />
              <circle cx={x(hover)} cy={y(series[hover].visitors)} r="4.5" fill={VISITORS} stroke="#fff" strokeWidth="2" />
            </g>
          )}

          {series.map((d, i) => (
            i % labelEvery === 0 || i === count - 1 ? (
              <text key={d.date} x={x(i)} y={H - 8} textAnchor="middle" fontSize="9.5" fill={FAINT}>{d.label}</text>
            ) : null
          ))}
        </svg>

        {hd && (
          <div
            style={{
              position: 'absolute', top: 6, pointerEvents: 'none',
              left: `${(x(hover!) / W) * 100}%`,
              transform: hover! > count / 2 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)',
              background: '#fff', border: `1px solid ${LINE}`, borderRadius: 10,
              boxShadow: '0 6px 18px rgba(0,0,0,0.10)', padding: '9px 12px', minWidth: 158, zIndex: 2,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: INK, marginBottom: 5 }}>{hd.full}</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 12, color: MUTED }}>
              <span>Page views</span><strong style={{ color: HITS }}>{n(hd.hits)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 12, color: MUTED }}>
              <span>People that day</span><strong style={{ color: VISITORS }}>{n(hd.visitors)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 12, color: MUTED }}>
              <span>First-time</span><strong style={{ color: INK }}>{n(hd.newVisitors)}</strong>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Breakdown cards ─────────────────────────────────────────────────────────

function BreakdownCard({
  title, note, rows, unit,
}: { title: string; note: string; rows: Breakdown[]; unit: string }) {
  const top = Math.max(1, ...rows.map(r => r.hits))
  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 14, padding: '16px 18px' }}>
      <div style={{ fontSize: 13.5, fontWeight: 800, color: INK }}>{title}</div>
      <div style={{ fontSize: 11.5, color: FAINT, margin: '2px 0 12px' }}>{note}</div>
      {rows.length === 0 && <div style={{ fontSize: 13, color: FAINT }}>Nothing in this window.</div>}
      {rows.map(r => (
        <div key={r.key} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5, color: INK, marginBottom: 3 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: unit === 'views' ? 'ui-monospace, monospace' : undefined }}>
              {r.label}
            </span>
            <span style={{ color: MUTED, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
              {n(r.hits)} <span style={{ color: FAINT }}>· {r.pct}%</span>
            </span>
          </div>
          <div style={{ height: 6, background: '#f4f2ec', borderRadius: 4, overflow: 'hidden' }}>
            <div style={{ width: `${(r.hits / top) * 100}%`, height: '100%', background: HITS, opacity: 0.7, borderRadius: 4 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function VisitorsPage() {
  const router = useRouter()
  const [visitors, setVisitors] = useState<Visitor[]>([])
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [lifetime, setLifetime] = useState<Lifetime | null>(null)
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [tableBusy, setTableBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [days, setDays] = useState<Window>(30)
  const [filter, setFilter] = useState<'all' | 'identified'>('all')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [expanded, setExpanded] = useState<string | null>(null)

  // Typing searches the server, so wait for the typist to stop. Any change to
  // what is being asked for also puts us back on page 1 — page 4 of a different
  // question is not a meaningful place to land.
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedQuery(query); setPage(1) }, 350)
    return () => clearTimeout(t)
  }, [query])

  const hasLoaded = useRef(false)

  const load = useCallback(async () => {
    // The first paint is a full-page load; every later one swaps the table
    // under a dimmed overlay so the figures above it do not flash.
    if (hasLoaded.current) setTableBusy(true)
    else setLoading(true)
    try {
      const qs = new URLSearchParams({
        window: String(days),
        filter,
        page: String(page),
        pageSize: String(pageSize),
      })
      if (debouncedQuery) qs.set('q', debouncedQuery)

      const res = await fetch(`/api/admin/visitors?${qs}`)
      if (res.status === 401) { router.push('/login'); return }
      if (res.status === 403) { setError('Admin access only.'); setLoading(false); setTableBusy(false); return }
      const data = await res.json()
      setVisitors(data.visitors || [])
      setAnalytics(data.analytics || null)
      setLifetime(data.lifetime || null)
      setPageInfo(data.page || null)
      setExpanded(null)
      setError(null)
      hasLoaded.current = true
    } catch {
      setError('Failed to load visitors.')
    }
    setLoading(false)
    setTableBusy(false)
  }, [router, days, filter, debouncedQuery, page, pageSize])

  // The session check gates every fetch, and `load` carries all of the query
  // inputs in its identity, so this one effect covers the first paint and every
  // change of window, filter, search or page.
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) { router.push('/login'); return }
      load()
    })
  }, [router, load])

  const a = analytics

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 20px 80px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0, color: INK }}>Website Visitors</h1>
          <p style={{ margin: '4px 0 0', color: MUTED, fontSize: 14 }}>
            How much traffic the site is taking, who is behind it, and what they looked at.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'inline-flex', border: '1px solid #d9d5cc', borderRadius: 9, overflow: 'hidden' }}>
            {WINDOWS.map(w => (
              <button
                key={w}
                onClick={() => { setDays(w); setPage(1) }}
                style={{
                  padding: '8px 14px', fontSize: 13, fontWeight: 700, border: 'none', cursor: 'pointer',
                  background: days === w ? HITS : '#fff', color: days === w ? '#fff' : MUTED,
                }}
              >
                {w}d
              </button>
            ))}
          </div>
          <button
            onClick={() => load()}
            style={{ padding: '9px 16px', borderRadius: 9, border: '1px solid #d9d5cc', background: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 14 }}
          >
            ↻ Refresh
          </button>
        </div>
      </div>

      {error && <p style={{ color: '#b91c1c', fontWeight: 600, marginTop: 20 }}>{error}</p>}
      {loading && <p style={{ color: MUTED, marginTop: 20 }}>Loading…</p>}

      {!loading && !error && a && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, margin: '20px 0 16px' }}>
            <StatTile
              label={`Page views · ${days}d`}
              metric={a.hits}
              days={days}
              accent={HITS}
              foot={a.pagesPerVisitor !== null ? `${a.pagesPerVisitor} pages per visitor` : 'No traffic in this window'}
            />
            <StatTile
              label={`Unique visitors · ${days}d`}
              metric={a.visitors}
              days={days}
              accent={VISITORS}
              foot={`${n(a.returningVisitors)} had been here before`}
            />
            <StatTile
              label={`First-time visitors · ${days}d`}
              metric={a.newVisitors}
              days={days}
              accent="#b4791f"
              foot={a.visitors.value > 0
                ? `${Math.round((a.newVisitors.value / a.visitors.value) * 100)}% of this window's visitors`
                : 'Nobody arrived in this window'}
            />
            <StatTile
              label={`Identified · ${days}d`}
              metric={a.identified}
              days={days}
              accent="#166534"
              foot={`${a.identifiedPct}% of visitors gave us an email`}
            />
          </div>

          {lifetime && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', alignItems: 'baseline', fontSize: 13, color: MUTED, margin: '0 0 18px', padding: '12px 16px', background: '#faf9f6', border: `1px solid ${LINE}`, borderRadius: 12 }}>
              <strong style={{ color: INK, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6 }}>All time</strong>
              <span><strong style={{ color: INK }}>{n(lifetime.hits)}</strong> page views</span>
              <span><strong style={{ color: INK }}>{n(lifetime.visitors)}</strong> unique visitors</span>
              <span><strong style={{ color: INK }}>{n(lifetime.identified)}</strong> identified</span>
              {lifetime.firstHit && <span>since {fmtDate(lifetime.firstHit)}</span>}
              {a.busiestDay && <span>· busiest day in this window: <strong style={{ color: INK }}>{a.busiestDay.full}</strong> ({n(a.busiestDay.hits)} views)</span>}
              {lifetime.truncated && <span style={{ color: '#92400e' }}>· all-time figures are floors (read cap reached)</span>}
            </div>
          )}

          <TrafficChart series={a.series} days={days} />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 14, marginBottom: 22 }}>
            <BreakdownCard title="Most-viewed pages" note={`Listing pages are grouped · last ${days}d`} rows={a.topPaths} unit="views" />
            <BreakdownCard title="Where they came from" note={`Campaign tag, else referring site · last ${days}d`} rows={a.topSources} unit="source" />
            <BreakdownCard title="Devices" note={`Share of page views · last ${days}d`} rows={a.devices} unit="device" />
            <BreakdownCard title="Locations" note={`By IP, so approximate · last ${days}d`} rows={a.topLocations} unit="place" />
          </div>
        </>
      )}

      {!loading && !error && (
        <>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '0 0 12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 4, background: '#f1efe9', borderRadius: 9, padding: 3 }}>
              {(['all', 'identified'] as const).map(f => (
                <button
                  key={f}
                  onClick={() => { setFilter(f); setPage(1) }}
                  style={{
                    padding: '7px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                    background: filter === f ? '#fff' : 'transparent',
                    color: filter === f ? INK : MUTED,
                    boxShadow: filter === f ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  }}
                >
                  {f === 'all' ? 'All visitors' : 'Identified only'}
                </button>
              ))}
            </div>
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search email, IP, location, page, campaign…"
              style={{ flex: 1, minWidth: 220, padding: '9px 12px', borderRadius: 9, border: '1px solid #d9d5cc', fontSize: 14, outline: 'none' }}
            />
            <select
              value={pageSize}
              onChange={e => { setPageSize(Number(e.target.value)); setPage(1) }}
              style={{ padding: '9px 10px', borderRadius: 9, border: '1px solid #d9d5cc', fontSize: 13, background: '#fff', cursor: 'pointer' }}
            >
              {(pageInfo?.pageSizes || [25, 50, 100]).map(s => (
                <option key={s} value={s}>{s} per page</option>
              ))}
            </select>
          </div>

          {pageInfo && (
            <div style={{ fontSize: 13, color: MUTED, marginBottom: 8 }}>
              {pageInfo.total === 0
                ? 'No visitors match.'
                : <>
                    Showing <strong style={{ color: INK }}>{n((pageInfo.page - 1) * pageInfo.pageSize + 1)}–{n(Math.min(pageInfo.page * pageInfo.pageSize, pageInfo.total))}</strong>
                    {' '}of <strong style={{ color: INK }}>{n(pageInfo.total)}</strong> visitor{pageInfo.total === 1 ? '' : 's'} active in the last {days} days
                    {pageInfo.total !== pageInfo.unfilteredTotal && <> (filtered from {n(pageInfo.unfilteredTotal)})</>}
                  </>}
              {tableBusy && <span style={{ color: FAINT }}> · updating…</span>}
            </div>
          )}

          <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, overflow: 'hidden', opacity: tableBusy ? 0.6 : 1, transition: 'opacity 120ms' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, minWidth: 860 }}>
                <thead>
                  <tr style={{ background: '#faf9f6', textAlign: 'left', color: MUTED }}>
                    <th style={th}>Visitor</th>
                    <th style={th}>IP / Location</th>
                    <th style={th}>Device</th>
                    <th style={th}>Source</th>
                    <th style={th}>Views</th>
                    <th style={th}>Last seen</th>
                    <th style={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {visitors.map(v => {
                    const open = expanded === v.key
                    return (
                      <Fragment key={v.key}>
                        <tr style={{ borderTop: '1px solid #f0eee8' }}>
                          <td style={td}>
                            {v.email ? (
                              <div>
                                <div style={{ fontWeight: 700, color: INK }}>{v.email}</div>
                                <div style={{ fontSize: 11.5, color: '#166534' }}>
                                  {VIA_LABEL[v.identified_via || 'unknown'] || 'Identified'}
                                  {v.full_name ? ` · ${v.full_name}` : ''}
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: FAINT, fontStyle: 'italic' }}>Anonymous</span>
                            )}
                          </td>
                          <td style={td}>
                            <div style={{ fontFamily: 'ui-monospace, monospace' }}>{v.ip || '—'}</div>
                            <div style={{ fontSize: 11.5, color: FAINT }}>{v.ip_location || ''}</div>
                          </td>
                          <td style={{ ...td, textTransform: 'capitalize' }}>{v.device_type || '—'}</td>
                          <td style={td}>
                            {v.utm_source ? (
                              <>
                                <div>{v.utm_source}</div>
                                {v.utm_campaign && <div style={{ fontSize: 11.5, color: FAINT }}>{v.utm_campaign}</div>}
                              </>
                            ) : <span style={{ color: '#bcb8ae' }}>direct</span>}
                          </td>
                          <td style={{ ...td, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{v.visit_count}</td>
                          <td style={td}>
                            <div>{timeAgo(v.last_seen)}</div>
                            <div style={{ fontSize: 11.5, color: FAINT }}>{fmt(v.last_seen)}</div>
                          </td>
                          <td style={td}>
                            <button
                              onClick={() => setExpanded(open ? null : v.key)}
                              style={{ border: 'none', background: 'none', cursor: 'pointer', color: HITS, fontWeight: 600, fontSize: 13 }}
                            >
                              {open ? 'Hide' : 'Journey'}
                            </button>
                          </td>
                        </tr>
                        {open && (
                          <tr>
                            <td colSpan={7} style={{ background: '#faf9f6', padding: '4px 16px 14px' }}>
                              <div style={{ fontSize: 12, color: MUTED, margin: '8px 0 6px' }}>
                                {v.visit_count} page view{v.visit_count === 1 ? '' : 's'} in this window · first seen {fmt(v.first_seen)}
                                {v.journeyTruncated && ' · showing the most recent 60'}
                              </div>
                              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                                {v.visits.map(h => (
                                  <li key={h.id} style={{ padding: '3px 0', color: '#333' }}>
                                    <span style={{ fontFamily: 'ui-monospace, monospace' }}>{h.path || '/'}</span>
                                    <span style={{ color: FAINT, marginLeft: 8, fontSize: 11.5 }}>{fmt(h.created_at)}</span>
                                    {h.utm_campaign && <span style={{ color: HITS, marginLeft: 8, fontSize: 11.5 }}>· {h.utm_campaign}</span>}
                                  </li>
                                ))}
                              </ol>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {visitors.length === 0 && (
                    <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: FAINT, padding: 40 }}>
                      No visitors match this window and search.
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {pageInfo && pageInfo.totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
              <PageBtn label="‹ Prev" disabled={pageInfo.page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} />
              {pageNumbers(pageInfo.page, pageInfo.totalPages).map((p, i) =>
                p === null ? (
                  <span key={`gap${i}`} style={{ color: FAINT, padding: '0 2px' }}>…</span>
                ) : (
                  <button
                    key={p}
                    onClick={() => setPage(p)}
                    style={{
                      minWidth: 36, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700,
                      border: `1px solid ${p === pageInfo.page ? HITS : '#d9d5cc'}`,
                      background: p === pageInfo.page ? HITS : '#fff',
                      color: p === pageInfo.page ? '#fff' : MUTED,
                    }}
                  >
                    {p}
                  </button>
                )
              )}
              <PageBtn label="Next ›" disabled={pageInfo.page >= pageInfo.totalPages} onClick={() => setPage(p => p + 1)} />
              <span style={{ fontSize: 12.5, color: FAINT, marginLeft: 6 }}>
                Page {pageInfo.page} of {pageInfo.totalPages}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function PageBtn({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: '8px 14px', borderRadius: 8, border: '1px solid #d9d5cc', background: '#fff',
        cursor: disabled ? 'default' : 'pointer', fontSize: 13, fontWeight: 600,
        color: disabled ? '#c9c4b9' : MUTED,
      }}
    >
      {label}
    </button>
  )
}

/** 1 … 4 5 [6] 7 8 … 20 — never more than nine controls, however long the list. */
function pageNumbers(current: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const out: (number | null)[] = [1]
  const from = Math.max(2, current - 1)
  const to = Math.min(total - 1, current + 1)
  if (from > 2) out.push(null)
  for (let p = from; p <= to; p++) out.push(p)
  if (to < total - 1) out.push(null)
  out.push(total)
  return out
}

const th: React.CSSProperties = { padding: '12px 14px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.3 }
const td: React.CSSProperties = { padding: '12px 14px', verticalAlign: 'top' }
