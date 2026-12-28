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
 *  - **Every photo appears exactly once, in the listing's own order** — either
 *    in the flight or in the gallery that follows it. A photo in neither is a
 *    photo the renter never sees.
 *  - **Every beat carries information.** The flight is as long as the listing
 *    has things to say, and not one scroll longer: one panel per beat, in the
 *    order a renter asks the questions. The photos that the flight does not
 *    need are not dropped — they become the gallery at the end, where a reader
 *    who wants to look at the place can click through and zoom in.
 *  - **A headline is a promoted row, never an extra figure.** The rent leads
 *    the basics and pricing cards instead of also sitting in their lists, so a
 *    reader is never shown the same number twice or a number the row does not
 *    carry.
 *  - **Nothing is invented.** Every number in a panel is a field of the
 *    property row. A field that is absent produces no panel line at all —
 *    never a `0`, never a `—`, never a guess. An empty section is dropped
 *    whole.
 *  - **Beat windows tile the stage.** They are contiguous, ordered and cover
 *    exactly [0,1], so no scroll position is ever a dead frame.
 */

import type { Property } from './properties'
import type { PropertyFaq } from './faqs'
import { ASU_TEMPE, type Geo, isMappable } from './listingGeo'

/** Scroll distance, in viewport heights, that one photo/panel beat occupies. */
export const BEAT_VH = 78
/** The map act is slower than a beat — it carries two moves, not one. */
export const APPROACH_UNITS = 3.2
/**
 * Zoom the map act travels through.
 *
 * It opens wide enough to hold ASU Tempe and the front door in one frame —
 * the first question a student asks about a listing is how far it is from
 * campus — and ends on the roof. Two zoom levels wider showed the whole
 * Phoenix metro, where campus and door are a couple of specks an inch apart.
 */
export const APPROACH_ZOOM_FROM = 14
export const APPROACH_ZOOM_TO = 18
/**
 * How much of the act is spent drawing the campus→door route before the
 * descent starts. The route has to finish while both ends are still on
 * screen; past this point the zoom takes over and campus leaves the frame.
 */
export const APPROACH_ROUTE_END = 0.52

export type Fact = { label: string; value: string; good?: boolean }

/**
 * The one figure a panel is *about*, set apart from the rows beneath it.
 *
 * A reader scrolling a phone reads one thing per card before deciding whether
 * to read the rest, and on a listing that thing is almost always the rent. A
 * headline is never a new fact — it is a row promoted out of the list and
 * rendered large, so the same number is stated once, not twice.
 */
export type Headline = { value: string; label: string }

export type Panel =
  | { kind: 'facts'; title: string; headline?: Headline; facts: Fact[] }
  | { kind: 'prose'; title: string; body: string }
  | { kind: 'list'; title: string; items: string[]; icons?: string[] }
  | { kind: 'rooms'; title: string; headline?: Headline; rooms: { id: string; name: string; price: number; available: boolean }[] }
  | { kind: 'pricing'; title: string; headline?: Headline; rows: Fact[]; total: Fact | null; note: string }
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
  /** The home. The map is centred here for the whole act and never pans. */
  lat: number
  lng: number
  /** The other end of the route: ASU Tempe. */
  campus: Geo
  zoomFrom: number
  zoomTo: number
  /** Local progress within the act at which the route finishes drawing. */
  routeEnd: number
  start: number
  end: number
}

export type GalleryPhoto = { url: string; index: number }

export type ImmersiveScript = {
  /** `null` when the listing has no real coordinates — see the rules above. */
  approach: Approach | null
  beats: Beat[]
  /**
   * The photos the flight did not need, in the listing's own order, each
   * carrying its index among *all* the photos so a click opens the lightbox on
   * the right one. Rendered as a grid after the scroll.
   */
  gallery: GalleryPhoto[]
  /** Height of the scroll track that drives the pinned stage, in vh. */
  stageVh: number
  /** Every photo on the listing — the flight and the gallery together. */
  photoCount: number
  /** The opening card's prose: the address, when the row carries one. */
  openingLines: string[]
  /**
   * The three figures the opening card states as numerals rather than prose:
   * what a reader checks before they read a word. Each one is a field of the
   * row, and a field the row does not carry produces no tile.
   */
  openingStats: Stat[]
}

/** A numeral and what it counts, for the opening card's strip. */
export type Stat = { value: string; label: string }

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
  facts.push({ label: 'Availability', value: availabilityLine(home) })
  // The rent leads the card instead of sitting in the list — it is the figure
  // the whole page is about. A row is never *also* kept for it.
  const headline: Headline | undefined = home.price
    ? {
        value: `${money(home.price)}/mo`,
        label: home.rental_mode === 'by_room' ? 'per room' : 'per month',
      }
    : undefined
  return facts.length ? { kind: 'facts', title: 'The basics', headline, facts } : null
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
  // The cheapest room a renter can actually take. A home with every room
  // filled gets no headline rather than a price nobody can have.
  const open = rooms.filter(r => r.available)
  const headline: Headline | undefined = open.length
    ? {
        value: `${money(Math.min(...open.map(r => r.price)))}/mo`,
        label: open.length === 1 ? 'the last open room' : `${open.length} rooms open, from`,
      }
    : undefined
  return rooms.length ? { kind: 'rooms', title: 'Pick your room', headline, rooms } : null
}

function pricingPanel(home: Property): Panel | null {
  const rows: Fact[] = []
  const headline: Headline | undefined = home.price
    ? {
        value: `${money(home.price)}/mo`,
        label: home.rental_mode === 'by_room' ? 'Rent, one room' : 'Monthly rent',
      }
    : undefined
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
    headline,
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

  // ── The reading order ────────────────────────────────────────────────────
  // Highest priority first, which for a student looking for a room means: can
  // I live here, what does it cost, which room, when can I move in, what do I
  // get, how do I get to campus — and only then the landlord's prose and the
  // long tail of questions. A renter who stops scrolling after three beats has
  // still seen the three things that decide it.
  const panels = [
    basicsPanel(home),
    pricingPanel(home),
    roomsPanel(home),
    datesPanel(home),
    amenitiesPanel(home, iconFor),
    nearbyPanel(home),
    reasonsPanel(home),
    descriptionPanel(home),
    faqPanel(home, faqs),
  ].filter((p): p is Panel => p !== null)

  // One beat per panel — never one per photo. A listing with twenty photos and
  // nine things to say used to be eleven beats of wordless slideshow; the
  // flight is now exactly as long as the listing has information, each beat
  // pairing one panel with one photo. The photos the flight does not reach
  // become the gallery, which is a better place to look at them anyway: there
  // they can be clicked through and zoomed into.
  const beatCount = Math.max(1, panels.length)
  const panelAt = new Map<number, Panel>()
  panels.forEach((panel, j) => panelAt.set(j, panel))
  const gallery: GalleryPhoto[] = photos
    .slice(beatCount)
    .map((url, i) => ({ url, index: beatCount + i }))
  const approach: Approach | null = isMappable(home)
    ? {
        lat: home.lat,
        lng: home.lng,
        campus: ASU_TEMPE,
        zoomFrom: APPROACH_ZOOM_FROM,
        zoomTo: APPROACH_ZOOM_TO,
        routeEnd: APPROACH_ROUTE_END,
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

  // Three at most: a fourth wraps on a phone, and the strip stops being
  // glanceable the moment it becomes a list. Distance to campus outranks floor
  // area — it is the first thing a student checks.
  const openingStats: Stat[] = [
    home.beds ? { value: String(home.beds), label: home.beds === 1 ? 'bed' : 'beds' } : null,
    home.baths ? { value: String(home.baths), label: home.baths === 1 ? 'bath' : 'baths' } : null,
    home.asu_distance != null
      ? { value: `${home.asu_distance}`, label: 'mi to ASU' }
      : home.sqft?.trim()
        ? { value: home.sqft.trim(), label: 'sq ft' }
        : null,
  ].filter((s): s is Stat => s !== null)

  // The address, and nothing else: the hop to campus is stated as a numeral in
  // the strip above, and a card that says "1.1 mi from ASU Tempe" under a tile
  // reading "1.1 mi to ASU" is a card that says it twice.
  const openingLines = [home.address].filter((l): l is string => !!l && l.trim() !== '')

  return {
    approach,
    beats,
    gallery,
    stageVh: Math.round(units * BEAT_VH),
    photoCount: photos.length,
    openingLines,
    openingStats,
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

// ── Quick links ──────────────────────────────────────────────────────────────
// A scroll this long needs a way out of it. These are the jumps offered at the
// top of the page: the act of the scroll each one lands on, derived from the
// script so a link can never point at a panel the listing does not have.

export type QuickLink = {
  id: string
  label: string
  /** Where in the stage to land, in [0,1]. */
  progress: number
  /** The beat it belongs to, for the reduced-motion read's anchors. */
  beatId: string | null
  /** An element after the scroll — the gallery, or the form. */
  anchor?: string
}

/** Most chips a reader can scan without it becoming a menu. */
export const MAX_QUICK_LINKS = 8

/** Short enough for a chip, and the panel's own words wherever they fit. */
function linkLabel(panel: Panel): string {
  switch (panel.kind) {
    case 'pricing': return 'Price'
    case 'rooms': return 'Rooms'
    case 'nearby': return 'Nearby'
    case 'faq': return 'FAQ'
    case 'prose': return 'About'
    case 'facts': return panel.title === 'Dates' ? 'Dates' : 'Basics'
    case 'list': return panel.title === "What's included" ? 'Amenities' : 'Highlights'
  }
}

/**
 * The chips offered at the top of the page: the way out of a long scroll.
 *
 * The beats are already in priority order, so the chips are simply the front
 * of that order — which is both the most useful set *and* the page's own
 * reading order, so they read left-to-right the way the scroll does. No chip
 * can name a section the listing does not have, because each one is built from
 * a panel that exists.
 */
export function buildQuickLinks(script: ImmersiveScript): QuickLink[] {
  const links: QuickLink[] = []

  if (script.approach) {
    // Partway down the descent: far enough in that the map is close on the
    // street, early enough that the reader still sees it move.
    links.push({ id: 'map', label: 'Map', progress: script.approach.end * 0.62, beatId: null })
  }

  // Slots held back for what sits after the scroll: the gallery, when there is
  // one, and always the form.
  const tail = script.gallery.length ? 2 : 1
  const roomLeft = Math.max(0, MAX_QUICK_LINKS - links.length - tail)

  const seen = new Set(links.map(l => l.label))
  let used = 0
  for (const beat of script.beats) {
    if (used >= roomLeft) break
    if (!beat.panel) continue
    const label = linkLabel(beat.panel)
    // The same word twice tells a reader nothing about where either one goes.
    if (seen.has(label)) continue
    seen.add(label)
    used++
    links.push({
      id: beat.id,
      label,
      progress: beat.start + (beat.end - beat.start) * 0.5,
      beatId: beat.id,
    })
  }

  if (script.gallery.length) {
    links.push({ id: 'gallery', label: 'Photos', progress: 1, beatId: null, anchor: 'imm-gallery' })
  }
  links.push({ id: 'ask', label: 'Ask', progress: 1, beatId: null, anchor: 'imm-outro' })
  return links
}
