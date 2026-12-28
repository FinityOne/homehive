/**
 * What a renter is signing up for: when it starts, when it ends, how long it
 * runs, and how much of the place is theirs.
 *
 * Four questions, previously answered in four different places with four
 * different vocabularies — and in two of them, not answered at all:
 *
 *   • The public form asked for a lease length and a room share and
 *     `publishDraftForOwner` threw both away: `properties` had no column.
 *   • The landlord wizard asked when a sublease *ends* and never when it
 *     starts, then labelled `roommates_count` "how many rooms are you
 *     subleasing?" — which is not what that column means anywhere else, and
 *     is how single-room subleases were stored as one-bedroom homes.
 *   • Nothing after creation could edit any of it. A landlord who typed the
 *     wrong end date had no screen to fix it on.
 *
 * So every surface now reads and writes through this module: the public form,
 * the landlord wizard, the edit tabs, the admin console, the listing page, the
 * search card and the promo image. `verify:lease-terms` fails if one of them
 * starts deriving its own answer, or if the pre-consolidation column names
 * come back.
 *
 * ── THE SHAPE OF THE FACTS ───────────────────────────────────────────────────
 * `available_from`  the move-in date, which IS the start of the term. One
 *                   column for every listing type — see the migration note in
 *                   20261229000000 for why there used to be two.
 * `lease_end_date`  when it ends. NULL means open-ended, not unknown-and-fine.
 * `lease_term`      the named length, for a listing with no fixed end date.
 * `beds`/`available` how many bedrooms exist and how many are on offer: "1 of
 *                   4 bedrooms". NOT a share — see `room_share`.
 * `room_share`      whether the bedroom has a door of its own.
 * `roommates_count` how many people already live there. Never a room count.
 *
 * Nothing here invents a fact. A listing with no end date prints no end date;
 * it never becomes "flexible" because flexible is a thing a landlord chose.
 */

import type { LeaseLength, RoomShare } from './listingDrafts'

export type { LeaseLength, RoomShare }

export type ListingTypeish = 'standard_rental' | 'sublease' | 'lease_transfer'

// ── THE VOCABULARY ───────────────────────────────────────────────────────────

/**
 * The seven lease lengths, with the same values the public form has always
 * written, so a draft round-trips into a property without the words changing.
 * The order is the order a student thinks in: shortest commitment first.
 */
export const LEASE_TERMS: readonly { value: LeaseLength; label: string; short: string; hint?: string }[] = [
  { value: 'semester',       label: 'One semester',  short: 'Semester' },
  { value: 'summer_only',    label: 'Summer only',   short: 'Summer' },
  { value: 'six_months',     label: '6 months',      short: '6 months' },
  { value: 'academic_year',  label: 'Academic year', short: 'Academic yr', hint: 'August → May' },
  { value: 'twelve_months',  label: '12 months',     short: '12 months' },
  { value: 'month_to_month', label: 'Month to month', short: 'Month to month' },
  { value: 'flexible',       label: 'Flexible',      short: 'Flexible', hint: 'Open to what suits the renter' },
]

export const ROOM_SHARE_OPTIONS: readonly { value: RoomShare; label: string; hint: string }[] = [
  { value: 'private_room', label: 'A private bedroom', hint: 'Their own room, door closes' },
  { value: 'shared_room',  label: 'A shared bedroom',  hint: 'Two people in the one bedroom' },
  { value: 'entire_place', label: 'The entire place',  hint: 'No shared bedrooms at all' },
]

export const leaseTermLabel = (v: LeaseLength | null | undefined): string =>
  (v && LEASE_TERMS.find(t => t.value === v)?.label) || ''

export const leaseTermShort = (v: LeaseLength | null | undefined): string =>
  (v && LEASE_TERMS.find(t => t.value === v)?.short) || ''

export const roomShareLabel = (v: RoomShare | null | undefined): string =>
  (v && ROOM_SHARE_OPTIONS.find(o => o.value === v)?.label) || ''

/** A sublease or a takeover is a fixed slice of somebody else's lease. */
export const hasFixedTerm = (t: ListingTypeish | null | undefined): boolean =>
  t === 'sublease' || t === 'lease_transfer'

// ── THE SHAPE THIS MODULE READS ──────────────────────────────────────────────

/** Every column the summaries below touch. Deliberately all-optional. */
export type LeaseFacts = {
  listing_type?: ListingTypeish | null
  available_from?: string | null
  lease_end_date?: string | null
  lease_term?: LeaseLength | string | null
  room_share?: RoomShare | string | null
  rental_mode?: 'whole_home' | 'by_room' | null
  beds?: number | null
  available?: number | null
  roommates_count?: number | null
  unit_type?: string | null
}

// ── DATES ────────────────────────────────────────────────────────────────────

/**
 * "Aug 15" from "2027-08-15".
 *
 * Parsed at noon, never at midnight UTC. `new Date('2027-08-15')` is midnight
 * UTC, which in Phoenix is 5pm on the 14th — so every date on every listing
 * printed one day early for anyone west of Greenwich. Noon has no such edge.
 */
export function formatTermDate(ymd: string | null | undefined, opts: { year?: boolean } = {}): string {
  if (!ymd) return ''
  const d = new Date(`${ymd}T12:00:00`)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(opts.year ? { year: 'numeric' } : {}),
  })
}

/**
 * How many whole months between two dates, or null.
 *
 * Only ever used to *describe* a term the landlord already gave both ends of
 * — "Aug 15 → May 20 · about 9 months". It is arithmetic on their own two
 * dates, not an estimate of anything.
 */
export function termMonths(from: string | null | undefined, to: string | null | undefined): number | null {
  if (!from || !to) return null
  const a = new Date(`${from}T12:00:00`)
  const b = new Date(`${to}T12:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b <= a) return null
  const months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth())
  // Round on the day of the month so "Aug 15 → May 20" is 9, not 9-and-a-bit.
  return Math.max(1, b.getDate() >= a.getDate() ? months : months - 1)
}

// ── THE SUMMARIES EVERY SURFACE PRINTS ───────────────────────────────────────

/**
 * The term, in one line. Falls back down a ladder and stops at the first rung
 * the listing can actually support:
 *
 *   both dates   → "Aug 15 → May 20 · 9 months"
 *   end only     → "Through May 20"
 *   start only   → "From Aug 15"
 *   term only    → "12 months"
 *   nothing      → "" (and the caller prints nothing, never a dash)
 *
 * A named term is appended to the dates only when it says something the dates
 * do not: "Aug 15 → May 20 · Academic year" is worth the words, "· 12 months"
 * next to a 12-month span is not.
 */
export function termSummary(p: LeaseFacts, opts: { startShown?: boolean } = {}): string {
  const from = formatTermDate(p.available_from)
  const to = formatTermDate(p.lease_end_date)
  const named = leaseTermLabel(p.lease_term as LeaseLength)
  const months = termMonths(p.available_from, p.lease_end_date)

  // `startShown` is for a surface that has already printed the move-in date
  // on a line of its own — the promo image does, as "Opens Jan 5". Repeating
  // it as "Jan 5 → May 20" spends a second line of a four-line poster saying
  // something the reader just read. The length is what is still worth saying.
  if (opts.startShown) {
    if (to) {
      const tail = months ? `${months} month${months === 1 ? '' : 's'}` : named
      return tail ? `Through ${to} · ${tail}` : `Through ${to}`
    }
    return named
  }

  if (from && to) {
    const span = `${from} → ${to}`
    if (named && p.lease_term === 'academic_year') return `${span} · ${named}`
    return months ? `${span} · ${months} month${months === 1 ? '' : 's'}` : span
  }
  if (to) return named ? `Through ${to} · ${named}` : `Through ${to}`
  if (from) return named ? `From ${from} · ${named}` : `From ${from}`
  return named
}

/** The move-in line on its own: "Available Aug 15", or "Available now". */
export function availabilitySummary(p: LeaseFacts, today?: string): string {
  if (!p.available_from) return ''
  const now = today ?? new Date().toISOString().slice(0, 10)
  if (p.available_from <= now) return 'Available now'
  return `Available ${formatTermDate(p.available_from)}`
}

/**
 * Is the whole place on offer?
 *
 * `room_share` is the answer the poster actually gave and `rental_mode` is the
 * coarse one derived from the kind of post, so the specific answer wins. This
 * matters most on a one-room sublease: those publish with
 * `rental_mode = 'whole_home'` (the publisher only switches to `by_room` for
 * the landlord-style kinds), and reading the coarse column first threw away
 * the "1 of 4" on exactly the listings that depend on it.
 */
export function isWholePlace(p: LeaseFacts): boolean {
  if (p.room_share) return p.room_share === 'entire_place'
  const beds = p.beds ?? null
  const offered = p.available ?? null
  if (beds && offered && offered < beds) return false
  return p.rental_mode !== 'by_room'
}

/**
 * How much of the place this is, in one line.
 *
 *   "1 of 4 bedrooms · private room · 3 roommates"
 *   "Entire 2 bedroom apartment"
 *
 * The bedroom fraction is the whole point: a $700 room in a four-bedroom
 * house and a $700 four-bedroom house are the same number on a card and
 * wildly different things, and until now the card could not tell them apart.
 * It is printed only when the place genuinely has more bedrooms than are on
 * offer — "1 of 1 bedrooms" is noise.
 */
export function occupancySummary(p: LeaseFacts): string {
  const parts: string[] = []
  const beds = p.beds ?? null
  const offered = p.available ?? null
  const whole = isWholePlace(p)

  if (!whole && offered && beds && beds > offered) {
    parts.push(`${offered} of ${beds} bedroom${beds === 1 ? '' : 's'}`)
  } else if (whole && beds) {
    parts.push(`Entire ${beds} bedroom`)
  }

  if (p.room_share && p.room_share !== 'entire_place') {
    parts.push(roomShareLabel(p.room_share as RoomShare).replace(/^A /, '').toLowerCase())
  }

  const mates = p.roommates_count ?? 0
  if (mates > 0) parts.push(`${mates} roommate${mates === 1 ? '' : 's'}`)

  return parts.join(' · ')
}

/**
 * The short form for a card or a poster chip: "1 of 4 bd", "Entire place".
 * Same rule as above — printed only when it distinguishes something.
 */
export function shareChip(p: LeaseFacts): string | null {
  const beds = p.beds ?? null
  const offered = p.available ?? null
  const whole = isWholePlace(p)
  if (!whole && offered && beds && beds > offered) return `${offered} of ${beds} bd`
  if (p.room_share === 'shared_room') return 'Shared room'
  if (p.room_share === 'private_room') return 'Private room'
  return null
}

/** "3 roommates already living there", for the surfaces with room to say it. */
export function roommateLine(p: LeaseFacts): string | null {
  const n = p.roommates_count ?? 0
  if (n <= 0) return null
  return `${n} roommate${n === 1 ? '' : 's'} already there`
}

// ── WHAT A LISTING IS NOT ALLOWED TO LEAVE OUT ───────────────────────────────

export type LeaseGap = {
  field: 'available_from' | 'lease_end_date' | 'lease_term' | 'beds'
  /** Shown against the input. Phrased as the question, not as "required". */
  message: string
}

/**
 * The facts a listing of this type must carry before it is worth publishing.
 *
 * A sublease is the case this exists for. It is a fixed slice of somebody
 * else's lease, and a student cannot act on one without both ends of it: "can
 * I move in before my own lease starts" and "am I out before the fall" are
 * the two questions, and a post that answers neither gets no replies. Both
 * dates are therefore hard requirements on a sublease or a takeover, in every
 * door into the product.
 *
 * A standard rental is not held to the end date — plenty are open-ended — but
 * it must still say when someone can move in, and say *something* about how
 * long: either a date or a named term.
 */
export function leaseGaps(p: LeaseFacts): LeaseGap[] {
  const gaps: LeaseGap[] = []
  const fixed = hasFixedTerm(p.listing_type)

  // Hard requirements are for fixed-term listings only, and that line is the
  // product promise rather than an implementation detail: a sublease without
  // both ends is not a post a student can act on, so it is blocked. A standard
  // rental with no move-in date is thinner than it should be but perfectly
  // real — plenty are "available now, ask me" — and refusing to publish one
  // would be this module inventing a policy nobody asked for. Those get
  // `termAdvice` instead.
  if (fixed) {
    if (!p.available_from) {
      gaps.push({
        field: 'available_from',
        message: 'When can they move in? A sublease with no start date gets no replies.',
      })
    }
    if (!p.lease_end_date) {
      gaps.push({
        field: 'lease_end_date',
        message: p.listing_type === 'sublease'
          ? 'When does the sublease end? This is the first thing a student checks.'
          : 'When does the lease you are handing off end?',
      })
    }
  }

  return gaps
}

/**
 * The softer version: things a listing is better for saying, which do not
 * stop it being published.
 *
 * The line between this and `leaseGaps` is deliberate and it is the user-
 * facing promise: a sublease is *blocked* without both ends, because a
 * sublease that cannot say when it starts and stops is not a post a student
 * can act on. A standard rental is *nudged* to name a length, because plenty
 * of them are genuinely open-ended and refusing to publish one would be the
 * wizard inventing a policy nobody asked for.
 */
export function termAdvice(p: LeaseFacts): string[] {
  const notes: string[] = []
  if (!hasFixedTerm(p.listing_type) && !p.available_from) {
    notes.push('Say when someone can move in — students search around the date their own lease ends.')
  }
  if (!hasFixedTerm(p.listing_type) && !p.lease_end_date && !p.lease_term) {
    notes.push('Say how long the lease runs — students filter on it, and a listing with no term answers that question in the DMs instead.')
  }
  if (!p.room_share) {
    notes.push('Say whether they get a private bedroom, a shared one, or the whole place.')
  }
  return notes
}

/** True when nothing above is missing. The one question every door asks. */
export const leaseFactsComplete = (p: LeaseFacts): boolean => leaseGaps(p).length === 0

/**
 * A listing's end date cannot come before its start date.
 *
 * Checked separately from `leaseGaps` because it is not a missing answer, it
 * is two answers that disagree — and a sublease running backwards is the kind
 * of typo that survives every "is it filled in" check ever written.
 */
export function termOrderError(p: LeaseFacts): string | null {
  if (!p.available_from || !p.lease_end_date) return null
  if (p.lease_end_date > p.available_from) return null
  return 'The end date has to come after the move-in date.'
}
