// Who owes February's rent.
//
// That is the only question this file exists to answer, and it is the question
// a text thread cannot. A student needs out mid-tenancy — abroad in the spring,
// graduating in December, transferring, broke, or no longer able to live with
// the other three — and in student housing that happens to a predictable share
// of beds every single year.
//
// Two completely different deals can follow, and in a text thread they look
// identical:
//
//   **Sublet (`guaranteed`)** — the replacement pays, but the original tenant
//   stays liable to the landlord for the whole original term. If the
//   replacement stops paying in April, the original tenant owes April.
//
//   **Reassignment (`released`)** — the original tenant is off the hook
//   entirely. The replacement is the tenant. If they default, there is nobody
//   else to chase.
//
// ── The one rule everything here is built around ───────────────────────────
//
// **Silence does not release anybody.** `undecided` means the parties have not
// agreed, and until they do, the person who signed the lease is the person who
// owes the rent. So `liableOn()` reads `guaranteed` and `undecided` exactly the
// same way, and the UI shows `undecided` in a warning colour rather than a
// neutral "to be confirmed" grey.
//
// That is worth being blunt about, because the comfortable implementation is
// the dangerous one. A product that treated `undecided` as neutral, or
// defaulted a new takeover to `released` because it reads as the tidier
// outcome, would be quietly telling a landlord they have no recourse against
// the one person on the agreement who definitely signed it. There is no error
// message for that. There is a tenant who left in January, a replacement who
// stopped paying in April, and a landlord who was told on this screen that it
// was handled.
//
// ── What this file will not do ─────────────────────────────────────────────
//
// **It never invents a handover date.** No `effective_from` means no rent-gap
// figure, no "days until", no verdict about lateness. A takeover approved in
// principle with no date agreed is exactly that, and saying so is more useful
// than a confident number derived from a date nobody chose.
//
// **It never calls a takeover done because the paperwork is signed.** Signed is
// not screened, and screened is not keys-handed-over. `takeoverBlockers()`
// lists what is actually outstanding, and the desk refuses to show a green
// "completed" over a replacement nobody ran a background check on.

import { supabase } from '@/lib/supabase'

import { billingToday } from './rentPayments'

// ─── THE RECORD ──────────────────────────────────────────────────────────────

export type TakeoverReason =
  | 'study_abroad' | 'graduating' | 'transfer' | 'internship'
  | 'financial' | 'roommate_conflict' | 'health' | 'other'

/** Who carries the rent if the replacement stops paying. */
export type ReleaseType = 'guaranteed' | 'released' | 'undecided'

export type TakeoverStatus =
  | 'requested' | 'approved' | 'marketing' | 'candidate'
  | 'signed' | 'completed' | 'declined' | 'withdrawn'

export type DepositHandling = 'undecided' | 'transferred' | 'refunded' | 'retained'

export type Takeover = {
  id: string
  owner_id: string
  lease_id: string
  property_id: string
  outgoing_tenant_id: string | null
  outgoing_name: string | null
  outgoing_email: string | null
  reason: TakeoverReason
  release_type: ReleaseType
  /** The first day the replacement owes the rent. Null until agreed. */
  effective_from: string | null
  replacement_lead_id: string | null
  replacement_name: string | null
  replacement_email: string | null
  status: TakeoverStatus
  fee_amount: number | null
  deposit_handling: DepositHandling
  replacement_screened: boolean
  paperwork_signed: boolean
  rent_chain_confirmed: boolean
  keys_handed_over: boolean
  notes: string | null
  requested_at: string
  decided_at: string | null
  created_at: string
  updated_at: string
  property?: { id: string; name: string; slug: string }
  lease?: { id: string; start_date: string; end_date: string; rent_amount: number | null; unit_number: string | null }
}

// ─── LIABILITY — THE ANSWER ──────────────────────────────────────────────────

export type Liability = {
  /** Who the landlord chases if the rent does not arrive on `date`. */
  party: 'outgoing' | 'replacement' | 'both'
  /** One sentence, in the landlord's words. Shown verbatim. */
  statement: string
  /**
   * True when the original tenant remains on the hook. Drives the colour: this
   * is reassurance for the landlord, so it is never red.
   */
  outgoingStillLiable: boolean
  /**
   * True when nobody has agreed anything yet. The app still reads the original
   * tenant as liable, but the landlord needs to know it is unpapered.
   */
  unagreed: boolean
}

/**
 * Has anybody actually been found to take this over?
 *
 * A lead on the platform counts, and so does a name the landlord typed for
 * somebody they found themselves — the current tenant's friend, a referral from
 * next door. Shared between `liableOn` and `takeoverState` so the two can never
 * disagree about whether a replacement exists, which would let one of them name
 * a person the other says is not there.
 */
function hasReplacement(takeover: Takeover): boolean {
  return !!(
    takeover.replacement_lead_id ||
    takeover.replacement_name?.trim() ||
    takeover.replacement_email?.trim()
  )
}

/**
 * Who owes the rent on a given day.
 *
 * Before the handover date, the original tenant owes it outright — a takeover
 * agreed in November does not move January's rent off them.
 *
 * On and after the handover date, it depends entirely on the deal:
 *
 *   • `released` → the replacement alone. This is the only branch where the
 *     original tenant is actually free, and it requires somebody to have said
 *     so explicitly.
 *   • `guaranteed` → both. The replacement pays; the original tenant is the
 *     guarantee behind them.
 *   • `undecided` → also both, and flagged as unagreed. Silence does not
 *     release anyone from a signed lease, so the default is the safe reading
 *     rather than the tidy one.
 *
 * With no handover date agreed, there is nothing to hand over, so the original
 * tenant owes it. The function never guesses a date to reason from.
 */
export function liableOn(takeover: Takeover, date: string = billingToday()): Liability {
  const outgoing = takeover.outgoing_name?.trim() || 'the original tenant'
  const replacement = takeover.replacement_name?.trim() || 'the replacement'

  // A declined or withdrawn request changed nothing. The lease stands exactly
  // as signed, and saying anything else about liability would be fiction.
  if (takeover.status === 'declined' || takeover.status === 'withdrawn') {
    return {
      party: 'outgoing',
      statement: `${outgoing} is liable — this request did not go ahead and the lease is unchanged.`,
      outgoingStillLiable: true,
      unagreed: false,
    }
  }

  if (!takeover.effective_from) {
    return {
      party: 'outgoing',
      statement: `${outgoing} is liable — no handover date has been agreed yet.`,
      outgoingStillLiable: true,
      unagreed: true,
    }
  }

  // A release to nobody is not a release.
  //
  // Where no replacement has been identified at all, the original tenant owes
  // the rent outright, whatever the agreed `release_type` says — there is no
  // second party for a guarantee to stand behind, and a reassignment cannot
  // assign a lease to a person who does not exist. This is the branch that
  // matters most in practice: an approved takeover whose handover date has
  // passed with nobody found is precisely when a landlord needs to be told
  // *one* name, and "the replacement pays and the original tenant guarantees
  // it" names a person who was never found.
  if (!hasReplacement(takeover)) {
    return {
      party: 'outgoing',
      statement: `${outgoing} is liable — no replacement has been found, so there is nobody for the rent to pass to.`,
      outgoingStillLiable: true,
      unagreed: takeover.release_type === 'undecided',
    }
  }

  if (date < takeover.effective_from) {
    return {
      party: 'outgoing',
      statement: `${outgoing} is liable until ${fmtDay(takeover.effective_from)}.`,
      outgoingStillLiable: true,
      unagreed: false,
    }
  }

  if (takeover.release_type === 'released') {
    return {
      party: 'replacement',
      statement: `${replacement} is liable. ${outgoing} was released from ${fmtDay(takeover.effective_from)} and cannot be chased for this.`,
      outgoingStillLiable: false,
      unagreed: false,
    }
  }

  // `guaranteed` and `undecided` land here together, on purpose.
  const unagreed = takeover.release_type === 'undecided'
  return {
    party: 'both',
    statement: unagreed
      ? `${replacement} pays, and ${outgoing} is still liable — no release has been agreed, and silence does not release anyone from a signed lease.`
      : `${replacement} pays, and ${outgoing} guarantees it for the rest of the original term.`,
    outgoingStillLiable: true,
    unagreed,
  }
}

// ─── STATE — DERIVED ─────────────────────────────────────────────────────────

export type TakeoverState =
  /** The landlord has not answered the tenant yet. */
  | 'awaiting_decision'
  /** Approved, the handover date has passed, and no replacement is agreed. */
  | 'unfilled'
  /** Approved with a date ahead and no replacement yet. The clock is running. */
  | 'searching'
  /** A replacement is proposed but the safety checklist is not clear. */
  | 'blocked'
  /** Papered and clear, handover still ahead. */
  | 'ready'
  /** Handed over and the chain is intact. */
  | 'done'
  /** The landlord said no, or the tenant withdrew. */
  | 'closed'

export const STATE_META: Record<TakeoverState, {
  label: string
  blurb: string
  color: string
  bg: string
  border: string
  urgent: boolean
}> = {
  awaiting_decision: {
    label: 'Needs your answer',
    blurb: 'The tenant has asked and is waiting on you.',
    color: '#b45309', bg: '#fef3c7', border: '#fde68a', urgent: true,
  },
  unfilled: {
    label: 'Handover passed, no replacement',
    blurb: 'The date has gone by with nobody agreed. The original tenant still owes this rent.',
    color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', urgent: true,
  },
  searching: {
    label: 'Looking for a replacement',
    blurb: 'Approved, and the bed needs filling before the handover date.',
    color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', urgent: false,
  },
  blocked: {
    label: 'Not safe to complete',
    blurb: 'A replacement is proposed but something on the checklist is still open.',
    color: '#9f1239', bg: '#fff1f2', border: '#fda4af', urgent: true,
  },
  ready: {
    label: 'Papered and ready',
    blurb: 'Everything is signed and checked. Nothing to do but hand the keys over.',
    color: '#047857', bg: '#ecfdf5', border: '#a7f3d0', urgent: false,
  },
  done: {
    label: 'Handed over',
    blurb: 'The replacement is in and the rent chain is intact.',
    color: '#64748b', bg: '#f8fafc', border: '#e2e8f0', urgent: false,
  },
  closed: {
    label: 'Closed',
    blurb: 'This did not go ahead. The lease is unchanged.',
    color: '#94a3b8', bg: '#f8fafc', border: '#e2e8f0', urgent: false,
  },
}

/**
 * Where this takeover actually stands.
 *
 * `status` is what the landlord has clicked; this is what is true. The two
 * differ in exactly the cases that matter — a takeover marked `signed` with an
 * unscreened replacement is `blocked`, not ready, and one marked `approved`
 * whose handover date went by last week is `unfilled`, not `searching`.
 */
export function takeoverState(takeover: Takeover, today: string = billingToday()): TakeoverState {
  if (takeover.status === 'declined' || takeover.status === 'withdrawn') return 'closed'
  if (takeover.status === 'completed') return 'done'
  if (takeover.status === 'requested') return 'awaiting_decision'

  if (!hasReplacement(takeover)) {
    // The date has passed with nobody agreed: the bed is empty, the rent is
    // still owed, and it is owed by the person who signed.
    if (takeover.effective_from && takeover.effective_from < today) return 'unfilled'
    return 'searching'
  }

  // A replacement exists. Signed is not screened, and screened is not keys.
  return takeoverBlockers(takeover).length > 0 ? 'blocked' : 'ready'
}

/** The checklist, as a landlord would read it back. */
export const CHECKLIST: Array<{
  field: 'replacement_screened' | 'paperwork_signed' | 'rent_chain_confirmed' | 'keys_handed_over'
  label: string
  /** What goes wrong when this one is skipped. */
  risk: string
}> = [
  {
    field: 'replacement_screened',
    label: 'Replacement screened',
    risk: 'an unscreened occupant on your lease, approved by nobody',
  },
  {
    field: 'paperwork_signed',
    label: 'Amendment or new lease signed',
    risk: 'no document says who the tenant is, so the old one still is',
  },
  {
    field: 'rent_chain_confirmed',
    label: 'Rent chain confirmed',
    risk: 'a month that is nobody’s — the classic hole in a sublet',
  },
  {
    field: 'keys_handed_over',
    label: 'Keys handed over',
    risk: 'two people with keys to one room and no record of who holds what',
  },
]

/**
 * What is still outstanding before this is safe to call done.
 *
 * Keys are excluded before the handover date: a landlord cannot have handed
 * over keys for a tenancy that has not started, and listing it as a blocker
 * would make every well-run takeover look incomplete for weeks.
 */
export function takeoverBlockers(takeover: Takeover, today: string = billingToday()): string[] {
  const out: string[] = []
  for (const step of CHECKLIST) {
    if (takeover[step.field]) continue
    if (step.field === 'keys_handed_over') {
      if (!takeover.effective_from || takeover.effective_from > today) continue
    }
    out.push(step.label)
  }
  // Two blockers that are invisible on a checklist of four booleans, and are
  // the two that cost money rather than time.
  //
  // No handover date is the "month that is nobody's" in its purest form: the
  // boxes can all be ticked and the rent still has no day on which it changes
  // hands. A takeover in that state is emphatically not "papered and ready".
  if (!takeover.effective_from) {
    out.push('Handover date agreed')
  }
  if (takeover.release_type === 'undecided') {
    out.push('Release terms agreed in writing')
  }
  return out
}

// ─── THE RENT GAP ────────────────────────────────────────────────────────────

export type RentGap = {
  /** Days between the handover and a replacement being papered. */
  days: number
  /** A day of the lease's rent for each of them. Null when nothing prices it. */
  amount: number | null
  /** Whose money this is, which is the point of computing it. */
  owedBy: 'outgoing' | 'replacement' | 'both'
}

/**
 * The rent nobody has claimed.
 *
 * Only meaningful once a handover date has passed with no replacement papered:
 * before that there is no gap, only a plan. Returns null rather than zero in
 * every other case, so the UI shows nothing instead of a reassuring "$0".
 *
 * `owedBy` comes straight from `liableOn` — the figure is useless without the
 * name attached to it, and the whole failure this feature exists to prevent is
 * a landlord who knows the amount and not the person.
 */
export function rentGap(takeover: Takeover, today: string = billingToday()): RentGap | null {
  if (takeover.status === 'declined' || takeover.status === 'withdrawn') return null
  if (!takeover.effective_from || takeover.effective_from > today) return null
  if (takeoverState(takeover, today) !== 'unfilled') return null

  const days = daysBetween(takeover.effective_from, today)
  if (days <= 0) return null

  const monthly = takeover.lease?.rent_amount ?? null
  const amount = monthly && monthly > 0
    ? Math.round((monthly / 30) * days * 100) / 100
    : null

  return { days, amount, owedBy: liableOn(takeover, today).party }
}

// ─── DISPLAY ─────────────────────────────────────────────────────────────────

export const REASON_META: Record<TakeoverReason, { label: string; icon: string }> = {
  study_abroad:      { label: 'Studying abroad',     icon: '✈' },
  graduating:        { label: 'Graduating early',    icon: '🎓' },
  transfer:          { label: 'Transferring school', icon: '🔀' },
  internship:        { label: 'Internship / co-op',  icon: '💼' },
  financial:         { label: 'Cannot afford it',    icon: '💸' },
  roommate_conflict: { label: 'Roommate conflict',   icon: '⚡' },
  health:            { label: 'Health or family',    icon: '🏥' },
  other:             { label: 'Other',               icon: '•' },
}

export const RELEASE_META: Record<ReleaseType, {
  label: string
  /** What it means for the landlord, plainly. */
  meaning: string
  color: string
  bg: string
  border: string
}> = {
  guaranteed: {
    label: 'Sublet — original tenant stays liable',
    meaning: 'The replacement pays. If they stop, the original tenant owes it for the rest of the term.',
    color: '#047857', bg: '#ecfdf5', border: '#a7f3d0',
  },
  released: {
    label: 'Reassignment — original tenant released',
    meaning: 'The replacement becomes the tenant. If they default there is nobody else to chase.',
    color: '#b45309', bg: '#fffbeb', border: '#fde68a',
  },
  undecided: {
    label: 'Not agreed yet',
    meaning: 'Until this is in writing the original tenant is still liable — silence releases nobody.',
    color: '#9f1239', bg: '#fff1f2', border: '#fda4af',
  },
}

export const DEPOSIT_META: Record<DepositHandling, { label: string; meaning: string }> = {
  undecided:   { label: 'Not decided',  meaning: 'You are holding a deposit belonging to somebody who is leaving.' },
  transferred: { label: 'Transferred',  meaning: 'The replacement bought it from the leaver; you hold it for them now.' },
  refunded:    { label: 'Refunded',     meaning: 'Returned to the leaver; the replacement pays a fresh one.' },
  retained:    { label: 'Retained',     meaning: 'Held against the original tenancy until move-out.' },
}

export const STATUS_ORDER: TakeoverStatus[] = [
  'requested', 'approved', 'marketing', 'candidate', 'signed', 'completed', 'declined', 'withdrawn',
]

export const STATUS_LABEL: Record<TakeoverStatus, string> = {
  requested: 'Requested',
  approved:  'Approved',
  marketing: 'Bed advertised',
  candidate: 'Candidate proposed',
  signed:    'Papered',
  completed: 'Completed',
  declined:  'Declined',
  withdrawn: 'Withdrawn',
}

const STATE_WEIGHT: Record<TakeoverState, number> = {
  awaiting_decision: 0, unfilled: 1, blocked: 2, searching: 3, ready: 4, done: 5, closed: 6,
}

/** Worst first, then soonest handover. */
export function sortTakeovers(rows: Takeover[], today: string = billingToday()): Takeover[] {
  return [...rows].sort((a, b) =>
    STATE_WEIGHT[takeoverState(a, today)] - STATE_WEIGHT[takeoverState(b, today)] ||
    (a.effective_from ?? '9999-12-31').localeCompare(b.effective_from ?? '9999-12-31') ||
    b.requested_at.localeCompare(a.requested_at)
  )
}

export type TakeoverTotals = {
  awaitingDecision: number
  searching: number
  blocked: number
  unfilled: number
  /** `awaitingDecision + blocked + unfilled` — the headline. */
  needsYou: number
  /** Rent sitting unclaimed across every unfilled handover. */
  rentAtRisk: number
  /** Takeovers where no release has been agreed in writing. */
  unagreed: number
  /** Fees recorded on live takeovers. What the policy is earning. */
  fees: number
}

export function tallyTakeovers(rows: Takeover[], today: string = billingToday()): TakeoverTotals {
  const t: TakeoverTotals = {
    awaitingDecision: 0, searching: 0, blocked: 0, unfilled: 0,
    needsYou: 0, rentAtRisk: 0, unagreed: 0, fees: 0,
  }

  for (const row of rows) {
    const state = takeoverState(row, today)
    if (state === 'closed') continue

    if (state === 'awaiting_decision') t.awaitingDecision++
    if (state === 'searching') t.searching++
    if (state === 'blocked') t.blocked++
    if (state === 'unfilled') t.unfilled++

    // Counted on live takeovers only: a release nobody agreed on a handover
    // that already completed is history, and nagging about it teaches the
    // landlord to ignore the figure.
    if (state !== 'done' && row.release_type === 'undecided') t.unagreed++

    const gap = rentGap(row, today)
    if (gap?.amount) t.rentAtRisk += gap.amount
    if (row.fee_amount) t.fees += row.fee_amount
  }

  t.needsYou = t.awaitingDecision + t.blocked + t.unfilled
  t.rentAtRisk = Math.round(t.rentAtRisk * 100) / 100
  t.fees = Math.round(t.fees * 100) / 100
  return t
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────

export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)
  if (Number.isNaN(ms)) return 0
  return Math.round(ms / 86_400_000)
}

export function fmtDay(stamp: string | null): string {
  if (!stamp) return '—'
  return new Date(`${stamp}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })
}

export function fmtMoney(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

/** "Del Rio · Room B" or just the house. */
export function takeoverTitle(takeover: Takeover): string {
  const unit = takeover.lease?.unit_number?.trim()
  const name = takeover.property?.name ?? 'Property'
  return unit ? `${name} · ${unit}` : name
}

// ─── READS AND WRITES ────────────────────────────────────────────────────────

const SELECT = `
  *,
  property:properties ( id, name, slug ),
  lease:leases ( id, start_date, end_date, rent_amount, unit_number )
`

function map(row: any): Takeover {
  return {
    ...row,
    fee_amount: row.fee_amount == null ? null : Number(row.fee_amount),
    lease: row.lease
      ? { ...row.lease, rent_amount: row.lease.rent_amount == null ? null : Number(row.lease.rent_amount) }
      : undefined,
  }
}

export async function getTakeovers(ownerId: string): Promise<Takeover[]> {
  const { data, error } = await supabase
    .from('lease_takeovers')
    .select(SELECT)
    .eq('owner_id', ownerId)
    .order('requested_at', { ascending: false })
  if (error || !data) return []
  return data.map(map)
}

export type TakeoverInput = {
  lease_id: string
  outgoing_tenant_id?: string | null
  outgoing_name?: string | null
  outgoing_email?: string | null
  reason: TakeoverReason
  release_type?: ReleaseType
  effective_from?: string | null
  replacement_lead_id?: string | null
  replacement_name?: string | null
  replacement_email?: string | null
  status?: TakeoverStatus
  fee_amount?: number | null
  deposit_handling?: DepositHandling
  replacement_screened?: boolean
  paperwork_signed?: boolean
  rent_chain_confirmed?: boolean
  keys_handed_over?: boolean
  notes?: string | null
}

export async function createTakeover(
  input: TakeoverInput
): Promise<{ takeover: Takeover | null; error: string | null }> {
  // `owner_id` and `property_id` are deliberately not sent — the table stamps
  // both from the lease, so a request can never be filed under an account that
  // cannot see it. See `takeover_stamp_owner()`.
  const { data, error } = await supabase
    .from('lease_takeovers')
    .insert(normalise(input))
    .select(SELECT)
    .single()
  if (error) return { takeover: null, error: error.message }
  return { takeover: map(data), error: null }
}

export async function updateTakeover(
  id: string,
  patch: Partial<TakeoverInput>
): Promise<{ error: any }> {
  const { error } = await supabase
    .from('lease_takeovers')
    .update(normalise(patch))
    .eq('id', id)
  return { error }
}

export async function deleteTakeover(id: string): Promise<{ error: any }> {
  const { error } = await supabase.from('lease_takeovers').delete().eq('id', id)
  return { error }
}

/** Empty strings from a form are absences, not values. */
function normalise<T extends Record<string, any>>(input: T): T {
  const out: Record<string, any> = { ...input }
  for (const key of [
    'outgoing_name', 'outgoing_email', 'replacement_name', 'replacement_email',
    'effective_from', 'notes', 'outgoing_tenant_id', 'replacement_lead_id',
  ]) {
    if (out[key] === '') out[key] = null
  }
  return out as T
}
