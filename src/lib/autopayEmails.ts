/**
 * What auto-pay says, and when.
 *
 * A standing instruction to move money out of someone's account is the most
 * trust-dependent thing this product does, and the trust is built almost
 * entirely by email. Four moments are worth a message:
 *
 *   1. **Enrolled** — the instruction now exists. It states the method, the
 *      exact date of the first charge, the end date, and how to stop. Somebody
 *      who did not mean to turn this on finds out immediately.
 *   2. **A payment is going out** — sent the moment the charge is initiated,
 *      before the money has moved. This is the one that matters most for a bank
 *      transfer: it leaves the account five days before the rent is due, and a
 *      tenant who sees $770 go out on the 27th with no explanation reasonably
 *      concludes they have been charged early or twice.
 *   3. **It failed** — the card was declined or the debit bounced. The rent is
 *      owing again and auto-pay will not retry that month, so this email has to
 *      be the one that actually gets acted on: it says what to do, and it is
 *      the only auto-pay email that carries a payment link.
 *   4. **Turned off** — by the tenant, or by us after two failures. Either way
 *      the next month is now theirs to pay, and that has to be said plainly
 *      rather than discovered.
 *
 * ── What these must never do ────────────────────────────────────────────────
 *
 *   • **Never quote a figure that was not charged.** Every amount here is the
 *     one the PaymentIntent was created with — rent, surcharge and total — and
 *     it is passed in rather than recomputed, so the email and the charge can
 *     never drift.
 *   • **Never promise the money has arrived.** A bank debit is initiated, not
 *     settled. "We've started the transfer" is true on the 27th; "we've paid
 *     your rent" is not, and the receipt that follows when it clears is a
 *     different email (`rentPaymentNotify`).
 *   • **Never bury the off switch.** Every auto-pay email carries a link to
 *     turn it off, because the moment a tenant wants that link is the moment
 *     they are reading one of these.
 */
import { emailShell, emailButton, emailStatRow, esc } from './emailShell'
import { fmtMoney, fmtPolicyDate, ACH_CLEARING_WINDOW, ACH_LEAD_DAYS } from './rentPayments'
import { describeMethod, autopayPromise } from './autopay'
import type { PayMethod } from './rentPayments'

export type BuiltEmail = { subject: string; html: string; text: string }

/** Everything the templates need about the saved instruction. */
export type AutopayEmailMethod = {
  method: PayMethod
  brand: string | null
  last4: string | null
  bank_name: string | null
}

const p = (s: string) =>
  `    <p style="margin:0 0 14px;font-size:15px;color:#333;line-height:1.65;">${s}</p>`

/** The off switch. Present on every one of these, by policy. */
const MANAGE_PATH = '/dashboard/lease?tab=payments#autopay'

const manageLine = (siteUrl: string) =>
  `    <p style="margin:18px 0 0;font-size:13px;color:#777;line-height:1.6;">` +
  `You can turn auto-pay off at any time from ` +
  `<a href="${siteUrl}${MANAGE_PATH}" style="color:#8C1D40;">your payments page</a>` +
  ` — it takes one click and stops every future payment.</p>`

// ── 1. Enrolled ─────────────────────────────────────────────────────────────

export function buildAutopayEnrolledEmail(input: {
  tenantName: string
  propertyName: string
  method: AutopayEmailMethod
  /** The first due date auto-pay will cover, if there is one. */
  firstDueDate: string | null
  endsOn: string
  siteUrl: string
}): BuiltEmail {
  const how = describeMethod(input.method)
  const first = input.firstDueDate

  const bodyLines = [
    p(`Hi ${esc(input.tenantName.split(' ')[0])}, auto-pay is now switched on for your rent at <strong>${esc(input.propertyName)}</strong>.`),
    p(`From now on we'll collect your rent using <strong>${esc(how)}</strong>, so you don't have to remember it.`),
    first
      ? p(autopayPromise(input.method.method, first))
      : p(`There's no rent left to collect before auto-pay ends, so nothing will go out.`),
    p(`Auto-pay stops by itself on <strong>${fmtPolicyDate(input.endsOn)}</strong>, the end of your payment plan. You'll never be charged past that date.`),
    emailStatRow([
      ['Paying with', how],
      ...(first ? [['First payment', fmtPolicyDate(first)] as [string, string]] : []),
      ['Ends on', fmtPolicyDate(input.endsOn)],
    ]),
    p(`We'll email you every time a payment goes out, before the money moves.`),
    emailButton({ label: 'Manage auto-pay', url: input.siteUrl + MANAGE_PATH }),
    manageLine(input.siteUrl),
  ]

  const text = [
    `Hi ${input.tenantName.split(' ')[0]},`,
    ``,
    `Auto-pay is now on for your rent at ${input.propertyName}.`,
    `Paying with: ${how}`,
    first ? autopayPromise(input.method.method, first) : `There's no rent left to collect before auto-pay ends.`,
    ``,
    `Auto-pay stops by itself on ${fmtPolicyDate(input.endsOn)}, the end of your payment plan.`,
    `We'll email you every time a payment goes out, before the money moves.`,
    ``,
    `Turn it off any time: ${input.siteUrl}${MANAGE_PATH}`,
  ].join('\n')

  return {
    subject: `Auto-pay is on for ${input.propertyName}`,
    html: emailShell({
      banner: 'Auto-pay switched on',
      bannerSubject: input.propertyName,
      tone: 'good',
      body: bodyLines.join('\n'),
    }),
    text,
  }
}

// ── 2. A payment is going out ───────────────────────────────────────────────

/**
 * Sent when the charge is *initiated*, not when it settles.
 *
 * The bank wording is the whole point of this email. "We've started the
 * transfer, it leaves now, it reaches your landlord by the due date" is three
 * facts a tenant cannot infer from a bank statement line dated five days early.
 */
export function buildAutopayChargeEmail(input: {
  tenantName: string
  propertyName: string
  method: AutopayEmailMethod
  /** 'January 2027 rent' */
  label: string
  dueDate: string
  /** The figures the PaymentIntent was actually created with. */
  rent: number
  surcharge: number
  total: number
  siteUrl: string
}): BuiltEmail {
  const how = describeMethod(input.method)
  const ach = input.method.method === 'ach'

  const headline = ach
    ? `We've started your rent payment — it'll reach your landlord by ${fmtPolicyDate(input.dueDate)}.`
    : `We're charging your card for rent today.`

  const timing = ach
    ? p(`Because it's a bank transfer, the money leaves your account now and takes ` +
        `${ACH_CLEARING_WINDOW} to arrive. We start it ${ACH_LEAD_DAYS} days early on purpose, so it lands ` +
        `<strong>by ${fmtPolicyDate(input.dueDate)}</strong> — the day the rent is due. ` +
        `Your rent counts as paid on time from the moment we start it, so no late fee applies.`)
    : p(`Card payments go through straight away, so this should show on your statement today.`)

  const bodyLines = [
    p(`Hi ${esc(input.tenantName.split(' ')[0])}, ${headline}`),
    emailStatRow([
      ['Charge', input.label],
      ['Rent due', fmtPolicyDate(input.dueDate)],
      ['Rent', fmtMoney(input.rent)],
      ['Processing fee', fmtMoney(input.surcharge)],
      ['Total', fmtMoney(input.total)],
      ['Paying with', how],
    ]),
    timing,
    p(`You don't need to do anything. We'll send a receipt once it's gone through${ach ? ', and let you know if the transfer doesn\'t clear' : ''}.`),
    p(`If this wasn't expected, turn auto-pay off and contact your landlord.`),
    emailButton({ label: 'View or stop auto-pay', url: input.siteUrl + MANAGE_PATH }),
    manageLine(input.siteUrl),
  ]

  const text = [
    `Hi ${input.tenantName.split(' ')[0]},`,
    ``,
    headline,
    ``,
    `${input.label}`,
    `Rent due:       ${fmtPolicyDate(input.dueDate)}`,
    `Rent:           ${fmtMoney(input.rent)}`,
    `Processing fee: ${fmtMoney(input.surcharge)}`,
    `Total:          ${fmtMoney(input.total)}`,
    `Paying with:    ${how}`,
    ``,
    ach
      ? `The money leaves your account now and takes ${ACH_CLEARING_WINDOW} to arrive. ` +
        `We start it ${ACH_LEAD_DAYS} days early so it lands by ${fmtPolicyDate(input.dueDate)}, the due date. ` +
        `Your rent counts as paid on time from the moment we start it, so no late fee applies.`
      : `Card payments go through straight away, so this should show on your statement today.`,
    ``,
    `You don't need to do anything. We'll send a receipt once it's gone through.`,
    ``,
    `View or stop auto-pay: ${input.siteUrl}${MANAGE_PATH}`,
  ].join('\n')

  return {
    // The subject says which month, because the first thing a tenant checks is
    // whether this is the payment they already know about.
    subject: ach
      ? `Rent payment started — ${input.label} (${fmtMoney(input.total)})`
      : `Rent payment going out today — ${input.label} (${fmtMoney(input.total)})`,
    html: emailShell({
      banner: ach ? 'Bank transfer started' : 'Card payment going out',
      bannerSubject: `${input.label} · ${fmtMoney(input.total)}`,
      tone: 'good',
      body: bodyLines.join('\n'),
    }),
    text,
  }
}

// ── 3. It failed ────────────────────────────────────────────────────────────

export function buildAutopayFailedEmail(input: {
  tenantName: string
  propertyName: string
  method: AutopayEmailMethod
  label: string
  dueDate: string
  total: number
  /** Stripe's reason, already made human. Null when there isn't one. */
  reason: string | null
  /** True when this failure also switched auto-pay off. */
  autopayCancelled: boolean
  payUrl: string
  siteUrl: string
}): BuiltEmail {
  const how = describeMethod(input.method)

  const bodyLines = [
    p(`Hi ${esc(input.tenantName.split(' ')[0])}, we tried to collect your ${esc(input.label.toLowerCase())} using <strong>${esc(how)}</strong> and it didn't go through.`),
    input.reason ? p(`The reason given was: <strong>${esc(input.reason)}</strong>.`) : '',
    p(`<strong>${fmtMoney(input.total)}</strong> is still outstanding and your rent is showing as unpaid. Auto-pay won't try this month again — please pay it yourself so it doesn't run late.`),
    emailButton({ label: `Pay ${fmtMoney(input.total)} now`, url: input.payUrl }),
    input.autopayCancelled
      ? p(`We've also switched auto-pay off, because this is the second payment in a row that failed. Once your card or bank details are sorted, you can switch it back on from your payments page.`)
      : p(`Auto-pay is still on and will try again next month. If your details have changed, update them from your payments page.`),
    manageLine(input.siteUrl),
  ].filter(Boolean)

  const text = [
    `Hi ${input.tenantName.split(' ')[0]},`,
    ``,
    `We tried to collect your ${input.label.toLowerCase()} using ${how} and it didn't go through.`,
    input.reason ? `Reason: ${input.reason}` : '',
    ``,
    `${fmtMoney(input.total)} is still outstanding and your rent is showing as unpaid.`,
    `Auto-pay won't try this month again — please pay it yourself so it doesn't run late.`,
    ``,
    `Pay now: ${input.payUrl}`,
    ``,
    input.autopayCancelled
      ? `We've also switched auto-pay off, because this is the second payment in a row that failed.`
      : `Auto-pay is still on and will try again next month.`,
    ``,
    `Manage auto-pay: ${input.siteUrl}${MANAGE_PATH}`,
  ].filter(Boolean).join('\n')

  return {
    subject: `Action needed: your ${input.label.toLowerCase()} payment didn't go through`,
    html: emailShell({
      banner: 'Payment failed',
      bannerSubject: `${input.label} · ${fmtMoney(input.total)}`,
      tone: 'bad',
      body: bodyLines.join('\n'),
    }),
    text,
  }
}

// ── 4. Turned off ───────────────────────────────────────────────────────────

export function buildAutopayCancelledEmail(input: {
  tenantName: string
  propertyName: string
  method: AutopayEmailMethod
  /** Who turned it off. 'system' means two failures in a row did. */
  by: 'tenant' | 'system' | 'landlord'
  /** The next rent the tenant now has to pay by hand, if any. */
  nextDueDate: string | null
  siteUrl: string
}): BuiltEmail {
  const how = describeMethod(input.method)
  const bySystem = input.by === 'system'

  const bodyLines = [
    p(bySystem
      ? `Hi ${esc(input.tenantName.split(' ')[0])}, we've switched auto-pay off for <strong>${esc(input.propertyName)}</strong> after two payments in a row failed on ${esc(how)}.`
      : `Hi ${esc(input.tenantName.split(' ')[0])}, auto-pay is now off for your rent at <strong>${esc(input.propertyName)}</strong>. Your saved ${esc(how)} details have been removed.`),
    p(`<strong>Your rent is now yours to pay each month.</strong>${
      input.nextDueDate
        ? ` The next one is due <strong>${fmtPolicyDate(input.nextDueDate)}</strong>.`
        : ''
    }`),
    p(`Nothing else has changed, and no payment already on its way has been stopped.`),
    emailButton({ label: 'Pay rent or switch auto-pay back on', url: input.siteUrl + MANAGE_PATH }),
  ]

  const text = [
    `Hi ${input.tenantName.split(' ')[0]},`,
    ``,
    bySystem
      ? `We've switched auto-pay off for ${input.propertyName} after two payments in a row failed on ${how}.`
      : `Auto-pay is now off for your rent at ${input.propertyName}. Your saved ${how} details have been removed.`,
    ``,
    `Your rent is now yours to pay each month.${
      input.nextDueDate ? ` The next one is due ${fmtPolicyDate(input.nextDueDate)}.` : ''
    }`,
    `Nothing else has changed, and no payment already on its way has been stopped.`,
    ``,
    `Pay rent or switch auto-pay back on: ${input.siteUrl}${MANAGE_PATH}`,
  ].join('\n')

  return {
    subject: bySystem
      ? `Auto-pay switched off after two failed payments`
      : `Auto-pay is off for ${input.propertyName}`,
    html: emailShell({
      banner: 'Auto-pay switched off',
      bannerSubject: input.propertyName,
      tone: bySystem ? 'bad' : 'action',
      body: bodyLines.join('\n'),
    }),
    text,
  }
}
