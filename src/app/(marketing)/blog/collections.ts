/*
 * Topic hubs — the genre groupings behind /blog/topics/<slug>.
 *
 * These are CURATED, not derived from `category`. A category is one label per
 * article; a topic is the question a student actually arrived with, and those
 * cut across categories — "what does it cost" pulls from Money, Tips and
 * Student Guide at once. So articles deliberately appear in several topics,
 * which is also what gives the Journal its internal linking depth.
 *
 * Order matters: `TOPICS` is the order they appear on /blog, so the topics a
 * student is most likely to want come first.
 *
 * Every slug in `articles` must exist in ARTICLES, and every article must
 * appear in at least one topic — `npm run verify:blog` enforces both, because
 * an article in no topic is reachable only from the flat list.
 */

import { ARTICLES, type ArticleMeta, type Audience } from './articles'

export type Topic = {
  slug: string
  /** Shown on cards and as the hub's <h1>. */
  title: string
  /** One line on the card. */
  blurb: string
  /** Longer intro on the hub page itself. */
  intro: string
  /** Accent colour — matches the dominant category in the topic. */
  color: string
  /** Who this topic is mainly for; drives which audience band it sits in. */
  audience: Audience
  /** Search queries the hub page itself is written to answer. */
  keywords: string[]
  articles: string[]
}

export const TOPICS: Topic[] = [
  {
    slug: 'fall-2027',
    title: 'Fall 2027 housing',
    blurb: 'August 2027 is leased between January and April 2027. Start here.',
    intro:
      'Everything a student needs to find off-campus housing or an apartment near ASU for Fall 2027 — the leasing calendar, what a February pre-lease actually commits you to, assembling a roommate group that survives to March, the full cost of the year, the lease dates that decide it, and whether to leave campus housing at all.',
    color: '#166534',
    audience: 'renter',
    keywords: [
      'fall 2027 ASU housing',
      'off campus housing ASU fall 2027',
      'ASU apartments fall 2027',
      'student housing near ASU 2027',
      'pre lease fall 2027 Tempe',
    ],
    articles: [
      'fall-2027-asu-off-campus-housing-guide',
      'fall-2027-asu-housing-start-now',
      'asu-pre-lease-fall-2027-explained',
      'fall-2027-asu-roommate-group-plan',
      'fall-2027-asu-apartment-budget',
      'fall-2027-asu-lease-dates-august-move-in',
      'fall-2027-asu-dorm-or-first-lease',
    ],
  },
  {
    slug: 'what-it-costs',
    title: 'What it actually costs',
    blurb: 'Rent is about 70% of the number. Here is the rest of it.',
    intro:
      'Every real cost of living off campus at ASU — rent, the Tempe summer electricity bill, parking, deposits, insurance, and how to split it all with roommates. Start here if you are trying to work out whether you can afford to move off campus.',
    color: '#065f46',
    audience: 'renter',
    keywords: [
      'cost of living off campus ASU',
      'how much is rent near ASU',
      'ASU student budget Tempe',
      'cheap student housing ASU',
    ],
    articles: [
      'asu-off-campus-housing-cost-breakdown-2027',
      'fall-2027-asu-apartment-budget',
      'cheapest-apartments-near-asu-tempe',
      'asu-utilities-summer-ac-cost',
      'asu-rent-split-roommates-math',
      'asu-security-deposit-arizona-law',
      'asu-renters-insurance-guide',
    ],
  },
  {
    slug: 'where-to-live',
    title: 'Where to live near ASU',
    blurb: 'Neighborhoods, walk times, the light rail, and parking.',
    intro:
      'Which neighborhoods near ASU are worth the rent, what "walking distance" genuinely means in minutes, and why the light rail corridor is the best value in Tempe if you do not have a car.',
    color: '#5b21b6',
    audience: 'renter',
    keywords: [
      'best neighborhoods near ASU',
      'where to live near ASU Tempe',
      'apartments walking distance ASU',
      'light rail apartments ASU',
    ],
    articles: [
      'tempe-neighborhoods-ranked',
      'walk-to-asu-tempe-campus-apartments',
      'asu-light-rail-apartments-guide',
      'asu-parking-apartments-guide',
      'cheapest-apartments-near-asu-tempe',
    ],
  },
  {
    slug: 'by-asu-campus',
    title: 'Housing by ASU campus',
    blurb: 'Tempe, West Valley, Polytechnic and Downtown are four different markets.',
    intro:
      'Almost all ASU housing advice is written about Tempe, which makes it actively wrong if you study in Glendale, Mesa or Downtown Phoenix. One guide per campus, with the rent, commute and inventory that campus actually has.',
    color: '#5b21b6',
    audience: 'renter',
    keywords: [
      'ASU West campus housing',
      'ASU Polytechnic housing Mesa',
      'ASU Downtown Phoenix housing',
      'housing near ASU Tempe campus',
    ],
    articles: [
      'walk-to-asu-tempe-campus-apartments',
      'asu-west-campus-housing-guide',
      'asu-polytechnic-housing-guide',
      'asu-downtown-phoenix-housing-guide',
      'tempe-neighborhoods-ranked',
    ],
  },
  {
    slug: 'first-apartment',
    title: 'Your first apartment',
    blurb: 'Moving off campus for the first time, in the right order.',
    intro:
      'The dorm decided your term length, utilities, furniture and roommate for you. All four are now yours. This is the first-timer path: what to settle before you tour, what to inspect while you are there, and what to read in the lease before signing.',
    color: '#166534',
    audience: 'renter',
    keywords: [
      'first apartment ASU student',
      'moving off campus ASU',
      'ASU dorm vs apartment',
      'apartment tour checklist students',
    ],
    articles: [
      'asu-sophomore-moving-off-campus',
      'fall-2027-asu-dorm-or-first-lease',
      'fall-2026-asu-housing-guide',
      'asu-apartment-tour-checklist',
      'lease-mistakes-asu-students',
      'asu-security-deposit-arizona-law',
      'asu-renters-insurance-guide',
    ],
  },
  {
    slug: 'when-to-search',
    title: 'When to start looking',
    blurb: 'The ASU rental year runs seven months ahead of the calendar.',
    intro:
      'Timing decides what you get near ASU more than budget does. The February pre-leasing peak for August, the short sharp spring window over winter break, and why summer is the one season where supply beats demand.',
    color: '#9d174d',
    audience: 'all',
    keywords: [
      'when to look for ASU housing',
      'ASU housing deadline',
      'spring 2027 ASU housing',
      'fall 2027 ASU housing',
    ],
    articles: [
      'homehive-2027-asu-students-guide',
      'asu-housing-december-2026-deadline',
      'christmas-break-asu-apartment-hunting',
      'spring-2027-asu-housing-last-minute',
      'fall-2027-asu-housing-start-now',
      'fall-2027-asu-off-campus-housing-guide',
      'asu-pre-lease-fall-2027-explained',
      'fall-2027-asu-lease-dates-august-move-in',
      'asu-sublease-spring-2027',
      'asu-sublease-summer-2027',
    ],
  },
  {
    slug: 'roommates',
    title: 'Roommates & splitting rent',
    blurb: 'Unequal rooms need unequal rent. The math is easier than the conversation.',
    intro:
      'Finding roommates you can sign a lease with, screening someone for a spare room, and splitting rent in a way nobody relitigates in March. A joint lease makes you liable for other people, so this is worth getting right.',
    color: '#065f46',
    audience: 'renter',
    keywords: [
      'ASU roommate finder',
      'how to split rent with roommates',
      'ASU roommate agreement',
      'rent a room near ASU',
    ],
    articles: [
      'asu-roommate-matching-guide',
      'fall-2027-asu-roommate-group-plan',
      'asu-rent-split-roommates-math',
      'asu-rent-out-spare-room',
      'asu-sublease-screening-guide',
    ],
  },
  {
    slug: 'leases-and-your-rights',
    title: 'Leases & your rights in Arizona',
    blurb: 'Deposit caps, the 14-day clock, and the clauses that decide your options.',
    intro:
      'What Arizona law says about security deposits and move-out inspections, what joint and several liability actually means, and the difference between a sublease, an assignment and a relet — which is worth thousands of dollars.',
    color: '#92400e',
    audience: 'all',
    keywords: [
      'Arizona security deposit law students',
      'ASU renter rights Arizona',
      'student lease Arizona',
      'sublease vs lease assignment',
    ],
    articles: [
      'lease-mistakes-asu-students',
      'asu-security-deposit-arizona-law',
      'asu-sublease-agreement-arizona-law',
      'asu-sublease-vs-lease-takeover',
      'asu-pet-friendly-apartments',
    ],
  },
  {
    slug: 'avoiding-scams',
    title: 'Avoiding rental scams',
    blurb: 'If they will not meet you at the unit, there is no unit.',
    intro:
      'Every August and January, ASU students lose deposits to listings that never existed. The red flags, the verification you can do in ten minutes, and the scams that target the person listing a room rather than renting one.',
    color: '#92400e',
    audience: 'all',
    keywords: [
      'rental scams ASU students',
      'fake rental listing red flags',
      'apartment scam Tempe',
      'safe sublease payment',
    ],
    articles: [
      'asu-lease-red-flags-scams',
      'asu-sublease-scam-protection',
      'asu-housing-international-students',
    ],
  },
  {
    slug: 'special-situations',
    title: 'If your situation is different',
    blurb: 'No co-signer, international, grad school, a dog, or one semester only.',
    intro:
      'The standard student rental application assumes a US co-signer, a 12-month term and no pets. If one of those does not describe you, these are the guides that do.',
    color: '#166534',
    audience: 'renter',
    keywords: [
      'apartments no cosigner ASU',
      'international student housing ASU',
      'ASU graduate student housing',
      'pet friendly apartments near ASU',
      'short term lease near ASU',
    ],
    articles: [
      'asu-student-apartments-no-cosigner',
      'asu-housing-international-students',
      'asu-grad-student-housing-guide',
      'asu-pet-friendly-apartments',
      'asu-furnished-short-term-leases',
    ],
  },
  {
    slug: 'subleasing-your-place',
    title: 'Subleasing your place',
    blurb: 'Graduating, studying abroad, or just leaving Tempe for a semester.',
    intro:
      'Everything about putting someone else in your room: posting it for free, pricing it against other subleases rather than against your rent, the photos that rent it, the paperwork that protects you, and the fact that your name stays on the lease either way.',
    color: '#0e7490',
    audience: 'lister',
    keywords: [
      'sublease ASU apartment',
      'how to sublease Tempe',
      'free sublease listing ASU',
      'ASU sublease agreement',
      'find a subletter ASU',
    ],
    articles: [
      'free-sublease-listing-asu-students',
      'list-your-place-free-near-asu',
      'sublease-asu-apartment-72-hours',
      'asu-sublease-pricing-guide',
      'asu-sublease-photos-that-rent',
      'asu-sublease-agreement-arizona-law',
      'asu-sublease-screening-guide',
      'asu-sublease-spring-2027',
      'asu-sublease-summer-2027',
      'asu-study-abroad-sublease',
      'asu-graduating-december-2026-lease',
      'asu-sublease-vs-lease-takeover',
      'asu-sublease-scam-protection',
      'asu-rent-out-spare-room',
    ],
  },
  {
    slug: 'listing-student-rentals',
    title: 'Listing & managing student rentals',
    blurb: 'For agents, landlords and owners near ASU.',
    intro:
      'The ASU student rental market from the other side: listing free and what a plan adds, why per-room pricing is the whole game, the 2027 leasing calendar, screening students without screening out the entire market, and surviving the August turnover week.',
    color: '#1d4ed8',
    audience: 'agent',
    keywords: [
      'list student rental ASU',
      'list a rental for free near ASU',
      'rent by the room ASU',
      'student tenant screening',
      'ASU student rental market report',
    ],
    articles: [
      'free-rental-listing-asu-landlords',
      'number-one-platform-asu-agents',
      'asu-student-rental-market-report-december-2026',
      'why-agents-list-near-asu',
      'asu-rent-by-room-strategy',
      'asu-landlord-leasing-calendar-2027',
      'asu-landlord-december-vacancy',
      'asu-student-tenant-screening',
      'asu-rental-pricing-strategy-2027',
      'asu-rental-listing-photos-guide',
      'asu-agent-commission-student-rentals',
      'asu-property-manager-vs-self-manage',
      'asu-august-turnover-playbook',
    ],
  },
]

/**
 * Articles deliberately in no topic.
 *
 * The two flagship pieces are about HomeHive's own position rather than about
 * a housing question, so they do not belong in a genre hub — inventing a "Why
 * HomeHive" topic to hold them would be a marketing shelf pretending to be
 * navigation. They are surfaced by the featured hero and the "Start here" band
 * instead. verify:blog requires every OTHER article to sit in a topic.
 */
export const TOPIC_EXEMPT = new Set([
  'homehive-rated-number-one-asu-platform',
  'number-one-housing-app-asu-campus',
])

export function topicBySlug(slug: string): Topic | undefined {
  return TOPICS.find(t => t.slug === slug)
}

/**
 * The topic's articles as full metadata rows, in the order the topic lists
 * them. Unknown slugs are dropped rather than rendered as dead links —
 * verify:blog is what stops one existing in the first place.
 */
export function topicArticles(topic: Topic): ArticleMeta[] {
  return topic.articles
    .map(slug => ARTICLES.find(a => a.slug === slug))
    .filter((a): a is ArticleMeta => Boolean(a))
}

/** Every topic an article belongs to — used for cross-links on the article. */
export function topicsForArticle(slug: string): Topic[] {
  return TOPICS.filter(t => t.articles.includes(slug))
}

/** Topics relevant to an audience tab. */
export function topicsFor(audience: Audience): Topic[] {
  if (audience === 'all') return TOPICS
  return TOPICS.filter(t => t.audience === audience || t.audience === 'all')
}
