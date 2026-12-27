/**
 * Featured listings — what the home page is made of.
 *
 * The home page used to print every live listing. It now prints only the ones
 * an admin has featured, so the front door is an edited shelf rather than a
 * dump of inventory. Two consequences worth holding onto:
 *
 *   • `is_featured` is now a *publishing* decision, not a decoration. Turning
 *     it off takes a listing off the home page entirely. The browse page at
 *     /homes still shows everything — featured only moves a listing to the
 *     front of it and gives it a tag.
 *   • Nothing here widens what a visitor may see. Callers hand this the rows
 *     the public filter already approved (`getHomeCardsServer`), and featuring
 *     an archived, rented or unlisted home cannot put it back on the page,
 *     because it never reaches this module.
 *
 * Pure: no Supabase, no `Date.now()` in the ordering. `npm run verify:featured`
 * is the guard.
 */
import type { Property } from './properties'

/**
 * The date a student could actually move in, as a sortable `YYYY-MM-DD`.
 *
 * A sublease or lease transfer advertises `sublease_start_date`; everything
 * else advertises `available_from`. Reading only one of the two columns would
 * silently drop every sublease to the bottom of the shelf, which is the
 * opposite of what a student browsing in August wants to see.
 *
 * Returns null when the listing never said — "no date given" is not "available
 * today", and guessing one would put a home with no move-in date at the top of
 * a shelf sorted by move-in date.
 */
export function moveInDate(
  p: Pick<Property, 'listing_type' | 'available_from' | 'sublease_start_date'>
): string | null {
  const isSub = p.listing_type === 'sublease' || p.listing_type === 'lease_transfer'
  const raw = isSub ? (p.sublease_start_date ?? p.available_from) : (p.available_from ?? p.sublease_start_date)
  const date = (raw ?? '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

/**
 * Soonest move-in first.
 *
 * Dates are ISO `YYYY-MM-DD`, so a string compare is a chronological compare —
 * no Date parsing per comparison, and no timezone to get wrong. A date already
 * in the past means "available now" and correctly sorts to the front.
 *
 * Listings with no stated date go last rather than first, then break ties on
 * ASU score and finally on slug, so the shelf's order is stable between
 * renders instead of reshuffling on every ISR revalidation.
 */
export function byMoveInSoonest(a: Property, b: Property): number {
  const da = moveInDate(a)
  const db = moveInDate(b)
  if (da && db && da !== db) return da < db ? -1 : 1
  if (da && !db) return -1
  if (!da && db) return 1
  const score = (b.asu_score || 0) - (a.asu_score || 0)
  if (score !== 0) return score
  return (a.slug || '').localeCompare(b.slug || '')
}

/**
 * The home page's shelf: featured listings, soonest move-in first.
 *
 * Deliberately returns an empty array when nothing is featured rather than
 * falling back to "show everything" — a silent fallback would make the home
 * page look identical whether the shelf was curated or forgotten, and an admin
 * would never find out the toggle had stopped working.
 */
export function featuredHomes(list: Property[]): Property[] {
  return list.filter(p => p.is_featured).sort(byMoveInSoonest)
}

/** How many featured homes the hero slider rotates through. */
export const HERO_SLIDE_LIMIT = 6

/**
 * The hero slider's homes.
 *
 * `preferredSlug` is a *preference*, never a reference: if that listing is not
 * on the shelf (unfeatured, rented, lapsed plan) the slider just starts at
 * whatever is first. Hard-coding a slug and then trusting it is the mistake
 * the home page's listing schema was rewritten to stop making.
 */
export function heroSlides(list: Property[], preferredSlug?: string): Property[] {
  const shelf = featuredHomes(list)
  const i = preferredSlug ? shelf.findIndex(p => p.slug === preferredSlug) : -1
  const ordered = i > 0 ? [shelf[i], ...shelf.slice(0, i), ...shelf.slice(i + 1)] : shelf
  return ordered.slice(0, HERO_SLIDE_LIMIT)
}

/**
 * Human move-in label for a card or email, e.g. "Available Aug 15".
 *
 * `todayIso` is passed in rather than read from the clock so the same input
 * always produces the same string — and so a date that has already passed says
 * "Available now" instead of advertising a move-in date in the past.
 */
export function moveInLabel(
  p: Pick<Property, 'listing_type' | 'available_from' | 'sublease_start_date'>,
  todayIso: string
): string | null {
  const date = moveInDate(p)
  if (!date) return null
  if (date <= todayIso) return 'Available now'
  const [y, m, d] = date.split('-').map(Number)
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]
  const thisYear = todayIso.slice(0, 4)
  return `Available ${month} ${d}${String(y) === thisYear ? '' : `, ${y}`}`
}
