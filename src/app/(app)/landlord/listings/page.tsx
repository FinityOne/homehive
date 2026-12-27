'use client'

import { useEffect, useState } from 'react'
import { getCurrentUser } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { getPropertiesByOwner, setPropertyArchived, updateListingStatus, Property } from '@/lib/properties'
import { LISTING_STATUS_META, LISTING_STATUS_ORDER, type ListingStatus } from '@/lib/listingStatus'
import { useLandlordPlan } from '@/lib/useLandlordPlan'
import { getOccupancyLeasesByProperty } from '@/lib/leases'
import { occupancyOf, type OccupancyLease } from '@/lib/occupancy'
import Link from 'next/link'
import PageSkeleton from '@/components/loading/PageSkeleton'

export default function ListingsPage() {
  const router = useRouter()
  const plan = useLandlordPlan()
  /** null while unknown — the header says nothing rather than guessing. */
  const atCeiling = plan ? !plan.canAddProperty : null
  const [properties, setProperties] = useState<Property[]>([])
  /** Leases per property id. Occupancy is a lease fact, never a listing field. */
  const [leasesByProperty, setLeasesByProperty] = useState<Map<string, OccupancyLease[]>>(new Map())
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => { document.title = 'Listings — Landlord | HomeHive' }, [])

  useEffect(() => {
    async function load() {
      const user = await getCurrentUser()
      if (!user) { router.push('/login'); return }
      const [props, occLeases] = await Promise.all([
        getPropertiesByOwner(user.id),
        getOccupancyLeasesByProperty(user.id),
      ])
      setProperties(props)
      setLeasesByProperty(occLeases)
      setLoading(false)
    }
    load()
  }, [router])

  const toggleArchive = async (p: Property, archived: boolean) => {
    setBusyId(p.id)
    const { error } = await setPropertyArchived(p.id, archived)
    if (!error) {
      const stamp = new Date().toISOString()
      setProperties(prev => prev.map(x => x.id === p.id ? {
        ...x,
        archived_at: archived ? stamp : null,
        archived_reason: archived ? 'manual' : null,
        archive_warned_at: null,
        ...(archived ? {} : { updated_at: stamp }),
      } as Property : x))
    }
    setBusyId(null)
  }

  // Quick status change straight from the card. Deeper settings (waitlist,
  // promotion, inquiry pausing) live on the listing's Status & Availability page.
  const changeStatus = async (p: Property, next: ListingStatus) => {
    if (next === (p.listing_status ?? 'active')) return
    setBusyId(p.id)
    const patch = {
      listing_status: next,
      marketing_enabled: p.marketing_enabled ?? true,
      accepting_inquiries: p.accepting_inquiries ?? true,
      show_when_rented: next === 'rented' ? (p.show_when_rented ?? false) : false,
      rented_until: next === 'rented' ? (p.rented_until ?? null) : null,
    }
    const { error } = await updateListingStatus(p.id, patch, p.admin_status)
    if (!error) {
      setProperties(prev => prev.map(x => x.id === p.id ? { ...x, ...patch } as Property : x))
    }
    setBusyId(null)
  }

  if (loading) {
    return (
      // The page's own wait, once its chunk is warm and only the query is
      // outstanding. Same scaffolding the route fallback used, so the two
      // halves of the wait are one continuous state rather than a grey
      // screen followed by a different grey screen.
      <PageSkeleton variant="cards" label="your listings" rows={6} />
    )
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@1,9..144,300;1,9..144,600&family=DM+Sans:wght@300;400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        .listings-wrap { max-width: 1000px; margin: 0 auto; padding: 32px 20px 80px; font-family: 'DM Sans', sans-serif; }

        .listings-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 28px; gap: 12px; }
        .listings-title { font-family: 'Fraunces', serif; font-size: 26px; font-weight: 300; color: #0f172a; letter-spacing: -0.4px; }
        .listings-count { font-size: 12px; color: #94a3b8; margin-top: 4px; }
        .btn-add { background: #0f172a; color: #34d399; border: none; border-radius: 8px; padding: 10px 18px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: none; display: inline-block; }
        .btn-add:hover { background: #1e293b; }

        .prop-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }

        .prop-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
        .prop-card-img-wrap { position: relative; height: 200px; background: #1e293b; }
        .prop-card-img { width: 100%; height: 200px; object-fit: cover; display: block; }
        .prop-card-img-placeholder { width: 100%; height: 200px; display: flex; align-items: center; justify-content: center; font-size: 40px; background: #1e293b; }
        .prop-status-badge { position: absolute; top: 10px; left: 10px; font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 20px; }
        .badge-active   { background: #d1fae5; color: #065f46; }
        .badge-pending  { background: #fef3c7; color: #92400e; }
        .badge-rejected { background: #fff1f2; color: #9f1239; }
        .badge-inactive { background: #e5e7eb; color: #6b7280; }
        .badge-rented   { background: #eff6ff; color: #1e40af; }
        .badge-archived { background: #fae8ef; color: #8C1D40; }

        .prop-card.is-archived { opacity: 0.72; }
        .prop-card.is-archived .prop-card-img { filter: grayscale(0.6); }
        .archive-warn { background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 7px 10px; font-size: 11px; color: #92400e; line-height: 1.45; margin-top: 2px; }
        .btn-reactivate { display: block; text-align: center; background: #8C1D40; color: #fff; border: none; border-radius: 8px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: none; }
        .btn-reactivate:hover { background: #731734; }
        .btn-reactivate:disabled { opacity: 0.6; cursor: not-allowed; }
        .btn-archive-link { background: none; border: none; color: #9ca3af; font-size: 11px; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: underline; margin-top: 8px; display: block; width: 100%; text-align: center; }
        .btn-archive-link:hover { color: #6b7280; }

        .prop-card-body { padding: 16px; flex: 1; display: flex; flex-direction: column; gap: 6px; }
        .prop-card-name { font-size: 15px; font-weight: 600; color: #0f172a; line-height: 1.3; }
        .prop-card-addr { font-size: 12px; color: #94a3b8; }
        .prop-card-price { font-size: 14px; font-weight: 600; color: #10b981; }
        .prop-card-specs { display: flex; gap: 10px; font-size: 12px; color: #64748b; flex-wrap: wrap; }
        .prop-card-avail { font-size: 12px; color: #64748b; }
        .avail-bar-track { height: 4px; background: #e2e8f0; border-radius: 10px; overflow: hidden; margin-top: 2px; }
        .avail-bar-fill { height: 100%; background: #10b981; border-radius: 10px; }
        .avail-open { margin-top: 4px; font-size: 11px; color: #94a3b8; }
        .status-picker { margin-top: 8px; display: flex; align-items: center; gap: 8px; }
        .status-picker label { font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.5px; }
        .status-select { flex: 1; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 6px 8px; font-size: 12.5px; font-weight: 600; font-family: 'DM Sans', sans-serif; color: #0f172a; background: #fff; cursor: pointer; outline: none; }
        .status-select:focus { border-color: #10b981; }
        .status-select:disabled { opacity: 0.6; cursor: not-allowed; }
        .status-effect { font-size: 11px; color: #94a3b8; line-height: 1.4; margin-top: 4px; }

        .prop-card-footer { margin-top: auto; padding-top: 12px; }
        .btn-manage { display: block; text-align: center; background: #0f172a; color: #34d399; border: none; border-radius: 8px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: 'DM Sans', sans-serif; text-decoration: none; }
        .btn-manage:hover { background: #1e293b; }

        .pending-insight { background: linear-gradient(135deg, #fffbeb 0%, #fefce8 100%); border: 1.5px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 12px; padding: 18px 20px; grid-column: 1 / -1; margin-bottom: 4px; }
        .pending-insight-title { font-size: 14px; font-weight: 700; color: #92400e; margin-bottom: 6px; }
        .pending-insight-body { font-size: 13px; color: #78350f; line-height: 1.55; margin-bottom: 10px; }
        .pending-insight-tips { display: flex; flex-wrap: wrap; gap: 6px; }
        .pending-insight-tip { background: rgba(245,158,11,0.12); border: 1px solid #fde68a; border-radius: 20px; padding: 3px 10px; font-size: 11px; color: #92400e; font-weight: 600; }

        .empty-card { background: #fff; border: 1px solid #e2e8f0; border-left: 4px solid #10b981; border-radius: 12px; padding: 40px 32px; grid-column: 1 / -1; }
        .empty-headline { font-size: 20px; font-weight: 600; color: #0f172a; margin-bottom: 8px; }
        .empty-sub { font-size: 14px; color: #64748b; margin-bottom: 16px; }
        .empty-proof { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 24px; }
        .proof-item { font-size: 12px; color: #10b981; font-weight: 500; display: flex; align-items: center; gap: 4px; }
        .btn-list { background: #10b981; color: #fff; border: none; border-radius: 8px; padding: 12px 24px; font-size: 14px; font-weight: 600; cursor: not-allowed; font-family: 'DM Sans', sans-serif; opacity: 0.7; }

        @media (max-width: 640px) {
          .prop-grid { grid-template-columns: 1fr; }
          .listings-title { font-size: 22px; }
        }
      `}</style>

      <div className="listings-wrap">
        <div className="listings-header">
          <div>
            <h1 className="listings-title">My Listings</h1>
            {/* The ceiling, stated before they hit it. A landlord who fills in
                a whole listing and *then* learns they are out of room blames
                us; one who knows the count going in is making a choice. */}
            {atCeiling !== null && (
              <div className="listings-count">
                {plan?.propertyCount} of {plan?.propertyAllowance} built
                {atCeiling ? ' — start a plan to add more' : plan?.hasAccess ? ' on your plan' : ' for free'}
              </div>
            )}
          </div>
          {atCeiling ? (
            <Link href="/landlord/subscribe" className="btn-add">See plans →</Link>
          ) : (
            <Link href="/landlord/listings/new" className="btn-add">+ Add Property</Link>
          )}
        </div>

        <div className="prop-grid">
          {/* Listings are live for free — nothing waits on a human or on a
              card. What an unpaid landlord cannot do is read the inquiries
              their listing collects, so the banner is about the leads, never
              about visibility: telling them their listing is hidden when
              students are browsing it right now would be false, and it would
              point them at the wrong problem. */}
          {properties.some(p => p.owner_plan_active === false) && (
            <div className="pending-insight">
              <div className="pending-insight-title">
                {properties.filter(p => p.owner_plan_active === false).length === 1
                  ? 'Your listing is live — inquiries are locked'
                  : 'Your listings are live — inquiries are locked'}
              </div>
              <div className="pending-insight-body">
                Students can find {properties.filter(p => p.owner_plan_active === false).length === 1 ? 'it' : 'them'} and
                send you interest right now. We will email you every time someone does — but their
                name, email and phone stay hidden until you start a plan. Nothing expires while
                you decide.
              </div>
              <div className="pending-insight-tips">
                <span className="pending-insight-tip">Unlimited inquiries</span>
                <span className="pending-insight-tip">ASU &amp; Tempe students only</span>
                <span className="pending-insight-tip">Cancel any time</span>
              </div>
              <Link
                href="/landlord/subscribe"
                style={{
                  display: 'inline-block', marginTop: 12, background: '#8C1D40', color: '#fff',
                  textDecoration: 'none', fontSize: 13, fontWeight: 700, padding: '10px 20px',
                  borderRadius: 8,
                }}
              >
                Unlock my leads &rarr;
              </Link>
            </div>
          )}
          {properties.length === 0 ? (
            <div className="empty-card">
              <div className="empty-headline">Your first listing is one step away</div>
              <div className="empty-sub">
                Building it is free — photos, rent, availability, the lot. You only pay when
                you want students to see it.
              </div>
              <div className="empty-proof">
                <span className="proof-item">✓ Free to build</span>
                <span className="proof-item">✓ 150+ students placed</span>
                <span className="proof-item">✓ No agency fees</span>
                <span className="proof-item">✓ Avg. 3 days to first lead</span>
              </div>
              <Link href="/landlord/listings/new" style={{ background: '#10b981', color: '#fff', border: 'none', borderRadius: '8px', padding: '12px 24px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", textDecoration: 'none', display: 'inline-block' }}>Create your first listing →</Link>
            </div>
          ) : (
            properties.map(p => {
              // How full the building is, from its leases. The bar used to
              // plot `p.available` — the number of rooms the landlord is
              // *advertising* — which meant a fully let property drew an empty
              // bar until somebody remembered to edit the listing.
              const occ = occupancyOf(p, leasesByProperty.get(p.id) ?? [])
              const availPct = occ.pct ?? 0
              const isArchived = !!p.archived_at
              const warnedSoon = !!p.archive_warned_at && !isArchived
              const listingStatus = (p.listing_status ?? 'active') as ListingStatus
              // The landlord's own status wins the badge when they've taken the
              // listing off the market; otherwise show where it sits with us.
              // The plan is no longer part of this: an unpaid listing is Live,
              // because it is, and a badge saying otherwise would send them
              // looking for a visibility problem that does not exist. The
              // locked thing is the lead, and the banner above says so.
              const statusBadge =
                listingStatus === 'rented'   ? { cls: 'badge-rented',   text: p.show_when_rented ? 'Rented · waitlist' : 'Rented' } :
                listingStatus === 'inactive' ? { cls: 'badge-inactive', text: 'Inactive' } :
                p.admin_status === 'active'   ? { cls: 'badge-active',   text: p.marketing_enabled === false ? 'Live · not promoted' : 'Live' } :
                p.admin_status === 'pending'  ? { cls: 'badge-pending',  text: 'Under Review' } :
                p.admin_status === 'rejected' ? { cls: 'badge-rejected', text: 'Not Approved' } :
                                                { cls: 'badge-inactive', text: 'Inactive' }
              return (
                <div key={p.id} className={`prop-card${isArchived ? ' is-archived' : ''}`}>
                  <div className="prop-card-img-wrap">
                    {p.images?.[0]
                      ? <img src={p.images[0]} alt={p.name} className="prop-card-img" />
                      : <div className="prop-card-img-placeholder">🏠</div>
                    }
                    {isArchived ? (
                      <span className="prop-status-badge badge-archived">Archived</span>
                    ) : (
                      <span className={`prop-status-badge ${statusBadge.cls}`}>{statusBadge.text}</span>
                    )}
                  </div>
                  <div className="prop-card-body">
                    <div className="prop-card-name">{p.name}</div>
                    <div className="prop-card-addr">{p.address}</div>
                    <div className="prop-card-price">${p.price?.toLocaleString()}/mo</div>
                    <div className="prop-card-specs">
                      {p.beds > 0 && <span>{p.beds} bed{p.beds !== 1 ? 's' : ''}</span>}
                      {p.baths > 0 && <span>{p.baths} bath{p.baths !== 1 ? 's' : ''}</span>}
                      {p.sqft && <span>{p.sqft} sqft</span>}
                    </div>
                    <div className="prop-card-avail">
                      {occ.known
                        ? <>{occ.occupied} of {occ.totalRooms} rooms filled{occ.upcoming > 0 && <> · {occ.upcoming} starting later</>}</>
                        : occ.occupied > 0 ? 'Leased — no room count on this listing'
                        : 'No room count on this listing'}
                      <div className="avail-bar-track">
                        <div className="avail-bar-fill" style={{ width: `${availPct}%` }} />
                      </div>
                      {occ.known && (occ.open > 0 || occ.open !== p.available) && (
                        <div className="avail-open">
                          {occ.open === 0
                            ? 'Nothing left to let'
                            : `${occ.open} still to let`}
                          {occ.open !== p.available && (
                            <> · listing advertises {p.available}</>
                          )}
                        </div>
                      )}
                    </div>

                    {!isArchived && (
                      <div>
                        <div className="status-picker">
                          <label htmlFor={`status-${p.id}`}>Status</label>
                          <select
                            id={`status-${p.id}`}
                            className="status-select"
                            value={listingStatus}
                            disabled={busyId === p.id}
                            onChange={e => changeStatus(p, e.target.value as ListingStatus)}
                          >
                            {LISTING_STATUS_ORDER.map(s => (
                              <option key={s} value={s}>{LISTING_STATUS_META[s].label}</option>
                            ))}
                          </select>
                        </div>
                        <div className="status-effect">{LISTING_STATUS_META[listingStatus].blurb}</div>
                      </div>
                    )}

                    {isArchived && (
                      <div className="archive-warn">
                        Archived for inactivity — hidden from students. Re-activate to make it live again.
                      </div>
                    )}
                    {warnedSoon && (
                      <div className="archive-warn">
                        ⏳ No recent activity — this will auto-archive in ~3 days. Edit it to keep it live.
                      </div>
                    )}

                    <div className="prop-card-footer">
                      {isArchived ? (
                        <button className="btn-reactivate" disabled={busyId === p.id} onClick={() => toggleArchive(p, false)}>
                          {busyId === p.id ? 'Re-activating…' : '↻ Re-activate Listing'}
                        </button>
                      ) : (
                        <>
                          <Link href={`/landlord/listings/${p.slug}`} className="btn-manage">Manage →</Link>
                          <button className="btn-archive-link" disabled={busyId === p.id} onClick={() => toggleArchive(p, true)}>
                            {busyId === p.id ? 'Archiving…' : 'Archive listing'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </>
  )
}
