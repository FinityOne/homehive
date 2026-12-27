// Fill in `properties.lat` / `properties.lng` so a listing can show a map at
// all — from the street address a landlord typed, or, failing that, from the
// apartment complex the listing names.
//
//   npm run coords:preview     # resolve and print, write nothing
//   npm run coords:write       # resolve and save
//
// Why this exists: `lat`/`lng` are NOT NULL with a default of `0`, and almost
// nothing fills them in — the landlord wizard never asks for coordinates. An
// unlocated listing shows no map on its page and no pin on /homes, and the
// immersive read has to skip its opening act entirely.
//
// ## Two passes, and the difference between them
//
// **The address pass** geocodes a typed street address. Its answer is the
// building, so it is written as `geo_precision = 'exact'`.
//
// **The complex pass** is for the majority of listings, whose address is
// "Tempe, AZ" because that is what felt safe to publish, and which say where
// they are in their title or description instead: "Private Room at Park Place
// Tempe". That resolves to the complex's front door — a real answer, and not
// the unit, so it is written as `geo_precision = 'approximate'` with the name
// it matched in `geo_label`, and the browse map draws it as an area rather
// than a pin.
//
// The matching itself is not in this script. It lives in
// `src/lib/complexGeo.ts`, which the browse map also uses, so a pin cannot
// move depending on which code located it.
//
// Rules this script holds to:
//
//   * **Nothing is guessed.** A street address needs a street number; a
//     complex name has to survive `worthGeocoding`; and a geocoder's answer
//     has to survive `acceptGeocodedComplex` — which refuses a city centroid,
//     an administrative boundary and the same name in another state. A listing
//     that passes none of these is reported and left alone, not pinned at the
//     middle of Tempe, because a renter reading a map takes the pin literally.
//   * **Nothing is overwritten.** A row that already has coordinates is left
//     alone, whoever set them.
//   * **One request per second.** That is the rate OSM's free Nominatim asks
//     for, and the identifying User-Agent it asks for is sent with each one.
//     This is a one-off backfill of a few dozen rows, not a crawl. The sibling
//     pass makes no requests at all.
//
// Writing requires SUPABASE_SERVICE_ROLE_KEY: public listings are world-
// readable but only the service role may change one.

import { createClient } from '@supabase/supabase-js'
import {
  acceptGeocodedAddress,
  acceptGeocodedComplex,
  buildComplexDirectory,
  complexCandidates,
  complexKey,
  hasStreetNumber,
  matchComplex,
  worthGeocoding,
} from '../src/lib/complexGeo.ts'

const WRITE = process.argv.includes('--write')
const UA = 'HomeHive/1.0 listing coordinate backfill (https://homehive.live)'
const NOMINATIM = 'https://nominatim.openstreetmap.org/search'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
if (!url || !key) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (run via npm, which loads .env.local).')
  process.exit(1)
}
if (WRITE && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Writing needs SUPABASE_SERVICE_ROLE_KEY — the anon key cannot update a property.')
  process.exit(1)
}

const db = createClient(url, key, { auth: { persistSession: false } })
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Arizona's bounding box, give or take. A hit outside it is a wrong match. */
const AZ = { minLat: 31.3, maxLat: 37.1, minLng: -115.0, maxLng: -109.0 }

async function nominatim(query) {
  const q = new URLSearchParams({
    q: /\bAZ\b|arizona/i.test(query) ? query : `${query}, Tempe, AZ`,
    format: 'jsonv2',
    limit: '1',
    countrycodes: 'us',
    addressdetails: '1',
  })
  const res = await fetch(`${NOMINATIM}?${q}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`geocoder answered ${res.status}`)
  const [hit] = await res.json()
  if (!hit) return null
  return {
    lat: Number(hit.lat),
    lng: Number(hit.lon),
    type: hit.type ?? null,
    addresstype: hit.addresstype ?? null,
    category: hit.category ?? hit.class ?? null,
    display_name: hit.display_name ?? null,
  }
}

/** The street-address pass: a building, or a reason it was refused. */
async function geocodeAddress(address) {
  const hit = await nominatim(address)
  if (!hit) return { rejected: 'no match for the street address' }
  const { lat, lng } = hit
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { rejected: 'no coordinate' }
  if (lat < AZ.minLat || lat > AZ.maxLat || lng < AZ.minLng || lng > AZ.maxLng) {
    return { rejected: `matched outside Arizona (${lat.toFixed(3)}, ${lng.toFixed(3)})` }
  }
  const verdict = acceptGeocodedAddress(hit)
  if (!verdict.ok) return { rejected: `${verdict.why} — ${hit.display_name}` }
  return { lat: Number(lat.toFixed(7)), lng: Number(lng.toFixed(7)), display: hit.display_name }
}

// ── Read everything, so the directory is built from the whole feed ───────────
// The sibling pass needs every *located* listing, not just the broken ones.
const { data: all, error } = await db
  .from('properties')
  .select('id, slug, name, address, description, lat, lng, is_test, geo_precision')
  .order('created_at', { ascending: false })

if (error) {
  console.error('could not read properties:', error.message)
  process.exit(1)
}

// Test listings are excluded from every public query, so locating one buys
// nothing and spends a request on a volunteer geocoder.
const rows = all.filter(r => !r.is_test && (!Number(r.lat) || !Number(r.lng)))
const directory = buildComplexDirectory(all.filter(r => !r.is_test))

console.log(
  `\n${rows.length} listing(s) without coordinates. ` +
    `${directory.size} complex(es) known from our own located listings. ` +
    `${WRITE ? 'WRITING' : 'preview only — pass --write to save'}\n`,
)

let exact = 0
let approx = 0
let vague = 0
let missed = 0

async function save(row, patch) {
  if (!WRITE) return true
  const { error: upErr } = await db
    .from('properties')
    .update(patch)
    .eq('id', row.id)
    // Belt and braces: never clobber a row that gained coordinates since the
    // read above.
    .or('lat.eq.0,lng.eq.0')
  if (upErr) {
    console.log(`      write failed: ${upErr.message}`)
    return false
  }
  return true
}

for (const row of rows) {
  const label = `${row.slug.padEnd(46)} ${row.address || '(no address)'}`

  // ── Pass 1: the street address ───────────────────────────────────────────
  // A refusal here is not the end: "1 College Ave" cannot be found, but
  // "The Commons at Tempe" in the same listing's title can, so the complex
  // pass below gets its turn. What must never happen is the street fallback
  // being saved as an exact pin.
  if (hasStreetNumber(row.address)) {
    let hit
    try {
      hit = await geocodeAddress(row.address)
    } catch (err) {
      hit = { rejected: err.message }
    }
    await sleep(1100)
    if (!hit.rejected) {
      const ok = await save(row, {
        lat: hit.lat,
        lng: hit.lng,
        geo_precision: 'exact',
        geo_source: 'address',
        geo_label: null,
      })
      if (ok) {
        exact++
        console.log(
          `  ✓ ${label}\n      ${hit.lat}, ${hit.lng}  exact  ${WRITE ? '(saved)' : '(not saved)'}\n      ${hit.display}`,
        )
      } else missed++
      continue
    }
    console.log(`  · ${label}\n      address: ${hit.rejected}`)
  }

  // ── Pass 2: the apartment complex it names ───────────────────────────────
  const candidates = complexCandidates(row)
  if (candidates.length === 0) {
    vague++
    console.log(`  — ${label}\n      skipped: no usable street address and no complex named, so any pin would be a guess`)
    continue
  }

  // 2a — one of our own located listings is already at this complex. No
  // request, and the strongest evidence there is.
  const sibling = matchComplex(row, directory)
  if (sibling) {
    const ok = await save(row, {
      lat: Number(sibling.entry.lat.toFixed(7)),
      lng: Number(sibling.entry.lng.toFixed(7)),
      geo_precision: 'approximate',
      geo_source: 'sibling',
      geo_label: sibling.entry.label,
    })
    if (ok) {
      approx++
      console.log(
        `  ≈ ${label}\n      ${sibling.entry.lat.toFixed(7)}, ${sibling.entry.lng.toFixed(7)}  approximate` +
          `  ${WRITE ? '(saved)' : '(not saved)'}\n` +
          `      ${sibling.entry.label} — from ${sibling.entry.from.join(', ')} (${sibling.candidate.from})`,
      )
    } else missed++
    continue
  }

  // 2b — ask the geocoder for the complex, under the guards.
  const askable = candidates.filter(c => worthGeocoding(c.name))
  if (askable.length === 0) {
    vague++
    console.log(
      `  — ${label}\n      skipped: "${candidates[0].name}" is too short a name to hand a geocoder`,
    )
    continue
  }

  let located = false
  for (const candidate of askable) {
    let hit
    try {
      hit = await nominatim(candidate.name)
    } catch (err) {
      console.log(`  ! ${label}\n      "${candidate.name}": ${err.message}`)
      await sleep(1100)
      continue
    }
    await sleep(1100)
    if (!hit) {
      console.log(`  ? ${label}\n      "${candidate.name}": no match`)
      continue
    }
    const verdict = acceptGeocodedComplex(hit, candidate.name)
    if (!verdict.ok) {
      console.log(`  ? ${label}\n      "${candidate.name}": ${verdict.why}`)
      continue
    }
    const ok = await save(row, {
      lat: Number(hit.lat.toFixed(7)),
      lng: Number(hit.lng.toFixed(7)),
      geo_precision: 'approximate',
      geo_source: 'complex',
      geo_label: candidate.name,
    })
    if (ok) {
      approx++
      located = true
      console.log(
        `  ≈ ${label}\n      ${hit.lat.toFixed(7)}, ${hit.lng.toFixed(7)}  approximate` +
          `  ${WRITE ? '(saved)' : '(not saved)'}\n` +
          `      ${candidate.name} (${candidate.from}, key ${complexKey(candidate.name)}) → ${hit.display_name}`,
      )
    } else missed++
    break
  }
  if (!located) missed++
}

console.log(
  `\n${exact} located exactly, ${approx} located approximately at a complex, ` +
    `${vague} too vague to pin, ${missed} not found.` +
    (WRITE ? '\n' : '\nNothing was written. Re-run with --write to save.\n'),
)
