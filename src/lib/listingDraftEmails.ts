/**
 * The email somebody gets the moment they finish the public listing form.
 *
 * It has one job, and it is not celebration: it has to say, in the first line
 * the preview pane shows, that the listing is **saved and not live**. The form
 * ends on a payment screen, and a person who closes that tab believing they
 * have posted their room will wait a week for messages that were never coming.
 * That is the single worst outcome this flow can produce, and the subject line
 * is the only part of it we can be sure they read.
 *
 * Second job: hand the draft back. The link carries the claim token, which is
 * the only way an anonymous draft reaches the account they make later — so this
 * email is also the recovery path for everyone who starts the form on a phone
 * at a bus stop and finishes it on a laptop.
 */
import { Resend } from 'resend'
import { getSiteUrl } from '@/lib/siteUrl'
import { logEmail } from '@/lib/emailLog'
import { emailShell, emailButton, emailChecklist, esc } from '@/lib/emailShell'
import { PLANS, formatMonthly } from '@/lib/landlordPlans'

const EMAIL_FROM = 'HomeHive <hello@homehive.live>'

export type DraftSavedEmailOpts = {
  to: string
  firstName: string
  /** The title the listing will carry — generated if they did not write one. */
  title: string
  /** `summarizeDraft()` — the poster's own answers, read back to them. */
  summary: string
  claimToken: string
  /** True for a sublease or a lease handoff, which changes what to do next. */
  isTenantPost: boolean
}

export function renderDraftSavedEmail(opts: DraftSavedEmailOpts): { subject: string; html: string } {
  const site = getSiteUrl()
  const finishUrl = `${site}/list-your-place?draft=${encodeURIComponent(opts.claimToken)}`
  const name = esc(opts.firstName || 'there')

  const nextSteps = [
    'Create your account — email, a 6-digit code, no password',
    'Pick a plan so students can actually see it',
    'Add photos (listings with photos get the replies)',
  ]
  if (opts.isTenantPost) {
    nextSteps.push('Check your lease allows it, or ask your property manager')
  }

  return {
    // The subject is the warning. "Saved" and "not live yet" in the first
    // forty characters, because that is all a phone shows.
    subject: `Saved, not live yet: ${opts.title}`,
    html: emailShell({
      banner: 'Draft saved — not published',
      bannerSubject: opts.title,
      tone: 'action',
      body: `
    <p style="margin:0 0 16px;font-size:15px;color:#1a1a1a;line-height:1.6;">
      Hi ${name} — we have your listing written down. <strong>Students cannot see it yet.</strong>
      Nothing goes live until you finish the last two steps, and we will never publish it for you.
    </p>

    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 18px;margin-bottom:22px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#9b9b9b;margin-bottom:6px;">What you told us</div>
      <div style="font-size:14px;color:#1a1a1a;font-weight:600;line-height:1.5;">${esc(opts.title)}</div>
      ${opts.summary ? `<div style="font-size:13px;color:#5a5a5a;line-height:1.55;margin-top:4px;">${esc(opts.summary)}</div>` : ''}
    </div>

    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#9b9b9b;margin-bottom:11px;">To publish it</div>
    ${emailChecklist(nextSteps, '#8C1D40')}

    <p style="margin:20px 0 20px;font-size:13.5px;color:#5a5a5a;line-height:1.6;">
      Plans start at ${esc(formatMonthly(PLANS.starter.priceCents))} and you can cancel any time.
      Your draft keeps for 60 days — this link picks it back up wherever you left it.
    </p>

    <div style="margin-bottom:8px;">${emailButton({ label: 'Finish and publish →', url: finishUrl })}</div>

    <p style="margin:18px 0 0;font-size:12.5px;color:#9b9b9b;line-height:1.6;">
      Did not write this? Ignore this email and nothing happens — the draft expires on its own.
    </p>`,
    }),
  }
}

/**
 * Sends it, and never lets a failed send fail the submission.
 *
 * The draft row is already written by the time this runs. A person who filled
 * in nine screens and then saw an error because Resend was having a minute
 * would re-fill the form and we would hold two copies of their room — so a
 * failure here is logged loudly and swallowed. The publish screen they are
 * looking at carries the same link, so the email is the backup, not the path.
 */
export async function sendDraftSavedEmail(opts: DraftSavedEmailOpts): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.error('[listing-drafts] RESEND_API_KEY is not set — draft confirmation not sent')
    return false
  }

  const { subject, html } = renderDraftSavedEmail(opts)

  try {
    const result = await new Resend(key).emails.send({
      from: EMAIL_FROM,
      to: opts.to,
      subject,
      html,
    })
    // The Resend SDK resolves with `{ error }` rather than throwing, so an
    // unchecked call reports success while the email is dropped.
    if (result.error) {
      console.error('[listing-drafts] Resend rejected the draft email', {
        name: result.error.name,
        message: result.error.message,
      })
      return false
    }
  } catch (err) {
    console.error('[listing-drafts] draft confirmation email threw', err)
    return false
  }

  await logEmail(null, 'listing_draft_saved', subject, opts.to, { token: opts.claimToken })
  return true
}
