/**
 * Honey — the HomeHive concierge.
 *
 * Honey is a *scripted* concierge, not a language model, and this file is the
 * whole script. Every message she sends and every reply she accepts is declared
 * here, which is the point: a housing answer that is wrong is worse than no
 * answer, so Honey never improvises about rent, terms or inventory. What she
 * does instead is interview the student one question at a time, build a real
 * `HousingRequestCriteria` out of the answers, and hand that to the same
 * matcher the `/looking` form uses (`src/lib/housingMatch.ts`). The listings she
 * shows are live rows, scored by the one engine — not a second opinion about
 * what fits.
 *
 * Nothing here touches the network or the database, so the UI, the matches API
 * and `npm run verify:honey` all import the same script.
 *
 * Two rules worth keeping:
 *   • No invented figures. Honey quotes a listing's own price, or the platform
 *     facts that are true by construction (students pay HomeHive nothing, there
 *     is no broker fee, posting a place is free). She never states an "average"
 *     utility bill or a market rent — see `COST_CHECKLIST`, which tells a
 *     student what to *ask about* rather than what to expect.
 *   • Free text is never pretended to be understood. At the opening menu it is
 *     keyword-routed to a journey (`routeFreeText`); inside a journey it is
 *     kept as a note on the request and the current question is asked again.
 *     Honey saying "I kept that" is true; Honey answering it would not be.
 */

import {
  COMMUTE_MODES,
  FURNISHED_PREFS,
  LAUNDRY_PREFS,
  LEASE_LENGTHS,
  MUST_HAVE_CHIPS,
  PARKING_NEEDS,
  REQUEST_TYPES,
  SPACE_TYPES,
  type CommuteMode,
  type FurnishedPref,
  type HousingRequestCriteria,
  type LaundryPref,
  type LeaseLength,
  type ParkingNeed,
  type RequestType,
  type SpaceType,
} from './housingRequests'

export const HONEY_NAME = 'Honey'

/** Where the chat lives. One constant so the bubble and the links agree. */
export const HONEY_PATH = '/honey'

// ── DATES ────────────────────────────────────────────────────────────────────

/**
 * Today in America/Phoenix, as `YYYY-MM-DD`.
 *
 * Every date in this product is decided in Phoenix, and the reason shows up
 * here too: a student in Tempe opening Honey at 9pm must not be offered a
 * move-in month that the server's UTC clock already considers last month.
 */
export function honeyToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** First day of the month `offset` months after the month `isoDay` falls in. */
function monthStart(isoDay: string, offset: number): string {
  const [y, m] = isoDay.split('-').map(Number)
  const zero = (m - 1) + offset
  const year = y + Math.floor(zero / 12)
  const month = ((zero % 12) + 12) % 12
  return `${year}-${String(month + 1).padStart(2, '0')}-01`
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function monthLabel(isoDay: string): string {
  const [y, m] = isoDay.split('-').map(Number)
  return `${MONTH_NAMES[m - 1]} ${y}`
}

// ── THE SCRIPT'S SHAPE ───────────────────────────────────────────────────────

export type HoneyJourneyId =
  | 'room'
  | 'semester'
  | 'takeover'
  | 'group'
  | 'cost'
  | 'host'

export type HoneyAudience = 'student' | 'host'

/**
 * What Honey has learned so far. A superset of `HousingRequestCriteria`'s
 * fields plus the journey and any free text, so `criteriaFrom` can build a
 * valid request out of a half-finished conversation.
 */
export type HoneyAnswers = {
  journey?: HoneyJourneyId
  request_type?: RequestType
  space_type?: SpaceType | null
  budget_min?: number | null
  budget_max?: number | null
  budget_includes_utilities?: boolean | null
  move_in_from?: string | null
  move_in_flexible?: boolean
  move_out_by?: string | null
  lease_length?: LeaseLength | null
  commute_mode?: CommuteMode | null
  max_commute_minutes?: number | null
  areas?: string[]
  occupants?: number
  open_to_strangers?: boolean | null
  has_pets?: boolean
  parking?: ParkingNeed | null
  furnished?: FurnishedPref | null
  laundry?: LaundryPref | null
  must_haves?: string[]
  /** Free text, and answers that are context rather than criteria. */
  notes?: string[]
}

/** Fields that accumulate rather than overwrite when a patch is merged. */
const LIST_FIELDS = ['areas', 'must_haves', 'notes'] as const

export type HoneyOption = {
  id: string
  label: string
  /** Second line, when the label alone would be ambiguous. */
  hint?: string
  /** What choosing this teaches Honey. */
  patch?: Partial<HoneyAnswers>
  /** Jump instead of falling through to the next node in the journey. */
  next?: string
}

/** A row in an explainer card. Facts and questions — never invented figures. */
export type CostLine = { label: string; detail: string }

export type HoneyNode =
  /** One question, answered with chips. `multi` lets them pick several. */
  | {
      id: string
      kind: 'ask'
      say: string[]
      options: readonly HoneyOption[]
      multi?: boolean
      /** Label for the "that's everything" chip on a multi question. */
      doneLabel?: string
    }
  /** A short explainer with a structured card, then one chip to carry on. */
  | {
      id: string
      kind: 'brief'
      say: string[]
      lines: readonly CostLine[]
      options: readonly HoneyOption[]
    }
  /** Honey goes and scores live listings against everything she has. */
  | { id: string; kind: 'matches'; say: string[] }
  /** The end of a journey: a closing word and somewhere to go. */
  | {
      id: string
      kind: 'wrap'
      say: string[]
      actions: readonly HoneyAction[]
    }

export type HoneyAction = {
  label: string
  href: string
  hint?: string
  /** The one action worth the gold. At most one per wrap. */
  primary?: boolean
}

export type HoneyJourney = {
  id: HoneyJourneyId
  audience: HoneyAudience
  /** The chip in the opening menu and in the pop-up. */
  prompt: string
  /** Under the chip — what this journey actually does for them. */
  blurb: string
  glyph: string
  /** Words that route a typed message here. Lowercase, matched as substrings. */
  keywords: readonly string[]
  /** Set on the answers the moment the journey starts. */
  seed: Partial<HoneyAnswers>
  nodes: readonly HoneyNode[]
}

// ── SHARED QUESTION BLOCKS ───────────────────────────────────────────────────
// The same question asked in four journeys is written once. A budget band that
// drifts between journeys is a bug nobody sees until the matches disagree.

const ROOM_BUDGETS: readonly HoneyOption[] = [
  { id: 'b1', label: 'Under $600',      patch: { budget_min: null, budget_max: 600 } },
  { id: 'b2', label: '$600 – $800',     patch: { budget_min: 600,  budget_max: 800 } },
  { id: 'b3', label: '$800 – $1,000',   patch: { budget_min: 800,  budget_max: 1000 } },
  { id: 'b4', label: '$1,000 – $1,300', patch: { budget_min: 1000, budget_max: 1300 } },
  { id: 'b5', label: 'Over $1,300',     patch: { budget_min: 1300, budget_max: null } },
  { id: 'b6', label: "I'm not sure yet", hint: "Show me what's out there",
    patch: { budget_min: null, budget_max: null, notes: ['Budget still open'] } },
]

const WHOLE_PLACE_BUDGETS: readonly HoneyOption[] = [
  { id: 'g1', label: 'Under $1,800',    patch: { budget_min: null, budget_max: 1800 } },
  { id: 'g2', label: '$1,800 – $2,400', patch: { budget_min: 1800, budget_max: 2400 } },
  { id: 'g3', label: '$2,400 – $3,200', patch: { budget_min: 2400, budget_max: 3200 } },
  { id: 'g4', label: '$3,200 – $4,000', patch: { budget_min: 3200, budget_max: 4000 } },
  { id: 'g5', label: 'Over $4,000',     patch: { budget_min: 4000, budget_max: null } },
]

/**
 * How they get to campus, and the ceiling that implies.
 *
 * The minutes are the matcher's own currency — `commuteMinutes()` turns a
 * listing's distance into minutes for the mode chosen — so these are ceilings
 * on a door-to-door trip, not on distance.
 */
const COMMUTES: readonly HoneyOption[] = [
  { id: 'c-walk',    label: 'Walking',           hint: 'Keep it under ~20 min on foot',
    patch: { commute_mode: 'walk',    max_commute_minutes: 20 } },
  { id: 'c-bike',    label: 'Biking',            hint: 'Under ~15 min on a bike',
    patch: { commute_mode: 'bike',    max_commute_minutes: 15 } },
  { id: 'c-transit', label: 'Light rail or bus', hint: 'Under ~30 min on transit',
    patch: { commute_mode: 'transit', max_commute_minutes: 30 } },
  { id: 'c-drive',   label: 'Driving',           hint: 'Under ~25 min, parking matters',
    patch: { commute_mode: 'drive',   max_commute_minutes: 25, parking: 'required' } },
  { id: 'c-any',     label: 'Any of those',      hint: "Distance isn't my constraint",
    patch: { commute_mode: 'any',     max_commute_minutes: null } },
]

const SPACES: readonly HoneyOption[] = [
  { id: 's-private', label: 'My own room', hint: 'Shared kitchen and living room',
    patch: { space_type: 'private_room' } },
  { id: 's-shared',  label: "I'd share a room", hint: 'The cheapest way to live near campus',
    patch: { space_type: 'shared_room' } },
  { id: 's-studio',  label: 'A studio to myself', patch: { space_type: 'studio' } },
  { id: 's-any',     label: 'Either works', patch: { space_type: 'any' } },
]

/** Must-haves. Every label is a `MUST_HAVE_CHIPS` value — the matcher scores on them. */
const MUSTS: readonly HoneyOption[] = [
  { id: 'm-util',  label: 'Utilities included', patch: { must_haves: ['Utilities included'] } },
  { id: 'm-laun',  label: 'In-unit laundry',    patch: { must_haves: ['In-unit laundry'], laundry: 'in_unit' } },
  { id: 'm-bath',  label: 'Private bathroom',   patch: { must_haves: ['Private bathroom'] } },
  { id: 'm-furn',  label: 'Furnished',          patch: { must_haves: ['Furnished'], furnished: 'furnished' } },
  { id: 'm-park',  label: 'Parking included',   patch: { must_haves: ['Parking included'], parking: 'required' } },
  { id: 'm-pet',   label: 'Pet friendly',       patch: { must_haves: ['Pet friendly'], has_pets: true } },
  { id: 'm-quiet', label: 'Quiet / study friendly', patch: { must_haves: ['Quiet / study friendly'] } },
  { id: 'm-gym',   label: 'Gym',                patch: { must_haves: ['Gym'] } },
]

/**
 * Move-in months, counted forward from today in Phoenix.
 *
 * Built at call time rather than declared, because a hard-coded "August" chip
 * is wrong for most of the year and quietly files a request for a month that
 * has already gone.
 */
export function moveInOptions(today = honeyToday()): readonly HoneyOption[] {
  const laterMonths = [1, 2, 3, 4, 5].map(offset => {
    const iso = monthStart(today, offset)
    return {
      id: `mi-${iso}`,
      label: monthLabel(iso),
      patch: { move_in_from: iso, move_in_flexible: false },
    }
  })
  return [
    { id: 'mi-asap', label: 'As soon as possible',
      patch: { move_in_from: today, move_in_flexible: true } },
    ...laterMonths,
    { id: 'mi-flex', label: "I'm flexible", hint: 'Show me everything, sort it later',
      patch: { move_in_from: null, move_in_flexible: true } },
  ]
}

const TERMS: readonly HoneyOption[] = [
  { id: 't-year',  label: 'The academic year', hint: 'August through May',
    patch: { lease_length: 'academic_year' } },
  { id: 't-12',    label: 'A full 12 months', patch: { lease_length: 'twelve_months' } },
  { id: 't-6',     label: 'About six months', patch: { lease_length: 'six_months' } },
  { id: 't-month', label: 'Month to month',   patch: { lease_length: 'month_to_month' } },
  { id: 't-flex',  label: "Whatever's available", patch: { lease_length: 'flexible' } },
]

// ── WHAT A STUDENT ACTUALLY PAYS ─────────────────────────────────────────────

/**
 * The cost conversation, as a checklist rather than a quote.
 *
 * There is deliberately not a single dollar figure in here. Utilities, deposits
 * and parking vary per listing, and a made-up average is the kind of number a
 * student budgets against and then resents. What is stated are the things that
 * are true of every listing on HomeHive by construction: students pay us
 * nothing, and there is no broker fee.
 */
export const COST_CHECKLIST: readonly CostLine[] = [
  { label: 'Rent',
    detail: 'The number on the listing. For a by-the-room place it is per room, not for the whole house.' },
  { label: 'Utilities',
    detail: 'Sometimes bundled into rent, sometimes split between housemates. The listing says which — if it does not, ask before you sign.' },
  { label: 'Deposit',
    detail: 'A one-time amount held and returned, minus anything the move-out inspection finds. Listings show it when the host has set one.' },
  { label: 'Parking',
    detail: 'Free street parking near campus is rare. Ask whether a spot is included or costs extra.' },
  { label: 'HomeHive',
    detail: 'Nothing. Students never pay us, and there is no broker fee on anything listed here.' },
]

// ── THE JOURNEYS ─────────────────────────────────────────────────────────────

const RESTART: HoneyAction = { label: 'Ask me something else', href: `${HONEY_PATH}?restart=1` }

const BROWSE: HoneyAction = {
  label: 'Browse every listing',
  href: '/homes',
  hint: 'Filter it yourself',
}

const FILE_REQUEST: HoneyAction = {
  label: 'Post what you need',
  href: '/looking',
  hint: 'Hosts come to you — free, no account',
  primary: true,
}

export const JOURNEYS: readonly HoneyJourney[] = [
  // ── 1. A room near campus ──────────────────────────────────────────────────
  {
    id: 'room',
    audience: 'student',
    prompt: 'Find me a room near campus',
    blurb: 'The usual one: a room, a budget, a walk to class.',
    glyph: '🛏️',
    keywords: ['room', 'rent a room', 'near campus', 'walk to campus', 'housing', 'place to live', 'apartment'],
    seed: { request_type: 'room' },
    nodes: [
      {
        id: 'room.budget',
        kind: 'ask',
        say: [
          "Let's find you a room. I'll ask a few quick things, then show you what actually fits.",
          'What can you put toward rent each month?',
        ],
        options: ROOM_BUDGETS,
      },
      {
        id: 'room.space',
        kind: 'ask',
        say: ['Your own room, or would you share one to bring the rent down?'],
        options: SPACES,
      },
      {
        id: 'room.commute',
        kind: 'ask',
        say: ['How are you getting to campus?'],
        options: COMMUTES,
      },
      {
        id: 'room.term',
        kind: 'ask',
        say: ['How long do you need it for?'],
        options: TERMS,
      },
      {
        id: 'room.movein',
        kind: 'ask',
        say: ['When do you need to be in?'],
        options: moveInOptions(),
      },
      {
        id: 'room.musts',
        kind: 'ask',
        say: ["Last one. Anything here you won't live without?"],
        options: MUSTS,
        multi: true,
        doneLabel: "That's everything — show me",
      },
      {
        id: 'room.matches',
        kind: 'matches',
        say: ['Scoring every live listing against that now.'],
      },
      {
        id: 'room.wrap',
        kind: 'wrap',
        say: [
          'Message any of those and the host gets it straight away — no agent in between.',
          "If none of them land, post what you're looking for instead. Hosts with a room opening up see it and come to you.",
        ],
        actions: [FILE_REQUEST, BROWSE, RESTART],
      },
    ],
  },

  // ── 2. One semester only ───────────────────────────────────────────────────
  {
    id: 'semester',
    audience: 'student',
    prompt: 'I only need a place for one semester',
    blurb: 'Sublease, summer, internship — short stays get their own hunt.',
    glyph: '📅',
    keywords: ['semester', 'sublease', 'short term', 'summer', 'internship', 'few months', 'spring', 'fall'],
    seed: { request_type: 'sublease' },
    nodes: [
      {
        id: 'semester.window',
        kind: 'ask',
        say: [
          "Short stays are their own market — they're mostly people subleasing a place they already hold.",
          'Which stretch do you need?',
        ],
        options: [
          { id: 'w-spring', label: 'Spring semester', hint: 'January through May',
            patch: { lease_length: 'six_months', notes: ['Needs the spring semester'] } },
          { id: 'w-summer', label: 'Summer only', hint: 'May through August',
            patch: { lease_length: 'summer_only', notes: ['Needs the summer only'] } },
          { id: 'w-fall',   label: 'Fall semester', hint: 'August through December',
            patch: { lease_length: 'six_months', notes: ['Needs the fall semester'] } },
          { id: 'w-few',    label: 'Just a few months', hint: 'An internship or a gap',
            patch: { lease_length: 'month_to_month', notes: ['A few months — internship or gap'] } },
        ],
      },
      {
        id: 'semester.movein',
        kind: 'ask',
        say: ['When would you move in?'],
        options: moveInOptions(),
      },
      {
        id: 'semester.budget',
        kind: 'ask',
        say: ['And the monthly ceiling?'],
        options: ROOM_BUDGETS,
      },
      {
        id: 'semester.furnished',
        kind: 'ask',
        say: ['Furniture is worth settling now, because nobody buys a couch for four months.'],
        options: [
          { id: 'f-yes',  label: 'Must be furnished',
            patch: { furnished: 'furnished', must_haves: ['Furnished'] } },
          { id: 'f-some', label: 'A bed and a desk is plenty',
            patch: { furnished: 'either', notes: ['Wants at least a bed and a desk'] } },
          { id: 'f-no',   label: "I'll bring my own", patch: { furnished: 'either' } },
        ],
      },
      {
        id: 'semester.space',
        kind: 'ask',
        say: ['Own room, or sharing?'],
        options: SPACES,
      },
      {
        id: 'semester.matches',
        kind: 'matches',
        say: ["Here's what's live right now that could work."],
      },
      {
        id: 'semester.wrap',
        kind: 'wrap',
        say: [
          'Straight with you: short-term stock turns over week to week, and the good ones go in days.',
          'Post the dates you need and you get told the moment something matching goes up — that beats checking back.',
        ],
        actions: [
          FILE_REQUEST,
          { label: 'Subleases and transfers', href: '/homes?q=sublease', hint: 'Browse the short-term side' },
          RESTART,
        ],
      },
    ],
  },

  // ── 3. Taking over someone's lease ─────────────────────────────────────────
  {
    id: 'takeover',
    audience: 'student',
    prompt: "I want to take over someone's lease",
    blurb: 'Someone is leaving mid-term. You finish it — often cheaper.',
    glyph: '🔁',
    keywords: ['take over', 'takeover', 'lease transfer', 'transfer', 'relet', 'assume a lease', 'someone leaving'],
    seed: { request_type: 'lease_takeover' },
    nodes: [
      {
        id: 'takeover.when',
        kind: 'ask',
        say: [
          'Good instinct. A lease someone needs off their hands is often the cheapest door into a place that is already furnished and already running.',
          'How soon do you need to be in?',
        ],
        options: [
          { id: 'tk-now',  label: 'Right away',
            patch: { move_in_from: honeyToday(), move_in_flexible: false } },
          { id: 'tk-next', label: 'Next month',
            patch: { move_in_from: monthStart(honeyToday(), 1), move_in_flexible: false } },
          { id: 'tk-3',    label: 'Within three months',
            patch: { move_in_from: null, move_in_flexible: true } },
          { id: 'tk-flex', label: 'Whenever the right one shows up',
            patch: { move_in_from: null, move_in_flexible: true } },
        ],
      },
      {
        id: 'takeover.budget',
        kind: 'ask',
        say: ["What's the most you'd take on per month?"],
        options: ROOM_BUDGETS,
      },
      {
        id: 'takeover.space',
        kind: 'ask',
        say: ['Are you taking over a room, or a whole unit?'],
        options: [
          { id: 'tk-room',  label: 'A room in a place', patch: { space_type: 'private_room' } },
          { id: 'tk-whole', label: 'The whole unit',    patch: { space_type: 'entire_place' } },
          { id: 'tk-any',   label: 'Either',            patch: { space_type: 'any' } },
        ],
      },
      {
        id: 'takeover.brief',
        kind: 'brief',
        say: ['Before the listings — three things to check on any handoff, because this is where people get caught.'],
        lines: [
          { label: 'Who signs',
            detail: 'A transfer puts you on the lease and takes them off. A sublease leaves their name on it and you answer to them. Ask which one this is.' },
          { label: 'The owner has to agree',
            detail: 'No handshake with the current renter binds the owner. Get the approval in writing before you pay anything.' },
          { label: 'Term and deposit',
            detail: 'You inherit the end date, and the deposit may be theirs to recover rather than yours. Settle both before you move a box.' },
        ],
        options: [{ id: 'tk-ok', label: "Got it — show me what's available" }],
      },
      {
        id: 'takeover.matches',
        kind: 'matches',
        say: ['Scoring the live listings against that.'],
      },
      {
        id: 'takeover.wrap',
        kind: 'wrap',
        say: [
          'Transfers come up suddenly — an internship, a graduation, a move home — so the list changes constantly.',
          'Post what you want to take over and the people who need out find you first.',
        ],
        actions: [FILE_REQUEST, BROWSE, RESTART],
      },
    ],
  },

  // ── 4. A whole place for a group ───────────────────────────────────────────
  {
    id: 'group',
    audience: 'student',
    prompt: 'My friends and I want a whole house',
    blurb: 'Whole-place hunting, with the per-person split on every result.',
    glyph: '🏠',
    keywords: ['house', 'friends', 'group', 'whole place', 'roommates', 'four of us', 'apartment together'],
    seed: { request_type: 'whole_place', space_type: 'entire_place' },
    nodes: [
      {
        id: 'group.size',
        kind: 'ask',
        say: [
          'Renting as a group is the cheapest rent per person near campus, and hosts here like it — one lease, everyone signs.',
          'How many of you are there?',
        ],
        options: [
          { id: 'n2', label: 'Two of us',   patch: { occupants: 2 } },
          { id: 'n3', label: 'Three',       patch: { occupants: 3 } },
          { id: 'n4', label: 'Four',        patch: { occupants: 4 } },
          { id: 'n5', label: 'Five',        patch: { occupants: 5 } },
          { id: 'n6', label: 'Six or more', patch: { occupants: 6 } },
          { id: 'n0', label: 'Still forming the group', hint: "I'll need people too",
            patch: { occupants: 2, open_to_strangers: true, notes: ['Group is still forming — needs roommates too'] } },
        ],
      },
      {
        id: 'group.budget',
        kind: 'ask',
        say: ["What can the group cover in total each month? I'll show the per-person split on everything."],
        options: WHOLE_PLACE_BUDGETS,
      },
      {
        id: 'group.commute',
        kind: 'ask',
        say: ['How does the group get to campus?'],
        options: COMMUTES,
      },
      {
        id: 'group.movein',
        kind: 'ask',
        say: ['When do you want to be in?'],
        options: moveInOptions(),
      },
      {
        id: 'group.musts',
        kind: 'ask',
        say: ['Anything the house has to have?'],
        options: MUSTS,
        multi: true,
        doneLabel: "That's it — show me houses",
      },
      {
        id: 'group.matches',
        kind: 'matches',
        say: ['Finding whole places that fit all of you.'],
      },
      {
        id: 'group.wrap',
        kind: 'wrap',
        say: [
          'One of you messages the host, not all five — it reads better and gets answered faster.',
          'Still short a person? The roommates board is where groups and people find each other.',
        ],
        actions: [
          FILE_REQUEST,
          { label: 'Find a roommate', href: '/roommates', hint: 'Fill the last spot' },
          BROWSE,
          RESTART,
        ],
      },
    ],
  },

  // ── 5. What it actually costs ──────────────────────────────────────────────
  {
    id: 'cost',
    audience: 'student',
    prompt: 'What will this actually cost me?',
    blurb: 'Rent is one line. Here is the rest of it, honestly.',
    glyph: '💸',
    keywords: ['cost', 'price', 'how much', 'budget', 'fees', 'deposit', 'utilities', 'afford', 'expensive'],
    seed: {},
    nodes: [
      {
        id: 'cost.what',
        kind: 'ask',
        say: ['Happy to. What are you pricing out?'],
        options: [
          { id: 'cw-room',  label: 'A room in a place',
            patch: { request_type: 'room', space_type: 'private_room' } },
          { id: 'cw-whole', label: 'A whole apartment or house',
            patch: { request_type: 'whole_place', space_type: 'entire_place' } },
          { id: 'cw-short', label: 'A short-term stay',
            patch: { request_type: 'sublease', space_type: 'any' } },
        ],
      },
      {
        id: 'cost.breakdown',
        kind: 'brief',
        say: [
          "I won't quote you an average, because averages are how people end up short in month two. Here is every line that will actually hit your account:",
        ],
        lines: COST_CHECKLIST,
        options: [{ id: 'cb-ok', label: 'Makes sense' }],
      },
      {
        id: 'cost.allin',
        kind: 'ask',
        say: ['So when you name a number, is it all-in or rent only?'],
        options: [
          { id: 'ca-all',   label: 'All-in', hint: 'Rent and utilities together',
            patch: { budget_includes_utilities: true } },
          { id: 'ca-rent',  label: 'Rent only', hint: "I'll handle utilities on top",
            patch: { budget_includes_utilities: false } },
          { id: 'ca-dunno', label: 'Not sure', patch: { budget_includes_utilities: null } },
        ],
      },
      {
        id: 'cost.budget',
        kind: 'ask',
        say: ['And the number itself?'],
        options: ROOM_BUDGETS,
      },
      {
        id: 'cost.commute',
        kind: 'ask',
        say: ['Last thing — how far from campus can you live? It is the single biggest lever on the rent.'],
        options: COMMUTES,
      },
      {
        id: 'cost.matches',
        kind: 'matches',
        say: ['Here is what that budget genuinely buys right now.'],
      },
      {
        id: 'cost.wrap',
        kind: 'wrap',
        say: [
          "Every price you just saw is the host's own number. We do not mark anything up and we never charge the student.",
          'The student guide goes deeper on deposits, co-signers and what a lease can and cannot ask of you.',
        ],
        actions: [
          { label: 'Read the student guide', href: '/student-guide',
            hint: 'Deposits, co-signers, lease traps', primary: true },
          // Deliberately not the shared `FILE_REQUEST`: the guide is the gold
          // here, and two primaries in one wrap is no primary at all.
          { label: 'Post what you need', href: '/looking', hint: 'Hosts come to you — free, no account' },
          RESTART,
        ],
      },
    ],
  },

  // ── 6. The host side: handing a place off ──────────────────────────────────
  {
    id: 'host',
    audience: 'host',
    prompt: "I'm leaving my place and need someone to take it",
    blurb: 'For renters, owners and agents handing a lease to a student.',
    glyph: '🔑',
    keywords: [
      'leaving', 'my place', 'sublet my', 'list my', 'hand off', 'transfer my lease',
      'landlord', 'agent', 'property manager', 'post a listing', 'rent out',
    ],
    seed: {},
    nodes: [
      {
        id: 'host.kind',
        kind: 'ask',
        say: [
          "You're in the right place — students looking for exactly this are the people on the other side of me all day.",
          'What are you handing over?',
        ],
        options: [
          { id: 'hk-sub',   label: 'A sublease', hint: 'My name stays on the lease',
            patch: { notes: ['Handing off: sublease, stays on the lease'] } },
          { id: 'hk-trans', label: 'A lease transfer', hint: "They sign, I'm out",
            patch: { notes: ['Handing off: full lease transfer'] } },
          { id: 'hk-room',  label: 'One room in my place', hint: "I'm staying, a housemate is leaving",
            patch: { notes: ['Handing off: a single room, host stays'] } },
          { id: 'hk-many',  label: 'Several units', hint: 'I manage more than one place',
            patch: { notes: ['Has several units to fill'] } },
        ],
      },
      {
        id: 'host.when',
        kind: 'ask',
        say: ['When does it need to be filled?'],
        options: [
          { id: 'hw-now',   label: "It's empty now", hint: 'Every week costs me rent',
            patch: { notes: ['Vacant now'] } },
          { id: 'hw-month', label: 'Within a month',      patch: { notes: ['Needs filling within a month'] } },
          { id: 'hw-term',  label: 'Before next term',    patch: { notes: ['Filling before next term'] } },
          { id: 'hw-plan',  label: 'Just planning ahead', patch: { notes: ['Planning ahead'] } },
        ],
      },
      {
        id: 'host.terms',
        kind: 'ask',
        say: [
          'The fastest handoffs on here are the ones that give a student a reason to move now.',
          'Are you offering anything?',
        ],
        options: [
          { id: 'ht-month', label: "I'll cover part of a month",
            patch: { notes: ['Offering: part of a month covered'] } },
          { id: 'ht-fee',   label: "I'll pay the transfer fee",
            patch: { notes: ['Offering: transfer fee covered'] } },
          { id: 'ht-under', label: "It's priced under market",
            patch: { notes: ['Priced under market'] } },
          { id: 'ht-none',  label: "Nothing — it's a fair deal",
            patch: { notes: ['No incentive offered'] } },
        ],
      },
      {
        id: 'host.who',
        kind: 'ask',
        say: ['And who am I talking to?'],
        options: [
          { id: 'hu-me',     label: "I'm the renter leaving", patch: { notes: ['Is the departing renter'] } },
          { id: 'hu-friend', label: "I'm helping a friend",   patch: { notes: ['Helping someone else list'] } },
          { id: 'hu-owner',  label: 'I own the place',        patch: { notes: ['Is the owner'] } },
          { id: 'hu-agent',  label: "I'm an agent or manager", hint: 'I place students into units',
            patch: { notes: ['Agent or property manager'] }, next: 'host.agent' },
        ],
      },
      {
        id: 'host.wrap',
        kind: 'wrap',
        say: [
          'Then here is the whole process: post it, and students message you directly. Posting is free and the listing goes live immediately — no review queue, no listing fee.',
          'A paid plan only matters once the inquiries start: it is what unlocks who asked, their contact details, and the tools for screening, leases and rent. Being seen never costs anything.',
        ],
        actions: [
          { label: 'Post your place free', href: '/list-your-place',
            hint: 'Live in minutes — start without an account', primary: true },
          { label: 'What hosts get', href: '/for-landlords' },
          { label: 'Plans and pricing', href: '/pricing' },
          RESTART,
        ],
      },
      {
        id: 'host.agent',
        kind: 'wrap',
        say: [
          'Then you should know the shape of it: every listing you post is public and free, immediately, however many you add. Students message the listing directly.',
          'A plan is what turns those inquiries into contacts you can work — names, emails, phone numbers, follow-up tooling — and it is priced on how many properties you hold.',
        ],
        actions: [
          { label: 'Post your first place', href: '/list-your-place', hint: 'Free, live immediately', primary: true },
          { label: 'Plans by property count', href: '/pricing', hint: 'Starter, Growth, Unlimited' },
          { label: 'What hosts get', href: '/for-landlords' },
          RESTART,
        ],
      },
    ],
  },
]

export const JOURNEY_BY_ID: Record<HoneyJourneyId, HoneyJourney> = Object.fromEntries(
  JOURNEYS.map(j => [j.id, j]),
) as Record<HoneyJourneyId, HoneyJourney>

/** The chips the pop-up shows: two student starts, then the host one. */
export const POPUP_PROMPTS: readonly HoneyJourneyId[] = ['room', 'semester', 'host']

export const HONEY_GREETING: readonly string[] = [
  "Hi — I'm Honey, the HomeHive concierge. 🍯",
  "Tell me what you need and I'll narrow it to the listings that actually fit, then hand you straight to the host. No account, no fee, no agent in the middle.",
  'Where do you want to start?',
]

// ── RUNNING THE SCRIPT ───────────────────────────────────────────────────────

/** Merge a patch into the answers, accumulating the list fields. */
export function mergeAnswers(answers: HoneyAnswers, patch?: Partial<HoneyAnswers>): HoneyAnswers {
  if (!patch) return answers
  const next: HoneyAnswers = { ...answers }
  for (const [key, value] of Object.entries(patch) as [keyof HoneyAnswers, unknown][]) {
    if ((LIST_FIELDS as readonly string[]).includes(key as string) && Array.isArray(value)) {
      const existing = (next[key] as string[] | undefined) ?? []
      // Deduped: a multi question answered twice must not double a must-have
      // and skew the amenity bonus, which is scored as hits / asked.
      const merged = [...existing]
      for (const v of value as string[]) if (!merged.includes(v)) merged.push(v)
      ;(next[key] as unknown) = merged
    } else {
      ;(next[key] as unknown) = value
    }
  }
  return next
}

/** The node after `nodeId`, honouring an option's jump. `null` ends the journey. */
export function nextNode(
  journey: HoneyJourney,
  nodeId: string,
  option?: HoneyOption,
): HoneyNode | null {
  if (option?.next) return journey.nodes.find(n => n.id === option.next) ?? null
  const i = journey.nodes.findIndex(n => n.id === nodeId)
  if (i < 0) return null
  return journey.nodes[i + 1] ?? null
}

export function findNode(journey: HoneyJourney, nodeId: string): HoneyNode | null {
  return journey.nodes.find(n => n.id === nodeId) ?? null
}

/**
 * Route a typed message to a journey, or `null` when nothing is a confident
 * match. `null` is the honest answer and the UI shows the menu again — guessing
 * a journey from an unmatched sentence is how a scripted bot starts lying.
 */
export function routeFreeText(text: string): HoneyJourneyId | null {
  const t = text.toLowerCase()
  let best: { id: HoneyJourneyId; hit: number } | null = null
  for (const j of JOURNEYS) {
    for (const kw of j.keywords) {
      if (t.includes(kw) && (!best || kw.length > best.hit)) {
        best = { id: j.id, hit: kw.length }
      }
    }
  }
  return best?.id ?? null
}

// ── TRUSTING NOTHING FROM THE WIRE ───────────────────────────────────────────

/**
 * Rebuild a conversation's answers from an untrusted body.
 *
 * It lives here, next to the script and away from the route, so
 * `npm run verify:honey` can prove it without standing up a Supabase client.
 * The matches endpoint is public and unauthenticated, so this is the only
 * validation there is.
 *
 * Unrecognised values become null rather than an error: a chat that 400s
 * because one chip id drifted is worse for the student than a slightly broader
 * search, and every field here is a preference, not a permission.
 */

const valuesOf = <T extends string>(opts: readonly { value: T }[]) =>
  new Set<string>(opts.map(o => o.value))

const REQUEST_TYPE_VALUES = valuesOf(REQUEST_TYPES)
const SPACE_TYPE_VALUES   = valuesOf(SPACE_TYPES)
const LEASE_LENGTH_VALUES = valuesOf(LEASE_LENGTHS)
const COMMUTE_VALUES      = valuesOf(COMMUTE_MODES)
const PARKING_VALUES      = valuesOf(PARKING_NEEDS)
const FURNISHED_VALUES    = valuesOf(FURNISHED_PREFS)
const LAUNDRY_VALUES      = valuesOf(LAUNDRY_PREFS)
const MUST_HAVE_VALUES    = new Set<string>(MUST_HAVE_CHIPS)

function oneOf<T extends string>(raw: unknown, allowed: Set<string>): T | null {
  return typeof raw === 'string' && allowed.has(raw) ? (raw as T) : null
}

/**
 * A number inside a sane range, or null.
 *
 * The `raw == null` guard is the whole point and was a real bug without it:
 * `Number(null)` is `0`, not `NaN`, so an absent ceiling came back as a ceiling
 * of zero. "Over $1,300" sets `budget_max: null`, which meant every listing
 * priced above nothing was disqualified and the student was told there was
 * nothing close. An empty string coerces the same way.
 */
function num(raw: unknown, min: number, max: number): number | null {
  if (raw == null || raw === '' || typeof raw === 'boolean') return null
  const n = Number(raw)
  if (!Number.isFinite(n)) return null
  return n >= min && n <= max ? Math.round(n) : null
}

function bool(raw: unknown): boolean | null {
  return typeof raw === 'boolean' ? raw : null
}

/** `YYYY-MM-DD` and nothing else — the matcher does date arithmetic on it. */
function isoDay(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  return Number.isNaN(new Date(`${raw}T00:00:00Z`).getTime()) ? null : raw
}

function list(v: unknown, allowed: Set<string>, cap: number): string[] {
  return Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && allowed.has(x)))].slice(0, cap)
    : []
}

export function sanitizeAnswers(raw: unknown): HoneyAnswers {
  const b = (raw ?? {}) as Record<string, unknown>

  return {
    request_type: oneOf<RequestType>(b.request_type, REQUEST_TYPE_VALUES) ?? undefined,
    space_type: oneOf<SpaceType>(b.space_type, SPACE_TYPE_VALUES),
    budget_min: num(b.budget_min, 0, 20000),
    budget_max: num(b.budget_max, 0, 20000),
    budget_includes_utilities: bool(b.budget_includes_utilities),
    move_in_from: isoDay(b.move_in_from),
    move_in_flexible: bool(b.move_in_flexible) ?? true,
    move_out_by: isoDay(b.move_out_by),
    lease_length: oneOf<LeaseLength>(b.lease_length, LEASE_LENGTH_VALUES),
    commute_mode: oneOf<CommuteMode>(b.commute_mode, COMMUTE_VALUES),
    max_commute_minutes: num(b.max_commute_minutes, 1, 240),
    areas: [],
    occupants: num(b.occupants, 1, 12) ?? 1,
    open_to_strangers: bool(b.open_to_strangers),
    has_pets: bool(b.has_pets) ?? false,
    parking: oneOf<ParkingNeed>(b.parking, PARKING_VALUES),
    furnished: oneOf<FurnishedPref>(b.furnished, FURNISHED_VALUES),
    laundry: oneOf<LaundryPref>(b.laundry, LAUNDRY_VALUES),
    must_haves: list(b.must_haves, MUST_HAVE_VALUES, MUST_HAVE_CHIPS.length),
  }
}

// ── WHAT THE MATCHER IS GIVEN ────────────────────────────────────────────────

/**
 * Turn a conversation into a real request.
 *
 * Every field the matcher reads is present and typed, because a half-built
 * criteria object scores differently rather than failing: an absent
 * `budget_max`, for instance, is a neutral 60% of the heaviest dimension, not
 * an error anyone sees.
 */
export function criteriaFrom(answers: HoneyAnswers): HousingRequestCriteria {
  return {
    request_type: answers.request_type ?? 'room',
    space_type: answers.space_type ?? null,
    budget_min: answers.budget_min ?? null,
    budget_max: answers.budget_max ?? null,
    budget_includes_utilities: answers.budget_includes_utilities ?? null,
    move_in_from: answers.move_in_from ?? null,
    move_in_flexible: answers.move_in_flexible ?? true,
    move_out_by: answers.move_out_by ?? null,
    lease_length: answers.lease_length ?? null,
    commute_mode: answers.commute_mode ?? null,
    max_commute_minutes: answers.max_commute_minutes ?? null,
    areas: answers.areas ?? [],
    occupants: answers.occupants ?? 1,
    open_to_strangers: answers.open_to_strangers ?? null,
    has_pets: answers.has_pets ?? false,
    parking: answers.parking ?? null,
    furnished: answers.furnished ?? null,
    laundry: answers.laundry ?? null,
    gender_preference: null,
    must_haves: answers.must_haves ?? [],
  }
}

const SPACE_WORDS: Record<SpaceType, string> = {
  private_room: 'private room',
  shared_room: 'shared room',
  entire_place: 'whole place',
  studio: 'studio',
  any: 'any space',
}

const COMMUTE_WORDS: Record<CommuteMode, string> = {
  walk: 'walking',
  bike: 'biking',
  transit: 'transit',
  drive: 'driving',
  any: 'any commute',
}

const money = (n: number) => `$${n.toLocaleString('en-US')}`

/** The one-line read-back of a conversation, shown as chips above the matches. */
export function summaryChips(answers: HoneyAnswers): string[] {
  const chips: string[] = []

  if (answers.space_type) chips.push(SPACE_WORDS[answers.space_type])
  if (answers.occupants && answers.occupants > 1) chips.push(`${answers.occupants} people`)

  if (answers.budget_max != null && answers.budget_min != null) {
    chips.push(`${money(answers.budget_min)}–${money(answers.budget_max)}`)
  } else if (answers.budget_max != null) {
    chips.push(`under ${money(answers.budget_max)}`)
  } else if (answers.budget_min != null) {
    chips.push(`${money(answers.budget_min)}+`)
  }

  if (answers.commute_mode && answers.max_commute_minutes != null) {
    chips.push(`${COMMUTE_WORDS[answers.commute_mode]} ≤ ${answers.max_commute_minutes} min`)
  } else if (answers.commute_mode && answers.commute_mode !== 'any') {
    chips.push(COMMUTE_WORDS[answers.commute_mode])
  }

  if (answers.move_in_from) chips.push(`from ${monthLabel(answers.move_in_from)}`)
  else if (answers.move_in_flexible) chips.push('flexible dates')

  for (const m of answers.must_haves ?? []) chips.push(m.toLowerCase())

  return chips
}
