/**
 * Proves the weekly content calendar only ever posts fenced fiction.
 *
 * Worth a script because this is the one module in the repo whose *job* is to
 * state things that are not counted from rows, and the thing that makes that
 * defensible is not the numbers themselves — it is the fence. Three failures
 * are possible here and none of them are visible by reading a card:
 *
 *   1. **A number written outside `PROMO_FIGURES`.** Somebody adds a variant
 *      next semester with "500+ landlords" typed into the sentence. It now
 *      cannot be changed in one place, it will contradict the figure list the
 *      page prints, and the whole claim in the module header — that every
 *      invented figure lives in one constant — is quietly false. This is the
 *      check the file exists for.
 *   2. **A figure inside a testimonial.** The module's rule 2 says a quote may
 *      describe the experience but may never carry a statistic, because a
 *      number in quotation marks is a testimonial pretending to be data. That
 *      is a line a well-meaning edit crosses easily.
 *   3. **A card that does not lay out.** The renderer is Canvas 2D, and the PNG
 *      is exported unseen at the moment it is downloaded, so a card with text
 *      off the edge — or with a body region that drew nothing at all — goes
 *      out looking deliberate. Section 9 runs `drawCard` against a recording
 *      canvas (`scripts/canvas-stub.mjs`) and asserts the result, which is how
 *      both of the layout bugs this file now guards were found: the square
 *      card dropped its whole body, and the square stat tiles drew their
 *      figures without their labels.
 *
 * It also pins the UTM contract, because a mistagged post is invisible on
 * /admin/marketing — which means the posting looks like it is not working and
 * gets stopped.
 *
 * Run: npm run verify:content
 */
const {
  PROMO_FIGURES, TESTIMONIALS, WEEK, CONTENT_CHANNELS, CONTENT_HASHTAGS,
  buildContentPost, buildWeek, contentUrl, contentCampaign, contentFilename,
  figuresIn, angleFor, pathForDay, isoWeekLabel,
} = await import('../src/lib/weeklyContent.ts')

const pass = []
const fail = []
const ok = (name, cond, detail = '') => {
  ;(cond ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want),
  `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

const DAYS = [0, 1, 2, 3, 4, 5, 6]
const SITE = 'https://homehive.live'
const SEEDS = [1, 2, 7, 42, 1234, 99999, 2026]

/** Every post this module can produce, across the seeds above. */
const everyPost = SEEDS.flatMap(seed =>
  buildWeek({ seed, siteUrl: SITE, channel: 'facebook', campaign: 'content-test' }))

// ─── 1. THE WEEK IS WHOLE ─────────────────────────────────────────────────────

eq('week/covers all seven weekdays', WEEK.map(w => w.day).sort(), DAYS)
ok('week/no duplicate day', new Set(WEEK.map(w => w.day)).size === 7)

for (const w of WEEK) {
  ok(`week/${w.day} has an angle`, !!w.angle?.trim())
  ok(`week/${w.day} has a rationale`, (w.rationale ?? '').length > 30,
    'the plan has to be arguable, not just asserted')
  ok(`week/${w.day} kind is known`,
    ['explainer', 'stat', 'testimonial', 'steps', 'compare'].includes(w.kind), w.kind)
  eq(`week/angleFor(${w.day}) round-trips`, angleFor(w.day).angle, w.angle)
}

// Every day must offer more than one variant, or "shuffle" is a lie on that
// day and an admin posting weekly repeats themselves within a month.
for (const day of DAYS) {
  const post = buildContentPost({ day, seed: 1, url: SITE })
  ok(`week/${day} offers alternatives`, post.variants >= 2, `${post.variants} variant(s)`)
}

// ─── 2. NO NUMBER OUTSIDE THE FENCE ───────────────────────────────────────────
//
// A "statistic-shaped" token is a number wearing one of the marks that make it
// read as a measurement: a currency sign, a thousands comma, a trailing + or %,
// or a decimal point. Those must all be values from PROMO_FIGURES.
//
// Deliberately NOT flagged: a bare small integer. "a 9am lab", "a 2am phone
// call", "a 4-bed", "ten minutes" are prose, not claims, and a guard that
// failed on them would be turned off within a week. The cost of that choice is
// that a bare-integer statistic ("8 in 10") slips past the shape test — which
// is why the figure list is also asserted to be the only source of the copy's
// numbers below, and why `figuresIn` is what the page actually displays.

const STAT_SHAPE = /\$\d[\d,]*(?:\.\d+)?|\d[\d,]*\.\d+|\d{1,3}(?:,\d{3})+|\d+\s?%|\d[\d,]*\+/g
const FIGURE_VALUES = Object.values(PROMO_FIGURES)

/** Which of the fenced values contains this matched token. */
const coveredBy = token => FIGURE_VALUES.filter(v => v.includes(token))

for (const post of everyPost) {
  const surfaces = {
    headline: post.card.headline,
    subhead: post.card.subhead,
    rows: post.card.rows.flat().join(' ⋄ '),
    caption: post.caption,
  }
  for (const [where, text] of Object.entries(surfaces)) {
    // The tagged URL carries the campaign label, which is a number with no
    // claim attached to it. Strip links before looking for statistics.
    const prose = String(text).replace(/https?:\/\/\S+/g, '')
    for (const token of prose.match(STAT_SHAPE) ?? []) {
      ok(`fence/${post.dayName}/${where}: "${token}" is a PROMO_FIGURES value`,
        coveredBy(token).length > 0,
        'every figure a post states must be editable in one place')
    }
  }
}

// `figuresIn` is what the page shows an admin before they post. If it under-
// reports, the disclosure is wrong — which is worse than no disclosure.
eq('fence/figuresIn finds a quoted figure',
  figuresIn(`we have ${PROMO_FIGURES.listings} places`), [`listings: ${PROMO_FIGURES.listings}`])
eq('fence/figuresIn finds nothing in neutral prose',
  figuresIn('we have places near campus'), [])

for (const post of everyPost) {
  const quoted = figuresIn([post.card.headline, post.card.subhead, ...post.card.rows.flat()].join(' '))
  for (const q of quoted) {
    ok(`fence/${post.dayName}: card figure "${q}" is disclosed`,
      post.figuresUsed.includes(q),
      'the UI lists figuresUsed; a figure on the card and not in that list is undisclosed')
  }
}

// ─── 3. THE TESTIMONIALS ──────────────────────────────────────────────────────

ok('voices/enough of them', TESTIMONIALS.length >= 6,
  `${TESTIMONIALS.length} — Wednesday repeats inside a semester below about six`)
ok('voices/all distinct', new Set(TESTIMONIALS.map(t => t.quote)).size === TESTIMONIALS.length)

for (const t of TESTIMONIALS) {
  const who = t.name ?? '(unnamed)'
  // Rule 1: first name + surname initial. A full invented name is one search
  // away from either a real student who never said this, or an obvious fake.
  ok(`voices/${who}: name is "First X."`, /^[A-Z][a-zA-Z]+ [A-Z]\.$/.test(t.name), t.name)
  ok(`voices/${who}: has a course and year`, /’\d\d$/.test(t.study ?? ''), t.study)
  ok(`voices/${who}: has an area`, (t.area ?? '').length > 4, t.area)
  ok(`voices/${who}: quote is a sentence or two`,
    t.quote.length >= 60 && t.quote.length <= 230, `${t.quote.length} chars`)

  // Rule 2: the claim is about the experience, never about a figure.
  const stats = t.quote.match(STAT_SHAPE) ?? []
  ok(`voices/${who}: quote states no figure`, stats.length === 0, stats.join(', '))
  ok(`voices/${who}: quote makes no percentage claim`, !t.quote.includes('%'))

  // Rule 3: it names something specific. Checked as "not stock copy" — the
  // phrases below are what a generated testimonial reaches for.
  for (const stock of ['great service', 'highly recommend', '5 stars', 'amazing platform', 'game changer']) {
    ok(`voices/${who}: not stock copy (${stock})`, !t.quote.toLowerCase().includes(stock))
  }
}

// Wednesday is the only day that may attribute a quote; nothing else may put
// words in a student's mouth.
for (const post of everyPost) {
  const isWed = post.day === 3
  ok(`voices/${post.dayName}: quote only on the testimonial day`,
    !!post.card.quote === isWed,
    `kind=${post.card.kind}, quote=${post.card.quote ? 'yes' : 'no'}`)
  if (post.card.quote) {
    ok(`voices/${post.dayName}: quote is from the list`,
      TESTIMONIALS.some(t => t.quote === post.card.quote.quote))
    ok(`voices/${post.dayName}: caption attributes it`,
      post.caption.includes(post.card.quote.name) && post.caption.includes(post.card.quote.study),
      'an unattributed quote in a caption reads as our own claim')
  }
}

// ─── 4. IT FITS ON A CARD ─────────────────────────────────────────────────────
//
// Standing in for a layout test we cannot run headlessly. The caps are the
// lengths the renderer lays out without shrinking to its font floor: a 4-line
// headline or a 3-line list row is the failure these catch.

const CAPS = { headline: 58, subhead: 96, row: 92, statFigure: 14, statLabel: 34 }

for (const post of everyPost) {
  const d = `${post.dayName}/v${post.variant}`
  ok(`fit/${d}: headline ≤ ${CAPS.headline}`,
    post.card.headline.length <= CAPS.headline, `${post.card.headline.length}: ${post.card.headline}`)
  ok(`fit/${d}: subhead ≤ ${CAPS.subhead}`,
    post.card.subhead.length <= CAPS.subhead, `${post.card.subhead.length}: ${post.card.subhead}`)

  for (const row of post.card.rows) {
    if (post.card.kind === 'stat') {
      eq(`fit/${d}: stat row is figure+label`, row.length, 2)
      ok(`fit/${d}: figure "${row[0]}" ≤ ${CAPS.statFigure}`, row[0].length <= CAPS.statFigure)
      ok(`fit/${d}: label "${row[1]}" ≤ ${CAPS.statLabel}`, row[1].length <= CAPS.statLabel)
    } else if (post.card.kind === 'compare') {
      eq(`fit/${d}: compare row is heading+line`, row.length, 2)
      ok(`fit/${d}: compare heading ≤ 22`, row[0].length <= 22, row[0])
      ok(`fit/${d}: compare line ≤ 96`, row[1].length <= 96, `${row[1].length}: ${row[1]}`)
    } else {
      eq(`fit/${d}: list row is one line`, row.length, 1)
      ok(`fit/${d}: row ≤ ${CAPS.row}`, row[0].length <= CAPS.row, `${row[0].length}: ${row[0]}`)
    }
  }

  // The renderer draws at most 4 stat tiles, 2 compare panels and 5 list rows.
  const maxRows = post.card.kind === 'stat' ? 4 : post.card.kind === 'compare' ? 2 : 5
  ok(`fit/${d}: ${post.card.rows.length} rows ≤ ${maxRows} drawn`,
    post.card.rows.length <= maxRows,
    'a row past the renderer\'s cap is written and never shown')

  // A testimonial card draws no rows: the quote panel takes the whole body.
  if (post.card.kind === 'testimonial') eq(`fit/${d}: testimonial has no rows`, post.card.rows.length, 0)
}

// ─── 5. THE CAPTION ───────────────────────────────────────────────────────────

for (const seed of SEEDS) {
  for (const day of DAYS) {
    const url = contentUrl({ siteUrl: SITE, channel: 'facebook', campaign: 'c', day, path: pathForDay(day) })
    const withTags = buildContentPost({ day, seed, url, includeHashtags: true })
    const without = buildContentPost({ day, seed, url, includeHashtags: false })
    const d = `${withTags.dayName}/seed${seed}`

    ok(`caption/${d}: carries the tagged link`, withTags.caption.includes(url),
      'a caption with no link is a post with no way back to the site')
    ok(`caption/${d}: hashtags when asked`, withTags.caption.includes(CONTENT_HASHTAGS[0]))
    ok(`caption/${d}: no hashtags when not`,
      !CONTENT_HASHTAGS.some(h => without.caption.includes(h)))
    ok(`caption/${d}: no run of blank lines`, !/\n{3}/.test(withTags.caption),
      'feeds collapse them and the post reads as broken spacing')
    ok(`caption/${d}: short version carries the link`, withTags.shortCaption.includes(url))
    ok(`caption/${d}: short version is short`, withTags.shortCaption.length <= 320,
      `${withTags.shortCaption.length} — an X post or a story overlay cannot hold more`)
    ok(`caption/${d}: long version is postable`, withTags.caption.length <= 2200,
      `${withTags.caption.length}`)
    ok(`caption/${d}: starts with the hook`,
      withTags.caption.split('\n')[0].length > 20 && !withTags.caption.startsWith('http'),
      'the first line is all a feed shows before "see more"')
  }
}

// ─── 6. ATTRIBUTION ───────────────────────────────────────────────────────────
//
// /admin/marketing groups on the raw utm_source and detects Meta traffic by
// matching the words facebook / instagram / meta / fb. A source it does not
// recognise is traffic the dashboard cannot credit, so the posting looks dead.

for (const c of CONTENT_CHANNELS) {
  const u = new URL(contentUrl({ siteUrl: SITE, channel: c.key, campaign: 'content-2026-w10', day: 1 }))
  eq(`utm/${c.key}: source`, u.searchParams.get('utm_source'), c.source)
  eq(`utm/${c.key}: medium`, u.searchParams.get('utm_medium'), 'content_calendar')
  eq(`utm/${c.key}: campaign`, u.searchParams.get('utm_campaign'), 'content-2026-w10')
  eq(`utm/${c.key}: content is the weekday`, u.searchParams.get('utm_content'), 'monday')
  ok(`utm/${c.key}: source is lowercase`, c.source === c.source.toLowerCase(),
    'the dashboard groups on the raw string — "Facebook" and "facebook" become two channels')
}

ok('utm/meta channels are detectable',
  ['facebook', 'instagram'].every(k => {
    const s = CONTENT_CHANNELS.find(c => c.key === k).source.toLowerCase()
    return s.includes('facebook') || s.includes('instagram') || s.includes('meta') || s === 'fb'
  }),
  'isMetaSource() in /admin/marketing matches on these words')

// The medium is what separates this surface from /admin/promo's group posts.
ok('utm/medium differs from the listing poster',
  new URL(contentUrl({ siteUrl: SITE, channel: 'facebook', campaign: 'c', day: 0 }))
    .searchParams.get('utm_medium') !== 'group_post')

// Thursday is written at the person with a room to fill; sending them to the
// student browse page wastes the click.
eq('utm/landlord day lands on the listing pitch', pathForDay(4), '/list-your-place')
for (const day of DAYS.filter(d => d !== 4)) {
  eq(`utm/day ${day} lands on browse`, pathForDay(day), '/homes')
}

eq('utm/week label', isoWeekLabel('2026-01-01'), '2026-w01')
ok('utm/week label sorts', isoWeekLabel('2026-03-01') > isoWeekLabel('2026-02-01'))
ok('utm/campaign is week-shaped', /^content-\d{4}-w\d{2}$/.test(contentCampaign('2026-12-08')),
  contentCampaign('2026-12-08'))

// ─── 7. SHUFFLE ───────────────────────────────────────────────────────────────

// Same seed, same post — otherwise an admin cannot get back the version they
// were happy with.
for (const day of DAYS) {
  const a = buildContentPost({ day, seed: 777, url: SITE })
  const b = buildContentPost({ day, seed: 777, url: SITE })
  eq(`shuffle/day ${day} is deterministic`, a.caption, b.caption)
}

// Shuffling must not move all seven days in lockstep: if every day picked the
// same index of its own bank, the "week" would only ever have two states.
const lockstep = SEEDS.map(seed =>
  buildWeek({ seed, siteUrl: SITE, channel: 'facebook', campaign: 'c' })
    .map(p => p.variant).join(''))
ok('shuffle/days move independently', new Set(lockstep).size > 2,
  `variant patterns seen: ${[...new Set(lockstep)].join(' ')}`)

// Every variant of every day has to be reachable, or copy is written and never
// posted. 400 seeds is far more than an admin will ever press shuffle.
for (const day of DAYS) {
  const total = buildContentPost({ day, seed: 1, url: SITE }).variants
  const seen = new Set()
  for (let s = 1; s <= 400; s++) seen.add(buildContentPost({ day, seed: s, url: SITE }).variant)
  eq(`shuffle/day ${day} reaches all ${total} variants`, seen.size, total)
}

// Wednesday must reach every voice, for the same reason.
const voicesSeen = new Set()
for (let s = 1; s <= 800; s++) {
  voicesSeen.add(buildContentPost({ day: 3, seed: s, url: SITE }).card.quote.name)
}
eq('shuffle/Wednesday reaches every voice', voicesSeen.size, TESTIMONIALS.length)

// ─── 8. FILENAMES ─────────────────────────────────────────────────────────────
//
// Seven files land in one Downloads folder at once, so the name has to say
// which day and which shape it is without opening it.

const names = new Set()
for (const post of buildWeek({ seed: 5, siteUrl: SITE, channel: 'facebook', campaign: 'c' })) {
  for (const size of [{ w: 1080, h: 1350 }, { w: 1080, h: 1080 }, { w: 1080, h: 1920 }]) {
    const f = contentFilename(post, size)
    ok(`file/${f}: is a png`, f.endsWith('.png'))
    ok(`file/${f}: names the day`, f.includes(post.dayName.toLowerCase()))
    ok(`file/${f}: names the size`, f.includes(`${size.w}x${size.h}`))
    ok(`file/${f}: filesystem safe`, /^[a-z0-9._-]+$/.test(f), f)
    names.add(f)
  }
}
eq('file/21 distinct names for 7 days × 3 sizes', names.size, 21)

// ─── 9. THE CARD ACTUALLY LAYS OUT ────────────────────────────────────────────
//
// `drawCard` is Canvas 2D and the export happens unseen, so the two failures
// that matter are invisible until an admin posts a broken card:
//
//   • text running off the edge or under the footer band, and
//   • a body region that silently draws *nothing*, because every one of
//     `drawStatGrid`, `drawCompare` and `drawList` returns early when the space
//     it is given is too small. That early return is correct — a half-drawn row
//     is worse than none — but it means a layout regression shows up as a card
//     with a headline and a blank middle, which looks deliberate.
//
// Run against two font metrics: a normal one, and a deliberately wide one that
// stands in for the fallback stack when Google Fonts is blocked.

const { makeStubCanvas } = await import('./canvas-stub.mjs')
const { drawCard, CARD_SIZES, CARD_THEMES } = await import('../src/app/(app)/admin/content/drawCard.ts')

eq('render/three sizes offered', CARD_SIZES.length, 3)
ok('render/portrait is 1080×1350',
  CARD_SIZES.some(s => s.w === 1080 && s.h === 1350), 'the only shape a feed serves uncropped')
for (const s of CARD_SIZES) {
  ok(`render/${s.key} is 1080 wide`, s.w === 1080, `${s.w}`)
}

/** Does any drawn string contain this fragment? */
const drawn = (texts, fragment) => {
  const needle = fragment.slice(0, 14).toLowerCase()
  return texts.some(t => t.text.toLowerCase().includes(needle))
}

const METRICS = [{ em: 0.52, label: 'normal' }, { em: 0.74, label: 'wide fallback' }]
const sampleWeek = [
  ...buildWeek({ seed: 1, siteUrl: SITE, channel: 'facebook', campaign: 'c' }),
  ...buildWeek({ seed: 2, siteUrl: SITE, channel: 'facebook', campaign: 'c' }),
]

for (const metric of METRICS) {
  for (const size of CARD_SIZES) {
    for (const theme of CARD_THEMES) {
      for (const post of sampleWeek) {
        const d = `${post.dayName}/v${post.variant}/${size.key}/${theme.key}/${metric.label}`
        const { canvas, texts } = makeStubCanvas({ em: metric.em })
        drawCard(canvas, post.card, size, theme)

        eq(`render/${d}: canvas sized`, [canvas.width, canvas.height], [size.w, size.h])
        ok(`render/${d}: drew something`, texts.length > 4, `${texts.length} strings`)

        // Nothing off any edge. The right-hand check is what proves the wrap
        // and the shrink-to-fit actually respect the measured width.
        for (const t of texts) {
          ok(`render/${d}: "${t.text.slice(0, 28)}" within left edge`, t.x >= -1, `x=${t.x.toFixed(0)}`)
          ok(`render/${d}: "${t.text.slice(0, 28)}" within right edge`,
            t.x + t.w <= size.w + 1, `right=${(t.x + t.w).toFixed(0)} > ${size.w}`)
          ok(`render/${d}: "${t.text.slice(0, 28)}" within bottom`,
            t.y <= size.h - 8, `baseline=${t.y.toFixed(0)}`)
          ok(`render/${d}: "${t.text.slice(0, 28)}" within top`, t.y - t.px >= -2,
            `top=${(t.y - t.px).toFixed(0)}`)
        }

        // The chrome is always there — it is what identifies the card as ours.
        ok(`render/${d}: wordmark drawn`, drawn(texts, 'HomeHive'))
        ok(`render/${d}: domain drawn`, drawn(texts, post.card.footer))
        ok(`render/${d}: eyebrow drawn`, drawn(texts, post.card.eyebrow.toUpperCase()))

        // The body is the part that can vanish — and it can vanish by halves.
        // Checking only the first cell of each row was not enough: a square
        // stat tile drew its figure and dropped its label, leaving four big
        // numbers with nothing saying what they counted. Every cell of every
        // row has to reach the canvas.
        for (const row of post.card.rows) {
          for (const [i, cell] of row.entries()) {
            const expect = post.card.kind === 'compare' && i === 0 ? cell.toUpperCase() : cell
            ok(`render/${d}: row cell "${cell.slice(0, 22)}" drawn`, drawn(texts, expect),
              i === 0 ? 'the body region returned early and drew nothing'
                : 'the row was drawn but this cell did not fit and was dropped')
          }
        }
        if (post.card.quote) {
          ok(`render/${d}: quote drawn`, drawn(texts, post.card.quote.quote))
          ok(`render/${d}: attribution drawn`, drawn(texts, post.card.quote.name))
          ok(`render/${d}: course drawn`, drawn(texts, post.card.quote.study))
        }
      }
    }
  }
}

// ─── REPORT ───────────────────────────────────────────────────────────────────

console.log(`\n✅ ${pass.length} checks passed`)
if (fail.length) {
  console.log(`\n❌ ${fail.length} FAILED:\n`)
  for (const f of fail) console.log(`   • ${f}`)
  process.exit(1)
}
console.log('   Weekly content calendar verified: every figure is fenced, every quote is\n'
  + '   figure-free and attributed, every card fits, every post is attributable.\n')
