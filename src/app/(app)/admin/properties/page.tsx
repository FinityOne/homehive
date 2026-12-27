'use client'

import Link from 'next/link'
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { getAdminPropertyIndex, updatePropertyAdminStatus } from '@/lib/properties'
import type { AdminPropertyRow, AdminStatus } from '@/lib/properties'
import { LISTING_STATUS_META } from '@/lib/listingStatus'

const ADMIN_STATUS_CFG: Record<AdminStatus, { label: string; color: string; bg: string; border: string }> = {
  active:   { label: 'Active',   color: '#166534', bg: '#f0fdf4', border: '#bbf7d0' },
  pending:  { label: 'Pending',  color: '#92400e', bg: '#fffbeb', border: '#fde68a' },
  inactive: { label: 'Inactive', color: '#6b7280', bg: '#f9fafb', border: '#e5e7eb' },
  test:     { label: 'Test',     color: '#5b21b6', bg: '#f5f3ff', border: '#ddd6fe' },
  flagged:  { label: 'Flagged',  color: '#9f1239', bg: '#fff1f2', border: '#fecdd3' },
  rejected: { label: 'Rejected', color: '#9f1239', bg: '#fff1f2', border: '#fecdd3' },
}
const ALL_STATUSES = Object.keys(ADMIN_STATUS_CFG) as AdminStatus[]

// `is_test` is the flag every public query filters on; `admin_status === 'test'`
// is the status the dropdown writes alongside it. They can disagree — flipping
// the detail page's "Test listing" toggle on a Pending row sets the flag only —
// and the flag is the one that decides what students see, so the Test tab and
// its count key off either axis. Keying off the status alone hid exactly the
// listings an admin goes to that tab to find.
const isTestListing = (l: AdminPropertyRow) => l.is_test === true || l.admin_status === 'test'

const LISTING_TYPE_LABEL: Record<string, string> = {
  standard_rental: 'Rental',
  sublease:        'Sublease',
  lease_transfer:  'Lease Transfer',
}

// ─── WHEN A LISTING ARRIVED ───────────────────────────────────────────────────
// Recency is measured in elapsed hours from now, not in calendar days. Every
// *billing* date in this product is decided in America/Phoenix, and had these
// windows been labelled "this week" they would owe the same answer; "last 7
// days" owes nothing to a day boundary, so this count cannot drift against
// the late-fee clock or quietly change meaning at midnight UTC.
const HOUR = 3_600_000
const AGE_WINDOWS = [
  { key: 'all', label: 'All time', hours: Infinity },
  { key: '7d',  label: 'Last 7 days',  hours: 24 * 7 },
  { key: '30d', label: 'Last 30 days', hours: 24 * 30 },
  { key: '90d', label: 'Last 90 days', hours: 24 * 90 },
] as const
type AgeKey = typeof AGE_WINDOWS[number]['key']

const ageHours = (createdAt: string, now: number) =>
  (now - new Date(createdAt).getTime()) / HOUR

/** "today" / "3d ago" / "5mo ago" — the column's second line. */
function addedAgo(createdAt: string, now: number): string {
  const h = ageHours(createdAt, now)
  if (!Number.isFinite(h) || h < 0) return ''
  if (h < 24) return 'today'
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}d ago`
  const mo = Math.floor(d / 30)
  return mo < 12 ? `${mo}mo ago` : `${Math.floor(d / 365)}y ago`
}

const SORTS = [
  { key: 'newest',   label: 'Newest added' },
  { key: 'oldest',   label: 'Oldest added' },
  { key: 'featured', label: 'Featured first' },
  { key: 'name',     label: 'Name A–Z' },
  { key: 'price',    label: 'Rent, high to low' },
] as const
type SortKey = typeof SORTS[number]['key']

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * The filtered table as a spreadsheet, added-date first.
 *
 * Exports what is on screen rather than everything: the filters above are how
 * an admin asks the question ("the subleases we took on in the last 30 days"),
 * so exporting past them would answer a different one.
 */
function exportCsv(rows: AdminPropertyRow[]) {
  const header = ['added_at', 'added_date', 'name', 'address', 'slug', 'type', 'rent_per_month', 'admin_status', 'landlord_status', 'is_test', 'is_featured', 'owner_id']
  const lines = [header.join(',')]
  for (const l of rows) {
    lines.push([
      l.created_at,
      l.created_at?.slice(0, 10) ?? '',
      l.name,
      l.address,
      l.slug,
      LISTING_TYPE_LABEL[l.listing_type] ?? l.listing_type,
      l.price ?? '',
      l.admin_status,
      l.listing_status,
      l.is_test ? 'yes' : 'no',
      l.is_featured ? 'yes' : 'no',
      l.owner_id,
    ].map(csvCell).join(','))
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `homehive-properties-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

// ─── MAIN PAGE ────────────────────────────────────────────────────────────────
export default function AdminPropertiesPage() {
  const router = useRouter()
  const [listings, setListings] = useState<AdminPropertyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<AdminStatus | 'all'>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [ageFilter, setAgeFilter] = useState<AgeKey>('all')
  const [sortKey, setSortKey] = useState<SortKey>('newest')
  const [page, setPage] = useState(1)
  /** What the last feature toggle did — including whether it emailed anyone. */
  const [featureNote, setFeatureNote] = useState<string | null>(null)
  const PAGE_SIZE = 25

  // One timestamp for the whole table, taken when the rows arrive rather than
  // during render: every "7d ago" and every window count is measured from the
  // same instant, so two listings a millisecond apart cannot land on
  // different sides of a boundary, and a re-render can never silently move
  // one of them.
  const [now, setNow] = useState(0)

  // The lean index, not the full listing: this table draws twelve scalar
  // columns, and the full admin select brings `select *` plus five child
  // tables (one row per photo, tag, nearby place, ASU reason and room) to
  // deliver them.
  const load = useCallback(async () => {
    const data = await getAdminPropertyIndex()
    setListings(data)
    setNow(Date.now())
    setLoading(false)
  }, [])

  useEffect(() => { document.title = 'Properties — Admin | HomeHive' }, [])

  // The shell has already resolved the session before this page mounts, so the
  // `getCurrentUser()` that used to run here was a round trip whose answer
  // nothing waited for.
  useEffect(() => { load() }, [load])

  const updateListing = (id: string, adminStatus: AdminStatus, isTest: boolean) => {
    setListings(prev => prev.map(l => l.id === id ? { ...l, admin_status: adminStatus, is_test: isTest, is_active: adminStatus === 'active' } : l))
  }

  const counts = {
    all:      listings.length,
    active:   listings.filter(l => l.admin_status === 'active').length,
    pending:  listings.filter(l => l.admin_status === 'pending').length,
    inactive: listings.filter(l => l.admin_status === 'inactive').length,
    test:     listings.filter(isTestListing).length,
    flagged:  listings.filter(l => l.admin_status === 'flagged').length,
    rejected: listings.filter(l => l.admin_status === 'rejected').length,
    featured: listings.filter(l => l.is_featured).length,
  }

  // When supply is actually arriving. Counted over the whole platform, not the
  // current filter, because this is the number an admin quotes in a weekly
  // update — it should not change because a status pill is selected.
  const added7 = listings.filter(l => ageHours(l.created_at, now) <= 24 * 7).length
  const added30 = listings.filter(l => ageHours(l.created_at, now) <= 24 * 30).length
  const newest = listings.reduce<string | null>(
    (acc, l) => (!acc || l.created_at > acc ? l.created_at : acc), null)

  /**
   * Feature / unfeature a listing.
   *
   * Goes through the API rather than writing `is_featured` from the browser,
   * because featuring is no longer decoration: it is what puts a listing on
   * the home page, and it emails the landlord. Both of those belong on the
   * server behind the admin gate.
   *
   * The row is updated optimistically and rolled back if the call fails, so a
   * star cannot sit lit over a listing that was never featured.
   */
  const toggleFeatured = async (id: string, current: boolean) => {
    const next = !current
    setListings(prev => prev.map(l => l.id === id ? { ...l, is_featured: next } : l))
    try {
      const res = await fetch(`/api/admin/properties/${id}/feature`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featured: next }),
      })
      if (!res.ok) throw new Error(String(res.status))
      const body = await res.json().catch(() => ({})) as { emailed?: boolean }
      if (next) setFeatureNote(body.emailed ? 'Featured — the landlord has been emailed.' : 'Featured. No email sent (already announced, or no owner email on file).')
      else setFeatureNote('Removed from the home page. No email sent.')
    } catch {
      setListings(prev => prev.map(l => l.id === id ? { ...l, is_featured: current } : l))
      setFeatureNote('Could not change featured status — nothing was saved.')
    }
  }

  const filtered = listings.filter(l => {
    if (statusFilter === 'test') {
      if (!isTestListing(l)) return false
    } else if (statusFilter !== 'all' && l.admin_status !== statusFilter) return false
    if (typeFilter !== 'all' && l.listing_type !== typeFilter) return false
    const win = AGE_WINDOWS.find(w => w.key === ageFilter)!
    if (ageHours(l.created_at, now) > win.hours) return false
    if (search) {
      const q = search.toLowerCase()
      return l.name?.toLowerCase().includes(q) || l.address?.toLowerCase().includes(q) || l.slug?.toLowerCase().includes(q) || l.owner_id?.toLowerCase().includes(q)
    }
    return true
  }).sort((a, b) => {
    switch (sortKey) {
      // `created_at` is an ISO-8601 UTC string from PostgREST, so a string
      // compare is a chronological compare — no Date parsing per comparison.
      case 'oldest':   return a.created_at.localeCompare(b.created_at)
      case 'featured': return (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0) || b.created_at.localeCompare(a.created_at)
      case 'name':     return (a.name ?? '').localeCompare(b.name ?? '')
      case 'price':    return (b.price ?? 0) - (a.price ?? 0)
      default:         return b.created_at.localeCompare(a.created_at)
    }
  })

  // Paged so the table is twenty-five rows of DOM rather than every listing on
  // the platform. The query behind it is one lean row per listing (see
  // `getAdminPropertyIndex`), and the status pills above need counts over the
  // whole set, so the slice happens here rather than in the database — unlike
  // /admin/users, whose per-row cost was unbounded and had to move server side.
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageSafe = Math.min(page, totalPages)
  const paged = filtered.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE)

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@1,600&family=DM+Sans:wght@300;400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        .p-body { max-width: 1200px; margin: 0 auto; padding: 28px 24px 80px; font-family: 'DM Sans', sans-serif; }
        .p-stats { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin-bottom: 16px; }
        .p-stats-added { grid-template-columns: repeat(3, 1fr); }
        .p-stat { background: #fff; border: 1px solid #e8e4db; border-radius: 10px; padding: 14px 16px; }
        .p-stat-label { font-size: 10px; font-weight: 700; color: #9b9b9b; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 4px; }
        .p-stat-num { font-family: 'Fraunces', serif; font-size: 26px; font-weight: 300; letter-spacing: -0.8px; line-height: 1; }
        .p-filters { display: flex; gap: 6px; margin-bottom: 12px; flex-wrap: wrap; }
        .p-filter { padding: 5px 13px; border-radius: 20px; border: 1.5px solid #e8e4db; font-size: 12px; font-weight: 500; cursor: pointer; font-family: 'DM Sans', sans-serif; background: #fff; color: #6b6b6b; transition: all 0.15s; }
        .p-filter:hover { border-color: #9b9b9b; color: #1a1a1a; }
        .p-filter.active { background: #18181b; color: #fff; border-color: #18181b; }
        .p-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; flex-wrap: wrap; }
        .p-search { display: flex; align-items: center; gap: 8px; background: #fff; border: 1.5px solid #e8e4db; border-radius: 8px; padding: 0 12px; height: 36px; flex: 1; min-width: 200px; }
        .p-search input { border: none; background: none; outline: none; font-size: 13px; font-family: 'DM Sans', sans-serif; color: #1a1a1a; width: 100%; }
        .p-search input::placeholder { color: #c5c1b8; }
        .p-type-sel { height: 36px; border: 1.5px solid #e8e4db; border-radius: 8px; padding: 0 10px; font-size: 13px; font-family: 'DM Sans', sans-serif; color: #1a1a1a; background: #fff; cursor: pointer; outline: none; }
        .p-type-sel:disabled { opacity: 0.45; cursor: not-allowed; }
        .p-count { font-size: 13px; color: #9b9b9b; white-space: nowrap; }
        .p-table-wrap { background: #fff; border: 1px solid #e8e4db; border-radius: 12px; overflow: hidden; }
        .p-table { width: 100%; border-collapse: collapse; }
        .p-table th { background: #faf9f6; padding: 10px 14px; text-align: left; font-size: 10px; font-weight: 700; color: #9b9b9b; text-transform: uppercase; letter-spacing: 0.6px; border-bottom: 1px solid #e8e4db; white-space: nowrap; }
        .p-table td { padding: 12px 14px; border-bottom: 1px solid #f5f4f0; vertical-align: middle; font-size: 13px; color: #1a1a1a; }
        .p-table tr:last-child td { border-bottom: none; }
        .p-table tbody tr { cursor: pointer; transition: background 0.1s; }
        .p-table tbody tr:hover { background: #faf9f6; }
        .p-name { font-size: 13px; font-weight: 600; color: #1a1a1a; margin-bottom: 2px; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .p-addr { font-size: 11px; color: #9b9b9b; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .p-slug { font-family: monospace; font-size: 11px; color: #6b6b6b; max-width: 140px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .test-pill { display: inline-block; background: #f5f3ff; color: #5b21b6; border: 1px solid #ddd6fe; border-radius: 4px; font-size: 10px; font-weight: 700; padding: 1px 5px; margin-left: 5px; vertical-align: middle; }
        .featured-star { display: inline-block; font-size: 13px; margin-left: 5px; vertical-align: middle; cursor: pointer; opacity: 0.85; transition: transform 0.1s; }
        .featured-star:hover { transform: scale(1.2); opacity: 1; }
        .p-table tbody tr.is-featured { background: #fffdf5; }
        .p-status-sel { border: none; background: transparent; font-family: 'DM Sans', sans-serif; font-size: 12px; cursor: pointer; outline: none; padding: 0; }
        @media (max-width: 900px) {
          .p-stats { grid-template-columns: repeat(3, 1fr); }
          .p-stats .p-stat:last-child { grid-column: span 3; }
          .p-stats-added .p-stat:last-child { grid-column: auto; }
          .col-type, .col-price, .col-slug { display: none; }
        }
        @media (max-width: 600px) { .p-body { padding: 20px 16px; } .p-stats { grid-template-columns: 1fr 1fr; } }
      `}</style>

      <div className="p-body">
        <div style={{ marginBottom: '24px' }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: '28px', fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: '4px' }}>Properties</h1>
          <p style={{ fontSize: '13px', color: '#9b9b9b' }}>All listings · manage status, visibility, and test flags</p>
        </div>

        {!loading && (
          <div className="p-stats">
            {(['active', 'pending', 'test', 'flagged', 'inactive'] as AdminStatus[]).map(s => {
              const cfg = ADMIN_STATUS_CFG[s]
              return (
                <div key={s} className="p-stat" style={{ borderLeft: `3px solid ${cfg.border}` }}>
                  <div className="p-stat-label">{cfg.label}</div>
                  <div className="p-stat-num" style={{ color: cfg.color }}>{counts[s]}</div>
                </div>
              )
            })}
            <div className="p-stat" style={{ borderLeft: '3px solid #fde68a' }}>
              <div className="p-stat-label">Featured</div>
              <div className="p-stat-num" style={{ color: '#92400e' }}>{counts.featured}</div>
            </div>
          </div>
        )}

        {!loading && (
          <div className="p-stats p-stats-added">
            <div className="p-stat" style={{ borderLeft: '3px solid #bbf7d0' }}>
              <div className="p-stat-label">Added · last 7 days</div>
              <div className="p-stat-num" style={{ color: '#166534' }}>{added7}</div>
            </div>
            <div className="p-stat" style={{ borderLeft: '3px solid #bfdbfe' }}>
              <div className="p-stat-label">Added · last 30 days</div>
              <div className="p-stat-num" style={{ color: '#1e40af' }}>{added30}</div>
            </div>
            <div className="p-stat" style={{ borderLeft: '3px solid #e8e4db' }}>
              <div className="p-stat-label">Most recent</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: '#1a1a1a', lineHeight: 1.25 }}>
                {newest
                  ? new Date(newest).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                  : '—'}
              </div>
              <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 2 }}>
                {newest ? addedAgo(newest, now) : 'no listings yet'}
              </div>
            </div>
          </div>
        )}

        <div className="p-filters">
          {(['all', 'active', 'pending', 'rejected', 'test', 'flagged', 'inactive'] as const).map(f => (
            <button key={f} className={`p-filter${statusFilter === f ? ' active' : ''}`} onClick={() => { setPage(1); setStatusFilter(f) }}>
              {f === 'all' ? 'All' : ADMIN_STATUS_CFG[f as AdminStatus].label} ({f === 'all' ? counts.all : counts[f as keyof typeof counts] ?? 0})
            </button>
          ))}
        </div>

        <div className="p-toolbar">
          <div className="p-search">
            <span style={{ color: '#9b9b9b', fontSize: '14px', flexShrink: 0 }}>⌕</span>
            <input placeholder="Search name, address, slug, owner ID..." value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} />
          </div>
          <select className="p-type-sel" value={typeFilter} onChange={e => { setTypeFilter(e.target.value); setPage(1) }}>
            <option value="all">All types</option>
            <option value="standard_rental">Rental</option>
            <option value="sublease">Sublease</option>
            <option value="lease_transfer">Lease Transfer</option>
          </select>
          <select className="p-type-sel" value={ageFilter} onChange={e => { setAgeFilter(e.target.value as AgeKey); setPage(1) }}>
            {AGE_WINDOWS.map(w => <option key={w.key} value={w.key}>Added: {w.label}</option>)}
          </select>
          <select className="p-type-sel" value={sortKey} onChange={e => setSortKey(e.target.value as SortKey)}>
            {SORTS.map(s => <option key={s.key} value={s.key}>Sort: {s.label}</option>)}
          </select>
          <span className="p-count">{filtered.length} listing{filtered.length !== 1 ? 's' : ''}</span>
          <button
            className="p-type-sel"
            style={{ fontWeight: 600 }}
            disabled={filtered.length === 0}
            onClick={() => exportCsv(filtered)}
            title="Download the listings below, with the date each was added"
          >
            ⬇ CSV
          </button>
          <Link href="/admin/properties/new"
            style={{ height: '36px', background: 'linear-gradient(135deg, #6c002a, #8c1d40)', color: '#fff', borderRadius: '8px', padding: '0 16px', fontSize: '13px', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap', fontFamily: "'DM Sans', sans-serif" }}>
            + New listing
          </Link>
        </div>

        {/* The star is now a publishing control — say what it just did,
            including whether a landlord was emailed, so an admin curating the
            home page is never guessing. */}
        {featureNote && (
          <div
            role="status"
            style={{ margin: '0 0 12px', padding: '10px 14px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', fontSize: '13px', color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}
          >
            <span>{featureNote}</span>
            <button
              onClick={() => setFeatureNote(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534', fontSize: '15px', lineHeight: 1 }}
              aria-label="Dismiss"
            >×</button>
          </div>
        )}

        <div className="p-table-wrap">
          <table className="p-table">
            <thead>
              <tr>
                <th>Property</th>
                <th className="col-slug">Slug</th>
                <th className="col-type">Type</th>
                <th className="col-price">Rent/mo</th>
                <th>Status</th>
                <th>Added</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ padding: '40px', textAlign: 'center', color: '#9b9b9b', fontSize: '14px' }}>Loading listings...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: '60px 20px', textAlign: 'center', color: '#9b9b9b', fontSize: '14px' }}>No listings match your filters</td></tr>
              ) : paged.map(l => {
                const adminStatus = (l.admin_status ?? 'active') as AdminStatus
                const cfg = ADMIN_STATUS_CFG[adminStatus] ?? ADMIN_STATUS_CFG.active
                return (
                  <tr key={l.id} className={l.is_featured ? 'is-featured' : ''} onClick={() => router.push(`/admin/properties/${l.id}`)}>
                    <td>
                      <div className="p-name">
                        {l.name}
                        {l.is_test && <span className="test-pill">TEST</span>}
                        <span
                          className="featured-star"
                          title={l.is_featured
                            ? 'Featured — on the home page. Click to remove it (no email sent).'
                            : 'Click to feature: puts it on the home page and emails the landlord.'}
                          onClick={e => { e.stopPropagation(); toggleFeatured(l.id, l.is_featured ?? false) }}
                        >
                          {l.is_featured ? '⭐' : '☆'}
                        </span>
                        {/* The landlord's own status — approving a listing they
                            marked Rented/Inactive still leaves it hidden. */}
                        {(l.listing_status ?? 'active') !== 'active' && (
                          <span
                            className="test-pill"
                            style={{ background: '#eff6ff', color: '#1e40af' }}
                            title={`Landlord set this listing to ${LISTING_STATUS_META[l.listing_status].label} — it stays hidden from students regardless of review status.`}
                          >
                            {LISTING_STATUS_META[l.listing_status].label.toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="p-addr">{l.address}</div>
                    </td>
                    <td className="col-slug"><span className="p-slug">{l.slug}</span></td>
                    <td className="col-type"><span style={{ fontSize: '12px', color: '#6b6b6b' }}>{LISTING_TYPE_LABEL[l.listing_type] ?? l.listing_type}</span></td>
                    <td className="col-price">
                      {l.price ? <span style={{ color: '#16a34a', fontWeight: 600 }}>${l.price.toLocaleString()}</span> : <span style={{ color: '#c5c1b8' }}>—</span>}
                    </td>
                    <td onClick={e => e.stopPropagation()}>
                      <select className="p-status-sel" value={adminStatus} style={{ color: cfg.color }}
                        onChange={async e => {
                          const next = e.target.value as AdminStatus
                          const nextIsTest = next === 'test' ? true : next === 'active' ? false : l.is_test
                          await updatePropertyAdminStatus(l.id, next, nextIsTest ?? false)
                          updateListing(l.id, next, nextIsTest ?? false)
                        }}>
                        {ALL_STATUSES.map(s => <option key={s} value={s}>{ADMIN_STATUS_CFG[s].label}</option>)}
                      </select>
                    </td>
                    <td style={{ color: '#9b9b9b', fontSize: '12px', whiteSpace: 'nowrap' }}>
                      <span style={{ color: '#1a1a1a', fontWeight: 500 }}>
                        {new Date(l.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                      <div style={{ fontSize: '11px', color: '#9b9b9b' }}>{addedAgo(l.created_at, now)}</div>
                      {l.admin_status === 'pending' && (
                        <a href={`/admin/properties/review/${l.id}`} onClick={e => e.stopPropagation()}
                          style={{ display: 'block', marginTop: '4px', fontSize: '11px', fontWeight: 600, color: '#8C1D40', textDecoration: 'none' }}>
                          Review →
                        </a>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fff', border: '1px solid #e8e4db', borderTop: 'none', borderRadius: '0 0 12px 12px', fontFamily: 'DM Sans, sans-serif' }}>
            <span style={{ fontSize: 12, color: '#94a3b8' }}>
              {(pageSafe - 1) * PAGE_SIZE + 1}–{Math.min(pageSafe * PAGE_SIZE, filtered.length)} of {filtered.length} listings
            </span>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button
                disabled={pageSafe === 1}
                onClick={() => setPage(p => p - 1)}
                style={{ padding: '5px 12px', border: '1.5px solid #e8e4db', borderRadius: 6, background: '#fff', fontSize: 12, fontWeight: 600, cursor: pageSafe === 1 ? 'not-allowed' : 'pointer', opacity: pageSafe === 1 ? 0.4 : 1, color: '#4a4a4a' }}
              >← Prev</button>
              <span style={{ fontSize: 12, color: '#6b6b6b', fontWeight: 600 }}>Page {pageSafe} of {totalPages}</span>
              <button
                disabled={pageSafe >= totalPages}
                onClick={() => setPage(p => p + 1)}
                style={{ padding: '5px 12px', border: '1.5px solid #e8e4db', borderRadius: 6, background: '#fff', fontSize: 12, fontWeight: 600, cursor: pageSafe >= totalPages ? 'not-allowed' : 'pointer', opacity: pageSafe >= totalPages ? 0.4 : 1, color: '#4a4a4a' }}
              >Next →</button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
