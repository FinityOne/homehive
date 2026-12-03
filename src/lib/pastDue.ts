/**
 * The daily past-due notice: what a tenant owes today, and what it costs them
 * tomorrow.
 *
 * ── What this adds, and what it refuses to recompute ────────────────────────
 *
 * Everything about *what is owed* comes from `warningBasis`, which comes from
 * `tenantCharges`, which is the one engine for that question. This module adds
 * exactly two things on top, and nothing else:
 *
 *   1. **Did they miss the most recent rent?** The trigger for this notice is
 *      narrower than "owes something": it is the latest rent charge whose due
 *      day has fully passed, still unpaid. A tenant who paid December and is
 *      disputing a $12 fee from August is not somebody to write to every
 *      morning, and conflating the two is how a dunning cron becomes spam.
 *   2. **What the fee becomes if nothing changes.** Not a guess and not a
 *      threat — the lease's own rule, run forward through the same
 *      `explainLateFee` that prices the tenant's card. Which means the
 *      projection inherits both ceilings for free: the rule's `max_total_fees`,
 *      and the implicit cap at the size of the charge that an uncapped rule
 *      gets (see `explainLateFee`). A projection that ignored those would quote
 *      a tenant a number they can never actually be billed.
 *
 * ── Why only the fee is projected ───────────────────────────────────────────
 *
 * The obvious email writes "you will owe $2,340 by New Year". That figure is
 * unknowable here: January's rent falls due inside the window, and whether it
 * is "owed" by then depends on a month that has not happened. So the
 * projection covers the one quantity that is genuinely determined by the rule
 * and today's unpaid charges — the late fee — and the email says so in those
 * words. The forecast must be checkable by the person reading it.
 *
 * ── Why the ceiling is found by walking the days ────────────────────────────
 *
 * A fee stops growing on a specific date, and that date is the single most
 * reassuring thing in the letter: "it stops at $741.96 on 14 January" ends the
 * fear that this compounds forever. It cannot be derived in closed form once
 * two charges with different caps are accruing side by side, so the window is
 * walked a day at a time. Thirty iterations over a handful of rows, once per
 * tenant per day — the honesty is worth more than the arithmetic saved.
 *
 * Pure: give it rows, a rule and a date, get numbers back.
 */
import {
  billingToday, daysPastDueOn, explainLateFee, isPastDue,
  type LateFeeRuleLike,
} from '@/lib/rentPayments'
import { warningBasis, type WarningBasis } from '@/lib/tenantRecord'
import type { TenantScheduledRow, TenantSpecialRow } from '@/lib/tenantCharges'

const round2 = (n: number) => Math.round(n * 100) / 100
const DAY = 86_400_000

/** How far ahead the notice is willing to look. */
export const PROJECTION_DAYS = 30

/** The horizons the email actually prints. */
export const PROJECTION_MILESTONES = [7, 14, 30] as const

const addDays = (date: string, days: number) => {
  const d = new Date(date + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The rent charge whose miss triggered the notice. */
export type MissedRent = {
  /** `scheduled_payments.id`. */
  id: string
  /** 'November 2026 rent' */
  label: string
  dueDate: string
  /** Rent still owed on that charge. */
  outstanding: number
  daysLate: number
}

/** The fee total at one point in the future, and what the wait added. */
export type FeeProjectionStep = {
  /** Days from `asOf`. */
  inDays: number
  onDate: string
  /** Every outstanding late fee, as it would stand that day. */
  feeTotal: number
  /** `feeTotal` less today's — the cost of the delay, on its own. */
  added: number
}

export type PastDueNotice = {
  /** The billing day every figure was judged against (America/Phoenix). */
  asOf: string
  /** What is owed right now. The figures the email leads with. */
  basis: WarningBasis
  /**
   * The charge that triggered this. Null when the most recent rent to fall due
   * has been paid — in which case `sendable` is false and there is no notice.
   */
  missed: MissedRent | null
  /** Milestone forecasts, `PROJECTION_MILESTONES`, empty when nothing accrues. */
  projection: FeeProjectionStep[]
  /**
   * The day the fee stops growing, when that happens inside the window.
   *
   * Null means it was still climbing at day 30 — which is not the same as "it
   * never stops", and the email says the weaker of the two.
   */
  stops: { onDate: string; feeTotal: number } | null
  /**
   * What the fee grows by each day at today's rate: the rule's rate times the
   * charges still accruing under it. A charge that hits its ceiling mid-window
   * drops out of this, which is why the milestones are quoted as well — they
   * are exact where this is a current rate.
   */
  perDay: number
  /** Charges currently accruing a fee. Zero when every fee has frozen or capped. */
  accruingCount: number
  /**
   * Whether there is a notice to send: the most recent rent due is unpaid, and
   * something is genuinely owed.
   */
  sendable: boolean
}

/** 'November 2026' */
const monthOf = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

const isVoided = (s: string) => s === 'voided'

/**
 * Has this rent stopped being something to chase?
 *
 * `rentIsSettled` is not enough on its own here, and the difference is not
 * academic: it tests `status === 'paid' || paid_amount >= amount`, so an ACH
 * debit still clearing — `processing`, no money posted yet — reads as *unpaid*.
 * The tenant has sent it. On the live data three of the six payers on the
 * current lease are in exactly that state on any given 2nd of the month, and
 * calling their rent "missed" would name a payment they made in a statement
 * about a payment they did not make.
 *
 * `tenantCharges` already keeps a clearing row out of what is owed (its
 * `isSettledStatus` covers `processing`), so nothing would have been emailed
 * either way — the balance comes to zero and `sendable` is false. But the
 * trigger should be true for the right reason, because `missed` is what the
 * notice *records* about why it was sent.
 */
const rentNoLongerChased = (s: TenantScheduledRow) =>
  s.status === 'paid' || s.status === 'processing'
  || Number(s.paid_amount ?? 0) >= Number(s.amount)

/** Just the fields `explainLateFee` reads, off a tenant rent row. */
const chargeLike = (s: TenantScheduledRow) => ({
  status: s.status,
  due_date: s.due_date,
  paid_date: s.paid_date,
  submitted_at: s.submitted_at ?? null,
  amount: s.amount,
  paid_amount: s.paid_amount,
  late_fee_paid: s.late_fee_paid,
})

/**
 * The most recent rent charge that has gone past its due day, and whether it
 * was missed.
 *
 * "Most recent" is by due date, not by lateness: the point of the trigger is
 * *this month*, so a tenant three months behind is still chased on the back of
 * December's miss, with the older months listed underneath.
 */
function missedMostRecent(
  scheduled: TenantScheduledRow[],
  today: string,
  now: Date,
): MissedRent | null {
  const past = scheduled
    .filter(s => !isVoided(s.status) && isPastDue(s.due_date, now))
    .sort((a, b) => b.due_date.localeCompare(a.due_date))
  const latest = past[0]
  if (!latest) return null

  // An ACH debit still clearing is money the tenant has sent, and chasing it
  // daily while the bank moves it is the fastest way to lose a good payer.
  if (rentNoLongerChased(latest)) return null

  const outstanding = Math.max(0, round2(Number(latest.amount) - Number(latest.paid_amount ?? 0)))
  if (outstanding <= 0.005) return null

  return {
    id: latest.id,
    label: `${monthOf(latest.due_date)} rent`,
    dueDate: latest.due_date,
    outstanding,
    daysLate: daysPastDueOn(latest.due_date, today),
  }
}

/** Every outstanding late fee across these charges, as of `at`. */
function feeTotalAt(
  scheduled: TenantScheduledRow[],
  rule: LateFeeRuleLike | null | undefined,
  at: Date,
): number {
  let total = 0
  for (const s of scheduled) {
    total += explainLateFee(rule, chargeLike(s), s.late_fee_waived, at).outstanding
  }
  return round2(total)
}

/**
 * The charges the forecast is allowed to look at: the ones already past their
 * due day.
 *
 * A lease schedules every month up front, so a tenant one day into December
 * carries seven *future* 2027 rows. Walking the window over those is wrong in
 * two ways that the live data showed immediately. They are unpaid, unfrozen and
 * uncapped, so they counted as "accruing" and turned a $15-a-day fee into a
 * quoted $120 a day. And inside a 30-day window the next month's rent falls
 * due — so a statement sent on the 10th would have projected fees on January's
 * rent, which is not money the tenant owes today, under a caption promising
 * "the fees on what is unpaid today".
 *
 * Filtering on `isPastDue` keeps every charge the forecast is actually about:
 * rent that is late now, and rent paid late that still carries a frozen fee —
 * both of which are, by definition, past their due day.
 */
const forecastable = (scheduled: TenantScheduledRow[], now: Date) =>
  scheduled.filter(s => !isVoided(s.status) && isPastDue(s.due_date, now))

export function pastDueNotice(
  scheduled: TenantScheduledRow[],
  specials: TenantSpecialRow[],
  rule: LateFeeRuleLike | null | undefined,
  now: Date = new Date(),
): PastDueNotice {
  const asOf = billingToday(now)
  const basis = warningBasis(scheduled, specials, rule, now)
  const missed = missedMostRecent(scheduled, asOf, now)

  // Only charges that have actually gone past their due day are in scope —
  // see `forecastable`.
  const rows = forecastable(scheduled, now)

  // The current daily rate, and which charges are behind it. A frozen fee (the
  // rent landed, or a debit is clearing) and a capped one both grow by nothing,
  // and quoting them as "$15 a day" would be a straightforward lie. So is
  // counting a charge still inside its grace period, which accrues nothing yet.
  const perPeriod = Number(rule?.fee_amount ?? 0)
  const frequencyDays = Math.max(1, rule?.frequency_days ?? 1)
  const graceDays = rule?.grace_period_days ?? 0
  let accruingCount = 0
  if (perPeriod > 0) {
    for (const s of rows) {
      const x = explainLateFee(rule, chargeLike(s), s.late_fee_waived, now)
      if (!x.frozen && x.cappedBy === null && x.daysPastDue > graceDays) accruingCount += 1
    }
  }
  const perDay = round2((perPeriod / frequencyDays) * accruingCount)

  // ── Walk the window ───────────────────────────────────────────────────────
  const feeToday = basis.feeTotal
  const series: number[] = [feeToday]
  if (accruingCount > 0) {
    for (let d = 1; d <= PROJECTION_DAYS; d++) {
      series.push(feeTotalAt(rows, rule, new Date(now.getTime() + d * DAY)))
    }
  }

  const ceiling = series[series.length - 1]
  const grows = accruingCount > 0 && ceiling > feeToday + 0.005

  const projection: FeeProjectionStep[] = grows
    ? PROJECTION_MILESTONES.map(d => ({
        inDays: d,
        onDate: addDays(asOf, d),
        feeTotal: series[d],
        added: round2(series[d] - feeToday),
      }))
    : []

  // The first day the fee reaches its ceiling. Only reported when that happens
  // *inside* the window — at the far edge it may simply still be climbing, and
  // "it stops on day 30" would be an invention.
  let stops: PastDueNotice['stops'] = null
  if (grows) {
    const first = series.findIndex(v => v >= ceiling - 0.005)
    if (first >= 0 && first < PROJECTION_DAYS) {
      stops = { onDate: addDays(asOf, first), feeTotal: ceiling }
    }
  }

  return {
    asOf,
    basis,
    missed,
    projection,
    stops,
    perDay,
    accruingCount,
    // `basis.sendable` is the same past-due gate the formal notice uses, so
    // this can never fire on the morning rent is due.
    sendable: Boolean(missed) && basis.sendable && basis.total > 0,
  }
}
