/**
 * WHERE HOMEHIVE OPERATES — the one list, and the one judgement on an address.
 *
 * HomeHive is a single-market product: the East Valley around ASU's Tempe
 * campus. Every public surface already says so (the home page, the schema's
 * `areaServed`, every article in the Journal), but until this file existed the
 * *intake* said nothing — the new-listing wizard and the public form both took
 * a free-text address and published whatever was typed, so a house in Buckeye
 * could go live on a page headed "near ASU" and show up on a map 40 miles from
 * the campus it was being sold against.
 *
 * So the service area is now a gate, not a hope, and this module is the only
 * place that holds it:
 *
 *   • `SERVICE_CITIES` is the list. Three cities, in the order a student
 *     thinks about them (campus first, then the two it spills into).
 *   • `serviceCityOf` reads a free-text location and says which of them it is.
 *   • `serviceAreaError` is the single judgement every intake surface asks, so
 *     the wizard, the public form and the API route can never disagree about
 *     what is lettable.
 *
 * ── WHY THE CITY LIVES INSIDE THE ADDRESS STRING ─────────────────────────────
 * `properties.address` is one free-text line and always has been — "110 W Del
 * Rio Dr, Tempe, AZ 85282". There is no `city` column to check, and adding one
 * would leave two sources of truth for the same fact on 100% of existing rows.
 * So the city is *written into* the line (`composeAddress`) and *read back out*
 * of it (`serviceCityOf`), which means every address already in the database
 * answers the question correctly without a backfill.
 *
 * ── WHY THERE IS A BLOCKED LIST AS WELL ──────────────────────────────────────
 * "Not one of the three" is enough to refuse, but it is not enough to explain.
 * A landlord who types a Chandler address and is told "add the city" will add
 * the city and be refused again. `OUTSIDE_CITIES` exists only so the message
 * can name what was wrong — it is never the test for whether something is
 * allowed. The test is always and only membership of `SERVICE_CITIES`.
 */

export const SERVICE_CITIES = ['Tempe', 'Mesa', 'Scottsdale'] as const

export type ServiceCity = (typeof SERVICE_CITIES)[number]

/** "Tempe, Mesa and Scottsdale" — for prose. */
export const SERVICE_AREA_LABEL = 'Tempe, Mesa and Scottsdale'

/** "Tempe · Mesa · Scottsdale" — for chrome that cannot hold a sentence. */
export const SERVICE_AREA_SHORT = SERVICE_CITIES.join(' · ')

/** The state every one of them is in. Not a question we ask anybody. */
export const SERVICE_STATE = 'AZ'

/**
 * Valley cities we do NOT serve, purely so a refusal can name the city it is
 * refusing. Adding one here allows nothing and blocks nothing; the allow list
 * above is the whole of the rule.
 */
const OUTSIDE_CITIES = [
  'Phoenix', 'Chandler', 'Gilbert', 'Glendale', 'Peoria', 'Surprise',
  'Avondale', 'Goodyear', 'Buckeye', 'Queen Creek', 'Apache Junction',
  'Fountain Hills', 'Paradise Valley', 'Cave Creek', 'Carefree', 'Tolleson',
  'El Mirage', 'Litchfield Park', 'Sun City', 'Maricopa', 'Casa Grande',
  'Flagstaff', 'Tucson', 'Prescott', 'Yuma', 'Sedona', 'Payson', 'Kingman',
] as const

/**
 * Where a city is named in a free-text line — the position of its LAST
 * mention, or -1.
 *
 * Word-bounded on purpose: a substring match finds "Tempe" in the middle of
 * "Tempeh" and "Mesa" inside "Mesakit", and a false positive is the failure
 * that lets an out-of-area listing through the gate. Multi-word names ("Queen
 * Creek") match with their internal whitespace made flexible, because people
 * type one space, two, or a newline.
 *
 * The position is returned rather than a boolean because word boundaries alone
 * do not settle "1234 Mesa Verde St, Phoenix, AZ" — both cities are named, as
 * whole words, and only their order says which one the place is in.
 */
function cityAt(text: string, city: string): number {
  const pattern = city.split(/\s+/).map(escapeRe).join('\\s+')
  const re = new RegExp(`(^|[^A-Za-z])${pattern}([^A-Za-z]|$)`, 'gi')
  let last = -1
  for (const m of text.matchAll(re)) last = m.index ?? last
  return last
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Which service city this location names, or null.
 *
 * Returned in the canonical casing from `SERVICE_CITIES`, so a listing typed
 * "tempe az" and one typed "TEMPE" are the same city everywhere downstream.
 */
export function serviceCityOf(location: string | null | undefined): ServiceCity | null {
  const text = (location || '').trim()
  if (!text) return null

  // The LAST city named wins, which is the only reading that survives a street
  // named after a city: "1234 Mesa Verde St, Phoenix, AZ" is a Phoenix address
  // and a first-match search calls it Mesa. An address line puts the city at
  // the end, before the state and the ZIP, so position is the tiebreak — and
  // it is the one that errs towards refusing, since a line naming a city we do
  // not serve, last, is now out of area rather than in it.
  let best: { city: ServiceCity; at: number } | null = null
  for (const city of SERVICE_CITIES) {
    const at = cityAt(text, city)
    if (at >= 0 && (!best || at > best.at)) best = { city, at }
  }
  if (!best) return null

  for (const other of OUTSIDE_CITIES) {
    if (cityAt(text, other) > best.at) return null
  }
  return best.city
}

/** True when this location is inside the service area. */
export function isInServiceArea(location: string | null | undefined): boolean {
  return serviceCityOf(location) !== null
}

/**
 * The city this location names that we do not serve, or null. Its last
 * mention, for the same reason `serviceCityOf` reads the last one.
 *
 * Only consulted for the wording of a refusal — never to decide one. A line
 * naming both ("… Tempe, AZ, near Phoenix") is settled by `serviceCityOf`,
 * which reads whichever came last, and this is not asked in that case.
 */
export function outsideCityOf(location: string | null | undefined): string | null {
  const text = (location || '').trim()
  if (!text) return null

  let best: { city: string; at: number } | null = null
  for (const city of OUTSIDE_CITIES) {
    const at = cityAt(text, city)
    if (at >= 0 && (!best || at > best.at)) best = { city, at }
  }
  return best?.city ?? null
}

/**
 * The one judgement. `null` means this address may be published.
 *
 * Three outcomes, and the difference between the last two is the entire reason
 * this returns a message rather than a boolean:
 *
 *   • blank            → somebody else's error to report (the "enter an
 *                        address" check), so this stays quiet.
 *   • names a city we
 *     do not serve     → say which one, and say what we do serve.
 *   • names no city    → ask for the city, and list the three. Most often this
 *                        is a Tempe address with the city left off, so the
 *                        message must read as "finish the line", not "you are
 *                        in the wrong place".
 */
export function serviceAreaError(location: string | null | undefined): string | null {
  const text = (location || '').trim()
  if (!text) return null
  if (serviceCityOf(text)) return null

  const outside = outsideCityOf(text)
  if (outside) {
    return `HomeHive only lists homes in ${SERVICE_AREA_LABEL} — ${outside} is outside the service area.`
  }
  return `Add the city. HomeHive only lists homes in ${SERVICE_AREA_LABEL}.`
}

/**
 * Build the stored address line from a street and a chosen city.
 *
 * Idempotent in the way that matters: if the street line already names the
 * chosen city (because it was pasted complete, or because this ran over it
 * once already), the city is not appended a second time — "110 W Del Rio Dr,
 * Tempe, AZ 85282" must not become "…85282, Tempe, AZ".
 */
export function composeAddress(street: string, city: ServiceCity | null): string {
  const line = (street || '').trim().replace(/[,\s]+$/, '')
  if (!city) return line
  if (serviceCityOf(line) === city) return line
  return line ? `${line}, ${city}, ${SERVICE_STATE}` : `${city}, ${SERVICE_STATE}`
}

/**
 * The street part of a stored address — everything before the city.
 *
 * The inverse of `composeAddress`, for an edit form that has to show the city
 * in its picker and the street in its input. Returns the whole line unchanged
 * when no service city is named, so nothing is ever silently thrown away.
 */
export function streetPartOf(address: string | null | undefined): string {
  const line = (address || '').trim()
  const city = serviceCityOf(line)
  if (!city) return line

  const head = new RegExp(`\\s*,?\\s*${city}\\s*,?\\s*(${SERVICE_STATE}|Arizona)?\\s*\\d{0,5}\\s*$`, 'i')
  const cut = line.replace(head, '').replace(/[,\s]+$/, '')
  // A line that is *only* the city ("Tempe, AZ") has no street part, and
  // returning the city as one would put "Tempe" in the street box.
  return cut
}
