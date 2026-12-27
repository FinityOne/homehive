/**
 * Guards the loading system.
 *
 * The failure this exists to catch is silent and gradual: somebody adds a page
 * under `/landlord/<new-thing>`, it inherits a fallback whose shape is wrong,
 * or writes `if (loading) return <div>Loading…</div>` because that is what the
 * file next to it used to say — and the portal quietly goes back to answering
 * a click with nothing. None of that fails a build or a type check, so it
 * needs its own check.
 *
 * Run: npm run verify:loading
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP = join(HERE, '..', 'src', 'app')
const PORTALS = ['(app)']

const failures = []
const fail = (msg) => failures.push(msg)

// ── 1. The globals are mounted in the root layout ────────────────────────────
// Without these two the bar never listens and nothing is styled, which is the
// whole system failing open and looking exactly like it did before.
{
  const root = readFileSync(join(APP, 'layout.tsx'), 'utf8')
  for (const needed of ['<LoadingStyles />', '<RouteProgress />']) {
    if (!root.includes(needed)) {
      fail(`src/app/layout.tsx no longer mounts ${needed} — the loading system is inert without it.`)
    }
  }
}

// ── 2. The tenant skeleton keeps the class its tokens live on ────────────────
// `.tp-sk` reads --line-2, --r and --r-lg, all declared only on `.tp`. Drop the
// class and the browser discards the invalid gradient: correctly-sized, wholly
// invisible boxes. This has been wrong before.
{
  const frame = readFileSync(join(HERE, '..', 'src', 'components', 'tenant', 'TenantFrame.tsx'), 'utf8')
  const m = frame.match(/export function PageSkeleton[\s\S]*?<div className="([^"]+)"/)
  if (!m) fail('Could not find the tenant PageSkeleton root in TenantFrame.tsx.')
  else if (!m[1].split(/\s+/).includes('tp')) {
    fail(`The tenant PageSkeleton root is className="${m[1]}" — it must include "tp", or every token it reads is undefined and the skeleton renders invisible.`)
  }
}

// ── 3. Every portal page is covered by a loading.tsx ─────────────────────────
function walkPages(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) walkPages(p, out)
    else if (entry === 'page.tsx') out.push(dir)
  }
  return out
}

/** Nearest loading.tsx at or above `dir`, stopping at src/app. */
function coveredBy(dir) {
  let cur = dir
  while (cur.startsWith(APP)) {
    if (existsSync(join(cur, 'loading.tsx'))) return cur
    if (cur === APP) break
    cur = dirname(cur)
  }
  return null
}

for (const portal of PORTALS) {
  const base = join(APP, portal)
  if (!existsSync(base)) continue
  for (const pageDir of walkPages(base)) {
    if (!coveredBy(pageDir)) {
      fail(`${relative(join(HERE, '..'), pageDir)} has a page but no loading.tsx at or above it — a navigation there answers the click with nothing.`)
    }
  }
}

// ── 4. No page answers its own wait with bare text ───────────────────────────
// A page-level `if (loading) return <…>Loading…</…>` is the exact state this
// system replaced: it holds no space, so the page snaps in underneath it, and
// it reads the same whether the wait was 80ms or four seconds.
{
  // `\w*` and not `\w+` before the word: the commonest spelling of all is the
  // bare `if (loading)`, and requiring a prefix character silently exempted
  // every single one of them.
  const BARE = /if \(\s*!?\w*[Ll]oading\w*\s*\)\s*(?:\{\s*)?return \(?\s*\n?\s*<div[^>]*>\s*\n?\s*Loading[^<]*\n?\s*<\/div>/g
  for (const portal of PORTALS) {
    const base = join(APP, portal)
    if (!existsSync(base)) continue
    for (const pageDir of walkPages(base)) {
      const file = join(pageDir, 'page.tsx')
      const src = readFileSync(file, 'utf8')
      BARE.lastIndex = 0
      if (BARE.test(src)) {
        fail(`${relative(join(HERE, '..'), file)} answers its page-level wait with bare "Loading…" text — use <PageSkeleton variant=… label=… /> so the wait holds the page's shape.`)
      }
    }
  }
}

// ── 5. Each loading.tsx renders a skeleton, not a placeholder ────────────────
function walkLoaders(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) walkLoaders(p, out)
    else if (entry === 'loading.tsx') out.push(p)
  }
  return out
}
for (const portal of PORTALS) {
  const base = join(APP, portal)
  if (!existsSync(base)) continue
  for (const file of walkLoaders(base)) {
    const src = readFileSync(file, 'utf8')
    if (!/PageSkeleton/.test(src)) {
      fail(`${relative(join(HERE, '..'), file)} does not render a PageSkeleton — a route fallback that is not shaped like its page defeats the point.`)
    }
    // The label is what a screen reader hears. "Loading undefined…" is worse
    // than silence.
    if (/label="\s*"/.test(src) || (!/label=/.test(src) && !/TenantFrame/.test(src))) {
      fail(`${relative(join(HERE, '..'), file)} renders a PageSkeleton with no label — assistive tech gets no idea what is coming.`)
    }
  }
}

// ── Report ───────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error(`\n✗ verify:loading — ${failures.length} problem${failures.length === 1 ? '' : 's'}\n`)
  for (const f of failures) console.error('  • ' + f)
  console.error('')
  process.exit(1)
}

const loaders = PORTALS.flatMap(p => existsSync(join(APP, p)) ? walkLoaders(join(APP, p)) : [])
const pages = PORTALS.flatMap(p => existsSync(join(APP, p)) ? walkPages(join(APP, p)) : [])
console.log(`✓ verify:loading — ${pages.length} portal pages, all covered by one of ${loaders.length} loading.tsx fallbacks; no bare-text waits.`)
