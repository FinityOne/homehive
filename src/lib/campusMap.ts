/**
 * What a student needs to see on a map of Tempe, besides the listings.
 *
 * A price pin on an empty grid answers nothing. "Is this walkable to campus?
 * Where do I buy groceries? Can I get there without a car? Is there a gym?"
 * are the questions that decide a lease, so the browse map carries the campus
 * boundary and a curated set of landmarks that answer them.
 *
 * ## Every coordinate here came out of OpenStreetMap, not out of a guess
 *
 * The first version of this list was seven hand-typed landmarks, and every one
 * of them was in the wrong place — "A Mountain" sat 2.5 miles south-west of
 * Hayden Butte in a residential block, and Trader Joe's was a mile north of
 * the real store. Nothing failed, so nothing caught it: a plausible coordinate
 * is indistinguishable from a correct one until someone who knows Tempe looks
 * at the map.
 *
 * So these are OSM's own coordinates — the campus multipolygon from the OSM
 * API (relation 3444656, simplified to 80 points) and the landmarks from OSM
 * by brand and by tag. They are baked in rather than fetched because this data
 * changes on the scale of years, and a map must not depend on a third-party
 * API at render time.
 *
 * Every landmark also records `osm`, the element its coordinate came from, and
 * all 42 have been re-checked by id against OSM: the worst disagreement among
 * the point features is 23m, and most are under 5m.
 *
 * **If you add a landmark, look its coordinate up — do not estimate one — and
 * record the OSM element you took it from.** `npm run verify:campus-map --
 * --online` looks every id up and fails on anything that has drifted or no
 * longer exists.
 *
 * That check used to search OSM by NAME instead, and it was unusable: it
 * reported 29 of 42 landmarks as wrong while their coordinates were right to
 * within metres, because OSM calls A Mountain "Hayden Butte", spells Fry's
 * "Food and Drug", and writes the streetcar stop as "9th Street/Mill Avenue".
 * It also went through Overpass, which cannot be relied on from here —
 * overpass-api.de permanently bans shared egress addresses and the mirrors
 * answer HTTP 200 with an HTML error page or a partial result set, which is
 * indistinguishable from two dozen bad pins. Identity beats name matching: ask
 * whether element W544632761 is still where we think it is.
 *
 * Attribution: OpenStreetMap contributors, ODbL — covered by the basemap
 * attribution (`TILE_ATTRIBUTION`) that every map already shows.
 */

import { milesBetween, type Geo } from './listingGeo'

// ─── CAMPUS ──────────────────────────────────────────────────────────────────

/**
 * The ASU Tempe campus boundary — the main outer ring of OSM relation 3444656.
 *
 * The relation is a multipolygon with six outer rings; the five small ones are
 * ASU-owned parcels scattered around Tempe, and drawing them would scatter
 * stray maroon slivers across a map whose whole job is to say "here is
 * campus". This is the main ring only, which is the campus a student means.
 */
export const ASU_CAMPUS_OUTLINE: [number, number][] = [
  [33.43049, -111.91652], [33.43130, -111.91593], [33.43226, -111.91465], [33.43245, -111.91476],
  [33.43275, -111.91354], [33.43298, -111.90981], [33.43189, -111.90948], [33.42942, -111.90924],
  [33.42932, -111.91104], [33.42944, -111.91268], [33.42736, -111.91269], [33.42736, -111.91320],
  [33.42666, -111.91319], [33.42759, -111.91753], [33.42378, -111.91749], [33.42377, -111.91968],
  [33.42278, -111.91970], [33.42280, -111.92009], [33.42211, -111.92009], [33.42218, -111.92281],
  [33.42379, -111.92281], [33.42379, -111.92654], [33.42275, -111.92661], [33.42087, -111.92650],
  [33.42047, -111.92421], [33.41994, -111.92422], [33.41911, -111.92528], [33.41829, -111.92434],
  [33.41788, -111.92452], [33.41788, -111.92654], [33.41494, -111.92650], [33.41492, -111.92747],
  [33.41383, -111.92746], [33.41364, -111.92755], [33.41358, -111.92691], [33.41295, -111.92690],
  [33.41297, -111.92647], [33.41238, -111.92646], [33.41237, -111.92424], [33.41183, -111.92424],
  [33.41183, -111.92367], [33.41142, -111.92359], [33.41142, -111.92424], [33.41112, -111.92424],
  [33.41111, -111.92435], [33.41021, -111.92435], [33.41022, -111.92609], [33.41110, -111.92612],
  [33.41109, -111.93065], [33.41392, -111.93072], [33.41393, -111.93059], [33.41411, -111.93059],
  [33.41409, -111.93483], [33.41483, -111.93481], [33.41481, -111.93695], [33.41491, -111.93764],
  [33.41528, -111.93855], [33.41611, -111.93942], [33.41722, -111.93977], [33.42180, -111.93981],
  [33.42184, -111.93486], [33.42434, -111.93483], [33.42434, -111.93392], [33.42474, -111.93392],
  [33.42474, -111.93405], [33.42524, -111.93384], [33.42556, -111.93472], [33.42578, -111.93497],
  [33.42994, -111.93497], [33.42941, -111.93426], [33.42933, -111.93396], [33.42915, -111.93216],
  [33.42867, -111.93049], [33.42851, -111.92942], [33.42874, -111.92781], [33.42863, -111.92485],
  [33.42919, -111.92261], [33.42914, -111.91731], [33.42956, -111.91719], [33.43049, -111.91652],
]

/**
 * Where the "ASU Tempe campus" label sits.
 *
 * Not the ring's centroid, which is 33.42251,-111.92731: the boundary reaches
 * east to take in the research park, and that long thin arm drags the centroid
 * out past the edge of the campus anyone recognises, where the label reads as
 * belonging to the blocks next door. This is the middle of the academic core
 * instead — still inside the ring, which `npm run verify:campus-map` checks.
 */
export const ASU_CAMPUS_LABEL_AT: Geo = { lat: 33.41934, lng: -111.9331 }

// ─── LANDMARKS ───────────────────────────────────────────────────────────────

export type LandmarkCategoryId =
  | 'campus'
  | 'transit'
  | 'food'
  | 'groceries'
  | 'pharmacy'
  | 'gyms'
  | 'outdoors'

/** An OpenStreetMap element reference: `N`ode, `W`ay or `R`elation, plus id. */
export type OsmRef = `N${number}` | `W${number}` | `R${number}`

/**
 * Default slack between our pin and OSM's own point for the same element.
 *
 * Loose on purpose: a large store's building centroid and its entrance node
 * differ by more than a street width. This exists to catch a pin in the wrong
 * part of town, not to chase a few metres.
 */
export const DEFAULT_OSM_TOLERANCE_M = 150

export type Landmark = {
  /** Shown in the tooltip and, once zoomed in, beside the glyph. */
  name: string
  /** Disambiguates the branches of a chain: "Mill Ave", "Apache Blvd". */
  where?: string
  category: LandmarkCategoryId
  lat: number
  lng: number
  /**
   * The OpenStreetMap element this coordinate came from.
   *
   * This is what makes the coordinate auditable by someone who was not here.
   * `npm run verify:campus-map -- --online` looks every one of these up BY ID,
   * so the check is a question about identity and cannot be fooled the way the
   * old name-matching one could: that version failed "A Mountain" (OSM calls
   * the hill "Hayden Butte") and both "Fry's Food & Drug" (OSM spells it
   * "and") while their coordinates were correct to within four metres, and a
   * half-answered query was indistinguishable from two dozen wrong pins.
   */
  osm: OsmRef
  /**
   * How far this pin may sit from OSM's point for `osm`, in metres.
   *
   * Defaults to `DEFAULT_OSM_TOLERANCE_M`. Only an area feature needs more:
   * OSM reports one representative point per polygon, and for something the
   * size of a lake that point can be a kilometre from the spot worth
   * labelling.
   */
  osmToleranceM?: number
}

export type LandmarkCategory = {
  id: LandmarkCategoryId
  /** The filter chip's text. */
  label: string
  /**
   * Glyph colour. Every one of these clears 4.5:1 on white, because the glyph
   * sits in a white disc — the home palette's gold is 1.6:1 on cream and would
   * vanish here, which is why the outdoors category uses a darkened gold
   * rather than the brand's.
   */
  color: string
  /** An `<svg viewBox="0 0 16 16">` path, stroked unless `filled`. */
  icon: string
  /** A pharmacy cross and a mountain read better solid than outlined. */
  filled?: boolean
  /** Chips start on unless the category is noise until it is asked for. */
  defaultOn: boolean
}

export const LANDMARK_CATEGORIES: LandmarkCategory[] = [
  {
    id: 'campus',
    label: 'Campus',
    color: '#8C1D40',
    icon: 'M2.2 6L8 3.2L13.8 6L8 8.8L2.2 6z M5 7.4v3.1c0 .9 1.3 1.6 3 1.6s3-.7 3-1.6V7.4',
    defaultOn: true,
  },
  {
    id: 'transit',
    label: 'Light rail',
    color: '#2A5FA8',
    icon:
      'M4.8 2.6h6.4a1.6 1.6 0 011.6 1.6v4.6a1.6 1.6 0 01-1.6 1.6H4.8a1.6 1.6 0 01-1.6-1.6V4.2' +
      'a1.6 1.6 0 011.6-1.6z M3.3 6.2h9.4 M5.6 13.4l1.5-3 M10.4 13.4l-1.5-3',
    defaultOn: true,
  },
  {
    id: 'food',
    label: 'Food',
    color: '#A8521B',
    icon: 'M4.2 2.6v3.2a1.5 1.5 0 003 0V2.6 M5.7 7.3v6.1 M11 13.4V8.9 M11 8.9a2.2 2.2 0 100-4.4 2.2 2.2 0 000 4.4z',
    defaultOn: true,
  },
  {
    id: 'groceries',
    label: 'Groceries',
    color: '#2C6A4E',
    icon:
      'M2.3 3.2h1.9l1.9 6.6h6.2l1.4-4.7H5.6 M6.6 12.6a.95.95 0 100-1.9.95.95 0 000 1.9z ' +
      'M11.9 12.6a.95.95 0 100-1.9.95.95 0 000 1.9z',
    defaultOn: true,
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy',
    color: '#7B4397',
    icon: 'M6.4 2.6h3.2v3.8h3.8v3.2H9.6v3.8H6.4V9.6H2.6V6.4h3.8z',
    filled: true,
    defaultOn: false,
  },
  {
    id: 'gyms',
    label: 'Gyms',
    color: '#4A3D3B',
    icon: 'M3 5.4v5.2 M5.2 3.9v8.2 M10.8 3.9v8.2 M13 5.4v5.2 M5.2 8h5.6',
    defaultOn: true,
  },
  {
    id: 'outdoors',
    label: 'Outdoors',
    color: '#6E5A12',
    icon: 'M1.6 12.6l4.6-7.2 2.6 4.1 1.7-2.4 4 5.5z',
    filled: true,
    defaultOn: true,
  },
]

/**
 * The landmarks themselves — curated, not exhaustive.
 *
 * OSM knows about a dozen boutique fitness studios and both directions of
 * every streetcar platform within a mile of Mill Ave; drawing all of them
 * buries the listings, which are the point of the page. The test for inclusion
 * is whether a student weighing two addresses would care: the chains they
 * actually shop at, the rail stops that get them to class, gyms with a
 * membership worth having, and the places Tempe is known for. One-room
 * studios, duplicate OSM nodes for a single storefront, and the per-direction
 * pairs of one platform are all collapsed or left out on purpose.
 */
export const STUDENT_LANDMARKS: Landmark[] = [
  // Campus anchors. The boundary says where campus is; these say what is in it.
  { name: 'Sun Devil Fitness Complex', where: 'Campus gym', osm: 'W552634953', category: 'campus', lat: 33.41539, lng: -111.93128 },
  { name: 'Memorial Union', osm: 'W28822637', category: 'campus', lat: 33.4177, lng: -111.93436 },
  { name: 'Hayden Library', osm: 'W28822655', category: 'campus', lat: 33.41902, lng: -111.93458 },
  { name: 'Mountain America Stadium', osm: 'R7312612', category: 'campus', lat: 33.4264, lng: -111.93259 },
  { name: 'Desert Financial Arena', osm: 'W28753079', category: 'campus', lat: 33.42451, lng: -111.93101 },

  // Light rail and streetcar. One entry per platform, not per direction.
  { name: 'Mill Ave / 3rd St', where: 'Light rail', osm: 'N2671972511', category: 'transit', lat: 33.42751, lng: -111.94071 },
  { name: 'Veterans Way / College Ave', where: 'Light rail', osm: 'N2671972515', category: 'transit', lat: 33.42613, lng: -111.93595 },
  { name: 'University Dr / Rural Rd', where: 'Light rail', osm: 'N2671959114', category: 'transit', lat: 33.42077, lng: -111.92691 },
  { name: 'College Ave / Apache Blvd', where: 'Light rail', osm: 'N8340550818', category: 'transit', lat: 33.41466, lng: -111.9352 },
  { name: 'Paseo Del Saber / Apache Blvd', where: 'Light rail', osm: 'N8340550819', category: 'transit', lat: 33.41478, lng: -111.92948 },
  { name: 'Rural Rd / Apache Blvd', where: 'Light rail', osm: 'N8340550822', category: 'transit', lat: 33.4148, lng: -111.92533 },
  { name: 'Dorsey / Apache Blvd', where: 'Light rail', osm: 'N1501649430', category: 'transit', lat: 33.41477, lng: -111.91697 },
  { name: 'McClintock / Apache Blvd', where: 'Light rail', osm: 'N1501649435', category: 'transit', lat: 33.41473, lng: -111.90815 },
  { name: 'Smith-Martin / Apache Blvd', where: 'Light rail', osm: 'N1501649436', category: 'transit', lat: 33.41479, lng: -111.90085 },
  { name: 'Marina Heights / Rio Salado', where: 'Streetcar', osm: 'N8340550860', category: 'transit', lat: 33.42933, lng: -111.93255 },
  { name: '9th St / Mill Ave', where: 'Streetcar', osm: 'N6768506997', category: 'transit', lat: 33.42103, lng: -111.93992 },
  { name: 'Hayden Ferry / Rio Salado', where: 'Streetcar', osm: 'N8353715641', category: 'transit', lat: 33.43014, lng: -111.93821 },

  // Food.
  { name: 'Chipotle', where: 'Mill Ave', osm: 'W1324920183', category: 'food', lat: 33.41799, lng: -111.94042 },
  { name: 'Chipotle', where: 'Tempe Marketplace', osm: 'N8113265972', category: 'food', lat: 33.43333, lng: -111.90185 },
  { name: 'Taco Bell Cantina', where: 'Mill Ave', osm: 'N9669616461', category: 'food', lat: 33.42595, lng: -111.93981 },
  { name: 'Taco Bell', where: 'Apache Blvd', osm: 'W593220655', category: 'food', lat: 33.41503, lng: -111.92582 },
  { name: 'Taco Bell', where: 'W University Dr', osm: 'W1078715143', category: 'food', lat: 33.42214, lng: -111.96004 },

  // Groceries, and the shopping students actually travel for.
  { name: "Trader Joe's", where: 'E University Dr', osm: 'N5695685931', category: 'groceries', lat: 33.42249, lng: -111.92475 },
  { name: 'Safeway', where: 'Apache Blvd', osm: 'W1277685824', category: 'groceries', lat: 33.40901, lng: -111.92515 },
  { name: 'Target', where: 'Rio Salado Pkwy', osm: 'W779360189', category: 'groceries', lat: 33.42994, lng: -111.9058 },
  { name: 'Tempe Marketplace', osm: 'W199291278', category: 'groceries', lat: 33.43215, lng: -111.90408 },
  { name: "Fry's Food & Drug", where: 'Rural & Southern', osm: 'W544632761', category: 'groceries', lat: 33.394, lng: -111.92445 },
  { name: "Fry's Food & Drug", where: 'Mill & Southern', osm: 'W937361726', category: 'groceries', lat: 33.39383, lng: -111.94138 },
  { name: 'Walmart Supercenter', where: 'E Southern Ave', osm: 'W223741836', category: 'groceries', lat: 33.3939, lng: -111.92791 },
  { name: 'Sprouts Farmers Market', where: 'E Southern Ave', osm: 'W935169151', category: 'groceries', lat: 33.39434, lng: -111.91135 },

  // Pharmacy.
  { name: 'CVS Pharmacy', where: 'Apache Blvd', osm: 'W594121607', category: 'pharmacy', lat: 33.41439, lng: -111.92589 },
  { name: 'CVS Pharmacy', where: 'Mill Ave', osm: 'W483744071', category: 'pharmacy', lat: 33.42157, lng: -111.94035 },
  { name: 'CVS Pharmacy', where: 'Rio Salado Pkwy', osm: 'N4514290328', category: 'pharmacy', lat: 33.43022, lng: -111.90644 },
  { name: 'CVS Pharmacy', where: 'E Broadway Rd', osm: 'N10237518275', category: 'pharmacy', lat: 33.40816, lng: -111.91003 },
  { name: 'Walgreens', where: 'S Mill Ave', osm: 'W489817456', category: 'pharmacy', lat: 33.40681, lng: -111.94044 },
  { name: 'Walgreens', where: 'E Southern Ave', osm: 'N8421651752', category: 'pharmacy', lat: 33.39232, lng: -111.90999 },

  // Gyms off campus. Chains with a membership, not one-room studios.
  { name: 'Planet Fitness', where: 'S McClintock Dr', osm: 'W935169145', category: 'gyms', lat: 33.39598, lng: -111.91038 },
  { name: 'LA Fitness', where: 'E Southern Ave', osm: 'W937361716', category: 'gyms', lat: 33.39144, lng: -111.93793 },
  { name: 'CorePower Yoga', where: 'Mill Ave', osm: 'N6202628205', category: 'gyms', lat: 33.41886, lng: -111.94026 },

  // What Tempe is known for.
  { name: 'A Mountain', where: 'Hayden Butte', osm: 'N359252381', category: 'outdoors', lat: 33.42827, lng: -111.93582 },
  { name: 'Tempe Town Lake', osm: 'W28751896', osmToleranceM: 1500, category: 'outdoors', lat: 33.43343, lng: -111.92987 },
  { name: 'Tempe Beach Park', osm: 'W28752371', category: 'outdoors', lat: 33.43091, lng: -111.94191 },
]

/** A category by id, so rendering a landmark does not re-scan the list. */
export const CATEGORY_BY_ID: Record<LandmarkCategoryId, LandmarkCategory> =
  Object.fromEntries(LANDMARK_CATEGORIES.map(c => [c.id, c])) as Record<
    LandmarkCategoryId,
    LandmarkCategory
  >

/** The chips that start switched on. */
export function defaultActiveCategories(): LandmarkCategoryId[] {
  return LANDMARK_CATEGORIES.filter(c => c.defaultOn).map(c => c.id)
}

/**
 * How many landmarks each category contributes, for the chip's count.
 *
 * A chip that turns nothing on is worse than no chip at all, and this list is
 * edited by hand, so the count is derived rather than written down beside the
 * label where it would quietly go stale.
 */
export function landmarkCountsByCategory(): Record<LandmarkCategoryId, number> {
  const counts = Object.fromEntries(LANDMARK_CATEGORIES.map(c => [c.id, 0])) as Record<
    LandmarkCategoryId,
    number
  >
  for (const lm of STUDENT_LANDMARKS) counts[lm.category] += 1
  return counts
}

/**
 * The glyph for a category, as an `<svg>` string for an injected map marker.
 *
 * Markers are built as HTML strings for Leaflet's `divIcon`, so they are
 * outside React and outside the stylesheet — no CSS variable resolves in here
 * and no component can be rendered. Hence one function that owns the glyph
 * markup, instead of the same inline SVG pasted at each call site.
 */
export function categoryGlyph(category: LandmarkCategory, size = 13): string {
  const paint = category.filled
    ? `fill="${category.color}" stroke="none"`
    : `fill="none" stroke="${category.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"`
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">` +
    `<path d="${category.icon}" ${paint}/></svg>`
  )
}

// ─── "WHAT IS NEAR THIS ONE HOME?" ───────────────────────────────────────────
// The browse map asks which of these listings is well placed. A listing page
// asks the opposite question about a single address, so it wants the list
// sorted by distance from that address and cut short, not all of Tempe.

export type NearbyLandmark = Landmark & {
  /** Straight-line miles from the home. Never presented as a walk. */
  miles: number
}

/**
 * The landmarks within `radius` of a point, nearest first.
 *
 * `limit` is a drawing decision, not a data one: past a dozen or so discs on a
 * map the size of a listing page's, they start sitting on each other and on
 * the home itself. Campus is exempt from neither — the campus category is
 * ordinary here, because the boundary is drawn separately and says far more
 * than a disc on the Memorial Union would.
 */
export function landmarksNear(
  origin: Geo,
  radius = 1,
  limit = 14,
  categories?: Iterable<LandmarkCategoryId>,
): NearbyLandmark[] {
  const allowed = categories ? new Set(categories) : null
  return STUDENT_LANDMARKS.filter(lm => !allowed || allowed.has(lm.category))
    .map(lm => ({ ...lm, miles: milesBetween(origin, { lat: lm.lat, lng: lm.lng }) }))
    .filter(lm => lm.miles <= radius)
    .sort((a, b) => a.miles - b.miles)
    .slice(0, limit)
}

/**
 * The closest landmark of each category, however far away it is.
 *
 * This is the summary a renter actually reads — "nearest grocery, nearest rail
 * stop" — so unlike `landmarksNear` it does not cut off at a radius: "the
 * closest pharmacy is 2.1 miles" is a real and useful answer about a place,
 * and silence would read as "there isn't one". Categories with nothing in
 * range at all are simply absent.
 */
export function nearestPerCategory(origin: Geo): NearbyLandmark[] {
  const best = new Map<LandmarkCategoryId, NearbyLandmark>()
  for (const lm of STUDENT_LANDMARKS) {
    const miles = milesBetween(origin, { lat: lm.lat, lng: lm.lng })
    const current = best.get(lm.category)
    if (!current || miles < current.miles) best.set(lm.category, { ...lm, miles })
  }
  // Ordered by the category list, not by distance: a row whose order shifts
  // from listing to listing is a row nobody learns to read.
  return LANDMARK_CATEGORIES.map(c => best.get(c.id)).filter(
    (lm): lm is NearbyLandmark => !!lm,
  )
}

/**
 * A distance as a renter should read it.
 *
 * Under a tenth of a mile the decimal is noise ("0.08 mi" means "across the
 * street"), and over it one decimal place is all a straight line can honestly
 * support. There is deliberately no walking time anywhere near this: minutes
 * imply a route, and the only distance this file knows is a line drawn over
 * the top of whatever is in the way.
 */
export function formatMiles(miles: number): string {
  if (miles < 0.1) return 'under 0.1 mi'
  return `${miles.toFixed(1)} mi`
}
