'use client'

/**
 * The Takeover Desk — sublets, reassignments, and who owes February's rent.
 *
 * ── The liability line is the feature ──────────────────────────────────────
 *
 * Every row on this page carries one sentence, in plain words, naming the
 * person the landlord may chase if the rent does not arrive. That sentence is
 * the product. Everything else here — the status, the checklist, the fee, the
 * deposit — is supporting detail around the single question a text thread
 * cannot answer and a landlord cannot afford to get wrong.
 *
 * It is rendered as a full-width band at the bottom of the row rather than a
 * field among fields, because it is a conclusion rather than an attribute. A
 * landlord skimming eight takeovers should be able to read eight sentences and
 * close the tab knowing exactly where they stand.
 *
 * ── Why "not agreed" is red ────────────────────────────────────────────────
 *
 * `undecided` is the default state of every real conversation about a sublet,
 * and the comfortable design would paint it a neutral grey and call it "to be
 * confirmed". This page paints it red and says *the original tenant is still
 * liable*, because that is both the legal position and the thing the landlord
 * needs to act on. A grey pill here would be the product quietly implying the
 * matter is in hand, and the engine reading it as liable while the screen reads
 * as neutral would be the worst of both — see the long note at the top of
 * `src/lib/takeovers.ts`.
 *
 * ── Why the checklist names risks and not tasks ────────────────────────────
 *
 * "Replacement screened ☐" is a task, and a landlord in a hurry ticks tasks.
 * "an unscreened occupant on your lease, approved by nobody" is a consequence,
 * and a landlord in a hurry reads it and stops. Each unticked item shows its
 * risk on hover and in the open drawer, which costs nothing when things are
 * going well and is the whole value when they are not.
 *
 * ── What is not here ───────────────────────────────────────────────────────
 *
 * Every verdict — who is liable, what state this is in, what is blocking it,
 * what the gap costs — comes out of `src/lib/takeovers.ts`, which
 * `npm run verify:takeovers` holds to account. This file renders and links.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { getCurrentUser } from '@/lib/supabase'
import { getLeasesForOwner, type Lease } from '@/lib/leases'
import PageSkeleton from '@/components/loading/PageSkeleton'
import {
  getTakeovers, createTakeover, updateTakeover, deleteTakeover,
  liableOn, takeoverState, takeoverBlockers, rentGap, sortTakeovers,
  tallyTakeovers, takeoverTitle, fmtDay, fmtMoney,
  STATE_META, RELEASE_META, REASON_META, DEPOSIT_META, CHECKLIST,
  STATUS_ORDER, STATUS_LABEL,
  type Takeover, type TakeoverInput, type TakeoverReason,
  type ReleaseType, type TakeoverStatus, type DepositHandling,
} from '@/lib/takeovers'

const BLANK = (leaseId: string): TakeoverInput => ({
  lease_id: leaseId,
  outgoing_tenant_id: null,
  outgoing_name: '',
  outgoing_email: '',
  reason: 'study_abroad',
  // The safe default, not the tidy one. See the engine's header note.
  release_type: 'guaranteed',
  effective_from: null,
  replacement_name: '',
  replacement_email: '',
  status: 'requested',
  fee_amount: null,
  deposit_handling: 'undecided',
  notes: '',
})

type View = 'live' | 'all' | 'closed'

export default function TakeoversPage() {
  const [rows, setRows] = useState<Takeover[]>([])
  const [leases, setLeases] = useState<Lease[]>([])
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<TakeoverInput>(BLANK(''))
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [view, setView] = useState<View>('live')
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const user = await getCurrentUser()
    if (!user) { setLoading(false); return }
    const [tk, ls] = await Promise.all([getTakeovers(user.id), getLeasesForOwner(user.id)])
    setRows(tk)
    // A takeover hangs off a live tenancy. Offering a lease that ended last
    // year would be offering to sublet a room nobody is in.
    setLeases(ls.filter(l => !l.is_demo))
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const totals = useMemo(() => tallyTakeovers(rows), [rows])

  const visible = useMemo(() => {
    const sorted = sortTakeovers(rows)
    if (view === 'all') return sorted
    const closed = (r: Takeover) => takeoverState(r) === 'closed' || takeoverState(r) === 'done'
    return view === 'closed' ? sorted.filter(closed) : sorted.filter(r => !closed(r))
  }, [rows, view])

  const say = (ok: boolean, text: string) => {
    setFlash({ ok, text })
    setTimeout(() => setFlash(null), 4000)
  }

  async function onCreate() {
    if (!draft.lease_id) { say(false, 'Pick the lease this is about.'); return }
    const { error } = await createTakeover(draft)
    if (error) { say(false, error); return }
    setAdding(false)
    setDraft(BLANK(leases[0]?.id ?? ''))
    await load()
    say(true, 'Logged.')
  }

  async function onPatch(id: string, patch: Partial<TakeoverInput>) {
    const { error } = await updateTakeover(id, patch)
    if (error) { say(false, error.message ?? 'Could not save.'); return }
    await load()
  }

  async function onDelete(id: string) {
    const { error } = await deleteTakeover(id)
    if (error) { say(false, error.message ?? 'Could not delete.'); return }
    setOpenRow(null)
    await load()
  }

  // The page's own wait, once its chunk is warm and only the query is
  // outstanding — the same scaffolding the route fallback shows, so the two
  // halves of one wait do not look like two different screens.
  if (loading) return <PageSkeleton variant="table" label="lease takeovers" rows={5} />

  return (
    <>
      <style>{CSS}</style>
      <div className="tk-wrap">
        <div className="tk-head">
          <div>
            <h1 className="tk-title">Sublets &amp; Takeovers</h1>
            <p className="tk-sub">
              When a student needs out mid-tenancy — studying abroad, graduating early,
              transferring — this is where it is handled, and where the one question a text
              thread never answers gets answered: who owes the rent, and from when.
            </p>
          </div>
          <button
            className="btn-dark"
            onClick={() => { setDraft(BLANK(leases[0]?.id ?? '')); setAdding(v => !v) }}
            disabled={leases.length === 0}
          >
            {adding ? 'Cancel' : '+ Log a request'}
          </button>
        </div>

        {flash && <div className={flash.ok ? 'alert-ok' : 'alert-err'}>{flash.text}</div>}

        {leases.length === 0 ? (
          <div className="empty">
            <div className="empty-title">No tenancies yet</div>
            <div className="empty-sub">
              A takeover is a change to an existing lease, so this desk fills itself once you
              have one.
            </div>
            <Link href="/landlord/leases/new" className="btn-dark">Create a lease</Link>
          </div>
        ) : (
          <>
            <div className="kpis">
              <Kpi
                label="Needs you"
                value={String(totals.needsYou)}
                sub={totals.awaitingDecision > 0 ? `${totals.awaitingDecision} awaiting your answer` : 'nothing waiting'}
                tone={totals.needsYou > 0 ? 'bad' : undefined}
              />
              <Kpi label="Looking for a replacement" value={String(totals.searching)} />
              <Kpi
                label="Release not agreed"
                value={String(totals.unagreed)}
                sub={totals.unagreed > 0 ? 'original tenant still liable' : 'all papered'}
                tone={totals.unagreed > 0 ? 'warn' : undefined}
              />
              {/* Only when there is unclaimed rent. A standing "$0 at risk"
                  trains the landlord to stop reading the tile. */}
              {totals.rentAtRisk > 0 && (
                <Kpi
                  label="Rent unclaimed"
                  value={fmtMoney(totals.rentAtRisk)}
                  sub="handovers that passed with nobody in"
                  tone="bad"
                />
              )}
              {totals.fees > 0 && (
                <Kpi label="Fees recorded" value={fmtMoney(totals.fees)} sub="on live takeovers" />
              )}
            </div>

            <div className="filters">
              <div className="seg">
                {(['live', 'all', 'closed'] as View[]).map(v => (
                  <button key={v} className={`seg-btn${view === v ? ' on' : ''}`} onClick={() => setView(v)}>
                    {v === 'live' ? 'Open' : v === 'all' ? 'All' : 'Finished'}
                  </button>
                ))}
              </div>
            </div>

            {adding && (
              <div className="card add-card">
                <div className="card-hd"><span className="card-title">New request</span></div>
                <div className="card-bd">
                  <TakeoverForm value={draft} leases={leases} onChange={setDraft} />
                  <div className="form-foot">
                    <button className="btn-dark" onClick={onCreate}>Log it</button>
                    <button className="btn-soft" onClick={() => setAdding(false)}>Cancel</button>
                  </div>
                </div>
              </div>
            )}

            {rows.length === 0 && !adding ? (
              <Explainer />
            ) : visible.length === 0 ? (
              <div className="empty">
                <div className="empty-title">Nothing in this view</div>
                <div className="empty-sub">
                  {view === 'live' ? 'Nothing is open. That is the good answer.' : 'Nothing finished yet.'}
                </div>
              </div>
            ) : (
              visible.map(row => (
                <TakeoverRow
                  key={row.id}
                  takeover={row}
                  leases={leases}
                  open={openRow === row.id}
                  onToggle={() => setOpenRow(openRow === row.id ? null : row.id)}
                  onPatch={patch => onPatch(row.id, patch)}
                  onDelete={() => onDelete(row.id)}
                />
              ))
            )}
          </>
        )}
      </div>
    </>
  )
}

// ─── THE EXPLAINER ───────────────────────────────────────────────────────────

/**
 * The two deals, named, for the landlord who has never had the distinction put
 * to them in writing. This is the one piece of teaching on the page and it
 * earns its space: a landlord who reads it once will never again agree to a
 * "sublet" in a text message without saying which of these two they mean.
 */
function Explainer() {
  return (
    <div className="pitch">
      <div className="pitch-hd">
        <div className="pitch-title">Nothing logged yet</div>
        <div className="pitch-sub">
          Two completely different deals get called “subletting”, and in a text thread they look
          identical. Which one you agreed decides who you can chase for unpaid rent.
        </div>
      </div>
      {(['guaranteed', 'released'] as ReleaseType[]).map(kind => {
        const m = RELEASE_META[kind]
        return (
          <div key={kind} className="pitch-row">
            <span className="pitch-main">
              <span className="pitch-name" style={{ color: m.color }}>{m.label}</span>
              <span className="pitch-blurb">{m.meaning}</span>
            </span>
          </div>
        )
      })}
      <div className="pitch-foot">
        A request logged here starts as a <strong>sublet</strong>, because that is the safer
        reading and because nobody is released from a signed lease by nobody saying anything.
        Until you change it in writing, this desk will keep telling you the original tenant is
        still liable.
      </div>
    </div>
  )
}

// ─── A TAKEOVER ──────────────────────────────────────────────────────────────

function TakeoverRow({ takeover, leases, open, onToggle, onPatch, onDelete }: {
  takeover: Takeover
  leases: Lease[]
  open: boolean
  onToggle: () => void
  onPatch: (patch: Partial<TakeoverInput>) => void
  onDelete: () => void
}) {
  const state = takeoverState(takeover)
  const meta = STATE_META[state]
  const liability = liableOn(takeover)
  const blockers = takeoverBlockers(takeover)
  const gap = rentGap(takeover)
  const release = RELEASE_META[takeover.release_type]
  const reason = REASON_META[takeover.reason]

  const [patch, setPatch] = useState<TakeoverInput>({
    lease_id: takeover.lease_id,
    outgoing_tenant_id: takeover.outgoing_tenant_id,
    outgoing_name: takeover.outgoing_name ?? '',
    outgoing_email: takeover.outgoing_email ?? '',
    reason: takeover.reason,
    release_type: takeover.release_type,
    effective_from: takeover.effective_from,
    replacement_name: takeover.replacement_name ?? '',
    replacement_email: takeover.replacement_email ?? '',
    status: takeover.status,
    fee_amount: takeover.fee_amount,
    deposit_handling: takeover.deposit_handling,
    notes: takeover.notes ?? '',
  })

  return (
    <div className={`row${meta.urgent ? ' urgent' : ''}`}>
      <div className="row-body">
        <div className="row-main">
          <div className="row-top">
            <span className="tag" style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}>
              {meta.label}
            </span>
            <span className="tag soft">{reason.icon} {reason.label}</span>
            <span className="tag soft">{STATUS_LABEL[takeover.status]}</span>
          </div>

          <button className="row-title" onClick={onToggle}>{takeoverTitle(takeover)}</button>
          <div className="row-meta">
            {takeover.outgoing_name || 'the original tenant'} out
            {' → '}
            {takeover.replacement_name || (takeover.replacement_lead_id ? 'a lead' : 'nobody yet')} in
            {takeover.effective_from ? ` · from ${fmtDay(takeover.effective_from)}` : ' · no date agreed'}
          </div>
          <div className="row-blurb">{meta.blurb}</div>
        </div>

        <div className="row-side">
          <div className="side-line">
            <span className="side-k">Handover</span>
            <span className={`side-v${takeover.effective_from ? '' : ' muted'}`}>
              {takeover.effective_from ? fmtDay(takeover.effective_from) : 'not agreed'}
            </span>
          </div>
          <div className="side-line">
            <span className="side-k">Fee</span>
            <span className={`side-v${takeover.fee_amount ? '' : ' muted'}`}>
              {takeover.fee_amount ? fmtMoney(takeover.fee_amount) : 'none'}
            </span>
          </div>
          <div className="side-line">
            <span className="side-k">Deposit</span>
            <span className={`side-v${takeover.deposit_handling === 'undecided' ? ' muted' : ''}`}>
              {DEPOSIT_META[takeover.deposit_handling].label}
            </span>
          </div>
          {gap && (
            <div className="cost">
              <div className="cost-v">{gap.amount ? fmtMoney(gap.amount) : `${gap.days} days`}</div>
              <div className="cost-k">
                {gap.days} {gap.days === 1 ? 'day' : 'days'} past the handover with nobody in
              </div>
            </div>
          )}
        </div>
      </div>

      {/* The sentence. A conclusion, so it gets its own full-width band. */}
      <div className={`liability${liability.unagreed ? ' unagreed' : liability.outgoingStillLiable ? ' covered' : ' exposed'}`}>
        <span className="liability-k">If the rent does not arrive</span>
        <span className="liability-v">{liability.statement}</span>
      </div>

      <div className="row-foot">
        <span className="release-pill" style={{ background: release.bg, color: release.color, border: `1px solid ${release.border}` }}>
          {release.label}
        </span>
        {blockers.length > 0 && (
          <span className="foot-warn">
            {blockers.length} outstanding: {blockers.join(', ').toLowerCase()}
          </span>
        )}
        <div className="foot-right">
          <Link href={`/landlord/leases/${takeover.lease_id}`} className="btn-soft">Lease</Link>
          {takeover.replacement_lead_id && (
            <Link href={`/landlord/leads/${takeover.replacement_lead_id}`} className="btn-soft">Replacement lead</Link>
          )}
          <button className="btn-soft" onClick={onToggle}>{open ? 'Close' : 'Open'}</button>
        </div>
      </div>

      {open && (
        <div className="drawer">
          {/* The checklist, with consequences rather than tasks. */}
          <div className="checklist">
            <div className="lbl">Before this is safe to call done</div>
            {CHECKLIST.map(step => {
              const done = takeover[step.field]
              return (
                <button
                  key={step.field}
                  className={`check${done ? ' on' : ''}`}
                  onClick={() => onPatch({ [step.field]: !done } as Partial<TakeoverInput>)}
                >
                  <span className="check-box">{done ? '✓' : ''}</span>
                  <span className="check-main">
                    <span className="check-label">{step.label}</span>
                    {!done && <span className="check-risk">Skipped: {step.risk}.</span>}
                  </span>
                </button>
              )
            })}
          </div>

          <TakeoverForm value={patch} leases={leases} onChange={setPatch} />
          <div className="form-foot">
            <button className="btn-dark" onClick={() => onPatch(patch)}>Save</button>
            <button className="btn-soft" onClick={onToggle}>Cancel</button>
            <button className="btn-danger" onClick={onDelete}>Delete</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── THE FORM ────────────────────────────────────────────────────────────────

function TakeoverForm({ value, leases, onChange }: {
  value: TakeoverInput
  leases: Lease[]
  onChange: (v: TakeoverInput) => void
}) {
  const set = <K extends keyof TakeoverInput>(k: K, v: TakeoverInput[K]) =>
    onChange({ ...value, [k]: v })

  const lease = leases.find(l => l.id === value.lease_id)
  const release = RELEASE_META[value.release_type ?? 'guaranteed']

  return (
    <>
      <div className="grid-2">
        <Field label="Which lease">
          <select
            className="inp"
            value={value.lease_id}
            onChange={e => onChange({ ...value, lease_id: e.target.value, outgoing_tenant_id: null })}
          >
            {leases.map(l => (
              <option key={l.id} value={l.id}>
                {l.property?.name ?? 'Property'}
                {l.unit_number ? ` · ${l.unit_number}` : ''} — {l.start_date} to {l.end_date}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Why they are leaving">
          <select className="inp" value={value.reason} onChange={e => set('reason', e.target.value as TakeoverReason)}>
            {(Object.keys(REASON_META) as TakeoverReason[]).map(r => (
              <option key={r} value={r}>{REASON_META[r].label}</option>
            ))}
          </select>
        </Field>
      </div>

      {/* The tenancy's own roster, so the leaver is picked rather than retyped
          — and so the record points at a real row where one exists. */}
      {lease && (lease.tenants?.length ?? 0) > 0 && (
        <Field label="Who is leaving">
          <select
            className="inp"
            value={value.outgoing_tenant_id ?? ''}
            onChange={e => {
              const id = e.target.value || null
              const t = lease.tenants.find(x => x.id === id)
              onChange({
                ...value,
                outgoing_tenant_id: id,
                outgoing_name: t?.name ?? value.outgoing_name,
                outgoing_email: t?.email ?? value.outgoing_email,
              })
            }}
          >
            <option value="">Someone not on the roster</option>
            {lease.tenants.map(t => (
              <option key={t.id} value={t.id}>{t.name || t.email || 'Unnamed'}</option>
            ))}
          </select>
        </Field>
      )}

      {!value.outgoing_tenant_id && (
        <div className="grid-2">
          <Field label="Leaving tenant’s name">
            <input className="inp" value={value.outgoing_name ?? ''} onChange={e => set('outgoing_name', e.target.value)} />
          </Field>
          <Field label="Their email">
            <input className="inp" value={value.outgoing_email ?? ''} onChange={e => set('outgoing_email', e.target.value)} />
          </Field>
        </div>
      )}

      {/* The deal. Given its own framed block because it is the decision this
          whole record exists to capture, and the live explanation underneath
          changes as the landlord changes the choice. */}
      <div className="deal">
        <Field label="What you have agreed">
          <select
            className="inp"
            value={value.release_type ?? 'guaranteed'}
            onChange={e => set('release_type', e.target.value as ReleaseType)}
          >
            <option value="guaranteed">Sublet — original tenant stays liable</option>
            <option value="released">Reassignment — original tenant released</option>
            <option value="undecided">Not agreed yet</option>
          </select>
        </Field>
        <div className="deal-note" style={{ color: release.color, background: release.bg, border: `1px solid ${release.border}` }}>
          {release.meaning}
        </div>
      </div>

      <div className="grid-3">
        <Field label="Handover date" hint="The first day the replacement owes the rent">
          <input
            type="date" className="inp"
            value={value.effective_from ?? ''}
            onChange={e => set('effective_from', e.target.value || null)}
          />
        </Field>
        <Field label="Status">
          <select className="inp" value={value.status ?? 'requested'} onChange={e => set('status', e.target.value as TakeoverStatus)}>
            {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </Field>
        <Field label="Your fee" hint="If the lease allows one">
          <input
            type="number" min={0} step="0.01" className="inp"
            value={value.fee_amount ?? ''}
            onChange={e => set('fee_amount', e.target.value ? Number(e.target.value) : null)}
          />
        </Field>
      </div>

      <div className="grid-2">
        <Field label="Replacement’s name">
          <input className="inp" value={value.replacement_name ?? ''} onChange={e => set('replacement_name', e.target.value)} placeholder="Leave blank until you have one" />
        </Field>
        <Field label="Their email">
          <input className="inp" value={value.replacement_email ?? ''} onChange={e => set('replacement_email', e.target.value)} />
        </Field>
      </div>

      <Field
        label="The deposit"
        hint={DEPOSIT_META[value.deposit_handling ?? 'undecided'].meaning}
      >
        <select
          className="inp"
          value={value.deposit_handling ?? 'undecided'}
          onChange={e => set('deposit_handling', e.target.value as DepositHandling)}
        >
          {(Object.keys(DEPOSIT_META) as DepositHandling[]).map(d => (
            <option key={d} value={d}>{DEPOSIT_META[d].label}</option>
          ))}
        </select>
      </Field>

      <Field label="Notes">
        <textarea className="inp ta" rows={2} value={value.notes ?? ''} onChange={e => set('notes', e.target.value)} />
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

  .tk-loading { min-height: 60vh; display: flex; align-items: center; justify-content: center; font-family: 'DM Sans', sans-serif; font-size: 14px; color: #9b9b9b; }
  .tk-wrap { max-width: 1040px; margin: 0 auto; padding: 28px 20px 90px; font-family: 'DM Sans', sans-serif; }
  .tk-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
  .tk-title { font-size: 24px; font-weight: 700; color: #0f172a; letter-spacing: -0.4px; }
  .tk-sub { font-size: 13px; color: #64748b; margin-top: 4px; max-width: 600px; line-height: 1.55; }

  .alert-ok { background: #ecfdf5; border: 1.5px solid #a7f3d0; color: #065f46; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
  .alert-err { background: #fee2e2; border: 1.5px solid #fca5a5; color: #991b1b; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }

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
  .row-body { display: flex; align-items: flex-start; gap: 16px; padding: 14px 16px 12px; }
  .row-main { flex: 1; min-width: 0; }
  .row-top { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
  .tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 3px 8px; border-radius: 20px; }
  .tag.soft { background: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0; }
  .row-title { background: none; border: none; padding: 0; font-family: inherit; font-size: 15px; font-weight: 600; color: #0f172a; cursor: pointer; text-align: left; line-height: 1.35; }
  .row-title:hover { text-decoration: underline; }
  .row-meta { font-size: 11.5px; color: #94a3b8; margin-top: 3px; }
  .row-blurb { font-size: 12.5px; color: #64748b; margin-top: 6px; line-height: 1.5; }

  .row-side { width: 190px; flex-shrink: 0; }
  .side-line { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 2px 0; }
  .side-k { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #94a3b8; }
  .side-v { font-size: 12px; font-weight: 600; color: #0f172a; text-align: right; }
  .side-v.muted { color: #cbd5e1; font-weight: 500; }
  .cost { margin-top: 8px; padding-top: 8px; border-top: 1px solid #f1f5f9; text-align: right; }
  .cost-v { font-size: 16px; font-weight: 700; color: #dc2626; }
  .cost-k { font-size: 10px; color: #94a3b8; margin-top: 2px; line-height: 1.4; }

  /* The sentence. A conclusion, so it spans the row. */
  .liability { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; padding: 10px 16px; border-top: 1px solid #f1f5f9; }
  .liability.covered  { background: #f0fdf4; }
  .liability.unagreed { background: #fff1f2; }
  .liability.exposed  { background: #fffbeb; }
  .liability-k { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #94a3b8; flex-shrink: 0; }
  .liability-v { font-size: 13px; font-weight: 600; color: #0f172a; line-height: 1.55; flex: 1; min-width: 220px; }
  .liability.unagreed .liability-k { color: #be123c; }
  .liability.unagreed .liability-v { color: #881337; }
  .liability.covered  .liability-k { color: #059669; }
  .liability.covered  .liability-v { color: #065f46; }
  .liability.exposed  .liability-k { color: #b45309; }
  .liability.exposed  .liability-v { color: #78350f; }

  .row-foot { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 16px; border-top: 1px solid #f1f5f9; background: #fcfdfe; }
  .foot-right { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
  .foot-warn { font-size: 11px; font-weight: 600; color: #b45309; }
  .release-pill { font-size: 10.5px; font-weight: 700; padding: 4px 10px; border-radius: 20px; }

  .drawer { border-top: 1px solid #f1f5f9; background: #fcfdfe; padding: 16px 18px; }
  .checklist { margin-bottom: 18px; }
  .check { display: flex; align-items: flex-start; gap: 10px; width: 100%; text-align: left; background: #fff; border: 1.5px solid #e2e8f0; border-radius: 9px; padding: 10px 12px; margin-bottom: 7px; cursor: pointer; font-family: inherit; }
  .check:hover { border-color: #cbd5e1; }
  .check.on { background: #f0fdf4; border-color: #a7f3d0; }
  .check-box { width: 18px; height: 18px; border-radius: 5px; border: 1.5px solid #cbd5e1; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; color: #047857; flex-shrink: 0; background: #fff; }
  .check.on .check-box { background: #047857; border-color: #047857; color: #fff; }
  .check-main { flex: 1; min-width: 0; }
  .check-label { display: block; font-size: 12.5px; font-weight: 600; color: #0f172a; }
  .check-risk { display: block; font-size: 11.5px; color: #b45309; margin-top: 3px; line-height: 1.5; }

  .deal { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 10px; padding: 13px 14px; margin-bottom: 13px; }
  .deal .field { margin-bottom: 9px; }
  .deal-note { font-size: 12px; border-radius: 8px; padding: 9px 11px; line-height: 1.55; font-weight: 500; }

  .card { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; margin-bottom: 16px; }
  .add-card { border-color: #cbd5e1; }
  .card-hd { padding: 13px 18px; border-bottom: 1px solid #f1f5f9; }
  .card-title { font-size: 12px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.6px; }
  .card-bd { padding: 16px 18px; }
  .form-foot { display: flex; align-items: center; gap: 10px; margin-top: 6px; }

  .field { margin-bottom: 13px; }
  .lbl { display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 5px; }
  .hint { font-size: 11px; color: #94a3b8; margin-top: 4px; line-height: 1.5; }
  .inp { width: 100%; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 8px 11px; font-size: 13px; color: #0f172a; background: #fff; font-family: inherit; }
  .inp:focus { outline: none; border-color: #94a3b8; }
  .inp.ta { resize: vertical; line-height: 1.5; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }

  .btn-soft { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 5px 11px; font-size: 12px; font-weight: 600; color: #475569; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .btn-soft:hover { border-color: #cbd5e1; color: #0f172a; }
  .btn-dark { background: #0f172a; color: #fff; border: none; border-radius: 9px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .btn-dark:hover { background: #1e293b; }
  .btn-dark:disabled { background: #cbd5e1; cursor: default; }
  .btn-danger { background: none; border: none; color: #dc2626; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; margin-left: auto; }
  .btn-danger:hover { text-decoration: underline; }

  .pitch { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
  .pitch-hd { padding: 18px 20px 14px; border-bottom: 1px solid #f1f5f9; }
  .pitch-title { font-size: 15px; font-weight: 700; color: #0f172a; }
  .pitch-sub { font-size: 13px; color: #64748b; margin-top: 5px; line-height: 1.6; max-width: 580px; }
  .pitch-row { display: flex; gap: 13px; padding: 14px 20px; border-bottom: 1px solid #f1f5f9; }
  .pitch-main { flex: 1; min-width: 0; }
  .pitch-name { display: block; font-size: 13.5px; font-weight: 700; }
  .pitch-blurb { display: block; font-size: 12.5px; color: #64748b; margin-top: 3px; line-height: 1.55; }
  .pitch-foot { padding: 14px 20px; background: #fcfdfe; font-size: 12.5px; color: #475569; line-height: 1.6; }

  .empty { background: #fff; border: 1.5px dashed #e2e8f0; border-radius: 12px; padding: 40px 24px; text-align: center; }
  .empty-title { font-size: 15px; font-weight: 700; color: #0f172a; }
  .empty-sub { font-size: 13px; color: #64748b; margin: 6px auto 16px; max-width: 440px; line-height: 1.6; }

  @media (max-width: 720px) {
    .row-body { flex-direction: column; gap: 10px; }
    .row-side { width: 100%; border-top: 1px solid #f1f5f9; padding-top: 8px; }
    .cost { text-align: left; }
    .grid-2, .grid-3 { grid-template-columns: 1fr; }
  }
`
