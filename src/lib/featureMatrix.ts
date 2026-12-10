/**
 * Everything HomeHive does, and which side of the money line it sits on.
 *
 * The product grew faster than the page that explains it. "What do I actually
 * get, and what does it cost" was spread across the pricing page's two short
 * lists, the plan definitions in `landlordPlans.ts`, the paywall copy in
 * `landlordAccess.ts` and a landlord's own experience of clicking a locked nav
 * item — four sources that could, and did, disagree. A landlord deciding
 * whether to sign up deserves one page, and that page needs one list.
 *
 * ── Why the free/paid flag is checkable rather than written ──────────────────
 *
 * Claiming a feature is free on a public page while the portal locks it is the
 * single worst failure this file could have: it is a promise we break in the
 * first thirty seconds of use. So every landlord feature that lives at a portal
 * path carries that path, and `assertMatrixMatchesAccess()` walks the whole
 * list asking `isFreeLandlordPath` whether the gate agrees. `npm run
 * verify:features` runs it, so moving the paywall without moving the marketing
 * fails the build rather than the trust.
 *
 * ── What may be written here ─────────────────────────────────────────────────
 *
 * Descriptions of software that exists in this repository, and nothing else. No
 * figures, no "landlords save X hours", no comparison to a competitor, no
 * roadmap. A feature gets a line here when it has a page or a route; the line
 * says what it does in the words of the person using it.
 *
 * Prices are NOT in this file. `landlordPlans.ts` is the one price list in the
 * app (`npm run verify:pricing` guards it) and the features page interpolates
 * from it.
 */

import { isFreeLandlordPath, FREE_PROPERTY_LIMIT } from './landlordAccess'

export type Audience = 'student' | 'landlord'

/** `free` needs no plan at all. `plan` is included in every paid tier. */
export type Access = 'free' | 'plan'

export type Feature = {
  id: string
  label: string
  /** One sentence, in the user's words, about what it does. */
  detail: string
  access: Access
  /**
   * The portal path this feature lives at, when it has one.
   *
   * Present so `assertMatrixMatchesAccess` can hold the claim against the
   * actual gate. A feature with no single path — "your listing is public", say
   * — legitimately omits it and is simply not cross-checked.
   */
  path?: string
  /** Shipped recently enough to be worth pointing at. */
  isNew?: boolean
}

export type FeatureGroup = {
  id: string
  label: string
  /** Why this group of features exists, one sentence. */
  blurb: string
  audience: Audience
  features: Feature[]
}

// ─── STUDENTS ─────────────────────────────────────────────────────────────────
//
// Every row is free and always will be. That is a brand promise, not a trial:
// the marketplace only works if students show up, and the moment we charge
// them we are just another rental site. The pricing page says so in those
// words; this list is what the promise covers.

const STUDENT_GROUPS: FeatureGroup[] = [
  {
    id: 'student-find',
    label: 'Finding a place',
    blurb: 'Everything you need to find housing near ASU, without an account and without a fee.',
    audience: 'student',
    features: [
      { id: 'browse', label: 'Browse every listing', detail: 'All live listings, filterable by rent, bedrooms, distance to campus and move-in date.', access: 'free' },
      { id: 'map', label: 'Map search', detail: 'See how far each place really is from campus before you message anybody.', access: 'free' },
      { id: 'saved', label: 'Shortlist and share', detail: 'Save places you like and send the list to the people you want to live with.', access: 'free' },
      { id: 'split', label: 'Rent-split maths', detail: 'What each roommate actually pays, worked out on your shortlist.', access: 'free' },
      { id: 'faq', label: 'Listing Q&A', detail: 'Questions answered on the listing page by the owner, so you are not the fourth person to ask.', access: 'free' },
      { id: 'looking', label: 'Tell us what you need', detail: 'Post what you are looking for and get matched to places as they come up.', access: 'free' },
      { id: 'alerts', label: 'New listing follow-ups', detail: 'An email when something new matches what you asked for — never to tell you nothing happened.', access: 'free' },
    ],
  },
  {
    id: 'student-move',
    label: 'Getting in, and living there',
    blurb: 'Tours, paperwork and rent, in the same place you found the listing.',
    audience: 'student',
    features: [
      { id: 'inquire', label: 'Unlimited inquiries', detail: 'Ask about as many places as you like. No application fee to enquire.', access: 'free' },
      { id: 'tours', label: 'Book your own tour', detail: 'Pick a slot from the owner’s real availability and get a calendar invite.', access: 'free' },
      { id: 'roommates', label: 'Roommate matching', detail: 'Find people to live with, and apply as a group without losing track of who is in.', access: 'free' },
      { id: 'sign', label: 'Sign your lease online', detail: 'Read, sign and keep a copy. Amendments and renewals arrive the same way.', access: 'free' },
      { id: 'pay', label: 'Pay rent online', detail: 'Card or bank transfer, split with roommates, with a receipt every time.', access: 'free' },
      { id: 'portal', label: 'Your resident portal', detail: 'Your lease, your balance, your maintenance requests and every receipt, in one place.', access: 'free' },
      { id: 'student-moveout', label: 'Move-out report', detail: 'Room-by-room condition with photos, and deposit maths you can check line by line.', access: 'free' },
    ],
  },
]

// ─── LANDLORDS ────────────────────────────────────────────────────────────────

const LANDLORD_GROUPS: FeatureGroup[] = [
  {
    id: 'build',
    label: 'Build and publish — free',
    blurb:
      `Up to ${FREE_PROPERTY_LIMIT} properties, the whole editor, and a listing live in front of `
      + 'students. No card, no trial clock.',
    audience: 'landlord',
    features: [
      { id: 'listings', label: 'Full listing editor', detail: 'Photos, floor plan, rent, bedrooms, utilities, availability, house rules — all of it.', access: 'free', path: '/landlord/listings' },
      { id: 'publish', label: 'Publish to students', detail: 'Your listing goes live on the public site and into search results immediately. Publishing is free.', access: 'free' },
      { id: 'preview', label: 'Preview before you publish', detail: 'See the exact page a student will see, on a phone and on a desktop.', access: 'free', path: '/landlord/listings' },
      { id: 'status', label: 'Live, rented or paused', detail: 'Take it down, mark it rented, or keep it showing after it rents — your call, any time.', access: 'free', path: '/landlord/listings' },
      { id: 'listing-faq', label: 'Per-listing Q&A', detail: 'Answer the questions every renter asks once, on the listing itself.', access: 'free', path: '/landlord/listings' },
      { id: 'byroom', label: 'Rent by the room', detail: 'Price and open rooms individually when you are filling a house one bed at a time.', access: 'free', path: '/landlord/listings' },
    ],
  },
  {
    id: 'market',
    label: 'Market your place — free',
    blurb:
      'A free listing nobody sees is a dead end, so the tools that get it seen are free too. '
      + 'You know which laundry room has a board; this is the kit for it.',
    audience: 'landlord',
    features: [
      {
        id: 'share-pack', label: 'Share pack', isNew: true, access: 'free', path: '/landlord/promote',
        detail: 'Paste-ready posts for housing groups, DMs, a forwardable email and a text — written as you, built from your listing so nothing on them can contradict it.',
      },
      {
        id: 'printables', label: 'Printable flyers and table tents', isNew: true, access: 'free', path: '/landlord/promote',
        detail: 'A campus flyer with eight tear-off tabs, a half-sheet handout and a fold-up table tent, at real paper size with a QR code that stays sharp at any printer resolution.',
      },
      {
        id: 'share-links', label: 'Tracked share links', isNew: true, access: 'free', path: '/landlord/promote/links',
        detail: 'One short link per place you post, so you can see which post actually sent people instead of every arrival reading as "direct".',
      },
      {
        id: 'channel-read', label: 'Which channel is working', isNew: true, access: 'free', path: '/landlord/promote/links',
        detail: 'Arrivals per channel over 30 or 90 days, and a named best channel once there is enough traffic to honestly call one.',
      },
    ],
  },
  {
    id: 'demand',
    label: 'Renters and demand',
    blurb: 'Everyone who asks about your place, and the work of turning them into a signed lease.',
    audience: 'landlord',
    features: [
      // Free, and the one row in this group that is. A free listing really does
      // collect real inquiries and really does email the owner about each one —
      // with the renter's details masked. Leaving this out would undersell the
      // free tier; overstating it would be worse, so the masking is named.
      { id: 'lead-teaser', label: 'Inquiry alerts', detail: 'An email the moment a student enquires, free. Their name, email and phone stay masked until you are on a plan.', access: 'free' },
      { id: 'leads', label: 'Every lead, in full', detail: 'Name, email, phone and move-in date on every inquiry. No per-lead charge, however many arrive.', access: 'plan', path: '/landlord/leads' },
      { id: 'nba', label: 'Next best action', detail: 'Your follow-ups ranked by where each renter is in the funnel, so you work the list rather than remember it.', access: 'plan', path: '/landlord/leads' },
      { id: 'comments', label: 'Public listing questions', detail: 'Reply once to a question on your listing and every future renter sees the answer.', access: 'plan', path: '/landlord/comments' },
      { id: 'calendar', label: 'Tours and calendar', detail: 'Publish slots; students book without messaging you. Invites and reminders go out on their own.', access: 'plan', path: '/landlord/calendar' },
      { id: 'group', label: 'Roommate groups', detail: 'Group applications kept together, per-room pricing, and the rent split worked out for them.', access: 'plan', path: '/landlord/roommates' },
      { id: 'screening', label: 'Screening and background checks', detail: 'Credit and background checks on applicants and co-signers, reference emails, income-to-rent scoring.', access: 'plan', path: '/landlord/background-checks' },
      { id: 'performance', label: 'Listing performance', detail: 'Who looked and left, where they came from, and your rent against comparable listings near campus.', access: 'plan', path: '/landlord/performance' },
    ],
  },
  {
    id: 'tenancy',
    label: 'Leases and residents',
    blurb: 'The paperwork and the people, from signature to move-out.',
    audience: 'landlord',
    features: [
      { id: 'leases', label: 'Leases and e-signature', detail: 'Generate a lease, send it for signature, keep every document on the tenancy.', access: 'plan', path: '/landlord/leases' },
      { id: 'amendments', label: 'Amendments', detail: 'Add, change or remove a charge mid-tenancy, signed by the tenant, with the charge list checked rather than typed.', access: 'plan', path: '/landlord/leases' },
      { id: 'renewals', label: 'Renewals', detail: 'Every lease ending ranked by how little time is left, with an offer the tenant accepts in one click.', access: 'plan', path: '/landlord/renewals' },
      { id: 'tenants', label: 'Tenant records', detail: 'Contact details, lease dates, balance to date, and their own portal for rent and documents.', access: 'plan', path: '/landlord/tenants' },
      { id: 'activity', label: 'Activity feed', detail: 'Rent as it settles, every email we sent and whether it bounced, sign-ins, new leads, booked tours.', access: 'plan', path: '/landlord/activity' },
      { id: 'moveout', label: 'Move-out inspections', detail: 'Room-by-room condition with photos, charges split per tenant to the cent, and a report the tenant can read.', access: 'plan', path: '/landlord/inspections' },
    ],
  },
  {
    id: 'money',
    label: 'Rent and money',
    blurb: 'Collecting it, chasing it, and knowing exactly what you are owed.',
    audience: 'landlord',
    features: [
      { id: 'collect', label: 'Online rent collection', detail: 'Card and bank transfer, part payments, roommate splits, with a receipt and a breakdown every time.', access: 'plan', path: '/landlord/financials' },
      { id: 'arrears', label: 'What you are owed', detail: 'Arrears by property, by lease and by month, with every failed payment on the record rather than missing.', access: 'plan', path: '/landlord/financials' },
      { id: 'latefees', label: 'Late fees by rule', detail: 'Applied on a rule you set, explained to the tenant, and waivable with the tenant told why.', access: 'plan', path: '/landlord/financials' },
      { id: 'utilities', label: 'Utilities and extra charges', detail: 'Declared once on the plan and billed as a delta, so settled rent is never silently re-written.', access: 'plan', path: '/landlord/financials' },
      { id: 'expenses', label: 'Expenses and NOI', detail: 'The cost side per property, capital separated from running costs, so the number at the bottom is real.', access: 'plan', path: '/landlord/financials' },
      { id: 'reminders', label: 'Rent reminders', detail: 'Before-due and overdue emails on a schedule, with delivery, open and bounce state per tenant.', access: 'plan', path: '/landlord/reminders' },
    ],
  },
  {
    id: 'ops',
    label: 'Running the property',
    blurb: 'Upkeep, the portfolio view, and the parts you would rather not do by hand.',
    audience: 'landlord',
    features: [
      { id: 'dashboard', label: 'Portfolio overview', detail: 'Every property on one screen: what needs doing today, what is filled, what is owed.', access: 'plan', path: '/landlord/dashboard' },
      { id: 'maintenance', label: 'Maintenance and upgrades', detail: 'One work list per property by priority and status, estimated against actual spend.', access: 'plan', path: '/landlord/maintenance' },
      { id: 'tenant-visible', label: 'Tell residents what is happening', detail: 'Share a work item with the tenants it affects, and tell them when it is done — without showing them what it cost.', access: 'plan', path: '/landlord/maintenance' },
      { id: 'automations', label: 'Automations', detail: 'Auto-replies to new inquiries, tour and rent sequences, triggers on lead stage changes.', access: 'plan', path: '/landlord/automations' },
      { id: 'custom', label: 'Message templates', detail: 'Your own wording on the messages that go out, with the renter and property filled in.', access: 'plan', path: '/landlord/customizations' },
    ],
  },
]

export const FEATURE_GROUPS: FeatureGroup[] = [...LANDLORD_GROUPS, ...STUDENT_GROUPS]

export const groupsFor = (audience: Audience): FeatureGroup[] =>
  FEATURE_GROUPS.filter(g => g.audience === audience)

export const allFeatures = (): Feature[] => FEATURE_GROUPS.flatMap(g => g.features)

/** How many landlord features need no plan, for the "free" headline count. */
export function countBy(audience: Audience, access: Access): number {
  return groupsFor(audience).flatMap(g => g.features).filter(f => f.access === access).length
}

// ─── THE GUARD ────────────────────────────────────────────────────────────────

export type MatrixProblem = { feature: string; path: string; claimed: Access; gate: Access }

/**
 * Every landlord feature's claim, held against the portal's actual gate.
 *
 * `isFreeLandlordPath` is the one decider for what a landlord with no plan may
 * open. If this page says a feature is free and that function disagrees, the
 * public page is lying about the product — so the mismatch is returned rather
 * than reasoned about, and `npm run verify:features` turns it into a failure.
 */
export function matrixProblems(): MatrixProblem[] {
  const problems: MatrixProblem[] = []
  for (const group of groupsFor('landlord')) {
    for (const f of group.features) {
      if (!f.path) continue
      const gate: Access = isFreeLandlordPath(f.path) ? 'free' : 'plan'
      if (gate !== f.access) {
        problems.push({ feature: f.id, path: f.path, claimed: f.access, gate })
      }
    }
  }
  return problems
}

export function assertMatrixMatchesAccess(): void {
  const problems = matrixProblems()
  if (!problems.length) return
  throw new Error(
    'featureMatrix disagrees with landlordAccess:\n'
    + problems
      .map(p => `  ${p.feature} (${p.path}): page says "${p.claimed}", the portal gate says "${p.gate}"`)
      .join('\n'),
  )
}
