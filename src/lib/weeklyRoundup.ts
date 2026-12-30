/**
 * The weekly roundup — one email, two audiences, both outside a tenancy.
 *
 * ── Who gets this, and why they are not the same email ─────────────────────
 *
 *   • `renter` — a student who told us what they're looking for at `/looking`,
 *     or who inquired on a listing, and has not signed a lease. They are
 *     *already motivated*; what they lack is inventory. So their email is a
 *     feed: what went live this week, and which of it fits the request they
 *     actually filed. Nothing here needs to persuade them to want housing.
 *
 *   • `landlord` — an account with no active plan, so `owner_plan_active` is
 *     false and the public site cannot show their properties. They are the
 *     opposite problem: they have the supply and have not decided it is worth
 *     paying to show. Their email is a demand report — how many students
 *     started looking this week, how many inquiries went out, and to how few
 *     places. The persuasion is the gap between those numbers and the fact
 *     that their own listing was not in them.
 *
 * ── Every figure is counted. This matters more here than anywhere ──────────
 *
 * The landlord half of this email is, frankly, a pressure email: it exists to
 * make someone feel they are missing out. That only works once. A single
 * inflated number — "hundreds of students are searching!" — and the recipient
 * either checks it and stops believing us, or doesn't check it and stops
 * reading. So every quantity in `RoundupFacts` is counted from live data by the
 * cron route, and a zero drops its line rather than printing. In a quiet week
 * this email is short and modest, and in a quiet enough week
 * `chooseWeeklyRoundup` refuses to send it at all. That refusal is the feature:
 * an email whose content is that nothing happened is how a sending domain
 * stops being delivered.
 *
 * The one unquantified claim either half makes is that HomeHive is ASU and
 * Tempe only, which is a fact about the product and not a statistic.
 *
 * ── Why this recurs forever and the other campaigns don't ─────────────────
 *
 * `landlordActivationEmails` is a finite three-step sequence, because its
 * content is an argument and an argument repeated is nagging. This one's
 * content is *news* — different listings, different numbers, every week — so it
 * can legitimately recur. But not indefinitely: `MAX_SENDS` stops a
 * non-converting address after a season (renters) or a quarter (landlords),
 * because at some point the absence of a reply is the reply. After that they
 * never hear from this again.
 *
 * Nothing in this module touches the database or the network, so the verify
 * script can prove the policy with no environment at all
 * (`npm run verify:roundup`).
 */
import { emailShell, emailButton, emailChecklist, emailStatRow, esc } from './emailShell'
import { renderMatchCard } from './housingMatchCard'
import { monthlyCost, type HousingMatch } from './housingMatch'
import type { HousingRequestCriteria } from './housingRequests'
import type { Property } from './properties'
import { PLANS, formatMonthly, smallestTierFor } from './landlordPlans'
import { formatCount, type PlatformStats } from './platformStats'
import { unsubscribeUrl } from './unsubscribeToken'
import { BILLING_TIME_ZONE } from './rentPayments'

/** The one opt-out category this email answers to. */
export const ROUNDUP_CATEGORY = 'weekly_roundup'

export type RoundupAudience = 'renter' | 'landlord'

/**
 * How long a window "this week" means.
 *
 * Seven days rather than "since Monday" so a Wednesday send covers a full week
 * of news rather than two days of it. It overlaps the previous send by nothing,
 * because the previous send was also seven days ago.
 */
export const WINDOW_DAYS = 7

/**
 * Don't mail an account that is days old.
 *
 * A student who filed a request this morning already got the confirmation with
 * their matches in it, and a roundup on top of that is two emails about the
 * same listings. The housing-request follow-up cron owns the first week; this
 * one starts after it.
 */
export const MIN_AGE_DAYS = 8

/**
 * And don't mail a renter whose search is over in all but name.
 *
 * This is the ceiling the first dry run showed was missing. `leads` and
 * `housing_requests` go back as far as the platform does, and without an upper
 * bound this cron would mail somebody who inquired on a house eighteen months
 * ago, every week, because nothing ever marked their row closed. They are not
 * looking for housing; they are a row.
 *
 * A hundred and twenty days is about a leasing season. Past that, an unclosed
 * request is much more likely to mean "found somewhere and never told us" than
 * "still searching" — and if they are still searching, they are still on the
 * site and `/looking` takes a minute.
 *
 * Landlords have no equivalent ceiling: owning a property near campus does not
 * go stale the way a housing search does. Their limit is `MAX_SENDS`.
 */
export const MAX_RENTER_AGE_DAYS = 120

/**
 * How far back a landlord's "already inquired" figure reaches.
 *
 * Its own constant rather than a reuse of `MAX_RENTER_AGE_DAYS`, which it
 * briefly was by accident: the renter audience window was also bounding the
 * query the landlord's lead count was derived from, so narrowing the one
 * quietly changed the other. Two different claims deserve two different
 * numbers.
 *
 * Ninety days because the sentence has to stay true. An all-time count is
 * bigger and more flattering — one account here has 175 — but "students have
 * already inquired about your place" implies a live opportunity, and an inquiry
 * from two years ago is not one. The email names the window for the same
 * reason.
 */
export const OWN_LEADS_WINDOW_DAYS = 90

/**
 * Never land this within a few days of an activation pitch.
 *
 * `landlord-activation` and this route both mail unsubscribed landlords, both
 * on a Tuesday/Wednesday cadence, and both make a version of the same ask. Two
 * of them in one week reads as a mailing list that has lost track of itself —
 * which it would have. The activation sequence wins, because it is finite and
 * this is not.
 */
export const ACTIVATION_QUIET_DAYS = 4

/**
 * The ceiling, per audience.
 *
 * A renter searching for housing genuinely wants this every week, and a search
 * season is about six months — so 26. A landlord who has had a quarter of
 * weekly demand reports and not subscribed has decided, and the 14th is noise.
 */
export const MAX_SENDS: Record<RoundupAudience, number> = {
  renter: 26,
  landlord: 13,
}

/** At most this many listings in one email. More is a page, not a digest. */
export const MAX_CARDS = 4

/**
 * Above this many live listings, "the handful of places that are live" stops
 * being true.
 *
 * Both halves of the email lean on scarcity — the renter's "everyone is working
 * from the same short list", the landlord's "that demand had N places to choose
 * from". Both sentences are dropped rather than stretched once the list is no
 * longer short. Same threshold the activation email uses, deliberately: the two
 * campaigns should not disagree about whether supply is thin.
 */
export const SCARCE_LISTING_CEILING = 12

// ── THE WEEK'S FACTS ────────────────────────────────────────────────────────

/**
 * What happened on the platform in the last `WINDOW_DAYS`, counted.
 *
 * Shared by every recipient in a run: these are platform facts, not personal
 * ones, so the cron counts them once. Anything the cron could not count comes
 * through as 0 and the line that would have used it is dropped — see
 * `EMPTY_FACTS`.
 */
export type RoundupFacts = {
  /** Listings that became publicly visible inside the window. */
  newListings: number
  /** Listings live and visible right now. The supply side of the story. */
  liveListings: number
  /** Students who filed a housing request inside the window. */
  newRequests: number
  /** Inquiries sent to listings inside the window. */
  newInquiries: number
  /** Tours booked inside the window. */
  newTours: number
  /**
   * Listing pages opened inside the window.
   *
   * Added because the email was measuring the wrong thing. A week that produced
   * one inquiry also produced several hundred listing views, and the subject
   * line led with the one — "1 inquiry went out near ASU this week — none to
   * yours", which reads to a landlord as "nobody wants your house" and is the
   * weakest true sentence available.
   *
   * It is **views, not people**: a count of page opens, where one student
   * comparing four places is four. Every line that prints it says "opened" or
   * "views" for that reason, never "students" — the distinct-visitor figure is
   * a different number and window uniques are never the sum of daily uniques.
   */
  newListingViews: number
  /**
   * Cumulative totals, all-time. Real counts, exactly like the weekly ones.
   *
   * These exist so a quiet week has something true and substantial to say
   * instead of leading with a 1. They are **never** presented as the week's
   * activity: every line that prints one is labelled "so far" or "since we
   * started", and `subjectFor` keeps them in a separate, lower-priority bucket
   * from the windowed figures so the two cannot be swapped by accident.
   */
  totalInquiries: number
  /** Distinct students who have ever inquired. People, not inquiries. */
  totalRenters: number
  /** Listing pages opened, all-time. Views, not people. */
  totalListingViews: number
}

/**
 * The smallest figure allowed to lead a subject line.
 *
 * Below this a true number does the opposite of its job. "1 inquiry went out
 * near ASU this week" is accurate and it is also the single most discouraging
 * thing this product can tell somebody it is asking for money — it reads as
 * evidence that HomeHive has no demand, which the all-time figures show is not
 * the case. So a small weekly figure keeps its place in the body, where it is
 * context, and is not allowed to be the headline.
 *
 * The alternative that was asked for — printing an invented number above 100
 * when the real one is small — is not on the table. It is a false statement of
 * fact in a commercial email sent to induce a purchase, every landlord can
 * check it against their own leads board, and one who does stops believing
 * every other number we have ever sent them. It would also undo PR #139, which
 * deleted this app's fabricated figures on purpose. The honest numbers are
 * bigger anyway: see the note on `totalInquiries`.
 */
export const SUBJECT_FLOOR = 10

/**
 * The subject line, and the one place that decides which figure leads.
 *
 * Exported and pure so `verify:roundup` can prove the two rules that matter
 * without an environment: nothing invented, and nothing too small to lead.
 *
 * The order is a priority list, not a ranking of size:
 *
 *   1. **Their own waiting inquiries.** About them, already happened, and no
 *      platform statistic competes with it. Not subject to the floor — one
 *      student waiting in *their* portal is a real, actionable thing, unlike
 *      one inquiry somewhere else on the platform.
 *   2. **The largest windowed figure that clears `SUBJECT_FLOOR`.** Largest
 *      rather than a fixed order, so the email leads with its best honest card
 *      whatever kind of week it was. Listing views are usually this one, and
 *      that is the fix: the week that produced one inquiry produced hundreds of
 *      views, and the old code could only see the inquiry.
 *   3. **The largest all-time figure that clears the floor**, explicitly
 *      labelled as all-time. A quiet week is still a week on a platform that
 *      has had real demand, and saying so is both true and the thing a
 *      landlord actually wants to know.
 *   4. A subject with no figure in it at all.
 *
 * A zero never reaches a subject line, and neither does anything under the
 * floor: both are filtered before the sort. `chooseWeeklyRoundup` has already
 * guaranteed that *something* happened, so step 4 is a formatting fallback
 * rather than a claim that the week was busy.
 */
export function subjectFor(opts: {
  facts: RoundupFacts
  /** Inquiries sitting in this landlord's own portal. */
  waiting: number
  /** They own more than one hidden property, which changes the pronouns. */
  many: boolean
}): string {
  const { facts: faces, waiting, many } = opts

  /**
   * A figure we could not count is not a claim we can make.
   *
   * `undefined` reaching `formatCount` throws, and a throw here takes down
   * `renderWeeklyRoundup` — which means no email at all, for everybody in that
   * run, because one figure was missing. Coercing to 0 instead puts the figure
   * below `SUBJECT_FLOOR`, where it is filtered out exactly like a genuine
   * zero: the line drops and a different, countable figure leads. That is the
   * same fail-closed choice the cron makes when a count query errors.
   */
  const n = (v: number | undefined | null): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0

  const f = {
    newListingViews: n(faces.newListingViews),
    newRequests: n(faces.newRequests),
    newInquiries: n(faces.newInquiries),
    newTours: n(faces.newTours),
    totalInquiries: n(faces.totalInquiries),
    totalRenters: n(faces.totalRenters),
    totalListingViews: n(faces.totalListingViews),
  }

  if (waiting > 0) {
    return `${formatCount(waiting)} ${plural(waiting, 'student', 'students')} inquired — and can't see your place`
  }

  // Windowed. Every one of these says "this week" because every one of them is
  // counted inside the window.
  const windowed: Array<{ n: number; text: string }> = [
    {
      n: f.newListingViews,
      text: `Students opened listings near ASU ${formatCount(f.newListingViews)} times this week`,
    },
    {
      n: f.newRequests,
      text: `${formatCount(f.newRequests)} ${plural(f.newRequests, 'student', 'students')} started looking near ASU this week`,
    },
    {
      n: f.newInquiries,
      text: `${formatCount(f.newInquiries)} ${plural(f.newInquiries, 'inquiry', 'inquiries')} went out near ASU this week — ${many ? 'none to your places' : 'none to yours'}`,
    },
    {
      n: f.newTours,
      text: `${formatCount(f.newTours)} ${plural(f.newTours, 'tour', 'tours')} booked near ASU this week`,
    },
  ]

  // All-time. Every one of these says so, in the subject itself, because a
  // cumulative number presented as a week's activity is the same lie as an
  // invented one.
  const allTime: Array<{ n: number; text: string }> = [
    {
      n: f.totalListingViews,
      text: `${formatCount(f.totalListingViews)} listing views on HomeHive so far — none of them your place`,
    },
    {
      n: f.totalRenters,
      text: `${formatCount(f.totalRenters)} students have inquired through HomeHive — none about your place`,
    },
    {
      n: f.totalInquiries,
      text: `${formatCount(f.totalInquiries)} inquiries have gone through HomeHive so far`,
    },
  ]

  const best = (xs: Array<{ n: number; text: string }>) =>
    xs.filter(x => x.n >= SUBJECT_FLOOR).sort((a, b) => b.n - a.n)[0]?.text

  return best(windowed) ?? best(allTime) ?? 'What happened near ASU this week'
}

export const EMPTY_FACTS: RoundupFacts = {
  newListings: 0,
  liveListings: 0,
  newRequests: 0,
  newInquiries: 0,
  newTours: 0,
  newListingViews: 0,
  totalInquiries: 0,
  totalRenters: 0,
  totalListingViews: 0,
}

// ── THE WEEK ITSELF ─────────────────────────────────────────────────────────

/**
 * Monday of the week containing `now`, in the billing timezone, as `YYYY-MM-DD`.
 *
 * This is the unit the send is claimed in (see the migration), so it has to
 * agree with what a person in Tempe would call this week. Computing it from the
 * server's own clock would roll the week over at 5pm on Sunday afternoon
 * local — the same class of bug that made late fees appear a day early, and
 * here it would mean a second email landing the day after the first.
 */
export function weekStartOf(now: Date = new Date(), timeZone = BILLING_TIME_ZONE): string {
  // `en-CA` formats as YYYY-MM-DD; the weekday comes from the same instant in
  // the same zone, so the two can never disagree about which day it is.
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now)
  const offsets: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
  const back = offsets[weekday] ?? 0
  // Arithmetic on the calendar date at noon UTC: far enough from either
  // midnight that no zone's offset can shift the day while we subtract.
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - back)
  return d.toISOString().slice(0, 10)
}

// ── THE DECISION ────────────────────────────────────────────────────────────

/**
 * Everything the policy is allowed to consider. Facts only — the caller
 * gathers them, this module never asks.
 */
export type RoundupContext = {
  audience: RoundupAudience
  /** Lowercased. Empty means we have no way to reach them. */
  email: string
  /** False for a syntactically broken address or a known-dead domain. */
  deliverable: boolean
  optedOut: boolean
  /**
   * They are on a lease that covers today.
   *
   * The hard exclusion for both audiences. A student who has signed does not
   * want listings, and mailing them "here's what's new" the week they move in
   * is the single most obviously wrong email this app could send. Derived from
   * lease dates, never from a status column — see the occupancy engine for why.
   */
  inActiveLease: boolean
  /** `landlord` only: they are paying. A customer is not a prospect. */
  hasActivePlan: boolean
  /** How long we have known them. Null when we cannot tell, which counts as old enough. */
  accountAgeDays: number | null
  /** They already have a row for this week — the claim, read ahead of the insert. */
  mailedThisWeek: boolean
  /** How many roundups this address has ever had. Checked against `MAX_SENDS`. */
  priorSends: number
  /** Days since an activation email, if there was one. Null if never. */
  daysSinceActivationEmail: number | null
  /** Listings that went live this week, after any personal filtering. */
  newListingCount: number
  /** `renter` only: listings matching their filed request. */
  matchCount: number
  /** Platform demand this week, for the landlord half. */
  facts: RoundupFacts
  /** `landlord` only: inquiries already sitting in their portal. */
  ownWaitingLeads: number
}

export type RoundupDecision =
  | { send: true; audience: RoundupAudience }
  | { send: false; reason: string }

/**
 * Should this person get this week's roundup?
 *
 * The order of these checks is the order of their cost if we get them wrong.
 * Reachability and consent first, then the two exclusions that would make the
 * email actively wrong (a signed lease, a paid plan), then the frequency rules,
 * and only last the question of whether there is anything to say. Putting
 * "nothing to say" last means a skip reason always names the *real* reason — a
 * tenant is reported as a tenant, not as a quiet week.
 */
export function chooseWeeklyRoundup(ctx: RoundupContext): RoundupDecision {
  if (!ctx.email) return { send: false, reason: 'no email address' }
  if (!ctx.deliverable) return { send: false, reason: 'undeliverable address' }
  if (ctx.optedOut) return { send: false, reason: 'opted out' }

  // The point of the whole feature: this is for people who are *not* housed.
  if (ctx.inActiveLease) return { send: false, reason: 'in an active lease' }

  if (ctx.audience === 'landlord' && ctx.hasActivePlan) {
    return { send: false, reason: 'has an active plan' }
  }

  if (ctx.accountAgeDays != null && ctx.accountAgeDays < MIN_AGE_DAYS) {
    return { send: false, reason: 'too new' }
  }

  if (
    ctx.audience === 'renter' &&
    ctx.accountAgeDays != null &&
    ctx.accountAgeDays > MAX_RENTER_AGE_DAYS
  ) {
    return { send: false, reason: 'search is too old to still be live' }
  }

  if (ctx.mailedThisWeek) return { send: false, reason: 'already mailed this week' }

  if (ctx.priorSends >= MAX_SENDS[ctx.audience]) {
    return { send: false, reason: 'reached the send ceiling' }
  }

  if (
    ctx.daysSinceActivationEmail != null &&
    ctx.daysSinceActivationEmail < ACTIVATION_QUIET_DAYS
  ) {
    return { send: false, reason: 'just had an activation email' }
  }

  // ── Is there anything true to say? ────────────────────────────────────────
  //
  // Both audiences have a floor, and neither floor can be met by a sentence we
  // wrote. A renter needs a listing to look at; a landlord needs demand to have
  // missed. Below that there is no email here, only a reminder that we have
  // their address.
  if (ctx.audience === 'renter') {
    if (ctx.newListingCount === 0 && ctx.matchCount === 0) {
      return { send: false, reason: 'nothing new to show them' }
    }
    return { send: true, audience: 'renter' }
  }

  const demand =
    ctx.facts.newRequests + ctx.facts.newInquiries + ctx.facts.newTours + ctx.ownWaitingLeads
  // The new-listings figure is deliberately *not* in that sum. "Three other
  // people listed their place" is competitive pressure, not demand, and an
  // email whose only content is that would be telling a landlord to pay us
  // because other landlords did.
  if (demand === 0) return { send: false, reason: 'no demand to report' }

  return { send: true, audience: 'landlord' }
}

// ── RENDERING ───────────────────────────────────────────────────────────────

/**
 * A listing with no match context — "new this week" for someone whose criteria
 * we don't have.
 *
 * `renderMatchCard` is the right card when there is a filed request to score
 * against, because the green and amber chips are the honest part of it. Without
 * a request there is nothing to put in those chips, and inventing praise
 * ("Great location!") for a listing we have not scored is exactly the kind of
 * filler that makes a digest skippable. So this card states facts and stops.
 */
function renderListingCard(p: Property, site: string): string {
  const url = `${site}/homes/${p.slug}`
  const photo = p.images?.[0]
  const byRoom = p.rental_mode === 'by_room'
  const roomPrices = (p.rooms ?? [])
    .filter(r => r.is_available && r.price > 0)
    .map(r => r.price)
  // A by-room listing's `price` is the whole-home figure on some rows, so the
  // cheapest open room is the honest per-student number where we have rooms.
  const price = byRoom && roomPrices.length ? Math.min(...roomPrices) : p.price

  const bits = [
    price > 0 ? `$${price.toLocaleString('en-US')}/mo${byRoom ? ' a room' : ''}` : null,
    p.beds ? `${p.beds} bed${p.beds === 1 ? '' : 's'}` : null,
    p.asu_distance > 0 ? `${p.asu_distance} mi to ASU` : null,
  ].filter((s): s is string => !!s)

  return (
    `<a href="${url}" style="display:block;text-decoration:none;border:1px solid #e8e4db;border-radius:11px;overflow:hidden;margin-bottom:12px;">` +
    (photo
      ? `<img src="${esc(photo)}" alt="${esc(p.name)}" width="484" style="display:block;width:100%;height:150px;object-fit:cover;border:0;" />`
      : '') +
    `<div style="padding:14px 16px 13px;background:#fff;">` +
    `<div style="font-size:15px;font-weight:700;color:#1a1a1a;margin-bottom:2px;">${esc(p.name)}</div>` +
    `<div style="font-size:12.5px;color:#9b9b9b;">${esc(bits.join(' · '))}</div>` +
    `</div></a>`
  )
}

/** A small section heading above a run of cards. */
function heading(text: string, note?: string): string {
  return (
    `<div style="margin:0 0 12px;">` +
    `<div style="font-size:13px;font-weight:800;color:#1a1a1a;text-transform:uppercase;letter-spacing:0.6px;">${esc(text)}</div>` +
    (note ? `<div style="font-size:12.5px;color:#9b9b9b;margin-top:3px;line-height:1.5;">${esc(note)}</div>` : '') +
    `</div>`
  )
}

export type RoundupEmailOpts = {
  audience: RoundupAudience
  to: string
  firstName: string
  site: string
  facts: RoundupFacts
  /** All-time platform figures. Unused by the copy today; kept so a future line cannot invent one. */
  stats?: PlatformStats
  /** Listings that went live this week. Rendered plainly. */
  newListings: Property[]
  /** `renter`: scored against their filed request, when we have one. */
  matches?: HousingMatch[]
  criteria?: HousingRequestCriteria | null
  /** `landlord` only. */
  hiddenPropertyCount?: number
  propertyName?: string | null
  ownWaitingLeads?: number
}

/** The footer. The unsubscribe link is the point of it. */
function footer(opts: RoundupEmailOpts): string {
  const unsub = unsubscribeUrl(opts.site, opts.to, ROUNDUP_CATEGORY)
  const because =
    opts.audience === 'renter'
      ? `You're getting this weekly because you asked HomeHive to help you find a place near ASU.`
      : `You're getting this weekly because you created a landlord account on HomeHive.`
  return `<p style="margin:22px 0 0;font-size:12px;color:#9b9b9b;line-height:1.65;border-top:1px solid #eee;padding-top:14px;">
      ${because} One email a week, nothing else.
      <a href="${unsub}" style="color:#6a6a6a;text-decoration:underline;">Unsubscribe</a>
      and it stops. Anything to do with a lease, a payment or a tour you booked is unaffected.
    </p>`
}

/** `3 places` / `a place` — never "1 places", and never a zero (the policy bars it). */
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

// ── THE RENTER'S EMAIL ──────────────────────────────────────────────────────

function renderRenterEmail(opts: RoundupEmailOpts): { subject: string; html: string } {
  const first = esc(opts.firstName || 'there')
  const site = opts.site
  const f = opts.facts
  const matches = (opts.matches ?? []).slice(0, MAX_CARDS)
  const fresh = opts.newListings.slice(0, MAX_CARDS)
  // Don't print the same listing twice under two headings.
  const shownSlugs = new Set(matches.map(m => m.property.slug))
  const freshOnly = fresh.filter(p => !shownSlugs.has(p.slug))

  // The subject names the strongest true thing, in this order: something that
  // fits *their* request, then something new at all. A subject that promises
  // matches when there are none is the fastest way to teach someone to ignore a
  // weekly email.
  const subject = matches.length
    ? `${formatCount(matches.length)} ${plural(matches.length, 'place', 'places')} near ASU that fit what you asked for`
    : `${formatCount(fresh.length)} new ${plural(fresh.length, 'place', 'places')} near ASU this week`

  // The stat row is the renter's version of urgency, and it is the honest one:
  // other students are looking at the same short list. No figure is invented
  // and a zero drops its cell.
  const cells: Array<[string, string]> = []
  if (f.liveListings) cells.push(['Places live near campus', formatCount(f.liveListings)])
  if (f.newRequests) cells.push(['Students who started looking this week', formatCount(f.newRequests)])
  if (f.newInquiries) cells.push(['Inquiries sent this week', formatCount(f.newInquiries)])

  // Only said when it is true, and it is the one genuinely useful piece of
  // pressure we can apply: on a short list, being early is most of the
  // advantage. Above `SCARCE_LISTING_CEILING` it is no longer a short list.
  const paceLine =
    f.liveListings > 0 && f.liveListings <= SCARCE_LISTING_CEILING && f.newInquiries > 0
      ? `<p style="font-size:13.5px;color:#4a4a4a;line-height:1.7;margin:0 0 18px;">
      There ${f.liveListings === 1 ? 'is' : 'are'} <strong>${formatCount(f.liveListings)} ${plural(f.liveListings, 'place', 'places')}</strong>
      live near campus right now, and <strong>${formatCount(f.newInquiries)} ${plural(f.newInquiries, 'inquiry', 'inquiries')}</strong>
      went out this week. Everyone searching is working from the same short list, so the places
      that go fast are the ones people reach first.
    </p>`
      : ''

  const matchSection =
    matches.length && opts.criteria
      ? heading(
          'Matched to what you asked for',
          'Scored against your request — the amber chips are the ways each one misses, shown on purpose.',
        ) + matches.map(m => renderMatchCard(m, opts.criteria!)).join('')
      : ''

  const freshSection = freshOnly.length
    ? heading(
        'New this week',
        matchSection
          ? 'Also went live in the last seven days.'
          : 'Live in the last seven days near campus.',
      ) + freshOnly.map(p => renderListingCard(p, site)).join('')
    : ''

  const nextSteps = opts.criteria
    ? `<p style="font-size:13.5px;color:#4a4a4a;line-height:1.7;margin:18px 0 18px;">
      Anything changed — budget, move-in, the area you want? Update what you're looking for and
      next week's matches follow it.
    </p>`
    : `<div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 20px;margin:18px 0 20px;">
      <div style="font-size:14px;font-weight:700;color:#1a1a1a;margin-bottom:6px;">Want this matched to you?</div>
      <div style="font-size:13px;color:#4a4a4a;line-height:1.6;margin-bottom:13px;">
        Tell us your budget, move-in date and how far from campus you'll go, and this email
        comes back scored against it instead of showing you everything.
      </div>
      ${emailChecklist([
        'Matches ranked, with the ways each one misses shown',
        'An email when a place that fits goes live',
        'Rent split worked out for you and your roommates',
      ], '#8C1D40')}
    </div>`

  const bannerCount = freshOnly.length || fresh.length

  return {
    subject,
    html: emailShell({
      banner: 'This week near campus',
      bannerSubject: matches.length
        ? `${formatCount(matches.length)} ${plural(matches.length, 'match', 'matches')} for you`
        : `${formatCount(bannerCount)} new ${plural(bannerCount, 'listing', 'listings')}`,
      tone: 'good',
      // The first new listing's photo. A student recognises a place before they
      // read its name, and this email's job is to get them to open a listing.
      hero: fresh[0]?.images?.[0] ?? matches[0]?.property.images?.[0],
      heroAlt: fresh[0]?.name ?? matches[0]?.property.name ?? '',
      body: `
    <p style="font-size:16px;font-weight:700;color:#1a1a1a;margin:0 0 12px;">Hey ${first},</p>
    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 20px;">
      Here's what changed near ASU in the last week.
    </p>
    ${emailStatRow(cells)}
    ${paceLine}
    ${matchSection}
    ${freshSection}
    ${nextSteps}
    <div style="margin-bottom:10px;">${emailButton({ label: 'Browse every place near campus', url: `${site}/homes` })}</div>
    <div>${emailButton({
      label: opts.criteria ? "Update what I'm looking for" : "Tell us what you're looking for",
      url: `${site}/looking`,
      secondary: true,
    })}</div>
    ${footer(opts)}`,
    }),
  }
}

// ── THE LANDLORD'S EMAIL ────────────────────────────────────────────────────

/**
 * The cheapest plan that actually fits them — not always the cheapest plan.
 *
 * Starter covers one property. Quoting it to a landlord with three in the
 * portal names a price that cannot do what the email is asking them to do, and
 * they find that out at the checkout. Same helper the activation emails use, so
 * the two campaigns cannot quote different numbers to the same person.
 */
function planBlock(propertyCount: number): string {
  const plan = PLANS[smallestTierFor(Math.max(1, propertyCount))]
  return `<div style="background:#faf9f6;border:1px solid #e8e4db;border-radius:10px;padding:16px 20px;margin-bottom:22px;">
      <div style="font-size:12px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">${propertyCount > 1 ? 'The cheapest plan that fits' : 'What it takes to be on the list'}</div>
      <div style="font-size:19px;font-weight:800;color:#1a1a1a;letter-spacing:-0.4px;margin-bottom:3px;">${esc(plan.name)} — ${esc(formatMonthly(plan.priceCents))}</div>
      <div style="font-size:12.5px;color:#6a6a6a;margin-bottom:13px;">${esc(plan.tagline)} Month to month, cancel any time.</div>
      ${emailChecklist([
        'Your place live to every student browsing HomeHive',
        '<strong>Unlimited inquiries</strong> — no per-lead fees, nothing to unlock',
        'Tenant screening, background and reference checks',
        'Tours students book themselves, straight into your calendar',
        'Leases, e-signature and online rent collection',
      ])}
    </div>`
}

function renderLandlordEmail(opts: RoundupEmailOpts): { subject: string; html: string } {
  const first = esc(opts.firstName || 'there')
  const site = opts.site
  const f = opts.facts
  const hidden = opts.hiddenPropertyCount ?? 0
  const waiting = opts.ownWaitingLeads ?? 0
  const many = hidden > 1
  const subscribe = `${site}/landlord/subscribe`

  const subject = subjectFor({ facts: f, waiting, many })

  // The stat row. Windowed figures first, then all-time — and every label says
  // which it is, so a reader can tell a week from a lifetime at a glance. A
  // zero still drops its row rather than printing.
  const cells: Array<[string, string]> = []
  if (f.newListingViews) cells.push(['Listing views this week', formatCount(f.newListingViews)])
  if (f.newRequests) cells.push(['Students who started looking this week', formatCount(f.newRequests)])
  if (f.newInquiries) cells.push(['Inquiries sent this week', formatCount(f.newInquiries)])
  if (f.newTours) cells.push(['Tours booked this week', formatCount(f.newTours)])
  if (f.totalRenters) cells.push(['Students who have inquired, all time', formatCount(f.totalRenters)])
  if (f.totalListingViews) cells.push(['Listing views, all time', formatCount(f.totalListingViews)])

  // The left-out line, and the whole argument of this email: a known amount of
  // demand divided by a known and small amount of supply. Stated only when both
  // halves are counted, and only while the supply really is small — above
  // `SCARCE_LISTING_CEILING` "the handful of listings that are live" is no
  // longer true and the sentence is dropped rather than stretched.
  const divided =
    f.newInquiries > 0 && f.liveListings > 0 && f.liveListings <= SCARCE_LISTING_CEILING
      ? `<p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 18px;">
      ${f.newInquiries === 1
        // "Those 1 inquiry" is what a template writes and no person does.
        ? `That <strong>one inquiry</strong> had`
        : `Those <strong>${formatCount(f.newInquiries)} inquiries</strong> had`}
      <strong>${formatCount(f.liveListings)} ${plural(f.liveListings, 'place', 'places')}</strong> to choose from —
      the ${plural(f.liveListings, 'one listing', 'handful of listings')} currently visible on HomeHive.
      ${many ? 'Your properties were' : 'Your property was'} not ${plural(f.liveListings, 'it', 'among them')}.
    </p>`
      : ''

  // Their own waiting inquiries. The strongest thing this email can say,
  // because it is about them and not the platform — and it already happened.
  const waitingLine =
    waiting > 0
      ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:9px;padding:13px 16px;margin-bottom:20px;font-size:13px;color:#92400e;line-height:1.6;">
      <strong>${formatCount(waiting)} ${plural(waiting, 'student has', 'students have')} inquired about your place</strong>
      through HomeHive in the last ${OWN_LEADS_WINDOW_DAYS} days.
      ${plural(waiting, 'That inquiry is', 'Those inquiries are')} sitting in your portal.
    </div>`
      : ''

  // The competition, shown rather than described. A landlord reads "three new
  // listings went live" as a statistic; they read three photographs of houses
  // near their own as something happening to them.
  const rivals = opts.newListings.slice(0, 3)
  const rivalCount = f.newListings || rivals.length
  const rivalSection = rivals.length
    ? heading(
        `${formatCount(rivalCount)} new ${plural(rivalCount, 'listing', 'listings')} went live this week`,
        'These are now in front of every student searching near campus.',
      ) + rivals.map(p => renderListingCard(p, site)).join('')
    : ''

  const hiddenLine = hidden
    ? `<p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 18px;">
      ${many
        ? `Your <strong>${formatCount(hidden)} properties</strong> are`
        : `<strong>${esc(opts.propertyName?.trim() || 'Your property')}</strong> is`}
      set up in your portal — details, photos, the lot — and
      ${many ? 'none of them are' : 'it is not'} visible on the public site. Listings go live to
      students once there's an active plan on the account, so right now
      ${many ? "they're" : "it's"} finished and private.
    </p>`
    : `<p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 18px;">
      You have a landlord account with nothing listed on it, so none of that demand had anywhere
      to land. Building a listing is free and takes about ten minutes — worth doing even if you
      decide later not to publish it.
    </p>`

  return {
    subject,
    html: emailShell({
      banner: 'This week near campus',
      bannerSubject: hidden
        ? many
          ? `${formatCount(hidden)} properties students can't see`
          : (opts.propertyName?.trim() || 'Your property is hidden')
        : 'Demand you have nothing listed for',
      tone: 'action',
      body: `
    <p style="font-size:16px;font-weight:700;color:#1a1a1a;margin:0 0 12px;">Hey ${first},</p>
    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 20px;">
      Here's what happened on HomeHive this week. Every number below is counted from the
      platform — none of it is a projection.
    </p>
    ${emailStatRow(cells)}
    ${divided}
    ${waitingLine}
    ${hiddenLine}
    ${rivalSection}
    <p style="font-size:13.5px;color:#4a4a4a;line-height:1.7;margin:0 0 18px;">
      <strong>HomeHive is ASU and Tempe only, on purpose.</strong> Everyone searching here wants
      housing near campus this year, so a listing reaches students who can actually sign —
      not a national audience three states away.
    </p>
    ${planBlock(hidden)}
    <div style="margin-bottom:10px;">${emailButton({
      label: hidden ? (many ? 'Make my listings visible' : 'Make my listing visible') : 'Add my place — free',
      url: hidden ? subscribe : `${site}/landlord/listings/new`,
    })}</div>
    <div>${emailButton({
      label: hidden ? 'Open my portal' : 'See the plans',
      url: hidden ? `${site}/landlord/dashboard` : subscribe,
      secondary: true,
    })}</div>
    ${footer(opts)}`,
    }),
  }
}

/** Subject + HTML for one recipient. */
export function renderWeeklyRoundup(opts: RoundupEmailOpts): { subject: string; html: string } {
  return opts.audience === 'renter' ? renderRenterEmail(opts) : renderLandlordEmail(opts)
}

/** Re-exported so the cron and the verify script cannot drift on the cost basis. */
export { monthlyCost }
