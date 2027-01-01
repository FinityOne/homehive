/**
 * Auto-pay — when a standing instruction fires, and for how much.
 *
 * Everything here is pure: give it rent rows, an instruction and a date, get
 * back the charges that should go out today. The cron does the Stripe calls and
 * the database writes; this file holds every decision, so the rules can be
 * tested without a payment processor and stated in one place.
 *
 * ── The two clocks ──────────────────────────────────────────────────────────
 *
 * A card is instant, so auto-pay charges it **on the due date**. A bank debit
 * takes `ACH_CLEARING_WINDOW`, so auto-pay starts it **`ACH_LEAD_DAYS` days
 * before the due date** — which is exactly the deadline `achEligibility`
 * enforces on a tenant paying by hand. The two must agree, or auto-pay would
 * raise a debit its own payment route considers too late to accept; that is why
 * `autopayChargeDate` counts back with `addDays` from `rentPayments.ts` rather
 * than its own subtraction.
 *
 * Both dates are calendar dates in the property's timezone (`billingToday`),
 * never UTC. A UTC day boundary arrives in Tempe at 5pm the previous
 * afternoon, which here would start a debit a day early and, on the card side,
 * charge a tenant on the 31st for rent due the 1st.
 *
 * ── What auto-pay will not do ───────────────────────────────────────────────
 *
 *   • **It never pays a late fee.** A fee is owed *now*, so it has no due date
 *     to count back from and is card-only by the ACH rule; folding one into a
 *     bank debit would be refused, and folding one into a card charge would
 *     mean a tenant's standing instruction quietly grew. Auto-pay settles rent.
 *     A fee is a conversation, and it stays one.
 *   • **It never pays ahead.** Only the single rent row whose charge date is
 *     today. A bug that swept up every future month would charge a year of rent
 *     at once, which is the worst thing this feature could do.
 *   • **It never charges past `ends_on`.** The instruction is bounded by the
 *     payment plan, so the last month of a tenancy is the last month charged
 *     even if rows exist beyond it.
 *   • **It never charges a row that is settled, in flight or cancelled.**
 *     `processing` reads as unpaid on most surfaces (see `rentIsSettled`), but
 *     for auto-pay it means a debit is already on its way and a second one
 *     would be a duplicate.
 */
import {
  ACH_LEAD_DAYS, ACH_CLEARING_WINDOW, addDays, billingToday, computeFee,
  fmtMoney, fmtPolicyDate, MIN_CHARGE_CENTS,
  type PayMethod,
} from '@/lib/rentPayments'

/** A saved instruction, as the cron and the portal both see it. */
export type AutopayInstruction = {
  id: string
  plan_tenant_id: string
  plan_id: string
  user_id: string
  stripe_customer_id: string
  stripe_payment_method_id: string
  method: PayMethod
  brand: string | null
  last4: string | null
  bank_name: string | null
  status: 'active' | 'cancelled'
  ends_on: string
  consecutive_failures: number
  last_charge_on: string | null
}

/** Just the rent fields auto-pay reasons about. */
export type AutopayRentRow = {
  id: string
  due_date: string
  amount: number
  paid_amount: number
  status: string
}

/**
 * The day auto-pay starts the payment for rent due on `dueDate`.
 *
 * Card: the due date itself — the money is there the same day, and charging
 * earlier would take rent before it is owed.
 * Bank: `ACH_LEAD_DAYS` before, so it lands *by* the due date rather than
 * starting a journey on it.
 */
export function autopayChargeDate(dueDate: string, method: PayMethod): string {
  return method === 'ach' ? addDays(dueDate, -ACH_LEAD_DAYS) : dueDate
}

/**
 * The payer's last auto-payable due date.
 *
 * `payment_plans` has no end date of its own — the tenancy does. The payer's
 * own `end_date` wins when it is set (a roommate leaving mid-lease), then the
 * lease's. A termination date ends it sooner than either.
 *
 * Null when nothing bounds it, which the caller must treat as "cannot enrol"
 * rather than "forever": an unbounded standing charge on someone's bank account
 * is not a thing this product should be able to create by omission.
 */
export function autopayEndsOn(
  payer: { end_date?: string | null; termination_date?: string | null },
  lease: { end_date?: string | null } | null,
): string | null {
  const candidates = [payer.termination_date, payer.end_date, lease?.end_date]
    .filter((d): d is string => typeof d === 'string' && d.length === 10)
  if (candidates.length === 0) return null
  return candidates.sort()[0]
}

export type AutopayPlannedCharge = {
  row: AutopayRentRow
  /** Rent still outstanding on the row — what auto-pay will send. */
  amount: number
  /** The processor surcharge, at the instruction's own rate. */
  surcharge: number
  total: number
  chargeDate: string
  dueDate: string
  method: PayMethod
}

export type AutopaySkip = {
  row: AutopayRentRow
  reason: string
}

/**
 * What this instruction should charge today, and what it deliberately skipped.
 *
 * Skips are returned rather than filtered away because a cron that silently
 * does nothing is indistinguishable from a cron that is broken — `?dry=1` has
 * to be able to say *why* a month was passed over.
 */
export function autopayChargesDue(
  instruction: AutopayInstruction,
  rows: AutopayRentRow[],
  now = new Date(),
): { charges: AutopayPlannedCharge[]; skipped: AutopaySkip[] } {
  const charges: AutopayPlannedCharge[] = []
  const skipped: AutopaySkip[] = []
  const today = billingToday(now)

  if (instruction.status !== 'active') return { charges, skipped }

  for (const row of rows) {
    const chargeDate = autopayChargeDate(row.due_date, instruction.method)

    // Not its day. Silent — a future month is not a skip worth reporting, or
    // every run would list the whole remaining tenancy.
    if (chargeDate !== today) continue

    if (row.due_date > instruction.ends_on) {
      skipped.push({ row, reason: `past the end of the payment plan (${instruction.ends_on})` })
      continue
    }
    if (row.status === 'voided') {
      skipped.push({ row, reason: 'the charge was cancelled' })
      continue
    }
    if (row.status === 'paid' || row.status === 'processing') {
      skipped.push({ row, reason: `already ${row.status}` })
      continue
    }

    const amount = Math.round(Math.max(0, row.amount - row.paid_amount) * 100) / 100
    if (amount <= 0) {
      skipped.push({ row, reason: 'nothing outstanding' })
      continue
    }

    const fee = computeFee(amount, instruction.method)
    if (fee.totalCents < MIN_CHARGE_CENTS) {
      skipped.push({ row, reason: 'below the minimum card payment' })
      continue
    }

    charges.push({
      row,
      amount,
      surcharge: fee.fee,
      total: fee.total,
      chargeDate,
      dueDate: row.due_date,
      method: instruction.method,
    })
  }

  return { charges, skipped }
}

/**
 * How the saved method reads in a sentence: "Visa ending 4242", "Chase ending
 * 6789". Never a full number — nothing here holds one.
 */
export function describeMethod(i: Pick<AutopayInstruction,
  'method' | 'brand' | 'last4' | 'bank_name'>): string {
  const tail = i.last4 ? ` ending ${i.last4}` : ''
  if (i.method === 'ach') return `${i.bank_name || 'Bank account'}${tail}`
  const brand = i.brand ? i.brand.charAt(0).toUpperCase() + i.brand.slice(1) : 'Card'
  return `${brand}${tail}`
}

/**
 * The promise auto-pay makes, in the tenant's words.
 *
 * The bank version has to say both halves — that the money leaves now and that
 * it arrives by the due date — because a tenant who sees rent go out on the
 * 27th for rent due on the 1st will otherwise think they have been charged
 * early. That sentence is the whole reason the 5-day lead is survivable.
 */
export function autopayPromise(method: PayMethod, dueDate: string): string {
  if (method === 'ach') {
    return `We'll start the bank transfer on ${fmtPolicyDate(autopayChargeDate(dueDate, 'ach'))}` +
      `, ${ACH_LEAD_DAYS} days before the rent is due. Bank transfers take ` +
      `${ACH_CLEARING_WINDOW}, so it leaves your account then and reaches your ` +
      `landlord by ${fmtPolicyDate(dueDate)} — the due date.`
  }
  return `We'll charge your card on ${fmtPolicyDate(dueDate)}, the day the rent is due.`
}

/** The next due date auto-pay will act on, given the rows ahead of it. */
export function nextAutopayDate(
  instruction: Pick<AutopayInstruction, 'method' | 'ends_on' | 'status'>,
  rows: AutopayRentRow[],
  now = new Date(),
): { dueDate: string; chargeDate: string } | null {
  if (instruction.status !== 'active') return null
  const today = billingToday(now)
  const upcoming = rows
    .filter(r => r.status !== 'voided' && r.status !== 'paid')
    .filter(r => r.due_date <= instruction.ends_on)
    .map(r => ({ dueDate: r.due_date, chargeDate: autopayChargeDate(r.due_date, instruction.method) }))
    .filter(r => r.chargeDate >= today)
    .sort((a, b) => a.chargeDate.localeCompare(b.chargeDate))
  return upcoming[0] ?? null
}

/** A one-line summary for the portal card. */
export function autopaySummary(
  instruction: AutopayInstruction,
  rows: AutopayRentRow[],
  now = new Date(),
): string {
  if (instruction.status !== 'active') return 'Auto-pay is off.'
  const next = nextAutopayDate(instruction, rows, now)
  const how = describeMethod(instruction)
  if (!next) {
    return `Auto-pay is on with ${how}, but there's no rent left to pay before ` +
      `${fmtPolicyDate(instruction.ends_on)}, when it ends.`
  }
  const when = instruction.method === 'ach'
    ? `${fmtPolicyDate(next.chargeDate)} (for rent due ${fmtPolicyDate(next.dueDate)})`
    : fmtPolicyDate(next.dueDate)
  return `Auto-pay is on with ${how}. Next payment ${when}.`
}

/** The surcharge line, so the portal quotes the same rate the charge will use. */
export function autopayRateNote(method: PayMethod, amount: number): string {
  const fee = computeFee(amount, method)
  return `${fee.ratePct}% processing fee — ${fmtMoney(amount)} rent plus ` +
    `${fmtMoney(fee.fee)} comes to ${fmtMoney(fee.total)}.`
}
