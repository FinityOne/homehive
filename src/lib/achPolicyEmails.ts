/**
 * The one-off notice that bank transfers now close five days before rent is due.
 *
 * ── Why this is its own email and not a line in the next reminder ───────────
 *
 * It is a change to how a tenant pays, not a request for money. Buried in a
 * reminder it would be read as part of the dunning and skimmed; sent on its own,
 * before the next due date, it is a piece of housekeeping somebody can act on —
 * which is the entire point, because a tenant who finds out at the till on the
 * 30th has lost the cheap option and pays 5% instead of 2%.
 *
 * So it asks for nothing. There is no total, no balance, and no late fee in it.
 * The only numbers are the two dates that matter to the reader: when their next
 * rent is due, and the last day a bank transfer can be sent for it.
 *
 * ── The three things it has to get across ───────────────────────────────────
 *
 *   1. **The deadline, as a date.** "Five days before the due date" is a rule;
 *      "by 27 December" is something a person can do. Both are given, the date
 *      first, because the rule is what they will need next month and the date
 *      is what they need this month.
 *   2. **Why — the clearing window.** A bank transfer takes 2–5 business days
 *      to reach the landlord. Without that sentence the rule reads as a fee
 *      grab designed to push everyone onto the 5% card rate, and the one thing
 *      that makes it obviously not is that the cheaper method is still there
 *      for anyone who sends it early.
 *   3. **What happens if they miss it: card, not a late fee.** Nobody is locked
 *      out of paying and nothing new is being charged. The fee rules, the due
 *      dates and the credit-on-submission behaviour are all unchanged, and the
 *      email says so — an announcement about payments that leaves a tenant
 *      unsure whether their rent just got more expensive has failed.
 *
 * Pure, like every other template here: the landlord's preview and the tenant's
 * inbox come from the same function, and the deadline arithmetic comes from
 * `rentPayments` so it cannot disagree with what the payment API enforces.
 */
import {
  fmtMoney, achCutoffDate, achGraceActive, fmtPolicyDate, billingToday,
  ACH_LEAD_DAYS, ACH_CLEARING_WINDOW, ACH_GRACE_UNTIL, ACH_POLICY_EFFECTIVE_FROM,
} from './rentPayments'

export type BuiltEmail = { subject: string; html: string; text: string }

export type AchPolicyEmailInput = {
  tenantName: string
  propertyName: string
  /** Unit or room, when the lease names one. */
  unitLabel?: string | null
  /**
   * The next rent this tenant owes, when they have one scheduled.
   *
   * Optional because a tenancy in its final month may have nothing left on the
   * schedule, and the rule still applies to them — they just have no date to
   * put against it. The email drops the dated block rather than inventing one.
   */
  nextDueDate?: string | null
  nextDueAmount?: number | null
  /** Deep link into their payment flow. */
  payUrl: string
  landlordName?: string | null
  landlordEmail?: string | null
  /**
   * The moment the email is written, which decides whether the one-time
   * allowance is still open. Injected so a preview and a test can ask for
   * either version; the sender leaves it alone.
   */
  now?: Date
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const fmtLong = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
  })

const fmtShort = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' })

export function buildAchPolicyEmail(input: AchPolicyEmailInput): BuiltEmail {
  const {
    tenantName, propertyName, unitLabel, nextDueDate, nextDueAmount,
    payUrl, landlordName, landlordEmail, now = new Date(),
  } = input

  const firstName = tenantName.trim().split(/\s+/)[0] || 'there'
  const where = unitLabel ? `${propertyName} · ${unitLabel}` : propertyName
  const cutoff = nextDueDate ? achCutoffDate(nextDueDate) : null

  // Is the standing cutoff for *this* tenant's next rent already behind us,
  // with the one-time allowance the only reason they can still use their bank?
  // That is the whole situation this send exists to explain: quoting their
  // real cutoff would quote a date in the past.
  const graceOpen = achGraceActive(now)
  const onAllowance = Boolean(cutoff && graceOpen && cutoff < billingToday(now))
  const bankDeadline = onAllowance ? ACH_GRACE_UNTIL : cutoff

  const effective = fmtPolicyDate(ACH_POLICY_EFFECTIVE_FROM)

  const subject = onAllowance
    ? `Your rent due date isn't changing — but bank payments need ${ACH_LEAD_DAYS} days from ${fmtShort(ACH_POLICY_EFFECTIVE_FROM)}`
    : cutoff
      ? `Paying rent by bank transfer — send it by ${fmtShort(cutoff)}`
      : `A change to paying rent by bank transfer`

  // Lead with what is *not* changing. "Bank payments must start 5 days before
  // the due date" is one careless reading away from "my rent is due earlier",
  // and a tenant who concludes that either pays a month early or writes in.
  const assurance =
    `Your rent amount and your due date are not changing. The only thing that moves is ` +
    `when a bank payment has to start.`

  const rule =
    `From ${effective}, a bank transfer (ACH) has to be started with your bank at least ` +
    `${ACH_LEAD_DAYS} days before your rent is due. A transfer takes ${ACH_CLEARING_WINDOW} ` +
    `to reach your landlord, so starting it inside those ${ACH_LEAD_DAYS} days means the money ` +
    `arrives after the due date. Within ${ACH_LEAD_DAYS} days of the due date, card is the only ` +
    `option — and a card needs no notice at all.`

  const allowance = onAllowance
    ? `For this month we are making a one-time exception, so you are not caught out by a rule ` +
      `that is new: we will accept a bank transfer for your current rent up to and including ` +
      `${fmtPolicyDate(ACH_GRACE_UNTIL)}. After that date the ${ACH_LEAD_DAYS}-day rule applies ` +
      `to every payment.`
    : null

  const unchanged = [
    'Nothing else about your rent changes:',
    `• Your rent amount and due date are the same.`,
    `• Bank transfer still costs 2%; card still costs 5%.`,
    `• Your payment is still credited the moment you submit it, not when it clears — a transfer sent in time is on time, even while it is still moving.`,
    `• No new fee is being added, and nothing is owed earlier than before.`,
  ]

  const text = [
    onAllowance
      ? 'Paying rent by bank transfer: what is changing, and what is not'
      : 'Paying rent by bank transfer: a new deadline',
    '',
    `Hi ${firstName},`,
    '',
    assurance,
    '',
    rule,
    ...(allowance ? ['', allowance] : []),
    ...(nextDueDate && bankDeadline ? [
      '',
      `For your next rent at ${where}:`,
      `• Due ${fmtLong(nextDueDate)}${nextDueAmount ? ` — ${fmtMoney(nextDueAmount)}` : ''}`,
      onAllowance
        ? `• Last day to pay it by bank transfer: ${fmtLong(bankDeadline)} (one-time exception)`
        : `• Last day to pay it by bank transfer: ${fmtLong(bankDeadline)}`,
      `• After that: card only, and it is credited the same day`,
    ] : []),
    '',
    ...unchanged,
    '',
    `Pay or set it up here: ${payUrl}`,
    '',
    landlordEmail
      ? `Questions? Reply to this email${landlordName ? ` — ${landlordName}` : ''}.`
      : 'Questions? Just reply to this email.',
  ].join('\n')

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<div style="max-width:540px;margin:0 auto;padding:26px 14px 44px;">

  <div style="background:#0f172a;border-radius:14px 14px 0 0;padding:18px 24px;">
    <div style="font-size:17px;font-weight:700;color:#fff;letter-spacing:-0.3px;">
      Home<span style="color:#34d399;font-style:italic;">Hive</span>
    </div>
  </div>

  <div style="background:#fff;border-radius:0 0 14px 14px;padding:28px 24px 30px;">

    <div style="font-size:19px;font-weight:700;color:#0f172a;letter-spacing:-0.3px;">
      ${onAllowance
        ? 'Paying rent by bank transfer: what is changing, and what is not'
        : 'Paying rent by bank transfer: a new deadline'}
    </div>
    <div style="font-size:13px;color:#64748b;margin-top:3px;">${esc(where)}</div>

    <div style="font-size:14px;color:#334155;line-height:1.65;margin-top:20px;">
      Hi ${esc(firstName)},
    </div>

    <!-- What is NOT changing, first and in bold. See the assurance string. -->
    <div style="margin-top:14px;background:#f8fafc;border-left:3px solid #0f172a;border-radius:0 8px 8px 0;padding:13px 16px;font-size:14px;font-weight:700;color:#0f172a;line-height:1.6;">
      ${esc(assurance)}
    </div>

    <div style="font-size:14px;color:#334155;line-height:1.65;margin-top:16px;">
      ${esc(rule)}
    </div>

    ${allowance ? `
    <!-- The exception, called an exception. A tenant reading a new rule needs
         to know in the same breath that this month is covered. -->
    <div style="margin-top:16px;background:#fffbeb;border:1px solid #fcd34d;border-radius:9px;padding:14px 16px;font-size:13.5px;color:#78350f;line-height:1.7;">
      <strong>This month is covered.</strong><br />${esc(allowance)}
    </div>` : ''}

    ${nextDueDate && bankDeadline ? `
    <!-- The two dates, which is the whole actionable content of the email. -->
    <div style="margin-top:20px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#64748b;">
        Your next rent
      </div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:10px;">
        <tr>
          <td style="padding:7px 0;font-size:13px;color:#475569;">Due</td>
          <td style="padding:7px 0;text-align:right;font-size:13.5px;font-weight:700;color:#0f172a;white-space:nowrap;">
            ${esc(fmtLong(nextDueDate))}${nextDueAmount ? ` &middot; ${fmtMoney(nextDueAmount)}` : ''}
          </td>
        </tr>
        <tr>
          <td style="padding:7px 0;border-top:1px solid #e2e8f0;font-size:13px;color:#475569;">
            Last day for a bank transfer${onAllowance ? '<br /><span style="font-size:11px;color:#94a3b8;">one-time exception</span>' : ''}
          </td>
          <td style="padding:7px 0;border-top:1px solid #e2e8f0;text-align:right;font-size:13.5px;font-weight:700;color:#b45309;white-space:nowrap;">
            ${esc(fmtLong(bankDeadline))}
          </td>
        </tr>
        <tr>
          <td style="padding:7px 0;border-top:1px solid #e2e8f0;font-size:13px;color:#475569;">
            After that
          </td>
          <td style="padding:7px 0;border-top:1px solid #e2e8f0;text-align:right;font-size:13.5px;font-weight:700;color:#0f172a;white-space:nowrap;">
            Card only
          </td>
        </tr>
      </table>
    </div>` : ''}

    <!-- What is *not* changing. An announcement about money that leaves the
         reader unsure whether their rent went up has failed. -->
    <div style="margin-top:20px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:9px;padding:13px 15px;font-size:12.5px;color:#166534;line-height:1.7;">
      <strong>Nothing else changes.</strong><br />
      Your rent amount and due date are the same. Bank transfer still costs 2% and card still
      costs 5%. Your payment is credited the moment you submit it — not when it clears — so a
      transfer sent in time is on time even while it is still moving. No new fee is being added.
    </div>

    <div style="margin-top:24px;text-align:center;">
      <a href="${payUrl}" style="display:inline-block;background:#0f172a;color:#34d399;font-size:15px;font-weight:700;text-decoration:none;padding:14px 30px;border-radius:10px;">
        View your rent &rarr;
      </a>
      <div style="font-size:11px;color:#94a3b8;margin-top:9px;">
        Nothing is charged until you choose to pay.
      </div>
    </div>

    <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#94a3b8;line-height:1.7;">
      ${landlordEmail
        ? `Questions? Just reply to this email${landlordName ? ` and ${esc(landlordName)} will get back to you` : ''}.`
        : 'Questions? Just reply to this email.'}
    </div>
  </div>
</div>
</body>
</html>`

  return { subject, html, text }
}
