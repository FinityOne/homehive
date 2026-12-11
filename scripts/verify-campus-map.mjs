// Guards the browse map's geography — the one kind of mistake in this app that
// looks completely fine in code review and in the browser.
//
//   npm run verify:campus-map            # structure, offline
//   npm run verify:campus-map -- --online # also re-check every point against OSM
//
// The list this guards replaced seven hand-typed landmarks of which every one
// was in the wrong place: "A Mountain" was 2.5 miles from Hayden Butte, and
// nothing failed, because a wrong coordinate renders exactly as well as a right
// one. Only someone who knows Tempe, or a check like this, can tell.
//
// The offline half always runs and is what CI gates on. The `--online` half
// asks OpenStreetMap whether each landmark is still a real place at that point;
// it is deliberately opt-in, because a network blip must not fail a build and
// an unattended job must not hammer a volunteer API.

import {
  ASU_CAMPUS_LABEL_AT,
  ASU_CAMPUS_OUTLINE,
  CATEGORY_BY_ID,
  LANDMARK_CATEGORIES,
  STUDENT_LANDMARKS,
  categoryGlyph,
  defaultActiveCategories,
  landmarkCountsByCategory,
} from '../src/lib/campusMap.ts'
import { ASU_TEMPE, isMappable, milesBetween } from '../src/lib/listingGeo.ts'

let failures = 0
function check(name, fn) {
  try {
    fn()
    console.log(`  ✓ ${name}`)
  } catch (err) {
    failures++
    console.log(`  ✗ ${name}\n      ${err.message}`)
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

/** Tempe, generously bounded. Anything outside this is a typo, not a landmark. */
const TEMPE = { minLat: 33.3, maxLat: 33.5, minLng: -112.05, maxLng: -111.85 }

console.log('\nCampus outline\n')

check('the outline is a closed ring with enough points to be a boundary', () => {
  const ring = ASU_CAMPUS_OUTLINE
  assert(ring.length >= 40, `only ${ring.length} points — this is a box, not a campus`)
  const [first] = ring
  const last = ring[ring.length - 1]
  assert(
    first[0] === last[0] && first[1] === last[1],
    'the ring does not close: Leaflet will draw it closed anyway, which hides the gap',
  )
})

check('every outline point is in Tempe', () => {
  for (const [lat, lng] of ASU_CAMPUS_OUTLINE) {
    assert(
      lat > TEMPE.minLat && lat < TEMPE.maxLat && lng > TEMPE.minLng && lng < TEMPE.maxLng,
      `outline point ${lat},${lng} is outside Tempe`,
    )
  }
})

check('the outline surrounds ASU, at about the size of the Tempe campus', () => {
  const lats = ASU_CAMPUS_OUTLINE.map(p => p[0])
  const lngs = ASU_CAMPUS_OUTLINE.map(p => p[1])
  const n = Math.max(...lats)
  const s = Math.min(...lats)
  const e = Math.max(...lngs)
  const w = Math.min(...lngs)
  assert(
    ASU_TEMPE.lat > s && ASU_TEMPE.lat < n && ASU_TEMPE.lng > w && ASU_TEMPE.lng < e,
    'the campus reference point is not inside the campus outline',
  )
  // The Tempe campus is roughly 1.5 x 1.8 miles. A ring an order of magnitude
  // off is a ring stitched out of the wrong OSM members.
  const tall = milesBetween({ lat: s, lng: w }, { lat: n, lng: w })
  const wide = milesBetween({ lat: s, lng: w }, { lat: s, lng: e })
  assert(tall > 0.8 && tall < 3, `outline is ${tall.toFixed(2)} miles tall`)
  assert(wide > 0.8 && wide < 3, `outline is ${wide.toFixed(2)} miles wide`)
})

check('the campus label sits inside the outline', () => {
  assert(
    pointInRing([ASU_CAMPUS_LABEL_AT.lat, ASU_CAMPUS_LABEL_AT.lng], ASU_CAMPUS_OUTLINE),
    'the "ASU Tempe campus" label is outside the boundary it labels',
  )
})

console.log('\nLandmarks\n')

check('every landmark is mappable, named and in Tempe', () => {
  for (const lm of STUDENT_LANDMARKS) {
    const where = `${lm.name}${lm.where ? ` (${lm.where})` : ''}`
    assert(!!lm.name?.trim(), `a landmark at ${lm.lat},${lm.lng} has no name`)
    // `lat`/`lng` of 0 is the trap this shares with listings: 0,0 is a real
    // point in the Atlantic, so a missing coordinate pins to Null Island.
    assert(isMappable(lm), `${where} has no usable coordinate`)
    assert(
      lm.lat > TEMPE.minLat && lm.lat < TEMPE.maxLat,
      `${where} is at latitude ${lm.lat}, nowhere near Tempe`,
    )
    assert(
      lm.lng > TEMPE.minLng && lm.lng < TEMPE.maxLng,
      `${where} is at longitude ${lm.lng}, nowhere near Tempe`,
    )
  }
})

check('every landmark belongs to a category that exists', () => {
  for (const lm of STUDENT_LANDMARKS) {
    assert(!!CATEGORY_BY_ID[lm.category], `${lm.name} is in unknown category "${lm.category}"`)
  }
})

check('no landmark is far enough away to be useless to a student', () => {
  for (const lm of STUDENT_LANDMARKS) {
    const d = milesBetween(ASU_TEMPE, { lat: lm.lat, lng: lm.lng })
    assert(
      d <= 3,
      `${lm.name}${lm.where ? ` (${lm.where})` : ''} is ${d.toFixed(1)} miles from campus — ` +
        'past about 3 miles it is a pin a student scrolls past, not a reason to take a lease',
    )
  }
})

check('two landmarks never sit on the same spot', () => {
  // OSM maps one storefront as several nodes (a pharmacy node and a chemist
  // way at the same CVS), and one rail platform as a stop per direction.
  // Pasting those in gives two discs drawn on top of each other.
  for (let i = 0; i < STUDENT_LANDMARKS.length; i++) {
    for (let j = i + 1; j < STUDENT_LANDMARKS.length; j++) {
      const a = STUDENT_LANDMARKS[i]
      const b = STUDENT_LANDMARKS[j]
      const feet = milesBetween({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) * 5280
      assert(
        feet > 120,
        `${a.name} (${a.where ?? '—'}) and ${b.name} (${b.where ?? '—'}) are ${Math.round(feet)}ft ` +
          'apart — one place mapped twice, or a duplicate OSM node',
      )
    }
  }
})

check('branches of the same chain say which branch they are', () => {
  const byName = new Map()
  for (const lm of STUDENT_LANDMARKS) {
    byName.set(lm.name, (byName.get(lm.name) ?? 0) + 1)
  }
  for (const [name, count] of byName) {
    if (count < 2) continue
    const missing = STUDENT_LANDMARKS.filter(lm => lm.name === name && !lm.where?.trim())
    assert(
      missing.length === 0,
      `${count} landmarks are called "${name}" and ${missing.length} of them have no ` +
        '`where` — the tooltip cannot tell them apart',
    )
  }
})

console.log('\nCategories and chips\n')

check('category ids are unique', () => {
  const ids = LANDMARK_CATEGORIES.map(c => c.id)
  assert(new Set(ids).size === ids.length, 'two categories share an id')
})

check('no chip is empty', () => {
  const counts = landmarkCountsByCategory()
  for (const category of LANDMARK_CATEGORIES) {
    assert(
      counts[category.id] > 0,
      `the "${category.label}" chip turns on nothing — it is a control that does nothing`,
    )
  }
})

check('the counts add up to the whole list', () => {
  const counts = landmarkCountsByCategory()
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  assert(
    total === STUDENT_LANDMARKS.length,
    `chips account for ${total} landmarks but there are ${STUDENT_LANDMARKS.length}`,
  )
})

check('the map opens with something on it', () => {
  const on = defaultActiveCategories()
  assert(on.length > 0, 'every category is off by default, so the map opens bare')
  const counts = landmarkCountsByCategory()
  const shown = on.reduce((sum, id) => sum + counts[id], 0)
  assert(shown >= 10, `only ${shown} landmarks show by default`)
  // Every category at once, at the zoom the map opens at, is the clutter this
  // design exists to avoid. Something has to be opt-in.
  assert(
    on.length < LANDMARK_CATEGORIES.length,
    'every category is on by default — nothing is held back for the student to ask for',
  )
})

check('every glyph is a real, dark-enough icon', () => {
  for (const category of LANDMARK_CATEGORIES) {
    const svg = categoryGlyph(category)
    assert(svg.startsWith('<svg') && svg.includes(category.icon), `${category.id} glyph is empty`)
    assert(
      /^M[\d.]/.test(category.icon.trim()),
      `${category.id}'s icon path does not start with a move command`,
    )
    assert(
      category.filled
        ? svg.includes(`fill="${category.color}"`)
        : svg.includes(`stroke="${category.color}"`),
      `${category.id}'s glyph is not painted in its own colour`,
    )
    // The glyph sits in a white disc. The home palette's gold is 1.6:1 on
    // cream and would vanish here, so every category colour is checked
    // against white rather than trusted.
    const ratio = contrastOnWhite(category.color)
    assert(
      ratio >= 4.5,
      `${category.id}'s colour ${category.color} is ${ratio.toFixed(2)}:1 on white`,
    )
  }
})

// ── The online half ──────────────────────────────────────────────────────────

if (process.argv.includes('--online')) {
  console.log('\nAgainst OpenStreetMap (--online)\n')
  await verifyAgainstOsm()
} else {
  console.log('\n  … OSM re-check skipped. Run with --online to check the coordinates.\n')
}

async function verifyAgainstOsm() {
  // A mirror, because the main overpass-api.de instance rate-limits (and bans)
  // shared egress addresses. Mirrors are also flaky under load, which is why
  // this is ONE request covering every landmark rather than one request each:
  // asking once per landmark got about a third of them answered, and in the
  // output that was indistinguishable from two dozen wrong coordinates.
  const ENDPOINT = 'https://overpass.kumi.systems/api/interpreter'
  // How far a pin may be from the nearest thing OSM knows by that name. A
  // large store's entrance node and its building centroid differ by more than
  // a street width, so this is loose on purpose: it is here to catch a pin in
  // the wrong part of town, not to chase a few metres.
  const TOLERANCE_FEET = 900
  const radius = Math.round(TOLERANCE_FEET / 3.281)

  const clauses = STUDENT_LANDMARKS.flatMap(lm =>
    namePatterns(lm).map(
      n => `nwr["name"~"${n}",i](around:${radius},${lm.lat},${lm.lng});`,
    ),
  )
  const found = await overpass(
    ENDPOINT,
    `[out:json][timeout:120];(${clauses.join('')});out center tags;`,
  )

  if (found === null) {
    // Not a failure. The coordinates did not change because a volunteer API
    // was busy, and a check that fails on someone else's load is a check
    // people learn to ignore. Say plainly that nothing was checked.
    console.log(
      '  ! OSM could not be reached after several tries — coordinates NOT checked.\n' +
        '    This is a skip, not a pass. Try again later.',
    )
    return
  }

  const places = found
    .map(el => ({
      name: el.tags?.name ?? '',
      lat: el.lat ?? el.center?.lat,
      lng: el.lon ?? el.center?.lon,
    }))
    .filter(p => p.lat != null && p.name)

  for (const lm of STUDENT_LANDMARKS) {
    const label = `${lm.name}${lm.where ? ` (${lm.where})` : ''}`
    const needles = namePatterns(lm).map(n => new RegExp(n, 'i'))
    const near = places
      .filter(p => needles.some(re => re.test(p.name)))
      .map(p => ({
        name: p.name,
        feet: milesBetween({ lat: lm.lat, lng: lm.lng }, { lat: p.lat, lng: p.lng }) * 5280,
      }))
      // The batched query returns every match for every landmark, so a hit
      // has to be near THIS one to count for it.
      .filter(p => p.feet <= TOLERANCE_FEET)
      .sort((a, b) => a.feet - b.feet)

    if (near.length === 0) {
      failures++
      console.log(
        `  ✗ ${label}\n      OSM knows nothing by that name within ` +
          `${TOLERANCE_FEET}ft of ${lm.lat},${lm.lng}`,
      )
    } else {
      console.log(`  ✓ ${label} — OSM has "${near[0].name}" ${Math.round(near[0].feet)}ft away`)
    }
  }
}

async function overpass(endpoint, query, tries = 10) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        headers: { 'User-Agent': 'homehive-verify-campus-map' },
      })
      const text = await res.text()
      // A loaded mirror answers 200 with an HTML error page, so the status
      // code is not the test — the body is.
      if (text.startsWith('{')) return JSON.parse(text).elements ?? []
    } catch {
      // fall through to the next try
    }
    // Backing off: a mirror that just refused is not ready a second later.
    await new Promise(r => setTimeout(r, 2000 * (i + 1)))
  }
  return null
}

/**
 * Patterns that should match what OSM calls this place.
 *
 * Our names and OSM's agree on the place and disagree on the typography, in
 * three recurring ways: punctuation ("Fry's Food & Drug" vs "Fry's Food and
 * Drug"), spacing around a slash ("McClintock / Apache Blvd" vs
 * "McClintock/Apache Blvd" — which silently cost one landmark a pass and
 * handed another a false one), and a suffix we drop ("Marina Heights / Rio
 * Salado" vs "… Rio Salado Pkwy").
 *
 * So two patterns per name: the whole thing as a loose prefix, and its first
 * two words as a fallback for when the punctuation itself differs. A landmark
 * passes on either, and the distance filter is what decides whether a match
 * is really this place.
 */
function namePatterns(lm) {
  const loosen = s =>
    s
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      // Where our spelling and OSM's diverge most: an ampersand becomes "and",
      // an apostrophe is typed straight or curly.
      .replace(/\s*&\s*|['’]/g, '.')
      // A slash may or may not be spaced out.
      .replace(/\s*\/\s*/g, '\\s*/\\s*')
      .replace(/\s+/g, '\\s+')
  return [lm.name, lm.where]
    .filter(Boolean)
    .flatMap(name => [loosen(name), loosen(name.split(/\s+/).slice(0, 2).join(' '))])
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Ray casting, so the label can be checked against the ring it labels. */
function pointInRing([lat, lng], ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [latI, lngI] = ring[i]
    const [latJ, lngJ] = ring[j]
    const crosses =
      lngI > lng !== lngJ > lng &&
      lat < ((latJ - latI) * (lng - lngI)) / (lngJ - lngI) + latI
    if (crosses) inside = !inside
  }
  return inside
}

function contrastOnWhite(hex) {
  const channel = c => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const n = parseInt(hex.replace('#', ''), 16)
  const lum =
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  return 1.05 / (lum + 0.05)
}

console.log(
  failures === 0
    ? '\nAll campus-map checks passed.\n'
    : `\n${failures} campus-map check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
