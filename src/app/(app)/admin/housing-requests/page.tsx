'use client'

/**
 * Inbound housing requests — the demand side, as an admin works it.
 *
 * Every other list in this console is supply: properties we have, leads
 * attached to them, money they earn. This one is the opposite, and it is the
 * only page that can answer the question landlords actually ask us — "what are
 * students looking for that you haven't got?" So the page is built around the
 * row that matters most rather than the newest row:
 *
 *   • Requests we could not match are surfaced first and counted separately.
 *     A request with zero matches is a named, contactable person we are failing
 *     to serve, and it is also a specific gap in the inventory — the two most
 *     actionable facts on the page, and both invisible in a plain date sort.
 *   • The student's own answers are read-only. An admin owns `status` and
 *     `admin_note` and nothing else (enforced by the PATCH route), because the
 *     answers are the record of what they asked for.
 *   • Contacting them is one tap. These people are waiting on a reply, and a
 *     console that makes you copy an email address out of a panel is a console
 *     that delays every one of them.
 */

import { Suspense, useEffect, useMemo, useState, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  type HousingRequest,
  type RequestStatus,
  REQUEST_STATUSES,
  STATUS_LABEL,
  REQUEST_TYPE_LABEL,
  SPACE_TYPE_LABEL,
  LEASE_LENGTH_LABEL,
  COMMUTE_MODE_LABEL,
  PARKING_LABEL,
  FURNISHED_LABEL,
  LAUNDRY_LABEL,
  CONTACT_LABEL,
  formatBudget,
  formatRequestDate,
  summarizeRequest,
} from '@/lib/housingRequests'

// ── TOKENS ───────────────────────────────────────────────────────────────────
// The admin portal's teal, matching the shell this page renders inside.

const TEAL = '#146b7d'
const INK = '#15191c'
const MUTED = '#6b7280'
const LINE = '#e8e4db'

const STATUS_STYLE: Record<RequestStatus, { color: string; bg: string; border: string }> = {
  new:       { color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
  reviewing: { color: '#c2410c', bg: '#fff7ed', border: '#fed7aa' },
  matched:   { color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' },
  housed:    { color: '#166534', bg: '#f0fdf4', border: '#bbf7d0' },
  closed:    { color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
}

function timeAgo(iso: string | null): string {
  if (!iso) return '—'
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function initials(r: HousingRequest): string {
  return `${(r.first_name || '?')[0]}${(r.last_name || '')[0] || ''}`.toUpperCase()
}

function StatusBadge({ status }: { status: RequestStatus }) {
  const s = STATUS_STYLE[status] ?? STATUS_STYLE.new
  return (
    <span style={{
      background: s.bg, color: s.color, border: `1px solid ${s.border}`,
      fontSize: 11, fontWeight: 600, padding: '2px 9px', borderRadius: 20, whiteSpace: 'nowrap',
    }}>
      {STATUS_LABEL[status]}
    </span>
  )
}

/**
 * The flag that makes this page worth opening. Deliberately not a status —
 * `match_count` is a fact about the inventory at the moment they asked, and an
 * admin changing the status to "reviewing" must not make it disappear.
 */
function UnmetBadge() {
  return (
    <span style={{
      background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a',
      fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 20, whiteSpace: 'nowrap',
    }}>
      No match
    </span>
  )
}

// ── DETAIL PANEL ─────────────────────────────────────────────────────────────

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value == null || value === '' || value === '—') return null
  return (
    <div style={{ display: 'flex', gap: 12, padding: '8px 0', borderBottom: `1px solid #f5f4f0`, fontSize: 13 }}>
      <div style={{ width: 118, flexShrink: 0, color: MUTED }}>{label}</div>
      <div style={{ color: INK, fontWeight: 500, minWidth: 0, wordBreak: 'break-word' }}>{value}</div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{
        fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase',
        color: MUTED, marginBottom: 6,
      }}>
        {title}
      </div>
      {children}
    </div>
  )
}

function Panel({ req, onClose, onSaved }: {
  req: HousingRequest
  onClose: () => void
  onSaved: (r: HousingRequest) => void
}) {
  const [status, setStatus] = useState<RequestStatus>(req.status)
  const [note, setNote] = useState(req.admin_note ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Re-seed when the admin clicks straight from one request to another without
  // closing the panel; otherwise the second one opens showing the first's note.
  useEffect(() => {
    setStatus(req.status)
    setNote(req.admin_note ?? '')
    setSaved(false)
    setError(null)
  }, [req.id, req.status, req.admin_note])

  const dirty = status !== req.status || note !== (req.admin_note ?? '')

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/housing-requests/${req.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, admin_note: note }),
      })
      const json = await res.json()
      if (!res.ok) { setError(json?.error || 'Could not save.'); return }
      onSaved(json.request as HousingRequest)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch {
      setError('Could not reach the server.')
    } finally {
      setSaving(false)
    }
  }

  const name = [req.first_name, req.last_name].filter(Boolean).join(' ')
  const mailSubject = encodeURIComponent(`Your HomeHive housing request — ${summarizeRequest(req)}`)

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 500, display: 'flex' }}>
      <div style={{ flex: 1, background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(2px)' }} onClick={onClose} />
      <div style={{
        width: 'min(460px, 100vw)', background: '#fff', height: '100%', overflowY: 'auto',
        borderLeft: `1px solid ${LINE}`, display: 'flex', flexDirection: 'column',
      }}>
        {/* Header */}
        <div style={{
          padding: '18px 22px', borderBottom: `1px solid ${LINE}`, display: 'flex',
          alignItems: 'center', justifyContent: 'space-between', gap: 12, flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div style={{
              width: 40, height: 40, borderRadius: '50%', background: '#e6f1f3', color: TEAL,
              display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 700, flexShrink: 0,
            }}>
              {initials(req)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {name}
              </div>
              <div style={{ fontSize: 12, color: '#9b9b9b' }}>{timeAgo(req.created_at)}</div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{
            background: 'none', border: 'none', fontSize: 22, lineHeight: 1,
            color: MUTED, cursor: 'pointer', padding: 4,
          }}>×</button>
        </div>

        <div style={{ padding: '20px 22px', flex: 1 }}>
          {/* What they asked for, in one line — the same summary the admin
              email subject used, so the two are recognisably the same request. */}
          <div style={{
            background: '#f7fafb', border: `1px solid #dbe9ec`, borderRadius: 10,
            padding: '13px 15px', marginBottom: 20,
          }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: INK, lineHeight: 1.45 }}>
              {summarizeRequest(req)}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 9, flexWrap: 'wrap' }}>
              <StatusBadge status={req.status} />
              {req.match_count === 0 ? <UnmetBadge /> : (
                <span style={{ fontSize: 11, fontWeight: 600, color: MUTED }}>
                  {req.match_count} match{req.match_count === 1 ? '' : 'es'} shown
                </span>
              )}
            </div>
          </div>

          {/* One tap to reply. These people are waiting. */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' }}>
            <a href={`mailto:${req.email}?subject=${mailSubject}`} style={{
              flex: 1, minWidth: 130, textAlign: 'center', background: TEAL, color: '#fff',
              fontSize: 13, fontWeight: 600, padding: '11px 16px', borderRadius: 9, textDecoration: 'none',
            }}>
              Email {req.first_name}
            </a>
            {req.phone && (
              <a href={`tel:${req.phone.replace(/[^\d+]/g, '')}`} style={{
                flex: 1, minWidth: 110, textAlign: 'center', background: '#fff', color: INK,
                border: `1.5px solid ${LINE}`, fontSize: 13, fontWeight: 600,
                padding: '11px 16px', borderRadius: 9, textDecoration: 'none',
              }}>
                Call
              </a>
            )}
          </div>

          <Section title="Contact">
            <Row label="Email" value={<a href={`mailto:${req.email}`} style={{ color: TEAL }}>{req.email}</a>} />
            <Row label="Phone" value={req.phone} />
            <Row label="Prefers" value={req.preferred_contact ? CONTACT_LABEL[req.preferred_contact] : null} />
            <Row label="School" value={req.school} />
            <Row label="Year" value={req.student_year} />
            <Row
              label="Confirmation"
              value={req.confirmation_sent_at
                ? `Sent ${timeAgo(req.confirmation_sent_at)}`
                /* Worth showing: an unsent confirmation means the student has
                   no copy of their own request and no matches in their inbox. */
                : 'Never sent'}
            />
          </Section>

          <Section title="What they want">
            <Row label="Looking for" value={REQUEST_TYPE_LABEL[req.request_type]} />
            <Row label="Space" value={req.space_type ? SPACE_TYPE_LABEL[req.space_type] : null} />
            <Row label="People" value={req.occupants > 1 ? String(req.occupants) : null} />
            <Row
              label="Budget"
              value={formatBudget(req.budget_min, req.budget_max) === '—' ? null
                : `${formatBudget(req.budget_min, req.budget_max)}/mo${req.budget_includes_utilities ? ' (all in)' : ''}`}
            />
            <Row
              label="Move in"
              value={req.move_in_from
                ? `${formatRequestDate(req.move_in_from)}${req.move_in_flexible ? ' · flexible' : ''}`
                : null}
            />
            <Row label="Out by" value={req.move_out_by ? formatRequestDate(req.move_out_by) : null} />
            <Row label="Length" value={req.lease_length ? LEASE_LENGTH_LABEL[req.lease_length] : null} />
            <Row
              label="Distance"
              value={req.max_commute_minutes && req.commute_mode
                ? `${req.max_commute_minutes} min by ${COMMUTE_MODE_LABEL[req.commute_mode].toLowerCase()}`
                : null}
            />
            <Row label="Areas" value={req.areas.length ? req.areas.join(', ') : null} />
            <Row
              label="Roommates"
              value={req.open_to_strangers === null ? null
                : req.open_to_strangers ? 'Open to strangers' : 'People they know only'}
            />
          </Section>

          <Section title="Logistics">
            <Row label="Must-haves" value={req.must_haves.length ? req.must_haves.join(', ') : null} />
            <Row label="Parking" value={req.parking ? PARKING_LABEL[req.parking] : null} />
            <Row label="Furnished" value={req.furnished ? FURNISHED_LABEL[req.furnished] : null} />
            <Row label="Laundry" value={req.laundry ? LAUNDRY_LABEL[req.laundry] : null} />
            <Row label="Pets" value={req.has_pets ? (req.pet_details || 'Yes') : null} />
          </Section>

          {req.notes && (
            <Section title="What they wrote">
              <div style={{
                background: '#faf9f6', border: `1px solid ${LINE}`, borderRadius: 9,
                padding: '12px 14px', fontSize: 13.5, lineHeight: 1.6, color: '#3a3a3a',
                whiteSpace: 'pre-wrap',
              }}>
                {req.notes}
              </div>
            </Section>
          )}

          {req.matched_slugs.length > 0 && (
            <Section title="What we showed them">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {req.matched_slugs.map(slug => (
                  <a key={slug} href={`/homes/${slug}`} target="_blank" rel="noreferrer" style={{
                    fontSize: 12, fontWeight: 500, color: TEAL, background: '#f0f7f8',
                    border: '1px solid #dbe9ec', borderRadius: 20, padding: '4px 11px',
                    textDecoration: 'none',
                  }}>
                    {slug}
                  </a>
                ))}
              </div>
            </Section>
          )}

          {(req.utm_source || req.referrer) && (
            <Section title="Where they came from">
              <Row label="Source" value={req.utm_source} />
              <Row label="Referrer" value={req.referrer} />
            </Section>
          )}

          {/* The only two columns this console owns. */}
          <Section title="Ours to set">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0 14px' }}>
              {REQUEST_STATUSES.map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  style={{
                    fontSize: 12.5, fontWeight: 600, padding: '8px 14px', borderRadius: 20,
                    cursor: 'pointer', minHeight: 38,
                    background: status === s ? TEAL : '#fff',
                    color: status === s ? '#fff' : MUTED,
                    border: `1.5px solid ${status === s ? TEAL : LINE}`,
                  }}
                >
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={4}
              maxLength={4000}
              placeholder="What you did about it — who you called, what you offered, what they said."
              style={{
                width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: 14,
                padding: '11px 13px', borderRadius: 9, border: `1.5px solid ${LINE}`,
                color: INK, outline: 'none', resize: 'vertical', lineHeight: 1.55,
              }}
            />
          </Section>

          {error && (
            <div style={{
              background: '#fff1f2', border: '1px solid #fecdd3', color: '#9f1239',
              fontSize: 13, borderRadius: 9, padding: '10px 13px', marginBottom: 12,
            }}>
              {error}
            </div>
          )}
        </div>

        {/* Footer action, pinned so it is reachable from a long panel. */}
        <div style={{
          padding: '14px 22px', borderTop: `1px solid ${LINE}`, flexShrink: 0,
          display: 'flex', alignItems: 'center', gap: 12, background: '#fff',
          position: 'sticky', bottom: 0,
        }}>
          <button
            type="button"
            onClick={save}
            disabled={saving || !dirty}
            style={{
              flex: 1, background: dirty ? TEAL : '#f3f4f6', color: dirty ? '#fff' : '#9ca3af',
              border: 'none', fontSize: 14, fontWeight: 600, padding: '12px 20px',
              borderRadius: 9, cursor: dirty && !saving ? 'pointer' : 'default',
            }}
          >
            {saving ? 'Saving…' : saved ? 'Saved ✓' : dirty ? 'Save' : 'No changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── THE PAGE ─────────────────────────────────────────────────────────────────

type Filter = 'all' | RequestStatus | 'unmet'

const FILTERS: { id: Filter; label: string }[] = [
  // "Needs a place" leads, not "All": it is the queue, and the queue is the
  // reason to open the page.
  { id: 'unmet',     label: 'No match found' },
  { id: 'new',       label: 'New' },
  { id: 'reviewing', label: 'Reviewing' },
  { id: 'matched',   label: 'Matched' },
  { id: 'housed',    label: 'Housed' },
  { id: 'closed',    label: 'Closed' },
  { id: 'all',       label: 'Everyone' },
]

export default function HousingRequestsPage() {
  return (
    // `useSearchParams` (for the `?id=` deep link out of the admin email) needs
    // a boundary, or this route opts the whole admin shell into dynamic
    // rendering at build time.
    <Suspense fallback={null}>
      <RequestsView />
    </Suspense>
  )
}

function RequestsView() {
  const params = useSearchParams()
  const [requests, setRequests] = useState<HousingRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('new')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)

  // Everything is fetched once and filtered client-side: these are hundreds of
  // rows at most, the counts above the tabs need the whole set anyway, and a
  // refetch per tab would make the counts and the list disagree mid-click.
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/housing-requests')
      const json = await res.json()
      if (!res.ok) { setError(json?.error || 'Could not load requests.'); return }
      setRequests(json.requests as HousingRequest[])
      setError(null)
    } catch {
      setError('Could not reach the server.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // `?id=` is the CTA on the admin notification email — it should land on the
  // request, not on the list with the reader hunting for it.
  useEffect(() => {
    const id = params.get('id')
    if (!id || !requests.length) return
    if (requests.some(r => r.id === id)) {
      setOpenId(id)
      setFilter('all')
    }
  }, [params, requests])

  const counts = useMemo(() => {
    const out: Record<string, number> = { all: requests.length, unmet: 0 }
    for (const s of REQUEST_STATUSES) out[s] = 0
    for (const r of requests) {
      out[r.status] = (out[r.status] ?? 0) + 1
      // Unmet is counted across open statuses only — a request we never
      // matched but which ended in "housed" or "closed" is history, not a queue.
      if (r.match_count === 0 && r.status !== 'housed' && r.status !== 'closed') out.unmet++
    }
    return out
  }, [requests])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return requests.filter(r => {
      if (filter === 'unmet') {
        if (r.match_count !== 0 || r.status === 'housed' || r.status === 'closed') return false
      } else if (filter !== 'all' && r.status !== filter) return false

      if (!q) return true
      return [r.first_name, r.last_name, r.email, r.phone, r.school, r.notes, summarizeRequest(r)]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q))
    })
  }, [requests, filter, search])

  const open = requests.find(r => r.id === openId) ?? null

  return (
    <div style={{ padding: '26px 24px 60px', maxWidth: 1180, margin: '0 auto' }}>
      {/* ── HEADER ── */}
      <div style={{ marginBottom: 22 }}>
        <h1 style={{ fontSize: 25, fontWeight: 700, color: INK, letterSpacing: '-0.02em', margin: 0 }}>
          Housing requests
        </h1>
        <p style={{ fontSize: 14, color: MUTED, margin: '6px 0 0', lineHeight: 1.6, maxWidth: '72ch' }}>
          Students who told us what they are looking for at{' '}
          <a href="/looking" target="_blank" rel="noreferrer" style={{ color: TEAL, fontWeight: 500 }}>/looking</a>.
          These are the only rows on the platform that describe demand rather than supply — the ones with
          no match name inventory we do not have.
        </p>
      </div>

      {/* ── THE TWO NUMBERS WORTH LEADING WITH ── */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: 12, marginBottom: 22,
      }}>
        {[
          { label: 'Requests, all time', value: counts.all, tone: 'plain' as const },
          { label: 'Waiting on us', value: (counts.new ?? 0) + (counts.reviewing ?? 0), tone: 'plain' as const },
          { label: 'We had nothing to show', value: counts.unmet, tone: 'warn' as const },
          { label: 'Housed', value: counts.housed ?? 0, tone: 'good' as const },
        ].map(s => (
          <div key={s.label} style={{
            background: s.tone === 'warn' ? '#fffbeb' : '#fff',
            border: `1px solid ${s.tone === 'warn' ? '#fde68a' : LINE}`,
            borderRadius: 12, padding: '15px 17px',
          }}>
            <div style={{
              fontSize: 25, fontWeight: 700, letterSpacing: '-0.03em',
              color: s.tone === 'warn' ? '#92400e' : s.tone === 'good' ? '#166534' : INK,
            }}>
              {s.value}
            </div>
            <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* ── FILTERS + SEARCH ── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16,
        flexWrap: 'wrap', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map(f => {
            const on = filter === f.id
            const n = counts[f.id] ?? 0
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                style={{
                  fontSize: 12.5, fontWeight: 600, padding: '8px 13px', borderRadius: 20,
                  cursor: 'pointer', minHeight: 36,
                  background: on ? TEAL : '#fff',
                  color: on ? '#fff' : MUTED,
                  border: `1.5px solid ${on ? TEAL : LINE}`,
                }}
              >
                {f.label}
                <span style={{ opacity: on ? 0.75 : 0.6, marginLeft: 6 }}>{n}</span>
              </button>
            )
          })}
        </div>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Name, email, school…"
          style={{
            fontFamily: 'inherit', fontSize: 14, padding: '9px 13px', borderRadius: 9,
            border: `1.5px solid ${LINE}`, outline: 'none', minWidth: 210, color: INK,
          }}
        />
      </div>

      {/* ── LIST ── */}
      {error && (
        <div style={{
          background: '#fff1f2', border: '1px solid #fecdd3', color: '#9f1239',
          fontSize: 13.5, borderRadius: 10, padding: '12px 15px', marginBottom: 14,
        }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '60px 0', textAlign: 'center', color: MUTED, fontSize: 14 }}>
          Loading requests…
        </div>
      ) : visible.length === 0 ? (
        <div style={{
          background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12,
          padding: '48px 24px', textAlign: 'center',
        }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: INK, marginBottom: 6 }}>
            {requests.length === 0 ? 'No requests yet' : 'Nothing in this view'}
          </div>
          <div style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>
            {requests.length === 0
              ? <>Requests land here the moment a student finishes the form at /looking.</>
              : <>Try another filter, or clear the search.</>}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 9 }}>
          {visible.map(r => (
            <button
              key={r.id}
              type="button"
              onClick={() => setOpenId(r.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 14, textAlign: 'left', width: '100%',
                background: '#fff', border: `1px solid ${r.match_count === 0 ? '#fde68a' : LINE}`,
                borderRadius: 12, padding: '14px 16px', cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              <div style={{
                width: 38, height: 38, borderRadius: '50%', background: '#e6f1f3', color: TEAL,
                display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, flexShrink: 0,
              }}>
                {initials(r)}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 3 }}>
                  <span style={{ fontSize: 14.5, fontWeight: 600, color: INK }}>
                    {[r.first_name, r.last_name].filter(Boolean).join(' ')}
                  </span>
                  <StatusBadge status={r.status} />
                  {r.match_count === 0 && r.status !== 'housed' && r.status !== 'closed' && <UnmetBadge />}
                </div>
                <div style={{
                  fontSize: 13, color: MUTED, overflow: 'hidden',
                  textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {summarizeRequest(r)}
                </div>
              </div>

              <div style={{ textAlign: 'right', flexShrink: 0, fontSize: 12, color: '#9b9b9b' }}>
                <div>{timeAgo(r.created_at)}</div>
                <div style={{ marginTop: 2 }}>
                  {r.match_count > 0 ? `${r.match_count} shown` : '—'}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {open && (
        <Panel
          req={open}
          onClose={() => setOpenId(null)}
          onSaved={updated => setRequests(rs => rs.map(r => (r.id === updated.id ? updated : r)))}
        />
      )}
    </div>
  )
}
