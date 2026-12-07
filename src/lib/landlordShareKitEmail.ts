/**
 * The share kit: the email that lets a landlord extend their own reach.
 *
 * The premise is simple arithmetic. One admin can post into a handful of ASU
 * groups a week. A landlord knows their own building's neighbours, the student
 * who is moving out and their friends, the department they work in, the group
 * chat of the tenants they had last year. They have reach we do not, they have
 * more to gain from using it than we do, and the only thing stopping them is
 * that nobody has handed them a link and the words to put around it.
 *
 * So the kit is not an announcement. It is working material: their listing's
 * short link (the same `/g/<code>` a printed flyer resolves through, so the
 * traffic it earns shows up attributed), the text to paste into a group or a
 * message, and what each listing has actually done so far.
 *
 * ── What this is NOT ─────────────────────────────────────────────────────────
 *
 * It is not transactional mail. A landlord who does not want it must never get
 * it again, so it answers to the same opt-out infrastructure the activation
 * nudges own (`email_opt_outs` plus a signed one-click unsubscribe), under its
 * own category so stopping this does not stop anything about their tenancy.
 * The caller checks the opt-out list before building anything here.
 *
 * It also quotes no figure this platform cannot source. Views and leads come
 * from the tables; there is no "listings with photos get X% more enquiries",
 * because nothing in this repository could back that up.
 */
import { emailShell, emailButton, esc } from './emailShell'
import { unsubscribeUrl } from './unsubscribeToken'

/** The opt-out category. Must be in the `ALLOWED` set in /api/email/unsubscribe. */
export const SHARE_KIT_CATEGORY = 'landlord_share_kit'

export type ShareKitListing = {
  name: string
  /** The `/g/<code>` short link — short enough to read aloud or print. */
  shortUrl: string
  /** Already-true fragments from the listing row: rent, distance, size. */
  facts: string[]
  /** Tracked visits in the window. */
  views: number
  leads: number
}

export type ShareKitArgs = {
  landlordName: string | null
  landlordEmail: string
  listings: ShareKitListing[]
  /** Paste-ready copy for the first listing, built by `distributionKits`. */
  copyBlock: string
  siteUrl: string
  /** How many days the view and lead counts cover. */
  windowDays: number
}

export function shareKitSubject(args: Pick<ShareKitArgs, 'listings'>): string {
  const first = args.listings[0]
  if (!first) return 'Your HomeHive share kit'
  return args.listings.length === 1
    ? `Share ${first.name} — your link and the words to go with it`
    : `Share your ${args.listings.length} listings — links and copy inside`
}

/**
 * The plain-text half.
 *
 * Worth writing properly rather than stripping tags: this is the version a
 * landlord forwards from a phone, and it is the one whose links get copied into
 * a group chat. The short links are the point of the email, so they appear on
 * their own lines where a mail client will linkify them.
 */
export function shareKitText(args: ShareKitArgs): string {
  const lines: string[] = []
  lines.push(`Hi${args.landlordName ? ` ${args.landlordName.split(' ')[0]}` : ''},`)
  lines.push('')
  lines.push(
    args.listings.length === 1
      ? 'Here is a short link to your listing, and some text you can paste wherever students are looking.'
      : 'Here are short links to your listings, and some text you can paste wherever students are looking.',
  )
  lines.push('')
  for (const l of args.listings) {
    lines.push(l.name)
    if (l.facts.length) lines.push(`  ${l.facts.join(' · ')}`)
    lines.push(`  ${l.shortUrl}`)
    lines.push(`  ${l.views} tracked visit${l.views === 1 ? '' : 's'} and ${l.leads} enquir${l.leads === 1 ? 'y' : 'ies'} in the last ${args.windowDays} days`)
    lines.push('')
  }
  lines.push('Paste-ready:')
  lines.push('')
  lines.push(args.copyBlock)
  lines.push('')
  lines.push('Anywhere those links get posted, the visits show up in your listing stats — so you can see which group or chat actually worked.')
  lines.push('')
  lines.push('HomeHive · hello@homehive.live')
  lines.push(`Stop receiving these: ${unsubscribeUrl(args.siteUrl, args.landlordEmail, SHARE_KIT_CATEGORY)}`)
  return lines.join('\n')
}

export function shareKitHtml(args: ShareKitArgs): string {
  const unsub = unsubscribeUrl(args.siteUrl, args.landlordEmail, SHARE_KIT_CATEGORY)

  const listingCards = args.listings.map(l => `
    <div style="border:1px solid #e8e4db;border-radius:11px;padding:16px 18px;margin-bottom:12px;">
      <div style="font-size:15px;font-weight:700;color:#1a1a1a;margin-bottom:4px;">${esc(l.name)}</div>
      ${l.facts.length
        ? `<div style="font-size:12.5px;color:#6b6b6b;margin-bottom:10px;">${esc(l.facts.join(' · '))}</div>`
        : ''}
      <div style="font-family:ui-monospace,Menlo,monospace;font-size:14px;font-weight:700;margin-bottom:10px;">
        <a href="${l.shortUrl}" style="color:#8C1D40;text-decoration:none;">${esc(l.shortUrl)}</a>
      </div>
      <div style="font-size:11.5px;color:#9b9b9b;">
        ${l.views} tracked visit${l.views === 1 ? '' : 's'} &middot;
        ${l.leads} enquir${l.leads === 1 ? 'y' : 'ies'} &middot; last ${args.windowDays} days
      </div>
    </div>`).join('')

  const body = `
    <p style="margin:0 0 16px;font-size:14.5px;line-height:1.65;color:#3a3a3a;">
      Hi${args.landlordName ? ` ${esc(args.landlordName.split(' ')[0])}` : ''} — the single biggest thing that moves a
      student housing listing is being seen by the right few hundred people, and you reach people we cannot:
      your building's neighbours, last year's tenants, your department, the group chat.
    </p>
    <p style="margin:0 0 20px;font-size:14.5px;line-height:1.65;color:#3a3a3a;">
      So here ${args.listings.length === 1 ? 'is a short link to your listing' : 'are short links to your listings'},
      and text you can paste as-is. Visits through these links show up in your listing stats, so you can
      tell which group or chat actually worked.
    </p>

    ${listingCards}

    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#9b9b9b;margin:22px 0 8px;">
      Paste this anywhere
    </div>
    <div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:14px 16px;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;line-height:1.6;color:#1a1a1a;white-space:pre-wrap;margin-bottom:22px;">${esc(args.copyBlock)}</div>

    <div style="text-align:center;margin:0 0 6px;">
      ${emailButton({ label: 'Open your listings', url: `${args.siteUrl}/landlord/listings` })}
    </div>

    <div style="border-top:1px solid #e8e4db;margin-top:22px;padding-top:14px;font-size:11.5px;color:#9b9b9b;line-height:1.6;">
      You are getting this because you have a listing on HomeHive.
      <a href="${unsub}" style="color:#9b9b9b;text-decoration:underline;">Stop receiving share kits</a> —
      this never affects rent, lease or maintenance email.
    </div>`

  // The unsubscribe sits inside the card rather than being spliced into the
  // shell's markup afterwards: the shell is shared, and a footer injected by
  // string-replacing its closing tags would break silently the first time
  // somebody reformats it.
  return emailShell({
    banner: 'Your share kit',
    bannerSubject: args.listings.length === 1
      ? args.listings[0].name
      : `${args.listings.length} listings`,
    tone: 'good',
    body,
  })
}
