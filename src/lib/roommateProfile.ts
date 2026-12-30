/**
 * The roommate profile: its shape, its storage path, and — the important part —
 * exactly how much of one student's profile another student is allowed to see.
 *
 * The row in `roommate_profiles` holds a full name, an email address and a
 * phone number. The feature requires showing students to each other. Those two
 * facts are reconciled in exactly one place: `publicCard()`. Nothing else in
 * the app may hand a `roommate_profiles` row to a student, and the route that
 * reads other people's rows (`/api/roommates/matches`) does so under the
 * service role and passes every row through here before it leaves the server.
 *
 * The rule it enforces:
 *
 *   • Always visible — first name, last initial, photo, headline, intro, the
 *     lifestyle answers, budget band, move-in, campus, major, interests.
 *   • Visible only on an **accepted** connection — surname, email, phone.
 *
 * "Accepted" means a row in `roommate_connections` with status `accepted`
 * naming both profiles. Not pending. Not "we matched at 94%". A high score is
 * our opinion; an acceptance is the student's consent, and only the second one
 * releases a phone number.
 */

import { resolveUpload, objectKey } from './photoUpload'
import type { MatchableProfile } from './roommateMatch'

/** Every column of a profile, as the owner's own portal sees it. */
export type RoommateProfileRow = {
  id: string
  created_at: string
  updated_at: string | null
  last_active_at: string | null
  user_id: string | null

  first_name: string
  last_name: string
  email: string
  phone: string | null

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
  gender: string | null
  gender_preference: string | null

  headline: string | null
  about_me: string | null
  interests: string[] | null
  photo_url: string | null
  photo_updated_at: string | null

  visibility: string
  status: string
}

/** What a student sees of *another* student. No surname, email or phone. */
export type RoommateCard = {
  id: string
  /** "Jordan L." — a real person, not a full identity. */
  displayName: string
  firstName: string
  photoUrl: string | null
  headline: string | null
  about: string | null
  gradSemester: string | null
  major: string | null
  campus: string | null
  housingType: string | null
  moveInMonth: string | null
  /** "$650–$850" or "$1,100+". Never the raw columns. */
  budgetLabel: string | null
  roommatesWanted: number | null
  cleanliness: string | null
  sleepSchedule: string | null
  noisePreference: string | null
  guestsFrequency: string | null
  pets: string | null
  smoking: string | null
  interests: string[]
  /** Set only once the two students have an accepted connection. */
  contact: { fullName: string; email: string; phone: string | null } | null
}

/**
 * Project a row down to what a student may see.
 *
 * `connected` is the caller's answer to "has this pair accepted each other",
 * and it is a required argument rather than an optional one on purpose: a
 * caller that has not thought about it cannot accidentally get the contact
 * details by forgetting a parameter.
 */
export function publicCard(row: RoommateProfileRow, connected: boolean): RoommateCard {
  const initial = row.last_name?.trim()?.[0]
  return {
    id: row.id,
    displayName: initial ? `${row.first_name} ${initial.toUpperCase()}.` : row.first_name,
    firstName: row.first_name,
    photoUrl: row.photo_url,
    headline: row.headline,
    about: row.about_me,
    gradSemester: row.grad_semester,
    major: row.major,
    campus: row.campus,
    housingType: row.housing_type,
    moveInMonth: row.move_in_month,
    budgetLabel: budgetLabel(row.budget_min, row.budget_max),
    roommatesWanted: row.roommates_wanted,
    cleanliness: row.cleanliness,
    sleepSchedule: row.sleep_schedule,
    noisePreference: row.noise_preference,
    guestsFrequency: row.guests_frequency,
    pets: row.pets,
    smoking: row.smoking,
    interests: row.interests ?? [],
    contact: connected
      ? {
          fullName: `${row.first_name} ${row.last_name}`.trim(),
          email: row.email,
          phone: row.phone,
        }
      : null,
  }
}

/** Only the fields the matcher scores on. Nothing identifying. */
export function matchable(row: RoommateProfileRow): MatchableProfile & { last_active_at: string | null } {
  return {
    id: row.id,
    first_name: row.first_name,
    grad_semester: row.grad_semester,
    major: row.major,
    campus: row.campus,
    housing_type: row.housing_type,
    move_in_month: row.move_in_month,
    budget_min: row.budget_min,
    budget_max: row.budget_max,
    roommates_wanted: row.roommates_wanted,
    sleep_schedule: row.sleep_schedule,
    cleanliness: row.cleanliness,
    noise_preference: row.noise_preference,
    guests_frequency: row.guests_frequency,
    pets: row.pets,
    smoking: row.smoking,
    gender: row.gender,
    gender_preference: row.gender_preference,
    interests: row.interests,
    last_active_at: row.last_active_at,
  }
}

/** The columns `/api/roommates/matches` selects. Email and phone are in it —
 *  an accepted connection needs them — which is exactly why nothing returns a
 *  row from this select without passing it through `publicCard`. */
export const PROFILE_COLUMNS = `
  id, created_at, updated_at, last_active_at, user_id,
  first_name, last_name, email, phone,
  grad_semester, major, campus,
  housing_type, move_in_month, budget_min, budget_max, roommates_wanted,
  sleep_schedule, cleanliness, noise_preference, guests_frequency,
  pets, smoking, gender, gender_preference,
  headline, about_me, interests, photo_url, photo_updated_at,
  visibility, status
`.replace(/\s+/g, ' ').trim()

// ── BUDGET ───────────────────────────────────────────────────────────────────
// The form asks for a band and the table stores two integers, so the label has
// to be rebuilt rather than stored. Kept here so the wizard, the portal and
// the match card cannot disagree about what "$650–$850" means.

export const BUDGET_BANDS = [
  { label: 'Under $650', min: 0, max: 650 },
  { label: '$650–$850', min: 650, max: 850 },
  { label: '$850–$1,100', min: 850, max: 1100 },
  { label: '$1,100+', min: 1100, max: null },
] as const

export function parseBudgetBand(label: string): { budget_min: number | null; budget_max: number | null } {
  const band = BUDGET_BANDS.find(b => b.label === label)
  if (!band) return { budget_min: null, budget_max: null }
  return { budget_min: band.min, budget_max: band.max }
}

export function budgetLabel(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null
  const band = BUDGET_BANDS.find(b => b.min === (min ?? 0) && b.max === max)
  if (band) return band.label
  if (max == null) return `$${(min ?? 0).toLocaleString()}+`
  if (!min) return `Under $${max.toLocaleString()}`
  return `$${min.toLocaleString()}–$${max.toLocaleString()}`
}

/** Which band a stored pair falls in, for re-selecting the pill on edit. */
export function budgetBandFor(min: number | null, max: number | null): string {
  return BUDGET_BANDS.find(b => b.min === (min ?? 0) && b.max === max)?.label ?? ''
}

// ── PHOTOS ───────────────────────────────────────────────────────────────────

/**
 * Where a student's photo lives in the `roommate-photos` bucket.
 *
 * The first segment **must** be the uploader's auth uid: the bucket's storage
 * policy is `(storage.foldername(name))[1] = auth.uid()`, so a key that starts
 * anywhere else is refused with a 403 that looks nothing like a permissions
 * error from the client. See the migration.
 */
export function roommatePhotoPath(userId: string, file: File): { path: string; contentType: string } {
  const { ext, contentType } = resolveUpload(file)
  return { path: objectKey(userId, ['profile'], ext), contentType }
}

/** 10MB, matching the bucket's own `file_size_limit`. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024

/**
 * Why we ask for a photo, and what makes a good one.
 *
 * Written as data rather than JSX because it is shown twice — in the wizard's
 * photo step and in the portal's profile editor — and a second copy of this
 * copy is a second place for it to drift. Every line is advice a student can
 * act on in the ten seconds they are looking at their camera roll; none of it
 * is a statistic, because we do not have one.
 */
export const PHOTO_ADVICE = {
  why: 'Students scroll past profiles with no photo. A face turns a list of answers into someone they can picture living with — and it is the difference between being read and being skipped.',
  dos: [
    'Your face, clearly — shoulders up, taken in daylight',
    'Somewhere you actually go: campus, a trail, your kitchen',
    'You on your own, so nobody has to guess which one is you',
    'Recent. The one from freshman orientation is not you any more',
  ],
  donts: [
    'Group shots, sunglasses, or anything too far away to read',
    'A photo of your room, your dog or your car — those go in your intro',
    'Anything you would not want a future landlord to see',
  ],
  /** Shown next to the skip control. Honest about the trade, never a guilt trip. */
  skip: 'You can add one later from your portal. Your matches work either way — they just work better with a face on them.',
} as const

// ── VISIBILITY ───────────────────────────────────────────────────────────────

export type Visibility = 'matches' | 'hidden'

export const VISIBILITY_COPY: Record<Visibility, { label: string; detail: string }> = {
  matches: {
    label: 'Listed to other students',
    detail: 'Students you match with can see your first name, photo and answers. Never your email, phone or surname — those are released only when you both accept.',
  },
  hidden: {
    label: 'Hidden',
    detail: 'You keep your profile and you can still browse and message matches. Nobody can see you or send you a request.',
  },
}

/** Whether a row is in the matching pool at all. */
export function isListed(row: Pick<RoommateProfileRow, 'status' | 'visibility'>): boolean {
  return row.status === 'active' && row.visibility === 'matches'
}

// ── THE PUBLIC DIRECTORY ─────────────────────────────────────────────────────
// `/roommates` shows who is looking *before* anybody signs in. That audience is
// the open internet — search engines, a landlord, a student's parents, anyone
// who was sent the link — and it is strictly wider than the signed-in student
// `publicCard` was written for. A wider audience gets a narrower card.
//
// The projection is built by *taking a `publicCard` apart*, never by reading
// the row again. That is the whole trick: `publicCard` stays the one place that
// decides what leaves a profile row, and the directory is provably a subset of
// something already proved safe. A future column added to the row cannot appear
// here unless somebody first decides it may appear on a card.
//
// What is held back on top of the surname, email and phone `publicCard`
// already strips:
//
//   • **The photo.** A face on an authenticated board of people you matched
//     with is the point of the feature. The same face on a public page is a
//     searchable photograph of a 19-year-old next to their budget and their
//     move-in date. The card says a photo exists; it does not serve it.
//   • **The last initial.** "Jordan L." plus a major and a campus is a name on
//     a public page. Inside the portal it is a person you matched with.
//   • **The written intro.** `about_me` is a free-text paragraph, and the one
//     field students reliably put identifying detail in — the building they
//     live in now, their team, their job. The curated 90-character headline is
//     shown instead.

export type RoommateDirectoryCard = {
  id: string
  /** First name alone. No initial — see above. */
  firstName: string
  /** Whether a photo exists, so the card can say what signing in shows. */
  hasPhoto: boolean
  headline: string | null
  gradSemester: string | null
  major: string | null
  campus: string | null
  housingType: string | null
  moveInMonth: string | null
  budgetLabel: string | null
  roommatesWanted: number | null
  cleanliness: string | null
  sleepSchedule: string | null
  noisePreference: string | null
  guestsFrequency: string | null
  pets: string | null
  smoking: string | null
  interests: string[]
  /** For "active today" — a coarse bucket, never a timestamp. */
  activity: 'today' | 'week' | 'month' | 'older'
}

/**
 * Project a row down to what the open internet may see.
 *
 * Takes the row, hands it straight to `publicCard` with `connected: false`, and
 * keeps only the fields named above. `contact` is unreachable from here by
 * construction — there is no argument that could release it.
 */
export function directoryCard(row: RoommateProfileRow): RoommateDirectoryCard {
  const card = publicCard(row, false)
  return {
    id: card.id,
    firstName: card.firstName,
    hasPhoto: !!card.photoUrl,
    headline: card.headline,
    gradSemester: card.gradSemester,
    major: card.major,
    campus: card.campus,
    housingType: card.housingType,
    moveInMonth: card.moveInMonth,
    budgetLabel: card.budgetLabel,
    roommatesWanted: card.roommatesWanted,
    cleanliness: card.cleanliness,
    sleepSchedule: card.sleepSchedule,
    noisePreference: card.noisePreference,
    guestsFrequency: card.guestsFrequency,
    pets: card.pets,
    smoking: card.smoking,
    interests: card.interests,
    activity: activityBucket(row.last_active_at),
  }
}

/**
 * How recently a student was here, as a bucket.
 *
 * Bucketed rather than exact because "active today" is the only part of a
 * timestamp a reader needs, and a precise `last_active_at` on a public page is
 * a log of when a named student opens their laptop.
 */
export function activityBucket(lastActiveAt: string | null): RoommateDirectoryCard['activity'] {
  if (!lastActiveAt) return 'older'
  const days = (Date.now() - new Date(lastActiveAt).getTime()) / 86_400_000
  if (!Number.isFinite(days)) return 'older'
  if (days < 1) return 'today'
  if (days < 7) return 'week'
  if (days < 31) return 'month'
  return 'older'
}

export const ACTIVITY_COPY: Record<RoommateDirectoryCard['activity'], string> = {
  today: 'Active today',
  week: 'Active this week',
  month: 'Active this month',
  older: 'Listed',
}
