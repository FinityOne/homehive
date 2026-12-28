/**
 * The student voices, and the one rule they are published under.
 *
 * Two sources feed every voices surface on the site, in this order:
 *
 *   1. `public.testimonials`, rows with `status = 'approved'` — real people,
 *      real words, consent recorded against the row. These are published with
 *      their name and nothing more said about them.
 *   2. `ILLUSTRATIVE_TESTIMONIALS` below — **invented copy**. Not real students
 *      and not real quotes. Published only while the table is empty, and only
 *      with `ILLUSTRATIVE_NOTE` rendered beside it, so a visitor is told what
 *      they are reading.
 *
 * The second only exists because the first is empty, and `resolveHomeVoices()`
 * is written so a single approved row ends it: there is no merge, no
 * "top up to six". The day a real quote lands, the invented ones stop being
 * shown anywhere.
 *
 * Why the label is not negotiable: a testimonial is a consumer-facing claim
 * about what customers experienced. Invented ones presented as real are
 * prohibited outright (FTC 16 CFR Part 465, in force since Oct 2024) — marked
 * as illustrative, the same copy is ordinary advertising. The marking is the
 * entire difference, which is why `npm run verify:testimonials` asserts the
 * home page renders it and that the label text here is not weakened to
 * something a visitor would skim past.
 *
 * ─── HOW THE INVENTED SET IS WRITTEN ─────────────────────────────────────────
 *
 * Three rules, carried over from `weeklyContent.ts` (which now imports this
 * module rather than keeping a second copy), and enforced by
 * `scripts/verify-content.mjs`:
 *
 *   1. **Common first name, surname initial.** "Maya R." is the recognisable
 *      shape of a testimonial and does not assert a findable person. A full
 *      invented name is one search away from either a real student who never
 *      said this, or an obvious fake.
 *   2. **The claim is about the experience, never a figure.** A quote may say
 *      the search took a weekend; it may not say "I saved $400/mo", because a
 *      number in quotation marks is a testimonial pretending to be data.
 *   3. **It names something specific.** Mill Ave, the Orbit bus, a 9am lab.
 *      The specificity is what makes it read as a person rather than as stock
 *      copy, and "great service, highly recommend" is what the verify script
 *      exists to keep out.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export type Testimonial = {
  /** First name + surname initial. */
  name: string
  /** Major and class year, e.g. "Mechanical Engineering ’28". */
  study: string
  /** Where they live now, in a student's own words. */
  area: string
  /** The quote. One or two sentences, no figures. */
  quote: string
}

/**
 * The exact words shown beside invented quotes. Exported so the page, the
 * verify script and anyone reading this file are quoting one string — a label
 * that drifts into "sample content" or disappears in a redesign is the only
 * way this becomes a real problem.
 */
export const ILLUSTRATIVE_NOTE =
  'Illustrative — written by HomeHive to show the kind of search students describe, not quotes from real students. Real quotes replace these as residents agree to be named.'

/** Shorter form, for the badge beside the heading. Same meaning, same honesty. */
export const ILLUSTRATIVE_BADGE = 'Illustrative, not real quotes'

/**
 * Invented. See the module header before adding, editing or reusing any of
 * these, and do not put them anywhere that does not render
 * `ILLUSTRATIVE_NOTE`.
 */
export const ILLUSTRATIVE_TESTIMONIALS: readonly Testimonial[] = [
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

// ─── THE TABLE ───────────────────────────────────────────────────────────────

/** A row of `public.testimonials`, as the public select reads it. */
export type TestimonialRow = {
  id: string
  author_name: string
  author_detail: string | null
  author_area: string | null
  audience: 'student' | 'landlord'
  quote: string
  property_slug: string | null
}

export const TESTIMONIAL_SELECT =
  'id, author_name, author_detail, author_area, audience, quote, property_slug'

/** How many voices a surface shows at most. Six is two rows of three. */
export const VOICE_LIMIT = 6

/**
 * Approved, consented quotes for one audience, in display order.
 *
 * Reads through whatever client it is handed — the home page passes the shared
 * anonymous client so the page stays ISR-cacheable, and `status = 'approved'`
 * is enforced by RLS as well as by this filter. A failed read returns an empty
 * list rather than throwing: a quote is decoration on a page whose job is
 * listings, and it must never be the reason the home page 500s.
 */
export async function getApprovedTestimonials(
  db: SupabaseClient,
  audience: 'student' | 'landlord' = 'student',
): Promise<TestimonialRow[]> {
  const { data, error } = await db
    .from('testimonials')
    .select(TESTIMONIAL_SELECT)
    .eq('status', 'approved')
    .eq('audience', audience)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false })
    .limit(VOICE_LIMIT)

  if (error) {
    console.error('[testimonials] could not read approved quotes:', error)
    return []
  }
  return (data ?? []) as TestimonialRow[]
}

/** What a voices section renders: the quotes, and whether they are invented. */
export type HomeVoices = {
  items: Testimonial[]
  /**
   * True when these are the invented set. The page MUST render
   * `ILLUSTRATIVE_NOTE` when this is true, and must not emit schema.org
   * `Review` markup for them at all.
   */
  illustrative: boolean
}

/**
 * Real rows if there are any, otherwise the labelled invented set.
 *
 * One approved row is enough to switch over completely. Topping a single real
 * quote up with five invented ones would put a marked-as-illustrative label
 * over a section containing a real person's words, or — worse — drop the label
 * because "there are real ones in there now". Neither is a thing anyone should
 * have to reason about on a Friday, so the switch is all or nothing.
 */
export function resolveHomeVoices(rows: TestimonialRow[] | null | undefined): HomeVoices {
  const real = (rows ?? []).filter(r => r.quote?.trim())

  if (real.length > 0) {
    return {
      items: real.slice(0, VOICE_LIMIT).map(r => ({
        name: r.author_name,
        study: r.author_detail ?? '',
        area: r.author_area ?? '',
        quote: r.quote.trim(),
      })),
      illustrative: false,
    }
  }

  return {
    items: ILLUSTRATIVE_TESTIMONIALS.slice(0, VOICE_LIMIT).map(t => ({ ...t })),
    illustrative: true,
  }
}

/** First letter of a name, for the monogram a card draws instead of a photo. */
export function initialOf(name: string): string {
  return (name.trim()[0] ?? '·').toUpperCase()
}
