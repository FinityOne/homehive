/**
 * The follow-up a student gets two days after they tell us what they're
 * looking for at `/looking`.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 *
 * A housing request is the one inbound form on this platform that is *not*
 * attached to a listing. Nobody owns it the way a landlord owns a lead: there
 * is no landlord to reply, no pre-screen to finish, no tour to book. The
 * student fills it in, gets the confirmation email with whatever matched that
 * evening, and then nothing happens to them at all — while the inventory they
 * were matched against changes every week.
 *
 * The confirmation email already makes the promise this cron keeps. It says,
 * in so many words, "your request is now on the list we check every new
 * listing against, and we will email you the moment something fits". Until now
 * nothing sent that email. This does, once, two days later.
 *
 * ── What it is allowed to say ─────────────────────────────────────────────
 *
 * Same rule as the lead follow-ups in `leadFollowupEmails.ts`: an automatic
 * email may only offer something the recipient can actually act on, and may
 * never claim something on a landlord's behalf. For a request that leaves
 * three honest moments, and the matcher decides which one by re-running at
 * send time against the live public set:
 *
 *   • `new_matches`      — something is live now that fits and was NOT in the
 *                          matches we showed them on the day. This is the
 *                          promise, kept, and it is the only one of the three
 *                          that is genuinely news.
 *   • `explore`          — nothing new, but places that fit are still live.
 *                          Worth one email: the student saw these in a
 *                          confirmation two days ago and the usual reason they
 *                          did nothing is that they read it on a phone between
 *                          classes.
 *   • `roommate_profile` — they asked for a *person*, not a place, and never
 *                          built the roommate profile the confirmation email
 *                          pointed them at. Listings are not an answer to that
 *                          question at any score, so this is the only thing
 *                          worth saying to them.
 *
 * ── What it deliberately will not say ─────────────────────────────────────
 *
 * There is no email for "we still have nothing for you". A request that
 * matched nothing on the day and matches nothing now is the most valuable row
 * in the table — it names inventory we do not have — but the student is not
 * the person who can fix that, and an email whose entire content is that
 * nothing happened is how a sender teaches people to stop opening it. Those
 * requests are skipped, visibly, with `nothing to show yet` as the reason, and
 * stay the admin's to work from the Unmet Demand mail.
 *
 * Nor does it re-open a verdict a human already reached: `matched` means an
 * admin has personally sent this student options, and `housed` / `closed` are
 * final. An automated "here's what fits" after any of those is at best noise.
 *
 * ── Why the ceiling matters as much as the floor ──────────────────────────
 *
 * Two days is the ticket. The ceiling is the safety story: a floor on its own
 * would, on first deploy, mail every request ever submitted, including ones
 * whose authors signed a lease months ago. Fourteen days — twice the lead
 * window, because "something new fits what you asked for" stays true and
 * useful far longer than "finish your pre-screen" does, and a housing search
 * runs for weeks where a single-listing inquiry is decided in days.
 *
 * `chooseRequestFollowup` is pure and holds every rule above, so the cron route
 * does nothing but gather facts, mail and claim — and the rules can be proved
 * without a database or a mail provider (`npm run verify:request-followups`).
 */
import { emailShell, emailButton, esc } from '@/lib/emailShell'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'
import { renderMatchCard } from '@/lib/housingMatchCard'
import type { HousingMatch } from '@/lib/housingMatch'
import {
  type HousingRequestCriteria,
  type RequestStatus,
  type RequestType,
  summarizeRequest,
} from '@/lib/housingRequests'

/** Which of the three honest moments this email speaks to. One of each, ever. */
export type RequestFollowupKind = 'new_matches' | 'explore' | 'roommate_profile'

/** The opt-out category. Shared `email_opt_outs` list, scoped key. */
export const REQUEST_FOLLOWUP_CATEGORY = 'housing_request_followup'

/** The ticket: two days after they submitted. */
export const MIN_AGE_DAYS = 2

/**
 * And no later than a fortnight.
 *
 * Past this the email stops being a follow-up to a form they remember filling
 * in and becomes a cold email about a search they have very likely finished.
 */
export const MAX_AGE_DAYS = 14

/**
 * One follow-up per address per week.
 *
 * A request is not per listing the way a lead is, so one person producing
 * several is rarer here — but it happens (a student posts for a room, then
 * again for a sublease when the first turns up nothing), and the other
 * follow-up crons share this address space. Belt and braces on top of the
 * per-request claim.
 */
export const ADDRESS_COOLDOWN_DAYS = 7

/**
 * Statuses where a human has already decided something.
 *
 * `housed` and `closed` are final. `matched` is the one worth spelling out:
 * it means an admin went through this request by hand and sent the student
 * places, so an automated mail two days later would be talking over them.
 */
const SETTLED_STATUSES: ReadonlySet<RequestStatus> = new Set(['matched', 'housed', 'closed'])

export type RequestFollowupContext = {
  /** Days since the request was created. Null when `created_at` is missing. */
  ageDays: number | null
  status: RequestStatus
  requestType: RequestType
  /** Lowercased. Empty or malformed means there is nobody to write to. */
  email: string
  /** Syntactically sendable and not a known-dead typo domain. */
  deliverable: boolean
  /** On the shared opt-out list for this category. */
  optedOut: boolean
  /**
   * Matches found *now* whose slug was not among the ones we showed them on
   * the day. The whole basis of the `new_matches` email, so it is counted
   * against `housing_requests.matched_slugs` rather than re-derived.
   */
  newMatchCount: number
  /** Matches found *now*, in total. Zero means there is nothing to point at. */
  currentMatchCount: number
  /** They have since built a roommate profile, so there is nothing to nudge. */
  hasRoommateProfile: boolean
  /** Kinds already sent for this request. The claim table, as far as this cares. */
  alreadySent: readonly RequestFollowupKind[]
  /** This address has had a follow-up inside `ADDRESS_COOLDOWN_DAYS`. */
  addressMailedRecently: boolean
}

export type RequestFollowupDecision =
  | { send: true; kind: RequestFollowupKind }
  | { send: false; reason: string }

/**
 * The whole policy, in order.
 *
 * Ordered so a dry run reads as a diagnosis: the facts that disqualify a
 * request outright come before the ones that only mean "not yet".
 */
export function chooseRequestFollowup(ctx: RequestFollowupContext): RequestFollowupDecision {
  if (!ctx.email) return { send: false, reason: 'no email address' }
  if (!ctx.deliverable) return { send: false, reason: 'undeliverable address' }
  if (ctx.optedOut) return { send: false, reason: 'opted out' }

  if (ctx.ageDays === null) return { send: false, reason: 'no created_at' }
  if (ctx.ageDays < MIN_AGE_DAYS) return { send: false, reason: 'too new' }
  if (ctx.ageDays > MAX_AGE_DAYS) return { send: false, reason: 'outside the follow-up window' }

  if (SETTLED_STATUSES.has(ctx.status)) return { send: false, reason: `status is ${ctx.status}` }

  // Someone looking for a person, not a place. The matcher returns no listings
  // for these at any score, so the only honest thing to chase is the profile —
  // and only if they have not already made one.
  const kind: RequestFollowupKind =
    ctx.requestType === 'roommate'
      ? 'roommate_profile'
      : ctx.newMatchCount > 0
        ? 'new_matches'
        : 'explore'

  if (kind === 'roommate_profile' && ctx.hasRoommateProfile) {
    return { send: false, reason: 'already built a roommate profile' }
  }

  // The restraint that keeps this defensible: no email that says nothing
  // happened. See the module note.
  if (kind === 'explore' && ctx.currentMatchCount < 1) {
    return { send: false, reason: 'nothing to show yet' }
  }

  if (ctx.alreadySent.includes(kind)) return { send: false, reason: `already sent ${kind}` }
  if (ctx.addressMailedRecently) return { send: false, reason: 'address had a follow-up this week' }

  return { send: true, kind }
}

// ── THE EMAIL ────────────────────────────────────────────────────────────────

export type RequestFollowupEmailOpts = {
  kind: RequestFollowupKind
  /** Recipient, used for the signed unsubscribe link. */
  to: string
  firstName: string
  criteria: HousingRequestCriteria
  /** Everything that fits right now, best first. Empty for a roommate nudge. */
  matches: HousingMatch[]
  /** The subset of `matches` that is new since they asked. */
  newMatches: HousingMatch[]
  site: string
}

/** How many listings one email will show. Past this it is a search, not a nudge. */
export const MAX_CARDS = 4

/** The footer. The unsubscribe link is the point of it. */
function footer(opts: RequestFollowupEmailOpts): string {
  const unsub = unsubscribeUrl(opts.site, opts.to, REQUEST_FOLLOWUP_CATEGORY)
  return `<p style="margin:22px 0 0;font-size:12px;color:#9b9b9b;line-height:1.65;border-top:1px solid #eee;padding-top:14px;">
      You're getting this because you told us what you were looking for on HomeHive a couple of
      days ago. It's the only reminder we'll send about that request —
      <a href="${unsub}" style="color:#6a6a6a;text-decoration:underline;">unsubscribe</a>
      to stop these entirely. Anything to do with a tour you've booked or a tenancy is unaffected.
    </p>`
}

/** A quiet one-line reminder of what they asked for, so the email explains itself. */
function askLine(criteria: HousingRequestCriteria): string {
  return `<p style="margin:0 0 18px;font-size:13px;color:#9b9b9b;line-height:1.6;">
      What you asked for: <span style="color:#6a6a6a;">${esc(summarizeRequest(criteria))}</span>
    </p>`
}

/** Subject + HTML for one request's follow-up. */
export function renderRequestFollowupEmail(
  opts: RequestFollowupEmailOpts
): { subject: string; html: string } {
  const first = esc(opts.firstName || 'there')
  const { site, criteria } = opts

  if (opts.kind === 'roommate_profile') {
    const body =
      `<p style="margin:0 0 14px;font-size:15px;color:#1a1a1a;line-height:1.65;">Hi ${first},</p>` +
      `<p style="margin:0 0 14px;font-size:14.5px;color:#4a4a4a;line-height:1.7;">
         You told us you've got the place sorted and need the person for it — so listings aren't
         what you need from us, and we haven't sent you any.
       </p>` +
      `<p style="margin:0 0 20px;font-size:14.5px;color:#4a4a4a;line-height:1.7;">
         What does help is a roommate profile. It's how students here get paired on the things
         that actually decide whether sharing works — budget, move-in month, sleep schedule,
         how often people have guests over. It takes about two minutes and you can edit it later.
       </p>` +
      emailButton({ label: 'Build your roommate profile', url: `${site}/roommates` }) +
      footer(opts)

    return {
      subject: 'Two minutes to a roommate profile',
      html: emailShell({
        banner: 'Finish your profile',
        bannerSubject: 'Roommate matching',
        tone: 'action',
        body,
      }),
    }
  }

  // ── The two listing emails ─────────────────────────────────────────────────
  //
  // Both print `renderMatchCard`, which is the same card the confirmation email
  // uses and carries the same honest green/amber chips — including the ways a
  // place does *not* fit. An email that shows five places and calls them all
  // matches is the last one that gets opened.

  const isNews = opts.kind === 'new_matches'
  const shown = (isNews ? opts.newMatches : opts.matches).slice(0, MAX_CARDS)
  const n = shown.length
  const plural = n === 1 ? '' : 's'

  const lead = isNews
    ? `<p style="margin:0 0 14px;font-size:14.5px;color:#4a4a4a;line-height:1.7;">
         ${n === 1 ? 'A place' : `${n} places`} went live near ASU since you asked, and
         ${n === 1 ? 'it scores' : 'they score'} as a fit for what you're after. We said we'd
         tell you when something did — ${n === 1 ? 'here it is' : 'here they are'}.
       </p>`
    : `<p style="margin:0 0 14px;font-size:14.5px;color:#4a4a4a;line-height:1.7;">
         Nothing brand new has come up since you asked, but ${n === 1 ? 'the place' : `these ${n} places`}
         that fit what you're looking for ${n === 1 ? 'is' : 'are'} still live. Worth a proper
         look now you're not reading this between classes.
       </p>`

  const body =
    `<p style="margin:0 0 14px;font-size:15px;color:#1a1a1a;line-height:1.65;">Hi ${first},</p>` +
    lead +
    askLine(criteria) +
    shown.map(m => renderMatchCard(m, criteria)).join('') +
    // Every card links to its own listing, so the button is the wider move:
    // the full set near campus, filters and map included.
    emailButton({ label: 'See everything near ASU', url: `${site}/homes`, secondary: true }) +
    `<p style="margin:18px 0 0;font-size:13px;color:#6a6a6a;line-height:1.7;">
       Message any of them straight from its page and the landlord gets your details — you don't
       need an account for it. If what you're looking for has changed, tell us again at
       <a href="${site}/looking" style="color:#9a3324;">${esc(site.replace(/^https?:\/\//, ''))}/looking</a>
       and we'll match against the new version.
     </p>` +
    footer(opts)

  return {
    subject: isNews
      ? `${n} new place${plural} near ASU that fit${n === 1 ? 's' : ''} what you asked for`
      : `Still looking? ${n} place${plural} near ASU that fit${n === 1 ? 's' : ''} your search`,
    html: emailShell({
      banner: isNews ? `${n} new match${n === 1 ? '' : 'es'}` : 'Still available',
      bannerSubject: 'Your HomeHive housing request',
      tone: isNews ? 'good' : 'action',
      body,
      hero: shown[0]?.property.images?.[0],
      heroAlt: shown[0]?.property.name ?? 'A place near ASU',
    }),
  }
}
