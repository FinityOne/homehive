/**
 * The email a landlord gets when their listing clears review.
 *
 * There are two versions of this news and sending the wrong one is a lie the
 * landlord will catch within a minute:
 *
 *   • `live`       — approved and paid: students see it and the leads are theirs.
 *   • `needs_plan` — approved and equally visible, but the inquiries it earns
 *                    arrive with the student's contact details masked.
 *
 * Both versions say the listing is live, because since Dec 2026 both are. The
 * only difference is what happens when a student answers it, and that is the
 * sentence the `needs_plan` version is built around — telling an unpaid
 * landlord their listing is hidden would now be the untrue email, the opposite
 * of the mistake this split originally fixed.
 *
 * `needs_plan` is still the best conversion moment on the platform: the work is
 * done and the listing is already collecting demand, so the ask is "read the
 * inquiry you already have", not "buy something". It carries the real demand
 * numbers because at that moment they are the argument.
 */
import { Resend } from 'resend'
import { getSiteUrl } from '@/lib/siteUrl'
import { logEmail } from '@/lib/emailLog'
import {
  emailShell,
  emailButton,
  emailChecklist,
  emailStatRow,
  esc,
} from '@/lib/emailShell'
import { formatCount, formatFloor, type PlatformStats } from '@/lib/platformStats'
import { PLANS, formatMonthly } from '@/lib/landlordPlans'

export type ListingEmailState = 'live' | 'needs_plan'

export type ListingLiveEmailOpts = {
  to: string
  propertyName: string
  propertySlug: string
  state: ListingEmailState
  /** Real platform demand, for the persuasion block. Omit to skip it. */
  stats?: PlatformStats
}

/**
 * The demand block. Three numbers, each one literally true and checkable.
 *
 * `topListingLeads` is labelled as the best a single listing has done, never as
 * what this landlord should expect — the distinction is the difference between
 * a real number and a false promise, and it is also more persuasive, because a
 * specific verifiable claim survives scepticism that an average does not.
 */
function demandBlock(stats: PlatformStats): string {
  const cells: Array<[string, string]> = []
  if (stats.topListingLeads > 0) cells.push(['Most inquiries one listing has received', formatCount(stats.topListingLeads)])
  if (stats.distinctRenters > 0) cells.push(['ASU & Tempe renters who have inquired', formatFloor(stats.distinctRenters)])
  if (stats.siteVisits > 0)      cells.push(['Listing views on HomeHive', formatFloor(stats.siteVisits)])
  return emailStatRow(cells)
}

export function renderListingLiveEmail(opts: ListingLiveEmailOpts): { subject: string; html: string } {
  const site = getSiteUrl()
  const name = esc(opts.propertyName)
  const portalUrl = `${site}/landlord/listings/${opts.propertySlug}`
  const publicUrl = `${site}/homes/${opts.propertySlug}`
  const stats = opts.stats

  if (opts.state === 'live') {
    return {
      subject: `"${opts.propertyName}" is live on HomeHive 🎉`,
      html: emailShell({
        banner: 'Approved & Live',
        bannerSubject: opts.propertyName,
        tone: 'good',
        body: `
    <p style="font-size:16px;font-weight:700;color:#1a1a1a;margin:0 0 12px;">Your listing is live.</p>
    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 20px;">
      <strong>${name}</strong> is approved and visible to students browsing HomeHive right now.
      Inquiries land straight in your portal — you will get an email for each one.
    </p>
    ${stats ? demandBlock(stats) : ''}
    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 20px;margin-bottom:22px;">
      <div style="font-size:12px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:11px;">Worth doing in the first week</div>
      ${emailChecklist([
        'Add six or more photos — listings with photos get noticeably more inquiries',
        'Set your tour availability so students can book themselves in',
        'Answer the FAQ section — it cuts the back-and-forth before a tour',
      ])}
    </div>
    <div style="margin-bottom:10px;">${emailButton({ label: 'Open your listing', url: portalUrl })}</div>
    <div>${emailButton({ label: 'See the public page', url: publicUrl, secondary: true })}</div>`,
      }),
    }
  }

  // needs_plan — live, but the leads it collects arrive masked.
  const starter = PLANS.starter
  return {
    subject: `"${opts.propertyName}" is live on HomeHive 🎉`,
    html: emailShell({
      banner: 'Live — leads locked',
      bannerSubject: opts.propertyName,
      tone: 'action',
      body: `
    <p style="font-size:16px;font-weight:700;color:#1a1a1a;margin:0 0 12px;">Your listing is live. Posting it cost nothing.</p>
    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 20px;">
      <strong>${name}</strong> is published and students browsing HomeHive can find it,
      save it and inquire on it right now. We will email you every time one does.
      Until a plan is active — from ${esc(formatMonthly(starter.priceCents))} — those emails
      arrive with the student's name, email and phone masked.
    </p>
    ${stats ? demandBlock(stats) : ''}
    <p style="font-size:13.5px;color:#4a4a4a;line-height:1.7;margin:0 0 8px;">
      <strong>HomeHive is ASU and Tempe only.</strong> Every renter on the platform is
      looking for housing near campus, so your listing is not competing for attention
      with the whole metro — it reaches the students who can actually sign.
    </p>
    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 20px;margin:20px 0 22px;">
      <div style="font-size:12px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:11px;">What a plan unlocks</div>
      ${emailChecklist([
        'Every inquiry in full — name, email and phone, no per-lead charges',
        'Tenant screening, background and reference checks',
        'Tours, leases, e-signature and online rent collection',
        'Up to five properties on one account as you grow',
      ])}
    </div>
    <div style="margin-bottom:10px;">${emailButton({ label: 'Unlock my inquiries', url: `${site}/landlord/subscribe` })}</div>
    <div>${emailButton({ label: 'See my live listing', url: publicUrl, secondary: true })}</div>
    <p style="margin:18px 0 0;font-size:12.5px;color:#9b9b9b;line-height:1.6;">
      Month to month, cancel any time. Students never pay to use HomeHive.
    </p>`,
    }),
  }
}

/** Send it, and record it in the email log. Never throws. */
export async function sendListingLiveEmail(opts: ListingLiveEmailOpts): Promise<void> {
  if (!opts.to) return
  if (!process.env.RESEND_API_KEY) {
    console.warn('[listingEmails] RESEND_API_KEY missing — not sending')
    return
  }

  const { subject, html } = renderListingLiveEmail(opts)

  try {
    const resend = new Resend(process.env.RESEND_API_KEY)
    await resend.emails.send({
      from: 'HomeHive <hello@homehive.live>',
      to: opts.to,
      subject,
      html,
    })
    await logEmail(
      '',
      opts.state === 'live' ? 'listing_approved' : 'listing_awaiting_plan',
      subject,
      opts.to,
      { propertySlug: opts.propertySlug, state: opts.state },
    )
  } catch (err) {
    // A listing going live must not fail because an email bounced.
    console.error('[listingEmails] send failed:', err)
  }
}
