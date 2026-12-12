/**
 * The welcome letter to a landlord on HomeHive.
 *
 * ── What this email is for ────────────────────────────────────────────────
 *
 * One email, sent once, to everybody who has a landlord account. It is long on
 * purpose. The existing activation sequence (`landlordActivationEmails.ts`) is
 * a nudge — three short notes that assume the reader already knows what
 * HomeHive is. This does the opposite job: it assumes they signed up, never got
 * the full picture, and cannot currently tell you what the product does beyond
 * "a listing site". Length is the point, because the thing being explained is a
 * whole pipeline and a one-liner has been tried.
 *
 * ── Why it opens with their situation, not our features ───────────────────
 *
 * A landlord near campus is almost never renting "a property". They are in one
 * of four specific situations, and the product models all four as real listing
 * types (`listingDrafts.ts` → `POST_KINDS`, `properties.listing_type`):
 *
 *   • subleasing a spot for a semester or a summer
 *   • handing a lease off for good to someone who takes it over
 *   • renting bedrooms out one at a time
 *   • renting the whole place to one person or one group
 *
 * and, cutting across all four, `posted_as: 'manager'` — an agent listing on
 * behalf of an owner. Most rental software only has a door for the last of
 * these, so a landlord sitting on the first two assumes we cannot help them.
 * Naming their exact situation back to them is the single highest-leverage
 * paragraph in the email, which is why it comes before anything about us.
 *
 * ── Persuasion, and the line this will not cross ──────────────────────────
 *
 * This is unapologetically a sales email: it anchors the list price before the
 * discount, it future-paces what happens after they list, it answers objections
 * before they are raised, it closes with a real deadline, and the highest-read
 * line after the subject — the PS — carries the offer.
 *
 * What it does not do is invent anything. Every number comes from
 * `getPlatformStats`, counted live, and drops out of the email entirely when it
 * is zero rather than appearing as a zero. Every feature named is one that
 * exists. The discount is a real Stripe promotion code off the real list price,
 * never an inflated was-price. The scarcity is a date the code genuinely stops
 * working on. Each of those would be easier to fake and each would cost more
 * than it earned, because the reader is being asked to put their own house on
 * the platform and they will check.
 */
import {
  emailShell,
  emailButton,
  emailChecklist,
  emailStatRow,
  esc,
} from '@/lib/emailShell'
import { formatCount, formatFloor, type PlatformStats } from '@/lib/platformStats'
import { PLANS, PLAN_ORDER, formatMonthly, formatUsd, smallestTierFor, type PlanTier } from '@/lib/landlordPlans'
import {
  INTRO_OFFER,
  introPriceCents,
  introPriceLabel,
  listPriceLabel,
  introSavingsCents,
  offerDaysLeft,
  offerEndsLabel,
  offerIsOpen,
} from '@/lib/landlordIntroOffer'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'

/** The opt-out bucket. Shares `email_opt_outs` with the rest of our marketing. */
export const WELCOME_CATEGORY = 'landlord_welcome'

/**
 * Who the letter is from.
 *
 * A person, not a department, and that is load-bearing rather than decorative.
 * The whole letter is written in the first person — it offers to look at their
 * photos, it says a reply "comes to me, not to a ticket queue" — and signing
 * that "The HomeHive team" undoes it in one line: the reader is being asked to
 * trust a specific human's judgement about their house, and a committee cannot
 * give them that. The address here is the one Resend sets as `replyTo`, so the
 * promise that a reply reaches somebody is literally true.
 */
export const SENDER = {
  name: 'Heran',
  org: 'HomeHive',
  replyTo: 'landlord@homehive.live',
} as const

export type WelcomeEmailOpts = {
  to: string
  firstName: string
  site: string
  stats: PlatformStats
  /** Properties they have already built, published or not. */
  propertyCount: number
  /** Of those, how many are invisible for want of an active plan. */
  hiddenCount: number
  /** Inquiries their own listings have already taken. Never invented. */
  ownLeads: number
  /** Fixed in the caller so every figure in one send agrees. */
  now?: Date
}

// ─── PIECES ──────────────────────────────────────────────────────────────────

const P = (html: string, size = 14): string =>
  `<p style="font-size:${size}px;color:#4a4a4a;line-height:1.75;margin:0 0 17px;">${html}</p>`

const H = (text: string): string =>
  `<h2 style="font-size:16.5px;font-weight:800;color:#1a1a1a;letter-spacing:-0.3px;margin:26px 0 11px;">${esc(text)}</h2>`

/** A thin rule, for separating the long middle into readable movements. */
const RULE = `<div style="height:1px;background:#eee;margin:26px 0;"></div>`

/**
 * One of the four situations, as a card.
 *
 * Titled in the product's own words — the label on the card is the label on the
 * form they will meet — so the email and the form do not sound like two
 * different companies.
 */
function situation(glyph: string, title: string, body: string): string {
  return `<div style="border-left:3px solid #FFC627;background:#fffdf6;padding:13px 16px;margin-bottom:11px;border-radius:0 8px 8px 0;">
    <div style="font-size:14px;font-weight:700;color:#1a1a1a;margin-bottom:5px;">${glyph} ${esc(title)}</div>
    <div style="font-size:13px;color:#5a5a5a;line-height:1.65;">${body}</div>
  </div>`
}

/** The demand figures. Anything zero is dropped rather than shown as a zero. */
function demandCells(stats: PlatformStats): Array<[string, string]> {
  const cells: Array<[string, string]> = []
  if (stats.topListingLeads) cells.push(['Inquiries one HomeHive listing has taken', formatCount(stats.topListingLeads)])
  if (stats.distinctRenters) cells.push(['ASU & Tempe renters who have inquired', formatFloor(stats.distinctRenters)])
  if (stats.siteVisits) cells.push(['Listing views so far', formatFloor(stats.siteVisits)])
  return cells
}

/**
 * The price block: list price first, then the founding rate under it.
 *
 * Anchoring, done honestly. The struck-through figure is what Stripe charges
 * today and has charged all along — it is not a was-price invented to make the
 * discount look bigger, which is both the oldest trick in retail and, in the
 * US, an FTC matter. Half of a true price is persuasive enough.
 *
 * The tier shown is the cheapest one that actually *fits* them. Quoting Starter
 * to a landlord with three properties quotes a price that cannot do what the
 * email is asking them to do, and they find that out at the checkout.
 */
function priceBlock(propertyCount: number): string {
  const tier: PlanTier = smallestTierFor(Math.max(1, propertyCount))
  const def = PLANS[tier]
  const saving = introSavingsCents(tier)

  const otherTiers = PLAN_ORDER
    .filter(t => t !== tier)
    .map(t => `<tr>
        <td style="font-size:12.5px;color:#6a6a6a;padding:5px 0;">${esc(PLANS[t].name)} <span style="color:#9b9b9b;">· ${esc(String(PLANS[t].propertyLimit >= 1000 ? 'unlimited' : PLANS[t].propertyLimit))} propert${PLANS[t].propertyLimit === 1 ? 'y' : 'ies'}</span></td>
        <td style="font-size:12.5px;color:#6a6a6a;padding:5px 0;text-align:right;white-space:nowrap;">
          <s style="color:#b9b9b9;">${esc(listPriceLabel(t))}</s>
          &nbsp;<strong style="color:#1a1a1a;">${esc(introPriceLabel(t))}</strong>
        </td>
      </tr>`)
    .join('')

  return `<div style="background:#1a1a1a;border-radius:12px;padding:22px 24px;margin-bottom:18px;">
    <div style="font-size:11px;font-weight:700;color:#FFC627;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;">
      ${esc(INTRO_OFFER.name)} · ${INTRO_OFFER.percentOff}% off for ${INTRO_OFFER.months} months
    </div>
    <div style="font-size:13px;color:#c9c9c9;margin-bottom:6px;">${esc(def.name)} — ${esc(def.tagline)}</div>
    <div style="margin-bottom:8px;">
      <s style="font-size:17px;color:#8a8a8a;">${esc(listPriceLabel(tier))}</s>
      <span style="font-size:31px;font-weight:800;color:#fff;letter-spacing:-1px;margin-left:9px;">${esc(formatUsd(introPriceCents(tier)))}</span>
      <span style="font-size:13px;color:#9b9b9b;">/month</span>
    </div>
    <div style="font-size:12.5px;color:#c9c9c9;line-height:1.6;">
      For your first ${INTRO_OFFER.months} months, then ${esc(formatMonthly(def.priceCents))} — the normal rate, which is
      what it has always been. You keep <strong style="color:#FFC627;">${esc(formatUsd(saving))}</strong>
      over the discounted run. Month to month the whole way; cancel whenever and you keep access to the end of the period.
    </div>
    ${otherTiers ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #333;margin-top:15px;padding-top:4px;">
      <tr><td colspan="2" style="font-size:10.5px;color:#8a8a8a;text-transform:uppercase;letter-spacing:0.7px;padding:9px 0 2px;">The same discount on every tier</td></tr>
      ${otherTiers}
    </table>` : ''}
  </div>`
}

/** The code, set apart so it survives being skimmed. */
function codeBlock(open: boolean, daysLeft: number): string {
  // Keyed on `open`, not on the day count: the last day is a day on which the
  // offer is open and zero days remain, and reading "0" as "over" would drop
  // the urgency line on the one day it is most true.
  const urgency = !open
    ? ''
    : daysLeft === 0
      ? `<strong>Today is the last day</strong> to use it.`
      : daysLeft <= 14
        ? `<strong>${daysLeft} day${daysLeft === 1 ? '' : 's'} left</strong> — it stops working after ${esc(offerEndsLabel())}.`
        : `It is good until <strong>${esc(offerEndsLabel())}</strong>, and then it stops working.`

  return `<div style="border:2px dashed #d4c9b0;border-radius:10px;padding:15px 18px;text-align:center;margin-bottom:20px;background:#faf9f6;">
    <div style="font-size:11px;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.9px;margin-bottom:6px;">Your code</div>
    <div style="font-size:23px;font-weight:800;color:#8C1D40;letter-spacing:2px;margin-bottom:7px;">${esc(INTRO_OFFER.code)}</div>
    <div style="font-size:12.5px;color:#6a6a6a;line-height:1.6;">
      Applied for you if you use the button below. ${urgency}
    </div>
  </div>`
}

// ─── THE EMAIL ───────────────────────────────────────────────────────────────

export function renderWelcomeEmail(opts: WelcomeEmailOpts): { subject: string; html: string } {
  const first = esc(opts.firstName || 'there')
  const { site, stats, propertyCount, hiddenCount, ownLeads } = opts
  const now = opts.now ?? new Date()
  const daysLeft = offerDaysLeft(now)
  const open = offerIsOpen(now)
  const tier = smallestTierFor(Math.max(1, propertyCount))

  // Checkout applies the code itself when they arrive this way, so the offer
  // does not depend on anybody remembering to type it into a box.
  const subscribe = `${site}/landlord/subscribe?offer=${encodeURIComponent(INTRO_OFFER.code)}`
  const newListing = `${site}/landlord/listings/new`

  const built = propertyCount > 0
  const hidden = hiddenCount > 0

  // The subject leads with the offer, not with a greeting. "Welcome to
  // HomeHive" is a subject that has been in everyone's inbox a thousand times
  // and tells them nothing they did not know; the discount and the deadline are
  // the only genuinely new information we have.
  const subject = built
    ? `${INTRO_OFFER.percentOff}% off your first ${INTRO_OFFER.months} months — and ${hidden ? (hiddenCount === 1 ? 'your listing goes live' : 'your listings go live') : 'your place goes live'}`
    : `Welcome to HomeHive — ${INTRO_OFFER.percentOff}% off your first ${INTRO_OFFER.months} months`

  const body = `
    <p style="font-size:16px;font-weight:700;color:#1a1a1a;margin:0 0 14px;">Hi ${first},</p>

    ${P(`Thank you for signing up to HomeHive — genuinely. I want to use this one email to explain
      properly what you have access to, because "a listing site" undersells it by a long way, and
      then to make you an offer I would rather you had than not.`)}

    ${P(`First, the thing that makes the rest of it work: <strong>HomeHive is ASU and Tempe only,
      and that is deliberate.</strong> The instinct is that a smaller audience must be a worse one.
      It is the reverse. Every single renter browsing here is looking for housing near campus for
      this academic year, so your place is not competing for attention against an entire metro — it
      is in front of the few hundred people who can actually sign a lease down the road from you.
      That focus is why the inquiry numbers below look the way they do.`)}

    ${emailStatRow(demandCells(stats))}
    ${demandCells(stats).length ? P(`<span style="color:#9b9b9b;font-size:12px;">Counted live from the
      platform as it stands today, not projections. What your own place does depends on your price,
      your photos and how close you are to campus — this is what the demand side looks like.</span>`, 13) : ''}

    ${hidden ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:9px;padding:14px 17px;margin-bottom:20px;font-size:13.5px;color:#92400e;line-height:1.65;">
      <strong>One thing you may not know about your own account:</strong>
      ${hiddenCount === 1 ? 'the property you built is' : `the ${hiddenCount} properties you built are`}
      finished in your portal but <strong>not visible on the public site.</strong> Nothing is in a
      review queue — HomeHive shows a listing to students only while there is an active plan on the
      account. ${hiddenCount === 1 ? 'It goes' : 'They go'} live the minute there is one.
    </div>` : ''}

    ${ownLeads > 0 ? `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:9px;padding:14px 17px;margin-bottom:20px;font-size:13.5px;color:#166534;line-height:1.65;">
      <strong>${formatCount(ownLeads)} ${ownLeads === 1 ? 'student has' : 'students have'} already inquired about your place</strong>
      through HomeHive. Those inquiries are sitting in your portal with full contact details.
    </div>` : ''}

    ${RULE}

    ${H('Whatever you are renting out, there is a door for it')}

    ${P(`This is where most rental software fails people near a campus. It assumes you are renting a
      whole house for twelve months to one family, and if you are not, you are stuck writing a
      Facebook post. HomeHive treats all of these as proper listing types, with the right fields,
      the right dates and the right audience:`)}

    ${situation('🗓️', 'Sublease your place for a semester or a summer',
      `You are on the lease, you are leaving for a term, study abroad or an internship, and you need
       someone to cover your spot. Subleases get a <strong>start and end date</strong> rather than a
       vague "available soon", because a sublease with no end date gets no replies — and they are
       priced <strong>per room</strong>, not as a one-bedroom home. We also ask up front whether your
       landlord has signed off, since that is the thing that actually decides whether a sublet can
       close.`)}

    ${situation('🔁', 'Hand your lease off for good',
      `A lease transfer, where someone takes the whole thing over and you walk away clean. It is its
       own listing type, so the term you are handing over is the term we advertise, and the people
       who reply know they are taking on a lease rather than renting a room. Screening matters most
       here — you are not picking a tenant, you are picking a <em>replacement for yourself</em> — so
       the background and reference checks are the same ones a property manager would run.`)}

    ${situation('🛏️', 'Rent bedrooms out one at a time',
      `Whether you live there and have a room going, or you own the place and let it by the room.
       Listings in by-room mode advertise the <strong>price of a room</strong>, which is the number a
       student searches on, and we keep the house's total bedroom count separate from how many you
       are actually offering so the listing never misrepresents itself.`)}

    ${situation('🏠', 'Rent the whole place to one person or one group',
      `The standard full-year or academic-year lease, to a family, a single renter, or a group of
       students signing together. Co-signers are handled as first-class — each one gets their own
       background check and the income-to-rent maths accounts for them — which for student housing
       is usually the difference between an application you can approve and one you cannot.`)}

    ${P(`<strong>And if you are an agent or a manager rather than the owner:</strong> say so when you
      list, and the listing is posted on the owner's behalf under your account. You keep every
      property in one dashboard with per-property reporting, and on the top tier there are unlimited
      team seats, so the people who show the places can work in the same account as the person who
      signs the leases.`)}

    ${RULE}

    ${H('What actually happens after you list')}

    ${P(`A listing is the first five percent. The reason this is worth a plan rather than a free
      classified post is everything that happens after a student replies — the part that normally
      costs you a weekend of texting:`)}

    ${emailChecklist([
      '<strong>Every inquiry is yours, with contact details.</strong> No per-lead fees, nothing to unlock, no commission if a lease is signed. However many students ask, you get all of them.',
      '<strong>Screening and background checks.</strong> Credit and background, employment and previous-landlord reference verification, income-to-rent scoring, and co-signers checked separately.',
      '<strong>Tours students book themselves.</strong> Publish your availability; they pick a slot. Confirmations, calendar invites and reminders go out without you writing a message.',
      '<strong>Leases, e-signature and amendments.</strong> Generate it, send it for signature, and keep every document on the tenancy record. Renewals go out as an offer the tenant answers with one click.',
      '<strong>Rent collected online.</strong> Card or bank transfer, automatic receipts, your own late-fee rules, and reminders before rent is due instead of an awkward text after it.',
      '<strong>Maintenance and move-out.</strong> Track work orders and what they cost per property, then run the move-out inspection with per-tenant charge splits and the deposit reconciled against them.',
      '<strong>You can see what is working.</strong> Per-property inquiry funnels, view trends, and a money view by property and by lease — so a listing that is not performing tells you which step is broken.',
    ], '#8C1D40')}

    ${P(`Building a listing costs nothing, by the way. You can put your place in, see exactly how it
      looks, and decide afterwards — a plan is only what makes it visible to students.`)}

    ${RULE}

    ${H('The offer')}

    ${P(`Here is why I am writing now rather than in March. HomeHive is early, there are not many
      places live yet, and the landlords who come in at this stage are the ones the platform gets
      built around. I would rather have you here at half price than not here at full price, so:`)}

    ${priceBlock(propertyCount)}
    ${codeBlock(open, daysLeft)}

    ${P(`${esc(INTRO_OFFER.code)} takes <strong>${INTRO_OFFER.percentOff}% off every tier for ${INTRO_OFFER.months} months</strong>.
      It is a real discount off the real list price — the struck-through figures above are what the
      plans cost today and have cost all along, not a number inflated to make this look bigger. After
      ${INTRO_OFFER.months} months it renews at the normal rate, and you can cancel before then from
      your billing page in two clicks.`)}

    <div style="margin-bottom:11px;">${emailButton({
      label: built && hidden
        ? `Publish my ${hiddenCount === 1 ? 'listing' : 'listings'} at ${INTRO_OFFER.percentOff}% off`
        : `Claim ${INTRO_OFFER.percentOff}% off and go live`,
      url: subscribe,
    })}</div>
    <div style="margin-bottom:20px;">${emailButton({
      label: built ? 'Open my portal' : 'Add my place first — free',
      url: built ? `${site}/landlord/dashboard` : newListing,
      secondary: true,
    })}</div>

    ${H('The things you are probably wondering')}

    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin-bottom:6px;">
      ${[
        ['Do students pay anything?',
         'No. Renters use HomeHive free, which is the only reason there are renters here. Your plan is the only fee on the platform.'],
        ['Is there a commission on a signed lease?',
         'None. The plan is the whole cost, whether you sign one lease or five.'],
        ['What if I am not sure I will rent it out?',
         'Build the listing anyway — it is free, and nothing publishes or charges until you pick a plan.'],
        ['Can I cancel?',
         'Any time, from your billing page. You keep access until the period you paid for ends, and your listings simply stop showing to students after that.'],
        ['What if my place is already rented?',
         'Then ignore all of this with my blessing, and unsubscribe at the bottom so I stop writing. If it is rented through next year, come back when it is not.'],
      ].map(([q, a]) => `<tr><td style="padding:0 0 13px;">
        <div style="font-size:13.5px;font-weight:700;color:#1a1a1a;margin-bottom:3px;">${esc(q)}</div>
        <div style="font-size:13px;color:#5a5a5a;line-height:1.65;">${esc(a)}</div>
      </td></tr>`).join('')}
    </table>

    ${P(`If you would rather just ask me something, reply to this email — it comes to me, not to a
      ticket queue. If you want me to look at your listing before it goes live and tell you honestly
      what I would change about the price or the photos, I will do that too; it is the single
      highest-return thing I can do for a new landlord here.`)}

    ${P(`Welcome aboard, and thank you for taking a chance on something this new.`)}

    <p style="font-size:14px;color:#4a4a4a;line-height:1.7;margin:0 0 4px;">— ${esc(SENDER.name)}</p>
    <p style="font-size:12.5px;color:#9b9b9b;margin:0 0 20px;">
      ${esc(SENDER.org)}<br />
      <a href="mailto:${esc(SENDER.replyTo)}" style="color:#8C1D40;">${esc(SENDER.replyTo)}</a>
    </p>

    <div style="background:#faf9f6;border-left:3px solid #8C1D40;padding:13px 17px;font-size:13px;color:#4a4a4a;line-height:1.7;border-radius:0 8px 8px 0;">
      <strong>PS —</strong> the code is <strong>${esc(INTRO_OFFER.code)}</strong>,
      it is ${INTRO_OFFER.percentOff}% off for ${INTRO_OFFER.months} months on any tier${
        open ? `, and it stops working on ${esc(offerEndsLabel())}` : ''
      }. ${
        hidden
          ? `${hiddenCount === 1 ? 'Your listing is' : 'Your listings are'} already built — this is genuinely a two-minute job from here.`
          : `Building the listing is free, so you can see the whole thing before you decide.`
      }
      <a href="${subscribe}" style="color:#8C1D40;font-weight:700;">Use it here.</a>
    </div>

    <p style="margin:22px 0 0;font-size:12px;color:#9b9b9b;line-height:1.65;border-top:1px solid #eee;padding-top:14px;">
      You are getting this because you created a landlord account on HomeHive. It is a one-off —
      there is no sequence behind it.
      <a href="${unsubscribeUrl(site, opts.to, WELCOME_CATEGORY)}" style="color:#6a6a6a;text-decoration:underline;">Unsubscribe</a>
      and we will stop emailing you about listing. Anything to do with a tenancy — rent receipts,
      leases, maintenance — is unaffected.
    </p>`

  return {
    subject,
    html: emailShell({
      banner: `${INTRO_OFFER.name} · ${INTRO_OFFER.percentOff}% off ${INTRO_OFFER.months} months`,
      bannerSubject: built
        ? (hidden
            ? (hiddenCount === 1 ? 'Your listing is built — this makes it visible' : `Your ${hiddenCount} listings are built — this makes them visible`)
            : 'Welcome to HomeHive')
        : 'Welcome to HomeHive',
      tone: built && hidden ? 'action' : 'good',
      body,
    }),
  }
}

/** Re-exported so the send route and the verifier agree on the tier shown. */
export const welcomeTierFor = (propertyCount: number): PlanTier =>
  smallestTierFor(Math.max(1, propertyCount))
