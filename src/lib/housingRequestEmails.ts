/**
 * The two emails a housing request sends.
 *
 *   • To the student — their request, read back to them, with the matches we
 *     found attached. This is the email that makes the form feel like it went
 *     somewhere, and it is also the student's only copy of what they asked
 *     for, so it recaps the answers rather than just saying "received".
 *   • To us — a new person wanting housing, with everything needed to act on
 *     it in the body so nobody has to open the console to triage.
 *
 * Both are best-effort: a failed send must never fail the submission. The row
 * is already stored by the time these run, and a student who filled in a long
 * form should not see an error because Resend was slow.
 */

import { Resend } from 'resend'
import { emailShell, emailButton, esc } from './emailShell'
import { getSiteUrl } from './siteUrl'
import { notifyAdmin } from './notifyAdmin'
import type { HousingMatch } from './housingMatch'
import { monthlyCost } from './housingMatch'
import {
  type HousingRequestCriteria,
  type PreferredContact,
  REQUEST_TYPE_LABEL,
  SPACE_TYPE_LABEL,
  LEASE_LENGTH_LABEL,
  COMMUTE_MODE_LABEL,
  CONTACT_LABEL,
  formatBudget,
  formatRequestDate,
  summarizeRequest,
} from './housingRequests'

const resend = new Resend(process.env.RESEND_API_KEY!)

export type RequesterContact = {
  first_name: string
  last_name?: string | null
  email: string
  phone?: string | null
  preferred_contact?: PreferredContact | null
  school?: string | null
  student_year?: string | null
  notes?: string | null
}

// ── THE RECAP TABLE ──────────────────────────────────────────────────────────

/**
 * The answers, read back. Only rows the student actually filled in: a table
 * half full of em dashes reads as a form that did not work.
 */
function recapRows(r: HousingRequestCriteria): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['Looking for', REQUEST_TYPE_LABEL[r.request_type]],
  ]

  if (r.space_type && r.space_type !== 'any') rows.push(['Space', SPACE_TYPE_LABEL[r.space_type]])

  const budget = formatBudget(r.budget_min, r.budget_max)
  if (budget !== '—') {
    rows.push([
      'Budget',
      `${budget}/mo${r.budget_includes_utilities ? ' (utilities included)' : ''}`,
    ])
  }

  if (r.move_in_from) {
    rows.push(['Move in', `${formatRequestDate(r.move_in_from)}${r.move_in_flexible ? ' · flexible' : ''}`])
  }
  if (r.move_out_by) rows.push(['Move out by', formatRequestDate(r.move_out_by)])
  if (r.lease_length) rows.push(['Lease length', LEASE_LENGTH_LABEL[r.lease_length]])

  if (r.max_commute_minutes && r.commute_mode) {
    rows.push([
      'Distance',
      `Within ${r.max_commute_minutes} min of campus by ${COMMUTE_MODE_LABEL[r.commute_mode].toLowerCase()}`,
    ])
  }
  if (r.areas.length) rows.push(['Areas', r.areas.join(', ')])
  if (r.occupants > 1) rows.push(['People', String(r.occupants)])
  if (r.has_pets) rows.push(['Pets', 'Yes'])
  if (r.must_haves.length) rows.push(['Must-haves', r.must_haves.join(', ')])

  return rows
}

function recapTable(rows: Array<[string, string]>): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13.5px;margin-bottom:6px;">` +
    rows.map(([label, value]) => (
      `<tr>` +
      `<td style="padding:9px 0;color:#9b9b9b;border-bottom:1px solid #f2f0ea;width:118px;vertical-align:top;">${esc(label)}</td>` +
      `<td style="padding:9px 0;color:#1a1a1a;font-weight:500;border-bottom:1px solid #f2f0ea;">${esc(value)}</td>` +
      `</tr>`
    )).join('') +
    `</table>`
  )
}

// ── THE MATCH CARDS ──────────────────────────────────────────────────────────

/**
 * One listing in the email.
 *
 * The misses are printed here exactly as they are on the page. An email that
 * shows six places and calls all of them matches, when two are $200 over, is
 * the email that stops being opened — and the student finds out anyway the
 * moment they click.
 */
function matchCard(m: HousingMatch, r: HousingRequestCriteria): string {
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

// ── THE STUDENT'S EMAIL ──────────────────────────────────────────────────────

export type ConfirmationInput = {
  requestId: string
  contact: RequesterContact
  criteria: HousingRequestCriteria
  matches: HousingMatch[]
  /** Set when there are no matches — decides what the email offers instead. */
  emptyReason: 'no_inventory' | 'roommate_request' | 'nothing_close' | null
}

/**
 * What the email says when there is nothing to show.
 *
 * Three different situations, three different next steps — and none of them is
 * "sorry". A request with no match is the most valuable row in the table (it
 * names inventory we do not have), and the student is the person we most need
 * to keep, so the email always hands them something to do.
 */
function emptyCopy(reason: NonNullable<ConfirmationInput['emptyReason']>): { headline: string; body: string; cta: { label: string; url: string } } {
  const site = getSiteUrl()
  switch (reason) {
    case 'roommate_request':
      return {
        headline: 'Next step: your roommate profile',
        body:
          'You told us you have the place and need the person — so listings are not what you need from us. ' +
          'Roommate matching is a separate flow that pairs you with students by budget, move-in and lifestyle, ' +
          'and it takes about two minutes.',
        cta: { label: 'Build your roommate profile', url: `${site}/roommates` },
      }
    case 'no_inventory':
      return {
        headline: 'We will come to you',
        body:
          'Nothing is live on HomeHive right now that we would put in front of you. Rather than show you ' +
          'something that does not fit, we have kept your request on file — new places near ASU are added ' +
          'every week and yours is the list we check them against.',
        cta: { label: 'Browse what is listed', url: `${site}/homes` },
      }
    case 'nothing_close':
      return {
        headline: 'Nothing close enough yet — so we will keep looking',
        body:
          'We scored everything live against what you asked for, and nothing scored well enough that we would ' +
          'honestly call it a match. That is useful: your request is now on the list we check every new ' +
          'listing against, and we will email you the moment something fits.',
        cta: { label: 'Browse everything near ASU', url: `${site}/homes` },
      }
  }
}

export async function sendHousingRequestConfirmation(input: ConfirmationInput): Promise<boolean> {
  const { contact, criteria, matches, emptyReason } = input
  const site = getSiteUrl()
  const strong = matches.filter(m => m.tier === 'strong')
  const close = matches.filter(m => m.tier === 'close')

  let body = `<p style="margin:0 0 18px;font-size:15px;color:#1a1a1a;line-height:1.6;">Hi ${esc(contact.first_name)} — your housing request is in, and here is what we did with it.</p>`

  if (matches.length) {
    body +=
      `<p style="margin:0 0 14px;font-size:14px;color:#3a3a3a;line-height:1.65;">` +
      `We scored every place live near ASU against your answers. ` +
      (strong.length
        ? `<strong>${strong.length} ${strong.length === 1 ? 'meets' : 'meet'} what you asked for</strong>` +
          (close.length ? `, and ${close.length} ${close.length === 1 ? 'comes' : 'come'} close — with the gaps named on each one.` : '.')
        : `None is an exact fit, but ${close.length} ${close.length === 1 ? 'is' : 'are'} close. The gaps are named on each one so you can judge for yourself.`) +
      `</p>`

    if (strong.length) {
      body += `<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#166534;margin:20px 0 10px;">Meets what you asked for</div>`
      body += strong.map(m => matchCard(m, criteria)).join('')
    }
    if (close.length) {
      body += `<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#92400e;margin:20px 0 10px;">Close, with trade-offs</div>`
      body += close.map(m => matchCard(m, criteria)).join('')
    }

    body += `<div style="margin:20px 0 4px;">${emailButton({ label: 'See all homes near ASU', url: `${site}/homes`, secondary: true })}</div>`
  } else if (emptyReason) {
    const copy = emptyCopy(emptyReason)
    body +=
      `<div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:11px;padding:18px 20px;margin-bottom:20px;">` +
      `<div style="font-size:14.5px;font-weight:700;color:#1a1a1a;margin-bottom:7px;">${esc(copy.headline)}</div>` +
      `<div style="font-size:13.5px;color:#3a3a3a;line-height:1.65;">${esc(copy.body)}</div>` +
      `<div style="margin-top:16px;">${emailButton({ label: copy.cta.label, url: copy.cta.url })}</div>` +
      `</div>`
  }

  body +=
    `<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#9b9b9b;margin:24px 0 8px;">What you told us</div>` +
    recapTable(recapRows(criteria)) +
    `<p style="margin:16px 0 0;font-size:13px;color:#6b6b6b;line-height:1.6;">` +
    `Got something wrong, or your plans changed? Reply to this email and we will update it — ` +
    `your request stays on file and we check every new listing against it.` +
    `</p>`

  const banner = matches.length
    ? strong.length
      ? `${strong.length} ${strong.length === 1 ? 'place' : 'places'} that fit`
      : `${close.length} close ${close.length === 1 ? 'option' : 'options'}`
    : 'Request received'

  try {
    await resend.emails.send({
      from: 'HomeHive <hello@homehive.live>',
      to: contact.email,
      replyTo: 'hello@homehive.live',
      subject: matches.length
        ? `${matches.length} place${matches.length === 1 ? '' : 's'} near ASU for you — HomeHive`
        : "Your HomeHive housing request is in — here's what happens next",
      html: emailShell({
        banner,
        bannerSubject: summarizeRequest(criteria),
        tone: matches.length ? 'good' : 'action',
        body,
      }),
    })
    return true
  } catch (e) {
    console.error('sendHousingRequestConfirmation failed:', input.requestId, e)
    return false
  }
}

// ── OUR EMAIL ────────────────────────────────────────────────────────────────

/**
 * Inbound demand, to the admin inbox.
 *
 * Everything needed to act on it is in the body — name, how they want to be
 * contacted, the request in one line, and whether we had anything to show
 * them. "0 matches" in an admin email is the signal worth getting out of bed
 * for: it is a named, contactable person we are failing to serve.
 */
export async function notifyAdminOfHousingRequest(opts: {
  requestId: string
  contact: RequesterContact
  criteria: HousingRequestCriteria
  matchCount: number
  strongCount: number
}): Promise<void> {
  const { contact, criteria, matchCount, strongCount, requestId } = opts
  const name = [contact.first_name, contact.last_name].filter(Boolean).join(' ')

  const rows: { label: string; value: string }[] = [
    { label: 'Who', value: name },
    { label: 'Email', value: contact.email },
  ]
  if (contact.phone) rows.push({ label: 'Phone', value: contact.phone })
  if (contact.preferred_contact) {
    rows.push({ label: 'Prefers', value: CONTACT_LABEL[contact.preferred_contact] })
  }
  if (contact.school) rows.push({ label: 'School', value: contact.school })
  if (contact.student_year) rows.push({ label: 'Year', value: contact.student_year })

  rows.push({ label: 'Wants', value: summarizeRequest(criteria) })
  rows.push({
    label: 'Matches',
    value: matchCount === 0
      ? 'None — nothing live fits this request'
      : `${matchCount} shown (${strongCount} strong)`,
  })
  if (criteria.must_haves.length) {
    rows.push({ label: 'Must-haves', value: criteria.must_haves.join(', ') })
  }
  if (contact.notes) rows.push({ label: 'Their note', value: contact.notes })

  await notifyAdmin({
    event: matchCount === 0 ? 'Unmet Demand' : 'Housing Request',
    subject: matchCount === 0
      ? `No match for ${name} — ${summarizeRequest(criteria)}`
      : `${name} is looking: ${summarizeRequest(criteria)}`,
    headline: matchCount === 0
      ? `${name} asked for something we do not have live. Worth a reply.`
      : `${name} filed a housing request and saw ${matchCount} place${matchCount === 1 ? '' : 's'}.`,
    rows,
    ctaLabel: 'Open the request',
    ctaPath: `/admin/housing-requests?id=${requestId}`,
    // Amber when we had nothing to show: it needs a human, not a filing.
    accent: matchCount === 0 ? '#b45309' : '#146b7d',
  })
}
