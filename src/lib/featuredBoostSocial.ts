/**
 * The group post a Featured Boost buys.
 *
 * Facebook has no API that will pin a post inside a group, so this half of the
 * product is a human with a clipboard. That is stated plainly in the offer
 * email and tracked as `social_status` on the boost row rather than assumed —
 * what is automated here is the *writing*, so the admin's job is to paste and
 * pin rather than to compose something at 11pm about a house they have not
 * read about.
 *
 * The caption is built on `richCaption.ts`, which already solved the one trap
 * in this job: Facebook's composer is a plain-text box, so bold has to be the
 * Unicode sans-serif-bold block, and a URL run through that block is a 404
 * rather than a styled link. `raw()` is what protects the link, and it is not
 * optional.
 *
 * Only facts from the listing row go in. No adjectives about the property, no
 * invented urgency, and the badge line says what "verified" means in the same
 * breath as claiming it — the post carries HomeHive's name into a group where
 * our reputation is the only reason anyone reads it.
 */
import { b, blank, line, raw, t, unicodeText, plainText, type RichCaption } from '@/lib/richCaption'
import { groupReachLine } from '@/lib/featuredBoost'
import type { BoostListing } from '@/lib/featuredBoostEmails'

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

export type GroupPost = {
  /** For a plain-text composer, bold baked in as glyphs. */
  unicode: string
  /** Every character ASCII, for anywhere the glyphs would hurt. */
  plain: string
  /** The tracked listing URL in the post. */
  url: string
  /** What an admin is being asked to do with it. */
  instructions: string[]
}

/**
 * The caption, as segments.
 *
 * Structure follows how a student reads a group post on a phone: what and
 * where, then the money, then when, then the link. The badge goes last —
 * before the link it reads as an advert for HomeHive, after it reads as a
 * reason to trust the thing above it.
 */
export function groupPostCaption(l: BoostListing, site: string): GroupPost {
  const url = `${site}/homes/${l.slug}?utm_source=facebook&utm_medium=group&utm_campaign=featured_boost`

  const facts: string[] = []
  if (l.beds) facts.push(`${l.beds} bed`)
  if (l.baths) facts.push(`${l.baths} bath`)
  if (l.available) facts.push(`${l.available} room${l.available === 1 ? '' : 's'} open`)

  const when = l.availableFrom
    ? new Date(`${l.availableFrom}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
    : null

  const caption: RichCaption = {
    lines: [
      line(b('FEATURED ON HOMEHIVE'), t(' — '), t(l.name)),
      ...(l.address ? [line(t(l.address))] : []),
      blank(),
      ...(l.price ? [line(b(`${money(l.price)}/mo`), ...(facts.length ? [t(` · ${facts.join(' · ')}`)] : []))]
        : facts.length ? [line(t(facts.join(' · ')))] : []),
      ...(l.asuDistance != null ? [line(t(`${l.asuDistance} mi from ASU Tempe`))] : []),
      ...(when ? [line(t(`Available from ${when}`))] : []),
      blank(),
      // `raw` is load-bearing: a URL transliterated into the bold block is a
      // dead link, and the person who taps it never comes back to say so.
      line(t('Photos, map and the full listing: '), raw(url)),
      blank(),
      line(
        b('HomeHive verified'),
        t(' — somebody at HomeHive read this listing before posting it: the photos, the rent, the move-in date and the rooms still open. Message the landlord through HomeHive, so you never hand a deposit to a stranger to get a reply.'),
      ),
    ],
  }

  return {
    unicode: unicodeText(caption),
    plain: plainText(caption),
    url,
    instructions: [
      `Post it in ${groupReachLine()}, as HomeHive.`,
      'Pin it, or mark it as a featured post where the group allows one.',
      'Attach the listing photo — a post with no image is scrolled past.',
      'Come back and mark it posted here, so the landlord can be told it is up.',
    ],
  }
}
