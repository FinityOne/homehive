/**
 * Proves the home page's voices section is honest about what it is showing.
 *
 * The section has two states and only one of them is safe by construction. Real
 * rows from `public.testimonials` carry consent in the row itself — the table's
 * check constraint will not let a row be approved without it. The other state
 * draws invented copy, and the single thing that keeps invented copy on the
 * right side of the line (16 CFR Part 465, in force Oct 2024) is that the page
 * says so. That marking is deletable by any well-meaning redesign, so it is
 * asserted here:
 *
 *   1. The illustrative set still obeys the three writing rules — surname
 *      initial, no figure inside the quotation marks, nothing that reads as
 *      stock copy. (`verify:content` checks the same set from the other side,
 *      through `weeklyContent.ts`; both now read one array.)
 *   2. `resolveHomeVoices()` switches completely on the first real row. Not
 *      partially, not topped up — a section containing one real person's words
 *      must never be the section wearing the "illustrative" badge.
 *   3. The home page actually renders the note and the badge, and does so
 *      *conditionally on* `illustrative`, so neither can be stranded on real
 *      quotes or dropped from invented ones.
 *   4. The server page emits `Review` structured data only when the quotes are
 *      real. There is no way to mark a JSON-LD review as illustrative, so for
 *      invented copy the only correct amount of markup is none.
 *
 * Run: npm run verify:testimonials
 */
import { readFileSync } from 'node:fs'

const {
  ILLUSTRATIVE_TESTIMONIALS, ILLUSTRATIVE_NOTE, ILLUSTRATIVE_BADGE,
  resolveHomeVoices, initialOf, VOICE_LIMIT,
} = await import('../src/lib/testimonials.ts')

const pass = []
const fail = []
const ok = (name, cond, detail = '') => {
  ;(cond ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}
const eq = (name, got, want) =>
  ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

const client = readFileSync(new URL('../src/app/(marketing)/HomePageClient.tsx', import.meta.url), 'utf8')
const server = readFileSync(new URL('../src/app/(marketing)/page.tsx', import.meta.url), 'utf8')

// ─── 1. THE INVENTED SET ──────────────────────────────────────────────────────
// A figure in a quote is a testimonial pretending to be data. Same shape the
// content calendar guards, repeated here because these are now also published
// on the highest-traffic page on the site.
const STAT_SHAPE = /(\$\s?\d|\d+\s?%|\b\d{2,}\b|\b\d+(\.\d+)?\s?(x|times)\b)/i

ok('voices/enough for the section', ILLUSTRATIVE_TESTIMONIALS.length >= VOICE_LIMIT,
  `${ILLUSTRATIVE_TESTIMONIALS.length} available, section shows ${VOICE_LIMIT}`)

for (const t of ILLUSTRATIVE_TESTIMONIALS) {
  const who = t.name ?? '(unnamed)'
  ok(`voices/${who}: name is "First X."`, /^[A-Z][a-zA-Z]+ [A-Z]\.$/.test(t.name), t.name)
  ok(`voices/${who}: quote states no figure`, (t.quote.match(STAT_SHAPE) ?? []).length === 0,
    (t.quote.match(STAT_SHAPE) ?? []).join(', '))
  ok(`voices/${who}: names something specific`,
    !/great service|highly recommend|5 stars|amazing platform|game changer|best site/i.test(t.quote))
}

// ─── 2. THE SWITCH ────────────────────────────────────────────────────────────
const illustrative = resolveHomeVoices([])
ok('switch/no rows falls back to the invented set', illustrative.illustrative === true)
eq('switch/falls back to exactly the section size', illustrative.items.length, VOICE_LIMIT)

const oneRealRow = [{
  id: 'a', author_name: 'Sam P.', author_detail: 'Nursing ’27', author_area: 'Tempe',
  audience: 'student', quote: 'A real quote, long enough to be a sentence a person would actually say out loud.',
  property_slug: null,
}]
const real = resolveHomeVoices(oneRealRow)
ok('switch/one real row ends the fallback', real.illustrative === false)
eq('switch/one real row is shown alone, never topped up', real.items.length, 1)
ok('switch/the real quote is the one rendered', real.items[0].quote.startsWith('A real quote'))

// A row whose quote is blank is not a quote.
ok('switch/a blank quote does not count as real',
  resolveHomeVoices([{ ...oneRealRow[0], quote: '   ' }]).illustrative === true)

eq('switch/monogram is the first letter', initialOf('maya r.'), 'M')

// ─── 3. THE PAGE SAYS SO ──────────────────────────────────────────────────────
ok('page/renders the voices section', client.includes('<Voices items={voices}'))
ok('page/the note constant is rendered, not retyped', client.includes('{ILLUSTRATIVE_NOTE}'))
ok('page/the badge constant is rendered, not retyped', client.includes('{ILLUSTRATIVE_BADGE}'))
ok('page/the note is conditional on illustrative',
  /illustrative\s*&&\s*<p className="voices-note">/.test(client),
  'the disclosure must appear for invented copy and only for it')
ok('page/the badge is conditional on illustrative',
  /illustrative\s*&&\s*<span className="voices-badge">/.test(client))
ok('page/the heading does not claim a student spoke when the quotes are invented',
  /illustrative \? 'What a search here looks like' : 'What students say'/.test(client),
  'an invented-quote heading may describe the search, never attribute speech')

// The label itself must stay a label. "Sample", "example" and "demo" are the
// words this drifts into, and none of them tell a visitor the quotes are not
// from real people.
ok('label/says it is not real quotes', /not quotes from real students/i.test(ILLUSTRATIVE_NOTE))
ok('label/badge says it too', /not real quotes/i.test(ILLUSTRATIVE_BADGE))
ok('label/is long enough to be read as a disclosure', ILLUSTRATIVE_NOTE.length >= 80,
  `${ILLUSTRATIVE_NOTE.length} chars`)

// ─── 4. STRUCTURED DATA ───────────────────────────────────────────────────────
ok('schema/Review is emitted only for real quotes',
  /!voices\.illustrative && voices\.items\.length > 0/.test(server),
  'JSON-LD has no way to mark a review as illustrative')
ok('schema/no invented star rating', !/(reviewRating|ratingValue|aggregateRating)\s*:/.test(server),
  'HomeHive collects no ratings; a 5/5 to win a rich result is the same lie as the quote')
ok('schema/the home page reads approved rows', server.includes('getApprovedTestimonials(publicDb)'))

// ─── 5. ONE COPY OF THE QUOTES ────────────────────────────────────────────────
const weekly = readFileSync(new URL('../src/lib/weeklyContent.ts', import.meta.url), 'utf8')
ok('one-source/weeklyContent imports the set rather than keeping a second copy',
  weekly.includes("from './testimonials'") && !/^\s*name: '[A-Z][a-z]+ [A-Z]\.',$/m.test(weekly),
  'two arrays of the same eight quotes drift the moment one is edited')

// ─── REPORT ───────────────────────────────────────────────────────────────────
if (fail.length) {
  console.error(`\n❌ ${fail.length} check${fail.length === 1 ? '' : 's'} failed\n`)
  for (const f of fail) console.error(`   • ${f}`)
  console.error(`\n   ${pass.length} passed\n`)
  process.exit(1)
}
console.log(`\n✅ ${pass.length} checks passed`)
console.log('   Home page voices verified: invented quotes carry their label, a real')
console.log('   quote replaces them outright, and only real ones reach structured data.\n')
