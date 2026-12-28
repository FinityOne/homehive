'use client'

/**
 * The Turn Board — the ten days the whole year turns on.
 *
 * ── Why this is a calendar and not a list ──────────────────────────────────
 *
 * Every other operational screen in this portal is a list sorted by urgency,
 * and for every other screen that is right. Not here. The single most important
 * fact about a student-housing turnover season is not *which* turn is worst,
 * it is that **eleven of them are in the same week**. A list sorted by urgency
 * actively hides that: it interleaves the August pile-up with three turns in
 * October and one in March, and the landlord reads down it one row at a time
 * never seeing the wall.
 *
 * So the spine of this page is the week. Turns are grouped into the week their
 * handover lands in, the weeks run in calendar order, and the heaviest week
 * gets said out loud at the top. That reframes the whole question from "what
 * should I do first" to "how many painters do I need, and when" — which is the
 * decision that is actually being made in May, and the one that costs real
 * money to get wrong.
 *
 * ── The bar is the point ───────────────────────────────────────────────────
 *
 * Each row carries a small timeline: the outgoing tenancy, the gap, the
 * incoming tenancy. It is drawn to scale within the row and it is the fastest
 * way a human reads this kind of data — a landlord scanning fifteen rows sees
 * the three with no white space between the blocks before they have read a
 * single date. Three states are drawn differently on purpose:
 *
 *   • A **gap** is white space with its length written in it.
 *   • A **same-day handover** has no white space at all, so the two blocks
 *     butt together. Nothing else in the layout can produce that, which makes
 *     it unmistakable.
 *   • An **overlap** draws the two blocks *crossing*, in red, with the days of
 *     overlap written across the crossing. This is the one case the screen is
 *     allowed to shout about, because two signed leases on one bed is the most
 *     expensive mistake in the business and there is no graceful way to show
 *     it.
 *
 * ── Exposure is separated, deliberately ───────────────────────────────────
 *
 * A room emptying with nobody signed behind it is not a turn, it is a vacancy,
 * and it belongs to a different clock — marketing's, not the painter's.
 * `turnBoard.ts` refuses to schedule work against a move-in date nobody agreed,
 * and this page honours that by putting those rows in their own section at the
 * foot, under a link to Performance where the question is actually answered.
 * Mixed into the weeks they would compete for attention with handovers that
 * have a real deadline, and a landlord would spend the morning painting a room
 * nobody is arriving to.
 *
 * ── What is not here ───────────────────────────────────────────────────────
 *
 * Any figure. All of them come out of `src/lib/turnBoard.ts`, which
 * `npm run verify:turns` holds to account. This file groups, draws and links.
 */

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { getCurrentUser } from '@/lib/supabase'
import { getPropertiesByOwner, type Property } from '@/lib/properties'
import { getLeasesForOwner, type Lease } from '@/lib/leases'
import { getWorkItems, type WorkItem } from '@/lib/maintenance'
import PageSkeleton from '@/components/loading/PageSkeleton'
import {
  buildTurnBoard, turnsByWeek, peakWeek, describeGap, turnTitle,
  fmtDay, fmtWeek, fmtMoney, STATE_META, RENT_BASIS_NOTE,
  type Turn, type TurnBoard,
} from '@/lib/turnBoard'

/** How far ahead the board looks, as the landlord may change it. */
const HORIZONS = [
  { days: 90,  label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '12 months' },
] as const

export default function TurnsPage() {
  const [board, setBoard] = useState<TurnBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [horizon, setHorizon] = useState<number>(180)
  const [propertyFilter, setPropertyFilter] = useState<string>('all')
  const [properties, setProperties] = useState<Property[]>([])
  const [leases, setLeases] = useState<Lease[]>([])
  const [work, setWork] = useState<WorkItem[]>([])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const user = await getCurrentUser()
      if (!user) { setLoading(false); return }
      const [props, ls, items] = await Promise.all([
        getPropertiesByOwner(user.id),
        getLeasesForOwner(user.id),
        getWorkItems(user.id),
      ])
      if (cancelled) return
      setProperties(props)
      setLeases(ls)
      setWork(items)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [])

  // Rebuilt on every input change rather than fetched again: the engine is
  // pure, so changing the horizon is arithmetic and must not cost a round trip.
  useEffect(() => {
    if (loading) return
    const scoped = propertyFilter === 'all'
      ? properties
      : properties.filter(p => p.id === propertyFilter)
    const scopedIds = new Set(scoped.map(p => p.id))

    setBoard(buildTurnBoard({
      properties: scoped.map(p => ({
        id: p.id, name: p.name, slug: p.slug,
        rental_mode: p.rental_mode, price: p.price, total_rooms: p.total_rooms,
      })),
      leases: leases
        .filter(l => scopedIds.has(l.property_id))
        .map(l => ({
          id: l.id,
          property_id: l.property_id,
          start_date: l.start_date,
          end_date: l.end_date,
          unit_number: l.unit_number,
          rent_amount: l.rent_amount,
          is_demo: l.is_demo,
          tenantNames: (l.tenants ?? []).map(t => t.name ?? '').filter(Boolean),
        })),
      rooms: scoped.flatMap(p =>
        (p.rooms ?? []).map(r => ({ property_id: p.id, name: r.name, price: r.price }))
      ),
      work: work
        .filter(i => scopedIds.has(i.property_id))
        .map(i => ({
          id: i.id, property_id: i.property_id, room_id: i.room_id, area: i.area,
          title: i.title, kind: i.kind, priority: i.priority, status: i.status,
          estimated_cost: i.estimated_cost,
          target_date: i.target_date, scheduled_for: i.scheduled_for,
        })),
      horizonDays: horizon,
    }))
  }, [loading, properties, leases, work, horizon, propertyFilter])

  // Handovers run down the weeks; vacancies go to their own section. See the
  // header comment — mixing them makes a landlord paint an empty room.
  const handovers = useMemo(
    () => (board?.turns ?? []).filter(t => t.state !== 'exposed'),
    [board]
  )
  const exposed = useMemo(
    () => (board?.turns ?? []).filter(t => t.state === 'exposed'),
    [board]
  )
  const weeks = useMemo(() => turnsByWeek(handovers), [handovers])
  const peak = useMemo(() => peakWeek(weeks), [weeks])

  // The page's own wait, once its chunk is warm and only the query is
  // outstanding — the same scaffolding the route fallback shows, so the two
  // halves of one wait do not look like two different screens.
  if (loading) {
    return <PageSkeleton variant="table" label="the turn board" rows={5} />
  }

  const totals = board?.totals
  const urgent = (totals?.overlaps ?? 0) + (totals?.overruns ?? 0) + (totals?.tight ?? 0)

  return (
    <>
      <style>{CSS}</style>
      <div className="tb-wrap">
        <div className="tb-head">
          <div>
            <h1 className="tb-title">Turn Board</h1>
            <p className="tb-sub">
              Every gap between a tenancy ending and the next one starting, with the work
              standing in it. Student housing turns all at once — this is the week-by-week
              view of when, and what it costs if a handover slips.
            </p>
          </div>
          <div className="tb-controls">
            <select
              className="inp sm"
              value={propertyFilter}
              onChange={e => setPropertyFilter(e.target.value)}
            >
              <option value="all">All properties</option>
              {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="seg">
              {HORIZONS.map(h => (
                <button
                  key={h.days}
                  className={`seg-btn${horizon === h.days ? ' on' : ''}`}
                  onClick={() => setHorizon(h.days)}
                >
                  {h.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {properties.length === 0 ? (
          <div className="empty">
            <div className="empty-title">No properties yet</div>
            <div className="empty-sub">
              A turn is the gap between two leases, so this board fills itself once you have
              a property with tenancies on it.
            </div>
            <Link href="/landlord/listings/new" className="btn-dark">Add a property</Link>
          </div>
        ) : (
          <>
            {/* Pressure first, then the money. `tight` is counted with the
                other two because a schedule that cannot work is a problem
                today, not on the day it fails. */}
            <div className="kpis">
              <Kpi
                label="Needs you"
                value={String(urgent)}
                sub={urgent > 0 ? 'double-booked, overrunning or too tight' : 'nothing is late'}
                tone={urgent > 0 ? 'bad' : undefined}
              />
              <Kpi
                label="Turns ahead"
                value={String(totals?.scheduled ?? 0)}
                sub={peak ? `${peak.turns.length} in one week` : undefined}
              />
              <Kpi
                label="Days empty"
                value={String(totals?.gapDays ?? 0)}
                sub="across every booked handover"
              />
              <Kpi
                label="Work to do"
                value={String(totals?.openWork ?? 0)}
                sub={totals?.estimatedCost ? `${fmtMoney(totals.estimatedCost)} estimated` : 'nothing logged'}
              />
              {/* Shown only when it is real. A standing "$0 lost" is a figure
                  that trains the landlord to stop reading the row. */}
              {!!totals?.overrunCost && (
                <Kpi
                  label="Rent lost to overruns"
                  value={fmtMoney(totals.overrunCost)}
                  sub="already spent, not a forecast"
                  tone="bad"
                />
              )}
            </div>

            {/* The crunch, said out loud. This is the sentence the page exists
                to deliver, so it goes above the board rather than being left
                for the landlord to infer from the grouping. */}
            {peak && (
              <div className="crunch">
                <span className="crunch-k">Busiest week</span>
                <strong>{fmtWeek(peak.weekStart)}</strong>
                <span className="crunch-d">
                  — {peak.turns.length} handovers land in the same seven days.
                  {peak.turns.length > 2 && ' Book help before the rooms are empty, not after.'}
                </span>
              </div>
            )}

            {/* A by-the-room lease that never named its room cannot be placed
                on a board whose rows are rooms. Reported rather than dropped:
                a board that silently omits a tenancy is lying by omission. */}
            {!!board?.unplaceable.length && (
              <div className="notice">
                <strong>Some tenancies are not on this board.</strong>{' '}
                {board.unplaceable.map(u => `${u.property.name} (${u.leases})`).join(', ')} —
                these are let by the room but their leases do not name which room, so there is
                no way to tell which one turns. Set the room on the lease and they will appear.
              </div>
            )}

            {weeks.length === 0 ? (
              <div className="empty">
                <div className="empty-title">No handovers in the next {HORIZONS.find(h => h.days === horizon)?.label}</div>
                <div className="empty-sub">
                  Nothing is scheduled to change hands in this window. Widen it, or check the
                  rooms with nobody signed behind them below.
                </div>
              </div>
            ) : (
              weeks.map(week => (
                <section key={week.weekStart} className="week">
                  <div className="week-hd">
                    <span className="week-name">{fmtWeek(week.weekStart)}</span>
                    <span className={`week-meta${peak?.weekStart === week.weekStart ? ' peak' : ''}`}>
                      {week.turns.length} {week.turns.length === 1 ? 'handover' : 'handovers'}
                      {peak?.weekStart === week.weekStart && ' · busiest'}
                    </span>
                  </div>
                  {week.turns.map(turn => <TurnRow key={turn.key + turn.outgoing?.id} turn={turn} />)}
                </section>
              ))
            )}

            {/* Vacancies, kept apart and handed to the screen that owns them. */}
            {exposed.length > 0 && (
              <section className="week">
                <div className="week-hd">
                  <span className="week-name">Nobody signed behind them</span>
                  <span className="week-meta">{exposed.length} {exposed.length === 1 ? 'room' : 'rooms'}</span>
                </div>
                <p className="section-note">
                  These rooms empty with no tenancy behind them. That is a vacancy rather than a
                  handover — there is no deadline to schedule work against, so nothing here is
                  given one. <Link href="/landlord/performance">Performance</Link> says whether
                  they are on pace to fill, and <Link href="/landlord/promote">Promote</Link> is
                  how you get them seen.
                </p>
                {exposed.map(turn => <TurnRow key={turn.key + turn.outgoing?.id} turn={turn} />)}
              </section>
            )}
          </>
        )}
      </div>
    </>
  )
}

// ─── A TURN ──────────────────────────────────────────────────────────────────

function TurnRow({ turn }: { turn: Turn }) {
  const [open, setOpen] = useState(false)
  const meta = STATE_META[turn.state]
  const basisNote = RENT_BASIS_NOTE[turn.rentBasis]

  return (
    <div className={`row${meta.urgent ? ' urgent' : ''}`}>
      <div className="row-body">
        <div className="row-main">
          <div className="row-top">
            <span className="tag" style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` }}>
              {meta.label}
            </span>
            {turn.unscheduled > 0 && (
              <span className="tag soft">{turn.unscheduled} undated</span>
            )}
          </div>

          <Link href={`/landlord/listings/${turn.property.slug}`} className="row-title">
            {turnTitle(turn)}
          </Link>
          <div className="row-blurb">{meta.blurb}</div>

          <Timeline turn={turn} />
        </div>

        <div className="row-side">
          <SideLine k="Out" v={fmtDay(turn.outgoing?.end_date ?? null)} />
          <SideLine k="In" v={turn.readyBy ? fmtDay(turn.readyBy) : 'nobody signed'} muted={!turn.readyBy} />
          <SideLine k="Gap" v={describeGap(turn.gapDays)} />
          {/* Cost is only shown where it is real money, and always with the
              basis it was priced from — a landlord checking this against their
              own arithmetic has to see which rent we divided. */}
          {turn.overrunCost > 0 && (
            <div className="cost">
              <div className="cost-v">{fmtMoney(turn.overrunCost)}</div>
              <div className="cost-k">
                lost so far · {turn.overrunDays} {turn.overrunDays === 1 ? 'day' : 'days'} × a
                30th of {turn.rentBasis === 'lease' ? 'the new rent' : 'the asking rent'}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="row-foot">
        <button className="btn-soft" onClick={() => setOpen(v => !v)} disabled={turn.work.length === 0}>
          {turn.work.length === 0
            ? 'No work logged'
            : `${open ? 'Hide' : 'Show'} ${turn.work.length} ${turn.work.length === 1 ? 'job' : 'jobs'}`}
        </button>
        {turn.estimatedCost > 0 && (
          <span className="foot-note">{fmtMoney(turn.estimatedCost)} estimated</span>
        )}
        {basisNote && <span className="foot-note dim">{basisNote}</span>}
        <div className="foot-right">
          <Link href="/landlord/maintenance" className="btn-soft">Add a job</Link>
          {turn.incoming && (
            <Link href={`/landlord/leases/${turn.incoming.id}`} className="btn-soft">Incoming lease</Link>
          )}
        </div>
      </div>

      {open && turn.work.length > 0 && (
        <div className="jobs">
          {turn.work.map(job => (
            <div key={job.id} className="job">
              <span className="job-title">{job.title}</span>
              <span className="job-meta">
                {job.priority}
                {job.area ? ` · ${job.area}` : ' · whole property'}
                {job.target_date ? ` · due ${fmtDay(job.target_date)}` : ' · no date set'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * The out → gap → in bar.
 *
 * Widths are proportional within the row, with a floor so a one-day gap is
 * still visible rather than a hairline. The overlap case reverses the layout
 * and draws the blocks crossing, because there is no honest way to show two
 * leases on one bed as a tidy sequence.
 */
function Timeline({ turn }: { turn: Turn }) {
  if (!turn.outgoing?.end_date) return null

  // No incoming lease: a single block with open space after it, and no
  // pretence of a second end.
  if (!turn.readyBy || turn.gapDays == null) {
    return (
      <div className="tl">
        <div className="tl-out" style={{ flex: 2 }}>
          <span className="tl-lbl">tenancy ends {fmtDay(turn.outgoing.end_date)}</span>
        </div>
        <div className="tl-void" style={{ flex: 3 }}>
          <span className="tl-lbl dim">nobody signed</span>
        </div>
      </div>
    )
  }

  if (turn.gapDays < 0) {
    return (
      <div className="tl overlap">
        <div className="tl-out" style={{ flex: 3 }}>
          <span className="tl-lbl">ends {fmtDay(turn.outgoing.end_date)}</span>
        </div>
        <div className="tl-cross">
          <span className="tl-lbl">{describeGap(turn.gapDays)}</span>
        </div>
        <div className="tl-in" style={{ flex: 3 }}>
          <span className="tl-lbl">starts {fmtDay(turn.readyBy)}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="tl">
      <div className="tl-out" style={{ flex: 2 }}>
        <span className="tl-lbl">ends {fmtDay(turn.outgoing.end_date)}</span>
      </div>
      {turn.gapDays > 0 && (
        <div className="tl-gap" style={{ flex: Math.min(4, Math.max(1, turn.gapDays / 3)) }}>
          <span className="tl-lbl dim">{turn.gapDays}d</span>
        </div>
      )}
      <div className="tl-in" style={{ flex: 2 }}>
        <span className="tl-lbl">starts {fmtDay(turn.readyBy)}</span>
      </div>
    </div>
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

function SideLine({ k, v, muted }: { k: string; v: string; muted?: boolean }) {
  return (
    <div className="side-line">
      <span className="side-k">{k}</span>
      <span className={`side-v${muted ? ' muted' : ''}`}>{v}</span>
    </div>
  )
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  .tb-loading { min-height: 60vh; display: flex; align-items: center; justify-content: center; font-family: 'DM Sans', sans-serif; font-size: 14px; color: #9b9b9b; }
  .tb-wrap { max-width: 1040px; margin: 0 auto; padding: 28px 20px 90px; font-family: 'DM Sans', sans-serif; }
  .tb-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
  .tb-title { font-size: 24px; font-weight: 700; color: #0f172a; letter-spacing: -0.4px; }
  .tb-sub { font-size: 13px; color: #64748b; margin-top: 4px; max-width: 580px; line-height: 1.55; }
  .tb-controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }

  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(148px, 1fr)); gap: 12px; margin-bottom: 16px; }
  .kpi { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
  .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #94a3b8; margin-bottom: 5px; }
  .kpi-val { font-size: 20px; font-weight: 700; color: #0f172a; }
  .kpi-val.bad { color: #dc2626; }
  .kpi-val.warn { color: #b45309; }
  .kpi-sub { font-size: 11px; color: #94a3b8; margin-top: 2px; line-height: 1.4; }

  .crunch { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; background: #fffbeb; border: 1.5px solid #fde68a; border-radius: 12px; padding: 12px 16px; margin-bottom: 16px; font-size: 13px; color: #78350f; }
  .crunch-k { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #b45309; }
  .crunch-d { color: #92400e; }

  .notice { background: #eff6ff; border: 1.5px solid #bfdbfe; border-radius: 12px; padding: 12px 16px; margin-bottom: 16px; font-size: 12.5px; color: #1e3a8a; line-height: 1.55; }

  .week { margin-bottom: 10px; }
  .week-hd { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 0 2px 7px; margin-top: 20px; }
  .week-name { font-size: 13px; font-weight: 700; color: #0f172a; letter-spacing: -0.1px; }
  .week-meta { font-size: 11px; font-weight: 600; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.5px; }
  .week-meta.peak { color: #b45309; }
  .section-note { font-size: 12.5px; color: #64748b; line-height: 1.6; margin: 0 2px 12px; }
  .section-note a { color: #1d4ed8; font-weight: 600; text-decoration: none; }
  .section-note a:hover { text-decoration: underline; }

  .row { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 12px; margin-bottom: 10px; overflow: hidden; }
  .row.urgent { border-left: 4px solid #dc2626; }
  .row-body { display: flex; align-items: flex-start; gap: 16px; padding: 14px 16px 12px; }
  .row-main { flex: 1; min-width: 0; }
  .row-top { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
  .tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 3px 8px; border-radius: 20px; }
  .tag.soft { background: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0; }
  .row-title { display: inline-block; font-size: 15px; font-weight: 600; color: #0f172a; text-decoration: none; line-height: 1.35; }
  .row-title:hover { text-decoration: underline; }
  .row-blurb { font-size: 12.5px; color: #64748b; margin-top: 3px; line-height: 1.5; }

  .tl { display: flex; align-items: stretch; gap: 0; margin-top: 10px; height: 30px; border-radius: 7px; overflow: hidden; }
  .tl-out, .tl-in { display: flex; align-items: center; justify-content: center; background: #e0e7ff; color: #3730a3; min-width: 0; }
  .tl-in { background: #d1fae5; color: #065f46; }
  .tl-gap { display: flex; align-items: center; justify-content: center; background: repeating-linear-gradient(45deg, #f8fafc, #f8fafc 5px, #f1f5f9 5px, #f1f5f9 10px); border-top: 1.5px dashed #cbd5e1; border-bottom: 1.5px dashed #cbd5e1; min-width: 34px; }
  .tl-void { display: flex; align-items: center; justify-content: center; background: repeating-linear-gradient(45deg, #fff, #fff 5px, #f8fafc 5px, #f8fafc 10px); border: 1.5px dashed #e2e8f0; border-left: none; }
  /* The overlap: the two blocks cross, in red. Nothing else in this layout can
     produce a crossing, which is what makes a double-booking unmistakable. */
  .tl.overlap .tl-out { background: #fecaca; color: #7f1d1d; }
  .tl.overlap .tl-in { background: #fecaca; color: #7f1d1d; }
  .tl-cross { display: flex; align-items: center; justify-content: center; background: #dc2626; color: #fff; padding: 0 10px; min-width: 110px; }
  .tl-cross .tl-lbl { color: #fff; }
  .tl-lbl { font-size: 10.5px; font-weight: 700; letter-spacing: 0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 6px; }
  .tl-lbl.dim { color: #94a3b8; font-weight: 600; }

  .row-side { width: 190px; flex-shrink: 0; }
  .side-line { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 2px 0; }
  .side-k { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #94a3b8; }
  .side-v { font-size: 12px; font-weight: 600; color: #0f172a; text-align: right; }
  .side-v.muted { color: #cbd5e1; font-weight: 500; }
  .cost { margin-top: 8px; padding-top: 8px; border-top: 1px solid #f1f5f9; text-align: right; }
  .cost-v { font-size: 16px; font-weight: 700; color: #dc2626; }
  .cost-k { font-size: 10px; color: #94a3b8; margin-top: 2px; line-height: 1.4; }

  .row-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 16px; border-top: 1px solid #f1f5f9; background: #fcfdfe; }
  .foot-right { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
  .foot-note { font-size: 11px; font-weight: 600; color: #64748b; }
  .foot-note.dim { color: #94a3b8; font-weight: 500; font-style: italic; }

  .jobs { border-top: 1px solid #f1f5f9; background: #fcfdfe; padding: 4px 16px 10px; }
  .job { display: flex; align-items: baseline; gap: 10px; padding: 6px 0; border-bottom: 1px solid #f8fafc; flex-wrap: wrap; }
  .job:last-child { border-bottom: none; }
  .job-title { font-size: 12.5px; font-weight: 600; color: #0f172a; }
  .job-meta { font-size: 11px; color: #94a3b8; }

  .btn-soft { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 5px 11px; font-size: 12px; font-weight: 600; color: #475569; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .btn-soft:hover:not(:disabled) { border-color: #cbd5e1; color: #0f172a; }
  .btn-soft:disabled { color: #cbd5e1; cursor: default; }
  .btn-dark { background: #0f172a; color: #fff; border: none; border-radius: 9px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .btn-dark:hover { background: #1e293b; }

  .inp, .seg { font-family: inherit; }
  .inp { border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 8px 11px; font-size: 13px; color: #0f172a; background: #fff; }
  .inp.sm { padding: 7px 10px; font-size: 12.5px; }
  .seg { display: inline-flex; background: #f1f5f9; border-radius: 9px; padding: 3px; }
  .seg-btn { background: none; border: none; border-radius: 7px; padding: 6px 13px; font-size: 12.5px; font-weight: 600; color: #64748b; cursor: pointer; font-family: inherit; }
  .seg-btn.on { background: #fff; color: #0f172a; box-shadow: 0 1px 3px rgba(15,23,42,0.08); }

  .empty { background: #fff; border: 1.5px dashed #e2e8f0; border-radius: 12px; padding: 40px 24px; text-align: center; }
  .empty-title { font-size: 15px; font-weight: 700; color: #0f172a; }
  .empty-sub { font-size: 13px; color: #64748b; margin: 6px auto 16px; max-width: 420px; line-height: 1.6; }

  @media (max-width: 720px) {
    .row-body { flex-direction: column; gap: 10px; }
    .row-side { width: 100%; border-top: 1px solid #f1f5f9; padding-top: 8px; }
    .cost { text-align: left; }
  }
`
