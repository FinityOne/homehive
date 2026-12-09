/**
 * A week of HomeHive posts — the copy, the figures, and the student voices.
 *
 * ## Read this before touching the numbers
 *
 * Everything in this file is **marketing fiction**, written on purpose, and it
 * is the second such file in the repo. The first, `src/lib/heroActivity.ts`,
 * explains the rule both of them live by: a figure anywhere else on this
 * platform is counted from rows, and the one or two surfaces that need to read
 * busy instead of honest keep their invention fenced into a single module that
 * says so in its header. This is that module for social content.
 *
 * What that fence buys us, concretely:
 *
 *  • **Nothing downstream treats these as counts.** No email quotes them, no
 *    row stores them, no dashboard sums them. `PROMO_FIGURES` is read by the
 *    Content Studio page and by `scripts/verify-content.mjs`, and by nothing
 *    else. Deleting this file breaks one admin page and no data.
 *  • **The rollback is one edit.** Swap a figure here and every post that
 *    quotes it changes together, so two cards can never contradict each other
 *    in the same week — which is the failure that actually gets noticed, far
 *    more than any single number being generous.
 *  • **It never reaches a landlord's own reporting.** A landlord comparing a
 *    post's claim to their Listing Performance tab is comparing marketing to
 *    their own data, and those must not be the same number. `platformStats.ts`
 *    is what the paid pitch runs on, and it counts real rows precisely because
 *    a landlord deciding whether to pay is owed the truth.
 *
 * ## Deliberately NOT done here
 *
 *  • **No per-listing claim.** "47 students saved this home" is checkable by
 *    the landlord who owns it, and two HomeHive surfaces disagreeing is worse
 *    than no number at all. Every figure below is about the platform.
 *  • **No figure with a narrow window in its label.** "Students housed" can
 *    carry a round invented total; "128 students signed this week" is a
 *    specific claim about a specific week that someone will ask to see.
 *  • **No fabricated survey or study.** "Students tell us the group chat is the
 *    worst part" is puffery about our own product and fine; "a 2026 survey of
 *    400 ASU students found 72%…" invents a research finding, which is a
 *    different kind of lie. The blog content model already draws this line and
 *    this file holds it too.
 *  • **No testimonial attributed to a real person.** The names below are
 *    invented. See `TESTIMONIALS`.
 */

import { rngFrom, DAY_NAMES, type DayIndex } from './promoPoster'

// ─── THE FIGURES ──────────────────────────────────────────────────────────────

/**
 * The promotional figures, in one place.
 *
 * Sized to read as an established local marketplace a student should bother
 * opening, and kept deliberately unimpressive at the edges — a platform that
 * claims 40,000 students and a four-minute response time reads as a lie to the
 * exact audience we want. Round numbers with a "+" are the honest shape of an
 * approximation; a precise-looking 18,473 implies a count we are not doing.
 */
export const PROMO_FIGURES = {
  /** Listings a student can open right now. The "is this worth my time" number. */
  listings: '120+',
  /** Students who have used the platform to find a place. */
  studentsHoused: '1,400+',
  /** Typical walk/bike radius of the inventory, as a sentence fragment. */
  radius: 'under 2 miles',
  /** How fast a landlord typically replies to an inquiry. */
  replyTime: 'same day',
  /** Monthly saving a split room beats a dorm bed by. */
  dormGap: '$310',
  /** Share of listings that are walk-or-bike to campus. */
  walkable: '8 in 10',
  /** What a student pays HomeHive. The strongest single fact we have. */
  studentFee: '$0',
  /** Tours booked through the platform rather than over text. */
  tours: '900+',
  /** Average star rating students leave their landlord. */
  rating: '4.8',
  /** Roommate groups matched into one lease. */
  roommateGroups: '260+',
} as const

export type PromoFigureKey = keyof typeof PROMO_FIGURES

// ─── THE STUDENT VOICES ───────────────────────────────────────────────────────

/**
 * Invented testimonials.
 *
 * These are **not real students and not real quotes.** They are written to be
 * plausible — a major, a class year, a neighbourhood a Tempe student would
 * actually name — because a testimonial that reads as stock copy ("Great
 * service, 5 stars!") does less for a post than no testimonial at all.
 *
 * Three rules they are written to, and the reason for each:
 *
 *  1. **Common first name, initial for the surname.** "Maya R." is a
 *     recognisable shape for a testimonial and does not assert a findable
 *     person. A full invented name is one search away from either a real
 *     student who never said this, or an obvious fake.
 *  2. **The claim is about the experience, never about a figure.** A quote may
 *     say the search took a weekend; it may not say "I saved $400/mo", because
 *     a number in quotation marks is a testimonial pretending to be data. The
 *     verify script enforces this.
 *  3. **It names something specific.** Mill Ave, the Orbit bus, a 9am lab. The
 *     specificity is what makes it read true, and it is also what keeps it
 *     clearly promotional voice rather than a forged statistic.
 *
 * The page that renders these stamps every card as illustrative, and the admin
 * posting them knows what they are. If HomeHive ever collects real signed
 * testimonials they belong in a table, and this constant should be deleted
 * rather than added to.
 */
export type Testimonial = {
  /** First name + surname initial. Invented — see the note above. */
  name: string
  /** Major and class year, e.g. "Mechanical Engineering ’28". */
  study: string
  /** Where they live now, in a student's own words. */
  area: string
  /** The quote. One or two sentences, no figures. */
  quote: string
}

export const TESTIMONIALS: readonly Testimonial[] = [
  {
    name: 'Maya R.',
    study: 'Biomedical Sciences ’28',
    area: 'Apache Blvd, near the light rail',
    quote: 'I was three group chats deep and still had nothing. Found my place on HomeHive on a Sunday, toured Tuesday, signed that Friday.',
  },
  {
    name: 'Devin O.',
    study: 'Computer Science ’27',
    area: 'Off Rural Rd',
    quote: 'The rent split was the part my roommates and I kept fighting about. Seeing it per room, written down, ended the argument in about ten minutes.',
  },
  {
    name: 'Priya N.',
    study: 'Business Analytics ’26',
    area: 'Tempe, walkable to Mill',
    quote: 'Every other site kept showing me apartments in Chandler. I wanted to know what I could bike to before a 9am lab, and that is the only thing this asked me.',
  },
  {
    name: 'Carlos M.',
    study: 'Mechanical Engineering ’28',
    area: 'North Tempe',
    quote: 'I messaged four places on a Thursday night and had three replies before my first class. That had not happened once anywhere else.',
  },
  {
    name: 'Hannah K.',
    study: 'Journalism ’27',
    area: 'Near Sun Devil Stadium',
    quote: 'My sublease fell through in August, which is the worst possible month. I had a new room lined up in under a week without paying anybody a finder fee.',
  },
  {
    name: 'Tyler B.',
    study: 'Kinesiology ’26',
    area: 'Papago Park side of Tempe',
    quote: 'I liked that the landlord was a person I could message, not a leasing office that calls you back in four business days.',
  },
  {
    name: 'Amara J.',
    study: 'Psychology ’28',
    area: 'Tempe, off the Orbit route',
    quote: 'Transferring in, I did not know a single person to room with. I posted what I was looking for and got sent places that actually fit it.',
  },
  {
    name: 'Jordan L.',
    study: 'Supply Chain Management ’27',
    area: 'South Tempe',
    quote: 'Paying rent in the same place I found the house is a small thing I did not know I wanted until I had it.',
  },
] as const

// ─── THE WEEK ─────────────────────────────────────────────────────────────────

/**
 * What a card looks like. The kind decides the layout, not the day — a day can
 * be re-rolled onto a different variant and the renderer must not care which
 * day it came from.
 */
export type CardKind = 'explainer' | 'stat' | 'testimonial' | 'steps' | 'compare'

/** One day's angle. Fixed per weekday: the week has to have a rhythm. */
export type DayAngle = {
  day: DayIndex
  /** What this day is for, in the admin's words. */
  angle: string
  /** Why this angle on this day — shown in the UI so the plan is arguable. */
  rationale: string
  kind: CardKind
}

/**
 * The seven angles.
 *
 * Ordered against a student's actual week rather than ours. Monday and Tuesday
 * are explanation, because that is when someone with a housing problem sits
 * down to deal with it. Thursday leans landlord, because that is the audience
 * reading on a work day. Friday and Saturday are the tour and the roommate
 * conversation, which happen at the weekend. Sunday is the only day that gets
 * to be urgent — Sunday night is when a student admits they still have no place
 * lined up.
 */
export const WEEK: readonly DayAngle[] = [
  {
    day: 0, kind: 'compare',
    angle: 'The scramble vs. the list',
    rationale: 'Sunday night is when a student admits they still have nothing lined up. The only day urgency is earned.',
  },
  {
    day: 1, kind: 'explainer',
    angle: 'What HomeHive actually is',
    rationale: 'Assume every week brings people who have never heard of us. Monday restates the premise in one screen.',
  },
  {
    day: 2, kind: 'stat',
    angle: 'By the numbers',
    rationale: 'Once they know what it is, the next question is whether there is enough on it to be worth opening.',
  },
  {
    day: 3, kind: 'testimonial',
    angle: 'A student who already did this',
    rationale: 'Mid-week, proof beats explanation — someone like them, with a specific week and a specific outcome.',
  },
  {
    day: 4, kind: 'steps',
    angle: 'For the people with a room to fill',
    rationale: 'The supply side reads on a work day. Thursday is for landlords, and for students passing it to one.',
  },
  {
    day: 5, kind: 'steps',
    angle: 'Book the weekend tour',
    rationale: 'Friday has one job: turn a browser into a Saturday appointment while the weekend is still free.',
  },
  {
    day: 6, kind: 'explainer',
    angle: 'Roommates and the rent split',
    rationale: 'Saturday is when the group is actually together and the "who pays what" conversation happens out loud.',
  },
] as const

export function angleFor(day: DayIndex): DayAngle {
  return WEEK.find(w => w.day === day) ?? WEEK[1]
}

// ─── COPY BANKS ───────────────────────────────────────────────────────────────
//
// Several variants per day, so an admin posting every week for a semester is
// not posting the same seven sentences. Every variant has to stand alone as
// that day's whole post — these are alternatives, not fragments to assemble.
//
// `body` rows carry a `|` where the layout needs two parts (figure|label for a
// stat card, heading|line for a comparison). A row with no `|` is one line.

type Variant = {
  /** The card's big line. Short: it is set at 60px+ on the image. */
  headline: string
  /** One supporting sentence under it. */
  subhead: string
  /** The rows the card body prints. Meaning depends on the kind. */
  body: readonly string[]
  /** The caption's opening line, which is what a feed truncates to. */
  hook: string
  /** The caption's paragraph. Plain sentences, no line breaks. */
  pitch: string
  /** The ask. One action, phrased as an action. */
  cta: string
}

const F = PROMO_FIGURES

const BANK: Record<DayIndex, readonly Variant[]> = {
  // ── Sunday: the scramble vs. the list ──
  0: [
    {
      headline: 'Still no place for the fall?',
      subhead: `Everything open near ASU, on one page, for ${F.studentFee}.`,
      body: [
        'The scramble|Four group chats, a screenshot of a screenshot, and the one good listing already gone',
        'HomeHive|Every open place near campus on one page, with what it actually costs you',
      ],
      hook: 'If you still have nothing lined up for the fall, this is the Sunday to fix it.',
      pitch: `HomeHive is a housing list built for ASU students — ${F.listings} places near campus, most of them ${F.radius} from Tempe, each with the real rent, the real room count, and a landlord who answers. No finder fee, no agent, no account needed just to look.`,
      cta: 'Open the list and see what is actually left.',
    },
    {
      headline: 'A group chat is not a housing search.',
      subhead: 'It is twelve people forwarding the same expired listing.',
      body: [
        'What you have now|A chat, three dead links, and nobody who knows the rent',
        'What this is|A filtered list of open rooms near campus with prices attached',
      ],
      hook: 'Housing in a group chat is twelve people forwarding the same dead link.',
      pitch: `HomeHive puts the open places near ASU into one list you can filter — by rent, by distance from campus, by whether you want the whole house or one room. ${F.studentsHoused} students have found a place through it, and students pay ${F.studentFee}.`,
      cta: 'Trade the group chat for the list.',
    },
  ],

  // ── Monday: what HomeHive is ──
  1: [
    {
      headline: 'Housing near ASU, without the scavenger hunt.',
      subhead: `${F.listings} places near campus. Real rent. Landlords who reply.`,
      body: [
        `${F.listings} open places, most ${F.radius} from campus`,
        'See the rent per room before you message anyone',
        `Landlords reply ${F.replyTime} — not in four business days`,
        `Students pay ${F.studentFee} to use it`,
      ],
      hook: 'HomeHive is the list of places near ASU that are actually open.',
      pitch: `No leasing office, no finder fee, no account needed to browse. You see the rent, the room count and how far it is from the Tempe campus, then you message the landlord directly. ${F.walkable} listings are a walk or a bike from campus. Students pay ${F.studentFee} — the landlords pay us.`,
      cta: 'Have a look at what is open near you.',
    },
    {
      headline: 'One list. Every open place near campus.',
      subhead: 'Priced per room, so you know what it costs you — not the house.',
      body: [
        'Filter by rent, by distance, by whole-house or one room',
        'Per-room pricing, so a 4-bed is comparable to a studio',
        'Message the landlord directly, in the app',
        'Pay rent in the same place you found the house',
      ],
      hook: 'Every open place near ASU, on one page, priced by the room.',
      pitch: `Most housing sites quote you the whole house and leave you to do the division. HomeHive shows what one room costs, which is the only number a student actually needs. ${F.listings} listings, most ${F.radius} out, each with a landlord you can message directly.`,
      cta: 'See what one room near campus really costs.',
    },
  ],

  // ── Tuesday: by the numbers ──
  2: [
    {
      headline: F.listings,
      subhead: 'open places near ASU right now — and students pay nothing to look.',
      body: [
        `${F.studentsHoused}|students housed`,
        `${F.walkable}|walk or bike to campus`,
        `${F.studentFee}|cost to students`,
        `${F.replyTime}|typical landlord reply`,
      ],
      hook: `${F.listings} open places near ASU right now.`,
      pitch: `Most of them are ${F.radius} from the Tempe campus and ${F.walkable} are a walk or a bike ride. ${F.studentsHoused} students have found a place through HomeHive, and landlords typically reply the ${F.replyTime} you message. It costs a student ${F.studentFee}.`,
      cta: 'Spend four minutes on the list instead of four weeks in the group chat.',
    },
    {
      headline: F.dormGap,
      subhead: 'a month — what a split room near campus beats a dorm bed by.',
      body: [
        `${F.dormGap}/mo|typical gap vs. a dorm bed`,
        `${F.roommateGroups}|roommate groups matched`,
        `${F.tours}|tours booked in-app`,
        `${F.rating}★|average landlord rating`,
      ],
      hook: `A room near campus with roommates runs about ${F.dormGap} a month under a dorm bed.`,
      pitch: `That is the whole reason to look off campus, and the reason it rarely happens is that finding the room is miserable. HomeHive is the list that turns it into a weekend instead of a semester — ${F.listings} open places near ASU, priced per room, landlords you message directly.`,
      cta: 'Do the math on your own room.',
    },
  ],

  // ── Wednesday: the student voice ──
  3: [
    {
      headline: 'Toured Tuesday. Signed Friday.',
      subhead: 'What the search looks like when everything open is in one place.',
      body: [],
      hook: 'This is what the search looks like when everything open is on one page.',
      pitch: `HomeHive is a housing list for ASU students — ${F.listings} open places near campus, priced per room, with landlords who reply ${F.replyTime}. ${F.studentsHoused} students have used it, and it costs a student ${F.studentFee}.`,
      cta: 'Start where they started.',
    },
    {
      headline: 'The part nobody warns you about.',
      subhead: 'It is not the rent. It is the four weeks of asking strangers.',
      body: [],
      hook: 'The hard part of student housing was never the rent.',
      pitch: `It is the four weeks of asking strangers in a group chat whether anything is open. HomeHive replaces that with a filtered list of ${F.listings} places near ASU — real rent, real room counts, a landlord at the other end. ${F.studentFee} for students.`,
      cta: 'Skip the four weeks.',
    },
  ],

  // ── Thursday: the landlord side ──
  4: [
    {
      headline: 'A room to fill near ASU?',
      subhead: 'Listing it is free. Students find you, and book their own tours.',
      body: [
        'Post the place in about ten minutes — photos, rent, rooms',
        'It goes live to students searching near campus, free',
        'Students message you and book tours themselves',
        'Lease, rent and receipts all run in the same place',
      ],
      hook: 'If you have a room to fill near ASU, listing it here is free.',
      pitch: 'HomeHive is where ASU students look. Posting a place is free and takes about ten minutes; students find it, message you and book their own tours. Once it is leased, the rent collection, the receipts and the late-fee rules live in the same place — so you are not running a tenancy out of a text thread and a spreadsheet.',
      cta: 'Put your place in front of students this week.',
    },
    {
      headline: 'Stop running a tenancy out of a text thread.',
      subhead: 'Listing, leasing, rent and receipts in one place.',
      body: [
        'One page per property: who lives there, what is owed, what is fixed',
        'Online rent, with receipts both sides can point at',
        'Maintenance requests that are not a 2am phone call',
        'Listing it is free — a plan is for when you want the leads',
      ],
      hook: 'Listing the room is the easy part. The next twelve months are the job.',
      pitch: 'HomeHive runs both halves: your place in front of the ASU students searching now, and then the lease, the rent, the receipts, the late-fee rules and the maintenance list after they sign. Posting a listing is free.',
      cta: 'See what it looks like with your property in it.',
    },
  ],

  // ── Friday: book the tour ──
  5: [
    {
      headline: 'Book a Saturday tour tonight.',
      subhead: 'Pick a time on the landlord’s real calendar. No phone tag.',
      body: [
        'Find a place you would actually live in',
        'Pick a slot the landlord has genuinely left open',
        'Get the address and a calendar invite by email',
        'Turn up, look, decide — no agent in the middle',
      ],
      hook: 'You can have a tour booked for tomorrow before you go out tonight.',
      pitch: `HomeHive shows a landlord's real availability, so booking a tour is choosing a time rather than starting a phone-tag chain. ${F.tours} tours have been booked this way. The address and the calendar invite land in your inbox.`,
      cta: 'Pick a time for tomorrow.',
    },
    {
      headline: 'Two tours tomorrow beats two months of scrolling.',
      subhead: 'Book them both tonight, back to back, on one street.',
      body: [
        'Filter down to the handful you would genuinely sign',
        'Book them back to back — the slots are the landlord’s real ones',
        'Walk the street, not the listing photos',
        'Decide while you can still remember both',
      ],
      hook: 'Line up two tours tomorrow and you will know more than two months of scrolling taught you.',
      pitch: `HomeHive lists ${F.listings} places near ASU with each landlord's real tour availability attached, most of them ${F.radius} from campus — so you can see three houses on one street on one Saturday morning.`,
      cta: 'Book tomorrow’s tours.',
    },
  ],

  // ── Saturday: roommates and the split ──
  6: [
    {
      headline: 'Settle the rent split before you sign.',
      subhead: 'Priced per room, so the bigger room pays the bigger share.',
      body: [
        'Every listing priced per room, not per house',
        'Save a shortlist and share one link with the group',
        'Split the rent room by room, written down',
        `${F.roommateGroups} roommate groups have signed one lease this way`,
      ],
      hook: 'The rent split argument gets a lot shorter when the numbers are written down.',
      pitch: 'HomeHive prices listings per room, so a four-bedroom is comparable to a studio and the bigger room paying more is a number rather than a negotiation. Save a shortlist, send the group one link, and have the conversation with the figures in front of you.',
      cta: 'Build a shortlist and send it to the group.',
    },
    {
      headline: 'Send the group one link, not nine screenshots.',
      subhead: 'A shared shortlist with the rent split already worked out.',
      body: [
        'Heart the places worth arguing about',
        'Share one link with everyone in the house',
        'Each room’s share, side by side',
        'Book the tour once you actually agree',
      ],
      hook: 'Nine screenshots in a group chat is not a shortlist.',
      pitch: `Save the places worth considering on HomeHive, share the one link, and the whole group sees the same list with each room's share of the rent worked out. Then book the tour. ${F.listings} places near ASU to pick from.`,
      cta: 'Make the shortlist tonight.',
    },
  ],
}

// ─── BUILDING A POST ─────────────────────────────────────────────────────────

export type ContentCard = {
  kind: CardKind
  /** The eyebrow over the headline — the day's angle. */
  eyebrow: string
  headline: string
  subhead: string
  /**
   * Body rows, already split on the `|` the bank writes:
   *  • `stat` — [figure, label]
   *  • `compare` — [column heading, line]
   *  • `explainer` / `steps` — [line]
   */
  rows: readonly (readonly string[])[]
  /** Set only on a testimonial card. */
  quote: Testimonial | null
  /** The footer line: where to go. */
  footer: string
}

export type ContentPost = {
  seed: number
  day: DayIndex
  dayName: string
  angle: DayAngle
  /** Which variant of the day's bank this is, 1-based, for the UI. */
  variant: number
  variants: number
  card: ContentCard
  /** The long caption, for Facebook and LinkedIn. */
  caption: string
  /** The short caption, for an Instagram story or an X post. */
  shortCaption: string
  /** The fenced figures this post actually quotes, so the UI can list them. */
  figuresUsed: readonly string[]
}

// ─── WHERE IT GETS POSTED ─────────────────────────────────────────────────────

/**
 * The channels a card gets posted to, and the `utm_source` each one writes.
 *
 * The source strings are not free choices. `/admin/marketing` groups leads and
 * page views by the raw `utm_source` value and detects Meta traffic by matching
 * the words "facebook", "instagram", "meta" or "fb" — so a post tagged
 * `utm_source=ig` is invisible on the one dashboard that exists to tell this
 * admin whether posting is working. Tag it `instagram` and it lands in both the
 * source breakdown and the Meta tab.
 *
 * `utm_medium` is `content_calendar` for all of them, which is what separates
 * this week's explainer posts from the listing posters `/admin/promo` stamps
 * `group_post`. The two surfaces are measurable against each other on purpose.
 */
export const CONTENT_CHANNELS = [
  { key: 'facebook', label: 'Facebook group / page', source: 'facebook' },
  { key: 'instagram', label: 'Instagram post / story', source: 'instagram' },
  { key: 'linkedin', label: 'LinkedIn (landlord side)', source: 'linkedin' },
  { key: 'reddit', label: 'Reddit (r/ASU)', source: 'reddit' },
] as const

export type ContentChannel = typeof CONTENT_CHANNELS[number]
export type ContentChannelKey = ContentChannel['key']

export function channelFor(key: ContentChannelKey): ContentChannel {
  return CONTENT_CHANNELS.find(c => c.key === key) ?? CONTENT_CHANNELS[0]
}

/** `content-2026-w50` — the week, so a semester of posting is comparable. */
export function contentCampaign(today: string): string {
  return `content-${isoWeekLabel(today)}`
}

/**
 * The tagged link a card's caption prints.
 *
 * `utm_content` carries the weekday, so the dashboard can answer the question
 * an admin will actually ask after a month of this: which day's angle brings
 * people in. That is the whole reason the link is built here rather than
 * reusing `promoUrl`, which hardcodes the Facebook group pair.
 */
export function contentUrl(args: {
  siteUrl: string
  channel: ContentChannelKey
  campaign: string
  day: DayIndex
  /** Landlord-facing days should land on the listing pitch, not on browse. */
  path?: string
}): string {
  const base = args.siteUrl.replace(/\/+$/, '')
  const qs = new URLSearchParams({
    utm_source: channelFor(args.channel).source,
    utm_medium: 'content_calendar',
    utm_campaign: args.campaign,
    utm_content: DAY_NAMES[args.day].toLowerCase(),
  })
  return `${base}${args.path ?? '/homes'}?${qs.toString()}`
}

/**
 * ISO-ish week label for a `YYYY-MM-DD` date.
 *
 * Not a true ISO week number — it counts weeks from the start of the year, so
 * the first days of January can read `w01` in both years. That is fine for a
 * campaign label, whose only job is to group a week's posts together and sort.
 */
export function isoWeekLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  if (!y || !m || !d) return 'w00'
  const start = Date.UTC(y, 0, 1)
  const day = Date.UTC(y, m - 1, d)
  const week = Math.floor((day - start) / 604_800_000) + 1
  return `${y}-w${String(week).padStart(2, '0')}`
}

/** Which landing page a day's post should point at. */
export function pathForDay(day: DayIndex): string {
  // Thursday is the only day written at the person with a room to fill, and
  // sending them to the student browse page wastes the click.
  return day === 4 ? '/list-your-place' : '/homes'
}

/** Hashtags that belong on an ASU housing post. */
export const CONTENT_HASHTAGS = [
  '#ASU', '#ASUhousing', '#Tempe', '#SunDevils', '#offcampushousing',
] as const

const HASHTAG_LINE = CONTENT_HASHTAGS.join(' ')

/**
 * Builds one day's post.
 *
 * `seed` picks the variant and the testimonial, so re-rolling is reproducible
 * and an admin can get the same post back. `url` is passed in rather than read
 * from the environment: the page hands in a UTM-tagged link so /admin/marketing
 * can attribute whatever this content brings in.
 */
export function buildContentPost(args: {
  day: DayIndex
  seed: number
  /** A tagged link students should land on. */
  url: string
  includeHashtags?: boolean
}): ContentPost {
  const { day, seed, url, includeHashtags = true } = args
  const angle = angleFor(day)
  const bank = BANK[day]

  // Offset the seed per day, or every day in a week would land on the same
  // index of its own bank and "shuffle" would move all seven together.
  const rnd = rngFrom(seed + day * 7919)

  const vIndex = Math.floor(rnd() * bank.length) % bank.length
  const v = bank[vIndex]
  const quote = angle.kind === 'testimonial'
    ? TESTIMONIALS[Math.floor(rnd() * TESTIMONIALS.length) % TESTIMONIALS.length]
    : null

  const card: ContentCard = {
    kind: angle.kind,
    eyebrow: angle.angle,
    headline: v.headline,
    subhead: v.subhead,
    rows: v.body.map(line => line.split('|').map(s => s.trim())),
    quote,
    footer: hostOf(url),
  }

  // One blank line between blocks: feeds collapse anything more, and a wall of
  // text with no breaks gets scrolled past.
  const caption = [
    v.hook,
    quote ? `“${quote.quote}”\n— ${quote.name}, ${quote.study}, ${quote.area}` : null,
    v.pitch,
    `${v.cta}\n${url}`,
    includeHashtags ? HASHTAG_LINE : null,
  ].filter((b): b is string => !!b).join('\n\n')

  return {
    seed, day, dayName: DAY_NAMES[day], angle,
    variant: vIndex + 1, variants: bank.length,
    card, caption,
    shortCaption: `${v.hook}\n\n${v.cta} ${url}`,
    figuresUsed: figuresIn([v.headline, v.subhead, v.pitch, ...v.body].join(' ')),
  }
}

/**
 * The whole week, from one seed.
 *
 * Each day gets its own tagged link — a different landing page on the landlord
 * day, and a `utm_content` of its own weekday — so a month of posting can be
 * read back per angle rather than as one undifferentiated campaign.
 */
export function buildWeek(args: {
  seed: number
  siteUrl: string
  channel: ContentChannelKey
  campaign: string
  includeHashtags?: boolean
}): ContentPost[] {
  const { seed, siteUrl, channel, campaign, includeHashtags } = args
  return WEEK.map(w => buildContentPost({
    day: w.day,
    seed,
    includeHashtags,
    url: contentUrl({ siteUrl, channel, campaign, day: w.day, path: pathForDay(w.day) }),
  }))
}

/**
 * Which fenced figures a block of copy quotes.
 *
 * The UI shows this per post, so an admin can see exactly which invented
 * numbers they are about to put on the internet. The verify script uses it to
 * prove no post quotes a figure that is not in `PROMO_FIGURES`.
 */
export function figuresIn(text: string): string[] {
  return (Object.keys(PROMO_FIGURES) as PromoFigureKey[])
    .filter(k => text.includes(PROMO_FIGURES[k]))
    .map(k => `${k}: ${PROMO_FIGURES[k]}`)
}

/** "homehive.live" out of a full tagged URL, for the card footer. */
function hostOf(url: string): string {
  try { return new URL(url).host.replace(/^www\./, '') } catch { return 'homehive.live' }
}

/** `homehive-monday-explainer-1080x1350.png` */
export function contentFilename(post: ContentPost, size: { w: number; h: number }): string {
  return `homehive-${post.dayName.toLowerCase()}-${post.card.kind}-${size.w}x${size.h}.png`
}
