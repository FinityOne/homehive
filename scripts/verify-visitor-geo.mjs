/**
 * Proves the visitor geolocation system asks honestly and counts honestly.
 *
 * Worth a script rather than a reading, because every way of getting this
 * wrong produces a confident wrong answer and no error anywhere:
 *
 *   • re-asking somebody who already said no, which cannot work — the browser
 *     will not show the prompt again — but looks like a working card
 *   • asking on every page, which spends the one permission prompt a site gets
 *     on `/terms` and buys a denial that applies everywhere
 *   • letting an IP's city overwrite a coordinate the visitor actually shared,
 *     so the better source loses to the worse one
 *   • reporting a consent rate over all traffic instead of over the people who
 *     were asked, which measures how often the card appeared
 *   • counting `unsupported` browsers as refusals, which deflates the rate
 *     with people who were never in a position to say yes
 *   • filing (0, 0) as a real location, putting visitors in the Gulf of Guinea
 *   • building a geocode cache key at full precision, which makes the "cache"
 *     one row per visitor and sends Nominatim one request per page view
 *   • drawing an IP guess and a GPS fix as the same dot, which is the
 *     approximate-pin-that-looks-exact problem with somebody's home in it
 *
 * Run: npm run verify:visitor-geo
 */
const {
  decideLocationAsk, isLocationRelevantPage, precisionOf,
  DISMISS_COOLDOWN_DAYS, MAX_ASKS, FIX_STALE_HOURS,
} = await import('../src/lib/geoConsent.ts')

const {
  buildVisitorGeography, resolveLocation, placeLabel, distanceBand,
  summariseConsent,
} = await import('../src/lib/visitorGeography.ts')

const { geoCell, isRealCoordinate } = await import('../src/lib/reverseGeocode.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const DAY = 86_400_000
const HOUR = 3_600_000

// Thursday 5 Nov 2026, 19:00 Phoenix (= 02:00Z on the 6th).
const NOW = new Date('2026-11-06T02:00:00Z')

const state = (over = {}) => ({ status: null, askCount: 0, lastAskedAt: null, fix: null, ...over })
const ask = (over = {}) => decideLocationAsk({
  state: state(),
  permission: 'prompt',
  supported: true,
  relevantPage: true,
  now: NOW,
  ...over,
})

// ── 1. When we may ask ───────────────────────────────────────────────────────

check('a visitor we have never asked, on a relevant page, gets the card',
  ask().action, 'ask')

check('a browser with no geolocation API is never asked',
  ask({ supported: false }).action, 'silent')

check('a browser that has already denied is never asked again',
  ask({ permission: 'denied' }).action, 'silent')

check('and neither is one whose visitor told us no, whatever the browser says',
  ask({ permission: 'prompt', state: state({ status: 'denied' }) }).action, 'silent')

check('a page where a location would not be used does not spend the ask',
  ask({ relevantPage: false }).action, 'silent')

check('and the reason says so, rather than looking like a refusal',
  ask({ relevantPage: false }).reason, 'page does not use a location')

// ── 2. Dismissals cool off; refusals do not ──────────────────────────────────

const dismissedToday = state({
  status: 'dismissed',
  askCount: 1,
  lastAskedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(),
})
check('a dismissal two days ago is left alone',
  ask({ state: dismissedToday }).action, 'silent')

const dismissedLongAgo = state({
  status: 'dismissed',
  askCount: 1,
  lastAskedAt: new Date(NOW.getTime() - (DISMISS_COOLDOWN_DAYS + 1) * DAY).toISOString(),
})
check(`a dismissal older than ${DISMISS_COOLDOWN_DAYS} days may be asked once more`,
  ask({ state: dismissedLongAgo }).action, 'ask')

check(`but never past ${MAX_ASKS} asks, however long ago`,
  ask({ state: { ...dismissedLongAgo, askCount: MAX_ASKS } }).action, 'silent')

// A failed fix is not a refusal: the browser agreed and could not deliver.
const failedYesterday = state({
  status: 'unavailable',
  askCount: 1,
  lastAskedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(),
})
check('a browser that agreed but could not get a fix is retried the next day',
  ask({ state: failedYesterday }).action, 'ask')
check('but not within the same day',
  ask({ state: { ...failedYesterday, lastAskedAt: new Date(NOW.getTime() - HOUR).toISOString() } }).action,
  'silent')

// ── 3. Permission in hand: refresh, never re-prompt ──────────────────────────

const freshFix = { lat: 33.42, lng: -111.93, accuracy_m: 20, at: new Date(NOW.getTime() - HOUR).toISOString() }
const staleFix = { ...freshFix, at: new Date(NOW.getTime() - (FIX_STALE_HOURS + 2) * HOUR).toISOString() }

check('a held permission with a fresh fix does nothing at all',
  ask({ permission: 'granted', state: state({ status: 'granted', fix: freshFix }) }).action, 'silent')
check('a held permission with a stale fix re-reads it silently — no card',
  ask({ permission: 'granted', state: state({ status: 'granted', fix: staleFix }) }).action, 'refresh')
check('a browser that granted outside our flow is picked up without a card',
  ask({ permission: 'granted', state: state() }).action, 'refresh')

// ── 4. Which pages ───────────────────────────────────────────────────────────

check('home asks', isLocationRelevantPage('/'), true)
check('browse asks', isLocationRelevantPage('/homes'), true)
check('a listing asks', isLocationRelevantPage('/homes/casa-del-rio'), true)
check('the looking form asks', isLocationRelevantPage('/looking'), true)
check('terms does not', isLocationRelevantPage('/terms'), false)
check('the landlord portal does not', isLocationRelevantPage('/landlord/leads'), false)
check('the tenant portal does not', isLocationRelevantPage('/portal/rent'), false)
check('a path that looks like homes but is not does not',
  isLocationRelevantPage('/homes-for-rent'), false)
check('no path does not', isLocationRelevantPage(null), false)

// ── 5. Coordinates that are not coordinates ──────────────────────────────────

check('Null Island is not a location', isRealCoordinate(0, 0), false)
check('a real pair is', isRealCoordinate(33.42, -111.93), true)
check('an out-of-range latitude is not', isRealCoordinate(133.42, -111.93), false)
check('NaN is not', isRealCoordinate(NaN, -111.93), false)

// ── 6. The geocode cache is a cache ──────────────────────────────────────────

check('the cache key rounds to three places (~110m)',
  geoCell(33.4246789, -111.9281234), '33.425,-111.928')
check('two visitors 40m apart share one cell',
  geoCell(33.42461, -111.92811) === geoCell(33.42479, -111.92825), true)
check('a block away is a different cell',
  geoCell(33.4246, -111.9281) === geoCell(33.4281, -111.9281), false)

// ── 7. Resolving one hit: the better source always wins ──────────────────────

const hit = (over = {}) => ({
  id: 'h1',
  created_at: '2026-11-05T20:00:00Z',
  anonymous_id: 'anon-1',
  session_id: null,
  email: null,
  device_type: 'mobile',
  path: '/homes',
  property_slug: null,
  ip_city: null, ip_region: null, ip_country: null, ip_postal: null,
  ip_timezone: null, ip_latitude: null, ip_longitude: null,
  geo_lat: null, geo_lng: null, geo_accuracy_m: null,
  geo_city: null, geo_region: null, geo_country: null, geo_postal: null,
  geo_neighborhood: null, geo_consent: null,
  browser_timezone: null, browser_locale: null,
  ...over,
})

const ipOnly = hit({
  ip_city: 'Phoenix', ip_region: 'AZ', ip_country: 'US',
  ip_latitude: 33.45, ip_longitude: -112.07,
})
check('an IP-only hit resolves from the network', resolveLocation(ipOnly).source, 'network')
check('and reports no accuracy, because an IP has none to report',
  resolveLocation(ipOnly).accuracyM, null)
check('and no precision band is invented for it',
  resolveLocation(ipOnly).precision, null)

const both = hit({
  ip_city: 'Phoenix', ip_region: 'AZ', ip_country: 'US',
  ip_latitude: 33.45, ip_longitude: -112.07,
  geo_lat: 33.4242, geo_lng: -111.9281, geo_accuracy_m: 18,
  geo_city: 'Tempe', geo_region: 'Arizona', geo_country: 'United States',
  geo_consent: 'granted',
})
check('a shared coordinate beats the IP guess', resolveLocation(both).source, 'consented')
check('and the city reported is the shared one, not the IP’s',
  resolveLocation(both).city, 'Tempe')
check('and the label is built from the shared parts',
  placeLabel(resolveLocation(both)), 'Tempe, Arizona, United States')

const nullIsland = hit({ geo_lat: 0, geo_lng: 0, ip_city: 'Tempe', ip_region: 'AZ', ip_country: 'US' })
check('a (0,0) "shared" coordinate falls back to the IP rather than the Gulf of Guinea',
  resolveLocation(nullIsland).source, 'network')

check('a hit with neither source resolves to nothing',
  resolveLocation(hit()).source, 'none')

// ── 8. Distance bands ────────────────────────────────────────────────────────

check('on campus', distanceBand(0.2), 'on_campus')
check('a walk', distanceBand(1.0), 'walk')
check('a bike ride', distanceBand(2.4), 'bike')
check('a short drive', distanceBand(5), 'short_drive')
check('the metro', distanceBand(21), 'metro')
check('the region', distanceBand(120), 'in_state')
check('out of the region', distanceBand(1800), 'far')

// ── 9. Precision never flatters the source ───────────────────────────────────

check('a GPS fix is pinpoint', precisionOf(18), 'pinpoint')
check('a street-level fix', precisionOf(180), 'block')
check('a wifi triangulation', precisionOf(1200), 'neighborhood')
check('a browser-side IP fallback is city level', precisionOf(8000), 'city')
check('50km is coarse and says so', precisionOf(50000), 'coarse')
check('an unreported accuracy is coarse, never pinpoint', precisionOf(null), 'coarse')

// ── 10. The window model ─────────────────────────────────────────────────────

// Three Phoenix days: 3, 4 and 5 November 2026.
const windowDays = new Set(['2026-11-03', '2026-11-04', '2026-11-05'])
const at = iso => iso

const rows = [
  // Tempe local who shared their position, twice.
  hit({ id: 'a1', anonymous_id: 'local', created_at: at('2026-11-05T20:00:00Z'),
    geo_lat: 33.4242, geo_lng: -111.9281, geo_accuracy_m: 20,
    geo_city: 'Tempe', geo_region: 'Arizona', geo_country: 'United States',
    geo_neighborhood: 'Maple-Ash', geo_consent: 'granted',
    browser_timezone: 'America/Phoenix', browser_locale: 'en-US' }),
  hit({ id: 'a2', anonymous_id: 'local', created_at: at('2026-11-05T21:00:00Z'),
    geo_lat: 33.4242, geo_lng: -111.9281, geo_accuracy_m: 20,
    geo_city: 'Tempe', geo_region: 'Arizona', geo_country: 'United States',
    geo_consent: 'granted', browser_timezone: 'America/Phoenix', browser_locale: 'en-US' }),
  // Out-of-state visitor, IP only, who blocked the ask.
  hit({ id: 'b1', anonymous_id: 'remote', created_at: at('2026-11-04T18:00:00Z'),
    ip_city: 'Chicago', ip_region: 'Illinois', ip_country: 'United States',
    ip_latitude: 41.88, ip_longitude: -87.63, geo_consent: 'denied',
    browser_timezone: 'America/Chicago', browser_locale: 'en-US' }),
  // A hit with no geography at all.
  hit({ id: 'c1', anonymous_id: 'ghost', created_at: at('2026-11-03T18:00:00Z') }),
  // Outside the window — must not reach any figure.
  hit({ id: 'd1', anonymous_id: 'old', created_at: at('2026-10-01T18:00:00Z'),
    geo_lat: 33.4242, geo_lng: -111.9281, geo_consent: 'granted',
    geo_city: 'Tempe', geo_region: 'Arizona' }),
]

const consentRows = [
  { anonymous_id: 'local', status: 'granted', first_asked_at: at('2026-11-05T19:50:00Z'),
    decided_at: at('2026-11-05T19:55:00Z'), ask_count: 1, last_lat: 33.4242, last_lng: -111.9281,
    last_accuracy_m: 20, city: 'Tempe', region: 'Arizona', country: 'United States',
    browser_timezone: 'America/Phoenix', email: 'local@asu.edu', updated_at: at('2026-11-05T19:55:00Z') },
  { anonymous_id: 'remote', status: 'denied', first_asked_at: at('2026-11-04T17:50:00Z'),
    decided_at: at('2026-11-04T17:52:00Z'), ask_count: 1, last_lat: null, last_lng: null,
    last_accuracy_m: null, city: null, region: null, country: null,
    browser_timezone: 'America/Chicago', email: null, updated_at: at('2026-11-04T17:52:00Z') },
  // A browser that cannot be asked at all.
  { anonymous_id: 'ghost', status: 'unsupported', first_asked_at: at('2026-11-03T17:50:00Z'),
    decided_at: at('2026-11-03T17:50:00Z'), ask_count: 1, last_lat: null, last_lng: null,
    last_accuracy_m: null, city: null, region: null, country: null,
    browser_timezone: null, email: null, updated_at: at('2026-11-03T17:50:00Z') },
  // Somebody who granted long ago and is not in this window.
  { anonymous_id: 'old', status: 'granted', first_asked_at: at('2026-10-01T17:50:00Z'),
    decided_at: at('2026-10-01T17:52:00Z'), ask_count: 1, last_lat: 33.4242, last_lng: -111.9281,
    last_accuracy_m: 30, city: 'Tempe', region: 'Arizona', country: 'United States',
    browser_timezone: 'America/Phoenix', email: null, updated_at: at('2026-10-01T17:52:00Z') },
]

const g = buildVisitorGeography({ rows, consent: consentRows, days: 7, windowDays })

check('hits outside the window are not counted', g.coverage.hits, 4)
check('shared positions are counted as such', g.coverage.consentedHits, 2)
check('IP-only hits are counted separately', g.coverage.networkHits, 1)
check('and hits with no location are reported, not hidden', g.coverage.noLocationHits, 1)
check('visitors in the window', g.coverage.visitors, 3)
check('visitors who shared a position', g.coverage.consentedVisitors, 1)
check('visitors we could place at all', g.coverage.locatedVisitors, 2)

check('the grant rate is over the people who were ASKED, not all traffic',
  g.consent.grantRate, 50)
check('and `asked` excludes browsers that cannot be asked', g.consent.asked, 2)
check('which are reported on their own', g.consent.unsupported, 1)
check('a grant recorded outside the window is not this window’s grant',
  g.consent.granted, 1)
check('reach is the share of visitors who saw the card', g.consent.reach, 66.7)

check('Arizona is home', g.inState, 1)
check('Illinois is not', g.outOfState, 1)
check('and the visitor with no location is neither', g.unknownRegion, 1)

check('cities count a person once, not once per hit',
  g.cities.find(c => c.key === 'Tempe').visitors, 1)
check('but hits are hits', g.cities.find(c => c.key === 'Tempe').hits, 2)
check('a city built only from IPs says so',
  g.cities.find(c => c.key === 'Chicago').consentedHits, 0)
check('a city built from shared positions says so too',
  g.cities.find(c => c.key === 'Tempe').consentedHits, 2)

check('timezones are counted over ALL hits, including the refusals',
  g.timezones.find(t => t.key === 'America/Chicago').hits, 1)

check('a neighbourhood only exists for shared positions',
  g.neighborhoods.map(nb => nb.key), ['Maple-Ash'])

check('the two visitors land in different distance bands',
  g.distance.map(d => [d.band, d.visitors]), [['on_campus', 1], ['far', 1]])

check('map points are rounded to the ~110m cell they are drawn as',
  g.points.map(p => [p.lat, p.lng]).sort(), [[33.424, -111.928], [41.88, -87.63]].sort())
check('and each point says which source drew it',
  g.points.map(p => p.source).sort(), ['consented', 'network'])
check('an IP point carries no accuracy circle',
  g.points.find(p => p.source === 'network').accuracyM, null)

// ── 11. Lifetime consent ─────────────────────────────────────────────────────

const lifetime = summariseConsent(consentRows)
check('every browser on record', lifetime.browsers, 4)
check('all-time grants', lifetime.granted, 2)
check('the all-time rate also excludes the unaskable', lifetime.grantRate, 66.7)
check('browsers holding a usable position', lifetime.withFix, 2)
check('of which the ones we can put a name to', lifetime.identified, 1)

// ── 12. Nobody asked yet ─────────────────────────────────────────────────────

const quiet = buildVisitorGeography({
  rows: [hit({ id: 'q1', anonymous_id: 'q', created_at: at('2026-11-05T20:00:00Z') })],
  consent: [],
  days: 7,
  windowDays,
})
check('with nobody asked there is no rate to report, not 0%', quiet.consent.grantRate, null)
check('and no median distance invented', quiet.medianMilesFromCampus, null)
check('and the located share is honestly zero', quiet.coverage.locatedPct, 0)

// ── 13. How the consent row is written ───────────────────────────────────────
//
// This one is a source check rather than a model check, because the bug it
// guards against produced no error anywhere: an upsert has to read the row it
// conflicts with, so Postgres demands a SELECT policy on top of INSERT and
// UPDATE. With anon holding insert+update and no select, every consent write
// failed with "new row violates row-level security policy" — and the tracker,
// which swallows its errors so it can never break a page, answered `{ok:true}`
// to all of them. The table stayed empty and the admin page showed a 0% grant
// rate that looked exactly like "nobody says yes".
//
// So: the write goes through the definer function, and anon never gets a
// policy on that table.

const { readFileSync, readdirSync } = await import('node:fs')

const trackRoute = readFileSync('src/app/api/track/route.ts', 'utf8')
check('the consent write goes through the definer function',
  trackRoute.includes("rpc('record_geo_consent'"), true)
check('and not through an upsert on the table',
  /from\('visitor_geo_consent'\)[\s\S]{0,40}\.upsert/.test(trackRoute), false)
check('the identify path mirrors the email through its own function',
  trackRoute.includes("rpc('attach_geo_consent_email'"), true)

const migration = readdirSync('supabase/migrations')
  .filter(f => f.includes('visitor_geolocation'))
  .map(f => readFileSync(`supabase/migrations/${f}`, 'utf8'))
  .join('\n')

check('the migration exists', migration.length > 0, true)
check('anon holds no insert policy on the consent table',
  /create policy[^;]*on public\.visitor_geo_consent for insert/i.test(migration), false)
check('anon holds no update policy on it either',
  /create policy[^;]*on public\.visitor_geo_consent for update/i.test(migration), false)
check('only the service role may read it',
  /create policy[^;]*on public\.visitor_geo_consent\s+for select to service_role/i.test(migration), true)
check('and both new tables are granted, as every public table must be',
  /grant all on public\.visitor_geo_consent/.test(migration) &&
  /grant all on public\.geocode_cache/.test(migration), true)

// ── 14. The native prompt is never fired by an effect ────────────────────────
//
// A `getCurrentPosition` call outside a click handler is the whole failure
// mode this feature is designed around: the prompt appears unexplained, gets
// blocked by reflex, and the browser remembers that forever.

// A call, not a mention: `navigator.geolocation.getCurrentPosition(`. The
// prose in these files names it repeatedly, which is the point of the prose.
const CALL_RE = /navigator\s*\.\s*geolocation\s*\.\s*getCurrentPosition\s*\(/g
const callsIn = src => (src.match(CALL_RE) || []).length

const consentLib = readFileSync('src/lib/geoConsent.ts', 'utf8')
const promptCard = readFileSync('src/components/LocationPrompt.tsx', 'utf8')
check('the native prompt is fired from exactly one place in the codebase',
  callsIn(consentLib), 1)
check('and the card reaches it only through askBrowser',
  callsIn(promptCard), 0)
check('the card fires it from a click handler, never from an effect',
  /function allow\(\)[\s\S]{0,200}askBrowser\(\)/.test(promptCard), true)

const tracker = readFileSync('src/components/VisitTracker.tsx', 'utf8')
check('the page tracker never asks for a position itself',
  callsIn(tracker) === 0 && !tracker.includes('askBrowser'), true)
check('but it does send the fix the visitor already agreed to share',
  tracker.includes('readGeoState'), true)

// ── Report ───────────────────────────────────────────────────────────────────
console.log(`\n${pass.length} passed`)
if (fail.length) {
  console.log(`\n${fail.length} FAILED:`)
  for (const f of fail) console.log(`  ✗ ${f}`)
  process.exit(1)
}
console.log(
  `✓ the card is never shown to anyone who said no, at most ${MAX_ASKS} times in all, ` +
  `only on pages a location changes; a shared coordinate always beats an IP guess; ` +
  `the consent rate is over the people asked and excludes browsers that cannot be; ` +
  `and every point is rounded to a ~110m cell before it is drawn\n`
)
