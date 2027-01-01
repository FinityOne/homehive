// Shared rules for tenant-facing rent payments.
//
// The fee maths lives here so the amount quoted in the UI and the amount
// charged by the server come from one function. The server always recomputes —
// the client's number is a preview, never an instruction.

export type PayMethod = 'card' | 'ach'
export type SettledMethod = PayMethod | 'manual_zelle' | 'manual_other'

/** Surcharge passed to the tenant, as a fraction of the amount owed. */
export const FEE_RATES: Record<PayMethod, number> = {
  card: 0.05, // 5%
  ach: 0.02,  // 2%
}

export const METHOD_META: Record<SettledMethod, { label: string; short: string; color: string; bg: string }> = {
  card:         { label: 'Card',            short: 'Card',   color: '#6d28d9', bg: '#f5f3ff' },
  ach:          { label: 'Bank transfer',   short: 'ACH',    color: '#1d4ed8', bg: '#eff6ff' },
  manual_zelle: { label: 'Zelle (confirmed by landlord)', short: 'Zelle', color: '#0e7490', bg: '#ecfeff' },
  manual_other: { label: 'Recorded by landlord',          short: 'Manual', color: '#64748b', bg: '#f1f5f9' },
}

const toCents = (n: number) => Math.round(n * 100)

export type FeeBreakdown = {
  baseCents: number
  feeCents: number
  totalCents: number
  base: number
  fee: number
  total: number
  ratePct: number
}

/**
 * Work in integer cents throughout. The fee rounds half-up on the cent, and the
 * total is base + fee — so what the tenant is told matches what Stripe captures
 * to the penny.
 */
export function computeFee(baseAmount: number, method: PayMethod): FeeBreakdown {
  const baseCents = toCents(baseAmount)
  const feeCents = Math.round(baseCents * FEE_RATES[method])
  const totalCents = baseCents + feeCents
  return {
    baseCents,
    feeCents,
    totalCents,
    base: baseCents / 100,
    fee: feeCents / 100,
    total: totalCents / 100,
    ratePct: FEE_RATES[method] * 100,
  }
}

export function fmtMoney(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

/** Outstanding balance on a payment row, never below zero. */
export function amountDue(p: { amount: number; paid_amount?: number | null }): number {
  return Math.max(0, Math.round(((p.amount ?? 0) - (p.paid_amount ?? 0)) * 100) / 100
  )
}

/** Stripe's smallest chargeable amount is 50 cents. */
export const MIN_CHARGE_CENTS = 50

// ─── LATE FEES ───────────────────────────────────────────────────────────────
//
// Lives here rather than in financialsRollup because both the browser and the
// payment API need it, and the rollup reaches `@/lib/payments`, which builds a
// browser Supabase client — importing that into a route handler would create a
// client on the server for no reason. This file has no imports at all.

/**
 * The timezone every rent deadline is read in.
 *
 * A due date is a calendar date, and "late" means the calendar date rolled over
 * *where the property is*. The server does not run there: Vercel runs in UTC,
 * so `new Date()` on the 1st at 7pm in Tempe is already the 2nd, and the whole
 * portfolio watched a $15 fee appear at five in the afternoon on the day rent
 * was due. Three tenants were being charged for it as this was written.
 *
 * Arizona because that is where the properties are, and it has no daylight
 * saving — the offset never moves, so a deadline never shifts by an hour in
 * March. This is a single constant rather than a column because every property
 * is in Tempe; the day there is more than one timezone in the portfolio, this
 * becomes `properties.time_zone` and every caller already goes through
 * `billingToday`.
 */
export const BILLING_TIME_ZONE = 'America/Phoenix'

/**
 * Today's date where the rent is due, as `YYYY-MM-DD`.
 *
 * Every late-fee calculation measures to this rather than to the server's own
 * idea of the date, which is what makes "the fee starts after midnight on the
 * due date" true for the tenant instead of true for UTC.
 */
export function billingToday(now = new Date(), timeZone = BILLING_TIME_ZONE): string {
  // `en-CA` formats as YYYY-MM-DD, which is the shape every date here uses.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)
}

/** That same instant as a calendar date in the billing timezone. */
function billingDateOf(ts: string, timeZone = BILLING_TIME_ZONE): string | null {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? null : billingToday(d, timeZone)
}

/** Just the fields a late fee is computed from. */
export type LateFeeChargeLike = {
  status: string
  due_date: string
  paid_date: string | null
  amount: number
  paid_amount: number
  /**
   * When the tenant submitted the payment, if they paid through the platform.
   *
   * Optional only because plenty of callers select a narrower row; when it is
   * present it *wins*, because it is the fact the deadline is actually about.
   */
  submitted_at?: string | null
}

/**
 * Has this charge stopped accruing a late fee?
 *
 * Not the same question as "is it paid in full". A landlord who marks a row
 * `paid` has closed it, and on this database four rows carry `status='paid'`
 * with `paid_amount` short of `amount` — two of them at exactly $0.00, settled
 * by hand against money taken outside the platform. Keying only on the figures
 * leaves those rows looking perpetually unpaid, so the fee recomputes against
 * *today* every time anyone loads the page and grows without end: one of them
 * reached $825 on $741.96 of rent that the landlord considers closed.
 *
 * So the landlord's own verdict settles it, and the amounts are the fallback
 * for rows nobody has ruled on. `processing` is excluded deliberately — an ACH
 * debit in flight has not landed, and if it bounces the fee is owed after all.
 */
export function rentIsSettled(sp: Pick<LateFeeChargeLike, 'status' | 'amount' | 'paid_amount'>): boolean {
  return sp.status === 'paid' || sp.paid_amount >= sp.amount
}

/**
 * The date a late fee is measured to.
 *
 * In priority order:
 *
 *   1. **When the tenant submitted the payment**, if they paid on the platform.
 *      This is the one that matters and the one that used to be missing. A card
 *      settles instantly so submission and arrival are the same moment, but an
 *      ACH debit submitted on the 1st clears on the 5th or the 10th — and
 *      measuring to the clearing date billed the tenant for the US banking
 *      system's clearing window at $15 a day. Six payments on the current lease
 *      were sent on or before their deadline and charged $585 between them for
 *      exactly that. Submission is the act the deadline asks about; what the
 *      bank does afterwards is not the tenant's to be charged for.
 *
 *      It applies to an *in-flight* debit too, which is the second half of the
 *      fix: a `processing` row has no `paid_date`, so the fee used to be
 *      measured against today and climbed every day the bank took, on rent the
 *      tenant had already sent. Freezing it at submission stops that. If the
 *      debit bounces, `revertRentPayment` clears `submitted_at` and the fee
 *      resumes from the due date — failed money never bought any grace.
 *
 *   2. **`paid_date` on a settled row**, for rent recorded by hand. There is no
 *      submission instant for a Zelle transfer the landlord typed in; their own
 *      verdict about when it arrived is the best fact available.
 *
 *   3. **Today**, in the property's timezone, for rent that has not been paid
 *      at all — which is what makes the fee start after midnight where the
 *      tenant lives rather than at 5pm on the due date.
 */
export function lateFeeAsOf(sp: LateFeeChargeLike, now = new Date()): string {
  if (sp.submitted_at) {
    const submitted = billingDateOf(sp.submitted_at)
    if (submitted) return submitted
  }
  return sp.paid_date && rentIsSettled(sp) ? sp.paid_date : billingToday(now)
}

/**
 * Has the fee on this charge stopped growing?
 *
 * Not the same question as `rentIsSettled`, and the difference is the ACH
 * clearing window. A debit submitted on the 1st and still in flight on the 4th
 * is *not* settled — the money has not landed and `processing` deliberately
 * keeps the row open — but its fee is frozen at the submission date and will
 * not grow another cent while the bank works. Saying "still growing" there
 * would be a lie to the one person watching it.
 */
export function lateFeeFrozen(sp: LateFeeChargeLike): boolean {
  return Boolean(sp.submitted_at) || rentIsSettled(sp)
}

export type LateFeeRuleLike = {
  grace_period_days: number
  fee_amount: number
  frequency_days: number
  max_total_fees: number | null
}

const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Exported so auto-pay counts back from a due date with the *same* arithmetic
 * the ACH deadline counts forward with. `autopayChargeDate` is `due − 5` and
 * `achEligibility` allows `today ≤ due − 5`; two independent implementations of
 * that subtraction is how auto-pay would start a debit one day past the cutoff
 * and have its own payment route refuse it.
 */
export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return isoDate(d)
}

/** Whole days from one calendar date to another. Exported for the same reason. */
export function daysBetweenDates(from: string, to: string): number {
  return Math.round(
    (new Date(to + 'T00:00:00').getTime() - new Date(from + 'T00:00:00').getTime()) / 86_400_000
  )
}

/**
 * Is this charge actually late?
 *
 * One definition, for every surface that says the word. A due date is a
 * calendar *day*, and the tenant has the whole of it: rent due on 1 November
 * is on time at 11:59pm on 1 November and late at 12:01am on 2 November.
 * Nothing may read as late, overdue, or carry a fee before that moment.
 *
 * Two mistakes this replaces, both of which were live:
 *
 *   • Comparing the due date's *midnight* to `now` — `new Date(due + 'T00:00:00')
 *     < new Date()` — which is true from one second into the due day itself, so
 *     a charge was flagged overdue in red for the entire day it was due,
 *     before the tenant could possibly have missed it.
 *   • Comparing against the *reader's* day instead of the property's.
 *     `new Date()` with `setHours(0,0,0,0)` is midnight wherever the landlord
 *     happens to be, and `toISOString()` is midnight in UTC — which in Tempe
 *     arrives at 5pm the previous afternoon. Either one calls a payment late
 *     while it is still the due date where the rent is owed.
 *
 * So both ends are calendar dates in the billing timezone, and the comparison
 * is strict: equal dates are never late. See `billingToday`.
 */
export function isPastDue(dueDate: string, now = new Date()): boolean {
  return billingToday(now) > dueDate
}

/**
 * Whole days past the due date, counted where the rent is due.
 *
 * Zero all the way through the due day, 1 the day after. A payment date may be
 * passed in place of `now` to ask the same question of money that has already
 * arrived — "was this late when it was sent?" — which is the only fair way to
 * judge an ACH debit, since the bank's clearing lag is not the tenant's doing.
 */
export function daysPastDue(dueDate: string, now = new Date()): number {
  const today = billingToday(now)
  return today > dueDate ? daysBetweenDates(dueDate, today) : 0
}

/** The same question about a date we already hold, e.g. a payment's own day. */
export function daysPastDueOn(dueDate: string, onDate: string): number {
  return onDate > dueDate ? daysBetweenDates(dueDate, onDate) : 0
}

// ─── BANK TRANSFERS AND THE CLEARING WINDOW ─────────────────────────────────
//
// A bank debit is not a payment, it is a *promise* of one. Stripe submits an
// ACH debit and the money lands 2–5 business days later, and anything can
// happen in between: insufficient funds, a closed account, a tenant who typed
// the wrong routing number. Until it lands the landlord has nothing.
//
// That window is why rent paid by bank transfer has to be sent *early*. The
// platform credits the tenant on submission — a fee freezes the moment they
// press pay, and that stays true — but the landlord's rent genuinely is not
// there on the due date, and a debit that bounces on day four leaves a month
// that was never paid and is now four days late with no time left to fix it.
//
// So there is a single rule, enforced in one place and quoted everywhere:
//
//   **A bank transfer must be submitted at least ACH_LEAD_DAYS days before the
//   charge's due date. Inside that window, and on anything already due, card
//   is the only option.**
//
// It is a deadline on the *calendar date in the property's timezone*, not a
// rolling 120 hours, because that is how a tenant reads "five days before the
// 1st" and because every other rent deadline here is a calendar date
// (`billingToday`). Rent due 1 January may be sent by bank transfer up to and
// including 27 December; from 28 December onwards it is card only.
//
// A late fee has no due date of its own — it is owed now — so it is never
// payable by bank transfer. Paying a future month ahead is, since the whole
// point of the rule is that the money has time to arrive.

/** Days of clearing time a bank transfer must be given before the due date. */
export const ACH_LEAD_DAYS = 5

/** How long a submitted debit actually takes, in the words tenants are told. */
export const ACH_CLEARING_WINDOW = '2–5 business days'

/** The last calendar date a bank transfer may be submitted for this charge. */
export function achCutoffDate(dueDate: string): string {
  return addDays(dueDate, -ACH_LEAD_DAYS)
}

// ─── THE FINAL ALLOWANCE ────────────────────────────────────────────────────
//
// The lead-time rule above is new, and it landed between a rent cycle and the
// tenants it applies to: the notice went out on 6 December 2026, and by the
// time January's rent came round the cutoff for it (27 December) had already
// passed for anyone who had not read their email over the holidays. Enforcing
// it on that cycle would push every bank payer onto a 5% card for a month they
// had always paid at 2%, for a deadline they were told about three weeks
// earlier.
//
// So the rule is suspended for one final cycle. Up to and including
// ACH_GRACE_UNTIL, a charge that carries a due date may be paid by bank
// transfer however close that date is — including one already past due, which
// is the whole point: January's rent falls due on the 1st and the allowance
// runs through the 2nd.
//
// Two things the allowance deliberately does NOT do:
//
//   • It does not open bank transfer for a **late fee**, or anything else with
//     no due date. Those are owed now rather than merely soon, and the reason
//     they are card-only is not clearing time — it is that one payment is one
//     debit and there is nothing left to wait for. A basket containing one is
//     still card only, grace or no grace.
//   • It does not change when money counts as received. A transfer submitted
//     inside the allowance is still credited on `submitted_at`, so a fee still
//     freezes the moment the tenant presses pay and the bank's 2–5 days are
//     still not theirs to be charged for. See `lateFeeAsOf`.
//
// This is a date, not a feature flag, because it expires by itself. After
// ACH_GRACE_UNTIL every function here goes back to the standing rule with no
// code change and nothing to remember to switch off.

/**
 * The last day the lead-time rule is waived, as a calendar date in
 * `BILLING_TIME_ZONE`. Inclusive: a transfer submitted on this date is
 * accepted.
 */
export const ACH_GRACE_UNTIL = '2027-01-02'

/**
 * The day the lead-time rule starts governing every payment, in the words the
 * tenant-facing banner uses. The same date as the end of the allowance — a
 * transfer sent on 2 January is accepted under the allowance, and from that
 * day forward the 5-day rule is what every payment is held to.
 */
export const ACH_POLICY_EFFECTIVE_FROM = '2027-01-02'

/** Is the one-time allowance still running, where the rent is due? */
export function achGraceActive(now = new Date()): boolean {
  return billingToday(now) <= ACH_GRACE_UNTIL
}

/** "January 2, 2027" — a policy date, spelled out with its year. */
export function fmtPolicyDate(d: string): string {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
  })
}

/**
 * Calendar days from today to a due date, where the rent is due.
 *
 * Positive is the future, 0 is today, negative is past due. The mirror image of
 * `daysPastDue`, and deliberately the same arithmetic.
 */
export function daysUntilDue(dueDate: string, now = new Date()): number {
  return daysBetweenDates(billingToday(now), dueDate)
}

/** May this one charge still be paid by bank transfer? */
export function achAllowedForDueDate(dueDate: string | null | undefined, now = new Date()): boolean {
  // No due date means owed now — a late fee, or a charge with no date on it.
  // The allowance does not reach these; see ACH_GRACE_UNTIL.
  if (!dueDate) return false
  if (achGraceActive(now)) return true
  return daysUntilDue(dueDate, now) >= ACH_LEAD_DAYS
}

export type AchEligibility = {
  /** Whether bank transfer may be offered for this selection at all. */
  allowed: boolean
  /** The due date that decided it — the soonest in the selection. */
  soonestDueDate: string | null
  /** The last day a bank transfer could have been sent for that charge. */
  cutoffDate: string | null
  /** Days from today to `soonestDueDate`. Null when nothing carries a date. */
  daysUntil: number | null
  /** Why not, in the tenant's own terms. Null when it is allowed. */
  reason: string | null
  /**
   * Whether it is only allowed because of the one-time allowance — i.e. the
   * standing 5-day rule would have refused this selection. The sheet and the
   * lease page say so when this is true, because a tenant who is let through
   * today and refused next month deserves to have been told which it was.
   */
  grace: boolean
}

/**
 * Whether a whole selection may be paid by bank transfer.
 *
 * The *soonest* due date governs, because one payment is one debit: a tenant
 * paying February's rent together with a late fee that is owed today cannot
 * have the fee wait for the bank. If any part of the basket needs the money
 * now, the basket is card only — which is also what stops a stale page from
 * smuggling an overdue month in behind a future one.
 */
export function achEligibility(
  dueDates: (string | null | undefined)[],
  now = new Date(),
): AchEligibility {
  const dated = dueDates.filter((d): d is string => !!d).sort()
  const undatedCount = dueDates.length - dated.length
  const soonest = dated[0] ?? null

  // Anything with no due date is owed now, and that settles it — including
  // during the one-time allowance, which only ever waives clearing time.
  if (undatedCount > 0) {
    return {
      allowed: false,
      grace: false,
      soonestDueDate: soonest,
      cutoffDate: soonest ? achCutoffDate(soonest) : null,
      daysUntil: soonest ? daysUntilDue(soonest, now) : null,
      reason:
        `Bank transfers take ${ACH_CLEARING_WINDOW} to clear, so they can only be used at least ` +
        `${ACH_LEAD_DAYS} days before a charge is due. Part of this payment is owed now, ` +
        `so it has to go by card.`,
    }
  }

  if (!soonest) {
    return { allowed: false, grace: false, soonestDueDate: null, cutoffDate: null, daysUntil: null,
      reason: `Bank transfers can only be used at least ${ACH_LEAD_DAYS} days before a charge is due.` }
  }

  const daysUntil = daysUntilDue(soonest, now)
  const cutoffDate = achCutoffDate(soonest)
  if (daysUntil >= ACH_LEAD_DAYS) {
    return { allowed: true, grace: false, soonestDueDate: soonest, cutoffDate, daysUntil, reason: null }
  }

  // Inside the lead-time window, and only the allowance is letting it through.
  // Flagged rather than silently permitted, so every surface can say which
  // rule the tenant is being judged by.
  if (achGraceActive(now)) {
    return { allowed: true, grace: true, soonestDueDate: soonest, cutoffDate, daysUntil, reason: null }
  }

  const overdue = daysUntil < 0
  return {
    allowed: false,
    grace: false,
    soonestDueDate: soonest,
    cutoffDate,
    daysUntil,
    reason: overdue
      ? `Bank transfers take ${ACH_CLEARING_WINDOW} to clear, so they can only be used at least ` +
        `${ACH_LEAD_DAYS} days before a charge is due. This one is already past due — pay by card ` +
        `and it is credited today.`
      : `Bank transfers take ${ACH_CLEARING_WINDOW} to clear, so they had to be sent by ` +
        `${fmtDueDate(cutoffDate)} for rent due ${fmtDueDate(soonest)}. Pay by card and it is ` +
        `credited today.`,
  }
}

/** "December 27" — a due date in the one format every rent surface uses. */
function fmtDueDate(d: string): string {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
}

/**
 * The bank-transfer sentence for an email about one charge.
 *
 * Every reminder, statement and notice that offers a pay link says this, and
 * says it from here, so the deadline a tenant reads in their inbox is the one
 * the payment API will actually enforce. `dueDate` null — a late fee, a
 * statement about several months — means "owed now", which is the card-only
 * wording.
 */
export function achEmailNote(dueDate: string | null | undefined, now = new Date()): string {
  // While the final allowance runs, a dated charge inside the lead-time window
  // is still payable from a bank account — and the note has to say both halves,
  // because the sentence below would otherwise quote a cutoff that has passed.
  if (dueDate && achGraceActive(now) && daysUntilDue(dueDate, now) < ACH_LEAD_DAYS) {
    return `This is the last payment you can send from a bank account at short notice. Bank ` +
      `transfers take ${ACH_CLEARING_WINDOW} to clear, so from ` +
      `${fmtPolicyDate(ACH_POLICY_EFFECTIVE_FROM)} they must be started at least ` +
      `${ACH_LEAD_DAYS} days before the due date — your due date itself is not changing, only ` +
      `when a bank transfer has to begin. For this one we are accepting a bank transfer ` +
      `up to ${fmtPolicyDate(ACH_GRACE_UNTIL)} — after that, card is the only way to pay it.`
  }
  if (achAllowedForDueDate(dueDate, now)) {
    return `Paying from a bank account costs less (2% rather than 5%), but it takes ` +
      `${ACH_CLEARING_WINDOW} to clear, so it has to be started at least ${ACH_LEAD_DAYS} days ` +
      `before the due date — by ${fmtDueDate(achCutoffDate(dueDate!))} for this one. Your rent is ` +
      `still due ${fmtDueDate(dueDate!)}; that is just when a transfer has to leave your bank. ` +
      `After that, card is the only way to pay it on time.`
  }
  return `Bank transfer is no longer available for this${dueDate ? '' : ' balance'}: a transfer takes ` +
    `${ACH_CLEARING_WINDOW} to clear, so it has to be submitted at least ${ACH_LEAD_DAYS} days before ` +
    `the due date. Card is the only option now, and it is credited the moment you pay.`
}

/** The same rule in one short line, for a footer under a pay button. */
export function achFooterNote(dueDate: string | null | undefined, now = new Date()): string {
  if (dueDate && achGraceActive(now) && daysUntilDue(dueDate, now) < ACH_LEAD_DAYS) {
    return `Final allowance: pay by bank transfer (2% fee) up to ${fmtPolicyDate(ACH_GRACE_UNTIL)}, ` +
      `or card (5% fee). From then on a transfer must be sent ${ACH_LEAD_DAYS} days before the due date.`
  }
  return achAllowedForDueDate(dueDate, now)
    ? `Pay by bank transfer (2% fee, until ${fmtDueDate(achCutoffDate(dueDate!))}) or card (5% fee).`
    : `Card only (5% fee) — bank transfers need ${ACH_LEAD_DAYS} days to clear and must be sent ${ACH_LEAD_DAYS} days before the due date.`
}

/**
 * The disclaimer every tenant payment surface shows, in one place.
 *
 * The rule it states is `ACH_LEAD_DAYS`, so it cannot drift from what
 * `achEligibility` enforces. It has two phases and the banner shows whichever
 * is true on the day:
 *
 *   • **While the allowance runs** — the policy is announced *and* the final
 *     allowance is spelled out with its last date. A tenant who reads only the
 *     rule would conclude they cannot pay this month's rent from their bank,
 *     which is the opposite of what is being offered.
 *   • **Afterwards** — the standing rule on its own, which is the version that
 *     lives on the page from `ACH_POLICY_EFFECTIVE_FROM` onwards.
 *
 * **`assurance` leads, and it is the most important sentence here.** "Bank
 * payments must be initiated 5 days before the rent due date" is, read quickly,
 * a sentence about the *due date* — and a tenant who concludes their rent is
 * now due on the 27th will either pay a month early in a panic or write to ask
 * what happened to their lease. Nothing about the due date is changing: it is
 * whatever their lease says, the whole of that day is still theirs
 * (`isPastDue`), and a transfer is still credited the day they submit it
 * (`lateFeeAsOf`). Only the day they *start* a bank payment moves earlier, and
 * only because the bank takes `ACH_CLEARING_WINDOW` to move the money. The
 * banner says that first, in bold, above the rule.
 *
 * Deliberately phrased without naming a date — due dates come from each lease's
 * payment plan, and this string is shown to every tenant on the platform.
 *
 * Returned in pieces rather than as one string so the banner can set the
 * leading lines bold and centred without parsing a sentence apart.
 */
export type AchPolicyNotice = {
  /** Bold, first: what is *not* changing. See above. */
  assurance: string
  /** Bold: the rule itself, and the date it takes effect. */
  headline: string
  /** The supporting paragraph. */
  detail: string
  grace: boolean
}

export function achPolicyNotice(now = new Date()): AchPolicyNotice {
  const effective = fmtPolicyDate(ACH_POLICY_EFFECTIVE_FROM)
  const rule =
    `If you pay by bank (ACH), start it with your bank at least ${ACH_LEAD_DAYS} days before ` +
    `your rent due date.`
  const assurance =
    `Your rent due date is not changing — only the day you start a bank payment.`

  if (achGraceActive(now)) {
    return {
      grace: true,
      assurance,
      headline: `${rule} This takes effect ${effective}.`,
      detail:
        `Rent is still due on the same day it has always been due, and you still have the whole ` +
        `of that day. The only difference is that a bank transfer takes ${ACH_CLEARING_WINDOW} ` +
        `to clear, so it has to leave your account a few days early to arrive in time — paying ` +
        `by card needs no notice at all. As a one-time courtesy we are accepting bank payments ` +
        `for this month up to and including ${fmtPolicyDate(ACH_GRACE_UNTIL)}; after that, ` +
        `anything inside the ${ACH_LEAD_DAYS}-day window has to go by card. Either way your rent ` +
        `is credited the day you submit it, not the day it clears.`,
    }
  }

  return {
    grace: false,
    assurance,
    headline: rule,
    detail:
      `Rent is still due on the same day it has always been due, and you still have the whole ` +
      `of that day. The only difference is that a bank transfer takes ${ACH_CLEARING_WINDOW} to ` +
      `clear, so it has to leave your account a few days early to arrive in time — paying by ` +
      `card needs no notice at all. Inside the ${ACH_LEAD_DAYS}-day window, card is the only way ` +
      `to pay on time. Either way your rent is credited the day you submit it, not the day it ` +
      `clears.`,
  }
}

/**
 * What a late fee on one rent row is actually worth.
 *
 * Derived, never read from `scheduled_payments.late_fees_applied`. That column
 * is not trustworthy: on this database it holds the same figure for every row
 * sharing a due date regardless of when each was paid, including rows paid
 * *early* — one row settled three days ahead of time carries a $4,050 fee. It
 * was evidently written once in bulk from `computeLateFees(rule, due_date)` as
 * of that run's date, which ignores `paid_date` entirely and keeps growing for
 * as long as nobody recomputes it.
 *
 * So the fee is recomputed from the rule and the facts on the row:
 *   • settled → how late it actually was, by `paid_date`
 *   • unpaid  → how late it is right now
 *   • neither → nothing is owed on money that already arrived on time
 *
 * This reads the rule, so it is only as sane as the rule. A rule with no
 * `max_total_fees` accrues without limit, which is worth surfacing rather than
 * quietly compounding — see `lateFeeRuleRisk`.
 */
export function lateFeeDue(
  rule: LateFeeRuleLike | null | undefined,
  sp: LateFeeChargeLike,
  now = new Date(),
): number {
  if (!rule || rule.fee_amount <= 0) return 0
  if (sp.status === 'voided') return 0
  const asOf = lateFeeAsOf(sp, now)
  const graceEnd = addDays(sp.due_date, rule.grace_period_days)
  if (asOf <= graceEnd) return 0
  const daysOver = daysBetweenDates(graceEnd, asOf)
  const periods = Math.floor(daysOver / Math.max(1, rule.frequency_days))
  const accrued = periods * rule.fee_amount

  // The rule's own ceiling wins when it has one.
  if (rule.max_total_fees != null) return Math.min(accrued, rule.max_total_fees)

  // No ceiling in the rule. An uncapped daily fee grows without bound, and on
  // this database that is not hypothetical: a forgotten $1.00 charge sat 66 days
  // past due under a $15/day rule, which accrues $990 — 990× the rent it is
  // attached to. Billing that to a tenant would be indefensible, so an uncapped
  // rule is held to the size of the charge itself. A landlord who genuinely
  // wants more sets `max_total_fees` and gets exactly what they asked for.
  const outstanding = Math.max(0, sp.amount - sp.paid_amount) || sp.amount
  return Math.min(accrued, outstanding)
}

/** Ceiling applied to an uncapped rule, so callers can explain the number. */
export function lateFeeCappedByCharge(
  rule: LateFeeRuleLike | null | undefined,
  sp: LateFeeChargeLike,
  now = new Date(),
): boolean {
  if (!rule || rule.max_total_fees != null || rule.fee_amount <= 0) return false
  const asOf = lateFeeAsOf(sp, now)
  const graceEnd = addDays(sp.due_date, rule.grace_period_days)
  if (asOf <= graceEnd) return false
  const periods = Math.floor(daysBetweenDates(graceEnd, asOf) / Math.max(1, rule.frequency_days))
  const outstanding = Math.max(0, sp.amount - sp.paid_amount) || sp.amount
  return periods * rule.fee_amount > outstanding
}



/**
 * Why a late-fee rule should not be trusted to charge tenants automatically.
 *
 * An uncapped daily fee is the dangerous shape: $15/day with no ceiling turns a
 * forgotten $800 rent into $450 of fees in a month and keeps going. Flagging it
 * is cheaper than discovering it on an invoice.
 */
export function lateFeeRuleRisk(rule: LateFeeRuleLike | null | undefined): string | null {
  if (!rule || rule.fee_amount <= 0) return null
  if (rule.max_total_fees == null) {
    const perMonth = Math.round((30 / Math.max(1, rule.frequency_days)) * rule.fee_amount)
    return `This rule has no maximum — it accrues about $${perMonth.toLocaleString('en-US')} a month and never stops.`
  }
  return null
}

/**
 * What a tenant still owes in late fees on one rent charge.
 *
 * `lateFeeDue` answers "what does the rule assess", which is not the same
 * question. The fee may have been paid already, and the landlord may have
 * written part of it off, and a tenant must never be billed for either. This is
 * the figure that is actually collectable:
 *
 *     assessed − already paid − waived
 *
 * It is deliberately the same arithmetic as `chargeBreakdown.lateFeeOutstanding`
 * in `lateFees.ts`, which is the landlord's view of the identical number. That
 * module reaches `@/lib/payments` and so cannot be imported into a route
 * handler; this file imports nothing, which is why the member portal and the
 * payment API share this copy. If you change one, change both.
 *
 * Works on a *settled* charge too, and that is the whole point. Every
 * outstanding fee on this platform sits on rent that was paid in full — the fee
 * froze on the day the money landed and was never asked for. Keying
 * collectability on `status` would make all of it permanently invisible.
 */
export type LateFeeExplanation = {
  /** The rent this fee sits on. */
  rentDue: number
  rentPaid: number
  rentSettled: boolean
  dueDate: string
  /** Last day the rent could arrive without a fee. Equals `dueDate` with no grace. */
  graceEndDate: string
  /** The date the fee is measured to: when the rent landed, or today. */
  asOfDate: string
  paidDate: string | null
  /** When the tenant submitted the payment, if they paid on the platform. */
  submittedAt: string | null
  /**
   * Whether the fee has stopped growing — true for an in-flight ACH debit
   * that was already submitted, even though its rent has not landed yet.
   */
  frozen: boolean

  /** The rule, in the pieces a sentence needs. */
  graceDays: number
  perPeriod: number
  frequencyDays: number
  ruleCap: number | null

  /** Days from the due date to `asOfDate`. What a tenant means by "how late". */
  daysPastDue: number
  /** Chargeable periods elapsed after the grace period. */
  periods: number
  /** periods x perPeriod, before any ceiling. */
  accrued: number
  /** Which ceiling bit, if either. `charge` is the uncapped-rule safeguard. */
  cappedBy: 'rule' | 'charge' | null
  /** The ceiling's value, when one applied. */
  capAmount: number | null
  /** What the rule assesses after any ceiling. */
  assessed: number

  /** Fee money recorded in `late_fee_paid`. */
  feePaid: number
  /**
   * Money paid on this charge *above* its rent.
   *
   * On this database two charges were overpaid by exactly one and four days'
   * worth of the daily fee — the tenant paid the fee and it was recorded as
   * rent. Anything above the rent on a charge cannot be rent, and the only
   * other thing owed on that row is its fee, so it is credited here. Without
   * this the tenant is billed a second time for money they already sent.
   */
  overpaymentCredit: number
  /** Fee the landlord has written off. */
  waived: number
  /** assessed - feePaid - overpaymentCredit - waived, never below zero. */
  outstanding: number
}

/**
 * The whole story of one late fee, in the pieces a person needs to accept it.
 *
 * A tenant asked for $1,506.96 across eleven months will not pay on the
 * strength of a total. They need to see which month, how late it actually was,
 * what the rule charges, the arithmetic that turns those into a number, and
 * what they have already paid towards it. Every figure the detail sheet shows
 * comes from here, so the explanation and the amount charged cannot drift
 * apart — `lateFeeOutstanding` is this function's `outstanding` field.
 */
export function explainLateFee(
  rule: LateFeeRuleLike | null | undefined,
  sp: LateFeeChargeLike & { late_fee_paid?: number | null },
  waived: number = 0,
  now = new Date(),
): LateFeeExplanation {
  const rentDue = Number(sp.amount)
  const rentPaid = Number(sp.paid_amount ?? 0)
  const settled = rentIsSettled(sp)
  const asOf = lateFeeAsOf(sp, now)
  const graceDays = rule?.grace_period_days ?? 0
  const perPeriod = Number(rule?.fee_amount ?? 0)
  const frequencyDays = Math.max(1, rule?.frequency_days ?? 1)
  const graceEnd = addDays(sp.due_date, graceDays)

  const voided = sp.status === 'voided'
  const overGrace = voided ? 0 : Math.max(0, daysBetweenDates(graceEnd, asOf))
  const periods = perPeriod > 0 ? Math.floor(overGrace / frequencyDays) : 0
  const accrued = round2(periods * perPeriod)

  // The same two ceilings `lateFeeDue` applies, reported rather than just used.
  let assessed = accrued
  let cappedBy: 'rule' | 'charge' | null = null
  let capAmount: number | null = null
  if (rule?.max_total_fees != null) {
    capAmount = Number(rule.max_total_fees)
    if (accrued > capAmount) { assessed = capAmount; cappedBy = 'rule' }
  } else {
    const chargeCap = Math.max(0, round2(rentDue - rentPaid)) || rentDue
    capAmount = chargeCap
    if (accrued > chargeCap) { assessed = chargeCap; cappedBy = 'charge' }
  }

  const feePaid = Math.max(0, Number(sp.late_fee_paid ?? 0))
  const overpaymentCredit = Math.max(0, round2(rentPaid - rentDue))
  const forgiven = Math.min(assessed, Math.max(0, Number(waived) || 0))
  const outstanding = Math.max(
    0,
    round2(assessed - feePaid - overpaymentCredit - forgiven),
  )

  return {
    rentDue, rentPaid, rentSettled: settled,
    dueDate: sp.due_date,
    graceEndDate: graceEnd,
    asOfDate: asOf,
    paidDate: sp.paid_date ?? null,
    submittedAt: sp.submitted_at ?? null,
    frozen: lateFeeFrozen(sp),
    graceDays, perPeriod, frequencyDays,
    ruleCap: rule?.max_total_fees != null ? Number(rule.max_total_fees) : null,
    daysPastDue: voided ? 0 : Math.max(0, daysBetweenDates(sp.due_date, asOf)),
    periods, accrued, cappedBy, capAmount, assessed,
    feePaid, overpaymentCredit, waived: forgiven,
    outstanding,
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * What a tenant still owes in late fees on one rent charge.
 *
 * `lateFeeDue` answers "what does the rule assess", which is not the same
 * question. The fee may have been paid already — in `late_fee_paid`, or as an
 * overpayment on the rent — and the landlord may have written part of it off.
 * A tenant must never be billed for any of those. This is the collectable
 * figure, and it is `explainLateFee().outstanding` so the number charged is
 * always the number the detail sheet justified.
 *
 * Works on a *settled* charge, and that is the point: every outstanding fee
 * here sits on rent paid in full. Keying collectability on `status` is what
 * made all of it invisible.
 */
export function lateFeeOutstanding(
  rule: LateFeeRuleLike | null | undefined,
  sp: LateFeeChargeLike & { late_fee_paid?: number | null },
  waived: number = 0,
  now = new Date(),
): number {
  return explainLateFee(rule, sp, waived, now).outstanding
}
