/**
 * The three emails the roommate matcher sends, and the rule they all obey:
 * **an email about a person never carries that person's contact details until
 * both sides have accepted.**
 *
 * So the request email says "Jordan L. wants to talk" and links to the portal.
 * Only the acceptance email — sent to both of them, because both have now
 * consented — carries a name, an address and a phone number.
 *
 * The third, `sendRoommateMessage`, is a nudge about a conversation that is
 * already consented to, and it carries no part of what was written. See its
 * own note for why.
 */

import { Resend } from 'resend'
import { emailShell, emailButton, esc } from './emailShell'
import { getSiteUrl } from './siteUrl'
import type { RoommateCard } from './roommateProfile'

const resend = new Resend(process.env.RESEND_API_KEY)
const FROM = 'HomeHive <hello@homehive.live>'

type SendResult = { sent: boolean; error?: string }

async function send(to: string, subject: string, html: string): Promise<SendResult> {
  if (!process.env.RESEND_API_KEY) {
    console.error('[roommateEmails] RESEND_API_KEY is not set — nothing was sent.')
    return { sent: false, error: 'not_configured' }
  }
  try {
    // The Resend SDK resolves with `{ error }` rather than throwing, so an
    // unchecked call reports success while the student hears nothing.
    const result = await resend.emails.send({ from: FROM, to, replyTo: 'hello@homehive.live', subject, html })
    if (result.error) {
      console.error('[roommateEmails] Resend rejected the send', result.error.message)
      return { sent: false, error: result.error.message }
    }
    return { sent: true }
  } catch (err) {
    console.error('[roommateEmails] Resend threw', err)
    return { sent: false, error: 'threw' }
  }
}

/** The lines of a card worth putting in an email. Nothing identifying. */
function cardFacts(card: RoommateCard): string {
  const facts: Array<[string, string | null]> = [
    ['Studying', [card.major, card.gradSemester].filter(Boolean).join(' · ') || null],
    ['Campus', card.campus],
    ['Looking for', card.housingType],
    ['Move-in', card.moveInMonth],
    ['Budget', card.budgetLabel],
  ]
  const rows = facts
    .filter(([, v]) => !!v)
    .map(([k, v]) => `
      <tr>
        <td style="padding:5px 0;font-size:13px;color:#6b7280;width:110px;">${esc(k)}</td>
        <td style="padding:5px 0;font-size:13px;color:#111827;font-weight:600;">${esc(v as string)}</td>
      </tr>`)
    .join('')
  return rows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0 4px;">${rows}</table>` : ''
}

/** Why the matcher paired them, printed as the student's own words would be. */
function agreementList(agreements: string[]): string {
  if (agreements.length === 0) return ''
  const items = agreements.slice(0, 4)
    .map(a => `<li style="margin:0 0 6px;font-size:14px;color:#374151;line-height:1.5;">${esc(a)}</li>`)
    .join('')
  return `<ul style="margin:12px 0 0;padding-left:18px;">${items}</ul>`
}

/**
 * "Someone wants to be your roommate."
 *
 * Deliberately not a match-score email. The score is our arithmetic; what the
 * recipient needs to decide is who this is, what they said, and that answering
 * takes one tap.
 */
export async function sendConnectionRequest(opts: {
  toEmail: string
  toFirstName: string
  fromCard: RoommateCard
  message: string | null
  agreements: string[]
}): Promise<SendResult> {
  const { toEmail, toFirstName, fromCard, message, agreements } = opts

  const body = `
    <p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(toFirstName)} — <strong>${esc(fromCard.displayName)}</strong> found your roommate
      profile on HomeHive and would like to talk about living together.
    </p>
    ${fromCard.headline ? `<p style="margin:0 0 4px;font-size:15px;color:#111827;font-style:italic;">“${esc(fromCard.headline)}”</p>` : ''}
    ${cardFacts(fromCard)}
    ${message ? `
      <div style="margin:16px 0;padding:14px 16px;background:#faf9f6;border-left:3px solid #8C1D40;border-radius:6px;">
        <div style="font-size:11px;letter-spacing:.5px;text-transform:uppercase;color:#9b9b9b;margin-bottom:6px;">What they wrote</div>
        <div style="font-size:14px;color:#374151;line-height:1.6;white-space:pre-wrap;">${esc(message)}</div>
      </div>` : ''}
    ${agreements.length ? `
      <div style="margin-top:18px;font-size:13px;font-weight:700;color:#111827;">Where you line up</div>
      ${agreementList(agreements)}` : ''}
    <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.6;">
      They cannot see your email address, phone number or surname. Those are shared
      only if you accept — and you can decline without them being told anything
      beyond that you said no.
    </p>
    ${emailButton({ label: 'See the request', url: `${getSiteUrl()}/dashboard/roommates?tab=requests` })}
  `

  return send(
    toEmail,
    `${fromCard.firstName} wants to be your roommate — HomeHive`,
    emailShell({
      banner: 'Roommate request',
      bannerSubject: `${fromCard.displayName} would like to talk`,
      tone: 'action',
      body,
    })
  )
}

/**
 * "You two are connected." Sent to both sides, with contact details, because
 * this is the first moment both have said yes.
 */
export async function sendConnectionAccepted(opts: {
  toEmail: string
  toFirstName: string
  otherCard: RoommateCard
}): Promise<SendResult> {
  const { toEmail, toFirstName, otherCard } = opts
  const contact = otherCard.contact

  const body = `
    <p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(toFirstName)} — you and <strong>${esc(contact?.fullName ?? otherCard.displayName)}</strong>
      have both agreed to talk about living together. Here is how to reach them.
    </p>
    ${contact ? `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0;">
        <tr>
          <td style="padding:5px 0;font-size:13px;color:#6b7280;width:90px;">Email</td>
          <td style="padding:5px 0;font-size:13px;"><a href="mailto:${esc(contact.email)}" style="color:#8C1D40;font-weight:600;">${esc(contact.email)}</a></td>
        </tr>
        ${contact.phone ? `<tr>
          <td style="padding:5px 0;font-size:13px;color:#6b7280;">Phone</td>
          <td style="padding:5px 0;font-size:13px;color:#111827;font-weight:600;">${esc(contact.phone)}</td>
        </tr>` : ''}
      </table>` : ''}
    ${cardFacts(otherCard)}
    <p style="margin:18px 0 0;font-size:14px;color:#374151;line-height:1.6;">
      Worth agreeing early, before you look at places: the month you both want to
      move, what each of you can pay per month, and whether you are after a room
      in a shared house or a whole apartment together. HomeHive lists both.
    </p>
    ${emailButton({ label: 'Browse places together', url: `${getSiteUrl()}/homes` })}
  `

  return send(
    toEmail,
    `You and ${otherCard.firstName} are connected — HomeHive`,
    emailShell({
      banner: 'Connected',
      bannerSubject: `You and ${otherCard.firstName} can now talk`,
      tone: 'good',
      body,
    })
  )
}

/**
 * "You have a new message."
 *
 * Carries the sender's first name and nothing else — not the message, not a
 * preview of it, not its length. Two reasons, and the first is the one that
 * decides it:
 *
 *   • An email inbox is a different trust boundary from a signed-in session.
 *     The student consented to talk to this person inside HomeHive; they did
 *     not consent to the conversation being copied into a mail provider's
 *     index, onto a lock screen, or into whatever client their parents' family
 *     plan syncs it to. The portal is where the conversation lives.
 *   • A preview makes the email a substitute for opening the thread, and a
 *     student who reads it in their inbox never marks it read, so the other
 *     side sees nothing happen.
 *
 * It is a notification, which is why it is deliberately plain.
 */
export async function sendRoommateMessage(opts: {
  toEmail: string
  toFirstName: string
  fromFirstName: string
}): Promise<SendResult> {
  const { toEmail, toFirstName, fromFirstName } = opts

  const body = `
    <p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(toFirstName)} — <strong>${esc(fromFirstName)}</strong> has sent you a
      message about living together.
    </p>
    <p style="margin:0 0 14px;font-size:14px;color:#6b7280;line-height:1.6;">
      It is waiting in your member portal. We do not put messages in email —
      your conversation stays between the two of you, in one place.
    </p>
    ${emailButton({ label: 'Read it', url: `${getSiteUrl()}/dashboard/roommates?tab=messages` })}
  `

  return send(
    toEmail,
    `${fromFirstName} sent you a message — HomeHive`,
    emailShell({
      banner: 'New message',
      bannerSubject: `${fromFirstName} is waiting on a reply`,
      tone: 'action',
      body,
    })
  )
}
