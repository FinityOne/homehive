/**
 * The two emails a listing conversation sends: one to the landlord when a
 * renter writes, one to the renter when the landlord replies.
 *
 * ── NEITHER CARRIES THE MESSAGE ──────────────────────────────────────────────
 * Same rule as `sendRoommateMessage`, and here it does a second job as well.
 *
 * The first reason is the one that applies to every message in this product: an
 * inbox is a different trust boundary from a signed-in session. The two people
 * agreed to talk to each other on HomeHive; they did not agree to the
 * conversation being copied into a mail provider's index and onto a lock
 * screen. A notification says somebody wrote; the thread is where it is read.
 *
 * The second is specific to the landlord's side. Reading who inquired is the
 * paid product — `owner_plan_active` gates it, and the inbox masks a locked
 * thread (see `maskThread`). An email that quoted the message would hand a
 * landlord with no plan the exact thing the mask withholds, from outside the
 * system that does the masking. So the body never goes in the email, and the
 * paywall cannot be walked around by reading your own notifications.
 *
 * It also means these two templates are identical for a paying and a free
 * landlord, which is one fewer thing to get wrong than the two-template split
 * `leadInterestEmails.ts` has to maintain for leads.
 */

import { Resend } from 'resend'
import { emailShell, emailButton, esc } from './emailShell'
import { getSiteUrl } from './siteUrl'

const resend = new Resend(process.env.RESEND_API_KEY)
const FROM = 'HomeHive <hello@homehive.live>'

type SendResult = { sent: boolean; error?: string }

async function send(to: string, subject: string, html: string): Promise<SendResult> {
  if (!process.env.RESEND_API_KEY) {
    console.error('[listingMessageEmails] RESEND_API_KEY is not set — nothing was sent.')
    return { sent: false, error: 'not_configured' }
  }
  try {
    // The Resend SDK resolves with `{ error }` rather than throwing, so an
    // unchecked call reports success while nobody hears anything.
    const result = await resend.emails.send({
      from: FROM, to, replyTo: 'hello@homehive.live', subject, html,
    })
    if (result.error) {
      console.error('[listingMessageEmails] Resend rejected the send', result.error.message)
      return { sent: false, error: result.error.message }
    }
    return { sent: true }
  } catch (err) {
    console.error('[listingMessageEmails] Resend threw', err)
    return { sent: false, error: 'threw' }
  }
}

/**
 * "Someone messaged you about <listing>." — to the landlord.
 *
 * `isFirst` changes one line and nothing else. A first message is a new inquiry
 * and worth saying so; the fifth in a back-and-forth is a reply, and calling
 * that "a new inquiry" would overcount the thing a landlord is counting.
 */
export async function sendLandlordMessageNotice(opts: {
  toEmail: string
  toFirstName: string
  propertyName: string
  isFirst: boolean
}): Promise<SendResult> {
  const { toEmail, toFirstName, propertyName, isFirst } = opts
  const greeting = toFirstName ? `Hi ${esc(toFirstName)} — ` : ''

  const body = `
    <p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.6;">
      ${greeting}${isFirst
        ? `a student has messaged you about <strong>${esc(propertyName)}</strong>.`
        : `you have a new reply about <strong>${esc(propertyName)}</strong>.`}
    </p>
    <p style="margin:0 0 14px;font-size:14px;color:#6b7280;line-height:1.6;">
      It is in your messages. We do not put the message in email — the
      conversation stays in one place, where you can reply to it.
    </p>
    ${isFirst ? `
      <p style="margin:0 0 14px;font-size:14px;color:#374151;line-height:1.6;">
        Students who get an answer the same day are the ones who book a viewing.
        A one-line reply is usually enough to start it.
      </p>` : ''}
    ${emailButton({ label: 'Read and reply', url: `${getSiteUrl()}/landlord/messages` })}
  `

  return send(
    toEmail,
    isFirst
      ? `New message about ${propertyName} — HomeHive`
      : `New reply about ${propertyName} — HomeHive`,
    emailShell({
      banner: isFirst ? 'New message' : 'New reply',
      bannerSubject: propertyName,
      tone: 'action',
      body,
    })
  )
}

/**
 * "<Landlord> replied." — to the renter.
 *
 * Links into the member portal rather than back to the listing: the reply is
 * the thing they want, and the listing is one tap from the thread anyway.
 */
export async function sendRenterReplyNotice(opts: {
  toEmail: string
  toFirstName: string | null
  fromName: string
  propertyName: string
}): Promise<SendResult> {
  const { toEmail, toFirstName, fromName, propertyName } = opts
  const greeting = toFirstName ? `Hi ${esc(toFirstName)} — ` : ''

  const body = `
    <p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.6;">
      ${greeting}<strong>${esc(fromName)}</strong> has replied about
      <strong>${esc(propertyName)}</strong>.
    </p>
    <p style="margin:0 0 14px;font-size:14px;color:#6b7280;line-height:1.6;">
      It is waiting in your member portal. Sign in with this email address and
      the conversation will be there — we do not put messages in email.
    </p>
    ${emailButton({ label: 'Read the reply', url: `${getSiteUrl()}/dashboard/messages` })}
  `

  return send(
    toEmail,
    `${fromName} replied about ${propertyName} — HomeHive`,
    emailShell({
      banner: 'New reply',
      bannerSubject: propertyName,
      tone: 'action',
      body,
    })
  )
}

/**
 * "Your message was sent." — to the renter, on their first message only.
 *
 * It exists because the first message can be sent without an account, which
 * leaves the sender with no page to come back to and no proof it happened. This
 * is the receipt, and it names the address the conversation is keyed on so they
 * know which one to sign in with.
 */
export async function sendRenterMessageReceipt(opts: {
  toEmail: string
  toFirstName: string | null
  propertyName: string
  propertySlug: string
}): Promise<SendResult> {
  const { toEmail, toFirstName, propertyName, propertySlug } = opts
  const greeting = toFirstName ? `Hi ${esc(toFirstName)} — ` : ''

  const body = `
    <p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.6;">
      ${greeting}your message about <strong>${esc(propertyName)}</strong> has been sent.
    </p>
    <p style="margin:0 0 14px;font-size:14px;color:#6b7280;line-height:1.6;">
      We will email you as soon as there is a reply. To read it and answer, sign
      in with <strong>${esc(toEmail)}</strong> — this address is how your
      conversation is found, so use the same one.
    </p>
    ${emailButton({ label: 'Set up my account', url: `${getSiteUrl()}/login?next=${encodeURIComponent('/dashboard/messages')}` })}
    <p style="margin:18px 0 0;font-size:13px;color:#6b7280;line-height:1.6;">
      Still looking? <a href="${getSiteUrl()}/homes/${esc(propertySlug)}" style="color:#8C1D40;font-weight:600;">See the listing again</a>
      or <a href="${getSiteUrl()}/homes" style="color:#8C1D40;font-weight:600;">browse other places</a>.
    </p>
  `

  return send(
    toEmail,
    `Your message about ${propertyName} — HomeHive`,
    emailShell({
      banner: 'Message sent',
      bannerSubject: propertyName,
      tone: 'good',
      body,
    })
  )
}
