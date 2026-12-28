/**
 * What a listing shows where its photographs should be.
 *
 * A listing with no photos used to render a flat grey rectangle, which reads
 * as a broken image and is the single easiest card in a grid to skip. The
 * replacement is a drawn, branded scene — warm, obviously illustrated, and
 * captioned "Photos coming soon" so nobody mistakes it for the home.
 *
 * **It is deliberately NOT a photograph, AI-generated or stock.** A plausible
 * interior that is not this interior is a bait-and-switch: the renter drives
 * to Tempe to see the kitchen in the picture and that kitchen does not exist.
 * It would also make every real photo on the site worth less, because a reader
 * who has been fooled once stops believing the listings that did upload
 * theirs. The scene is therefore architectural line-work: attractive enough to
 * earn the click, never mistakable for a room.
 *
 * Pure and presentation-free — no React, no DOM — so
 * `npm run verify:listing-photos` can assert the rules against it. See
 * `PhotoPlaceholder.tsx` for the drawing.
 */

export type PlaceholderTheme = {
  /** Gradient wash. */
  from: string
  to: string
  /** The single warm accent — the sun, the window glow. */
  accent: string
  /** Stroke colour for the line-work. */
  line: string
  /** Angle of the wash, so two cards side by side are not the same picture. */
  angle: number
}

/**
 * Four washes, all from the logo palette (see the home-page design system):
 * cream type, maroon structure, gold as the one warm accent. Gold is only ever
 * a line or a glow here — never type, and never type on a light band.
 */
const THEMES: PlaceholderTheme[] = [
  { from: '#2A1017', to: '#8C1D40', accent: '#FFC627', line: 'rgba(251,247,241,0.52)', angle: 150 },
  { from: '#1F1517', to: '#4A2230', accent: '#FFD56B', line: 'rgba(251,247,241,0.46)', angle: 120 },
  { from: '#3A1420', to: '#6E2436', accent: '#FFC627', line: 'rgba(251,247,241,0.50)', angle: 165 },
  { from: '#241019', to: '#7A2A3C', accent: '#FFB347', line: 'rgba(251,247,241,0.48)', angle: 135 },
]

/**
 * Stable per listing: the same slug always draws the same scene, so a reader
 * who comes back does not think the listing changed, and a grid of photo-less
 * listings is four different pictures rather than one repeated.
 */
export function placeholderTheme(slug: string): PlaceholderTheme {
  let h = 0
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0
  return THEMES[h % THEMES.length]
}

/** How many distinct scenes exist — the verify script asserts this is > 1. */
export const PLACEHOLDER_THEME_COUNT = THEMES.length

/**
 * The only sentence allowed to sit over a drawn scene. It promises nothing
 * about when: "coming soon" is the landlord's intent, and we do not invent a
 * date on their behalf.
 */
export const PHOTOS_COMING_SOON = 'Photos coming soon'

/**
 * Does this listing need the drawn scene? One place, because the answer must
 * be identical on the card, the hero and the immersive stage — a card that
 * says "photos coming soon" linking to a page with a gallery is worse than
 * either of them alone.
 */
export function needsPlaceholder(images: (string | null | undefined)[] | null | undefined): boolean {
  return !(images ?? []).some(url => typeof url === 'string' && url.trim().length > 0)
}

/**
 * What the listing page says under the drawn scene. Named after whoever the
 * contact resolver returned — never a hardcoded person (see
 * src/lib/listingContact.ts), and never a name we do not have.
 */
export function photoRequestCopy(contactFirstName: string | null): { heading: string; body: string; cta: string } {
  const who = contactFirstName?.trim() || null
  return {
    heading: 'This home has not been photographed yet',
    body: who
      ? `${who} has not uploaded photos for this listing. Send an inquiry and ask — you will be first in line when the photos land, and you can book a walkthrough in the meantime.`
      : 'Photos have not been uploaded for this listing yet. Send an inquiry and ask — we will pass the request on, and you will be first in line when the photos land.',
    cta: who ? `Ask ${who} for photos` : 'Ask for photos',
  }
}

/**
 * Sent with the lead so the landlord's email can say what this renter wants.
 * A photo request is the most answerable inquiry there is — the reply is one
 * upload — so it is worth telling them that is the reason they were written to.
 */
export const PHOTO_REQUEST_FLAG = 'asked_for_photos' as const
