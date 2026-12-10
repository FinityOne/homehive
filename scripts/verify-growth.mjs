/**
 * Proves the three growth surfaces print and count the truth.
 *
 * Worth a script because all three produce artefacts nobody can check by
 * looking at them:
 *
 *   1. **A QR code is unreadable to a human.** A flyer with a wrong code is
 *      indistinguishable from a flyer with a right one until a student points a
 *      phone at a wall and nothing happens — and by then it is printed, pinned
 *      and spent. There is no library behind `src/lib/qr.ts`, so the symbol is
 *      verified by reading it back: walk the placement path in reverse,
 *      un-mask, de-interleave, and assert the payload comes out intact. The
 *      finders, timing pattern and format bits are checked independently, since
 *      a bug shared by the writer and the reader would otherwise hide.
 *   2. **A tracked link is a claim about attribution.** If the UTM a flyer
 *      prints is not the UTM the dashboard groups by, the channel reads as zero
 *      forever and the admin kills the thing that was working.
 *   3. **A reach number is an accusation.** "This landlord has three listings
 *      nobody has ever distributed" has to be true of live listings only, or an
 *      admin spends their morning promoting a rented house.
 *
 * Run: npm run verify:growth
 */
const qr = await import('../src/lib/qr.ts')
const {
  CHANNELS, channelById, buildTrackedUrl, campaignSlug, normaliseUtm,
  rollupPerformance, shortCodeOf,
} = await import('../src/lib/growthLinks.ts')
const { MATERIALS, materialById, buildCopyBlocks, tearOffCount } =
  await import('../src/lib/distributionKits.ts')
const { landlordReach, reachBoard, REACH_STALE_DAYS } =
  await import('../src/lib/landlordReach.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const ok = (name, cond, detail = '') => {
  ;(cond ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}

// ─── 1. QR: THE TABLES ────────────────────────────────────────────────────────
// The only memorised numbers in the encoder. They are over-determined — data +
// ec = total, and ec must divide evenly into blocks — so a mistyped digit shows
// up here rather than on a wall.

for (const ecc of ['L', 'M']) {
  for (let v = 1; v <= qr.MAX_VERSION; v++) {
    const total = qr.TOTAL_CODEWORDS[v - 1]
    const data = qr.DATA_CODEWORDS[ecc][v - 1]
    const blocks = qr.BLOCKS[ecc][v - 1]
    const ecTotal = total - data
    ok(`qr/table v${v}-${ecc}: ec divides into blocks`, ecTotal % blocks === 0,
      `${ecTotal} ec over ${blocks} blocks`)

    const specs = qr.blockSpecs(v, ecc)
    const sumData = specs.reduce((a, s) => a + s.data, 0)
    const sumEc = specs.reduce((a, s) => a + s.ec, 0)
    ok(`qr/table v${v}-${ecc}: blocks sum to the codeword counts`,
      sumData === data && sumEc === ecTotal && specs.length === blocks,
      `${sumData}+${sumEc} vs ${data}+${ecTotal}`)
    // Every block is within one codeword of every other: the standard never
    // splits a version into blocks of wildly different sizes.
    const spread = Math.max(...specs.map(s => s.data)) - Math.min(...specs.map(s => s.data))
    ok(`qr/table v${v}-${ecc}: block sizes differ by at most 1`, spread <= 1, `spread ${spread}`)
  }
}

// The published block tables for the awkward versions, as a known answer: if
// the computed splitting rule ever drifts, these catch it.
check('qr/table v8-M splits 2×38 + 2×39',
  qr.blockSpecs(8, 'M').map(s => s.data), [38, 38, 39, 39])
check('qr/table v9-M splits 3×36 + 2×37',
  qr.blockSpecs(9, 'M').map(s => s.data), [36, 36, 36, 37, 37])
check('qr/table v10-M splits 4×43 + 1×44',
  qr.blockSpecs(10, 'M').map(s => s.data), [43, 43, 43, 43, 44])

// Format information, against the published value for ECC L / mask 0.
check('qr/format L mask 0 is 111011111000100',
  qr.formatBits('L', 0).toString(2).padStart(15, '0'), '111011111000100')
// And the BCH remainder, recomputed by long division a second way.
let formatOk = true
for (const ecc of ['L', 'M']) {
  for (let mask = 0; mask < 8; mask++) {
    const value = ((ecc === 'M' ? 0 : 1) << 3) | mask
    // Brute-force: find the 15-bit codeword divisible by the generator.
    let found = null
    for (let low = 0; low < 1024; low++) {
      const word = (value << 10) | low
      let rem = word
      for (let bit = 14; bit >= 10; bit--) {
        if (rem & (1 << bit)) rem ^= 0b10100110111 << (bit - 10)
      }
      if (rem === 0) { found = word; break }
    }
    if ((found ^ 0b101010000010010) !== qr.formatBits(ecc, mask)) formatOk = false
  }
}
ok('qr/format: all 16 format strings are valid BCH codewords', formatOk)

// Version information, against the published value for version 7.
check('qr/version 7 info is 000111110010010100',
  qr.versionBits(7).toString(2).padStart(18, '0'), '000111110010010100')

// ─── 2. QR: READ THE SYMBOL BACK ──────────────────────────────────────────────

/** GF(256) tables, built independently of the encoder's. */
const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
}
const gmul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]])

/**
 * Syndromes of a received block. All zero means the block carries no detectable
 * error — which is the real test of the Reed–Solomon codewords, independent of
 * how the encoder computed them.
 */
function syndromesZero(block, ecLen) {
  for (let i = 0; i < ecLen; i++) {
    let s = 0
    for (const b of block) s = gmul(s, EXP[i]) ^ b
    if (s !== 0) return false
  }
  return true
}

/** Read a finished symbol back to its payload, along the encoder's own path. */
function readBack(sym) {
  const seq = qr.moduleSequence(sym.version)
  const bits = seq.map(([r, c]) => sym.modules[r][c] ^ (qr.maskAt(sym.mask, r, c) ? 1 : 0))

  const stream = []
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let byte = 0
    for (let k = 0; k < 8; k++) byte = (byte << 1) | bits[i + k]
    stream.push(byte)
  }

  // De-interleave: data codewords first, round-robin over the blocks, then EC.
  const specs = qr.blockSpecs(sym.version, sym.ecc)
  const dataBlocks = specs.map(() => [])
  const ecBlocks = specs.map(() => [])
  let at = 0
  const maxData = Math.max(...specs.map(s => s.data))
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < specs.length; b++) {
      if (i < specs[b].data) dataBlocks[b].push(stream[at++])
    }
  }
  const maxEc = Math.max(...specs.map(s => s.ec))
  for (let i = 0; i < maxEc; i++) {
    for (let b = 0; b < specs.length; b++) {
      if (i < specs[b].ec) ecBlocks[b].push(stream[at++])
    }
  }

  const clean = specs.every((s, b) => syndromesZero([...dataBlocks[b], ...ecBlocks[b]], s.ec))

  // Un-pick the bitstream: mode, count, then the bytes.
  const flat = dataBlocks.flat()
  const dataBits = []
  for (const byte of flat) for (let i = 7; i >= 0; i--) dataBits.push((byte >> i) & 1)
  const take = (at, len) => dataBits.slice(at, at + len).reduce((a, b) => (a << 1) | b, 0)
  const mode = take(0, 4)
  const countLen = sym.version <= 9 ? 8 : 16
  const count = take(4, countLen)
  const bytes = []
  for (let i = 0; i < count; i++) bytes.push(take(4 + countLen + i * 8, 8))

  return { mode, text: new TextDecoder().decode(new Uint8Array(bytes)), clean, codewords: flat }
}

const PAYLOADS = [
  'https://homehive.live/homes',
  'https://homehive.live/homes/del-rio?utm_source=flyer&utm_medium=print&utm_campaign=mu-board-2026-12',
  'https://homehive.live/list-your-place?utm_source=partner&utm_medium=referral&utm_campaign=asu-offcampus-fair&utm_content=table-tent',
  'a', // version 1, the smallest symbol there is
  'café ☕ homehive.live/looking', // multi-byte UTF-8, to catch a byte/char mixup
]
for (const ecc of ['L', 'M']) {
  for (const payload of PAYLOADS) {
    const sym = qr.encodeQr(payload, { ecc })
    const back = readBack(sym)
    check(`qr/roundtrip ${ecc} v${sym.version} "${payload.slice(0, 28)}…"`, back.text, payload)
    ok(`qr/roundtrip ${ecc} v${sym.version}: mode is byte (0100)`, back.mode === 0b0100, `mode ${back.mode}`)
    ok(`qr/roundtrip ${ecc} v${sym.version}: every block's syndromes are zero`, back.clean)
    check(`qr/roundtrip ${ecc} v${sym.version}: codewords match the encoder`,
      back.codewords, Array.from(qr.dataCodewords(new TextEncoder().encode(payload), sym.version, ecc)))
  }
}

// A payload past the largest symbol must throw, not truncate.
let threw = false
try { qr.encodeQr('x'.repeat(600)) } catch { threw = true }
ok('qr/overflow: an oversized payload throws rather than truncating', threw)

// Structure, checked without reference to the data path.
{
  const sym = qr.encodeQr('https://homehive.live/homes/del-rio', { ecc: 'M' })
  const m = sym.modules
  const n = sym.size
  check('qr/structure: size is 4v+17', n, sym.version * 4 + 17)

  const eye = [
    [1, 1, 1, 1, 1, 1, 1], [1, 0, 0, 0, 0, 0, 1], [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 1, 1, 1, 0, 1], [1, 0, 1, 1, 1, 0, 1], [1, 0, 0, 0, 0, 0, 1],
    [1, 1, 1, 1, 1, 1, 1],
  ]
  const finderAt = (r0, c0) => eye.every((row, r) => row.every((v, c) => m[r0 + r][c0 + c] === v))
  ok('qr/structure: top-left finder', finderAt(0, 0))
  ok('qr/structure: top-right finder', finderAt(0, n - 7))
  ok('qr/structure: bottom-left finder', finderAt(n - 7, 0))

  let timing = true
  for (let i = 8; i < n - 8; i++) {
    if (m[6][i] !== (i % 2 === 0 ? 1 : 0)) timing = false
    if (m[i][6] !== (i % 2 === 0 ? 1 : 0)) timing = false
  }
  ok('qr/structure: both timing patterns alternate', timing)
  ok('qr/structure: the dark module is dark', m[n - 8][8] === 1)

  // The format bits must read back identically from both copies.
  const bits = qr.formatBits(sym.ecc, sym.mask)
  let copy1 = 0
  for (let i = 0; i <= 5; i++) copy1 |= m[8][i] << i
  copy1 |= m[8][7] << 6
  copy1 |= m[8][8] << 7
  copy1 |= m[7][8] << 8
  for (let i = 9; i <= 14; i++) copy1 |= m[14 - i][8] << i
  let copy2 = 0
  for (let i = 0; i <= 7; i++) copy2 |= m[n - 1 - i][8] << i
  for (let i = 8; i <= 14; i++) copy2 |= m[8][n - 15 + i] << i
  check('qr/structure: format copy 1 matches', copy1, bits)
  check('qr/structure: format copy 2 matches', copy2, bits)

  const svg = qr.qrToSvg(sym, { px: 240 })
  ok('qr/svg: carries a quiet zone of 4 modules',
    svg.includes(`viewBox="0 0 ${n + 8} ${n + 8}"`), svg.slice(0, 120))
  ok('qr/svg: one path, not one rect per module', (svg.match(/<path/g) || []).length === 1)
}

// ── The penalty function itself, against hand-computed answers ───────────────
// The mask is only as good as the score that chose it, and the score is four
// rules that are easy to get subtly wrong (off-by-one on run length, 2×2 blocks
// counted once per block or once per module). Two matrices pin it down.
{
  const n = 21
  const blankM = Array.from({ length: n }, () => Array.from({ length: n }, () => 0))
  // All light. Rule 1: every one of the 42 lines is a run of 21 → 3 for the
  // fifth module, +1 for each of the 16 after it = 19 × 42 = 798. Rule 2: the
  // 20×20 top-left corners of a uniform grid = 400 × 3 = 1200. Rule 3: a
  // uniform field holds no 1:1:3:1:1 run = 0. Rule 4: 0% dark is 50 points
  // from half, which is ten 5% steps = 100.
  check('qr/penalty: an all-light 21×21 scores 798+1200+0+100', qr.penalty(blankM), 2098)

  const checker = Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => (r + c) % 2))
  // A checkerboard trips nothing: no run reaches five, no 2×2 is uniform, no
  // finder lookalike exists, and 221/441 dark is 50.1%.
  check('qr/penalty: a checkerboard scores nothing', qr.penalty(checker), 0)

  // Rule 3 in isolation: on a checkerboard, overwrite one row with the finder
  // lookalike plus its four light modules, and the only new rule-3 hit is that
  // one. The other rules move too, so the assertion is that the score rises by
  // at least the 40 rule 3 charges.
  const withFinder = checker.map(r => [...r])
  const row = 10
  const stamp = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
  stamp.forEach((v, i) => { withFinder[row][i] = v })
  ok('qr/penalty: a finder lookalike costs at least 40',
    qr.penalty(withFinder) - qr.penalty(checker) >= 40,
    `delta ${qr.penalty(withFinder) - qr.penalty(checker)}`)
}

// The mask really is chosen by penalty: the encoder's own eight candidate
// scores must have their minimum at the mask it picked.
for (const text of [
  'https://homehive.live/g/k3f9p2',
  'https://homehive.live/homes/del-rio?utm_source=flyer&utm_medium=print&utm_campaign=mu-board',
  'a',
]) {
  for (const ecc of ['L', 'M']) {
    const sym = qr.encodeQr(text, { ecc })
    ok(`qr/mask ${ecc} v${sym.version}: the chosen mask is the minimum`,
      sym.maskScores.length === 8 && sym.maskScores[sym.mask] === Math.min(...sym.maskScores),
      `scores ${sym.maskScores.join(',')} chose ${sym.mask}`)
  }
}

// ─── 3. TRACKED LINKS ─────────────────────────────────────────────────────────

const SITE = 'https://homehive.live'

ok('links/channels: every channel has a distinct id', new Set(CHANNELS.map(c => c.id)).size === CHANNELS.length)
ok('links/channels: every channel names a utm_source and utm_medium',
  CHANNELS.every(c => c.utm_source && c.utm_medium))

// The link a flyer prints and the bucket the dashboard groups by are the same
// string. /admin/marketing buckets on utm_source, so a channel whose source
// drifts is a channel that reads as zero.
{
  const url = buildTrackedUrl({
    siteUrl: SITE, path: '/homes/del-rio', channel: 'flyer',
    campaign: 'mu-board-2026-12', content: 'tear-off',
  })
  const q = new URL(url).searchParams
  check('links/url: source comes from the channel', q.get('utm_source'), channelById('flyer').utm_source)
  check('links/url: medium comes from the channel', q.get('utm_medium'), channelById('flyer').utm_medium)
  check('links/url: campaign is carried verbatim', q.get('utm_campaign'), 'mu-board-2026-12')
  check('links/url: content is carried verbatim', q.get('utm_content'), 'tear-off')
  check('links/url: path is preserved', new URL(url).pathname, '/homes/del-rio')
}

// A path that already carries a query must keep it.
{
  const url = buildTrackedUrl({ siteUrl: SITE, path: '/homes?beds=4', channel: 'instagram', campaign: 'ig-bio' })
  const q = new URL(url).searchParams
  check('links/url: an existing query parameter survives', q.get('beds'), '4')
  check('links/url: and the campaign is still added', q.get('utm_campaign'), 'ig-bio')
}

// A trailing slash on the site URL must not double up.
ok('links/url: no double slash from a trailing-slash site URL',
  !buildTrackedUrl({ siteUrl: 'https://homehive.live/', path: '/homes', channel: 'flyer', campaign: 'x' })
    .includes('live//'))

check('links/utm: a label becomes a safe slug',
  normaliseUtm('MU Board — Fall \'27 !!'), 'mu-board-fall-27')
check('links/utm: an empty label survives as empty', normaliseUtm('   '), '')
check('links/campaign: slug carries the channel and the month',
  campaignSlug({ label: 'MU Board', channel: 'flyer', today: '2026-12-07' }), 'flyer-mu-board-2026-12')
ok('links/campaign: slug is URL-safe', /^[a-z0-9-]+$/.test(
  campaignSlug({ label: 'Partner: ASU Off-Campus Fair!', channel: 'partner', today: '2026-12-07' })))

ok('links/shortcode: stable for the same campaign',
  shortCodeOf('flyer-mu-board-2026-12') === shortCodeOf('flyer-mu-board-2026-12'))
ok('links/shortcode: differs across campaigns',
  shortCodeOf('flyer-mu-board-2026-12') !== shortCodeOf('flyer-mu-board-2026-11'))

// Performance: views and leads are matched to a campaign by utm_campaign, and
// a campaign nobody has reached yet reads zero rather than being dropped.
{
  const rows = rollupPerformance({
    campaigns: [
      { id: 'a', utm_campaign: 'flyer-mu-board-2026-12' },
      { id: 'b', utm_campaign: 'ig-bio-2026-12' },
      { id: 'c', utm_campaign: 'never-posted' },
    ],
    views: [
      { utm_campaign: 'flyer-mu-board-2026-12', session_id: 's1', created_at: '2026-12-01T10:00:00Z' },
      { utm_campaign: 'flyer-mu-board-2026-12', session_id: 's1', created_at: '2026-12-02T10:00:00Z' },
      { utm_campaign: 'flyer-mu-board-2026-12', session_id: 's2', created_at: '2026-12-03T10:00:00Z' },
      { utm_campaign: 'ig-bio-2026-12', session_id: 's3', created_at: '2026-12-03T10:00:00Z' },
      { utm_campaign: null, session_id: 's9', created_at: '2026-12-03T10:00:00Z' },
    ],
    leads: [
      { utm_campaign: 'flyer-mu-board-2026-12', created_at: '2026-12-02T11:00:00Z' },
      { utm_campaign: 'FLYER-MU-BOARD-2026-12', created_at: '2026-12-02T12:00:00Z' },
    ],
  })
  const byId = Object.fromEntries(rows.map(r => [r.id, r]))
  check('links/perf: views counted per campaign', byId.a.views, 3)
  check('links/perf: visitors are unique sessions, not a sum of days', byId.a.visitors, 2)
  check('links/perf: leads counted per campaign, case-insensitively', byId.a.leads, 2)
  check('links/perf: an untouched campaign reads zero and is kept', [byId.c.views, byId.c.leads], [0, 0])
  check('links/perf: a view with no campaign belongs to nobody', byId.b.views, 1)
  check('links/perf: last touch is the most recent event', byId.a.lastTouch, '2026-12-03T10:00:00Z')
  check('links/perf: a campaign with no traffic has no last touch', byId.c.lastTouch, null)
}

// ─── 4. DISTRIBUTION MATERIALS ────────────────────────────────────────────────

ok('materials: every material has a distinct id', new Set(MATERIALS.map(m => m.id)).size === MATERIALS.length)
ok('materials: every material declares a paper size and a per-sheet count',
  MATERIALS.every(m => m.paper && m.perSheet >= 1))
ok('materials: a listing material is marked as needing a listing',
  materialById('flyer').needsListing === true)
ok('materials: the landlord pitch needs no listing',
  materialById('landlord-pitch').needsListing === false)

// Tear-off tabs: the count on the sheet is what the sheet can actually hold.
check('materials: a flyer prints 8 tear-off tabs', tearOffCount('flyer'), 8)
check('materials: a half-sheet prints none', tearOffCount('half-sheet'), 0)

// Copy blocks say nothing the listing row does not carry. This is the same
// rule /admin/promo is built on, and the reason a missing price is a missing
// line rather than an estimate.
{
  const full = {
    name: 'Del Rio', slug: 'del-rio', price: 750, beds: 4, baths: 2,
    asu_distance: 1.2, rental_mode: 'by_room', available: 2,
    utilities_included: true, available_from: '2027-08-01',
  }
  const blocks = buildCopyBlocks({ listing: full, url: `${SITE}/homes/del-rio`, today: '2026-12-07' })
  ok('materials/copy: every block carries the tracked link',
    blocks.every(b => b.text.includes(`${SITE}/homes/del-rio`)))
  ok('materials/copy: the price is printed when the row has one',
    blocks.every(b => b.text.includes('750')))
  ok('materials/copy: rooms-open scarcity only from the column',
    blocks.some(b => b.text.includes('2 rooms open')))

  const bare = { name: 'Unknown House', slug: 'unknown', price: null, beds: null, baths: null,
    asu_distance: 0, rental_mode: null, available: null, utilities_included: null, available_from: null }
  const bareBlocks = buildCopyBlocks({ listing: bare, url: `${SITE}/homes/unknown`, today: '2026-12-07' })
  ok('materials/copy: no price invented when the row has none',
    bareBlocks.every(b => !/\$\s*\d/.test(b.text)))
  ok('materials/copy: asu_distance of 0 is unset, not "on campus"',
    bareBlocks.every(b => !b.text.toLowerCase().includes('mile') && !b.text.toLowerCase().includes('to asu')))
  ok('materials/copy: no scarcity claim without a room count',
    bareBlocks.every(b => !b.text.includes('rooms open') && !/going fast/i.test(b.text)))
  ok('materials/copy: a listing with nothing still produces a usable block',
    bareBlocks.every(b => b.text.includes('Unknown House') && b.text.length > 40))
}

// ─── 5. LANDLORD REACH ────────────────────────────────────────────────────────

const TODAY = '2026-12-07'
const daysAgo = (n) => {
  const d = new Date(`${TODAY}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString()
}

// The central claim: "never distributed" counts only listings a student can
// open. A rented or inactive listing is not a gap.
{
  const r = landlordReach({
    landlord: { id: 'L1', email: 'owner@example.com', full_name: 'Ada Owner', plan_active: true },
    listings: [
      { id: 'p1', slug: 'a', name: 'A', public: true },
      { id: 'p2', slug: 'b', name: 'B', public: true },
      { id: 'p3', slug: 'c', name: 'C', public: false },
    ],
    campaigns: [{ property_id: 'p1', channel: 'flyer', created_at: daysAgo(3) }],
    views: [{ property_slug: 'a', session_id: 's1', created_at: daysAgo(2) }],
    leads: [],
    shareSends: [],
    today: TODAY,
  })
  check('reach: live listings counted', r.liveListings, 2)
  check('reach: only live listings can be undistributed', r.undistributed, 1)
  check('reach: the gap names the listing', r.undistributedNames, ['B'])
  check('reach: channels covered are the distinct channels used', r.channels, ['flyer'])
  check('reach: days since the last push', r.daysSinceLastPush, 3)
  ok('reach: a landlord pushed 3 days ago is not stale', r.isStale === false)
}

// A landlord with live listings and nothing ever done for them is the whole
// point of the board: they must rank first and say so.
{
  const board = reachBoard({
    landlords: [
      { id: 'L1', email: 'a@x.com', full_name: 'Pushed Recently', plan_active: true },
      { id: 'L2', email: 'b@x.com', full_name: 'Never Pushed', plan_active: true },
      { id: 'L3', email: 'c@x.com', full_name: 'No Live Listings', plan_active: true },
      { id: 'L4', email: 'd@x.com', full_name: 'Gone Stale', plan_active: true },
    ],
    listings: [
      { id: 'p1', slug: 'a', name: 'A', public: true, landlord_id: 'L1' },
      { id: 'p2', slug: 'b', name: 'B', public: true, landlord_id: 'L2' },
      { id: 'p3', slug: 'c', name: 'C', public: false, landlord_id: 'L3' },
      { id: 'p4', slug: 'd', name: 'D', public: true, landlord_id: 'L4' },
    ],
    campaigns: [
      { property_id: 'p1', landlord_id: 'L1', channel: 'flyer', created_at: daysAgo(2) },
      { property_id: 'p4', landlord_id: 'L4', channel: 'flyer', created_at: daysAgo(REACH_STALE_DAYS + 5) },
    ],
    views: [],
    leads: [],
    shareSends: [],
    today: TODAY,
  })
  check('reach/board: the never-pushed landlord ranks first', board[0].landlordId, 'L2')
  check('reach/board: and the reason is named', board[0].headline.includes('never'), true)
  ok('reach/board: a landlord with no live listing is not accused of a gap',
    board.find(b => b.landlordId === 'L3').undistributed === 0)
  ok('reach/board: a stale landlord is flagged stale',
    board.find(b => b.landlordId === 'L4').isStale === true)
  ok('reach/board: a freshly pushed landlord is neither stale nor a gap',
    board.find(b => b.landlordId === 'L1').isStale === false &&
    board.find(b => b.landlordId === 'L1').undistributed === 0)
  ok('reach/board: every row carries a headline an admin can act on',
    board.every(b => typeof b.headline === 'string' && b.headline.length > 10))
}

// A share kit already sent today must not be offered again as "never contacted".
{
  const r = landlordReach({
    landlord: { id: 'L1', email: 'a@x.com', full_name: 'A', plan_active: true },
    listings: [{ id: 'p1', slug: 'a', name: 'A', public: true }],
    campaigns: [],
    views: [],
    leads: [],
    shareSends: [{ sent_at: daysAgo(1) }],
    today: TODAY,
  })
  check('reach: the last share-kit send is reported', r.daysSinceShareKit, 1)
  ok('reach: a kit sent yesterday blocks a same-week resend', r.canSendShareKit === false)
}
{
  const r = landlordReach({
    landlord: { id: 'L1', email: 'a@x.com', full_name: 'A', plan_active: true },
    listings: [{ id: 'p1', slug: 'a', name: 'A', public: true }],
    campaigns: [], views: [], leads: [],
    shareSends: [{ sent_at: daysAgo(40) }],
    today: TODAY,
  })
  ok('reach: a kit sent 40 days ago may be sent again', r.canSendShareKit === true)
}
{
  const r = landlordReach({
    landlord: { id: 'L1', email: null, full_name: 'A', plan_active: true },
    listings: [{ id: 'p1', slug: 'a', name: 'A', public: true }],
    campaigns: [], views: [], leads: [], shareSends: [], today: TODAY,
  })
  ok('reach: a landlord with no address cannot be sent a kit', r.canSendShareKit === false)
}

// ─── 4. THE COLUMNS THE GROWTH ROUTES ASK POSTGRES FOR ───────────────────────
//
// The reach board shipped broken for one reason: it selected
// `properties.landlord_id`, a column that does not exist — the table names its
// owner `owner_id`. Nothing above could catch that, because every test here
// hands the engine rows it built itself. The engine was right, the query was
// wrong, and the whole page rendered one red line instead of a board.
//
// So the route files are read as text and every `properties` column they name
// is checked against the `Property` type in `src/lib/properties.ts`, which is
// this repo's declaration of that table. A typo now fails here instead of in
// front of an admin.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const propertySrc = readFileSync('src/lib/properties.ts', 'utf8')
const typeStart = propertySrc.indexOf('export type Property = {')
const propertyType = propertySrc.slice(typeStart, propertySrc.indexOf('\n}', typeStart))
const KNOWN = new Set(
  [...propertyType.matchAll(/^ {2}([a-z_][a-z0-9_]*)\s*[?:]/gm)].map(m => m[1]),
)
// Columns the table carries that the shared `Property` type does not.
for (const extra of ['archived_at', 'show_when_rented', 'marketing_enabled']) KNOWN.add(extra)

ok('schema: the Property type parsed', KNOWN.size > 20, `${KNOWN.size} columns`)
ok('schema: properties owns `owner_id`, never `landlord_id`',
  KNOWN.has('owner_id') && !KNOWN.has('landlord_id'))

const growthDir = 'src/app/api/admin/growth'
const routeFiles = []
for (const entry of readdirSync(growthDir, { withFileTypes: true })) {
  if (entry.isDirectory()) routeFiles.push(join(growthDir, entry.name, 'route.ts'))
  else if (entry.name.endsWith('.ts')) routeFiles.push(join(growthDir, entry.name))
}

let columnsChecked = 0
for (const file of routeFiles) {
  let src
  try { src = readFileSync(file, 'utf8') } catch { continue }
  const label = file.replace(growthDir + '/', '')

  // Every select list handed to a `properties` query: the shared
  // `publicListings(...)` helper, a literal `.from('properties').select(...)`,
  // or the module-level constant those helpers are handed.
  const selects = [
    ...src.matchAll(/publicListings\(\s*`([^`]*)`/g),
    ...src.matchAll(/from\('properties'\)[\s\S]{0,200}?\.select\(\s*`([^`]*)`/g),
    ...src.matchAll(/const\s+LISTING_SELECT\s*=\s*`([^`]*)`/g),
  ]
  for (const [, list] of selects) {
    for (const col of list.split(',').map(c => c.trim()).filter(Boolean)) {
      // `alias:column` — PostgREST renames; the real column is on the right.
      const real = col.includes(':') ? col.split(':')[1].trim() : col
      if (real.includes('(')) continue // an embedded relation, not a column
      columnsChecked++
      ok(`schema: ${label} selects properties.${real}`,
        KNOWN.has(real), 'no such column on properties')
    }
  }

  // `owner_plan_active` gates LEADS, never visibility — a listing publishes
  // free. A growth surface filtering on it would under-report what is live and
  // tell an admin that a published listing is nothing to promote.
  ok(`schema: ${label} does not gate reach on owner_plan_active`,
    !/(?:eq|is)\(\s*'owner_plan_active'|owner_plan_active\s*===\s*true/.test(src))
}

ok('schema: the growth routes were actually read', columnsChecked > 10, `${columnsChecked} columns`)

// ─── REPORT ───────────────────────────────────────────────────────────────────

console.log(`\n✓ ${pass.length} passed`)
if (fail.length) {
  console.log(`\n✗ ${fail.length} FAILED`)
  for (const f of fail) console.log(`   ${f}`)
  process.exit(1)
}
console.log('')
