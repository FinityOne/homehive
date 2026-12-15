// Is Honey's script actually walkable, and does it tell the truth?
//
// Honey (`src/lib/honey.ts`) is a declared conversation, so the failure modes
// are structural rather than visible: an option that jumps to a node id that
// does not exist dead-ends the chat with no error, a must-have label that
// drifts from `MUST_HAVE_CHIPS` silently stops being scored, and a journey
// whose last node is a question leaves the student holding chips that go
// nowhere. None of that shows up in a build.
//
// So this walks every journey to its end, checks every value Honey can put
// into a request against the unions the database constrains, and asserts the
// two editorial rules the module's header sets out: no invented figures in the
// cost card, and no route linked that the app does not serve.
//
// Nothing here touches the database or the network.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import {
  JOURNEYS, JOURNEY_BY_ID, POPUP_PROMPTS, HONEY_GREETING, HONEY_PATH,
  COST_CHECKLIST, criteriaFrom, mergeAnswers, nextNode, findNode,
  routeFreeText, summaryChips, moveInOptions, honeyToday, sanitizeAnswers,
} from '../src/lib/honey.ts'
import {
  REQUEST_TYPES, SPACE_TYPES, LEASE_LENGTHS, COMMUTE_MODES,
  PARKING_NEEDS, FURNISHED_PREFS, LAUNDRY_PREFS, MUST_HAVE_CHIPS,
} from '../src/lib/housingRequests.ts'
import { findMatches } from '../src/lib/housingMatch.ts'
import {
  quickActionContext, quickActionsFor, listingSlug, normalizePhone, formatPhone,
  BRANCHES, sayLines, priceLines,
} from '../src/lib/honeyQuickActions.ts'

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log(`  ✓ ${name}`) }

const valuesOf = opts => new Set(opts.map(o => o.value))
const UNIONS = {
  request_type: valuesOf(REQUEST_TYPES),
  space_type:   valuesOf(SPACE_TYPES),
  lease_length: valuesOf(LEASE_LENGTHS),
  commute_mode: valuesOf(COMMUTE_MODES),
  parking:      valuesOf(PARKING_NEEDS),
  furnished:    valuesOf(FURNISHED_PREFS),
  laundry:      valuesOf(LAUNDRY_PREFS),
}

const allOptions = journey =>
  journey.nodes.flatMap(n => (n.kind === 'ask' || n.kind === 'brief' ? [...n.options] : []))

console.log('\nHoney\n')

// ── SHAPE ────────────────────────────────────────────────────────────────────

check('five student journeys and one for whoever is handing a place over', () => {
  const students = JOURNEYS.filter(j => j.audience === 'student')
  const hosts = JOURNEYS.filter(j => j.audience === 'host')
  assert.equal(students.length, 5, 'expected five student journeys')
  assert.equal(hosts.length, 1, 'expected exactly one host journey')
})

check('journey ids, node ids and option ids are unique where they have to be', () => {
  const ids = JOURNEYS.map(j => j.id)
  assert.equal(new Set(ids).size, ids.length, 'duplicate journey id')
  for (const j of JOURNEYS) {
    const nodeIds = j.nodes.map(n => n.id)
    assert.equal(new Set(nodeIds).size, nodeIds.length, `${j.id}: duplicate node id`)
    for (const n of j.nodes) {
      if (n.kind !== 'ask' && n.kind !== 'brief') continue
      const optIds = n.options.map(o => o.id)
      assert.equal(new Set(optIds).size, optIds.length, `${n.id}: duplicate option id`)
      assert.ok(n.options.length > 0, `${n.id}: a question with no answers`)
      assert.ok(n.say.length > 0, `${n.id}: a node that says nothing`)
    }
  }
})

check('every option jump lands on a node that exists', () => {
  for (const j of JOURNEYS) {
    for (const o of allOptions(j)) {
      if (!o.next) continue
      assert.ok(findNode(j, o.next), `${j.id}: option ${o.id} jumps to missing node ${o.next}`)
    }
  }
})

check('every journey walks to an end, by every single-choice path', () => {
  // A journey that cannot terminate is a chat that never offers a next step,
  // which on a phone looks exactly like a bug in the app.
  for (const j of JOURNEYS) {
    for (const start of j.nodes) {
      let node = start
      let hops = 0
      while (node) {
        assert.ok(++hops < 40, `${j.id}: ${start.id} does not terminate (loop?)`)
        const opt = (node.kind === 'ask' || node.kind === 'brief') ? node.options[0] : undefined
        node = nextNode(j, node.id, opt)
      }
    }
  }
})

check('every journey ends in a wrap, so nobody is left holding dead chips', () => {
  for (const j of JOURNEYS) {
    const last = j.nodes[j.nodes.length - 1]
    assert.equal(last.kind, 'wrap', `${j.id}: last node is ${last.kind}, not a wrap`)
  }
})

check('a multi question declares the chip that finishes it', () => {
  for (const j of JOURNEYS) {
    for (const n of j.nodes) {
      if (n.kind === 'ask' && n.multi) {
        assert.ok(n.doneLabel, `${n.id}: a multi question with no done label cannot be answered`)
      }
    }
  }
})

check('the pop-up only offers journeys that exist, students first', () => {
  assert.ok(POPUP_PROMPTS.length >= 2)
  for (const id of POPUP_PROMPTS) assert.ok(JOURNEY_BY_ID[id], `pop-up offers unknown journey ${id}`)
  assert.ok(
    POPUP_PROMPTS.some(id => JOURNEY_BY_ID[id].audience === 'host'),
    'the pop-up must offer the host journey too',
  )
})

// ── EVERY VALUE THE DATABASE WOULD CHECK ─────────────────────────────────────

check('every patched value is in the union the database constrains', () => {
  for (const j of JOURNEYS) {
    for (const o of [...allOptions(j), ...[j.seed]].filter(Boolean)) {
      const patch = o.patch ?? o
      for (const [field, allowed] of Object.entries(UNIONS)) {
        const v = patch[field]
        if (v == null) continue
        assert.ok(allowed.has(v), `${j.id}: ${field}="${v}" is not a valid value`)
      }
    }
  }
})

check('every must-have is a chip the matcher scores on', () => {
  const allowed = new Set(MUST_HAVE_CHIPS)
  for (const j of JOURNEYS) {
    for (const o of allOptions(j)) {
      for (const m of o.patch?.must_haves ?? []) {
        assert.ok(allowed.has(m), `${j.id}: must-have "${m}" is not a MUST_HAVE_CHIPS value`)
      }
    }
  }
})

check('a budget band never has its floor above its ceiling', () => {
  for (const j of JOURNEYS) {
    for (const o of allOptions(j)) {
      const { budget_min: lo, budget_max: hi } = o.patch ?? {}
      if (lo == null || hi == null) continue
      assert.ok(lo < hi, `${j.id}: option ${o.id} has min ${lo} above max ${hi}`)
    }
  }
})

check('every date Honey can set is a real YYYY-MM-DD, and never in the past', () => {
  const today = honeyToday()
  const dates = [
    ...JOURNEYS.flatMap(j => allOptions(j).map(o => o.patch?.move_in_from)),
    ...moveInOptions(today).map(o => o.patch.move_in_from),
  ].filter(Boolean)

  assert.ok(dates.length > 0, 'no move-in dates found — the chips stopped setting one')
  for (const d of dates) {
    assert.match(d, /^\d{4}-\d{2}-\d{2}$/, `"${d}" is not an ISO day`)
    assert.ok(!Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()), `"${d}" is not a real date`)
    assert.ok(d >= today.slice(0, 7) + '-01', `"${d}" is before this month`)
  }
})

check('the month chips roll forward, including across a December', () => {
  // Hard-coding "August" is the bug this guards: on 2026-12-09 the chips must
  // read January 2027 onward, not January 2026.
  const opts = moveInOptions('2026-12-09')
  const months = opts.map(o => o.patch.move_in_from).filter(Boolean)
  assert.ok(months.includes('2027-01-01'), 'next month after December must be January of the next year')
  assert.ok(months.includes('2027-05-01'), 'the sixth chip must be five months out')
  assert.ok(!months.some(m => m < '2026-12-09'), 'no chip may offer a month already gone')
})

// ── WHAT THE MATCHER IS HANDED ───────────────────────────────────────────────

check('a conversation answered first-option-all-the-way builds a valid request', () => {
  for (const j of JOURNEYS) {
    let answers = mergeAnswers({ journey: j.id }, j.seed)
    let node = j.nodes[0]
    while (node) {
      const opt = (node.kind === 'ask' || node.kind === 'brief') ? node.options[0] : undefined
      if (opt) answers = mergeAnswers(answers, opt.patch)
      node = nextNode(j, node.id, opt)
    }
    const c = criteriaFrom(answers)
    assert.ok(UNIONS.request_type.has(c.request_type), `${j.id}: request_type ${c.request_type}`)
    assert.ok(Array.isArray(c.must_haves) && Array.isArray(c.areas))
    assert.ok(typeof c.occupants === 'number' && c.occupants >= 1)
    // The matcher must accept it without inventory and without throwing.
    const { matches, emptyReason } = findMatches([], c, 6)
    assert.deepEqual(matches, [])
    assert.ok(emptyReason)
  }
})

check('an empty conversation still builds a request the matcher accepts', () => {
  const c = criteriaFrom({})
  assert.equal(c.request_type, 'room')
  assert.equal(c.occupants, 1)
  assert.equal(c.move_in_flexible, true)
  assert.doesNotThrow(() => findMatches([], c, 6))
})

check('a repeated multi answer does not double a must-have', () => {
  // The amenity bonus is scored as hits / asked, so a duplicate would quietly
  // halve the score of a listing that has everything.
  const once = mergeAnswers({}, { must_haves: ['Furnished'] })
  const twice = mergeAnswers(once, { must_haves: ['Furnished', 'Gym'] })
  assert.deepEqual(twice.must_haves, ['Furnished', 'Gym'])
})

check('notes accumulate rather than overwrite', () => {
  const a = mergeAnswers({}, { notes: ['first'] })
  const b = mergeAnswers(a, { notes: ['second'] })
  assert.deepEqual(b.notes, ['first', 'second'])
})

check('the read-back chips describe only what was actually answered', () => {
  assert.deepEqual(summaryChips({}), [])
  const chips = summaryChips({ budget_max: 800, commute_mode: 'walk', max_commute_minutes: 20 })
  assert.ok(chips.includes('under $800'))
  assert.ok(chips.some(c => c.includes('walking')))
  // Nothing invented: no chip may appear for a field left blank.
  assert.ok(!chips.some(c => c.includes('undefined') || c.includes('NaN')))
})

// ── THE WIRE ─────────────────────────────────────────────────────────────────

check('an absent budget stays absent instead of becoming zero', () => {
  // The bug this exists to prevent shipped: `Number(null)` is 0, not NaN, so a
  // null ceiling validated into a ceiling of *zero*. "Over $1,300" sets
  // budget_max: null, which meant every listing priced above nothing was
  // disqualified and the student was told there was nothing close.
  const a = sanitizeAnswers({ budget_min: 1300, budget_max: null })
  assert.equal(a.budget_max, null, 'a null ceiling must stay null')
  assert.equal(a.budget_min, 1300)

  for (const blank of [null, undefined, '']) {
    assert.equal(sanitizeAnswers({ budget_min: blank }).budget_min, null)
    assert.equal(sanitizeAnswers({ budget_max: blank }).budget_max, null)
    assert.equal(sanitizeAnswers({ max_commute_minutes: blank }).max_commute_minutes, null)
  }
  // And a booleans-as-numbers coercion (`Number(true)` is 1) stays out.
  assert.equal(sanitizeAnswers({ budget_max: true }).budget_max, null)
})

check('every budget option survives the round trip it will actually make', () => {
  // The chat posts criteria built from the chips; whatever the chips set has
  // to come back out of the validator unchanged, or the matcher scores
  // something the student never said.
  for (const j of JOURNEYS) {
    for (const o of allOptions(j)) {
      const patch = o.patch ?? {}
      if (!('budget_min' in patch) && !('budget_max' in patch)) continue
      const back = sanitizeAnswers(criteriaFrom(mergeAnswers({}, patch)))
      assert.equal(back.budget_min, patch.budget_min ?? null, `${j.id}/${o.id} budget_min`)
      assert.equal(back.budget_max, patch.budget_max ?? null, `${j.id}/${o.id} budget_max`)
    }
  }
})

check('a hostile body cannot reach the matcher', () => {
  const a = sanitizeAnswers({
    request_type: 'DROP TABLE',
    space_type: { evil: true },
    lease_length: 'forever',
    commute_mode: 'teleport',
    parking: 'valet',
    move_in_from: '2026-13-45',
    occupants: 9999,
    budget_max: -5,
    must_haves: ['Helipad', 'Furnished', 'Furnished'],
    areas: ['anywhere'],
  })
  assert.equal(a.request_type, undefined)
  assert.equal(a.space_type, null)
  assert.equal(a.lease_length, null)
  assert.equal(a.commute_mode, null)
  assert.equal(a.parking, null)
  assert.equal(a.move_in_from, null, 'an impossible date must not reach date arithmetic')
  assert.equal(a.occupants, 1, 'an out-of-range count falls back to one')
  assert.equal(a.budget_max, null)
  assert.deepEqual(a.must_haves, ['Furnished'], 'unknown chips dropped, duplicates collapsed')
  assert.deepEqual(a.areas, [])
  // Whatever came in, what comes out is a request the matcher accepts.
  assert.doesNotThrow(() => findMatches([], criteriaFrom(a), 6))
})

check('an empty or junk body is still a usable request', () => {
  for (const body of [null, undefined, {}, 'nonsense', 42, []]) {
    const c = criteriaFrom(sanitizeAnswers(body))
    assert.equal(c.request_type, 'room')
    assert.equal(c.occupants, 1)
    assert.doesNotThrow(() => findMatches([], c, 6))
  }
})

// ── EDITORIAL RULES ──────────────────────────────────────────────────────────

check('the cost card quotes no figures', () => {
  // The whole point of the card: it says what to ask about, never what to
  // expect. One invented average is the thing a student budgets against.
  for (const line of COST_CHECKLIST) {
    for (const text of [line.label, line.detail]) {
      assert.doesNotMatch(text, /\$\s?\d/, `"${text}" quotes a dollar figure`)
      assert.doesNotMatch(text, /\b\d{3,}\b/, `"${text}" quotes a number that reads as money`)
    }
  }
})

check('no journey copy invents a statistic', () => {
  const said = JOURNEYS.flatMap(j => [
    j.prompt, j.blurb,
    ...j.nodes.flatMap(n => [
      ...n.say,
      ...(n.kind === 'brief' ? n.lines.flatMap(l => [l.label, l.detail]) : []),
      ...(n.kind === 'wrap' ? n.actions.flatMap(a => [a.label, a.hint ?? '']) : []),
    ]),
  ])
  for (const text of [...said, ...HONEY_GREETING]) {
    // Percentages and "N students / N listings" are claims we cannot stand
    // behind from a script. Prices come from a listing row, never from here.
    assert.doesNotMatch(text, /\d\s?%/, `"${text}" states a percentage`)
    assert.doesNotMatch(text, /\$\s?\d/, `"${text}" quotes a price`)
    assert.doesNotMatch(
      text, /\b\d[\d,]*\s+(students|listings|landlords|homes|rooms)\b/i,
      `"${text}" states a count we would have to prove`,
    )
  }
})

check('every link Honey offers is a route this app serves', () => {
  // A wrap is the end of the conversation; a 404 there is the one click that
  // undoes the whole exchange.
  const appDir = new URL('../src/app/', import.meta.url)
  const served = path => {
    const clean = path.split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '')
    if (clean === '') return true
    if (clean === HONEY_PATH.slice(1)) return true
    for (const group of ['', '(marketing)/', '(app)/', '(auth)/', '(groups)/']) {
      if (existsSync(new URL(`${group}${clean}/page.tsx`, appDir))) return true
    }
    return false
  }

  for (const j of JOURNEYS) {
    for (const n of j.nodes) {
      if (n.kind !== 'wrap') continue
      assert.ok(n.actions.length > 0, `${n.id}: a wrap with nowhere to go`)
      assert.ok(
        n.actions.filter(a => a.primary).length <= 1,
        `${n.id}: more than one primary action — the gold means "the one thing"`,
      )
      for (const a of n.actions) {
        assert.ok(a.href.startsWith('/'), `${n.id}: "${a.href}" is not an internal route`)
        assert.ok(served(a.href), `${n.id}: "${a.href}" has no page`)
      }
    }
  }
})

// ── THE QUICK MENU (home page and a listing) ─────────────────────────────────

check('the quick menu is offered on the two pages it was written for', () => {
  assert.equal(quickActionContext('/'), 'home')
  assert.equal(quickActionContext('/homes/casa-del-rio'), 'listing')
  // Browse is a list, not a place; the FAQ page has neither the gallery nor
  // the pricing table, so its page choices would have nobody listening.
  for (const path of ['/homes', '/homes/casa-del-rio/faq', '/looking', '/blog/x']) {
    assert.equal(quickActionContext(path), null, `${path} should get the journey chips`)
  }
  assert.equal(listingSlug('/homes/casa-del-rio'), 'casa-del-rio')
  assert.equal(listingSlug('/homes'), null)
})

check('both menus lead with Text me and offer four ways in', () => {
  for (const context of ['home', 'listing']) {
    const menu = quickActionsFor(context)
    assert.equal(menu.length, 4, `${context}: four chips is the menu that was designed`)
    assert.equal(menu[0].kind, 'text', `${context}: Text me must open the name and number form`)
    const ids = menu.map(c => c.id)
    assert.equal(new Set(ids).size, ids.length, `${context}: duplicate chip id`)
    for (const c of menu) {
      assert.ok(c.label && c.glyph, `${context}/${c.id}: a chip needs a label and a glyph`)
    }
  }
})

check('photos are offered only where there is a property to photograph', () => {
  const shows = ctx =>
    quickActionsFor(ctx).flatMap(c => (c.kind === 'branch' ? [BRANCHES[c.branch].show] : []))
  assert.ok(
    quickActionsFor('listing').some(c => c.kind === 'branch' && BRANCHES[c.branch].show === 'photos'),
    'a listing must be able to show its photos',
  )
  // The home page has no listing: a gallery there would be a gallery of
  // nothing, and the prices card would have no row to read.
  assert.ok(
    !shows('home').includes('photos') && !shows('home').includes('prices'),
    'the home menu must not reach for a listing it does not have',
  )
})

check('every branch answers and then offers somewhere to go', () => {
  for (const [id, branch] of Object.entries(BRANCHES)) {
    assert.ok(branch.say.length > 0, `${id}: a branch that says nothing`)
    assert.ok(branch.choices.length > 0, `${id}: a reply that dead-ends the conversation`)
    const ids = branch.choices.map(c => c.id)
    assert.equal(new Set(ids).size, ids.length, `${id}: duplicate chip id`)
    for (const c of branch.choices) {
      if (c.kind === 'page') {
        assert.ok(['tour', 'photos', 'pricing'].includes(c.action), `${id}: unknown page action "${c.action}"`)
      }
      if (c.kind === 'branch') assert.ok(BRANCHES[c.branch], `${id}: "${c.branch}" is not a branch`)
    }
  }
})

check('every chip goes somewhere real and no reply invents a figure', () => {
  const appDir = new URL('../src/app/', import.meta.url)
  const served = path => {
    const clean = path.split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '')
    if (clean === '') return true
    if (clean === HONEY_PATH.slice(1)) return true
    for (const group of ['', '(marketing)/', '(app)/', '(auth)/', '(groups)/']) {
      if (existsSync(new URL(`${group}${clean}/page.tsx`, appDir))) return true
    }
    return false
  }

  const everyChoice = [
    ...quickActionsFor('home'),
    ...quickActionsFor('listing'),
    ...Object.values(BRANCHES).flatMap(b => [...b.choices]),
  ]
  for (const c of everyChoice) {
    if (c.kind === 'link') {
      assert.ok(c.href.startsWith('/'), `${c.id}: "${c.href}" is not an internal route`)
      assert.ok(served(c.href), `${c.id}: "${c.href}" has no page`)
    }
  }

  // Prices reach the panel as DATA from the listing's row. Nothing Honey says
  // here may quote one — the same rule as the journeys above.
  const copy = [
    ...everyChoice.map(c => c.label),
    ...Object.values(BRANCHES).flatMap(b => sayLines(b, 'Casa del Rio')),
  ]
  for (const text of copy) {
    assert.doesNotMatch(text, /\$\s?\d/, `"${text}" quotes a price`)
    assert.doesNotMatch(text, /\d\s?%/, `"${text}" states a percentage`)
    assert.doesNotMatch(
      text, /\b\d[\d,]*\s+(students|listings|landlords|homes|rooms)\b/i,
      `"${text}" states a count we would have to prove`,
    )
  }
})

check('the listing name is filled in, and never left as a placeholder', () => {
  for (const [id, branch] of Object.entries(BRANCHES)) {
    for (const line of sayLines(branch, 'Casa del Rio')) {
      assert.doesNotMatch(line, /\{name\}/, `${id}: an unfilled placeholder reached the student`)
    }
    // With no listing loaded yet the reply still has to read as English.
    for (const line of sayLines(branch, null)) {
      assert.doesNotMatch(line, /\{name\}/, `${id}: placeholder survives a missing listing`)
    }
  }
})

check('the prices card reads a by-room listing per room, never as one rent', () => {
  const byRoom = {
    slug: 'x', name: 'X', price: 700, rentalMode: 'by_room', beds: 4, baths: 2,
    available: 1, totalRooms: 4, availableFrom: '2027-08-01', utilitiesIncluded: false,
    securityDeposit: 500, listingStatus: 'active', acceptingInquiries: true, photos: [],
    rooms: [
      { name: 'Room A', price: 700, isAvailable: true },
      { name: 'Room B', price: 650, isAvailable: false },
    ],
  }
  const rows = priceLines(byRoom)
  assert.deepEqual(rows.slice(0, 2).map(r => r.label), ['Room A', 'Room B'])
  assert.match(rows[1].value, /filled/, 'a filled room must say so rather than read as an offer')
  assert.ok(!rows.some(r => r.label === 'Whole place'), 'a by-room price is not a whole-place rent')
  assert.ok(rows.some(r => r.value === '1 of 4 rooms'), 'what is open comes from the row')
  assert.ok(rows.some(r => r.label === 'Available from' && r.value === 'August 1, 2027'))
  assert.ok(rows.some(r => r.label === 'Utilities' && /Ask the host/.test(r.value)))

  // A rented listing still has rooms; they are not an offer.
  const rented = priceLines({ ...byRoom, listingStatus: 'rented' })
  assert.ok(rented.some(r => r.value.includes('Rented')), 'a rented listing must say it is rented')
  assert.ok(!rented.some(r => r.label === 'Open now'), 'rented rooms are not availability')
})

check('a phone number is accepted only when it can actually be texted', () => {
  assert.equal(normalizePhone('(480) 555-0123'), '+14805550123')
  assert.equal(normalizePhone('480.555.0123'), '+14805550123')
  assert.equal(normalizePhone('+1 480 555 0123'), '+14805550123')
  // Too short, too long, and a country code we cannot text from here.
  for (const bad of ['', '555-0123', '4805550', '+44 20 7123 4567', 'call me']) {
    assert.equal(normalizePhone(bad), null, `"${bad}" should be refused`)
  }
  assert.equal(formatPhone('+14805550123'), '(480) 555-0123')
})

check('the host journey never promises a free listing it cannot deliver', () => {
  // Listings publish free and a plan gates the *leads*. Copy that implies a
  // listing fee, or that being seen costs money, contradicts the product.
  const host = JOURNEY_BY_ID.host
  const wraps = host.nodes.filter(n => n.kind === 'wrap')
  assert.ok(wraps.length >= 1)
  for (const w of wraps) {
    const text = w.say.join(' ').toLowerCase()
    assert.ok(text.includes('free'), `${w.id}: must say posting is free`)
    assert.ok(
      text.includes('plan'),
      `${w.id}: must say what a plan is actually for, or "free" is misleading`,
    )
  }
})

// ── TYPED MESSAGES ───────────────────────────────────────────────────────────

check('typed messages route to the journey a person would expect', () => {
  assert.equal(routeFreeText('looking for a room near campus'), 'room')
  assert.equal(routeFreeText('I need a sublease for the summer'), 'semester')
  assert.equal(routeFreeText('can I take over someones lease'), 'takeover')
  assert.equal(routeFreeText('me and my friends want a house'), 'group')
  assert.equal(routeFreeText('how much does it cost'), 'cost')
  assert.equal(routeFreeText('I want to list my place'), 'host')
})

check('an unmatched message routes nowhere rather than guessing', () => {
  // Honey showing the menu again is honest. Honey picking a journey out of a
  // sentence she did not understand is not.
  for (const text of ['hello', 'asdfgh', 'what is the weather', '']) {
    assert.equal(routeFreeText(text), null, `"${text}" should not route anywhere`)
  }
})

console.log(`\n${checks} checks passed.\n`)
