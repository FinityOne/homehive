/**
 * The school-year pill.
 *
 * `properties.school_year_start` stores the *starting* calendar year and
 * nothing else — 2027 means the 2027–2028 academic year. Every label a
 * renter or a landlord reads is derived here, so a stored year and the text
 * on the pill cannot disagree. Storing the label itself ("2027-2028", "27/28",
 * "2027 - 2028 School Year") is what lets a listing drift.
 *
 * NULL is a real answer: the landlord has not said which year this is for, and
 * no pill renders. Nothing in the app invents one.
 */

/** Months are 0-indexed; an academic year is taken to begin in July. */
const ACADEMIC_YEAR_START_MONTH = 6

/** "2027–2028" — an en dash, because this is a span and not a subtraction. */
export function schoolYearLabel(startYear: number): string {
  return `${startYear}–${startYear + 1}`
}

/** "2027–2028 school year", for places with room to say it in full. */
export function schoolYearLongLabel(startYear: number): string {
  return `${schoolYearLabel(startYear)} school year`
}

/**
 * The academic year a given day falls in, as a start year.
 *
 * August 9 2027 → 2027. January 9 2028 → 2027, because the spring term
 * belongs to the school year that began the previous August.
 */
export function schoolYearForDate(date: Date): number {
  return date.getMonth() >= ACADEMIC_YEAR_START_MONTH
    ? date.getFullYear()
    : date.getFullYear() - 1
}

/**
 * Same, for a `YYYY-MM-DD` column value (`available_from`).
 *
 * Parsed by hand rather than through `new Date(str)`, which reads a bare date
 * as UTC midnight and so lands on the previous day for anyone behind it —
 * enough, on a July 1st, to shift the answer by a whole school year.
 */
export function schoolYearForDateString(value: string | null | undefined): number | null {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2]) - 1
  if (!Number.isFinite(year) || month < 0 || month > 11) return null
  return month >= ACADEMIC_YEAR_START_MONTH ? year : year - 1
}

/**
 * The years a landlord can pick from, newest-relevant first.
 *
 * Generated from the clock rather than hard-coded, so the dropdown keeps
 * moving forward on its own — a hard-coded list is a list that is wrong next
 * August. One year back (a lease signed mid-year is still being filled) and
 * three forward (pre-leasing runs well ahead of the term).
 */
export function schoolYearOptions(today: Date = new Date()): number[] {
  const current = schoolYearForDate(today)
  const years: number[] = []
  for (let y = current - 1; y <= current + 3; y++) years.push(y)
  return years
}

/**
 * The option list for a listing that already has a year set, guaranteeing the
 * stored value is selectable even when it has aged out of the window above.
 * Without this, opening an old listing's editor would silently re-point its
 * pill at a different year the moment the form saved.
 */
export function schoolYearOptionsFor(
  stored: number | null | undefined,
  today: Date = new Date(),
): number[] {
  const years = schoolYearOptions(today)
  if (stored != null && !years.includes(stored)) {
    years.push(stored)
    years.sort((a, b) => a - b)
  }
  return years
}
