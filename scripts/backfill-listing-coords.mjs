// Fill in `properties.lat` / `properties.lng` from the address a landlord
// typed, so a listing can show a map at all.
//
//   npm run coords:preview     # geocode and print, write nothing
//   npm run coords:write       # geocode and save
//
// Why this exists: `lat`/`lng` are NOT NULL with a default of `0`, and almost
// nothing fills them in — the landlord wizard never asks for coordinates. An
// unlocated listing shows no map on its page and no pin on /homes, and the
// immersive read has to skip its opening act entirely.
//
// Rules this script holds to:
//
//   * **Nothing is guessed.** Only a result the geocoder places in Arizona,
//     and only from an address with a street number in it, is accepted. A
//     listing whose address is "Tempe, AZ" is skipped and reported, not pinned
//     at the middle of Tempe — a renter reading a map takes the pin literally.
//   * **Nothing is overwritten.** A row that already has coordinates is left
//     alone, whoever set them.
//   * **One request per second.** That is the rate OSM's free Nominatim asks
//     for, and the identifying User-Agent it asks for is sent with each one.
//     This is a one-off backfill of a few dozen rows, not a crawl.
//
// Writing requires SUPABASE_SERVICE_ROLE_KEY: public listings are world-
// readable but only the service role may change one.

import { createClient } from '@supabase/supabase-js'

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

/**
 * Is this address specific enough to put a pin on? "Tempe, AZ" is a city, not
 * a home, and a pin in the middle of it is a lie a renter would drive to.
 */
function hasStreetNumber(address) {
  return /\b\d{1,6}\s+[A-Za-z]/.test(address ?? '')
}

async function geocode(address) {
  const q = new URLSearchParams({
    q: /\bAZ\b|arizona/i.test(address) ? address : `${address}, AZ`,
    format: 'jsonv2',
    limit: '1',
    countrycodes: 'us',
  })
  const res = await fetch(`${NOMINATIM}?${q}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`geocoder answered ${res.status}`)
  const [hit] = await res.json()
  if (!hit) return null
  const lat = Number(hit.lat)
  const lng = Number(hit.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < AZ.minLat || lat > AZ.maxLat || lng < AZ.minLng || lng > AZ.maxLng) {
    return { rejected: `matched outside Arizona (${lat.toFixed(3)}, ${lng.toFixed(3)})` }
  }
  return { lat: Number(lat.toFixed(7)), lng: Number(lng.toFixed(7)), display: hit.display_name }
}

const { data: rows, error } = await db
  .from('properties')
  .select('id, slug, name, address, lat, lng')
  .or('lat.eq.0,lng.eq.0')
  .order('created_at', { ascending: false })

if (error) {
  console.error('could not read properties:', error.message)
  process.exit(1)
}

console.log(`\n${rows.length} listing(s) without coordinates. ${WRITE ? 'WRITING' : 'preview only — pass --write to save'}\n`)

let filled = 0
let vague = 0
let missed = 0

for (const row of rows) {
  const label = `${row.slug.padEnd(46)} ${row.address || '(no address)'}`
  if (!hasStreetNumber(row.address)) {
    vague++
    console.log(`  — ${label}\n      skipped: no street number, so any pin would be a guess`)
    continue
  }
  let hit
  try {
    hit = await geocode(row.address)
  } catch (err) {
    missed++
    console.log(`  ! ${label}\n      ${err.message}`)
    await sleep(1100)
    continue
  }
  if (!hit || hit.rejected) {
    missed++
    console.log(`  ? ${label}\n      ${hit?.rejected ?? 'no match'}`)
    await sleep(1100)
    continue
  }
  if (WRITE) {
    const { error: upErr } = await db
      .from('properties')
      .update({ lat: hit.lat, lng: hit.lng })
      .eq('id', row.id)
      // Belt and braces: never clobber a row that gained coordinates since the
      // read above.
      .or('lat.eq.0,lng.eq.0')
    if (upErr) {
      missed++
      console.log(`  ! ${label}\n      write failed: ${upErr.message}`)
      await sleep(1100)
      continue
    }
  }
  filled++
  console.log(`  ✓ ${label}\n      ${hit.lat}, ${hit.lng}  ${WRITE ? '(saved)' : '(not saved)'}\n      ${hit.display}`)
  await sleep(1100)
}

console.log(
  `\n${filled} located, ${vague} too vague to pin, ${missed} not found.` +
    (WRITE ? '\n' : '\nNothing was written. Re-run with --write to save.\n'),
)
