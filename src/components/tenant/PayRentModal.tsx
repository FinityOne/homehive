'use client'

/**
 * Pay rent — method first, then details.
 *
 * The pricing behaviour here is unchanged and must stay that way: the figures
 * shown before the intent exists are a *preview*, the server recomputes every
 * amount from the database, and from the moment the server's quote is known it
 * is the only number this sheet may show. See `ServerQuote` below.
 *
 * What changed is the sheet itself.
 *
 *   • **It is a dialog now.** It had no `role="dialog"`, so a screen reader
 *     announced nothing when it opened; no Escape handler; and no focus trap,
 *     which on a payment form means Tab from the last field walked out of the
 *     sheet into the page behind it and a tenant could be typing card details
 *     into something they could not see. All of that now comes from
 *     `TenantSheet`, and it is a bottom sheet on a phone rather than a card
 *     floating in the middle of the screen.
 *   • **It cannot be dismissed mid-charge.** Once `confirmPayment` is in
 *     flight, the backdrop and Escape are withdrawn. Losing the sheet at that
 *     moment is the one dismissal that is never what anybody meant.
 *   • **The methods are a radio group.** They were `<button>`s whose selected
 *     state existed only as a border colour, so the choice was invisible to
 *     assistive technology and to anyone who cannot see a 2px maroon edge.
 *   • **It says what happens next.** A tenant choosing ACH is told, before
 *     they choose, that the money moves in a few days and that their rent is
 *     credited immediately — which is the question the old sheet answered only
 *     after the payment had been taken.
 *   • **It is in the portal's own colours**, including Stripe's own fields via
 *     the Elements appearance below. A maroon portal that hands over to a
 *     navy-and-emerald card form at the final step looks like a redirect to
 *     somewhere else, which is precisely the feeling to avoid here.
 */

import { useState } from 'react'
import { loadStripe } from '@stripe/stripe-js'
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js'
import {
  computeFee, fmtMoney, FEE_RATES, achEligibility, ACH_LEAD_DAYS, ACH_CLEARING_WINDOW,
  ACH_GRACE_UNTIL, fmtPolicyDate,
  type PayMethod,
} from '@/lib/rentPayments'
import Icon from '@/components/NavIcons'
import TenantSheet from '@/components/tenant/TenantSheet'
import { stripePublishableKey } from '@/lib/stripeEnv'
import StripeModeBanner from '@/components/StripeModeBanner'
import AchPolicyBanner from '@/components/tenant/AchPolicyBanner'

const PUBLISHABLE = stripePublishableKey()
const stripePromise = PUBLISHABLE ? loadStripe(PUBLISHABLE) : null

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * The smallest part payment the server will take.
 *
 * Below a dollar the surcharge *is* the payment, and a 50-cent charge is under
 * Stripe own floor anyway. Matches MIN_PART in POST /api/tenant/pay so the
 * sheet never offers something the server will refuse.
 */
const MIN_PART = 1

/** Stripe's own inputs, in the portal's language rather than Stripe's. */
const APPEARANCE = {
  theme: 'stripe' as const,
  variables: {
    colorPrimary: '#8C1D40',
    colorText: '#1F1517',
    colorTextSecondary: '#6E5B59',
    colorDanger: '#B3261E',
    borderRadius: '8px',
    fontFamily: "'DM Sans', sans-serif",
    fontSizeBase: '14px',
  },
}

export type Payable = {
  /**
   * `late_fee` is a fee being paid on its own, which is how nearly every
   * outstanding fee has to be paid: the rent underneath it was settled months
   * ago, so there is no rent line left to carry it.
   */
  kind: 'scheduled' | 'special' | 'late_fee'
  id: string
  label: string
  /** Rent or charge owed, excluding any late fee. Zero on a `late_fee` row. */
  amount: number
  /**
   * The late fee, as its own figure.
   *
   * Kept separate from `amount` all the way to the total so the tenant can see
   * why they are being asked for more than their rent. A late fee folded into
   * the rent line is indistinguishable from a rent increase.
   */
  lateFee?: number
  /** `late_fee` only: the rent this fee was charged against, already paid. */
  rentSettled?: boolean
  /** How many days past due, for the row's own explanation. */
  daysLate?: number
  /**
   * The charge's due date, `YYYY-MM-DD`.
   *
   * Null on a late fee, and on a one-off charge with no date: both are owed
   * now. It is here because the payment *method* depends on it — a bank
   * transfer needs ACH_LEAD_DAYS days of clearing time before the due date, so
   * this is what decides whether the option may be offered at all. See
   * `achEligibility`.
   */
  dueDate?: string | null
  /**
   * May this be part paid?
   *
   * Rent and late fees keep a running paid-to-date, so a remainder has
   * somewhere to live. A one-off charge does not, so it is paid in one go and
   * the sheet says so rather than offering a box that would be refused.
   */
  splittable?: boolean
  /** The charge in full, for "of $795.00". */
  chargeTotal?: number
  /** Already paid toward it and landed. */
  paidSoFar?: number
  /** Already sent toward it and still clearing — never asked for twice. */
  clearing?: number
}

/**
 * What the server actually priced, returned by `POST /api/tenant/pay`.
 *
 * The figures on this sheet before the intent exists are a *preview*: they come
 * from whatever the lease page computed when it last loaded. The server
 * recomputes every amount from the database, and the two can legitimately
 * disagree — a late fee stops growing the moment an ACH debit is submitted, the
 * landlord may have waived a fee since the page loaded, or a housemate's
 * payment may have part-settled the month. Stripe charges the server's figure,
 * so from the moment it is known it is the only number this sheet may show. The
 * button used to keep quoting the preview, which is how a tenant could press
 * "Pay $150" and have $90 leave their account.
 */
type ServerQuote = {
  rent: number
  lateFee: number
  fee: number
  total: number
  ratePct: number
  items: { id: string; label: string; amount: number; kind: string; outstanding?: number }[]
  /** Anything asked for that could not be charged, in words for the tenant. */
  skipped: string[]
}

const METHODS: { id: PayMethod; icon: 'bank' | 'creditCard'; name: string; blurb: string }[] = [
  {
    id: 'ach',
    icon: 'bank',
    name: 'Bank account',
    blurb: `Lower fee. Your rent is credited straight away and the transfer settles in ${ACH_CLEARING_WINDOW} — which is why it has to be started at least ${ACH_LEAD_DAYS} days before the due date. The due date itself does not change.`,
  },
  {
    id: 'card',
    icon: 'creditCard',
    name: 'Debit or credit card',
    blurb: 'Clears immediately. Higher fee.',
  },
]

export default function PayRentModal({
  payables, skipped = [], authToken, onClose, onPaid,
}: {
  payables: Payable[]
  /**
   * What the tenant owes but chose *not* to pay now.
   *
   * Shown as a plain statement of what stays on the account. Skipping a late
   * fee is allowed and is the point of this flow — but it is not a waiver, and
   * a sheet that simply omitted the fee would imply it had gone away.
   */
  skipped?: Payable[]
  authToken: string | null
  onClose: () => void
  onPaid: (method: PayMethod, ach: boolean) => void
}) {
  /**
   * Whether a bank transfer can still reach the landlord in time.
   *
   * Decided by the soonest due date in the selection, by the same function the
   * payment API refuses with — so the sheet never offers a method the server
   * will reject, and never quotes the 2% rate on a payment that has to go by
   * card. Computed before `useState` because it also decides the default: a
   * sheet that opens on "bank account" for rent due tomorrow is offering
   * something that does not exist.
   */
  const ach = achEligibility(payables.map(p => p.dueDate))
  const [method, setMethod] = useState<PayMethod>(ach.allowed ? 'ach' : 'card')
  /**
   * The server's own refusal of a bank transfer, when it disagrees with us.
   *
   * It can, legitimately: a sheet left open overnight crosses the cutoff, and
   * the browser's clock is not the property's. The server is the authority on
   * the deadline, so its sentence replaces ours and the option closes here
   * too — rather than the tenant pressing Continue against an error they can
   * do nothing about.
   */
  const [cardOnly, setCardOnly] = useState<string | null>(null)
  /**
   * "Also use this for future rent."
   *
   * Ticking it makes the method the tenant is paying with right now their
   * auto-pay method: the intent is created with a Customer and
   * `setup_future_usage`, and the enrolment itself happens server-side once the
   * payment actually goes through. Asking here is the difference between a
   * feature people use and one they would have to go and find — but it is off
   * by default, because a standing instruction must be opted into, never
   * collected by a pre-ticked box.
   */
  const [saveForAutopay, setSaveForAutopay] = useState(false)
  /** The server's reason the tick could not be honoured. The payment still went. */
  const [autopayBlocked, setAutopayBlocked] = useState<string | null>(null)
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  /** The server's own pricing, once it has priced it. Authoritative. */
  const [priced, setPriced] = useState<ServerQuote | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** True from `confirmPayment` until it resolves: the sheet locks shut. */
  const [charging, setCharging] = useState(false)

  /**
   * How much of each charge the tenant is sending, keyed `kind-id`.
   *
   * Absent means "all of it", which is what every row starts as. A charge is
   * only ever in here because the tenant typed a smaller figure into it — the
   * credit-card habit of paying what you can toward a balance rather than the
   * statement in full. The server clamps whatever arrives to what is actually
   * outstanding, so a stale page can only ever pay less than it quoted, never
   * more.
   */
  const [partials, setPartials] = useState<Record<string, string>>({})

  const keyOf = (p: Payable) => `${p.kind}-${p.id}`
  /** What a row is worth in full — rent, charge, or the fee on a fee row. */
  const fullOf = (p: Payable) => round2(p.kind === 'late_fee' ? (p.lateFee ?? 0) : p.amount)
  /** What the tenant has chosen to send on this row, held inside its balance. */
  const payingOn = (p: Payable) => {
    const typed = partials[keyOf(p)]
    if (typed === undefined) return fullOf(p)
    const n = Number(typed)
    if (!Number.isFinite(n) || n <= 0) return 0
    return Math.min(round2(n), fullOf(p))
  }
  const isPart = (p: Payable) => payingOn(p) > 0 && payingOn(p) < fullOf(p)

  /** A row with a box the tenant has emptied or typed nonsense into. */
  const unpriced = payables.filter(p => payingOn(p) <= 0)
  /** Below this the surcharge is most of the payment — the server refuses it. */
  const tooSmall = payables.filter(p => payingOn(p) > 0 && payingOn(p) < MIN_PART && isPart(p))

  const rent = round2(payables.filter(p => p.kind !== 'late_fee').reduce((s, p) => s + payingOn(p), 0))
  const lateFees = round2(payables.filter(p => p.kind === 'late_fee').reduce((s, p) => s + payingOn(p), 0))
  // The surcharge applies to everything being charged, late fees included —
  // the same base the server recomputes, so the two figures always agree.
  const base = round2(rent + lateFees)
  /**
   * The method actually in force.
   *
   * `method` is what the radio group holds; this is what is quoted and sent. A
   * tenant can tick a future month, choose bank transfer, then untick it and
   * leave a late fee selected — at which point the choice they made is no
   * longer available, and the fee's 2% quote would be a figure nothing can
   * charge. The eligibility check wins, silently and always.
   */
  const achOpen = ach.allowed && !cardOnly
  const payMethod: PayMethod = achOpen ? method : 'card'
  const quote = computeFee(base, payMethod)
  /** What stays owed after this payment: what was skipped, plus every remainder. */
  const leftOwing = round2(
    skipped.reduce((s, p) => s + fullOf(p), 0)
    + payables.reduce((s, p) => s + Math.max(0, fullOf(p) - payingOn(p)), 0),
  )
  const blocked = unpriced.length > 0 || tooSmall.length > 0 || base <= 0
  const achSaving = achOpen
    ? Math.round((quote.fee - computeFee(base, 'ach').fee) * 100) / 100
    : 0

  /**
   * The rows as they should be shown right now.
   *
   * Before pricing: the selection, at the amounts the lease page computed.
   * After: whatever the server agreed to charge, at its amounts, keeping this
   * sheet's own wording for any row it recognises.
   */
  const lines = (priced
    ? priced.items.map(it => {
        const own = payables.find(p => p.id === it.id && p.kind === it.kind)
        return {
          id: it.id,
          kind: it.kind,
          label: own?.label ?? it.label,
          amount: it.amount,
          rentSettled: own?.rentSettled === true,
        }
      })
    : payables.map(p => ({
        id: p.id,
        kind: p.kind as string,
        label: p.label,
        amount: payingOn(p),
        rentSettled: p.rentSettled === true,
      })))

  async function start() {
    setStarting(true); setError(null)
    const res = await fetch('/api/tenant/pay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      // The flexible form: every charge with the amount chosen for it. The
      // server treats each amount as a request and holds it to the balance it
      // can see, so this is a selection, never an instruction about money.
      body: JSON.stringify({
        method: payMethod,
        items: payables.map(p => ({ kind: p.kind, id: p.id, amount: payingOn(p) })),
        saveForAutopay,
      }),
    }).catch(() => null)
    const json = res ? await res.json().catch(() => ({})) : {}
    setStarting(false)
    if (!res) { setError('We couldn’t reach HomeHive. Check your connection and try again — nothing has been charged.'); return }
    if (!res.ok) {
      // The deadline passed while this sheet was open, or the clock here is
      // not the clock the rent is due on. Close the option and say why.
      if (json.achBlocked) { setCardOnly(String(json.error ?? '')); setMethod('card') }
      setError(json.error || 'Could not start the payment.')
      return
    }
    setAutopayBlocked(
      saveForAutopay && json.autopayRequested === false
        ? String(json.autopayBlocked ?? 'Auto-pay couldn\'t be set up, but your payment will still go through.')
        : null,
    )
    setPriced({
      rent: Number(json.rent ?? 0),
      lateFee: Number(json.lateFee ?? 0),
      fee: Number(json.fee ?? 0),
      total: Number(json.total ?? 0),
      ratePct: Number(json.ratePct ?? quote.ratePct),
      items: Array.isArray(json.items) ? json.items : [],
      skipped: Array.isArray(json.skipped) ? json.skipped : [],
    })
    setClientSecret(json.clientSecret)
  }

  const payableCount = lines.length

  return (
    <TenantSheet
      kicker={clientSecret ? 'Step 2 of 2' : 'Step 1 of 2'}
      title={clientSecret ? (payMethod === 'ach' ? 'Your bank details' : 'Your card details') : 'Make a payment'}
      subtitle={`${payableCount} ${payableCount === 1 ? 'charge' : 'charges'} · ${fmtMoney(priced ? priced.total : quote.total)} total`}
      onClose={onClose}
      dismissible={!charging}
    >
      {/* Impossible to mistake a sandbox run for a real one. */}
      <StripeModeBanner detail style={{ marginBottom: 16 }} />

      {/* What's being paid.

          Before the server has priced it, every charge that can be part paid
          carries its own amount box, because that is the whole point of this
          sheet: rent, late fees and one-off charges are separate obligations,
          and a tenant settles them the way they settle a credit card — some
          now, some later, in whatever amounts they can manage. A flow that can
          only say "everything owed" cannot express that, and the thing tenants
          actually ask for is to pay the rent and leave the fee for later.

          Once the server has priced it, these are its lines at its amounts —
          which also drops a charge that turned out to be settled already. The
          wording stays the tenant's, matched by charge id rather than label. */}
      <div className="pr-lines">
        {!clientSecret ? payables.map(p => {
          const key = keyOf(p)
          const full = fullOf(p)
          const paying = payingOn(p)
          const typed = partials[key]
          return (
            <div key={key} className="pr-line pr-pick">
              <div className="pr-pick-top">
                <span className="pr-pick-label">
                  {p.label}
                  {p.kind === 'late_fee' && p.rentSettled && (
                    <em className="pr-line-note">The rent for this month is already paid.</em>
                  )}
                  {/* Utilities are inside the rent figure by design: the month
                      is billed as one obligation, so there is no version of
                      this where they travel separately. Said out loud, because
                      a tenant choosing amounts will wonder where they went. */}
                  {p.kind === 'scheduled' && (
                    <em className="pr-line-note">Rent and utilities for the month, billed together.</em>
                  )}
                  {(p.clearing ?? 0) > 0 && (
                    <em className="pr-line-note">
                      {fmtMoney(p.clearing!)} is already on its way and still clearing — you are
                      not being asked for it again.
                    </em>
                  )}
                </span>
                {p.splittable ? (
                  <span className="pr-amt">
                    <span className="pr-amt-cur" aria-hidden="true">$</span>
                    <input
                      className="pr-amt-in tp-money"
                      type="text"
                      inputMode="decimal"
                      aria-label={`Amount to pay toward ${p.label}`}
                      value={typed ?? full.toFixed(2)}
                      onChange={e => {
                        const v = e.target.value.replace(/[^0-9.]/g, '')
                        setPartials(prev => ({ ...prev, [key]: v }))
                      }}
                      onFocus={e => e.currentTarget.select()}
                    />
                  </span>
                ) : (
                  <span className="pr-line-amt tp-money">{fmtMoney(full)}</span>
                )}
              </div>
              <div className="pr-pick-foot">
                {p.splittable ? (
                  <>
                    <span className="pr-pick-of">
                      of {fmtMoney(full)} owed
                      {(p.paidSoFar ?? 0) > 0 && ` · ${fmtMoney(p.paidSoFar!)} paid so far`}
                    </span>
                    {paying <= 0 ? (
                      <em className="pr-pick-bad">Enter an amount for this charge.</em>
                    ) : paying < MIN_PART && isPart(p) ? (
                      <em className="pr-pick-bad">Part payments start at {fmtMoney(MIN_PART)}.</em>
                    ) : isPart(p) ? (
                      <em className="pr-pick-part">
                        {fmtMoney(round2(full - paying))} of it stays owed
                        {p.kind === 'scheduled' ? ', and keeps running late' : ''}
                      </em>
                    ) : null}
                    {typed !== undefined && paying !== full && (
                      <button
                        className="pr-pick-link"
                        type="button"
                        onClick={() => setPartials(prev => {
                          const next = { ...prev }; delete next[key]; return next
                        })}
                      >
                        Pay it in full
                      </button>
                    )}
                  </>
                ) : (
                  <span className="pr-pick-of">
                    This one is paid in full — it can&apos;t be split.
                  </span>
                )}
              </div>
            </div>
          )
        }) : lines.map(l => (
          <div key={`${l.kind}-${l.id}`} className="pr-line">
            <span>
              {l.label}
              {l.kind === 'late_fee' && l.rentSettled && (
                <em className="pr-line-note">The rent for this month is already paid.</em>
              )}
            </span>
            <span className="pr-line-amt tp-money">{fmtMoney(l.amount)}</span>
          </div>
        ))}
      </div>

      {/* What this payment deliberately leaves behind.

          Stated plainly, because a charge that merely disappears from a sheet
          reads as forgiven — and nothing here forgives anything. Only the
          landlord can waive a fee, and an unpaid month keeps accruing one. */}
      {!clientSecret && leftOwing > 0 && (
        <div className="tp-note warn" role="status" style={{ marginBottom: 16 }}>
          <strong>{fmtMoney(leftOwing)} will still be owed after this.</strong>{' '}
          {skipped.length > 0
            ? `You're leaving ${skipped.map(p => p.label.toLowerCase()).join(', ')} for later. That's allowed — nothing is cancelled, and a late fee on rent that is still unpaid keeps growing until the rent is paid.`
            : 'Nothing is cancelled by paying part of it, and a late fee on rent that is still unpaid keeps growing until the rent is paid.'}
        </div>
      )}

      {priced && priced.skipped.length > 0 && (
        <div className="tp-note warn" role="status" style={{ marginBottom: 16 }}>
          {priced.skipped.map((m, i) => <div key={i}>{m}</div>)}
        </div>
      )}

      {!clientSecret ? (
        <>
          {/* Stated before the method cards, not after: the rule decides which
              card the tenant may pick, so reading it afterwards is reading it
              too late. */}
          <AchPolicyBanner compact style={{ marginBottom: 14 }} />

          <div className="pr-sec" id="pr-method-label">How would you like to pay?</div>
          <div className="pr-methods" role="radiogroup" aria-labelledby="pr-method-label">
            {METHODS.map(m => {
              const q = computeFee(base, m.id)
              const on = payMethod === m.id
              // Shown, not removed. A tenant who has always paid from their
              // bank needs to see *why* the option they are looking for is not
              // available this time, and be told the date it closed — an option
              // that silently disappears reads as a broken page, and they go
              // looking for it instead of paying.
              const off = m.id === 'ach' && !achOpen
              // The blurb states the 5-day rule, which is exactly what is
              // *not* being applied when the allowance let this selection
              // through. Leaving it would tell the tenant the card they are
              // about to pick is unavailable.
              const blurb = m.id === 'ach' && ach.grace
                ? `Lower fee, and accepted for this payment as a one-time allowance up to ` +
                  `${fmtPolicyDate(ACH_GRACE_UNTIL)}. Your rent is credited the day you submit ` +
                  `it and the transfer settles in ${ACH_CLEARING_WINDOW}.`
                : m.blurb
              return (
                <label
                  key={m.id}
                  className={`tp-option${on ? ' on' : ''}${off ? ' off' : ''} pr-method`}
                >
                  <input
                    type="radio"
                    name="pay-method"
                    value={m.id}
                    checked={on}
                    disabled={off}
                    onChange={() => setMethod(m.id)}
                    className="pr-radio"
                  />
                  <span className="pr-method-ic"><Icon name={off ? 'clock' : m.icon} size={18} /></span>
                  <span className="pr-method-bd">
                    <span className="pr-method-top">
                      <span className="pr-method-name">{m.name}</span>
                      <span className="pr-method-rate">
                        {off ? 'Unavailable' : `${FEE_RATES[m.id] * 100}% fee`}
                      </span>
                    </span>
                    <span className="pr-method-sub">{off ? (cardOnly ?? ach.reason) : blurb}</span>
                    {!off && (
                      <span className="pr-method-total tp-money">
                        {fmtMoney(q.total)} <em>total</em>
                      </span>
                    )}
                  </span>
                </label>
              )
            })}
          </div>

          {/* ── Auto-pay, offered where the decision naturally arises ───────
              Only when there is rent in this basket. A tenant paying a late
              fee on its own is not setting up a standing rent instruction, and
              offering it there would imply auto-pay collects fees — it never
              does. Unticked by default: a standing charge is opted into. */}
          {rent > 0 && (
            <label className="pr-autopay">
              <input
                type="checkbox"
                checked={saveForAutopay}
                onChange={e => setSaveForAutopay(e.target.checked)}
              />
              <span className="pr-autopay-bd">
                <span className="pr-autopay-top">
                  Also use {payMethod === 'ach' ? 'this bank account' : 'this card'} for future rent
                </span>
                <span className="pr-autopay-sub">
                  {payMethod === 'ach'
                    ? `We'll start each transfer ${ACH_LEAD_DAYS} days before rent is due so it lands on time. `
                    : `We'll charge it on each rent due date. `}
                  Only rent is ever collected automatically — never a late fee. You can turn it
                  off in one click, any time.
                </span>
              </span>
            </label>
          )}

          {autopayBlocked && <div className="pr-note warn">{autopayBlocked}</div>}

          <div className="pr-totals">
            {/* A fee-only payment has no rent in it. Showing "Rent &
                charges $0.00" above a late-fee line reads like an error. */}
            {rent > 0 && (
              <div className="pr-tot">
                <span>
                  Rent &amp; charges
                  {payables.some(p => p.kind !== 'late_fee' && isPart(p)) && <em> · part payment</em>}
                </span>
                <span className="tp-money">{fmtMoney(rent)}</span>
              </div>
            )}
            {lateFees > 0 && (
              <div className="pr-tot fee">
                <span>
                  Late fees
                  {payables.some(p => (p.daysLate ?? 0) > 0) && (
                    <em> · {Math.max(...payables.map(p => p.daysLate ?? 0))} days past due</em>
                  )}
                </span>
                <span className="tp-money">{fmtMoney(lateFees)}</span>
              </div>
            )}
            <div className="pr-tot">
              <span>Processing fee ({quote.ratePct}%)</span>
              <span className="tp-money">{fmtMoney(quote.fee)}</span>
            </div>
            <div className="pr-tot grand"><span>Total</span><span className="tp-money">{fmtMoney(quote.total)}</span></div>
          </div>

          {!achOpen && (
            <div className="tp-note warn" style={{ display: 'flex', gap: 9 }} role="status">
              <Icon name="clock" size={16} style={{ marginTop: 1, flexShrink: 0 }} />
              <span>
                <strong>Card only for this payment.</strong> {cardOnly ?? ach.reason}{' '}
                Your due date has not changed. Next month, start a bank transfer at least{' '}
                {ACH_LEAD_DAYS} days before the due date and you pay the lower 2% fee.
              </span>
            </div>
          )}

          {payMethod === 'card' && achSaving > 0 && (
            <div className="tp-note good" style={{ display: 'flex', gap: 9 }}>
              <Icon name="info" size={16} style={{ marginTop: 1, flexShrink: 0 }} />
              <span>
                Paying from a bank account instead would cost{' '}
                <strong>{fmtMoney(achSaving)} less</strong>, and your rent is still credited
                today.
              </span>
            </div>
          )}

          {error && <div className="tp-note bad" role="alert">{error}</div>}

          <button
            className="tp-btn tp-btn-primary full lg"
            onClick={start}
            disabled={starting || blocked || !stripePromise}
          >
            {starting
              ? 'Preparing…'
              : blocked
                ? 'Check the amounts above'
                : `Continue · ${fmtMoney(quote.total)}`}
          </button>
          <div className="tp-hint" style={{ marginTop: 10, textAlign: 'center' }}>
            Nothing is charged until you confirm on the next step.
          </div>
          {!stripePromise && (
            <div className="tp-note bad" style={{ marginTop: 12 }} role="alert">
              Card payments aren&apos;t configured yet — the Stripe publishable key is missing.
            </div>
          )}
        </>
      ) : (
        <Elements key={clientSecret} stripe={stripePromise} options={{ clientSecret, appearance: APPEARANCE }}>
          <PayForm
            clientSecret={clientSecret}
            authToken={authToken}
            method={payMethod}
            total={priced ? priced.total : quote.total}
            lateFee={priced ? priced.lateFee : lateFees}
            processingFee={priced ? priced.fee : quote.fee}
            ratePct={priced ? priced.ratePct : quote.ratePct}
            /* Only ever shown when the two genuinely disagree, which is
               rare — but silence there is the one thing we must not do. */
            adjustedFrom={priced && Math.abs(priced.total - quote.total) > 0.005
              ? quote.total : null}
            onBack={() => { setClientSecret(null); setPriced(null) }}
            onCharging={setCharging}
            onPaid={() => onPaid(payMethod, payMethod === 'ach')}
          />
        </Elements>
      )}

      <style>{CSS}</style>
    </TenantSheet>
  )
}

function PayForm({
  clientSecret, authToken, method, total, lateFee, processingFee, ratePct,
  adjustedFrom, onBack, onCharging, onPaid,
}: {
  clientSecret: string
  authToken: string | null
  method: PayMethod
  /** The server's total — exactly what Stripe will take. */
  total: number
  lateFee: number
  processingFee: number
  ratePct: number
  /** The preview this replaced, when it differed. Null when they agreed. */
  adjustedFrom: number | null
  onBack: () => void
  /** Locks the sheet shut while the charge is in flight. */
  onCharging: (v: boolean) => void
  onPaid: () => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!stripe || !elements) return
    setSubmitting(true); setError(null)

    const { error: submitErr } = await elements.submit()
    if (submitErr) { setError(submitErr.message ?? 'Check your details.'); setSubmitting(false); return }

    onCharging(true)
    const { error: confirmErr, paymentIntent } = await stripe.confirmPayment({
      elements,
      clientSecret,
      confirmParams: { return_url: window.location.href },
      redirect: 'if_required',
    })
    if (confirmErr) {
      onCharging(false)
      setError(confirmErr.message ?? 'Payment failed.')
      setSubmitting(false)
      return
    }

    // Stripe has the money; the rent rows still say "owing" until something
    // writes them. The webhook does that in production, but it is asynchronous
    // — and on a local run without `stripe listen` it never arrives at all. So
    // tell the server to check with Stripe now, and only then show success.
    await fetch('/api/tenant/pay/confirm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ paymentIntentId: paymentIntent?.id, clientSecret }),
    }).catch(() => {})   // The webhook is still the backstop — never block on this.

    onCharging(false)
    onPaid()
  }

  return (
    <form onSubmit={submit}>
      {adjustedFrom !== null && (
        <div className="tp-note warn" role="status">
          This came to <strong>{fmtMoney(total)}</strong>, not {fmtMoney(adjustedFrom)}.
          {total < adjustedFrom
            ? ' Part of what was selected has already been settled or waived, so you are being asked for less.'
            : ' The balance moved since this page loaded. This is the up-to-date figure.'}
        </div>
      )}
      <div className="pr-totals" style={{ borderTop: 'none', paddingTop: 0 }}>
        {lateFee > 0 && (
          <div className="pr-tot fee"><span>Late fees</span><span className="tp-money">{fmtMoney(lateFee)}</span></div>
        )}
        <div className="pr-tot">
          <span>Processing fee ({ratePct}%)</span><span className="tp-money">{fmtMoney(processingFee)}</span>
        </div>
        <div className="pr-tot grand"><span>Total</span><span className="tp-money">{fmtMoney(total)}</span></div>
      </div>

      <div className="pr-sec" style={{ marginTop: 16 }}>
        {method === 'ach' ? 'Your bank details' : 'Card details'}
      </div>
      <PaymentElement options={{ layout: 'tabs' }} />

      {error && <div className="tp-note bad" style={{ marginTop: 12 }} role="alert">{error}</div>}

      <button className="tp-btn tp-btn-primary full lg" type="submit" style={{ marginTop: 16 }}
        disabled={!stripe || submitting}>
        {submitting ? 'Processing — do not close this' : `Pay ${fmtMoney(total)}`}
      </button>
      <button type="button" className="tp-btn tp-btn-ghost full" onClick={onBack} disabled={submitting}>
        ← Change payment method
      </button>

      {method === 'ach' && (
        <div className="tp-note flight" style={{ marginTop: 12, marginBottom: 0 }}>
          <strong>What happens next.</strong> Your rent is marked as paid as soon as you submit
          this, and shows as <em>clearing</em> until your bank settles it — usually 2–5 business
          days. No late fee can grow on it in the meantime.
        </div>
      )}
    </form>
  )
}

const CSS = `
  .pr-lines { border: 1px solid var(--line); border-radius: var(--r-sm); overflow: hidden;
    margin-bottom: 18px; }
  .pr-line { display: flex; justify-content: space-between; gap: 12px; padding: 11px 13px;
    font-size: 13px; color: var(--ink-2); }
  .pr-line + .pr-line { border-top: 1px solid var(--line-2); }
  .pr-line-amt { font-weight: 700; color: var(--ink); white-space: nowrap; }
  .pr-line-note { display: block; font-style: normal; font-size: 11.5px; color: var(--ink-4);
    margin-top: 3px; }

  /* A charge the tenant is choosing an amount for. Two rows: the name and the
     box, then the small print underneath — what is owed, what stays owed. */
  .pr-pick { flex-direction: column; gap: 6px; }
  .pr-pick-top { display: flex; align-items: flex-start; justify-content: space-between;
    gap: 12px; }
  .pr-pick-label { flex: 1; min-width: 0; }
  .pr-pick-foot { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px;
    font-size: 11.5px; color: var(--ink-4); }
  .pr-pick-of { font-size: 11.5px; color: var(--ink-4); }
  .pr-pick-part { font-style: normal; color: var(--fee); font-weight: 600; }
  .pr-pick-bad { font-style: normal; color: var(--owed); font-weight: 600; }
  /* The only interactive thing in the row, so it wears the portal's own
     action colour and nothing else in here does. */
  .pr-pick-link { background: none; border: none; padding: 0; font: inherit; font-size: 11.5px;
    font-weight: 600; color: var(--primary); cursor: pointer; text-decoration: underline; }
  .pr-pick-link:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px;
    border-radius: 3px; }

  .pr-amt { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0;
    background: var(--surface); border: 1.5px solid var(--line); border-radius: var(--r-sm);
    padding: 5px 9px; }
  .pr-amt:focus-within { border-color: var(--primary); }
  .pr-amt-cur { font-size: 13px; font-weight: 700; color: var(--ink-3); }
  .pr-amt-in { width: 74px; border: none; background: none; padding: 0; text-align: right;
    font-family: inherit; font-size: 14px; font-weight: 700; color: var(--ink); }
  .pr-amt-in:focus { outline: none; }

  .pr-sec { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .8px;
    color: var(--ink-4); margin-bottom: 9px; }

  .pr-methods { display: flex; flex-direction: column; gap: 9px; margin-bottom: 16px; }
  /* Unavailable, not hidden: readable enough to be understood, plainly not
     selectable. Kept above AA on the body text so the reason can be read. */
  .tp-option.off { opacity: 0.72; cursor: not-allowed; background: var(--surface-2, #f7f4f3); }
  .tp-option.off .pr-method-name { color: var(--ink-3); }
  .tp-option.off .pr-method-ic { background: transparent; color: var(--ink-4); }
  .pr-method { display: flex; align-items: flex-start; gap: 12px; }
  /* The radio stays in the DOM for the keyboard and the accessibility tree,
     but the whole card is the target — so it is positioned, not hidden. */
  .pr-radio { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .pr-method-ic { flex-shrink: 0; width: 34px; height: 34px; border-radius: 10px;
    background: var(--idle-wash); color: var(--ink-3);
    display: flex; align-items: center; justify-content: center; }
  .tp-option.on .pr-method-ic { background: var(--primary); color: #fff; }
  .pr-method-bd { flex: 1; min-width: 0; }
  .pr-method-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .pr-method-name { font-size: 14px; font-weight: 600; color: var(--ink); }
  .pr-method-rate { font-size: 11px; font-weight: 700; color: var(--ink-3);
    background: var(--surface); border: 1px solid var(--line); padding: 2px 8px;
    border-radius: 20px; white-space: nowrap; }
  .pr-method-sub { display: block; font-size: 11.5px; color: var(--ink-3); margin-top: 4px;
    line-height: 1.5; }
  .pr-method-total { display: block; font-size: 15px; font-weight: 700; color: var(--ink);
    margin-top: 7px; }
  .pr-method-total em { font-style: normal; font-size: 11px; font-weight: 500;
    color: var(--ink-4); }
  /* The selected card gets the ring, so the choice survives being read out,
     being colour-blind, and being printed. */
  .pr-radio:focus-visible + .pr-method-ic { outline: 2px solid var(--primary);
    outline-offset: 2px; }

  /* ── Auto-pay opt-in ──
     Deliberately quieter than the method cards above it: this is an offer made
     alongside the payment, not a third thing to choose between. */
  .pr-autopay { display: flex; gap: 10px; align-items: flex-start; margin: 0 0 14px;
    padding: 11px 12px; border: 1px solid var(--line-2); border-radius: 10px;
    background: rgba(0,0,0,.015); cursor: pointer; }
  .pr-autopay input { margin-top: 2px; flex-shrink: 0; }
  .pr-autopay-bd { flex: 1; min-width: 0; }
  .pr-autopay-top { display: block; font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .pr-autopay-sub { display: block; font-size: 11.5px; color: var(--ink-3); margin-top: 3px;
    line-height: 1.55; }
  .pr-note { font-size: 12px; line-height: 1.55; padding: 9px 11px; border-radius: 9px;
    margin-bottom: 14px; }
  .pr-note.warn { background: #fffbeb; border-left: 3px solid #f59e0b; color: #92400e; }

  .pr-totals { border-top: 1px solid var(--line-2); padding-top: 12px; margin-bottom: 14px; }
  .pr-tot { display: flex; justify-content: space-between; gap: 12px; font-size: 13px;
    color: var(--ink-2); padding: 4px 0; }
  .pr-tot.fee { color: var(--fee); }
  .pr-tot.fee em { font-style: normal; font-size: 11.5px; opacity: .85; }
  .pr-tot.grand { font-size: 16px; font-weight: 700; color: var(--ink);
    border-top: 1px solid var(--line); margin-top: 7px; padding-top: 11px; }
`
