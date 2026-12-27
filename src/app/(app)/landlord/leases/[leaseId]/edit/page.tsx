'use client'

import { useState, useEffect, use } from 'react'
import { getCurrentUser } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { getLeaseById, updateLease, addLeaseDocument, deleteLeaseDocument, getLeaseDocumentSignedUrl } from '@/lib/leases'
import { getOwnerPropertyOptions, type PropertyOption } from '@/lib/properties'
import { getTenantsByOwner, type Tenant } from '@/lib/tenants'
import type { Lease, TenantInput, LeaseDocument } from '@/lib/leases'
import Link from 'next/link'
import PageSkeleton from '@/components/loading/PageSkeleton'

export default function EditLeasePage({ params }: { params: Promise<{ leaseId: string }> }) {
  const { leaseId } = use(params)
  const router = useRouter()
  const [lease, setLease] = useState<Lease | null>(null)
  const [properties, setProperties] = useState<PropertyOption[]>([])
  const [allTenants, setAllTenants] = useState<Tenant[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const [form, setForm] = useState({
    property_id: '',
    unit_number: '',
    start_date: '',
    end_date: '',
    rent_amount: '',
    notes: '',
    is_demo: false,
  })

  const [existingDocs, setExistingDocs] = useState<LeaseDocument[]>([])
  const [pendingDocs, setPendingDocs] = useState<{ file: File; name: string }[]>([])
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})
  const [tenants, setTenants] = useState<TenantInput[]>([])
  const [tenantSearch, setTenantSearch] = useState('')
  const [showTenantSearch, setShowTenantSearch] = useState(false)

  useEffect(() => { document.title = 'Edit Lease — Landlord | HomeHive' }, [])

  useEffect(() => {
    getCurrentUser().then(user => {
      if (!user) { router.push('/login'); return }
      Promise.all([
        getLeaseById(leaseId),
        getOwnerPropertyOptions(user.id),
        getTenantsByOwner(user.id),
      ]).then(([leaseData, props, ts]) => {
        if (!leaseData || leaseData.owner_id !== user.id) {
          router.push('/landlord/leases')
          return
        }
        setLease(leaseData)
        setProperties(props)
        setAllTenants(ts)
        setForm({
          property_id: leaseData.property_id,
          unit_number: leaseData.unit_number || '',
          start_date: leaseData.start_date,
          end_date: leaseData.end_date,
          rent_amount: leaseData.rent_amount?.toString() || '',
          notes: leaseData.notes || '',
          is_demo: leaseData.is_demo ?? false,
        })
        setExistingDocs(leaseData.documents || [])
        // Generate signed URLs for all existing docs
        Promise.all(
          (leaseData.documents || []).map(async d => {
            const url = await getLeaseDocumentSignedUrl(d.storage_path)
            return { id: d.id, url }
          })
        ).then(results => {
          const map: Record<string, string> = {}
          results.forEach(r => { if (r.url) map[r.id] = r.url })
          setSignedUrls(map)
        })
        setTenants(leaseData.tenants.map(t => ({
          tenant_id: t.tenant_id,
          lead_id: t.lead_id,
          name: t.name || '',
          email: t.email || '',
        })))
        setLoading(false)
      })
    })
  }, [leaseId, router])

  const alreadyAddedIds = new Set(tenants.map(t => t.tenant_id).filter(Boolean))

  const filteredTenants = allTenants.filter(t => {
    if (alreadyAddedIds.has(t.id)) return false
    if (!tenantSearch.trim()) return true
    const q = tenantSearch.toLowerCase()
    return (
      t.first_name.toLowerCase().includes(q) ||
      t.last_name?.toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q)
    )
  })

  function addTenant(t: Tenant) {
    setTenants(prev => [...prev, {
      tenant_id: t.id,
      lead_id: t.lead_id,
      name: [t.first_name, t.last_name].filter(Boolean).join(' '),
      email: t.email,
    }])
    setTenantSearch('')
    setShowTenantSearch(false)
  }

  function removeTenant(idx: number) {
    setTenants(prev => prev.filter((_, i) => i !== idx))
  }

  async function handleSave() {
    if (!form.property_id) { setErrorMsg('Please select a property.'); return }
    if (!form.start_date || !form.end_date) { setErrorMsg('Please enter start and end dates.'); return }
    if (form.end_date <= form.start_date) { setErrorMsg('End date must be after start date.'); return }

    setSaving(true)
    setErrorMsg('')
    setSuccessMsg('')

    const { error } = await updateLease(
      leaseId,
      {
        property_id: form.property_id,
        start_date: form.start_date,
        end_date: form.end_date,
        rent_amount: form.rent_amount ? parseInt(form.rent_amount) : null,
        unit_number: form.unit_number || null,
        notes: form.notes || null,
        is_demo: form.is_demo,
        document_url: null,
      },
      tenants
    )

    if (error) {
      setSaving(false)
      // The database refuses to mark a lease demo while its rent schedule is
      // still live — otherwise the lease would look inert here while the
      // reminder cron kept chasing the tenant. Say which action clears it.
      setErrorMsg(
        /demo lease/i.test(error?.message ?? '')
          ? 'This lease still has rent set up. Delete its payment plan in Financials first, then mark it a demo lease — that removes the schedule, charges and late-fee rule with it.'
          : 'Failed to save changes. Please try again.'
      )
      return
    }

    // Upload any new pending documents
    const uploaded: LeaseDocument[] = []
    for (const pd of pendingDocs) {
      const { doc } = await addLeaseDocument(leaseId, pd.file, pd.name)
      if (doc) uploaded.push(doc)
    }

    // Refresh signed URLs for newly uploaded docs
    if (uploaded.length > 0) {
      const newUrls: Record<string, string> = { ...signedUrls }
      await Promise.all(uploaded.map(async d => {
        const url = await getLeaseDocumentSignedUrl(d.storage_path)
        if (url) newUrls[d.id] = url
      }))
      setSignedUrls(newUrls)
      setExistingDocs(prev => [...prev, ...uploaded])
    }

    setPendingDocs([])
    setSaving(false)
    setSuccessMsg('Lease updated!')
  }

  if (loading) {
    return (
      // The page's own wait, once its chunk is warm and only the query is
      // outstanding. Same scaffolding the route fallback used, so the two
      // halves of the wait are one continuous state rather than a grey
      // screen followed by a different grey screen.
      <PageSkeleton variant="form" label="this lease" rows={6} />
    )
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        .edit-wrap { max-width: 680px; margin: 0 auto; padding: 32px 20px 80px; font-family: 'DM Sans', sans-serif; }
        .edit-breadcrumb { font-size: 13px; color: #64748b; margin-bottom: 20px; }
        .edit-breadcrumb a { color: #10b981; text-decoration: none; }
        .edit-breadcrumb a:hover { text-decoration: underline; }
        .edit-title { font-size: 22px; font-weight: 700; color: #0f172a; margin-bottom: 24px; }

        .form-group { margin-bottom: 18px; }
        .form-label { display: block; font-size: 12px; font-weight: 600; color: #334155; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 6px; }
        .form-input { width: 100%; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; font-size: 14px; color: #0f172a; font-family: 'DM Sans', sans-serif; background: #fff; outline: none; transition: border-color 0.15s; }
        .form-input:focus { border-color: #10b981; }
        .form-select { width: 100%; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; font-size: 14px; color: #0f172a; font-family: 'DM Sans', sans-serif; background: #fff; outline: none; cursor: pointer; }
        .form-select:focus { border-color: #10b981; }
        .form-textarea { width: 100%; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; font-size: 14px; color: #0f172a; font-family: 'DM Sans', sans-serif; background: #fff; outline: none; resize: vertical; min-height: 90px; transition: border-color 0.15s; }
        .form-textarea:focus { border-color: #10b981; }

        .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .section-divider { border: none; border-top: 1px solid #e2e8f0; margin: 28px 0; }
        .section-label { font-size: 14px; font-weight: 600; color: #0f172a; margin-bottom: 14px; }
        .demo-toggle { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1.5px solid #e2e8f0; border-radius: 8px; cursor: pointer; }
        .demo-toggle:hover { border-color: #94a3b8; }
        .demo-toggle input { margin-top: 2px; flex-shrink: 0; }
        .demo-toggle strong { display: block; font-size: 14px; color: #0f172a; }
        .demo-hint { display: block; font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 4px; }
        .section-sub { font-size: 12px; color: #94a3b8; margin-bottom: 14px; }

        .tenant-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
        .tenant-row { display: flex; align-items: center; justify-content: space-between; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; }
        .tenant-info { font-size: 14px; color: #0f172a; }
        .tenant-sub { font-size: 12px; color: #94a3b8; margin-top: 2px; }
        .tenant-remove { background: none; border: none; color: #94a3b8; cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 4px; }
        .tenant-remove:hover { color: #ef4444; }

        .btn-add-tenant { background: #fff; border: 1.5px dashed #cbd5e1; border-radius: 8px; padding: 9px 14px; font-size: 13px; font-weight: 500; color: #64748b; cursor: pointer; font-family: 'DM Sans', sans-serif; }
        .btn-add-tenant:hover { border-color: #10b981; color: #10b981; }
        .btn-go-tenants { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 9px 14px; font-size: 13px; font-weight: 500; color: #166534; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: none; display: inline-block; }
        .btn-go-tenants:hover { background: #dcfce7; }

        .tenant-search-box { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 8px; margin-top: 10px; overflow: hidden; }
        .tenant-search-input { width: 100%; border: none; border-bottom: 1px solid #e2e8f0; padding: 10px 12px; font-size: 14px; font-family: 'DM Sans', sans-serif; color: #0f172a; outline: none; }
        .tenant-search-item { padding: 10px 12px; cursor: pointer; font-size: 14px; border-bottom: 1px solid #f1f5f9; }
        .tenant-search-item:last-child { border-bottom: none; }
        .tenant-search-item:hover { background: #f0fdf4; }
        .tenant-search-sub { font-size: 12px; color: #94a3b8; }

        .doc-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
        .doc-row { display: flex; align-items: center; gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 12px; }
        .doc-icon { font-size: 16px; flex-shrink: 0; }
        .doc-name { font-size: 14px; color: #0f172a; flex: 1; font-weight: 500; }
        .doc-name-input { flex: 1; border: none; background: transparent; font-size: 14px; color: #0f172a; font-family: 'DM Sans', sans-serif; outline: none; }
        .doc-filename { font-size: 11px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 120px; }
        .doc-link { font-size: 12px; color: #3b82f6; text-decoration: none; white-space: nowrap; }
        .doc-link:hover { text-decoration: underline; }
        .doc-remove { background: none; border: none; color: #94a3b8; cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 4px; flex-shrink: 0; }
        .doc-remove:hover { color: #ef4444; }
        .btn-add-doc { background: #fff; border: 1.5px dashed #cbd5e1; border-radius: 8px; padding: 9px 14px; font-size: 13px; font-weight: 500; color: #64748b; cursor: pointer; font-family: 'DM Sans', sans-serif; display: inline-block; }
        .btn-add-doc:hover { border-color: #10b981; color: #10b981; }
        .file-hint { font-size: 12px; color: #94a3b8; margin-top: 4px; }

        .form-actions { display: flex; gap: 10px; align-items: center; margin-top: 28px; flex-wrap: wrap; }
        .btn-save { background: #0f172a; color: #34d399; border: none; border-radius: 8px; padding: 11px 24px; font-size: 14px; font-weight: 600; cursor: pointer; font-family: 'DM Sans', sans-serif; }
        .btn-save:disabled { opacity: 0.6; cursor: not-allowed; }
        .btn-save:not(:disabled):hover { background: #1e293b; }
        .btn-cancel { background: #fff; color: #64748b; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 11px 20px; font-size: 14px; font-weight: 500; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: none; display: inline-block; }
        .btn-cancel:hover { border-color: #94a3b8; }

        .alert-success { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 10px 14px; font-size: 13px; color: #166534; margin-bottom: 16px; }
        .alert-error { background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 10px 14px; font-size: 13px; color: #991b1b; margin-bottom: 16px; }

        @media (max-width: 480px) {
          .form-row { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="edit-wrap">
        <div className="edit-breadcrumb">
          <Link href="/landlord/leases">Leases</Link>
          {' › '}
          <Link href={`/landlord/leases/${leaseId}`}>{lease?.property?.name || 'Lease'}</Link>
          {' › '}
          Edit
        </div>

        <h1 className="edit-title">Edit Lease</h1>

        {successMsg && <div className="alert-success">{successMsg}</div>}
        {errorMsg && <div className="alert-error">{errorMsg}</div>}

        <div className="form-group">
          <label className="form-label">Property *</label>
          <select
            className="form-select"
            value={form.property_id}
            onChange={e => setForm(f => ({ ...f, property_id: e.target.value }))}
          >
            <option value="">Select a property...</option>
            {properties.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Unit / Room Number</label>
          <input
            className="form-input"
            type="text"
            value={form.unit_number}
            onChange={e => setForm(f => ({ ...f, unit_number: e.target.value }))}
            placeholder="e.g. 4B, Room 2"
          />
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Start Date *</label>
            <input
              className="form-input"
              type="date"
              value={form.start_date}
              onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))}
            />
          </div>
          <div className="form-group">
            <label className="form-label">End Date *</label>
            <input
              className="form-input"
              type="date"
              value={form.end_date}
              onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))}
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">Monthly Rent ($)</label>
          <input
            className="form-input"
            type="number"
            min="0"
            value={form.rent_amount}
            onChange={e => setForm(f => ({ ...f, rent_amount: e.target.value }))}
            placeholder="e.g. 850"
          />
        </div>

        <div className="form-group">
          <label className="form-label">Notes</label>
          <textarea
            className="form-textarea"
            value={form.notes}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
            placeholder="Any additional notes about this lease..."
          />
        </div>

        <div className="form-group">
          <label className="demo-toggle">
            <input
              type="checkbox"
              checked={form.is_demo}
              onChange={e => setForm(f => ({ ...f, is_demo: e.target.checked }))}
            />
            <span>
              <strong>This is a demo lease</strong>
              <span className="demo-hint">
                For trying the product out. No rent is ever collected on it and it stays out of
                Financials, so your real numbers keep meaning something. A lease that already has
                rent set up has to have its payment plan deleted first.
              </span>
            </span>
          </label>
        </div>

        <div className="form-group">
          <label className="form-label">Documents</label>
          {(existingDocs.length > 0 || pendingDocs.length > 0) && (
            <div className="doc-list">
              {existingDocs.map(d => (
                <div key={d.id} className="doc-row">
                  <span className="doc-icon">📄</span>
                  <span className="doc-name">{d.name}</span>
                  {signedUrls[d.id]
                    ? <a href={signedUrls[d.id]} target="_blank" rel="noopener noreferrer" className="doc-link">View</a>
                    : <span className="doc-filename">...</span>
                  }
                  <button
                    className="doc-remove"
                    onClick={async () => {
                      await deleteLeaseDocument(d)
                      setExistingDocs(prev => prev.filter(x => x.id !== d.id))
                      setSignedUrls(prev => { const n = { ...prev }; delete n[d.id]; return n })
                    }}
                  >×</button>
                </div>
              ))}
              {pendingDocs.map((pd, i) => (
                <div key={`pending-${i}`} className="doc-row">
                  <span className="doc-icon">📄</span>
                  <input
                    className="doc-name-input"
                    type="text"
                    value={pd.name}
                    onChange={e => setPendingDocs(prev => prev.map((d, j) => j === i ? { ...d, name: e.target.value } : d))}
                    placeholder="Document name"
                  />
                  <span className="doc-filename">{pd.file.name}</span>
                  <button className="doc-remove" onClick={() => setPendingDocs(prev => prev.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
            </div>
          )}
          <label className="btn-add-doc">
            + Add Document
            <input
              type="file"
              accept=".pdf,.doc,.docx"
              style={{ display: 'none' }}
              onChange={e => {
                const file = e.target.files?.[0]
                if (file) {
                  setPendingDocs(prev => [...prev, { file, name: file.name.replace(/\.[^/.]+$/, '') }])
                  e.target.value = ''
                }
              }}
            />
          </label>
        </div>

        <hr className="section-divider" />
        <div className="section-label">Tenants</div>
        <div className="section-sub">
          Only tenants from your{' '}
          <Link href="/landlord/tenants" style={{ color: '#10b981' }}>Tenants list</Link>
          {' '}can be added to a lease.
        </div>

        {tenants.length > 0 && (
          <div className="tenant-list">
            {tenants.map((t, i) => (
              <div key={i} className="tenant-row">
                <div>
                  <div className="tenant-info">{t.name || '—'}</div>
                  {t.email && <div className="tenant-sub">{t.email}</div>}
                </div>
                <button className="tenant-remove" onClick={() => removeTenant(i)}>×</button>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginBottom: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            className="btn-add-tenant"
            onClick={() => setShowTenantSearch(v => !v)}
          >
            + Add Tenant
          </button>
          <Link href="/landlord/tenants" className="btn-go-tenants">
            Manage Tenants →
          </Link>
        </div>

        {showTenantSearch && (
          <div className="tenant-search-box">
            <input
              className="tenant-search-input"
              type="text"
              placeholder="Search tenants by name or email..."
              value={tenantSearch}
              onChange={e => setTenantSearch(e.target.value)}
              autoFocus
            />
            {filteredTenants.slice(0, 8).map(t => (
              <div
                key={t.id}
                className="tenant-search-item"
                onClick={() => addTenant(t)}
              >
                <div>{[t.first_name, t.last_name].filter(Boolean).join(' ')}</div>
                <div className="tenant-search-sub">{t.email} · {t.status}</div>
              </div>
            ))}
            {filteredTenants.length === 0 && (
              <div style={{ padding: '12px', fontSize: '13px', color: '#94a3b8' }}>
                No tenants found.{' '}
                <Link href="/landlord/tenants" style={{ color: '#10b981' }}>Add tenants first.</Link>
              </div>
            )}
          </div>
        )}

        <div className="form-actions">
          <button className="btn-save" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <Link href={`/landlord/leases/${leaseId}`} className="btn-cancel">Cancel</Link>
        </div>
      </div>
    </>
  )
}
