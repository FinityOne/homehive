// The dates that make a let legal, and the one that makes it a citation.
//
// Every other clock in this portal is about money: rent due, late fees, lease
// end. This one is about permission. A rental licence, an occupancy permit, a
// safety certificate and an insurance policy are what entitle a landlord to
// collect any of that money in the first place, and in several states an
// unlicensed landlord cannot enforce the lease or file to evict until the
// licence is current. The paperwork is not admin — it is the floor the rest of
// the product stands on.
//
// ── Status is derived, always ──────────────────────────────────────────────
//
// There is no status column, and `complianceStatus` is the only thing in the
// app allowed to decide whether a document is current. A stored status is a
// cache of a date comparison that goes stale at midnight, quietly, on the one
// night it matters — and this codebase has paid for that twice already
// (`late_fees_applied` is corrupt and derived around; `leases.status` is barred
// by a check constraint from ever holding 'expired'). The same mistake is not
// worth making a third time for a licence that fines by the day.
//
// ── Null is "does not expire", never "expired" ─────────────────────────────
//
// A one-off certificate with no renewal date is a perfectly good document. The
// tempting shortcut — treating a missing `expires_on` as overdue so nothing
// slips through — would fill the board with permanent red on items that are
// completely fine, and a board that is permanently red is a board nobody
// reads. It gets its own status, `no_expiry`, and sorts last.
//
// ── The occupancy cross-check ──────────────────────────────────────────────
//
// The most valuable thing in this file, and the thing no generic property
// software does. Nearly every college town caps the number of *unrelated*
// adults who may occupy one dwelling — three is the classic figure, and a
// four-bedroom house let by the room is four unrelated adults. It is the
// ordinance student landlords are actually cited under.
//
// HomeHive already knows how many tenants are signed for any given date. So
// once a landlord records the cap their permit states, the app can say "this
// permit allows 3; you have 4 signed from 1 August" — while the fourth lease is
// still a draft, rather than after the letter arrives. Two rules keep that from
// becoming noise:
//
//   • **It only speaks when it has a permit to quote.** No `occupancy_cap` on
//     file means silence, not an assumed three. Inventing an ordinance and
//     then warning a landlord they are breaking it would be worse than saying
//     nothing — it is the kind of confident wrong that gets a product closed.
//   • **It counts people, not leases.** Four roommates on one joint lease are
//     four occupants. Counting signed tenancies would read a by-the-room house
//     as four and a joint-lease house as one, for the same four students.

import { supabase } from '@/lib/supabase'

import { billingToday } from './rentPayments'

// ─── THE RECORD ──────────────────────────────────────────────────────────────

export type ComplianceKind =
  | 'rental_license' | 'occupancy_permit' | 'insurance'
  | 'safety_inspection' | 'hoa' | 'tax' | 'utility_account' | 'other'

export type ComplianceItem = {
  id: string
  owner_id: string
  property_id: string
  kind: ComplianceKind
  label: string
  authority: string | null
  reference: string | null
  issued_on: string | null
  /** Null means "does not expire". Never "expired". */
  expires_on: string | null
  renew_lead_days: number
  /** Filed with the authority and waiting on them. The one stored state. */
  renewal_filed_at: string | null
  /** Max unrelated occupants, as stated by this permit. Permits only. */
  occupancy_cap: number | null
  document_url: string | null
  notes: string | null
  created_at: string
  updated_at: string
  property?: { id: string; name: string; slug: string }
}

// ─── KIND METADATA ───────────────────────────────────────────────────────────

export const KIND_META: Record<ComplianceKind, {
  label: string
  /** What it is, for a landlord who has not met the term. */
  blurb: string
  /** Why a lapse costs money, in one clause. Shown on the empty state. */
  stake: string
  icon: string
  color: string
  bg: string
  /** Typical processing time, used as the default renewal lead. */
  leadDays: number
}> = {
  rental_license: {
    label: 'Rental licence',
    blurb: 'The city registration that permits letting this address at all',
    stake: 'in many states an unlicensed landlord cannot enforce the lease or file to evict',
    icon: '🏛', color: '#9f1239', bg: '#fff1f2', leadDays: 60,
  },
  occupancy_permit: {
    label: 'Occupancy permit',
    blurb: 'States the maximum number of unrelated adults who may live here',
    stake: 'the unrelated-occupant ordinance is what student landlords are usually cited under',
    icon: '👥', color: '#6d28d9', bg: '#f5f3ff', leadDays: 60,
  },
  insurance: {
    label: 'Insurance',
    blurb: 'Landlord or liability policy, and the certificate that proves it',
    stake: 'a policy that lapsed in March is discovered in July, by a claim',
    icon: '🛡', color: '#1d4ed8', bg: '#eff6ff', leadDays: 30,
  },
  safety_inspection: {
    label: 'Safety inspection',
    blurb: 'Fire, smoke/CO, electrical or the annual city inspection',
    stake: 'an expired certificate is a stop-work order on a turn you cannot reschedule',
    icon: '🧯', color: '#b45309', bg: '#fffbeb', leadDays: 45,
  },
  hoa: {
    label: 'HOA registration',
    blurb: 'Association approval or rental registration, where one is required',
    stake: 'an unregistered let can draw a fine per month and a demand to vacate',
    icon: '📋', color: '#0e7490', bg: '#ecfeff', leadDays: 45,
  },
  tax: {
    label: 'Rental tax licence',
    blurb: 'Transaction privilege or rental tax registration',
    stake: 'back tax plus penalty is assessed from the first month let, not from discovery',
    icon: '🧾', color: '#047857', bg: '#ecfdf5', leadDays: 30,
  },
  utility_account: {
    label: 'Utility account',
    blurb: 'An account that has to stay in the owner’s name between tenancies',
    stake: 'a closed account on handover day is a turn that stops dead',
    icon: '💡', color: '#64748b', bg: '#f8fafc', leadDays: 14,
  },
  other: {
    label: 'Other',
    blurb: 'Anything else with a date on it',
    stake: 'whatever it is, it expires on a day nobody is watching',
    icon: '📄', color: '#475569', bg: '#f1f5f9', leadDays: 30,
  },
}

export const KIND_ORDER: ComplianceKind[] = [
  'rental_license', 'occupancy_permit', 'safety_inspection',
  'insurance', 'tax', 'hoa', 'utility_account', 'other',
]

// ─── STATUS, DERIVED ─────────────────────────────────────────────────────────

export type ComplianceStatus =
  /** Past `expires_on`. The let may not be lawful right now. */
  | 'expired'
  /** Inside the renewal lead time. Start it today. */
  | 'due'
  /** Filed with the authority, waiting on them, not yet expired. */
  | 'filed'
  /** Current, with room to spare. */
  | 'current'
  /** No expiry recorded — a perfectly good permanent document. */
  | 'no_expiry'
  /** No dates at all yet. Recorded, but says nothing. */
  | 'unknown'

export const STATUS_META: Record<ComplianceStatus, {
  label: string
  color: string
  bg: string
  border: string
  /** Does it need the landlord today? Drives the headline count. */
  urgent: boolean
}> = {
  expired:   { label: 'Expired',        color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', urgent: true },
  due:       { label: 'Renew now',      color: '#b45309', bg: '#fef3c7', border: '#fde68a', urgent: true },
  filed:     { label: 'Filed, waiting', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', urgent: false },
  current:   { label: 'Current',        color: '#047857', bg: '#ecfdf5', border: '#a7f3d0', urgent: false },
  no_expiry: { label: 'No expiry',      color: '#64748b', bg: '#f8fafc', border: '#e2e8f0', urgent: false },
  unknown:   { label: 'No dates yet',   color: '#94a3b8', bg: '#f8fafc', border: '#e2e8f0', urgent: false },
}

/**
 * Is this document current?
 *
 * The only place in the app allowed to answer, and it answers from the dates
 * every time rather than from anything written down.
 *
 * Order matters. `expired` is checked before `filed`, because a renewal sent to
 * the city does not make a lapsed licence lawful — the let is unlicensed today
 * whatever is in the post, and a board that showed "filed, waiting" over an
 * expired licence would be telling the landlord they are covered when they are
 * not. `filed` is a reassurance available only while the document is still
 * valid.
 */
export function complianceStatus(
  item: Pick<ComplianceItem, 'expires_on' | 'issued_on' | 'renew_lead_days' | 'renewal_filed_at'>,
  today: string = billingToday(),
): ComplianceStatus {
  if (!item.expires_on) {
    // Nothing expires and nothing is recorded: the row exists but says nothing
    // yet, which is different from a document that genuinely never lapses.
    return item.issued_on ? 'no_expiry' : 'unknown'
  }

  // The whole expiry day belongs to the document — a licence good through the
  // 31st is good on the 31st. Same rule as rent (`isPastDue`) and maintenance
  // (`isOverdue`), judged on the Phoenix calendar rather than UTC, which west
  // of UTC would expire things on the afternoon before they expire.
  if (item.expires_on < today) return 'expired'

  if (item.renewal_filed_at) return 'filed'

  const lead = Number.isFinite(item.renew_lead_days) ? item.renew_lead_days : 60
  if (daysUntil(item.expires_on, today) <= lead) return 'due'

  return 'current'
}

/** Whole days from `today` to `stamp`. Negative once it has passed. */
export function daysUntil(stamp: string, today: string = billingToday()): number {
  const ms = Date.parse(`${stamp}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)
  if (Number.isNaN(ms)) return 0
  return Math.round(ms / 86_400_000)
}

/** "expired 12 days ago" / "expires in 9 days" / "no expiry recorded". */
export function describeExpiry(item: ComplianceItem, today: string = billingToday()): string {
  if (!item.expires_on) return 'no expiry recorded'
  const n = daysUntil(item.expires_on, today)
  if (n < 0) return `expired ${Math.abs(n)} ${plural(Math.abs(n), 'day')} ago`
  if (n === 0) return 'expires today'
  return `expires in ${n} ${plural(n, 'day')}`
}

function plural(n: number, word: string): string {
  return n === 1 ? word : `${word}s`
}

// ─── SORTING AND TALLY ───────────────────────────────────────────────────────

const STATUS_WEIGHT: Record<ComplianceStatus, number> = {
  expired: 0, due: 1, filed: 2, current: 3, no_expiry: 4, unknown: 5,
}

/**
 * Worst first, then soonest.
 *
 * Items with no expiry sort to the bottom of their own group rather than to the
 * top: a date-less row sorted by date ascending lands first, which would put
 * the one permanent certificate above an expired licence.
 */
export function sortCompliance(items: ComplianceItem[], today: string = billingToday()): ComplianceItem[] {
  return [...items].sort((a, b) =>
    STATUS_WEIGHT[complianceStatus(a, today)] - STATUS_WEIGHT[complianceStatus(b, today)] ||
    (a.expires_on ?? '9999-12-31').localeCompare(b.expires_on ?? '9999-12-31') ||
    (a.property?.name ?? '').localeCompare(b.property?.name ?? '') ||
    a.label.localeCompare(b.label)
  )
}

export type ComplianceTotals = {
  expired: number
  due: number
  filed: number
  current: number
  /** Documents recorded with no expiry at all. Not a problem, just a fact. */
  undated: number
  /** `expired + due` — the headline. */
  needsYou: number
  /** Properties with at least one expired document. */
  propertiesAtRisk: number
  /** Properties with no compliance record of any kind. */
  propertiesUnrecorded: number
}

export function tallyCompliance(
  items: ComplianceItem[],
  propertyCount: number,
  today: string = billingToday(),
): ComplianceTotals {
  const t: ComplianceTotals = {
    expired: 0, due: 0, filed: 0, current: 0, undated: 0,
    needsYou: 0, propertiesAtRisk: 0, propertiesUnrecorded: 0,
  }
  const atRisk = new Set<string>()
  const recorded = new Set<string>()

  for (const item of items) {
    recorded.add(item.property_id)
    switch (complianceStatus(item, today)) {
      case 'expired': t.expired++; atRisk.add(item.property_id); break
      case 'due':     t.due++; break
      case 'filed':   t.filed++; break
      case 'current': t.current++; break
      default:        t.undated++; break
    }
  }

  t.needsYou = t.expired + t.due
  t.propertiesAtRisk = atRisk.size
  // Never negative: a landlord may hold items against a property they have
  // since archived, which would otherwise read as −1 properties unrecorded.
  t.propertiesUnrecorded = Math.max(0, propertyCount - recorded.size)
  return t
}

// ─── THE OCCUPANCY CROSS-CHECK ───────────────────────────────────────────────

/**
 * The least a lease has to say to be counted against a permit.
 *
 * `tenantCount` rather than a lease count, because the ordinance counts people.
 * Four roommates on one joint lease are four unrelated adults; counting
 * tenancies would read that house as one and the identical by-the-room house as
 * four.
 */
export type OccupancyLeaseRow = {
  property_id: string
  start_date: string | null
  end_date: string | null
  is_demo?: boolean | null
  tenantCount: number
}

export type OccupancyBreach = {
  property: { id: string; name: string; slug: string }
  /** The permit being quoted. Always named, so the figure has a source. */
  permit: ComplianceItem
  cap: number
  signed: number
  over: number
  /**
   * The first date the count exceeds the cap. Null when it is already over
   * today — there is no "from" to warn about, it is simply the case now.
   */
  from: string | null
}

/**
 * Where signed tenants exceed what a permit allows.
 *
 * Checks today and the next twelve months, because the breach a landlord can
 * still do something about is the one that starts in August while the fourth
 * lease is a draft. The returned `from` is the first day the house is over, so
 * the UI can say when rather than just that.
 *
 * Silence is the default. No permit with a cap on it means no opinion: this
 * function never assumes an ordinance. The warning only exists because the
 * landlord typed a number off a document, and the UI quotes the authority
 * beside it so "says who" always has an answer.
 */
export function occupancyBreaches(
  items: ComplianceItem[],
  leases: OccupancyLeaseRow[],
  properties: Array<{ id: string; name: string; slug: string }>,
  today: string = billingToday(),
): OccupancyBreach[] {
  const byId = new Map(properties.map(p => [p.id, p]))
  const breaches: OccupancyBreach[] = []

  // Only permits that actually state a cap. Everything else is silence.
  const permits = items.filter(
    i => i.kind === 'occupancy_permit' && i.occupancy_cap != null && i.occupancy_cap > 0
  )

  for (const permit of permits) {
    const property = byId.get(permit.property_id)
    if (!property) continue
    const cap = permit.occupancy_cap!

    // Every day a tenancy starts or ends is a day the headcount can change, so
    // those are the only days worth testing — a breach cannot begin anywhere
    // else. Today is included so a house already over is reported.
    const relevant = leases.filter(l => l.property_id === permit.property_id && !l.is_demo)
    const horizon = addDays(today, 365)
    const days = new Set<string>([today])
    for (const l of relevant) {
      if (l.start_date && l.start_date >= today && l.start_date <= horizon) days.add(l.start_date)
    }

    let worst: { signed: number; from: string | null } | null = null
    for (const day of [...days].sort()) {
      const signed = relevant
        .filter(l => (l.start_date ?? '') <= day && (!l.end_date || l.end_date >= day))
        .reduce((n, l) => n + Math.max(1, l.tenantCount), 0)
      if (signed <= cap) continue
      // The first offending day is the one to report; a later, larger breach
      // does not replace it, because the landlord's deadline is the first one.
      if (!worst) worst = { signed, from: day === today ? null : day }
      else if (signed > worst.signed) worst = { signed, from: worst.from }
    }

    if (worst) {
      breaches.push({
        property, permit, cap,
        signed: worst.signed,
        over: worst.signed - cap,
        from: worst.from,
      })
    }
  }

  return breaches.sort((a, b) =>
    (a.from ?? '').localeCompare(b.from ?? '') || b.over - a.over
  )
}

function addDays(stamp: string, n: number): string {
  const d = new Date(`${stamp}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// ─── DISPLAY ─────────────────────────────────────────────────────────────────

export function fmtDay(stamp: string | null): string {
  if (!stamp) return '—'
  return new Date(`${stamp}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })
}

/** The gaps worth nagging about: a property with no licence on file at all. */
export function missingKinds(items: ComplianceItem[], propertyId: string): ComplianceKind[] {
  const have = new Set(items.filter(i => i.property_id === propertyId).map(i => i.kind))
  // Only the three that are near-universal for a let near a campus. Nagging a
  // landlord about an HOA registration when there is no HOA is how a checklist
  // teaches people to ignore it.
  return (['rental_license', 'insurance', 'safety_inspection'] as ComplianceKind[])
    .filter(k => !have.has(k))
}

// ─── READS AND WRITES ────────────────────────────────────────────────────────

const SELECT = `*, property:properties ( id, name, slug )`

export async function getComplianceItems(ownerId: string): Promise<ComplianceItem[]> {
  const { data, error } = await supabase
    .from('property_compliance_items')
    .select(SELECT)
    .eq('owner_id', ownerId)
    .order('expires_on', { ascending: true, nullsFirst: false })
  if (error || !data) return []
  return data as ComplianceItem[]
}

export type ComplianceInput = {
  property_id: string
  kind: ComplianceKind
  label: string
  authority?: string | null
  reference?: string | null
  issued_on?: string | null
  expires_on?: string | null
  renew_lead_days?: number
  occupancy_cap?: number | null
  document_url?: string | null
  notes?: string | null
}

export async function createComplianceItem(
  input: ComplianceInput
): Promise<{ item: ComplianceItem | null; error: string | null }> {
  // `owner_id` is deliberately not sent: the table stamps it from the
  // property's owner, so a row can never be filed under an account that cannot
  // then see it. See `compliance_stamp_owner()`.
  const { data, error } = await supabase
    .from('property_compliance_items')
    .insert(normalise(input))
    .select(SELECT)
    .single()
  if (error) return { item: null, error: error.message }
  return { item: data as ComplianceItem, error: null }
}

export async function updateComplianceItem(
  id: string,
  patch: Partial<ComplianceInput>
): Promise<{ error: any }> {
  const { error } = await supabase
    .from('property_compliance_items')
    .update(normalise(patch))
    .eq('id', id)
  return { error }
}

/**
 * "I have sent the renewal off."
 *
 * Its own call rather than a field on the form, because it is the one thing
 * here that is a record of an action rather than a correction of a date.
 * Clearing it is also explicit: a landlord who filed by mistake needs a way
 * back that does not involve inventing an expiry.
 */
export async function setRenewalFiled(id: string, filed: boolean): Promise<{ error: any }> {
  const { error } = await supabase
    .from('property_compliance_items')
    .update({ renewal_filed_at: filed ? new Date().toISOString() : null })
    .eq('id', id)
  return { error }
}

export async function deleteComplianceItem(id: string): Promise<{ error: any }> {
  const { error } = await supabase.from('property_compliance_items').delete().eq('id', id)
  return { error }
}

/** Empty strings from a form are absences, not values. */
function normalise<T extends Record<string, any>>(input: T): T {
  const out: Record<string, any> = { ...input }
  for (const key of ['authority', 'reference', 'issued_on', 'expires_on', 'document_url', 'notes']) {
    if (out[key] === '') out[key] = null
  }
  // A cap belongs only to a permit — the table enforces it, and sending a
  // stale cap after switching the kind would surface as a constraint error on
  // a form the landlord thought they were only retitling.
  if (out.kind && out.kind !== 'occupancy_permit') out.occupancy_cap = null
  return out as T
}
