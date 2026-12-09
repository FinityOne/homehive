/**
 * One matched listing, as it appears in an email.
 *
 * Its own module for one reason: both emails that show matches — the
 * confirmation in `housingRequestEmails.ts` and the two-day follow-up in
 * `housingRequestFollowups.ts` — must print the *same* card, and the
 * confirmation module constructs a `Resend` client at import time. A renderer
 * this pure should not drag a mail provider (and an API key) into everything
 * that wants to draw a listing, which is also what lets the follow-up policy be
 * proved with no environment at all.
 */
import { esc } from './emailShell'
import { getSiteUrl } from './siteUrl'
import { monthlyCost, type HousingMatch } from './housingMatch'
import type { HousingRequestCriteria } from './housingRequests'

/**
 * The misses are printed here exactly as they are on the page. An email that
 * shows six places and calls all of them matches, when two are $200 over, is
 * the email that stops being opened — and the student finds out anyway the
 * moment they click.
 */
export function renderMatchCard(m: HousingMatch, r: HousingRequestCriteria): string {
  const p = m.property
  const url = `${getSiteUrl()}/homes/${p.slug}`
  const cost = monthlyCost(p, r)
  const photo = p.images?.[0]

  const chips = [
    ...m.reasons.slice(0, 3).map(x => ({ text: x, good: true })),
    ...m.misses.slice(0, 2).map(x => ({ text: x, good: false })),
  ]
    .map(c => (
      `<span style="display:inline-block;background:${c.good ? '#f0fdf4' : '#fffbeb'};` +
      `border:1px solid ${c.good ? '#bbf7d0' : '#fde68a'};color:${c.good ? '#166534' : '#92400e'};` +
      `font-size:11px;font-weight:600;padding:3px 9px;border-radius:20px;margin:0 4px 5px 0;">${esc(c.text)}</span>`
    ))
    .join('')

  return (
    `<a href="${url}" style="display:block;text-decoration:none;border:1px solid #e8e4db;border-radius:11px;overflow:hidden;margin-bottom:12px;">` +
    (photo
      ? `<img src="${esc(photo)}" alt="${esc(p.name)}" width="484" style="display:block;width:100%;height:150px;object-fit:cover;border:0;" />`
      : '') +
    `<div style="padding:14px 16px 13px;background:#fff;">` +
    `<div style="font-size:15px;font-weight:700;color:#1a1a1a;margin-bottom:2px;">${esc(p.name)}</div>` +
    `<div style="font-size:12.5px;color:#9b9b9b;margin-bottom:9px;">` +
    `$${cost.toLocaleString('en-US')}/mo &middot; ${m.commuteMinutes} min to campus` +
    (p.beds ? ` &middot; ${p.beds} bed${p.beds === 1 ? '' : 's'}` : '') +
    `</div>` +
    chips +
    `</div></a>`
  )
}
