/**
 * Locating a listing that never gave an address.
 *
 * Most listings on HomeHive are a room in someone's apartment, and the person
 * posting it types "Tempe, AZ" because that is what feels safe to publish.
 * `scripts/backfill-listing-coords.mjs` refuses to geocode that — rightly: a
 * pin in the middle of Tempe is a lie a renter drives to. The result was a
 * third of the browse map's results having no pin at all.
 *
 * But most of those listings *do* say where they are. They name the apartment
 * complex — in the title ("Private Room at Park Place Tempe"), in the address
 * field ("Vela Apartments, Tempe, AZ") or in the description ("take over my
 * lease at Park Place Tempe"). A complex has one front door, and that door is
 * where the renter is going. This module is the one place that turns that
 * sentence into a coordinate.
 *
 * ## Two things it is careful about
 *
 * **A complex is not a unit.** The coordinate is the building, not the
 * bedroom, so every answer carries `precision`. An approximate pin must not
 * look like an exact one on the map — see `BrowseMap`, which draws it as a
 * soft area rather than a sharp pin, and labels it with the place it names.
 *
 * **Nothing is invented.** A candidate complex name resolves one of two ways:
 * from a listing we have already located at the same complex (`sibling` — our
 * own data, no geocoder), or from a geocoder, under the guards in
 * `acceptGeocodedComplex`. A name we cannot resolve stays unresolved and the
 * listing stays off the map, which is the honest outcome and is already
 * counted in the "N of M on the map" note.
 *
 * The browse map and the backfill script share this engine deliberately: the
 * script writes what it resolves into `properties.lat/lng` with its provenance
 * (`geo_source`, `geo_precision`, `geo_label`), and the map resolves anything
 * the script has not caught yet. Two copies of this matching would drift, and
 * a pin that moves depending on which code put it there is unexplainable.
 */

import { ASU_TEMPE, isMappable, milesBetween, type Geo } from './listingGeo'

/** The shape this engine needs. Any listing row satisfies it. */
export type GeoCandidateListing = {
  slug: string
  name: string
  address: string
  description?: string | null
  lat: number
  lng: number
}

export type GeoPrecision = 'exact' | 'approximate'
export type GeoSource = 'address' | 'complex' | 'sibling' | 'manual'

export type ResolvedGeo = Geo & {
  precision: GeoPrecision
  source: GeoSource
  /** The place the coordinate names, when it is not the listing's own address. */
  label: string | null
}

/**
 * Words that are never a complex, however capitalised.
 *
 * These are the words a vague listing is *made* of. "Tempe Campus Apartment"
 * normalises to "campus"; "Summer Sublease" to nothing. Without this list the
 * engine would confidently resolve a listing called "House" to whatever a
 * geocoder returns for the word house in Arizona.
 */
const GENERIC = new Set([
  'apartment', 'apartments', 'apt', 'apts', 'room', 'rooms', 'bedroom', 'bedrooms',
  'house', 'home', 'homes', 'townhouse', 'condo', 'studio', 'unit', 'suite',
  'sublease', 'sublet', 'takeover', 'lease', 'rent', 'rental', 'available',
  'campus', 'student', 'students', 'university', 'college',
  'tempe', 'phoenix', 'mesa', 'scottsdale', 'chandler', 'gilbert', 'arizona',
  'asu', 'az', 'usa', 'downtown', 'marketplace', 'summer', 'fall', 'spring',
  'male', 'female', 'furnished', 'shared', 'private', 'spacious', 'near',
  'master', 'main', 'guest', 'bath', 'bed', 'backyard', 'basement',
])

/**
 * Tokens dropped before comparing two names, so that "Park Place",
 * "Park Place Tempe" and "Park Place Apartment" are one complex.
 *
 * `tempe` and `apartments` are here as well as in GENERIC: there they stop a
 * name being *only* those words, here they stop them splitting one complex
 * into three.
 */
const FILLER = new Set([
  'the', 'at', 'on', 'of', 'in', 'and', 'a', 'an',
  'apartment', 'apartments', 'apt', 'apts', 'tempe', 'asu', 'az', 'arizona',
])

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .split(/[\s/-]+/)
    .filter(Boolean)
}

/**
 * The key two spellings of the same complex share.
 *
 * Returns '' when nothing survives — which is the signal that this was never a
 * place name, only the generic words a listing is written out of.
 */
export function complexKey(name: string): string {
  const kept = tokens(name).filter(t => !FILLER.has(t))
  if (kept.length === 0) return ''
  // Every surviving token being a generic word means the "name" was "Summer
  // Sublease" or "Tempe Campus Apartment" — a description, not an address.
  if (kept.every(t => GENERIC.has(t))) return ''
  const key = kept.filter(t => !GENERIC.has(t)).join('')
  // "Sol" and "Oliv" are real complexes; "Inn" is a word. Three characters is
  // where a name stops being short and starts being a fragment.
  return key.length >= 3 ? key : ''
}

/** Where a candidate name was found, roughly in order of how much it is trusted. */
export type ComplexCandidate = { name: string; from: 'address' | 'title' | 'description' }

/**
 * Anything after one of these in a title is no longer the complex's name:
 * "at Union Tempe (4B2B Furnished)" or "at Vela Apartments near ASU".
 */
const NAME_TERMINATORS =
  /\s+(?:near|close|next|just|with|for|from|starting|available|walk|walking|minutes?|mins?|min|by|beside|off|only)\b/i

/**
 * Pull the complex name out of a phrase that introduced it with "at".
 *
 * The capitalisation rule matters: "at Park Place Tempe" is a place, "at the
 * moment" is not. ALL-CAPS counts, because landlords write "FLARE Tempe".
 */
function afterAt(text: string): string[] {
  const out: string[] = []
  const re = /\b(?:at|@)\s+((?:[A-Z][A-Za-z0-9'’&]*|[A-Z]{2,})(?:\s+(?:on|at|of|the|de|del|la)\s+[A-Za-z0-9'’&]+|\s+[A-Z][A-Za-z0-9'’&]*|\s+[A-Z]{2,})*)/g
  for (const m of text.matchAll(re)) {
    const raw = m[1].split(NAME_TERMINATORS)[0].trim()
    if (raw) out.push(raw)
  }
  return out
}

/** "Vertex Apartments", "Oliv Tempe Apartment" — the name carries its own noun. */
function namedApartments(text: string): string[] {
  const out: string[] = []
  const re =
    /((?:[A-Z][A-Za-z0-9'’&]*|[A-Z]{2,})(?:\s+(?:on|at|of|the)\s+[A-Za-z0-9'’&]+|\s+[A-Z][A-Za-z0-9'’&]*)*)\s+(Apartments?|Apts?|Lofts?|Residences?|Commons|Village|Towers?)\b/g
  for (const m of text.matchAll(re)) out.push(`${m[1]} ${m[2]}`.trim())
  return out
}

/**
 * Does this address field name a place rather than describe one?
 *
 * An address with no street number is either a complex ("Vela Apartments,
 * Tempe, AZ"), a city ("Tempe, AZ") or whatever the landlord pasted into the
 * wrong box ("Huge living room, actually space to hang out, AZ"). Two
 * capitalised words, or one of the words buildings are named with, is the line
 * between the first and the other two.
 */
function addressNamesAPlace(segment: string): boolean {
  if (/\b(apartments?|apts?|lofts?|commons|village|towers?|residences?|suites?|place|park|courtyard|manor)\b/i.test(segment)) {
    return true
  }
  const caps = segment.split(/\s+/).filter(w => /^[A-Z][a-zA-Z'’&]+$/.test(w) || /^[A-Z]{2,}$/.test(w))
  return caps.length >= 2
}

/**
 * Is the whole title a name, or is it an advertisement?
 *
 * "The Palms on Scottsdale Apartments" is a complex. "Female Sublease at Union
 * Tempe (4B2B Furnished, Walk to ASU)" is a classified ad that happens to
 * contain one — and the "at" extractor has already taken the name out of it.
 * Reading the whole headline as a place name produces keys like
 * `union4b2bwalkto`: harmless to match against, impossible to explain on a
 * pin, and one lucky collision away from a wrong location.
 */
function titleReadsAsAName(title: string): boolean {
  if (/[(),:;!?/]|—|--/.test(title)) return false
  const words = title.trim().split(/\s+/)
  if (words.length === 0 || words.length > 5) return false
  return words.every(
    w => FILLER.has(w.toLowerCase()) || /^[A-Z][A-Za-z0-9'’&.]*$/.test(w) || /^[A-Z]{2,}$/.test(w),
  )
}

/**
 * Units that follow a number in a sentence, never in an address.
 *
 * "Tempe, AZ (6 minutes from ASU)" passed the old street-number test on the
 * strength of "6 minutes", and was then handed to a geocoder as if it were an
 * address. Every listing that describes its distance in the address box did
 * the same thing.
 */
const NOT_A_STREET_NUMBER = new Set([
  'minute', 'minutes', 'min', 'mins', 'mile', 'miles', 'mi', 'block', 'blocks',
  'bed', 'beds', 'bedroom', 'bedrooms', 'bath', 'baths', 'bathroom', 'bathrooms',
  'br', 'ba', 'bd', 'person', 'people', 'roommate', 'roommates',
  'day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years',
])

/**
 * Does this address begin with a house number on a named street?
 *
 * The one question that decides whether an address may be geocoded at all —
 * "Tempe, AZ" must never be, because the answer would be the middle of Tempe.
 * Parenthesised asides are stripped first: they are where landlords put the
 * walk time, and a walk time has a number in it.
 */
export function hasStreetNumber(address: string | null | undefined): boolean {
  const cleaned = (address ?? '').replace(/\([^)]*\)/g, ' ')
  const m = cleaned.match(/\b\d{1,6}\s+([A-Za-z][A-Za-z.'’-]*)/)
  if (!m) return false
  return !NOT_A_STREET_NUMBER.has(m[1].toLowerCase().replace(/\.$/, ''))
}

/**
 * Every complex name a listing might be naming, best first.
 *
 * Order is the whole point: the address field is what the landlord typed in
 * answer to "where is it", the title is what they advertised, and the
 * description is prose that may be talking about somewhere else entirely
 * ("20 minutes from Old Town Scottsdale"). A description candidate is still
 * worth having — it is how "take over my lease at Park Place Tempe" gets
 * located — but it is the last thing asked.
 */
export function complexCandidates(listing: {
  name: string
  address: string
  description?: string | null
}): ComplexCandidate[] {
  const out: ComplexCandidate[] = []
  const seen = new Set<string>()
  const push = (name: string, from: ComplexCandidate['from']) => {
    const key = complexKey(name)
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push({ name: name.replace(/\s+/g, ' ').trim(), from })
  }

  const address = listing.address ?? ''
  if (!hasStreetNumber(address)) {
    // Only the first segment: "Vela Apartments, Tempe, AZ" is one place and
    // two pieces of filing.
    const first = address.split(',')[0]?.trim() ?? ''
    if (first && addressNamesAPlace(first)) push(first, 'address')
  }

  for (const n of namedApartments(listing.name)) push(n, 'title')
  for (const n of afterAt(listing.name)) push(n, 'title')
  // A bare title that is itself a complex name: "The Palms on Scottsdale
  // Apartments", "Park Place", "The Commons at Tempe".
  if (titleReadsAsAName(listing.name)) push(listing.name, 'title')

  const description = listing.description ?? ''
  if (description) {
    for (const n of afterAt(description)) push(n, 'description')
    for (const n of namedApartments(description)) push(n, 'description')
  }

  return out
}

// ── The directory we already own ─────────────────────────────────────────────

export type ComplexEntry = {
  key: string
  /** The clearest spelling seen, for labelling a pin. */
  label: string
  lat: number
  lng: number
  /** Slugs of the located listings this coordinate came from. */
  from: string[]
}

export type ComplexDirectory = Map<string, ComplexEntry>

/**
 * Build a directory of complexes out of the listings that already have
 * coordinates.
 *
 * This is the source worth preferring over any geocoder: it is our own data,
 * it needs no network, and a complex with three located listings is one a
 * landlord has already confirmed three times. The coordinate is the mean of
 * those listings — units in one complex are tens of metres apart, so the mean
 * is the building, and it drifts less than picking whichever row sorted first.
 *
 * A listing located *from* a complex cannot then define that complex, or one
 * approximate answer becomes the authority for the next one — so a row whose
 * own `geo_precision` is 'approximate' is skipped. Everything else counts: a
 * street-addressed row, and equally a row whose address reads "Tempe, AZ" but
 * whose coordinates were set by hand. Most of the complexes we know are the
 * second kind, and refusing them left the directory four entries long.
 */
export function buildComplexDirectory(
  located: (GeoCandidateListing & { geo_precision?: string | null })[],
): ComplexDirectory {
  const acc = new Map<string, { label: string; lats: number[]; lngs: number[]; from: string[] }>()

  for (const row of located) {
    if (!isMappable(row)) continue
    if (row.geo_precision === 'approximate') continue
    for (const candidate of complexCandidates(row)) {
      // A located listing's own description naming some other complex is not
      // evidence about where *this* building is.
      if (candidate.from === 'description') continue
      const key = complexKey(candidate.name)
      if (!key) continue
      const entry = acc.get(key) ?? { label: candidate.name, lats: [], lngs: [], from: [] }
      entry.lats.push(Number(row.lat))
      entry.lngs.push(Number(row.lng))
      if (!entry.from.includes(row.slug)) entry.from.push(row.slug)
      // Prefer the spelling that names the complex and nothing else: the
      // shortest one seen.
      if (candidate.name.length < entry.label.length) entry.label = candidate.name
      acc.set(key, entry)
    }
  }

  const dir: ComplexDirectory = new Map()
  for (const [key, e] of acc) {
    const lat = e.lats.reduce((s, v) => s + v, 0) / e.lats.length
    const lng = e.lngs.reduce((s, v) => s + v, 0) / e.lngs.length
    // Two listings claiming the same complex name from opposite ends of the
    // valley means the name is a coincidence, not a building. Half a mile is
    // wider than any single complex and narrower than two neighbourhoods.
    const spread = Math.max(
      ...e.lats.map((_, i) => milesBetween({ lat, lng }, { lat: e.lats[i], lng: e.lngs[i] })),
    )
    if (spread > 0.5) continue
    dir.set(key, { key, label: e.label, lat, lng, from: e.from })
  }
  return dir
}

/** Look one listing's complex up in the directory. */
export function matchComplex(
  listing: { name: string; address: string; description?: string | null },
  directory: ComplexDirectory,
): { entry: ComplexEntry; candidate: ComplexCandidate } | null {
  for (const candidate of complexCandidates(listing)) {
    const entry = directory.get(complexKey(candidate.name))
    if (entry) return { entry, candidate }
  }
  return null
}

/**
 * The coordinate to draw a listing at, and what kind of answer it is.
 *
 * `null` means "we do not know", which the map says out loud rather than
 * hiding. A row that already has coordinates is returned as-is at the
 * precision the database recorded — this never second-guesses a stored pin.
 */
export function resolveListingGeo(
  listing: GeoCandidateListing & {
    geo_precision?: string | null
    geo_source?: string | null
    geo_label?: string | null
  },
  directory: ComplexDirectory,
): ResolvedGeo | null {
  if (isMappable(listing)) {
    const precision: GeoPrecision = listing.geo_precision === 'approximate' ? 'approximate' : 'exact'
    const source = (['address', 'complex', 'sibling', 'manual'] as const).find(
      s => s === listing.geo_source,
    )
    return {
      lat: Number(listing.lat),
      lng: Number(listing.lng),
      precision,
      source: source ?? (hasStreetNumber(listing.address) ? 'address' : 'manual'),
      label: precision === 'approximate' ? (listing.geo_label ?? null) : null,
    }
  }

  const hit = matchComplex(listing, directory)
  if (!hit) return null
  return {
    lat: hit.entry.lat,
    lng: hit.entry.lng,
    precision: 'approximate',
    source: 'sibling',
    label: hit.entry.label,
  }
}

/**
 * Resolve a whole result set in one pass, so the directory is built once.
 *
 * The directory comes from the listings being drawn, which is deliberate: the
 * browse map is always looking at the public feed, and a complex is only
 * useful as a reference if a renter can click the listing that defines it.
 */
export function resolveAll<T extends GeoCandidateListing>(listings: T[]): Map<string, ResolvedGeo> {
  const directory = buildComplexDirectory(listings)
  const out = new Map<string, ResolvedGeo>()
  for (const listing of listings) {
    const geo = resolveListingGeo(listing, directory)
    if (geo) out.set(listing.slug, geo)
  }
  return out
}

// ── Guards for a geocoded complex ────────────────────────────────────────────

/**
 * How far from ASU Tempe a student listing can plausibly be.
 *
 * Generous on purpose — we have listings in Mesa and west Phoenix — but it
 * still catches the failure that matters: a geocoder answering a complex name
 * with a town centroid or a same-named building in another state.
 */
export const MAX_MILES_FROM_ASU = 25

/**
 * Nominatim's answer types that are never a building.
 *
 * Asked for "The Commons at Tempe" with nothing matching, a geocoder happily
 * returns Tempe. That pin would be exactly the lie the street-number rule
 * exists to prevent, wearing a complex's name.
 */
const NOT_A_BUILDING = new Set([
  'city', 'town', 'village', 'municipality', 'suburb', 'neighbourhood', 'quarter',
  'state', 'county', 'country', 'postcode', 'administrative', 'region',
])

/**
 * Did the geocoder find a place with *this* name, or one whose name merely
 * starts with it?
 *
 * Asked for "The Commons" it answered "The Commons On Lemon" — a real student
 * building, confidently returned, and not necessarily the one the listing
 * means; Tempe has more than one Commons. A prefix is not a confirmation. The
 * comparison runs through `complexKey`, so "Vela Apartments" still agrees with
 * "Vela Apartments, 1101 …" — the punctuation and the noun do not matter, the
 * extra *word* does.
 */
export function geocodedNameAgrees(candidate: string, displayName: string | null | undefined): boolean {
  const matched = (displayName ?? '').split(',')[0]?.trim() ?? ''
  if (!matched) return false
  const want = complexKey(candidate)
  return !!want && complexKey(matched) === want
}

/**
 * Should a geocoder's answer for a complex name be accepted?
 *
 * Kept here, beside the matching, so the browse map and the backfill script
 * cannot disagree about what counts as located. Pass `candidate` — the name we
 * asked for — and the answer also has to agree with it by name.
 */
export function acceptGeocodedComplex(
  hit: {
    lat: number
    lng: number
    type?: string | null
    addresstype?: string | null
    category?: string | null
    display_name?: string | null
  },
  candidate?: string,
): { ok: true } | { ok: false; why: string } {
  if (!Number.isFinite(hit.lat) || !Number.isFinite(hit.lng)) {
    return { ok: false, why: 'no coordinate' }
  }
  for (const t of [hit.type, hit.addresstype]) {
    if (t && NOT_A_BUILDING.has(t)) return { ok: false, why: `matched a ${t}, not a building` }
  }
  if (hit.category === 'boundary') return { ok: false, why: 'matched an administrative boundary' }
  const miles = milesBetween({ lat: hit.lat, lng: hit.lng }, ASU_TEMPE)
  if (miles > MAX_MILES_FROM_ASU) {
    return { ok: false, why: `${miles.toFixed(1)} mi from ASU — wrong place with the right name` }
  }
  if (candidate && !geocodedNameAgrees(candidate, hit.display_name)) {
    return {
      ok: false,
      why: `answered "${(hit.display_name ?? '').split(',')[0]}", which is a different building`,
    }
  }
  return { ok: true }
}

/**
 * The answer shapes that mean "I found the street, not the address".
 *
 * Asked for "1 College Ave" Nominatim cannot find that house number, so it
 * answers with South College Avenue — a whole street, returned as a point
 * somewhere along it. Accepted as exact, that put The Commons at Tempe a mile
 * and a half from the building, on a pin indistinguishable from a verified
 * one. A street fallback has to be refused so the complex pass can try the
 * name instead.
 */
const STREET_FALLBACK = new Set([
  'road', 'street', 'residential', 'unclassified', 'service', 'track', 'path',
  'footway', 'pedestrian', 'living_street', 'motorway', 'trunk',
  'primary', 'secondary', 'tertiary',
])

/**
 * Should a geocoder's answer for a *street address* be accepted as exact?
 *
 * Shares the "not a building" list with the complex guard, and adds the street
 * fallback above. Anything this refuses falls through to the complex pass,
 * which may still know where the listing is.
 */
export function acceptGeocodedAddress(hit: {
  lat: number
  lng: number
  type?: string | null
  addresstype?: string | null
  category?: string | null
}): { ok: true } | { ok: false; why: string } {
  if (!Number.isFinite(hit.lat) || !Number.isFinite(hit.lng)) {
    return { ok: false, why: 'no coordinate' }
  }
  for (const t of [hit.addresstype, hit.type]) {
    if (t && STREET_FALLBACK.has(t)) {
      return { ok: false, why: `matched the street, not the address (${t})` }
    }
    if (t && NOT_A_BUILDING.has(t)) return { ok: false, why: `matched a ${t}, not an address` }
  }
  if (hit.category === 'highway') return { ok: false, why: 'matched a stretch of road' }
  if (hit.category === 'boundary') return { ok: false, why: 'matched an administrative boundary' }
  return { ok: true }
}

/**
 * Is a candidate name specific enough to hand to a geocoder at all?
 *
 * The directory can safely resolve a one-word name, because a match there
 * means one of our own located listings already carries it. A geocoder cannot:
 * asked for one word it will find *something*, and the guards above only
 * reject the obviously-wrong shapes, not the wrong building. So a geocoded
 * candidate must either be two words or carry its own noun.
 */
export function worthGeocoding(name: string): boolean {
  if (!complexKey(name)) return false
  const words = name.trim().split(/\s+/)
  if (words.length >= 2) return true
  return /\b(apartments?|apts?|lofts?|commons|village|towers?|residences?)\b/i.test(name)
}
