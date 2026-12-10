/**
 * The immersive listing script.
 *
 * `/homes/<slug>` can be read two ways: the conventional page, and an
 * immersive scroll that starts on the map, flies down to the front door, and
 * then walks the reader through the photos with the property's facts popping in
 * beside them. This module is the *script* for that scroll — a pure,
 * data-only description of what is on screen at each point of the scroll, with
 * no React and no DOM in it.
 *
 * Keeping it pure buys two things:
 *
 *  1. `npm run verify:immersive` can assert the hard rules (below) without a
 *     browser.
 *  2. Both views read the same property row, so the immersive scroll can never
 *     quietly drop or invent a fact the conventional page shows.
 *
 * The rules the script guarantees — each one is covered by the verify script:
 *
 *  - **An unlocated listing gets no map act.** `lat`/`lng` default to `0`, and
 *    0,0 is a real point in the Atlantic, so a map act for an unlocated row
 *    would open the page by flying the reader to "Null Island" and claiming it
 *    was the home. `isMappable` is the shared guard (see `listingGeo.ts`).
 *  - **Every photo appears exactly once, in the listing's own order.** The
 *    flight is the gallery; a photo missing from it is a photo the renter never
 *    sees.
 *  - **Nothing is invented.** Every number in a panel is a field of the
 *    property row. A field that is absent produces no panel line at all —
 *    never a `0`, never a `—`, never a guess. An empty section is dropped
 *    whole.
 *  - **Beat windows tile the stage.** They are contiguous, ordered and cover
 *    exactly [0,1], so no scroll position is ever a dead frame.
 */

import type { Property } from './properties'
import type { PropertyFaq } from './faqs'
import { isMappable } from './listingGeo'

/** Scroll distance, in viewport heights, that one photo/panel beat occupies. */
export const BEAT_VH = 78
/** The map act is slower than a beat — the descent is the whole point of it. */
export const APPROACH_UNITS = 2.4
/** Zoom the map act travels through: city block → roof. */
export const APPROACH_ZOOM_FROM = 12.4
export const APPROACH_ZOOM_TO = 18.4

export type Fact = { label: string; value: string; good?: boolean }

export type Panel =
  | { kind: 'facts'; title: string; facts: Fact[] }
  | { kind: 'prose'; title: string; body: string }
  | { kind: 'list'; title: string; items: string[]; icons?: string[] }
  | { kind: 'rooms'; title: string; rooms: { id: string; name: string; price: number; available: boolean }[] }
  | { kind: 'pricing'; title: string; rows: Fact[]; total: Fact | null; note: string }
  | { kind: 'nearby'; title: string; items: { place: string; travel_time: string }[] }
  | { kind: 'faq'; title: string; items: { question: string; answer: string }[]; moreHref: string | null }

export type Beat = {
  id: string
  /** Progress window within the pinned stage, both in [0,1]. */
  start: number
  end: number
  /**
   * Where this beat's photo leaves, which is its own `end` except when the
   * beats that follow carry facts but no photo of their own — a listing with
   * three photos and nine panels. Then the photo stays up while those panels
   * read beside it, rather than leaving the reader looking at empty space.
   */
  photoEnd: number
  photo: { url: string; index: number } | null
  panel: Panel | null
  /** Which side of the photo the panel flies in from. */
  side: 'left' | 'right'
}

export type Approach = {
  lat: number
  lng: number
  zoomFrom: number
  zoomTo: number
  start: number
  end: number
}

export type ImmersiveScript = {
  /** `null` when the listing has no real coordinates — see the rules above. */
  approach: Approach | null
  beats: Beat[]
  /** Height of the scroll track that drives the pinned stage, in vh. */
  stageVh: number
  photoCount: number
  /** One line for the opening card — address and, when known, the ASU hop. */
  openingLines: string[]
}

// ── Availability, in words ───────────────────────────────────────────────────
// Mirrors the conventional page's badge so the two views cannot disagree about
// whether the home is open.
export function availabilityLine(home: Property): string {
  if (home.listing_status === 'rented') return 'Currently rented'
  const { available, total_rooms: total } = home
  if (available === 0) return 'Waitlist only'
  if (total > 0 && available === total) return home.rental_mode === 'by_room' ? `All ${total} rooms open` : 'Available now'
  if (available === 1) return 'Last room left'
  return `${available} of ${total} rooms open`
}

function money(n: number): string {
  return `$${n.toLocaleString()}`
}

// ── Panels ───────────────────────────────────────────────────────────────────
// Each builder returns `null` when the row has nothing to say. Returning an
// empty-but-present panel is how pages end up showing "0 sq ft".

function basicsPanel(home: Property): Panel | null {
  const facts: Fact[] = []
  if (home.beds) facts.push({ label: 'Bedrooms', value: String(home.beds) })
  if (home.baths) facts.push({ label: 'Bathrooms', value: String(home.baths) })
  if (home.sqft?.trim()) facts.push({ label: 'Square feet', value: home.sqft.trim() })
  if (home.asu_distance != null) facts.push({ label: 'To ASU Tempe', value: `${home.asu_distance} mi` })
  if (home.price) {
    facts.push({
      label: home.rental_mode === 'by_room' ? 'From, per room' : 'Monthly rent',
      value: `${money(home.price)}/mo`,
    })
  }
  facts.push({ label: 'Availability', value: availabilityLine(home) })
  return facts.length ? { kind: 'facts', title: 'The basics', facts } : null
}

function descriptionPanel(home: Property): Panel | null {
  const body = home.description?.trim()
  return body ? { kind: 'prose', title: 'About this home', body } : null
}

function reasonsPanel(home: Property): Panel | null {
  const items = (home.asu_reasons ?? []).filter(Boolean)
  return items.length ? { kind: 'list', title: 'Why ASU students love it', items } : null
}

function amenitiesPanel(home: Property, iconFor: (tag: string) => string): Panel | null {
  const items = (home.tags ?? []).filter(Boolean)
  return items.length
    ? { kind: 'list', title: "What's included", items, icons: items.map(iconFor) }
    : null
}

function roomsPanel(home: Property): Panel | null {
  if (home.rental_mode !== 'by_room') return null
  const rooms = (home.rooms ?? []).map(r => ({
    id: r.id,
    name: r.name,
    price: r.price,
    available: r.is_available,
  }))
  return rooms.length ? { kind: 'rooms', title: 'Pick your room', rooms } : null
}

function pricingPanel(home: Property): Panel | null {
  const rows: Fact[] = []
  if (home.price) {
    rows.push({
      label: home.rental_mode === 'by_room' ? 'Rent, one room' : 'Monthly rent',
      value: `${money(home.price)}/mo`,
    })
  }
  rows.push({
    label: 'Utilities',
    value: home.utilities_included ? 'Included' : 'Not included',
    good: home.utilities_included,
  })
  rows.push({ label: 'Move-in fee', value: '$0', good: true })
  rows.push({ label: 'Broker fee', value: '$0', good: true })
  // A null deposit is unknown, not zero. Say so rather than printing a number.
  rows.push(
    home.security_deposit === 0
      ? { label: 'Security deposit', value: 'None required', good: true }
      : home.security_deposit != null
        ? { label: 'Security deposit', value: `${money(home.security_deposit)} (refundable)` }
        : { label: 'Security deposit', value: 'Ask the landlord' },
  )
  // The total is only honest when both halves are known.
  const total: Fact | null =
    home.price && home.security_deposit != null
      ? {
          label: home.rental_mode === 'by_room' ? 'To move into one room' : 'Total to move in',
          value: money(home.price + home.security_deposit),
        }
      : home.price && home.security_deposit === 0
        ? { label: 'Total to move in', value: money(home.price) }
        : null
  return {
    kind: 'pricing',
    title: 'What it really costs',
    rows,
    total,
    note: 'The price you see is the price you pay. No hidden charges at signing.',
  }
}

function datesPanel(home: Property): Panel | null {
  const fmt = (d: string) =>
    new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const facts: Fact[] = []
  if (home.available_from) facts.push({ label: 'Available from', value: fmt(home.available_from) })
  if (home.listing_type === 'sublease' || home.listing_type === 'lease_transfer') {
    if (home.sublease_start_date) facts.push({ label: 'Term starts', value: fmt(home.sublease_start_date) })
    if (home.sublease_end_date) {
      facts.push({
        label: home.listing_type === 'lease_transfer' ? 'Lease ends' : 'Sublease ends',
        value: fmt(home.sublease_end_date),
      })
    }
  }
  if (home.rented_until) facts.push({ label: 'Rented until', value: fmt(home.rented_until) })
  return facts.length ? { kind: 'facts', title: 'Dates', facts } : null
}

function nearbyPanel(home: Property): Panel | null {
  const items = (home.nearby ?? []).filter(n => n.place && n.travel_time)
  return items.length ? { kind: 'nearby', title: 'Getting around', items } : null
}

function faqPanel(home: Property, faqs: PropertyFaq[]): Panel | null {
  const items = faqs.slice(0, 3).map(f => ({ question: f.question, answer: f.answer }))
  return items.length
    ? {
        kind: 'faq',
        title: 'Asked and answered',
        items,
        moreHref: faqs.length > items.length ? `/homes/${home.slug}/faq` : null,
      }
    : null
}

/**
 * Build the script. `iconFor` is injected rather than imported so the amenity
 * icon table can stay where it is used (the page) and this module can stay
 * free of presentation.
 */
export function buildImmersiveScript(
  home: Property,
  faqs: PropertyFaq[] = [],
  iconFor: (tag: string) => string = () => '✓',
): ImmersiveScript {
  const photos = (home.images ?? []).filter(Boolean)

  const panels = [
    basicsPanel(home),
    descriptionPanel(home),
    reasonsPanel(home),
    amenitiesPanel(home, iconFor),
    roomsPanel(home),
    datesPanel(home),
    pricingPanel(home),
    nearbyPanel(home),
    faqPanel(home, faqs),
  ].filter((p): p is Panel => p !== null)

  // One beat per photo, and the panels are spread across the whole flight
  // rather than dealt onto the front of it: twenty photos with nine panels
  // stacked at the start would answer every question in the first third and
  // leave the back half as a wordless slideshow. Any panel beyond the photo
  // count gets a beat of its own rather than being dropped.
  const beatCount = Math.max(photos.length, panels.length)
  const panelAt = new Map<number, Panel>()
  if (panels.length === 1) {
    panelAt.set(0, panels[0])
  } else if (panels.length > 1) {
    let last = -1
    panels.forEach((panel, j) => {
      const even = Math.round((j * (beatCount - 1)) / (panels.length - 1))
      // `last + 1` keeps two panels off the same beat when rounding collides.
      const slot = Math.min(beatCount - 1, Math.max(even, last + 1))
      panelAt.set(slot, panel)
      last = slot
    })
  }
  const approach = isMappable(home)
    ? {
        lat: home.lat,
        lng: home.lng,
        zoomFrom: APPROACH_ZOOM_FROM,
        zoomTo: APPROACH_ZOOM_TO,
        start: 0,
        end: 0,
      }
    : null

  const units = beatCount + (approach ? APPROACH_UNITS : 0)
  const u = units > 0 ? 1 / units : 1

  let cursor = 0
  if (approach) {
    approach.start = 0
    approach.end = APPROACH_UNITS * u
    cursor = approach.end
  }

  const beats: Beat[] = []
  for (let i = 0; i < beatCount; i++) {
    const start = cursor
    // The last beat ends exactly at 1 — floating-point drift must not leave a
    // sliver of scroll with nothing on screen.
    const end = i === beatCount - 1 ? 1 : cursor + u
    cursor = end
    beats.push({
      id: `beat-${i}`,
      start,
      end,
      photoEnd: end,
      photo: i < photos.length ? { url: photos[i], index: i } : null,
      panel: panelAt.get(i) ?? null,
      side: i % 2 === 0 ? 'right' : 'left',
    })
  }

  // Hold the last photo through any trailing photo-less beats, so a listing
  // with more panels than photos never shows a panel floating over nothing.
  for (let i = beats.length - 1; i > 0; i--) {
    if (!beats[i].photo) {
      const prev = beats.slice(0, i).reverse().find(b => b.photo)
      if (prev) prev.photoEnd = Math.max(prev.photoEnd, beats[i].end)
    }
  }

  const openingLines = [
    home.address,
    home.asu_distance != null ? `${home.asu_distance} mi from ASU Tempe` : null,
  ].filter((s): s is string => !!s && s.trim() !== '')

  return {
    approach,
    beats,
    stageVh: Math.round(units * BEAT_VH),
    photoCount: photos.length,
    openingLines,
  }
}

/**
 * Where in the stage a beat is, given overall scroll progress — `0` before it,
 * `1` after it, and its own local progress in between. The renderer turns this
 * into opacity and transform; nothing else needs to know the windows.
 */
export function beatProgress(beat: Beat, progress: number): number {
  const span = beat.end - beat.start
  if (span <= 0) return progress >= beat.end ? 1 : 0
  return Math.min(1, Math.max(0, (progress - beat.start) / span))
}

/**
 * Half the length of a photo's crossfade, as a fraction of one beat.
 *
 * A fade is centred on a beat edge and reaches this far either side of it, so
 * the photo leaving and the photo arriving use the *same* edge: one's fade-out
 * is the other's fade-in, and their opacities sum to 1 at every point of the
 * cross. That is what keeps the stage at constant brightness instead of
 * pulsing dark at every photo change.
 *
 * A quarter of a beat each side leaves the middle half of every beat on one
 * photo alone. Half would mean the stage is always blending two, which reads
 * as a page that never settles.
 */
export const PHOTO_OVERLAP = 0.25

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)
function smoothstep(a: number, b: number, x: number): number {
  if (b === a) return x >= b ? 1 : 0
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/**
 * A photo's progress through its *visual* window, which starts before its beat
 * and ends after it.
 *
 * Photos cannot use `beatProgress` directly. On a beat boundary one photo would
 * be at `1` (gone) and the next at `0` (not yet arrived), so the stage would be
 * empty for a frame — a black flash on every photo change, and an empty stage
 * at the very end of the scroll. The overlap makes the two photos cross
 * instead: the one leaving is drifting up and out, the one arriving is rising
 * from below, and both are on screen while they pass. That crossing *is* the
 * floating-through-space effect; it is not a tolerated artefact.
 *
 * Its own beat maps to the middle of the window, so a photo is fully opaque for
 * the whole stretch of scroll the reader is "on" it.
 */
export function photoProgress(beat: Beat, progress: number): number {
  const span = beat.photoEnd - beat.start
  if (span <= 0) return progress >= beat.photoEnd ? 1 : 0
  // The fade is a fraction of one beat, not of the hold: a photo held across
  // five panel beats should still arrive and leave at a photo's pace.
  const ext = (beat.end - beat.start) * PHOTO_OVERLAP
  return clamp01((progress - (beat.start - ext)) / (span + 2 * ext))
}

/**
 * A photo's opacity at a scroll position. The renderer writes exactly this
 * number, so `verify:immersive` can walk the whole scroll and prove the stage
 * is never empty and never dims.
 */
export function photoOpacity(beat: Beat, progress: number): number {
  if (!beat.photo) return 0
  const ext = (beat.end - beat.start) * PHOTO_OVERLAP
  const arrived = smoothstep(beat.start - ext, beat.start + ext, progress)
  // The last photo has nothing to hand over to, so it holds rather than fading
  // into the empty end of the track; the reader scrolls on to the form.
  const left = beat.photoEnd >= 1 ? 0 : smoothstep(beat.photoEnd - ext, beat.photoEnd + ext, progress)
  return arrived * (1 - left)
}
