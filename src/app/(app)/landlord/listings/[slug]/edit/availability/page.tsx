'use client'

import { use, useEffect, useState } from 'react'
import { getCurrentUser } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { getOwnerPropertyBySlug, updatePropertyCore, Property } from '@/lib/properties'
import ListingStatusControl from '@/components/listings/ListingStatusControl'
import { schoolYearLabel, schoolYearLongLabel, schoolYearOptionsFor, schoolYearForDateString } from '@/lib/schoolYear'
import {
  LEASE_TERMS, ROOM_SHARE_OPTIONS, hasFixedTerm, leaseGaps, occupancySummary,
  termAdvice, termOrderError, termSummary, type LeaseLength, type RoomShare,
} from '@/lib/leaseTerms'
import Link from 'next/link'
import PageSkeleton from '@/components/loading/PageSkeleton'

export default function EditAvailabilityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const router = useRouter()

  const [property, setProperty] = useState<Property | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const [available, setAvailable] = useState('')
  const [totalRooms, setTotalRooms] = useState('')
  const [isFeatured, setIsFeatured] = useState(false)
  const [availableFrom, setAvailableFrom] = useState('')
  const [leaseEnd, setLeaseEnd] = useState('')
  const [leaseTerm, setLeaseTerm] = useState<LeaseLength | ''>('')
  const [roomShare, setRoomShare] = useState<RoomShare | ''>('')
  const [roommates, setRoommates] = useState('')
  const [beds, setBeds] = useState('')
  const [schoolYear, setSchoolYear] = useState('')

  useEffect(() => { document.title = 'Availability — Landlord | HomeHive' }, [])

  useEffect(() => {
    async function load() {
      const user = await getCurrentUser()
      if (!user) { router.push('/login'); return }

      const found = await getOwnerPropertyBySlug(user.id, slug)
      if (!found) { router.push('/landlord/listings'); return }

      setProperty(found)
      setAvailable(found.available?.toString() || '0')
      setTotalRooms(found.total_rooms?.toString() || '0')
      setIsFeatured(found.is_featured ?? false)
      setAvailableFrom(found.available_from ?? '')
      setLeaseEnd(found.lease_end_date ?? '')
      setLeaseTerm((found.lease_term as LeaseLength) ?? '')
      setRoomShare((found.room_share as RoomShare) ?? '')
      setRoommates(found.roommates_count != null ? String(found.roommates_count) : '')
      setBeds(found.beds != null ? String(found.beds) : '')
      setSchoolYear(found.school_year_start != null ? String(found.school_year_start) : '')
      setLoading(false)
    }
    load()
  }, [slug, router])

  // The stored year is always selectable, even if it has aged out of the
  // rolling window — otherwise opening this form would quietly repoint it.
  const yearChoices = schoolYearOptionsFor(schoolYear ? Number(schoolYear) : null)
  const suggestedYear = schoolYearForDateString(availableFrom)

  // Judged by the one model every door uses, so this form agrees with the
  // wizard and the public form about what a sublease may not leave out.
  const facts = {
    listing_type: property?.listing_type ?? null,
    available_from: availableFrom || null,
    lease_end_date: leaseEnd || null,
    lease_term: leaseTerm || null,
    room_share: roomShare || null,
    rental_mode: property?.rental_mode ?? null,
    beds: Number(beds) || null,
    available: Number(available) || null,
    roommates_count: Number(roommates) || null,
  }
  const termRequired = hasFixedTerm(property?.listing_type)
  const problems = [
    ...leaseGaps(facts).map(g => g.message),
    termOrderError(facts),
  ].filter((m): m is string => !!m)
  const advice = termAdvice(facts)
  const termPreview = termSummary(facts)
  const offerPreview = occupancySummary(facts)

  async function handleSave() {
    if (!property) return
    if (problems.length > 0) {
      setErrorMsg(problems[0])
      return
    }
    setSaving(true)
    setErrorMsg('')
    setSuccessMsg('')

    // `is_active` is intentionally not written here — it's derived from the
    // listing status + HomeHive approval by updateListingStatus().
    const { error } = await updatePropertyCore(property.id, {
      available: parseInt(available) || 0,
      total_rooms: parseInt(totalRooms) || 0,
      // `is_featured` is intentionally not written here — featuring is an
      // editorial decision made in the admin tools, and saving it from this
      // form would let a landlord put themselves on the home page.
      available_from: availableFrom || null,
      lease_end_date: leaseEnd || null,
      lease_term: leaseTerm || null,
      room_share: roomShare || null,
      roommates_count: roommates === '' ? null : Number(roommates),
      beds: Number(beds) || property.beds,
      school_year_start: schoolYear ? Number(schoolYear) : null,
    })

    setSaving(false)
    if (error) {
      setErrorMsg('Failed to save changes. Please try again.')
    } else {
      setSuccessMsg('Changes saved successfully!')
      setTimeout(() => {
        router.push(`/landlord/listings/${slug}`)
      }, 1200)
    }
  }

  if (loading) {
    return (
      // The page's own wait, once its chunk is warm and only the query is
      // outstanding. Same scaffolding the route fallback used, so the two
      // halves of the wait are one continuous state rather than a grey
      // screen followed by a different grey screen.
      <PageSkeleton variant="form" label="this listing" rows={4} />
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
        .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }

        .toggle-row { display: flex; align-items: center; justify-content: space-between; background: #fff; border: 1.5px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; }
        .toggle-info { flex: 1; }
        .toggle-title { font-size: 14px; font-weight: 600; color: #0f172a; margin-bottom: 2px; }
        .toggle-sub { font-size: 12px; color: #64748b; }
        .toggle-switch { position: relative; width: 44px; height: 24px; flex-shrink: 0; margin-left: 12px; }
        .toggle-switch input { opacity: 0; width: 0; height: 0; }
        .toggle-slider { position: absolute; inset: 0; background: #e2e8f0; border-radius: 24px; cursor: pointer; transition: background 0.2s; }
        .toggle-slider::before { content: ''; position: absolute; width: 18px; height: 18px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: transform 0.2s; }
        .toggle-switch input:checked + .toggle-slider { background: #10b981; }
        .toggle-switch input:checked + .toggle-slider::before { transform: translateX(20px); }

        .form-actions { display: flex; gap: 10px; align-items: center; margin-top: 28px; flex-wrap: wrap; }
        .btn-save { background: #0f172a; color: #34d399; border: none; border-radius: 8px; padding: 11px 24px; font-size: 14px; font-weight: 600; cursor: pointer; font-family: 'DM Sans', sans-serif; }
        .btn-save:disabled { opacity: 0.6; cursor: not-allowed; }
        .btn-save:not(:disabled):hover { background: #1e293b; }
        .btn-cancel { background: #fff; color: #64748b; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 11px 20px; font-size: 14px; font-weight: 500; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: none; display: inline-block; }
        .btn-cancel:hover { border-color: #94a3b8; }

        .alert-success { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 10px 14px; font-size: 13px; color: #166534; margin-bottom: 16px; }
        .alert-error { background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 10px 14px; font-size: 13px; color: #991b1b; margin-bottom: 16px; }

        .section-heading { font-size: 12px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 10px; margin-top: 6px; }

        @media (max-width: 480px) {
          .form-row { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="edit-wrap">
        <div className="edit-breadcrumb">
          <Link href="/landlord/listings">Listings</Link>
          {' › '}
          <Link href={`/landlord/listings/${slug}`}>{property?.name}</Link>
          {' › '}
          Edit Availability
        </div>

        <h1 className="edit-title">Status &amp; Availability</h1>

        {successMsg && <div className="alert-success">{successMsg}</div>}
        {errorMsg && <div className="alert-error">{errorMsg}</div>}

        {problems.length > 0 && (
          <div className="alert-error">
            {problems.map(m => <div key={m}>{m}</div>)}
          </div>
        )}

        <div className="section-heading">What&apos;s on offer</div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Bedrooms in the whole place</label>
            <input
              className="form-input"
              type="number"
              min="0"
              value={beds}
              onChange={e => setBeds(e.target.value)}
              placeholder="4"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Bedrooms available</label>
            <input
              className="form-input"
              type="number"
              min="0"
              value={available}
              onChange={e => setAvailable(e.target.value)}
              placeholder="1"
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Total Rooms</label>
            <input
              className="form-input"
              type="number"
              min="0"
              value={totalRooms}
              onChange={e => setTotalRooms(e.target.value)}
              placeholder="6"
            />
          </div>
          <div className="form-group">
            <label className="form-label">
              Roommates already there <span style={{ textTransform: 'none', fontWeight: 400, color: '#94a3b8' }}>(not rooms)</span>
            </label>
            <input
              className="form-input"
              type="number"
              min="0"
              value={roommates}
              onChange={e => setRoommates(e.target.value)}
              placeholder="0"
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">What the renter gets</label>
          <select
            className="form-input"
            value={roomShare}
            onChange={e => setRoomShare(e.target.value as RoomShare | '')}
          >
            <option value="">Not specified</option>
            {ROOM_SHARE_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>{o.label} — {o.hint}</option>
            ))}
          </select>
          {offerPreview && (
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '5px' }}>
              Renters will see <strong>{offerPreview}</strong>.
            </div>
          )}
        </div>

        <div className="section-heading">The term</div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">
              Move-in date{termRequired
                ? <span style={{ color: '#b91c1c' }}> *</span>
                : <span style={{ textTransform: 'none', fontWeight: 400, color: '#94a3b8' }}> (optional)</span>}
            </label>
            <input
              className="form-input"
              type="date"
              value={availableFrom}
              onChange={e => setAvailableFrom(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">
              End date{termRequired
                ? <span style={{ color: '#b91c1c' }}> *</span>
                : <span style={{ textTransform: 'none', fontWeight: 400, color: '#94a3b8' }}> (optional)</span>}
            </label>
            <input
              className="form-input"
              type="date"
              value={leaseEnd}
              onChange={e => setLeaseEnd(e.target.value)}
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">Lease length</label>
          <select
            className="form-input"
            value={leaseTerm}
            onChange={e => setLeaseTerm(e.target.value as LeaseLength | '')}
          >
            <option value="">Not specified</option>
            {LEASE_TERMS.map(t => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '5px' }}>
            {termPreview
              ? <>Renters will see <strong>{termPreview}</strong>.</>
              : 'Shown on your listing, the search card and any post we build for you.'}
          </div>
        </div>

        {advice.length > 0 && (
          <div style={{ fontSize: '12px', color: '#64748b', lineHeight: 1.5, margin: '-4px 0 18px' }}>
            {advice.map(a => <div key={a}>· {a}</div>)}
          </div>
        )}

        <div className="section-heading">School Year</div>

        <div className="form-group">
          <label className="form-label">Leasing For <span style={{ textTransform: 'none', fontWeight: 400, color: '#94a3b8' }}>(optional)</span></label>
          <select
            className="form-input"
            value={schoolYear}
            onChange={e => setSchoolYear(e.target.value)}
          >
            <option value="">Don&apos;t show a school year</option>
            {yearChoices.map(y => (
              <option key={y} value={String(y)}>{schoolYearLongLabel(y)}</option>
            ))}
          </select>
          <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '5px' }}>
            {suggestedYear != null && schoolYear !== String(suggestedYear) ? (
              <>
                Your move-in date falls in the {schoolYearLabel(suggestedYear)} school year.{' '}
                <button
                  type="button"
                  onClick={() => setSchoolYear(String(suggestedYear))}
                  style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: '#10b981', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Use {schoolYearLabel(suggestedYear)}
                </button>
              </>
            ) : (
              'Shown as a pill on your listing so students know which year they are leasing for.'
            )}
          </div>
        </div>

        <div className="section-heading">Listing Status</div>

        {property && (
          <div style={{ marginBottom: '18px' }}>
            <ListingStatusControl
              key={property.id}
              property={property}
              onSaved={patch => setProperty(p => (p ? { ...p, ...patch } as Property : p))}
            />
          </div>
        )}

        <div className="section-heading">Promotion</div>

        {/* Read-only on purpose. This was a switch the landlord could flip
            themselves, which was harmless while "featured" only re-ordered
            search results — it now decides what appears on the home page, so
            it is an editorial decision and lives in the admin tools.

            The old caption promised "3x more views". Nobody measured that, so
            the copy here describes placement only: every claim in it can be
            checked by opening the home page. */}
        <div className="toggle-row">
          <div className="toggle-info">
            <div className="toggle-title">Featured listing {isFeatured ? '⭐' : ''}</div>
            <div className="toggle-sub">
              {isFeatured
                ? 'Featured. Your listing is on the HomeHive home page and tagged Featured in search results.'
                : 'Not featured yet. HomeHive picks the featured homes on the home page — we email you if yours is chosen.'}
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button className="btn-save" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <Link href={`/landlord/listings/${slug}`} className="btn-cancel">Cancel</Link>
        </div>
      </div>
    </>
  )
}
