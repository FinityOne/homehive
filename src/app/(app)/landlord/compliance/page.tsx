'use client'

/**
 * The Compliance Clock — the paperwork that makes a let legal.
 *
 * ── Why the occupancy band is at the top ───────────────────────────────────
 *
 * Everything else on this page is a date that is approaching. The occupancy
 * cross-check is different in kind: it is a statement that the landlord may
 * *already* be in breach of a city ordinance, derived by comparing a number
 * they typed off their own permit against the tenants they have signed. It is
 * the only thing here the portal could not have told them with a calendar
 * reminder, and the only one where the product knows something they do not.
 * So it goes above the clock, and it is the one band allowed to be red before
 * any date has passed.
 *
 * It appears only when there is a permit to quote. A landlord with no permit on
 * file sees nothing — not a cheerful "no issues", which would imply we checked,
 * and emphatically not a warning against an assumed three-unrelated-adults rule
 * we invented. Being confidently wrong about somebody's local ordinance is
 * worse than being silent about it, and the band always names the issuing
 * authority beside the figure so "says who" has an answer on the screen.
 *
 * ── Why the empty state names the stakes ──────────────────────────────────
 *
 * Nearly every landlord arriving here has nothing recorded, and the honest
 * reason is that this work is invisible until it bites. A blank page with
 * "+ Add document" teaches them that this is filing. So the empty state lists
 * the near-universal documents with *what a lapse costs* beside each one — a
 * per-day fine, an unenforceable lease, a claim refused — because that is the
 * only argument for spending ten minutes on data entry, and it happens to be
 * true.
 *
 * The same restraint applies to the nagging: `missingKinds` only mentions the
 * three documents essentially every let near a campus needs. Nagging a landlord
 * about an HOA registration when there is no HOA is how a checklist teaches
 * people to ignore checklists.
 *
 * ── What is not here ───────────────────────────────────────────────────────
 *
 * Any verdict. Whether a document is current is `complianceStatus()` in
 * `src/lib/compliance.ts`, derived from the dates every single time and never
 * stored, which `npm run verify:compliance` holds to account.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { getCurrentUser } from '@/lib/supabase'
import { getPropertiesByOwner, type Property } from '@/lib/properties'
import { getLeasesForOwner, type Lease } from '@/lib/leases'
import PageSkeleton from '@/components/loading/PageSkeleton'
import {
  getComplianceItems, createComplianceItem, updateComplianceItem,
  deleteComplianceItem, setRenewalFiled,
  complianceStatus, sortCompliance, tallyCompliance, occupancyBreaches,
  missingKinds, describeExpiry, fmtDay, daysUntil,
  KIND_META, KIND_ORDER, STATUS_META,
  type ComplianceItem, type ComplianceKind, type ComplianceInput,
} from '@/lib/compliance'

const BLANK = (propertyId: string, kind: ComplianceKind = 'rental_license'): ComplianceInput => ({
  property_id: propertyId,
  kind,
  label: KIND_META[kind].label,
  authority: '',
  reference: '',
  issued_on: null,
  expires_on: null,
  renew_lead_days: KIND_META[kind].leadDays,
  occupancy_cap: null,
  document_url: '',
  notes: '',
})

/** Which items the status filter lets through. */
type View = 'all' | 'attention' | 'current'

export default function CompliancePage() {
  const [items, setItems] = useState<ComplianceItem[]>([])
  const [properties, setProperties] = useState<Property[]>([])
  const [leases, setLeases] = useState<Lease[]>([])
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<ComplianceInput>(BLANK(''))
  const [editing, setEditing] = useState<string | null>(null)
  const [propertyFilter, setPropertyFilter] = useState<string>('all')
  const [view, setView] = useState<View>('all')
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const user = await getCurrentUser()
    if (!user) { setLoading(false); return }
    const [rows, props, ls] = await Promise.all([
      getComplianceItems(user.id),
      getPropertiesByOwner(user.id),
      getLeasesForOwner(user.id),
    ])
    setItems(rows)
    setProperties(props)
    setLeases(ls)
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const scoped = useMemo(
    () => propertyFilter === 'all' ? items : items.filter(i => i.property_id === propertyFilter),
    [items, propertyFilter]
  )

  const totals = useMemo(
    () => tallyCompliance(scoped, propertyFilter === 'all' ? properties.length : 1),
    [scoped, properties.length, propertyFilter]
  )

  // The cross-check runs on the whole portfolio regardless of the status
  // filter: a breach is not a status, and hiding it behind "show current only"
  // would mean a landlord could filter away a citation.
  const breaches = useMemo(() => occupancyBreaches(
    propertyFilter === 'all' ? items : items.filter(i => i.property_id === propertyFilter),
    leases.map(l => ({
      property_id: l.property_id,
      start_date: l.start_date,
      end_date: l.end_date,
      is_demo: l.is_demo,
      tenantCount: (l.tenants ?? []).length,
    })),
    properties.map(p => ({ id: p.id, name: p.name, slug: p.slug })),
  ), [items, leases, properties, propertyFilter])

  const visible = useMemo(() => {
    const sorted = sortCompliance(scoped)
    if (view === 'all') return sorted
    return sorted.filter(i => {
      const urgent = STATUS_META[complianceStatus(i)].urgent
      return view === 'attention' ? urgent : !urgent
    })
  }, [scoped, view])

  const say = (ok: boolean, text: string) => {
    setFlash({ ok, text })
    setTimeout(() => setFlash(null), 4000)
  }

  async function onCreate() {
    if (!draft.property_id || !draft.label.trim()) {
      say(false, 'Pick a property and give the document a name.')
      return
    }
    const { error } = await createComplianceItem(draft)
    if (error) { say(false, error); return }
    setAdding(false)
    setDraft(BLANK(properties[0]?.id ?? ''))
    await load()
    say(true, 'Recorded.')
  }

  async function onSave(id: string, patch: Partial<ComplianceInput>) {
    const { error } = await updateComplianceItem(id, patch)
    if (error) { say(false, error.message ?? 'Could not save.'); return }
    setEditing(null)
    await load()
  }

  async function onFiled(item: ComplianceItem) {
    const { error } = await setRenewalFiled(item.id, !item.renewal_filed_at)
    if (error) { say(false, error.message ?? 'Could not save.'); return }
    await load()
  }

  async function onDelete(id: string) {
    const { error } = await deleteComplianceItem(id)
    if (error) { say(false, error.message ?? 'Could not delete.'); return }
    await load()
  }

  // The page's own wait, once its chunk is warm and only the query is
  // outstanding — the same scaffolding the route fallback shows, so the two
  // halves of one wait do not look like two different screens.
  if (loading) return <PageSkeleton variant="table" label="compliance documents" rows={5} />

  return (
    <>
      <style>{CSS}</style>
      <div className="cp-wrap">
        <div className="cp-head">
          <div>
            <h1 className="cp-title">Compliance</h1>
            <p className="cp-sub">
              The licences, permits, insurance and inspections that make each property legal
              to let — with the date each one expires, and how long before you need to start
              the renewal.
            </p>
          </div>
          <button
            className="btn-dark"
            onClick={() => {
              setDraft(BLANK(propertyFilter !== 'all' ? propertyFilter : properties[0]?.id ?? ''))
              setAdding(v => !v)
            }}
            disabled={properties.length === 0}
          >
            {adding ? 'Cancel' : '+ Add document'}
          </button>
        </div>

        {flash && <div className={flash.ok ? 'alert-ok' : 'alert-err'}>{flash.text}</div>}

        {properties.length === 0 ? (
          <div className="empty">
            <div className="empty-title">No properties yet</div>
            <div className="empty-sub">
              Compliance records attach to a property, so add a listing first.
            </div>
            <Link href="/landlord/listings/new" className="btn-dark">Add a property</Link>
          </div>
        ) : (
          <>
            {/* The one band that can be red before a date has passed. It only
                exists where a permit states a cap — see the header comment. */}
            {breaches.map(b => (
              <div key={b.permit.id} className="breach">
                <div className="breach-hd">
                  <span className="breach-tag">Over the permitted occupancy</span>
                  <Link href={`/landlord/listings/${b.property.slug}`} className="breach-prop">
                    {b.property.name}
                  </Link>
                </div>
                <div className="breach-body">
                  <strong>
                    {b.signed} {b.signed === 1 ? 'person is' : 'people are'} signed
                    {b.from ? ` from ${fmtDay(b.from)}` : ' right now'}, against a permitted {b.cap}.
                  </strong>{' '}
                  That is {b.over} over.{' '}
                  {b.from
                    ? 'This has not happened yet — you can still change the lease that causes it.'
                    : 'This is the case today.'}
                </div>
                {/* "Says who" always has an answer on the screen. */}
                <div className="breach-src">
                  Cap of {b.cap} per <em>{b.permit.label}</em>
                  {b.permit.authority ? `, issued by ${b.permit.authority}` : ''}
                  {b.permit.reference ? ` (${b.permit.reference})` : ''}. Only this permit sets
                  that figure — HomeHive does not assume an occupancy limit.
                </div>
              </div>
            ))}

            <div className="kpis">
              <Kpi
                label="Needs you"
                value={String(totals.needsYou)}
                sub={totals.expired > 0 ? `${totals.expired} already expired` : 'nothing expired'}
                tone={totals.expired > 0 ? 'bad' : totals.due > 0 ? 'warn' : undefined}
              />
              <Kpi
                label="Properties at risk"
                value={String(totals.propertiesAtRisk)}
                sub="with an expired document"
                tone={totals.propertiesAtRisk > 0 ? 'bad' : undefined}
              />
              <Kpi label="Current" value={String(totals.current)} sub="in date, nothing to do" />
              <Kpi label="Filed, waiting" value={String(totals.filed)} sub="sent to the authority" />
              <Kpi
                label="Nothing on file"
                value={String(totals.propertiesUnrecorded)}
                sub={totals.propertiesUnrecorded === 1 ? 'property with no record' : 'properties with no record'}
              />
            </div>

            <div className="filters">
              <select className="inp sm" value={propertyFilter} onChange={e => setPropertyFilter(e.target.value)}>
                <option value="all">All properties</option>
                {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="seg">
                {(['all', 'attention', 'current'] as View[]).map(v => (
                  <button key={v} className={`seg-btn${view === v ? ' on' : ''}`} onClick={() => setView(v)}>
                    {v === 'all' ? 'All' : v === 'attention' ? 'Needs you' : 'Current'}
                  </button>
                ))}
              </div>
            </div>

            {adding && (
              <div className="card add-card">
                <div className="card-hd"><span className="card-title">New document</span></div>
                <div className="card-bd">
                  <ItemForm value={draft} properties={properties} onChange={setDraft} />
                  <div className="form-foot">
                    <button className="btn-dark" onClick={onCreate}>Record it</button>
                    <button className="btn-soft" onClick={() => setAdding(false)}>Cancel</button>
                  </div>
                </div>
              </div>
            )}

            {items.length === 0 && !adding ? (
              <EmptyPitch
                properties={properties}
                onStart={kind => {
                  setDraft(BLANK(propertyFilter !== 'all' ? propertyFilter : properties[0]?.id ?? '', kind))
                  setAdding(true)
                }}
              />
            ) : visible.length === 0 ? (
              <div className="empty">
                <div className="empty-title">Nothing in this view</div>
                <div className="empty-sub">
                  {view === 'attention'
                    ? 'Nothing is expired or inside its renewal window. That is the good answer.'
                    : 'Everything on file needs attention — switch to “Needs you”.'}
                </div>
              </div>
            ) : (
              visible.map(item => (
                <ItemRow
                  key={item.id}
                  item={item}
                  editing={editing === item.id}
                  properties={properties}
                  onEdit={() => setEditing(editing === item.id ? null : item.id)}
                  onSave={patch => onSave(item.id, patch)}
                  onFiled={() => onFiled(item)}
                  onDelete={() => onDelete(item.id)}
                />
              ))
            )}

            {/* The gentle nag, limited to what is near-universal. */}
            {items.length > 0 && <Gaps items={items} properties={properties} />}
          </>
        )}
      </div>
    </>
  )
}

// ─── THE EMPTY STATE, WHICH ARGUES ───────────────────────────────────────────

/**
 * Not a blank page with a button.
 *
 * A landlord with nothing recorded does not need to be told the feature exists;
 * they need a reason to spend ten minutes typing in dates they have never had
 * to type anywhere. So each row names what a lapse actually costs. Every line
 * is a plain consequence of the document lapsing, not a statistic — there is no
 * figure here to invent.
 */
function EmptyPitch({ properties, onStart }: {
  properties: Property[]
  onStart: (kind: ComplianceKind) => void
}) {
  const headline: ComplianceKind[] = ['rental_license', 'occupancy_permit', 'insurance', 'safety_inspection']
  return (
    <div className="pitch">
      <div className="pitch-hd">
        <div className="pitch-title">Nothing recorded yet</div>
        <div className="pitch-sub">
          Every one of these expires on a date nobody reminds you about. Recording them once is
          what turns a code-enforcement letter into a calendar entry.
        </div>
      </div>
      {headline.map(kind => {
        const m = KIND_META[kind]
        return (
          <button key={kind} className="pitch-row" onClick={() => onStart(kind)} disabled={properties.length === 0}>
            <span className="pitch-icon" style={{ background: m.bg, color: m.color }}>{m.icon}</span>
            <span className="pitch-main">
              <span className="pitch-name">{m.label}</span>
              <span className="pitch-blurb">{m.blurb}</span>
              <span className="pitch-stake">If it lapses: {m.stake}.</span>
            </span>
            <span className="pitch-go">Add →</span>
          </button>
        )
      })}
    </div>
  )
}

/** Properties missing one of the three near-universal documents. */
function Gaps({ items, properties }: { items: ComplianceItem[]; properties: Property[] }) {
  const gaps = properties
    .map(p => ({ property: p, missing: missingKinds(items, p.id) }))
    .filter(g => g.missing.length > 0)

  if (gaps.length === 0) return null

  return (
    <div className="gaps">
      <div className="gaps-title">Not recorded anywhere</div>
      <div className="gaps-sub">
        Only the documents essentially every let near a campus needs. If one genuinely does not
        apply to a property, ignore it — this list does not know your city.
      </div>
      {gaps.map(g => (
        <div key={g.property.id} className="gap-row">
          <Link href={`/landlord/listings/${g.property.slug}`} className="gap-prop">{g.property.name}</Link>
          <span className="gap-list">
            {g.missing.map(k => KIND_META[k].label).join(' · ')}
          </span>
        </div>
      ))}
    </div>
  )
}

// ─── A DOCUMENT ──────────────────────────────────────────────────────────────

function ItemRow({ item, editing, properties, onEdit, onSave, onFiled, onDelete }: {
  item: ComplianceItem
  editing: boolean
  properties: Property[]
  onEdit: () => void
  onSave: (patch: Partial<ComplianceInput>) => void
  onFiled: () => void
  onDelete: () => void
}) {
  const status = complianceStatus(item)
  const meta = STATUS_META[status]
  const kind = KIND_META[item.kind]
  const [patch, setPatch] = useState<ComplianceInput>({
    property_id: item.property_id,
    kind: item.kind,
    label: item.label,
    authority: item.authority ?? '',
    reference: item.reference ?? '',
    issued_on: item.issued_on,
    expires_on: item.expires_on,
    renew_lead_days: item.renew_lead_days,
    occupancy_cap: item.occupancy_cap,
    document_url: item.document_url ?? '',
    notes: item.notes ?? '',
  })

  const days = item.expires_on ? daysUntil(item.expires_on) : null

  return (
    <div className={`row${meta.urgent ? ' urgent' : ''}`}>
      <div className="row-body">
        <span className="row-icon" style={{ background: kind.bg, color: kind.color }}>{kind.icon}</span>

        <div className="row-main">
          <div className="row-top">
            <span className="tag" style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}>
              {meta.label}
            </span>
            <span className="tag soft">{kind.label}</span>
            {item.occupancy_cap != null && (
              <span className="tag soft">cap {item.occupancy_cap}</span>
            )}
          </div>

          <button className="row-title" onClick={onEdit}>{item.label}</button>
          <div className="row-meta">
            {item.property?.name}
            {item.authority ? ` · ${item.authority}` : ''}
            {item.reference ? ` · ${item.reference}` : ''}
          </div>
          {item.notes && <div className="row-notes">{item.notes}</div>}
        </div>

        <div className="row-side">
          <div className="side-line">
            <span className="side-k">Expires</span>
            <span className={`side-v${item.expires_on ? '' : ' muted'}`}>{fmtDay(item.expires_on)}</span>
          </div>
          <div className={`side-when ${status}`}>{describeExpiry(item)}</div>
          {/* Shown only where a renewal is actually approaching, so the lead
              time is explained at the moment it is doing something. */}
          {status === 'due' && days != null && days >= 0 && (
            <div className="side-note">
              inside your {item.renew_lead_days}-day renewal window
            </div>
          )}
        </div>
      </div>

      <div className="row-foot">
        {/* Offered only while the document is still valid. Filing does not make
            a lapsed licence lawful, so there is nothing to reassure about. */}
        {status !== 'expired' && item.expires_on && (
          <button className={`btn-pill${item.renewal_filed_at ? ' on' : ''}`} onClick={onFiled}>
            {item.renewal_filed_at ? '✓ Renewal filed' : 'Mark renewal filed'}
          </button>
        )}
        {status === 'expired' && (
          <span className="foot-warn">
            Record the new expiry date once it is renewed — filing does not cover a lapse.
          </span>
        )}
        <div className="foot-right">
          {item.document_url && (
            <a href={item.document_url} target="_blank" rel="noopener noreferrer" className="btn-soft">
              Open document
            </a>
          )}
          <button className="btn-soft" onClick={onEdit}>{editing ? 'Close' : 'Edit'}</button>
        </div>
      </div>

      {editing && (
        <div className="drawer">
          <ItemForm value={patch} properties={properties} onChange={setPatch} />
          <div className="form-foot">
            <button className="btn-dark" onClick={() => onSave(patch)}>Save</button>
            <button className="btn-soft" onClick={onEdit}>Cancel</button>
            <button className="btn-danger" onClick={onDelete}>Delete</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── THE FORM ────────────────────────────────────────────────────────────────

function ItemForm({ value, properties, onChange }: {
  value: ComplianceInput
  properties: Property[]
  onChange: (v: ComplianceInput) => void
}) {
  const set = <K extends keyof ComplianceInput>(k: K, v: ComplianceInput[K]) =>
    onChange({ ...value, [k]: v })

  return (
    <>
      <div className="grid-2">
        <Field label="Property">
          <select className="inp" value={value.property_id} onChange={e => set('property_id', e.target.value)}>
            {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Kind">
          <select
            className="inp"
            value={value.kind}
            onChange={e => {
              const kind = e.target.value as ComplianceKind
              // The label and lead time follow the kind, unless the landlord
              // has already written their own label over the default.
              const wasDefault = value.label === KIND_META[value.kind].label
              onChange({
                ...value,
                kind,
                label: wasDefault ? KIND_META[kind].label : value.label,
                renew_lead_days: KIND_META[kind].leadDays,
                // The table rejects a cap on anything but a permit, so clear it
                // here rather than letting a stale value surface as a
                // constraint error on a form they thought they were retitling.
                occupancy_cap: kind === 'occupancy_permit' ? value.occupancy_cap : null,
              })
            }}
          >
            {KIND_ORDER.map(k => <option key={k} value={k}>{KIND_META[k].label}</option>)}
          </select>
          <div className="hint">{KIND_META[value.kind].blurb}</div>
        </Field>
      </div>

      <Field label="What it is">
        <input className="inp" value={value.label} onChange={e => set('label', e.target.value)} placeholder="City rental licence" />
      </Field>

      <div className="grid-2">
        <Field label="Issued by">
          <input className="inp" value={value.authority ?? ''} onChange={e => set('authority', e.target.value)} placeholder="City of Tempe" />
        </Field>
        <Field label="Reference / permit no.">
          <input className="inp" value={value.reference ?? ''} onChange={e => set('reference', e.target.value)} placeholder="RL-2027-00841" />
        </Field>
      </div>

      <div className="grid-3">
        <Field label="Issued on">
          <input type="date" className="inp" value={value.issued_on ?? ''} onChange={e => set('issued_on', e.target.value || null)} />
        </Field>
        <Field label="Expires on" hint="Leave blank if it does not expire">
          <input type="date" className="inp" value={value.expires_on ?? ''} onChange={e => set('expires_on', e.target.value || null)} />
        </Field>
        <Field label="Warn me this early" hint="Days before expiry">
          <input
            type="number" min={0} max={365} className="inp"
            value={value.renew_lead_days ?? 60}
            onChange={e => set('renew_lead_days', Number(e.target.value))}
          />
        </Field>
      </div>

      {/* Only on a permit, because a cap is a quotation from one. The table
          enforces the same rule. */}
      {value.kind === 'occupancy_permit' && (
        <Field
          label="Maximum unrelated occupants, as this permit states it"
          hint="We check your signed tenants against this figure. Leave blank if the permit does not state one — we never assume a limit."
        >
          <input
            type="number" min={1} className="inp"
            value={value.occupancy_cap ?? ''}
            onChange={e => set('occupancy_cap', e.target.value ? Number(e.target.value) : null)}
            placeholder="3"
          />
        </Field>
      )}

      <Field label="Link to the document" hint="The city's portal page or your own copy">
        <input className="inp" value={value.document_url ?? ''} onChange={e => set('document_url', e.target.value)} placeholder="https://…" />
      </Field>

      <Field label="Notes">
        <textarea className="inp ta" value={value.notes ?? ''} onChange={e => set('notes', e.target.value)} rows={2} />
      </Field>
    </>
  )
}

// ─── SMALL PARTS ─────────────────────────────────────────────────────────────

function Kpi({ label, value, sub, tone }: {
  label: string; value: string; sub?: string; tone?: 'bad' | 'warn'
}) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-val${tone ? ` ${tone}` : ''}`}>{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label className="lbl">{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  .cp-loading { min-height: 60vh; display: flex; align-items: center; justify-content: center; font-family: 'DM Sans', sans-serif; font-size: 14px; color: #9b9b9b; }
  .cp-wrap { max-width: 1040px; margin: 0 auto; padding: 28px 20px 90px; font-family: 'DM Sans', sans-serif; }
  .cp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
  .cp-title { font-size: 24px; font-weight: 700; color: #0f172a; letter-spacing: -0.4px; }
  .cp-sub { font-size: 13px; color: #64748b; margin-top: 4px; max-width: 580px; line-height: 1.55; }

  .alert-ok { background: #ecfdf5; border: 1.5px solid #a7f3d0; color: #065f46; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
  .alert-err { background: #fee2e2; border: 1.5px solid #fca5a5; color: #991b1b; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }

  /* The occupancy band: the one thing allowed to be red before a date passes. */
  .breach { background: #fff1f2; border: 1.5px solid #fda4af; border-left: 4px solid #be123c; border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; }
  .breach-hd { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 7px; }
  .breach-tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #be123c; }
  .breach-prop { font-size: 12.5px; font-weight: 700; color: #881337; text-decoration: none; }
  .breach-prop:hover { text-decoration: underline; }
  .breach-body { font-size: 13.5px; color: #881337; line-height: 1.6; }
  .breach-src { font-size: 11.5px; color: #9f1239; margin-top: 8px; padding-top: 8px; border-top: 1px solid #fecdd3; line-height: 1.6; }

  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(148px, 1fr)); gap: 12px; margin-bottom: 16px; }
  .kpi { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
  .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #94a3b8; margin-bottom: 5px; }
  .kpi-val { font-size: 20px; font-weight: 700; color: #0f172a; }
  .kpi-val.bad { color: #dc2626; }
  .kpi-val.warn { color: #b45309; }
  .kpi-sub { font-size: 11px; color: #94a3b8; margin-top: 2px; line-height: 1.4; }

  .filters { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
  .seg { display: inline-flex; background: #f1f5f9; border-radius: 9px; padding: 3px; }
  .seg-btn { background: none; border: none; border-radius: 7px; padding: 6px 13px; font-size: 12.5px; font-weight: 600; color: #64748b; cursor: pointer; font-family: inherit; }
  .seg-btn.on { background: #fff; color: #0f172a; box-shadow: 0 1px 3px rgba(15,23,42,0.08); }

  .row { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; margin-bottom: 10px; overflow: hidden; }
  .row.urgent { border-left: 4px solid #dc2626; }
  .row-body { display: flex; align-items: flex-start; gap: 14px; padding: 14px 16px 12px; }
  .row-icon { width: 34px; height: 34px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; }
  .row-main { flex: 1; min-width: 0; }
  .row-top { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
  .tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 3px 8px; border-radius: 20px; }
  .tag.soft { background: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0; }
  .row-title { background: none; border: none; padding: 0; font-family: inherit; font-size: 15px; font-weight: 600; color: #0f172a; cursor: pointer; text-align: left; line-height: 1.35; }
  .row-title:hover { text-decoration: underline; }
  .row-meta { font-size: 11.5px; color: #94a3b8; margin-top: 3px; }
  .row-notes { font-size: 12.5px; color: #64748b; margin-top: 6px; line-height: 1.5; }

  .row-side { width: 190px; flex-shrink: 0; text-align: right; }
  .side-line { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .side-k { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #94a3b8; }
  .side-v { font-size: 13px; font-weight: 700; color: #0f172a; }
  .side-v.muted { color: #cbd5e1; font-weight: 500; }
  .side-when { font-size: 11.5px; font-weight: 600; margin-top: 3px; color: #64748b; }
  .side-when.expired { color: #dc2626; }
  .side-when.due { color: #b45309; }
  .side-when.current { color: #059669; }
  .side-note { font-size: 10.5px; color: #94a3b8; margin-top: 3px; line-height: 1.4; }

  .row-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 16px; border-top: 1px solid #f1f5f9; background: #fcfdfe; }
  .foot-right { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
  .foot-warn { font-size: 11px; font-weight: 600; color: #b45309; }

  .btn-pill { background: #fff; border: 1.5px dashed #cbd5e1; border-radius: 20px; padding: 5px 12px; font-size: 11.5px; font-weight: 700; color: #94a3b8; cursor: pointer; font-family: inherit; }
  .btn-pill:hover { border-color: #94a3b8; color: #475569; }
  .btn-pill.on { background: #eff6ff; border: 1.5px solid #bfdbfe; color: #1d4ed8; }
  .btn-soft { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 5px 11px; font-size: 12px; font-weight: 600; color: #475569; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .btn-soft:hover { border-color: #cbd5e1; color: #0f172a; }
  .btn-dark { background: #0f172a; color: #fff; border: none; border-radius: 9px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .btn-dark:hover { background: #1e293b; }
  .btn-dark:disabled { background: #cbd5e1; cursor: default; }
  .btn-danger { background: none; border: none; color: #dc2626; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; margin-left: auto; }
  .btn-danger:hover { text-decoration: underline; }

  .card { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; margin-bottom: 16px; }
  .add-card { border-color: #cbd5e1; }
  .card-hd { padding: 13px 18px; border-bottom: 1px solid #f1f5f9; }
  .card-title { font-size: 12px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.6px; }
  .card-bd { padding: 16px 18px; }
  .drawer { border-top: 1px solid #f1f5f9; background: #fcfdfe; padding: 16px 18px; }
  .form-foot { display: flex; align-items: center; gap: 10px; margin-top: 6px; }

  .field { margin-bottom: 13px; }
  .lbl { display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 5px; }
  .hint { font-size: 11px; color: #94a3b8; margin-top: 4px; line-height: 1.5; }
  .inp { width: 100%; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 8px 11px; font-size: 13px; color: #0f172a; background: #fff; font-family: inherit; }
  .inp:focus { outline: none; border-color: #94a3b8; }
  .inp.sm { width: auto; padding: 7px 10px; font-size: 12.5px; }
  .inp.ta { resize: vertical; line-height: 1.5; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }

  /* The empty state that argues rather than waits. */
  .pitch { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
  .pitch-hd { padding: 18px 20px 14px; border-bottom: 1px solid #f1f5f9; }
  .pitch-title { font-size: 15px; font-weight: 700; color: #0f172a; }
  .pitch-sub { font-size: 13px; color: #64748b; margin-top: 5px; line-height: 1.6; max-width: 560px; }
  .pitch-row { display: flex; align-items: flex-start; gap: 13px; width: 100%; text-align: left; background: none; border: none; border-bottom: 1px solid #f1f5f9; padding: 14px 20px; cursor: pointer; font-family: inherit; }
  .pitch-row:last-child { border-bottom: none; }
  .pitch-row:hover:not(:disabled) { background: #fcfdfe; }
  .pitch-row:disabled { cursor: default; opacity: 0.6; }
  .pitch-icon { width: 32px; height: 32px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 15px; flex-shrink: 0; }
  .pitch-main { flex: 1; min-width: 0; }
  .pitch-name { display: block; font-size: 13.5px; font-weight: 700; color: #0f172a; }
  .pitch-blurb { display: block; font-size: 12px; color: #64748b; margin-top: 2px; line-height: 1.5; }
  .pitch-stake { display: block; font-size: 11.5px; color: #b45309; margin-top: 5px; line-height: 1.5; font-weight: 500; }
  .pitch-go { font-size: 12px; font-weight: 700; color: #94a3b8; flex-shrink: 0; align-self: center; }

  .gaps { background: #fcfdfe; border: 1.5px dashed #e2e8f0; border-radius: 12px; padding: 16px 18px; margin-top: 20px; }
  .gaps-title { font-size: 12px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.6px; }
  .gaps-sub { font-size: 12px; color: #94a3b8; margin: 5px 0 12px; line-height: 1.55; max-width: 560px; }
  .gap-row { display: flex; align-items: baseline; gap: 12px; padding: 6px 0; border-bottom: 1px solid #f1f5f9; flex-wrap: wrap; }
  .gap-row:last-child { border-bottom: none; }
  .gap-prop { font-size: 12.5px; font-weight: 700; color: #0f172a; text-decoration: none; }
  .gap-prop:hover { text-decoration: underline; }
  .gap-list { font-size: 11.5px; color: #94a3b8; }

  .empty { background: #fff; border: 1.5px dashed #e2e8f0; border-radius: 12px; padding: 40px 24px; text-align: center; }
  .empty-title { font-size: 15px; font-weight: 700; color: #0f172a; }
  .empty-sub { font-size: 13px; color: #64748b; margin: 6px auto 16px; max-width: 420px; line-height: 1.6; }

  @media (max-width: 720px) {
    .row-body { flex-direction: column; gap: 10px; }
    .row-side { width: 100%; text-align: left; border-top: 1px solid #f1f5f9; padding-top: 8px; }
    .grid-2, .grid-3 { grid-template-columns: 1fr; }
  }
`
