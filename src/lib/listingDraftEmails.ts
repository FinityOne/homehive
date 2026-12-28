/**
 * The two emails the public listing form can send, and the rule that decides
 * which: **say exactly what happened to their listing.**
 *
 *   • sendListingPublishedEmail — the normal one since Dec 2026. The listing
 *     is live, the email leads with its link, and the thing left to do is
 *     finish the account with the code that arrives alongside it.
 *   • sendDraftSavedEmail — the fallback, for a submission that could not be
 *     published (an account already at its property ceiling, a deployment with
 *     no service-role key). Its one job is not celebration: it has to say, in
 *     the first line the preview pane shows, that the listing is **saved and
 *     not live**. Somebody who closes the tab believing they have posted their
 *     room will wait a week for messages that were never coming, and that is
 *     the worst outcome this flow can produce.
 *
 * Both hand the draft back by its claim token, which is the recovery path for
 * everyone who starts the form on a phone at a bus stop and finishes it on a
 * laptop — and, on the published one, proof of which listing is theirs.
 */
import { Resend } from 'resend'
import { getSiteUrl } from '@/lib/siteUrl'
import { logEmail } from '@/lib/emailLog'
import { emailShell, emailButton, emailChecklist, esc } from '@/lib/emailShell'
import { PLANS, formatMonthly } from '@/lib/landlordPlans'

const EMAIL_FROM = 'HomeHive <hello@homehive.live>'

export type ListingPublishedEmailOpts = {
  to: string
  firstName: string
  /** The title the listing carries — generated if they did not write one. */
  title: string
  /** `summarizeDraft()` — the poster's own answers, read back to them. */
  summary: string
  /** The live listing's slug. Its presence is what makes this the right email. */
  slug: string
  claimToken: string
  /** True when the address already had an account, which changes the code's job. */
  accountExisted: boolean
}

export function renderListingPublishedEmail(
  opts: ListingPublishedEmailOpts,
): { subject: string; html: string } {
  const site = getSiteUrl()
  const listingUrl = `${site}/homes/${encodeURIComponent(opts.slug)}`
  const name = esc(opts.firstName || 'there')

  // What the code in the other email is for. An address that already had an
  // account is signing in to it; a new one is confirming itself.
  const codeLine = opts.accountExisted
    ? 'A sign-in code is on its way to this address — it opens the portal where you edit the listing, add photos and read your inquiries.'
    : 'A 6-digit code is on its way to this address. Entering it finishes your account, which is where you add photos, edit the listing and read your inquiries.'

  const nextSteps = [
    'Enter the 6-digit code to finish your account',
    'Add photos — listings with photos get the replies',
    'Check the address and the description read the way you want',
  ]

  return {
    // The subject is the news, and it is true: students can see it now. "Live"
    // in the first forty characters, because that is all a phone shows.
    subject: `It's live: ${opts.title}`,
    html: emailShell({
      banner: 'Your listing is live',
      bannerSubject: opts.title,
      tone: 'good',
      body: `
    <p style="margin:0 0 16px;font-size:15px;color:#1a1a1a;line-height:1.6;">
      Hi ${name} — your place is published and <strong>students can find it right now</strong>.
      Posting it cost nothing, and nothing is waiting on a review queue.
    </p>

    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 18px;margin-bottom:22px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#9b9b9b;margin-bottom:6px;">What is live</div>
      <div style="font-size:14px;color:#1a1a1a;font-weight:600;line-height:1.5;">${esc(opts.title)}</div>
      ${opts.summary ? `<div style="font-size:13px;color:#5a5a5a;line-height:1.55;margin-top:4px;">${esc(opts.summary)}</div>` : ''}
    </div>

    <div style="margin-bottom:22px;">${emailButton({ label: 'See your listing →', url: listingUrl })}</div>

    <p style="margin:0 0 16px;font-size:13.5px;color:#5a5a5a;line-height:1.6;">
      ${esc(codeLine)}
    </p>

    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#9b9b9b;margin-bottom:11px;">Worth doing today</div>
    ${emailChecklist(nextSteps, '#8C1D40')}

    <p style="margin:20px 0 0;font-size:13.5px;color:#5a5a5a;line-height:1.6;">
      Keeping it listed is free, for up to three places. A plan from
      ${esc(formatMonthly(PLANS.starter.priceCents))} is what unlocks the students who inquire —
      their name, email and phone — and the rest of the portal. Cancel any time.
    </p>

    <p style="margin:18px 0 0;font-size:12.5px;color:#9b9b9b;line-height:1.6;">
      Did not post this? Reply to this email and we will take it down straight away — nobody
      can sign into the account until the code above is used.
    </p>`,
    }),
  }
}

/**
 * Sends it, and never lets a failed send fail the submission.
 *
 * The listing is already live by the time this runs, so a Resend outage must
 * not read back as a failed post. The screen they are looking at carries the
 * same link.
 */
export async function sendListingPublishedEmail(
  opts: ListingPublishedEmailOpts,
): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.error('[listing-drafts] RESEND_API_KEY is not set — live confirmation not sent')
    return false
  }

  const { subject, html } = renderListingPublishedEmail(opts)

  try {
    const result = await new Resend(key).emails.send({
      from: EMAIL_FROM,
      to: opts.to,
      subject,
      html,
    })
    if (result.error) {
      console.error('[listing-drafts] Resend rejected the live listing email', {
        name: result.error.name,
        message: result.error.message,
      })
      return false
    }
  } catch (err) {
    console.error('[listing-drafts] live listing email threw', err)
    return false
  }

  await logEmail(null, 'listing_published', subject, opts.to, {
    token: opts.claimToken, slug: opts.slug,
  })
  return true
}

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
