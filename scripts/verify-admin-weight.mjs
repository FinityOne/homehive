// Guards what the signed-in portals are allowed to download before they draw.
//
//   npm run verify:admin-weight
//
// The admin portal's slowness was never one slow page. It was that every page
// in it shipped the same three things it had no use for:
//
//   • posthog-js (~240 KB) — because `posthog-js/react` imports the SDK at
//     module scope and `AppShell` imported `usePostHog` from it, so the whole
//     product analytics library sat in front of the first table.
//   • Honey's launcher (~2,300 lines) — mounted in the root layout, rendering
//     `null` on every portal route.
//   • d3, on /admin/payments — for two charts on one of five tabs, next to two
//     tab modules that are whole screens of their own.
//
// None of that is visible in a browser: the page still works, it just starts
// later. So the rules are asserted here, against the source and — when a build
// is present — against the bytes the prerendered HTML actually asks for.

import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { analytics, __analyticsInternals } from '../src/lib/analytics.ts'
import { HIDDEN_PREFIXES, hidden, lifted } from '../src/components/honeyBubbleRoutes.ts'
import { HONEY_PATH } from '../src/lib/honey.ts'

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

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const exists = f => existsSync(new URL(`../${f}`, import.meta.url))

/* ── posthog-js stays out of the eager graph ──────────────────────────────── */

check('nothing but the analytics module imports posthog-js', () => {
  // `posthog-js/react` is the trap: it looks like a 2 KB hook package and
  // pulls the entire SDK, so one `usePostHog` import anywhere puts 240 KB in
  // front of whatever that component renders.
  const offenders = []
  const walk = dir => {
    for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`
      if (entry.isDirectory()) { walk(path); continue }
      if (!/\.tsx?$/.test(entry.name)) continue
      if (path === 'src/lib/analytics.ts') continue
      const src = read(path)
      // A dynamic `import('posthog-js')` is the supported way in; a static one
      // is what this check exists to stop.
      for (const m of src.matchAll(/(^|\n)\s*import[^\n]*from\s*['"]posthog-js(?:\/[^'"]*)?['"]/g)) {
        offenders.push(`${path}: ${m[0].trim()}`)
      }
    }
  }
  walk('src')
  assert(offenders.length === 0, `static posthog-js imports:\n      ${offenders.join('\n      ')}`)
})

check('the root provider renders no analytics context', () => {
  const src = read('src/components/PostHogProvider.tsx')
  assert(!src.includes('PHProvider'), 'the posthog React provider is back in the tree')
  assert(src.includes('scheduleAnalytics'), 'nothing schedules the analytics load any more')
})

/* ── The queue keeps the events that used to fire immediately ─────────────── */

check('calls made before the SDK lands are replayed in order', () => {
  __analyticsInternals.reset()
  analytics.identify('u1', { role: 'admin' })
  analytics.capture('$pageview', { $current_url: 'https://x/admin' })
  analytics.capture('tab_opened', { tab: 'financials' })
  assert(__analyticsInternals.state().queued === 3, 'calls were dropped instead of queued')

  const seen = []
  __analyticsInternals.attach({
    identify: (id, props) => seen.push(['identify', id, props?.role]),
    capture: (e) => seen.push(['capture', e]),
    reset: () => seen.push(['reset']),
  })
  assert(
    JSON.stringify(seen) === JSON.stringify([
      ['identify', 'u1', 'admin'],
      ['capture', '$pageview'],
      ['capture', 'tab_opened'],
    ]),
    `replayed as ${JSON.stringify(seen)}`,
  )
  assert(__analyticsInternals.state().queued === 0, 'the queue was not drained')
})

check('calls after the SDK lands go straight through', () => {
  __analyticsInternals.reset()
  const seen = []
  __analyticsInternals.attach({ capture: e => seen.push(e), identify() {}, reset() {} })
  analytics.capture('later')
  assert(seen.length === 1 && seen[0] === 'later', 'a live call was queued instead of sent')
  assert(__analyticsInternals.state().queued === 0, 'a live call left something in the queue')
})

check('a sign-out before the SDK lands does not replay the person who left', () => {
  __analyticsInternals.reset()
  analytics.identify('u1')
  analytics.capture('did_a_thing')
  analytics.reset()
  const seen = []
  __analyticsInternals.attach({
    identify: id => seen.push(`identify:${id}`),
    capture: e => seen.push(`capture:${e}`),
    reset: () => seen.push('reset'),
  })
  assert(!seen.some(s => s.startsWith('identify')), `identified a signed-out user: ${seen.join(',')}`)
  assert(seen.includes('reset'), 'the reset itself was lost')
})

check('the queue has a ceiling', () => {
  __analyticsInternals.reset()
  const limit = __analyticsInternals.QUEUE_LIMIT
  for (let i = 0; i < limit + 25; i++) analytics.capture(`e${i}`)
  assert(__analyticsInternals.state().queued === limit, 'the queue grows without a bound')

  const seen = []
  __analyticsInternals.attach({ capture: e => seen.push(e), identify() {}, reset() {} })
  // Oldest dropped, newest kept — a blocked SDK must not cost the tab memory.
  assert(seen[seen.length - 1] === `e${limit + 24}`, 'the newest event was the one dropped')
  __analyticsInternals.reset()
})

/* ── Honey's launcher is gated, not shipped ───────────────────────────────── */

check('the root layout mounts the gate, not the launcher', () => {
  const layout = read('src/app/layout.tsx')
  assert(layout.includes('HoneyBubbleGate'), 'the root layout no longer mounts the gate')
  assert(
    !/import HoneyBubble from/.test(layout),
    'the root layout imports the launcher directly again, which ships it everywhere',
  )
  const gate = read('src/components/HoneyBubbleGate.tsx')
  assert(/dynamic\(\s*\(\)\s*=>\s*import\('\.\/HoneyBubble'\)/.test(gate), 'the gate imports the launcher eagerly')
})

check('the gate and the launcher read one prefix list', () => {
  const bubble = read('src/components/HoneyBubble.tsx')
  assert(
    bubble.includes("from './honeyBubbleRoutes'"),
    'HoneyBubble has its own copy of the route list again — the two will drift',
  )
  // The list is duplicated from `HONEY_PATH` on purpose (importing honey.ts
  // into the gate would undo the split), so the duplicate is checked instead.
  assert(
    HIDDEN_PREFIXES.includes(HONEY_PATH),
    `HONEY_PATH is ${HONEY_PATH} but the hidden prefixes are ${HIDDEN_PREFIXES.join(', ')}`,
  )
})

check('every signed-in portal route hides the launcher', () => {
  for (const p of ['/admin', '/admin/payments', '/landlord/dashboard', '/dashboard', '/profile', '/groups']) {
    assert(hidden(p), `${p} would load the launcher`)
  }
  for (const p of ['/', '/homes', '/homes/some-slug', '/looking', '/list-your-place']) {
    assert(!hidden(p), `${p} lost its launcher`)
  }
  assert(lifted('/homes/some-slug') && !lifted('/'), 'the lift rule changed shape')
})

/* ── /admin/payments loads one tab, not five ──────────────────────────────── */

check('the payments page imports d3 and its tabs lazily', () => {
  const page = read('src/app/(app)/admin/payments/page.tsx')
  assert(!/import \* as d3/.test(page), 'd3 is statically imported by the payments page again')
  for (const mod of ['./FinancialsTab', './LandlordBooksTab', './PaymentsCharts']) {
    assert(
      new RegExp(`dynamic\\(\\s*\\(\\)\\s*=>\\s*import\\('${mod.replace('.', '\\.')}'\\)`).test(page),
      `${mod} is not loaded with next/dynamic`,
    )
    assert(
      !new RegExp(`^import [^\\n]*from '${mod.replace('.', '\\.')}'`, 'm').test(page),
      `${mod} is also imported statically, which defeats the split`,
    )
  }
})

check('the shared payment helpers carry no chart code', () => {
  const shared = read('src/app/(app)/admin/payments/paymentsShared.ts')
  assert(
    !/from\s*['"]d3['"]/.test(shared),
    'paymentsShared imports d3, so importing a label re-imports the charts',
  )
  assert(!/from 'react'/.test(shared), 'paymentsShared became a component module')
})

/* ── What the built pages actually ask for ────────────────────────────────── */

const ADMIN_ROUTES = [
  'admin', 'admin/payments', 'admin/visitors', 'admin/users', 'admin/properties',
  'admin/leads', 'admin/content', 'admin/promo', 'admin/marketing',
  // 'admin/upgrade-requests' was here until the landlord approval queue was
  // deleted — there is no such route to weigh any more.
  'admin/housing-requests', 'admin/listings',
]

/** Every chunk a prerendered route's HTML loads up front, with its size. */
function eagerChunks(route) {
  const html = read(`.next/server/app/${route}.html`)
  const files = new Set(
    [...html.matchAll(/<script[^>]*src="\/_next\/(static\/chunks\/[^"]+)"/g)].map(m => m[1]),
  )
  return [...files].map(f => {
    const path = new URL(`../.next/${f}`, import.meta.url)
    let size = 0
    let body = ''
    try { size = statSync(path).size; body = readFileSync(path, 'utf8') } catch {}
    return { file: f, size, body }
  })
}

// The byte rules need a production build. They are the point of the exercise,
// so a missing build is reported rather than passed over in silence.
const built = exists('.next/server/app/admin.html')
if (!built) {
  console.log('\n  — skipped the built-bundle checks: no production build in .next')
  console.log('    run `npm run build` first to check them\n')
} else {
  check('no admin route ships the analytics SDK up front', () => {
    for (const route of ADMIN_ROUTES) {
      if (!exists(`.next/server/app/${route}.html`)) continue
      for (const { file, body } of eagerChunks(route)) {
        assert(
          !/__PosthogExtensions__|rageclick|sessionRecording/.test(body),
          `/${route} loads the posthog SDK in ${file}`,
        )
      }
    }
  })

  check('no admin route ships d3 up front', () => {
    for (const route of ADMIN_ROUTES) {
      if (!exists(`.next/server/app/${route}.html`)) continue
      for (const { file, body } of eagerChunks(route)) {
        assert(
          !/scaleBand|axisBottom|interpolateRgb/.test(body),
          `/${route} loads d3 in ${file}`,
        )
      }
    }
  })

  check('no admin route ships Honey up front', () => {
    for (const route of ADMIN_ROUTES) {
      if (!exists(`.next/server/app/${route}.html`)) continue
      for (const { file, body } of eagerChunks(route)) {
        assert(
          !/QUICK_ACTION_EVENT|hb-lifted/.test(body),
          `/${route} loads the Honey launcher in ${file}`,
        )
      }
    }
  })

  // A ceiling, not a target. It sits just above where this change leaves the
  // portal, so the next thing to wander into the shared graph has to be
  // noticed and argued for rather than merged quietly.
  const BUDGET_KB = 1000
  check(`no admin route exceeds ${BUDGET_KB} KB of eager JavaScript`, () => {
    const over = []
    for (const route of ADMIN_ROUTES) {
      if (!exists(`.next/server/app/${route}.html`)) continue
      const kb = eagerChunks(route).reduce((s, c) => s + c.size, 0) / 1024
      if (kb > BUDGET_KB) over.push(`/${route} ${kb.toFixed(0)} KB`)
    }
    assert(over.length === 0, `over budget: ${over.join(', ')}`)
  })
}

console.log(
  failures === 0
    ? '\nAll admin-weight checks passed.\n'
    : `\n${failures} admin-weight check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
