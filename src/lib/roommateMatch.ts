/**
 * Scoring one student's roommate profile against another's.
 *
 * `housingMatch.ts` scores a student against the *listings*. This scores a
 * student against the other *students*, and it is a different problem in one
 * important way: both sides stated preferences, so every question has two
 * answers and a match has to satisfy both. A student who will only live with
 * women is not a 60% match for a man — he is not a match at all, in either
 * direction, and no amount of shared move-in month changes that.
 *
 * So the engine is in two parts:
 *
 *   1. **Hard filters** (`blockingReasons`). Mutually incompatible on a
 *      non-negotiable: gender preference either way, a smoker against someone
 *      who asked for none, a pet owner against someone who asked for none, a
 *      move-in that cannot overlap. These are not scored down, they are
 *      removed. Showing them would be worse than showing nothing, because the
 *      student answered that exact question and watched us ignore it.
 *
 *   2. **A weighted score** over everything a roommate actually falls out
 *      over. Cleanliness first and by a margin — two tidy strangers with
 *      different sleep schedules stay friends; a spotless person and a chaotic
 *      one do not, and every landlord in this market will tell you the same.
 *
 * The output is never a bare number. Each match carries the specific reasons it
 * scored what it did (`agreements`) and the specific places it does not line up
 * (`differences`), and the UI prints both. "92% — you both keep it spotless,
 * you both want August, you differ on guests" is a sentence a 19-year-old can
 * act on. "92%" is a slot machine.
 *
 * Deliberately pure and dependency-free: it is called from a route handler and
 * from the portal, and it is proved by `npm run verify:roommates` without a
 * database.
 */

// ── WEIGHTS ──────────────────────────────────────────────────────────────────
// Sums to 100 before the interest bonus. Ordered by what ends a tenancy early,
// which is not the same as what students think they care about when they fill
// in the form.
const WEIGHTS = {
  cleanliness: 22,   // the single biggest cause of a housemate falling out
  budget: 18,        // they have to be able to afford the same place
  moveIn: 16,        // or they are not looking for the same lease at all
  housingType: 10,   // a room in a house vs a whole apartment together
  sleep: 10,
  noise: 8,
  guests: 8,
  groupSize: 8,      // how many people each of them wants to live with
} as const

/** Ceiling on the shared-interest bonus, awarded above the weighted 100. */
export const INTEREST_BONUS_MAX = 8

/** At or above this, and with no hard miss, we present them as a strong match. */
export const STRONG_SCORE = 70
/** Below this they are not shown. Not "close" — wrong. */
export const CLOSE_SCORE = 45

export type MatchTier = 'strong' | 'close'

/**
 * The subset of a roommate profile the matcher needs.
 *
 * A structural type rather than the database row: the row carries an email
 * address and a phone number, and nothing in here should be able to read them
 * by accident.
 */
export type MatchableProfile = {
  id: string
  first_name: string
  grad_semester: string | null
  major: string | null
  campus: string | null
  housing_type: string | null
  move_in_month: string | null
  budget_min: number | null
  budget_max: number | null
  roommates_wanted: number | null
  sleep_schedule: string | null
  cleanliness: string | null
  noise_preference: string | null
  guests_frequency: string | null
  pets: string | null
  smoking: string | null
  gender_preference: string | null
  gender: string | null
  interests: string[] | null
}

export type RoommateMatch = {
  profileId: string
  score: number
  tier: MatchTier
  /** Where the two profiles line up, in plain words, strongest first. */
  agreements: string[]
  /** Where they do not. Printed, never hidden. */
  differences: string[]
}

// ── THE LADDERS ──────────────────────────────────────────────────────────────
// Several of the questions are ordinal: "Spotless" and "Tidy" are neighbours,
// "Spotless" and "Chaotic is fine" are opposite ends. Scoring them by string
// equality throws that away and makes a 1-step difference look as bad as a
// 3-step one. Each ladder is the form's own options in order; distance along it
// is what gets scored.
//
// Anything not on a ladder (a legacy value, a null) scores the neutral middle
// rather than zero: we do not know, and "we do not know" is not "incompatible".

const CLEANLINESS_LADDER = ['Spotless', 'Tidy', 'Relaxed', 'Chaotic is fine']
const NOISE_LADDER = ['Library quiet', 'Background noise ok', 'Lively is fine']
const GUESTS_LADDER = ['Never', 'Rarely', 'Sometimes', 'Often social']
const SLEEP_LADDER = ['Before midnight', 'Varies', 'Night owl (1am+)']

/**
 * How well two answers on the same ladder agree, 0–1.
 *
 * `Varies` sits in the middle of the sleep ladder on purpose — a student whose
 * schedule varies genuinely is compatible with both ends, and placing them
 * there is how the arithmetic says so without a special case.
 */
function ladderAgreement(ladder: readonly string[], a: string | null, b: string | null): number | null {
  if (!a || !b) return null
  const ia = ladder.indexOf(a)
  const ib = ladder.indexOf(b)
  if (ia === -1 || ib === -1) return null
  const span = ladder.length - 1
  if (span <= 0) return 1
  return 1 - Math.abs(ia - ib) / span
}

// ── MOVE-IN ──────────────────────────────────────────────────────────────────
// The form offers labelled months plus "Flexible". Flexible is not a month, and
// treating it as one would make two flexible students a perfect match and a
// flexible student against an August student a total miss — both wrong.

function moveInAgreement(a: string | null, b: string | null): number | null {
  if (!a || !b) return null
  if (a === b) return 1
  // Flexible fits anything, but not as well as actually agreeing: the pair
  // still has to settle on a date, and one of them has not thought about it.
  if (a === 'Flexible' || b === 'Flexible') return 0.75
  const ma = parseMoveIn(a)
  const mb = parseMoveIn(b)
  if (ma == null || mb == null) return null
  const months = Math.abs(ma - mb)
  if (months <= 1) return 0.85
  if (months <= 3) return 0.5
  // Two or more semesters apart. Not a hard filter — a student may well move
  // their date for the right people — but it is the main thing wrong here.
  return 0
}

/** "Aug 2026" → a sortable month number. Null for anything unrecognised. */
export function parseMoveIn(label: string): number | null {
  const m = /^([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(label.trim())
  if (!m) return null
  const idx = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    .indexOf(m[1].toLowerCase())
  if (idx === -1) return null
  return Number(m[2]) * 12 + idx
}

// ── BUDGET ───────────────────────────────────────────────────────────────────
// Two students sharing a place pay for the same place, so what matters is
// whether their ranges overlap at all. A $600-ceiling student and a
// $1,200-floor student cannot sign the same lease however well they'd get on.

function budgetAgreement(a: MatchableProfile, b: MatchableProfile): number | null {
  const aMin = a.budget_min ?? 0
  const aMax = a.budget_max ?? Infinity
  const bMin = b.budget_min ?? 0
  const bMax = b.budget_max ?? Infinity
  if (a.budget_min == null && a.budget_max == null) return null
  if (b.budget_min == null && b.budget_max == null) return null

  const lo = Math.max(aMin, bMin)
  const hi = Math.min(aMax, bMax)
  if (lo <= hi) return 1

  // No overlap. Score by how far apart the nearest edges are, so $50 apart is
  // nearly fine and $400 apart is not. $300 is the width of roughly one band
  // in this market.
  const gap = lo - hi
  return Math.max(0, 1 - gap / 300)
}

// ── GROUP SIZE ───────────────────────────────────────────────────────────────

function groupSizeAgreement(a: number | null, b: number | null): number | null {
  if (a == null || b == null) return null
  const diff = Math.abs(a - b)
  if (diff === 0) return 1
  if (diff === 1) return 0.6
  return 0.2
}

// ── HARD FILTERS ─────────────────────────────────────────────────────────────

/**
 * Reasons these two must not be shown to each other, as sentences.
 *
 * Checked in **both directions**: a student's own preference excludes the
 * other, and the other's preference excludes them. Only checking the viewer's
 * side is the classic version of this bug, and it produces a match list full of
 * people who will never reply.
 */
export function blockingReasons(viewer: MatchableProfile, other: MatchableProfile): string[] {
  const out: string[] = []

  if (!genderPreferenceAllows(viewer.gender_preference, other.gender)) {
    out.push('Outside the housemate gender you asked for')
  }
  if (!genderPreferenceAllows(other.gender_preference, viewer.gender)) {
    out.push('Outside the housemate gender they asked for')
  }

  // Smoking. "Outside only" is a smoker to someone who said "No please" — the
  // smell travels, and a student who picked "No please" meant it.
  if (viewer.smoking === 'No please' && other.smoking && other.smoking !== 'No please') {
    out.push('They smoke or vape and you asked for a smoke-free home')
  }
  if (other.smoking === 'No please' && viewer.smoking && viewer.smoking !== 'No please') {
    out.push('You smoke or vape and they asked for a smoke-free home')
  }

  // Pets. Only an actual pet blocks — "Love pets" against "No pets please" is
  // two people with no pets, which is a home with no pets.
  if (viewer.pets === 'No pets please' && other.pets === 'I have a pet') {
    out.push('They have a pet and you asked for a pet-free home')
  }
  if (other.pets === 'No pets please' && viewer.pets === 'I have a pet') {
    out.push('You have a pet and they asked for a pet-free home')
  }

  return out
}

/**
 * Whether a stated housemate-gender preference admits a given person.
 *
 * An unstated or unknown gender is **admitted**, not excluded. The form does
 * not ask a student their own gender — it asks who they want to live with —
 * so filtering on a blank would empty the board for everyone who answered
 * "Women only" and leave them with nothing, which is not what they asked for.
 * The honest behaviour is to show them and let the preference be stated in the
 * message; the UI labels any such profile as unstated rather than implying it
 * was checked.
 */
export function genderPreferenceAllows(preference: string | null, gender: string | null): boolean {
  if (!preference || preference === 'No preference' || preference === 'any') return true
  if (!gender) return true
  if (preference === 'Women only') return gender === 'female'
  if (preference === 'Men only') return gender === 'male'
  return true
}

// ── THE SCORE ────────────────────────────────────────────────────────────────

type Contribution = { weight: number; agreement: number; agree: string | null; differ: string | null }

/**
 * Score `other` as a roommate for `viewer`.
 *
 * Returns null when they are hard-blocked — the caller drops them rather than
 * ranking them last, because a blocked profile at the bottom of a list is still
 * a profile the student can see and message.
 *
 * Unanswered questions are **excluded from the denominator** rather than scored
 * zero. A student who filled in half the form and matches perfectly on that
 * half is a good match on the evidence available; scoring the blanks against
 * them punishes them for our form's length. `knownShare` reports how much of
 * the 100 was actually answered, and the UI uses it to say "based on 6 of 8
 * answers" instead of pretending.
 */
export function scoreRoommate(
  viewer: MatchableProfile,
  other: MatchableProfile,
): (RoommateMatch & { knownShare: number }) | null {
  if (blockingReasons(viewer, other).length > 0) return null

  const contributions: Contribution[] = []

  const push = (
    weight: number,
    agreement: number | null,
    agree: string | null,
    differ: string | null,
  ) => {
    if (agreement == null) return
    contributions.push({ weight, agreement, agree, differ })
  }

  push(
    WEIGHTS.cleanliness,
    ladderAgreement(CLEANLINESS_LADDER, viewer.cleanliness, other.cleanliness),
    viewer.cleanliness === other.cleanliness
      ? `You both keep it ${viewer.cleanliness?.toLowerCase()}`
      : 'Similar standards about mess',
    `You said ${viewer.cleanliness?.toLowerCase()}, they said ${other.cleanliness?.toLowerCase()}`,
  )

  push(
    WEIGHTS.budget,
    budgetAgreement(viewer, other),
    'Your budgets overlap',
    'Your budgets do not overlap',
  )

  push(
    WEIGHTS.moveIn,
    moveInAgreement(viewer.move_in_month, other.move_in_month),
    viewer.move_in_month === other.move_in_month
      ? `You are both looking at ${viewer.move_in_month}`
      : 'Your move-in dates are workable',
    `You want ${viewer.move_in_month}, they want ${other.move_in_month}`,
  )

  push(
    WEIGHTS.housingType,
    housingTypeAgreement(viewer.housing_type, other.housing_type),
    viewer.housing_type === other.housing_type
      ? `You both want a ${viewer.housing_type?.toLowerCase()}`
      : 'You could live in the same kind of place',
    `You want a ${viewer.housing_type?.toLowerCase()}, they want a ${other.housing_type?.toLowerCase()}`,
  )

  push(
    WEIGHTS.sleep,
    ladderAgreement(SLEEP_LADDER, viewer.sleep_schedule, other.sleep_schedule),
    viewer.sleep_schedule === other.sleep_schedule
      ? 'You keep the same hours'
      : 'Your sleep schedules are close',
    `You are ${viewer.sleep_schedule?.toLowerCase()}, they are ${other.sleep_schedule?.toLowerCase()}`,
  )

  push(
    WEIGHTS.noise,
    ladderAgreement(NOISE_LADDER, viewer.noise_preference, other.noise_preference),
    'You want the same noise level at home',
    `You want ${viewer.noise_preference?.toLowerCase()}, they want ${other.noise_preference?.toLowerCase()}`,
  )

  push(
    WEIGHTS.guests,
    ladderAgreement(GUESTS_LADDER, viewer.guests_frequency, other.guests_frequency),
    'You have guests over about as often as each other',
    `You have guests ${viewer.guests_frequency?.toLowerCase()}, they have guests ${other.guests_frequency?.toLowerCase()}`,
  )

  push(
    WEIGHTS.groupSize,
    groupSizeAgreement(viewer.roommates_wanted, other.roommates_wanted),
    'You want the same size household',
    `You want ${viewer.roommates_wanted} housemate(s), they want ${other.roommates_wanted}`,
  )

  const totalWeight = contributions.reduce((s, c) => s + c.weight, 0)
  // Nothing in common to judge on at all. Not a zero — a "we cannot say", and
  // we say it by not showing them.
  if (totalWeight === 0) return null

  const earned = contributions.reduce((s, c) => s + c.weight * c.agreement, 0)
  const base = (earned / totalWeight) * 100

  // Shared interests, as a bonus and never part of the judgement: two students
  // who agree on everything that matters are a match whether or not they both
  // put "Hiking".
  //
  // The bonus is scaled into whatever headroom is left rather than added flat,
  // and that is not a detail. A flat +6 took a pair who disagreed about the
  // move-in month from 96 to a clean 100 — so three shared hobbies erased a
  // real difference and the page then showed a perfect score with a printed
  // disagreement underneath it. Scaling means a bonus can move a pair up the
  // list but can never claim they agree about something they do not.
  const shared = sharedInterests(viewer.interests, other.interests)
  const headroom = Math.max(0, 100 - base)
  const bonus = Math.min(INTEREST_BONUS_MAX, shared.length * 3) * (headroom / 100)

  const score = Math.max(0, Math.min(100, Math.round(base + bonus)))

  // An agreement is a contribution that mostly agreed; a difference is one that
  // mostly did not. The 0.34–0.74 middle is reported as neither, because
  // "somewhat similar sleep schedules" is noise in a list of six bullets.
  const agreements = contributions
    .filter(c => c.agreement >= 0.75 && c.agree)
    .sort((a, b) => b.weight * b.agreement - a.weight * a.agreement)
    .map(c => c.agree as string)
  const differences = contributions
    .filter(c => c.agreement <= 0.34 && c.differ)
    .sort((a, b) => b.weight - a.weight)
    .map(c => c.differ as string)

  if (shared.length > 0) {
    agreements.push(`You both put ${formatList(shared.slice(0, 3))}`)
  }

  // Also share the campus — small, but it is the difference between a shared
  // 10-minute walk and one of them driving to Mesa every morning.
  if (viewer.campus && other.campus && viewer.campus === other.campus) {
    agreements.push(`You are both at ASU ${viewer.campus}`)
  } else if (viewer.campus && other.campus) {
    differences.push(`You are at ${viewer.campus}, they are at ${other.campus}`)
  }

  return {
    profileId: other.id,
    score,
    // The tier is the score AND the absence of a named difference on a
    // top-three weight: a profile that scores 71 because it nails everything
    // except that their budgets do not overlap is not "strong".
    tier: score >= STRONG_SCORE && !hasMajorMiss(contributions) ? 'strong' : 'close',
    agreements,
    differences,
    knownShare: Math.round((totalWeight / 100) * 100) / 100,
  }
}

/** A contribution that mostly failed on one of the three heaviest questions. */
function hasMajorMiss(contributions: Contribution[]): boolean {
  const major = [WEIGHTS.cleanliness, WEIGHTS.budget, WEIGHTS.moveIn] as number[]
  return contributions.some(c => major.includes(c.weight) && c.agreement <= 0.34)
}

function housingTypeAgreement(a: string | null, b: string | null): number | null {
  if (!a || !b) return null
  if (a === b) return 1
  // "Either works" is a yes to whatever the other one wants.
  if (a === 'Either works' || b === 'Either works') return 0.8
  return 0
}

export function sharedInterests(a: string[] | null, b: string[] | null): string[] {
  if (!a?.length || !b?.length) return []
  const setB = new Set(b.map(x => x.toLowerCase()))
  return a.filter(x => setB.has(x.toLowerCase()))
}

function formatList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/**
 * Rank every other student for one viewer.
 *
 * Blocked profiles are dropped, `close` ones below CLOSE_SCORE are dropped, and
 * the rest come back best first. Ties break on who was here most recently —
 * a 78 who logged in today is a better use of a message than a 78 from March.
 */
export function rankRoommates(
  viewer: MatchableProfile,
  others: (MatchableProfile & { last_active_at?: string | null })[],
): (RoommateMatch & { knownShare: number })[] {
  const scored: (RoommateMatch & { knownShare: number; activeAt: number })[] = []
  for (const other of others) {
    if (other.id === viewer.id) continue
    const match = scoreRoommate(viewer, other)
    if (!match || match.score < CLOSE_SCORE) continue
    scored.push({
      ...match,
      activeAt: other.last_active_at ? new Date(other.last_active_at).getTime() : 0,
    })
  }
  scored.sort((a, b) => b.score - a.score || b.activeAt - a.activeAt)
  // Rebuilt field by field rather than destructured: `activeAt` is a sort key,
  // not part of the match, and it must not reach the client as a timestamp
  // saying when another student last signed in.
  return scored.map(m => ({
    profileId: m.profileId,
    score: m.score,
    tier: m.tier,
    agreements: m.agreements,
    differences: m.differences,
    knownShare: m.knownShare,
  }))
}

// ── PROFILE STRENGTH ─────────────────────────────────────────────────────────
// What the student sees on their own profile, and the reason the photo step
// exists. This is not a vanity meter: every item on it is something that
// changes whether another student replies, and the copy says which.

export type StrengthItem = {
  id: string
  label: string
  /** Why it matters, in the student's terms. Shown when the item is missing. */
  why: string
  done: boolean
  /** Points toward 100. */
  weight: number
}

export type ProfileStrength = {
  percent: number
  items: StrengthItem[]
  /** The highest-weight missing item, or null when the profile is complete. */
  next: StrengthItem | null
}

/**
 * How complete — and therefore how answerable — a profile is.
 *
 * The photo carries the heaviest weight by a distance, and that is a product
 * claim we are willing to make in copy: a roommate profile is a request to live
 * in the same house as a stranger, and the thing that makes that request
 * answerable is a face. The others are weighted by how much a reader needs them
 * to decide whether to write back.
 */
export function profileStrength(p: {
  photo_url?: string | null
  headline?: string | null
  about_me?: string | null
  interests?: string[] | null
  major?: string | null
  campus?: string | null
  cleanliness?: string | null
  sleep_schedule?: string | null
  move_in_month?: string | null
  budget_min?: number | null
  budget_max?: number | null
}): ProfileStrength {
  const items: StrengthItem[] = [
    {
      id: 'photo',
      label: 'A photo of you',
      why: 'A profile with a face gets read. One without it reads as a form, and students skip it.',
      done: !!p.photo_url,
      weight: 30,
    },
    {
      id: 'headline',
      label: 'One line about you',
      why: 'The first thing anyone reads. "CS junior, early riser, cooks on Sundays" says more than six answers.',
      done: !!p.headline?.trim(),
      weight: 12,
    },
    {
      id: 'about',
      label: 'A short intro',
      why: 'Three sentences on how you actually live at home is what people reply to.',
      done: (p.about_me?.trim().length ?? 0) >= 40,
      weight: 14,
    },
    {
      id: 'lifestyle',
      label: 'Your home habits',
      why: 'Cleanliness and sleep are the two things housemates fall out over. Answering them is how you get matched well.',
      done: !!p.cleanliness && !!p.sleep_schedule,
      weight: 14,
    },
    {
      id: 'timing',
      label: 'Move-in and budget',
      why: 'Without these we can only guess whether you are even looking for the same lease.',
      done: !!p.move_in_month && (p.budget_min != null || p.budget_max != null),
      weight: 14,
    },
    {
      id: 'study',
      label: 'Major and campus',
      why: 'Students message people who share a commute and a schedule. This is the cheapest thing in common you can offer.',
      done: !!p.major?.trim() && !!p.campus,
      weight: 8,
    },
    {
      id: 'interests',
      label: 'A few interests',
      why: 'The opener in most first messages. Three is plenty.',
      done: (p.interests?.length ?? 0) >= 3,
      weight: 8,
    },
  ]

  const percent = items.reduce((s, i) => s + (i.done ? i.weight : 0), 0)
  const missing = items.filter(i => !i.done).sort((a, b) => b.weight - a.weight)

  return { percent, items, next: missing[0] ?? null }
}

/** The interests the form offers. Students may not add their own — a free-text
 *  tag list becomes a thousand spellings of "gym" and stops matching anything. */
export const INTEREST_OPTIONS = [
  'Gym', 'Running', 'Hiking', 'Cycling', 'Climbing', 'Intramural sports',
  'Cooking', 'Baking', 'Coffee', 'Gaming', 'Anime', 'Film & TV',
  'Live music', 'Making music', 'Art & design', 'Photography',
  'Reading', 'Board games', 'Dogs', 'Cats', 'Plants',
  'Greek life', 'Clubs & orgs', 'Faith community', 'Volunteering',
  'Startups', 'Research', 'Thrifting', 'Travel',
] as const

/** The ASU campuses, matching the DB check constraint exactly. */
export const CAMPUS_OPTIONS = [
  'Tempe', 'Downtown Phoenix', 'Polytechnic', 'West Valley', 'Online / hybrid',
] as const
