'use client'

import { useState, useEffect, use, useCallback } from 'react'
import { supabase, getCurrentUser } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import {
  getLeaseById, getLeaseStatus, formatLeaseDate, getLeaseDocumentSignedUrl,
  addLeaseDocument, deleteLeaseDocument,
} from '@/lib/leases'
import type { Lease, LeaseStatus, LeaseDocument } from '@/lib/leases'
import { fmtCurrency } from '@/lib/payments'
import {
  getInspectionsForLease, createInspectionFromLease, computeTotals, fmtMoney,
  type Inspection,
} from '@/lib/inspections'
import Link from 'next/link'
import AmendmentsTab from '@/components/leases/AmendmentsTab'
import PageSkeleton from '@/components/loading/PageSkeleton'

const STATUS_META: Record<LeaseStatus, { label: string; color: string; bg: string; border: string }> = {
  upcoming: { label: 'Upcoming', color: '#3b82f6', bg: 'rgba(59,130,246,0.08)',  border: 'rgba(59,130,246,0.25)' },
  current:  { label: 'Current',  color: '#10b981', bg: 'rgba(16,185,129,0.08)',  border: 'rgba(16,185,129,0.25)' },
  past:     { label: 'Past',     color: '#6b7280', bg: 'rgba(107,114,128,0.08)', border: 'rgba(107,114,128,0.25)' },
}

type Tab = 'overview' | 'tenants' | 'documents' | 'amendments' | 'moveout'

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview',   label: 'Overview' },
  { id: 'tenants',    label: 'Tenants' },
  { id: 'documents',  label: 'Documents' },
  // Mid-tenancy changes sit next to the paperwork, not in Financials, even
  // though they usually carry money. The amendment is the agreement; the charge
  // it gives rise to is still an ordinary line item in Financials. See the note
  // at the top of AmendmentsTab.
  { id: 'amendments', label: 'Amendments' },
  { id: 'moveout',    label: 'Move-out' },
]

/**
 * The lease hub — the tenancy: who lives there, the paperwork, the move-out.
 *
 * Money deliberately isn't here. Rent, deposits and one-off charges all live in
 * Financials, so there is exactly one place to answer "what is owed" and one
 * place to record a payment; a landlord reconciling a month shouldn't have to
 * remember which lease they were standing in. This page links straight into that
 * lease's ledger, and Financials links back here.
 */
export default function LeaseHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ leaseId: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const { leaseId } = use(params)
  const { tab: tabParam } = use(searchParams)
  const router = useRouter()

  const [tab, setTab] = useState<Tab>(
    TABS.some(t => t.id === tabParam) ? (tabParam as Tab) : 'overview'
  )
  const [lease, setLease] = useState<Lease | null>(null)
  const [loading, setLoading] = useState(true)
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})

  // Checkout inspections covering this lease
  const [inspections, setInspections] = useState<Inspection[]>([])
  const [creatingInspection, setCreatingInspection] = useState(false)

  // Whether rent is being tracked for this lease, and where its ledger lives.
  // The numbers themselves belong to Financials — this page only points at them.
  const [planId, setPlanId] = useState<string | null>(null)
  const [planChecked, setPlanChecked] = useState(false)

  const [pageError, setPageError] = useState('')

  // The Amendments tab's own data is loaded by the tab itself. The page needs
  // only three things for it: how many there are (for the badge, so a landlord
  // sees an unsigned document without opening the tab), the street address, and
  // their own name — a lease amendment has to name both parties and the
  // premises, and `lease.property` carries neither the address nor the name.
  const [amendmentCount, setAmendmentCount] = useState(0)
  const [propertyAddress, setPropertyAddress] = useState('')
  const [landlordName, setLandlordName] = useState<string | null>(null)

  // Documents
  const [docFile, setDocFile] = useState<File | null>(null)
  const [docName, setDocName] = useState('')
  const [docUploading, setDocUploading] = useState(false)

  useEffect(() => { document.title = 'Lease — Landlord | HomeHive' }, [])

  // Keep the tab in the URL so a lease view can be linked or refreshed in place.
  const selectTab = (next: Tab) => {
    setTab(next)
    const url = next === 'overview'
      ? `/landlord/leases/${leaseId}`
      : `/landlord/leases/${leaseId}?tab=${next}`
    window.history.replaceState(null, '', url)
  }

  const signDocs = useCallback(async (docs: LeaseDocument[]) => {
    const results = await Promise.all(
      docs.map(async d => ({ id: d.id, url: await getLeaseDocumentSignedUrl(d.storage_path) }))
    )
    const map: Record<string, string> = {}
    results.forEach(r => { if (r.url) map[r.id] = r.url })
    setSignedUrls(map)
  }, [])

  const loadAmendmentContext = useCallback(async (userId: string, propertyId: string, id: string) => {
    const [{ count }, { data: property }, { data: profile }] = await Promise.all([
      supabase.from('lease_amendments').select('id', { count: 'exact', head: true }).eq('lease_id', id),
      supabase.from('properties').select('address, name').eq('id', propertyId).maybeSingle(),
      // `full_name` only. `profiles` has no `first_name`, and selecting a column
      // that does not exist nulls the whole row — the bug that silently killed
      // every landlord rent email once already.
      supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
    ])
    setAmendmentCount(count ?? 0)
    setPropertyAddress(property?.address || property?.name || '')
    setLandlordName(profile?.full_name ?? null)
  }, [])

  const loadPlan = useCallback(async (id: string) => {
    const { data } = await supabase
      .from('payment_plans').select('id').eq('lease_id', id).maybeSingle()
    setPlanId(data?.id ?? null)
    setPlanChecked(true)
  }, [])

  useEffect(() => {
    getCurrentUser().then(user => {
      if (!user) { router.push('/login'); return }
      getLeaseById(leaseId).then(data => {
        if (!data || data.owner_id !== user.id) { router.push('/landlord/leases'); return }
        setLease(data)
        setLoading(false)
        signDocs(data.documents || [])
        getInspectionsForLease(leaseId).then(setInspections)
        loadPlan(leaseId)
        loadAmendmentContext(user.id, data.property_id, leaseId)
      })
    })
  }, [leaseId, router, signDocs, loadPlan, loadAmendmentContext])

  const refreshLease = async () => {
    const data = await getLeaseById(leaseId)
    if (data) { setLease(data); signDocs(data.documents || []) }
  }

  async function startInspection() {
    if (!lease) return
    setCreatingInspection(true)
    const user = await getCurrentUser()
    if (!user) { setCreatingInspection(false); return }

    const { id, error } = await createInspectionFromLease(
      user.id,
      {
        id: lease.id,
        property_id: lease.property_id,
        start_date: lease.start_date,
        end_date: lease.end_date,
        unit_number: lease.unit_number,
        tenants: lease.tenants.map(t => ({ tenant_id: t.tenant_id, name: t.name, email: t.email })),
      },
      lease.property?.name
    )
    setCreatingInspection(false)
    if (error || !id) { setPageError('Could not start the inspection. Please try again.'); return }
    router.push(`/landlord/inspections/${id}`)
  }

  async function uploadDoc() {
    if (!docFile) return
    setDocUploading(true)
    const { error } = await addLeaseDocument(leaseId, docFile, docName || docFile.name)
    setDocUploading(false)
    if (error) { setPageError('Upload failed. Please try again.'); return }
    setDocFile(null); setDocName('')
    await refreshLease()
  }

  async function removeDoc(doc: LeaseDocument) {
    if (!confirm(`Delete "${doc.name}"?`)) return
    const { error } = await deleteLeaseDocument(doc)
    if (error) { setPageError('Could not delete that document.'); return }
    await refreshLease()
  }

  if (loading) {
    return (
      // The page's own wait, once its chunk is warm and only the query is
      // outstanding. Same scaffolding the route fallback used, so the two
      // halves of the wait are one continuous state rather than a grey
      // screen followed by a different grey screen.
      <PageSkeleton variant="detail" label="this lease" />
    )
  }
  if (!lease) return null

  const status = getLeaseStatus(lease.start_date, lease.end_date)
  const meta = STATUS_META[status]

  const today = new Date()

  const daysToEnd = Math.ceil(
    (new Date(lease.end_date + 'T00:00:00').getTime() - today.setHours(0, 0, 0, 0)) / 86_400_000
  )
  const endingSoon = status === 'current' && daysToEnd <= 60 && daysToEnd >= 0
  const openInspection = inspections.find(i => i.status !== 'settled')
  const inspectionTotals = openInspection ? computeTotals(openInspection) : null

  const counts: Record<Tab, number | null> = {
    overview: null,
    tenants: lease.tenants.length || null,
    documents: lease.documents.length || null,
    amendments: amendmentCount || null,
    moveout: inspections.length || null,
  }

  // Where this lease's money lives. Everything monetary is one link away.
  const financialsHref = planId ? `/landlord/financials?plan=${planId}` : '/landlord/financials'

  return (
    <>
      <style>{CSS}</style>
      <div className="lh-wrap">
        {/* ── Breadcrumb ── */}
        <div className="lh-crumb">
          <Link href="/landlord/leases">Leases</Link> › {lease.property?.name || 'Lease'}
        </div>

        {/* ── Sticky identity header ── */}
        <div className="lh-head">
          <div className="lh-head-main">
            <div>
              <h1 className="lh-title">{lease.property?.name || 'Lease'}</h1>
              <div className="lh-sub">
                {lease.unit_number && <span className="lh-unit">{lease.unit_number}</span>}
                {formatLeaseDate(lease.start_date)} – {formatLeaseDate(lease.end_date)}
                {lease.rent_amount ? ` · ${fmtCurrency(lease.rent_amount)}/mo` : ''}
              </div>
            </div>
            <div className="lh-head-actions">
              {lease.is_demo && <span className="lh-demo-chip">DEMO</span>}
              <span className="lh-status" style={{ color: meta.color, background: meta.bg, borderColor: meta.border }}>
                {meta.label}
              </span>
              <Link href={`/landlord/leases/${leaseId}/edit`} className="btn-ghost">Edit lease</Link>
            </div>
          </div>

          {/* Key figures — the tenancy at a glance. Rent collection lives in
              Financials, so the only money here is the term on the lease. */}
          <div className="lh-figs">
            <Fig label="Rent on lease" value={lease.rent_amount ? `${fmtCurrency(lease.rent_amount)}/mo` : '—'} />
            <Fig label="Tenants" value={String(lease.tenants.length)} />
            <Fig label="Documents" value={String(lease.documents.length)} />
            <Fig
              label={status === 'past' ? 'Ended' : status === 'upcoming' ? 'Starts in' : 'Days remaining'}
              value={
                status === 'past'
                  ? formatLeaseDate(lease.end_date)
                  : status === 'upcoming'
                    ? formatLeaseDate(lease.start_date)
                    : `${Math.max(0, daysToEnd)}`
              }
              tone={endingSoon ? 'bad' : undefined}
            />
          </div>

          {/* ── Tabs ── */}
          <div className="lh-tabs">
            {TABS.map(t => (
              <button
                key={t.id}
                className={`lh-tab${tab === t.id ? ' active' : ''}`}
                onClick={() => selectTab(t.id)}
              >
                {t.label}
                {counts[t.id] !== null && (
                  <span className="lh-count">{counts[t.id]}</span>
                )}
              </button>
            ))}
            {!lease.is_demo && (
              <Link href={financialsHref} className="lh-tab lh-tab-out">
                Financials ↗
              </Link>
            )}
          </div>
        </div>

        {/* A demo lease is a rehearsal of the product, not a tenancy. Said here
            rather than only in the money card, because every figure below —
            rent on the lease, the term, the move-out — reads differently once
            you know nobody is being billed. */}
        {lease.is_demo && (
          <div className="lh-demo">
            <strong>Demo lease.</strong> Nothing is charged on this tenancy: it collects no rent,
            can&apos;t hold a payment plan, and is left out of Financials so it doesn&apos;t move
            your real numbers. It is here to try the lease flow out.
            <Link href={`/landlord/leases/${leaseId}/edit`} className="lnk" style={{ marginLeft: 6 }}>
              Make it a real lease
            </Link>
          </div>
        )}

        {pageError && <div className="alert-err">{pageError}</div>}

        {/* ══ OVERVIEW ══ */}
        {tab === 'overview' && (
          <>
            {/* What needs attention, if anything */}
            {(endingSoon || openInspection) && (
              <div className="card">
                <div className="card-hd"><span className="card-title">Needs attention</span></div>
                <div className="card-bd">
                  {endingSoon && (
                    <Action
                      tone="warn"
                      title={`Lease ends in ${daysToEnd} day${daysToEnd !== 1 ? 's' : ''}`}
                      body="Time to renew, re-list the property, or line up the move-out inspection."
                      cta="Start move-out"
                      onClick={() => selectTab('moveout')}
                    />
                  )}
                  {openInspection && inspectionTotals && (
                    <Action
                      tone="warn"
                      title={
                        openInspection.status === 'draft'
                          ? 'Move-out inspection in draft'
                          : `${inspectionTotals.outstandingCount} deposit${inspectionTotals.outstandingCount !== 1 ? 's' : ''} still to settle`
                      }
                      body={
                        openInspection.status === 'draft'
                          ? 'Finish logging findings, then finalize to start tracking refunds.'
                          : `${fmtMoney(inspectionTotals.outstandingRefunds)} still to return to tenants.`
                      }
                      cta="Open inspection"
                      href={`/landlord/inspections/${openInspection.id}`}
                    />
                  )}
                </div>
              </div>
            )}

            <div className="lh-cols">
              <div className="card">
                <div className="card-hd"><span className="card-title">Lease terms</span></div>
                <div className="card-bd">
                  <Row label="Property" value={
                    lease.property
                      ? <Link href={`/landlord/listings/${lease.property.slug}`} className="lnk">{lease.property.name}</Link>
                      : '—'
                  } />
                  <Row label="Unit / room" value={lease.unit_number || '—'} />
                  <Row label="Term" value={`${formatLeaseDate(lease.start_date)} – ${formatLeaseDate(lease.end_date)}`} />
                  <Row label="Rent on lease" value={lease.rent_amount ? `${fmtCurrency(lease.rent_amount)}/mo` : '—'} />
                  {lease.notes && <Row label="Notes" value={<span className="notes">{lease.notes}</span>} />}
                </div>
              </div>

              <div className="card">
                <div className="card-hd"><span className="card-title">Money</span></div>
                <div className="card-bd">
                  {lease.is_demo ? (
                    <div className="empty-inline">
                      No money is tracked on a demo lease, and none can be: rent collection is
                      blocked for it and it is excluded from Financials, so the portfolio totals
                      stay true to the leases that really bill. Turn off the demo flag on the
                      lease if rent should actually be collected here.
                      <Link href={`/landlord/leases/${leaseId}/edit`} className="btn-ghost" style={{ marginTop: 12, display: 'inline-block' }}>
                        Edit lease
                      </Link>
                    </div>
                  ) : !planChecked ? (
                    <div className="empty-inline">Checking rent setup…</div>
                  ) : planId ? (
                    <div className="empty-inline">
                      Rent, deposits and one-off charges for this tenancy are tracked in
                      Financials — schedule, who has paid, reminders and receipts all in one
                      ledger.
                      <Link href={financialsHref} className="btn-dark" style={{ marginTop: 12, display: 'inline-block' }}>
                        Open the ledger →
                      </Link>
                    </div>
                  ) : (
                    <div className="empty-inline">
                      Rent isn&apos;t being tracked for this lease yet. Set up a plan in Financials
                      to schedule rent, see who has paid, and record deposits and one-off charges.
                      <Link href={`/landlord/financials/new?lease=${leaseId}`} className="btn-dark" style={{ marginTop: 12, display: 'inline-block' }}>
                        Set up rent collection
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="lh-cols">
              <div className="card">
                <div className="card-hd">
                  <span className="card-title">Tenants ({lease.tenants.length})</span>
                  <button className="lnk-btn" onClick={() => selectTab('tenants')}>Manage →</button>
                </div>
                <div className="card-bd">
                  {lease.tenants.length === 0 ? (
                    <div className="empty-inline">No tenants on this lease yet.</div>
                  ) : lease.tenants.map(t => (
                    <div key={t.id} className="person">
                      <div className="avatar">{(t.name || t.email || '?').slice(0, 2).toUpperCase()}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="person-name">{t.name || '—'}</div>
                        {t.email && <div className="person-sub">{t.email}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card">
                <div className="card-hd">
                  <span className="card-title">Documents ({lease.documents.length})</span>
                  <button className="lnk-btn" onClick={() => selectTab('documents')}>Manage →</button>
                </div>
                <div className="card-bd">
                  {lease.documents.length === 0 ? (
                    <div className="empty-inline">
                      No signed lease or agreements uploaded yet.
                    </div>
                  ) : lease.documents.slice(0, 4).map(d => (
                    <div key={d.id} className="doc">
                      <span>📄</span>
                      <span className="doc-name">{d.name}</span>
                      {signedUrls[d.id] && (
                        <a href={signedUrls[d.id]} target="_blank" rel="noopener noreferrer" className="lnk">Open</a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {/* ══ TENANTS ══ */}
        {tab === 'tenants' && (
          <>
            <div className="card">
              <div className="card-hd"><span className="card-title">On the lease ({lease.tenants.length})</span></div>
              <div className="card-bd">
                {lease.tenants.length === 0 ? (
                  <div className="empty-inline">
                    No tenants assigned. <Link href={`/landlord/leases/${leaseId}/edit`} className="lnk">Edit the lease</Link> to add them.
                  </div>
                ) : lease.tenants.map(t => (
                  <div key={t.id} className="person">
                    <div className="avatar">{(t.name || t.email || '?').slice(0, 2).toUpperCase()}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="person-name">{t.name || '—'}</div>
                      {t.email && <div className="person-sub">{t.email}</div>}
                    </div>
                    {t.tenant_id && <Link href="/landlord/tenants" className="lnk">Tenant record →</Link>}
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-hd"><span className="card-title">Who pays</span></div>
              <div className="card-bd">
                <div className="empty-inline">
                  {lease.is_demo
                    ? 'Nobody pays on a demo lease — the people above are recorded as tenants, but no rent is scheduled and no charge can be raised against them.'
                    : <>Payers, what each one owes each month, and ending someone&apos;s obligation
                       early are all handled in Financials, alongside the schedule they affect.</>}
                  {!lease.is_demo && (
                    <Link href={financialsHref} className="btn-dark" style={{ marginTop: 12, display: 'inline-block' }}>
                      {planId ? 'Open the ledger \u2192' : 'Go to Financials \u2192'}
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* ══ DOCUMENTS ══ */}
        {tab === 'documents' && (
          <div className="card">
            <div className="card-hd"><span className="card-title">Lease documents ({lease.documents.length})</span></div>
            <div className="card-bd">
              <div className="hint" style={{ marginBottom: 14 }}>
                Signed lease, addenda, house rules, move-in condition reports — anything tied to this
                tenancy. Files are private; links you open expire after an hour.
              </div>

              {lease.documents.length === 0 ? (
                <div className="empty-inline">Nothing uploaded yet.</div>
              ) : lease.documents.map(d => (
                <div key={d.id} className="doc">
                  <span>📄</span>
                  <span className="doc-name">{d.name}</span>
                  <span className="doc-date">{new Date(d.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  {signedUrls[d.id]
                    ? <a href={signedUrls[d.id]} target="_blank" rel="noopener noreferrer" className="lnk">Download</a>
                    : <span className="person-sub">Loading…</span>}
                  <button className="btn-danger-sm" onClick={() => removeDoc(d)}>Delete</button>
                </div>
              ))}

              <div className="panel" style={{ marginTop: 16 }}>
                <div className="panel-title">Upload a document</div>
                <div className="grid2">
                  <Field label="File">
                    <input className="inp" type="file" onChange={e => {
                      const f = e.target.files?.[0] ?? null
                      setDocFile(f)
                      if (f && !docName) setDocName(f.name.replace(/\.[^.]+$/, ''))
                    }} />
                  </Field>
                  <Field label="Display name">
                    <input className="inp" value={docName} onChange={e => setDocName(e.target.value)} placeholder="Signed lease agreement" />
                  </Field>
                </div>
                <button className="btn-dark" disabled={!docFile || docUploading} onClick={uploadDoc}>
                  {docUploading ? 'Uploading…' : 'Upload'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ══ AMENDMENTS ══ */}
        {tab === 'amendments' && (
          <AmendmentsTab
            leaseId={lease.id}
            tenants={lease.tenants.map(t => ({ id: t.id, name: t.name, email: t.email }))}
            isDemo={lease.is_demo}
            leaseStart={lease.start_date}
            leaseEnd={lease.end_date}
            landlordName={landlordName}
            propertyAddress={propertyAddress || lease.property?.name || 'the premises'}
            unitNumber={lease.unit_number}
          />
        )}

        {/* ══ MOVE-OUT ══ */}
        {tab === 'moveout' && (
          <div className="card">
            <div className="card-hd">
              <span className="card-title">Move-out inspections</span>
              {inspections.length > 0 && (
                <button className="btn-dark-sm" onClick={startInspection} disabled={creatingInspection}>
                  {creatingInspection ? 'Starting…' : '+ New inspection'}
                </button>
              )}
            </div>
            <div className="card-bd">
              {inspections.length === 0 ? (
                <div className="empty-inline">
                  {status === 'past'
                    ? 'This lease has ended. Generate a move-out report to log findings, attach photos, split costs across tenants and reconcile deposits.'
                    : 'When the tenancy ends, generate a move-out report — findings with photos and costs, charged to the right tenants, with deposits reconciled.'}
                  {' '}Other leases on this property can be linked to the same report.
                  <button className="btn-dark" style={{ marginTop: 14, display: 'block' }} onClick={startInspection} disabled={creatingInspection}>
                    {creatingInspection ? 'Starting…' : 'Start checkout inspection'}
                  </button>
                </div>
              ) : inspections.map(ins => {
                const t = computeTotals(ins)
                return (
                  <div key={ins.id} className="person">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="person-name">
                        {ins.title || 'Move-out inspection'}
                        <span className={`chip chip-${ins.status === 'settled' ? 'active' : ins.status === 'finalized' ? 'terminated' : 'completed'}`}>
                          {ins.status === 'settled' ? 'Settled' : ins.status === 'finalized' ? 'Awaiting refunds' : 'Draft'}
                        </span>
                      </div>
                      <div className="person-sub">
                        {ins.items.length} finding{ins.items.length !== 1 ? 's' : ''} ·{' '}
                        {ins.parties.length} tenant{ins.parties.length !== 1 ? 's' : ''} ·{' '}
                        {fmtMoney(t.chargeable)} charged
                        {ins.status !== 'draft' && t.outstandingRefunds > 0
                          ? ` · ${fmtMoney(t.outstandingRefunds)} still to refund`
                          : ` · ${fmtMoney(t.totalRefunds)} refundable`}
                      </div>
                    </div>
                    <Link href={`/checkout-report/${ins.share_token}`} target="_blank" rel="noopener noreferrer" className="lnk">Report ↗</Link>
                    <Link href={`/landlord/inspections/${ins.id}`} className="lnk">Open →</Link>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// ─── Small pieces ────────────────────────────────────────────────────────────

function Fig({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="fig">
      <div className="fig-label">{label}</div>
      <div className={`fig-val${tone ? ` ${tone}` : ''}`}>{value}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <span className="row-value">{value}</span>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="field"><label className="lbl">{label}</label>{children}</div>
}

function Action({
  tone, title, body, cta, onClick, href,
}: {
  tone: 'bad' | 'warn'
  title: string
  body: string
  cta: string
  onClick?: () => void
  href?: string
}) {
  return (
    <div className={`action ${tone}`}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="action-title">{title}</div>
        <div className="action-body">{body}</div>
      </div>
      {href
        ? <Link href={href} className="btn-ghost">{cta}</Link>
        : <button className="btn-ghost" onClick={onClick}>{cta}</button>}
    </div>
  )
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  .lh-wrap { max-width: 1000px; margin: 0 auto; padding: 26px 20px 90px; font-family: 'DM Sans', sans-serif; }
  .lh-crumb { font-size: 13px; color: #64748b; margin-bottom: 14px; }
  .lh-crumb a { color: #10b981; text-decoration: none; }
  .lh-crumb a:hover { text-decoration: underline; }

  .lh-head { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 14px; padding: 20px 22px 0; margin-bottom: 18px; }
  .lh-head-main { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  .lh-title { font-size: 23px; font-weight: 700; color: #0f172a; letter-spacing: -0.4px; }
  .lh-sub { font-size: 13px; color: #64748b; margin-top: 4px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .lh-unit { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: #eef2f7; color: #475569; padding: 2px 8px; border-radius: 5px; }
  .lh-head-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .lh-status { font-size: 12px; font-weight: 700; padding: 4px 13px; border-radius: 20px; border: 1px solid; }
  .lh-demo-chip { font-size: 11px; font-weight: 700; letter-spacing: 0.3px; padding: 4px 11px; border-radius: 20px; color: #a16207; background: rgba(234,179,8,0.12); border: 1px solid rgba(234,179,8,0.3); }
  .lh-demo { background: #fffbeb; border: 1px solid rgba(234,179,8,0.35); color: #713f12; border-radius: 9px; padding: 12px 15px; font-size: 13px; line-height: 1.6; margin-bottom: 14px; }
  .lh-demo strong { font-weight: 700; }

  .lh-figs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 18px 0 4px; }
  .fig { border-left: 2px solid #e2e8f0; padding-left: 12px; }
  .fig-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #94a3b8; margin-bottom: 3px; }
  .fig-val { font-size: 16px; font-weight: 700; color: #0f172a; }
  .fig-val.good { color: #059669; }
  .fig-val.bad { color: #dc2626; }

  .lh-tabs { display: flex; gap: 2px; margin-top: 16px; border-top: 1px solid #f1f5f9; overflow-x: auto; }
  .lh-tab { background: none; border: none; border-bottom: 2px solid transparent; padding: 12px 15px; font-size: 13.5px; font-weight: 500; color: #64748b; cursor: pointer; font-family: inherit; white-space: nowrap; display: flex; align-items: center; gap: 6px; }
  .lh-tab:hover { color: #0f172a; }
  .lh-tab.active { color: #0f172a; font-weight: 700; border-bottom-color: #0f172a; }
  .lh-count { background: #eef2f7; color: #64748b; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 10px; }
  .lh-count.bad { background: #fee2e2; color: #991b1b; }
  /* Money isn't a tab here — it's a link out to Financials, sitting where the
     Payments tab used to be so the habit still lands somewhere sensible. */
  .lh-tab-out { margin-left: auto; text-decoration: none; color: #0284c7; font-weight: 600; }
  .lh-tab-out:hover { color: #0369a1; }

  .lh-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }

  .card { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; margin-bottom: 16px; }
  .card-hd { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 13px 18px; border-bottom: 1px solid #f1f5f9; }
  .card-title { font-size: 12px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.6px; }
  .card-bd { padding: 16px 18px; }

  .row { display: flex; justify-content: space-between; gap: 14px; padding: 8px 0; border-bottom: 1px solid #f8fafc; font-size: 13.5px; }
  .row:last-child { border-bottom: none; }
  .row-label { color: #64748b; flex-shrink: 0; }
  .row-value { color: #0f172a; font-weight: 500; text-align: right; }
  .notes { white-space: pre-wrap; font-weight: 400; color: #475569; font-size: 13px; }


  .person { display: flex; align-items: center; gap: 11px; padding: 10px 0; border-bottom: 1px solid #f8fafc; }
  .person:last-child { border-bottom: none; }
  .avatar { width: 34px; height: 34px; border-radius: 50%; background: rgba(16,185,129,0.14); color: #10b981; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; flex-shrink: 0; }
  .person-name { font-size: 13.5px; font-weight: 600; color: #0f172a; display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .person-sub { font-size: 11.5px; color: #94a3b8; margin-top: 1px; }

  .chip { font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 20px; text-transform: uppercase; letter-spacing: 0.4px; }
  .chip-active { background: #dcfce7; color: #166534; }
  .chip-terminated { background: #fce7f3; color: #9d174d; }
  .chip-completed { background: #f1f5f9; color: #475569; }

  .doc { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid #f8fafc; font-size: 13.5px; }
  .doc:last-child { border-bottom: none; }
  .doc-name { flex: 1; font-weight: 500; color: #0f172a; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .doc-date { font-size: 11.5px; color: #94a3b8; white-space: nowrap; }

  .action { display: flex; align-items: center; gap: 14px; padding: 12px 14px; border-radius: 10px; margin-bottom: 10px; }
  .action:last-child { margin-bottom: 0; }
  .action.bad { background: #fef2f2; border: 1px solid #fecaca; }
  .action.warn { background: #fffbeb; border: 1px solid #fde68a; }
  .action-title { font-size: 13.5px; font-weight: 700; color: #0f172a; }
  .action-body { font-size: 12px; color: #64748b; margin-top: 2px; line-height: 1.5; }

  .lnk { color: #10b981; text-decoration: none; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  .lnk:hover { text-decoration: underline; }
  .lnk-btn { background: none; border: none; color: #10b981; font-size: 12.5px; font-weight: 600; cursor: pointer; font-family: inherit; }
  .lnk-btn:hover { text-decoration: underline; }

  .btn-dark { background: #0f172a; color: #34d399; border: none; border-radius: 8px; padding: 10px 18px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; text-decoration: none; }
  .btn-dark:disabled { opacity: .5; cursor: not-allowed; }
  .btn-dark-sm { background: #0f172a; color: #34d399; border: none; border-radius: 7px; padding: 6px 13px; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; }
  .btn-ghost { background: #fff; color: #475569; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 8px 14px; font-size: 12.5px; font-weight: 600; cursor: pointer; font-family: inherit; text-decoration: none; white-space: nowrap; }
  .btn-ghost:hover { border-color: #94a3b8; }
  .btn-danger-sm { background: none; border: 1px solid #fca5a5; color: #dc2626; border-radius: 6px; padding: 3px 10px; font-size: 11px; font-weight: 600; cursor: pointer; font-family: inherit; white-space: nowrap; }
  .btn-danger-sm:hover { background: #fef2f2; }

  .panel { background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 10px; padding: 15px; margin-top: 12px; }
  .panel-title { font-size: 13px; font-weight: 700; color: #0f172a; margin-bottom: 12px; }

  .field { margin-bottom: 12px; }
  .lbl { display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 5px; }
  .inp { width: 100%; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; font-size: 13.5px; color: #0f172a; font-family: inherit; background: #fff; outline: none; }
  .inp:focus { border-color: #10b981; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

  .hint { font-size: 12px; color: #94a3b8; line-height: 1.55; }
  .empty-inline { font-size: 13px; color: #94a3b8; line-height: 1.6; }

  .alert-err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; border-radius: 9px; padding: 11px 15px; font-size: 13px; margin-bottom: 14px; }

  @media (max-width: 820px) {
    .lh-cols, .grid2 { grid-template-columns: 1fr; }
    .lh-figs { grid-template-columns: repeat(2, 1fr); }
  }
`
