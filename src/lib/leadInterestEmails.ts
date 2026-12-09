/**
 * "Someone wants your place" — the email an unpaid landlord gets.
 *
 * This is the pivot of the free tier. Building a listing is free and it is
 * published to students immediately, so a landlord with no plan can and will
 * collect real inquiries. This email is how they find out, and it is the only
 * place the platform asks them for money with something concrete in hand.
 *
 * So it tells the truth and withholds the contact details:
 *   • The facts are real. A real student, on a real date, about their home.
 *     Nothing here is fabricated — if we invent a lead to sell a plan the
 *     first thing they do after paying is discover it, and that is the end.
 *   • The identifying fields are MASKED, not omitted. A row reading
 *     "j•••@asu.edu" says there is an actual address behind it in a way a
 *     missing row cannot. The mask keeps the shape: domain, area code, first
 *     initial — enough to believe, not enough to contact.
 *   • One action: start a plan, open the lead. Nothing else competes with it.
 *
 * The paid version of this notification is the full-detail email in
 * src/app/api/leads/route.ts. The branch between them is the landlord's plan.
 */

import { Resend } from 'resend'
import { emailShell, emailButton, esc } from '@/lib/emailShell'
import { formatCount, type PlatformStats } from '@/lib/platformStats'

export type LeadTeaserOpts = {
  /** Landlord's address. */
  to: string
  /** Landlord's first name, when we know it. */
  landlordFirstName?: string
  propertyName: string
  propertyAddress?: string
  /** First image of the listing. They recognise the photo before the name. */
  heroImage?: string
  /** The student's details — masked here, never sent in full. */
  leadFirstName?: string
  leadEmail?: string
  leadPhone?: string
  /** Their stated move-in, as submitted (`YYYY-MM-DD` or free text). */
  moveInDate?: string
  /**
   * How many inquiries on this landlord's listings are still locked, including
   * this one. Always ≥ 1 when this email is sending, so the plural is safe.
   */
  waitingLeads: number
  /** Absolute URL of the page that takes payment. */
  subscribeUrl: string
  /** Absolute URL of the public listing, so they can see what students see. */
  listingUrl?: string
  /** Platform-wide figures for the "why this keeps happening" line. */
  stats?: PlatformStats
}

/**
 * Mask a name to its first initial: `Jordan` → `J•••••`.
 *
 * Length is preserved loosely (capped) so a long name does not leak its
 * length as a guessing aid while still looking like a name rather than a
 * placeholder.
 */
export function maskName(name?: string): string {
  const n = (name ?? '').trim()
  if (!n) return '•••••'
  return `${n[0].toUpperCase()}${'•'.repeat(Math.min(Math.max(n.length - 1, 3), 6))}`
}

/**
 * Mask an email but keep its domain: `jordan@asu.edu` → `j•••••@asu.edu`.
 *
 * The domain is the persuasive half — `asu.edu` means a student, `gmail.com`
 * means maybe a parent — and it identifies nobody on its own.
 */
export function maskEmail(email?: string): string {
  const e = (email ?? '').trim()
  const at = e.indexOf('@')
  if (at < 1) return '•••••@•••••'
  const local = e.slice(0, at)
  const domain = e.slice(at + 1)
  return `${local[0]}${'•'.repeat(Math.min(Math.max(local.length - 1, 3), 6))}@${domain}`
}

/**
 * Mask a phone to its area code: `(480) 555-1234` → `(480) •••-••••`.
 *
 * An unknown or short number renders fully blank rather than guessing at a
 * format — a wrong-looking number reads as fake data.
 */
export function maskPhone(phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length < 10) return '•••-•••-••••'
  const area = digits.slice(digits.length - 10, digits.length - 7)
  return `(${area}) •••-••••`
}

/**
 * Their move-in, softened to the month: `2027-08-14` → `August 2027`.
 *
 * The month is the part that decides whether the landlord cares. The exact day
 * is detail they get when they pay, and a date we cannot parse is returned
 * untouched rather than dropped — a student's own words beat a blank.
 */
export function maskMoveIn(date?: string): string {
  const d = (date ?? '').trim()
  if (!d) return 'Not stated'
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(d)
  if (!m) return d
  const month = new Date(Number(m[1]), Number(m[2]) - 1, 1)
    .toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
  return `${month} ${m[1]}`
}

/** A masked row in the lead table: label, value, and whether it is withheld. */
function row(label: string, value: string, locked: boolean): string {
  const style = locked
    ? 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#9b9b9b;letter-spacing:0.5px;'
    : 'font-weight:600;color:#1a1a1a;'
  return (
    `<tr>` +
    `<td style="padding:9px 0;color:#6b6b6b;width:112px;border-bottom:1px solid #f4f1eb;font-size:13.5px;">${esc(label)}</td>` +
    `<td style="padding:9px 0;border-bottom:1px solid #f4f1eb;font-size:13.5px;${style}">${esc(value)}` +
    (locked ? ` <span style="font-size:11px;color:#c0bbb0;">&#128274;</span>` : '') +
    `</td></tr>`
  )
}

export function renderLeadTeaserEmail(opts: LeadTeaserOpts): { subject: string; html: string } {
  const who = opts.landlordFirstName ? `${opts.landlordFirstName}, ` : ''
  const subject = `${who}someone wants ${opts.propertyName}`

  const n = opts.waitingLeads
  const plural = n === 1 ? 'inquiry' : 'inquiries'

  const table =
    `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:6px;">` +
    row('Name', maskName(opts.leadFirstName), true) +
    row('Email', maskEmail(opts.leadEmail), true) +
    row('Phone', maskPhone(opts.leadPhone), true) +
    row('Move-in', maskMoveIn(opts.moveInDate), false) +
    row('Asked about', opts.propertyName, false) +
    `</table>`

  // The platform line is only as good as the number behind it, so it is
  // dropped entirely rather than rounded up when we have nothing to say.
  const reach = opts.stats && opts.stats.distinctRenters > 0
    ? `<p style="margin:0 0 20px;font-size:13.5px;color:#6b6b6b;line-height:1.65;">` +
      `${esc(formatCount(opts.stats.distinctRenters))} students have inquired through HomeHive for ` +
      `housing near ASU. Your listing is in front of them right now — this is what that looks like.</p>`
    : ''

  const body =
    `<p style="margin:0 0 10px;font-size:19px;font-weight:700;color:#1a1a1a;line-height:1.35;">` +
    `A student just asked about ${esc(opts.propertyName)}.</p>` +

    `<p style="margin:0 0 20px;font-size:14.5px;color:#4a4a4a;line-height:1.7;">` +
    `They filled in their name, email, phone and move-in date on your listing. ` +
    `We have it saved. Start a plan and the blanks below fill in — here and in ` +
    `your portal — and nothing is deleted while you decide.</p>` +

    table +

    `<p style="margin:10px 0 22px;font-size:12.5px;color:#9b9b9b;line-height:1.6;">` +
    `&#128274; Hidden until you have a plan. We never share a student&#39;s details with anyone else.</p>` +

    `<div style="margin-bottom:20px;">${emailButton({
      label: n === 1 ? 'Unlock this lead' : `Unlock all ${n} leads`,
      url: opts.subscribeUrl,
    })}</div>` +

    (n > 1
      ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:13.5px;color:#92400e;line-height:1.6;">` +
        `<strong>${n} ${plural} waiting.</strong> Every one of them is also messaging other landlords. ` +
        `The first reply usually gets the tour.</div>`
      : '') +

    reach +

    (opts.listingUrl
      ? `<p style="margin:0;font-size:13px;color:#6b6b6b;line-height:1.6;">` +
        `See your listing the way students see it: ` +
        `<a href="${opts.listingUrl}" style="color:#8C1D40;font-weight:600;">${esc(opts.propertyName)}</a></p>`
      : '')

  return {
    subject,
    html: emailShell({
      banner: n === 1 ? 'New inquiry — locked' : `${n} inquiries — locked`,
      bannerSubject: opts.propertyAddress
        ? `${opts.propertyName} · ${opts.propertyAddress}`
        : opts.propertyName,
      tone: 'action',
      hero: opts.heroImage,
      heroAlt: opts.propertyName,
      body,
    }),
  }
}

/**
 * Send it. Never throws: a lead that was saved must not be reported as failed
 * because an email bounced, and the caller is in the middle of a student's
 * form submission.
 */
export async function sendLeadTeaserEmail(
  opts: LeadTeaserOpts
): Promise<{ sent: boolean; subject: string }> {
  const { subject, html } = renderLeadTeaserEmail(opts)
  try {
    const resend = new Resend(process.env.RESEND_API_KEY!)
    await resend.emails.send({
      from: 'HomeHive <hello@homehive.live>',
      to: opts.to,
      subject,
      html,
    })
    return { sent: true, subject }
  } catch (err) {
    console.error('[leadInterest] teaser send failed:', err)
    return { sent: false, subject }
  }
}
