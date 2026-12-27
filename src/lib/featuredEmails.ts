/**
 * The email a landlord gets when we feature their listing.
 *
 * This is good news with nothing asked in return, which makes it unusually
 * easy to over-sell. Three rules keep it honest:
 *
 *   • It describes *placement*, not performance. Every claim in it — home page
 *     shelf, hero slider, Featured tag, top of browse — is something the
 *     reader can verify by opening the page in the next ten seconds. There is
 *     no "listings like yours get 3× the views", because nobody measured that
 *     and a number that cannot be checked is the fastest way to lose a
 *     landlord who later checks. (That exact claim used to sit on the
 *     landlord's own availability form. It is gone.)
 *   • The demand figures, when included, come from the same `platformStats`
 *     aggregate the landlord pitch and the listing-live email quote, so two
 *     HomeHive emails can never claim different traffic. Omit `stats` and the
 *     block simply does not render; it is never padded with estimates.
 *   • A landlord with four featured listings gets ONE email listing four
 *     homes, not four emails. That is why this takes an array: the batch
 *     announcement would otherwise be indistinguishable from a mail-merge
 *     accident.
 *
 * Caused by an admin acting on the reader's own property, so the per-toggle
 * send is transactional. The one-off batch announcement still honours
 * `email_opt_outs` and carries an unsubscribe link — see
 * scripts/feature-paid-landlords.mjs.
 */
import { Resend } from 'resend'
import { getSiteUrl } from '@/lib/siteUrl'
import { logEmail } from '@/lib/emailLog'
import { emailShell, emailButton, emailChecklist, emailStatRow, esc } from '@/lib/emailShell'
import { formatCount, formatFloor, type PlatformStats } from '@/lib/platformStats'

/** The opt-out bucket for the batch announcement. */
export const FEATURED_CATEGORY = 'featured_listing'

export type FeaturedProperty = {
  name: string
  slug: string
  price?: number | null
  beds?: number | null
  /** e.g. "Available Aug 15" — see `moveInLabel`. Omitted when unstated. */
  moveInLabel?: string | null
  /** Cover photo. The landlord recognises their own house before they read. */
  heroImage?: string | null
}

export type FeaturedEmailOpts = {
  to: string
  /** The landlord's first name, when we have one. Omit rather than guess. */
  landlordName?: string | null
  /** One or more newly featured listings. Never empty. */
  properties: FeaturedProperty[]
  /** Real platform demand. Omit to skip the block entirely. */
  stats?: PlatformStats
  /** Signed unsubscribe link. Required for the batch announcement. */
  unsubscribeUrl?: string
}

/**
 * Three numbers, each literally true and checkable.
 *
 * `topListingLeads` is labelled as the best a single listing has done, never
 * as what this landlord should now expect. That distinction is the difference
 * between a real number and a promise we would have to keep.
 */
function demandBlock(stats: PlatformStats): string {
  const cells: Array<[string, string]> = []
  if (stats.distinctRenters > 0) cells.push(['ASU & Tempe renters who have inquired', formatFloor(stats.distinctRenters)])
  if (stats.siteVisits > 0) cells.push(['Listing views on HomeHive', formatFloor(stats.siteVisits)])
  if (stats.topListingLeads > 0) cells.push(['Most inquiries one listing has received', formatCount(stats.topListingLeads)])
  return emailStatRow(cells)
}

/** "2 bd · $1,450/mo · Available Aug 15" — only the parts we actually know. */
function factsOf(p: FeaturedProperty): string {
  return [
    p.beds && p.beds > 0 ? `${p.beds} bd` : null,
    p.price && p.price > 0 ? `$${p.price.toLocaleString()}/mo` : null,
    p.moveInLabel || null,
  ].filter(Boolean).join('  ·  ')
}

/** The list a landlord with more than one featured listing reads. */
function propertyList(properties: FeaturedProperty[], site: string): string {
  return properties.map(p => {
    const facts = factsOf(p)
    return (
      `<div style="border-bottom:1px solid #e8e4db;padding:11px 0;">` +
      `<a href="${site}/homes/${encodeURIComponent(p.slug)}" style="font-size:14px;font-weight:700;color:#8C1D40;text-decoration:none;">${esc(p.name)}</a>` +
      (facts ? `<div style="font-size:12.5px;color:#6b6b6b;margin-top:3px;">${esc(facts)}</div>` : '') +
      `</div>`
    )
  }).join('')
}

export function renderFeaturedEmail(opts: FeaturedEmailOpts): { subject: string; html: string } {
  const site = getSiteUrl()
  const list = opts.properties
  const many = list.length > 1
  const first = list[0]
  const greeting = opts.landlordName?.trim()
    ? `Hi ${esc(opts.landlordName.trim())},`
    : 'Hi there,'

  const subject = many
    ? `${list.length} of your listings are now featured on HomeHive ⭐`
    : `"${first.name}" is now featured on HomeHive ⭐`

  // The cover photo only makes sense when the email is about one home. With
  // several, a single photo would misrepresent which one we are showing.
  const hero = !many && first.heroImage ? first.heroImage : null

  const lede = many
    ? `<p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 14px;">
        <strong>${list.length} of your listings</strong> are now featured homes on HomeHive.
        Featured listings are the only listings on our home page — the first page almost
        every student lands on — and yours are in the rotation at the top of it.
      </p>
      <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:4px 20px 14px;margin-bottom:22px;">
        <div style="font-size:12px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin:14px 0 2px;">Now featured</div>
        ${propertyList(list, site)}
      </div>`
    : `<p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 6px;">
        <strong>${esc(first.name)}</strong> is now a featured home on HomeHive. Featured
        listings are the only listings on our home page — the first page almost every
        student lands on — and yours is in the rotation at the top of it.
      </p>
      ${factsOf(first) ? `<div style="font-size:13px;color:#6b6b6b;margin:0 0 20px;">${esc(factsOf(first))}</div>` : '<div style="height:14px;"></div>'}`

  const primaryUrl = many ? `${site}/` : `${site}/homes/${encodeURIComponent(first.slug)}`
  const portalUrl = many ? `${site}/landlord/listings` : `${site}/landlord/listings/${encodeURIComponent(first.slug)}`

  return {
    subject,
    html: emailShell({
      banner: many ? 'Featured listings' : 'Featured listing',
      bannerSubject: many ? `${list.length} of your homes` : first.name,
      tone: 'good',
      ...(hero ? { hero, heroAlt: `${first.name} — student housing near ASU in Tempe, AZ` } : {}),
      body: `
    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 14px;">${greeting}</p>
    <p style="font-size:16px;font-weight:700;color:#1a1a1a;margin:0 0 12px;">We have featured ${many ? 'your listings' : 'your listing'}.</p>
    ${lede}
    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 20px;margin-bottom:22px;">
      <div style="font-size:12px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:11px;">Where students now see ${many ? 'them' : 'it'}</div>
      ${emailChecklist([
        'On the HomeHive home page — only featured homes appear there',
        'In the slider across the top of the home page, full width, with your photos',
        'At the top of the browse results at /homes, ahead of unfeatured listings',
        'Tagged <strong>Featured</strong> on every card, everywhere ' + (many ? 'they appear' : 'it appears'),
      ])}
    </div>
    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 20px;">
      That is more of the platform's attention pointed at your ${many ? 'homes' : 'home'}: students
      searching for housing near campus see ${many ? 'them' : 'it'} before they see anything else.
      Nothing changes on your side and there is nothing to pay — inquiries arrive in your
      portal exactly as they do now.
    </p>
    ${opts.stats ? demandBlock(opts.stats) : ''}
    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 20px;margin-bottom:22px;">
      <div style="font-size:12px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:11px;">Worth ten minutes while you are up there</div>
      ${emailChecklist([
        'Check your cover photo — it is the one students see in the slider',
        'Confirm your move-in date: the home page orders featured homes by soonest move-in',
        'Answer your listing FAQ so students can decide without emailing you',
      ], '#8C1D40')}
    </div>
    <div style="margin-bottom:10px;">${emailButton({ label: many ? 'See the home page' : 'See it on HomeHive', url: primaryUrl })}</div>
    <div>${emailButton({ label: many ? 'Open your listings' : 'Open your listing', url: portalUrl, secondary: true })}</div>
    <p style="margin:18px 0 0;font-size:12.5px;color:#9b9b9b;line-height:1.6;">
      Featured placement is editorial and we rotate it. If you would rather not be
      featured, reply to this email and we will take it off.${opts.unsubscribeUrl
        ? ` <a href="${opts.unsubscribeUrl}" style="color:#9b9b9b;">Unsubscribe from featured-listing news</a>.`
        : ''}
    </p>`,
    }),
  }
}

/**
 * Send it, and record it in the email log. Never throws.
 *
 * Featuring a listing must not fail because a mailbox bounced — the placement
 * is the product, the email is the courtesy. Returns whether it actually went,
 * so a batch run can report a real count rather than assuming its own success.
 */
export async function sendFeaturedEmail(opts: FeaturedEmailOpts): Promise<boolean> {
  if (!opts.to || opts.properties.length === 0) return false
  if (!process.env.RESEND_API_KEY) {
    console.warn('[featuredEmails] RESEND_API_KEY missing — not sending')
    return false
  }

  const { subject, html } = renderFeaturedEmail(opts)

  try {
    const resend = new Resend(process.env.RESEND_API_KEY)
    await resend.emails.send({
      from: 'HomeHive <hello@homehive.live>',
      to: opts.to,
      subject,
      html,
    })
    // One log row per listing announced: the dedup check in
    // `featuredAnnounce.alreadyAnnounced` is keyed on a slug, and a batch
    // email that logged only its first listing would let every other home in
    // it be announced a second time.
    for (const p of opts.properties) {
      await logEmail('', 'listing_featured', subject, opts.to, {
        propertySlug: p.slug,
        batch: opts.properties.length > 1 ? opts.properties.length : undefined,
      })
    }
    return true
  } catch (err) {
    console.error('[featuredEmails] send failed:', err)
    return false
  }
}
