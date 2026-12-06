/**
 * The daily past-due email: a standing statement of what rent is missing, and
 * what another day of waiting costs.
 *
 * ── Why this is not `buildLateWarningEmail` ─────────────────────────────────
 *
 * The formal notice says "this is the first written notice" and names a
 * deadline. Sending that every morning would be absurd and, worse, would
 * devalue the only document that matters if things end up in front of anybody:
 * a first notice served thirty times is not a first notice. A tenant who gets
 * the same escalating letter daily learns within a week to delete it unread,
 * and the escalation sequence the landlord may genuinely need later has been
 * spent.
 *
 * So this is a different kind of mail, and it is written as one: a *statement*,
 * not a notice. It is dated, it is itemised, it carries no ultimatum, and it
 * does the one thing a formal notice cannot — it shows the tenant the price of
 * the delay in their own numbers, every day, while that price is still small
 * enough to act on.
 *
 * ── The three rules it is built around ──────────────────────────────────────
 *
 *   1. **Lead with the figure and the button.** Most missed student rent is a
 *      forgotten transfer, a thin week, or a card that expired. The cheapest
 *      outcome for everyone is that it is paid this afternoon, and every line
 *      above the fold serves that.
 *   2. **The forecast is arithmetic, not pressure.** Every projected figure
 *      comes from the lease's own rule via `pastDueNotice`, the rule is quoted
 *      in the same breath so the tenant can check it, and the date it *stops*
 *      growing is given whenever it is known. A number a tenant cannot verify
 *      reads as a scare tactic even when it is correct.
 *   3. **The tone is a function of the day count, and it tops out.** Day 1
 *      assumes a crossed transfer. Day 4 assumes a hard week and offers to
 *      talk. Past that it stays steady and factual — it never becomes a
 *      threat, because the escalation path is the formal notice, which a human
 *      sends deliberately.
 *
 * ── No unsubscribe, deliberately ────────────────────────────────────────────
 *
 * This is transactional mail about money the recipient owes under a contract
 * they signed, so it does not go through `email_opt_outs` — that infrastructure
 * exists for marketing (see `landlordActivationEmails`) and routing a rent
 * statement through it would let a tenant mute their own arrears. What stops
 * these emails is paying, or the landlord switching them off for the lease.
 *
 * Pure: every figure arrives in `PastDueNotice`, so the landlord's preview and
 * the tenant's inbox cannot drift.
 */
import { fmtMoney, achEmailNote, achFooterNote, type LateFeeRuleLike } from './rentPayments'
import type { PastDueNotice } from './pastDue'
import type { WarningLine } from './tenantRecord'

export type BuiltEmail = { subject: string; html: string; text: string }

export type PastDueEmailInput = {
  tenantName: string
  propertyName: string
  /** Unit or room, when the lease names one. */
  unitLabel?: string | null
  /** Everything owed, and what the wait costs. From `pastDueNotice`. */
  notice: PastDueNotice
  /** Deep link into the tenant's payment flow. */
  payUrl: string
  /** Quoted only when the plan actually carries a rule. */
  rule?: LateFeeRuleLike | null
  landlordName?: string | null
  landlordEmail?: string | null
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const fmtDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

const fmtShort = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

const firstNameOf = (s: string) => s.trim().split(/\s+/)[0] || 'there'

/** The lease's fee rule as one sentence a tenant can check their own maths on. */
export function feeRuleSentence(rule: LateFeeRuleLike): string {
  const per = rule.frequency_days === 1 ? 'day' : `${rule.frequency_days} days`
  const grace = rule.grace_period_days > 0
    ? ` once the ${plural(rule.grace_period_days, 'day')} grace period has passed`
    : ''
  const cap = rule.max_total_fees != null
    ? `, up to ${fmtMoney(rule.max_total_fees)} in total`
    : ', capped at the size of the charge it sits on'
  return `Your lease charges a late fee of ${fmtMoney(rule.fee_amount)} every ${per}${grace}${cap}.`
}

/**
 * How hard the email reads.
 *
 * Three bands, and the third is the last — see rule 3. The copy is the entire
 * difference between a statement a tenant acts on and one they filter.
 *
 * Keyed on **how late the rent is**, never on how many of these we have sent.
 * The two come apart constantly — the first statement a tenant ever gets can
 * be about rent nine days overdue, because this shipped mid-month or because
 * their landlord only just set a fee rule — and "if you have already sent it,
 * you can ignore this" is a silly thing to write about rent a week and a half
 * late. How late the rent is, is the recipient's own fact; how long we have
 * been writing is ours, it tells them nothing they do not know, and it stays
 * on the record rather than in the letter.
 */
type Stage = 'crossed' | 'checking' | 'standing'

const stageOf = (daysLate: number): Stage =>
  daysLate <= 2 ? 'crossed' : daysLate <= 6 ? 'checking' : 'standing'

const PALETTE: Record<Stage, { accent: string; bg: string; border: string }> = {
  crossed:  { accent: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  checking: { accent: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  standing: { accent: '#b91c1c', bg: '#fef2f2', border: '#fecaca' },
}

/** Every line the statement itemises, in reading order: rent, charges, fees. */
const allLines = (notice: PastDueNotice): WarningLine[] =>
  [...notice.basis.rent, ...notice.basis.charges, ...notice.basis.fees]

export function buildPastDueEmail(input: PastDueEmailInput): BuiltEmail {
  const {
    tenantName, propertyName, unitLabel, notice,
    payUrl, rule, landlordName, landlordEmail,
  } = input

  const { basis, missed, projection, stops, perDay } = notice
  const total = basis.total
  const place = unitLabel ? `${propertyName} · ${unitLabel}` : propertyName
  const who = firstNameOf(tenantName)
  const lines = allLines(notice)
  const daysLate = missed?.daysLate ?? basis.oldestDaysLate
  const stage = stageOf(daysLate)
  const tone = PALETTE[stage]

  // ── The subject ───────────────────────────────────────────────────────────
  // Barely-late rent does not say "past due" in the subject line. It is very
  // often a transfer in flight, and leading with the accusation is how a
  // reasonable tenant starts the conversation annoyed.
  const subject = stage === 'crossed'
    ? `${missed ? `${missed.label} ` : 'Rent '}hasn't come through — ${fmtMoney(total)} outstanding`
    : `Rent ${plural(daysLate, 'day')} past due — ${fmtMoney(total)} outstanding for ${place}`

  const heading = missed
    ? `${missed.label} is ${plural(daysLate, 'day')} past due`
    : 'Your rent is past due'

  const lead =
    stage === 'crossed'
      ? `${missed ? `${missed.label} was due on ${fmtDate(missed.dueDate)}` : 'Your rent was due'} and we have not seen it arrive. If you have already sent it, or it is moving through your bank right now, you can ignore this — it will catch up and this email will stop.`
      : stage === 'checking'
      ? `This is still outstanding, and it is now adding up. If this is a tight month, replying to say so is genuinely the better move than letting it run — a plan agreed in advance costs you less than the fees do.`
      // `daysLate`, not `dayIndex`: how long the rent has been missing is the
      // tenant's own fact, where how long we have been writing is ours.
      : `This balance has been outstanding for ${plural(daysLate, 'day')} now. The figures below are current as of today, and this email will keep arriving daily until the balance is cleared.`

  const helpLine = `If you cannot pay the full amount right now, reply to this email and say so${landlordName ? ` — ${landlordName} would much rather hear from you than not` : ''}. Part payments are accepted, and anything you pay stops the fee growing on that much of it.`

  // ── The forecast, in words ────────────────────────────────────────────────
  // Only ever written when something is genuinely still accruing: a fee that
  // has frozen or hit its ceiling must not be dressed up as a ticking clock.
  const growthLine = perDay > 0
    ? `At the moment this grows by ${fmtMoney(perDay)} a day.`
    : null
  const stopsLine = stops
    ? `It stops at ${fmtMoney(stops.feeTotal)} on ${fmtDate(stops.onDate)} and does not grow after that.`
    : projection.length > 0
      ? 'It was still growing at the end of the 30-day window above.'
      : null
  const frozenLine = projection.length === 0 && basis.feeTotal > 0
    ? 'The late fees below have stopped growing — paying now will not increase them further, but they are still outstanding.'
    : null

  // ── Plain text ────────────────────────────────────────────────────────────
  // Not an afterthought: a forwarded statement is read like this in half of the
  // clients it lands in.
  const text = [
    heading.toUpperCase(),
    place,
    `Statement as of ${fmtDate(basis.asOf)}`,
    '',
    `Hi ${who},`,
    lead,
    '',
    'OUTSTANDING NOW:',
    ...lines.map(l => {
      const tail = l.kind === 'late_fee'
        ? (l.rentSettled ? ' (fee on rent since paid)' : ` (fee on ${fmtShort(l.dueDate)} rent)`)
        : ` — ${plural(l.daysLate, 'day')} past due`
      return `  ${l.label}: ${fmtMoney(l.amount)}${tail}`
    }),
    '',
    `  Rent and charges unpaid: ${fmtMoney(basis.rentTotal + basis.chargeTotal)}`,
    `  Late fees outstanding:   ${fmtMoney(basis.feeTotal)}`,
    `  TOTAL OUTSTANDING:       ${fmtMoney(total)}`,
    ...(projection.length > 0 ? [
      '',
      'IF THIS STAYS UNPAID, THE LATE FEES BECOME:',
      ...projection.map(p =>
        `  ${fmtDate(p.onDate)} (in ${plural(p.inDays, 'day')}): ${fmtMoney(p.feeTotal)} in fees — ${fmtMoney(p.added)} more than today`),
      '',
      'Rent and charges themselves are not in that forecast, only the fees on what is unpaid today.',
    ] : []),
    ...(growthLine ? ['', growthLine] : []),
    ...(stopsLine ? [stopsLine] : []),
    ...(frozenLine ? ['', frozenLine] : []),
    ...(rule && rule.fee_amount > 0 ? ['', feeRuleSentence(rule)] : []),
    '',
    `Pay online: ${payUrl}`,
    '',
    // Everything on this statement is past due by definition, so the bank
    // transfer window closed days ago. Said here so a tenant trying to pay
    // the cheap way discovers it in the email rather than at the last step.
    `How to pay: ${achEmailNote(null)}`,
    '',
    helpLine,
    '',
    landlordName ? `— ${landlordName}${landlordEmail ? `, ${landlordEmail}` : ''}` : 'HomeHive',
  ].join('\n')

  // ── HTML ──────────────────────────────────────────────────────────────────
  const rowsHtml = lines.map(l => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
          <div style="font-size:13.5px;color:#0f172a;font-weight:600;">${esc(l.label)}</div>
          <div style="font-size:11.5px;color:#94a3b8;margin-top:2px;">
            ${l.kind === 'late_fee'
              ? (l.rentSettled
                  ? 'Fee on rent that has since been paid'
                  : `Fee on ${fmtShort(l.dueDate)} rent`)
              : `Due ${fmtDate(l.dueDate)} · <span style="color:#b91c1c;font-weight:600;">${plural(l.daysLate, 'day')} past due</span>`}
          </div>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;text-align:right;font-size:14px;font-weight:700;color:#0f172a;white-space:nowrap;">
          ${fmtMoney(l.amount)}
        </td>
      </tr>`).join('')

  const projectionHtml = projection.length > 0 ? `
    <div style="margin-top:24px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#64748b;">
        What waiting costs
      </div>
      <div style="font-size:13px;color:#475569;line-height:1.6;margin-top:7px;">
        If the balance stays unpaid, the late fees on it become:
      </div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:11px;">
        ${projection.map(p => `
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px;color:#334155;">
            ${esc(fmtDate(p.onDate))}
            <span style="color:#94a3b8;">· in ${plural(p.inDays, 'day')}</span>
          </td>
          <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap;">
            <span style="font-size:13.5px;font-weight:700;color:#0f172a;">${fmtMoney(p.feeTotal)}</span>
            <span style="font-size:11.5px;color:#b45309;"> +${fmtMoney(p.added)}</span>
          </td>
        </tr>`).join('')}
      </table>
      <div style="font-size:11.5px;color:#94a3b8;line-height:1.6;margin-top:9px;">
        Late fees only — the rent and charges themselves are not in this forecast,
        and nor is any rent that falls due later.
      </div>
    </div>` : ''

  const notesHtml = [growthLine, stopsLine, frozenLine, rule && rule.fee_amount > 0 ? feeRuleSentence(rule) : null]
    .filter(Boolean)
    .map(s => esc(s as string))
    .join(' ')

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

  <div style="background:${tone.bg};border-left:4px solid ${tone.accent};padding:14px 24px;">
    <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.9px;color:${tone.accent};">
      Rent statement &middot; ${esc(fmtDate(basis.asOf))}
    </div>
    <div style="font-size:15.5px;font-weight:700;color:#0f172a;margin-top:3px;">${esc(place)}</div>
  </div>

  <div style="background:#fff;border-radius:0 0 14px 14px;padding:26px 24px 30px;">

    <div style="font-size:19px;font-weight:700;color:#0f172a;letter-spacing:-0.3px;">${esc(heading)}</div>

    <div style="font-size:14px;color:#334155;line-height:1.65;margin-top:16px;">
      Hi ${esc(who)}, ${esc(lead)}
    </div>

    <!-- The figure, and the button immediately under it. Rule 1. -->
    <div style="margin-top:20px;background:${tone.bg};border:1px solid ${tone.border};border-radius:12px;padding:18px 20px;text-align:center;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:${tone.accent};">
        Total outstanding
      </div>
      <div style="font-size:32px;font-weight:800;color:${tone.accent};margin-top:5px;letter-spacing:-1px;">
        ${fmtMoney(total)}
      </div>
      ${basis.feeTotal > 0 ? `
      <div style="font-size:11.5px;color:${tone.accent};margin-top:6px;">
        ${fmtMoney(basis.rentTotal + basis.chargeTotal)} rent &amp; charges &middot; ${fmtMoney(basis.feeTotal)} in late fees
      </div>` : ''}
    </div>

    <div style="margin-top:20px;text-align:center;">
      <a href="${payUrl}" style="display:inline-block;background:#0f172a;color:#34d399;font-size:15px;font-weight:700;text-decoration:none;padding:14px 30px;border-radius:10px;">
        Pay ${fmtMoney(total)} now &rarr;
      </a>
      <div style="font-size:11px;color:#94a3b8;margin-top:9px;">
        ${esc(achFooterNote(null))} Part payments are accepted.
      </div>
    </div>

    <div style="margin-top:26px;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#64748b;">
      What makes up the balance
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:8px;">
      ${rowsHtml}
      <tr>
        <td style="padding:11px 0 0;font-size:13.5px;font-weight:700;color:#0f172a;">Total outstanding</td>
        <td style="padding:11px 0 0;text-align:right;font-size:15px;font-weight:800;color:#0f172a;white-space:nowrap;">${fmtMoney(total)}</td>
      </tr>
    </table>

    ${projectionHtml}

    ${notesHtml ? `
    <div style="margin-top:16px;background:#fffbeb;border:1px solid #fde68a;border-radius:9px;padding:11px 13px;font-size:12px;color:#92400e;line-height:1.6;">
      ${notesHtml}
    </div>` : ''}

    <div style="margin-top:20px;font-size:13px;color:#475569;line-height:1.65;">
      ${esc(helpLine)}
    </div>

    <div style="margin-top:22px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#94a3b8;line-height:1.7;">
      ${landlordName ? `${esc(landlordName)}${landlordEmail ? ` &middot; <a href="mailto:${esc(landlordEmail)}" style="color:#0f7a43;">${esc(landlordEmail)}</a>` : ''}<br />` : ''}
      Sent through HomeHive on ${esc(fmtDate(basis.asOf))}. Every figure is as of that date.
      This statement is sent daily while the balance stands, and stops when it is cleared.
    </div>
  </div>
</div>
</body>
</html>`

  return { subject, html, text }
}
