// Guards how fast a listing opens — the one kind of regression in this app that
// nothing else notices, because a slow page and a fast page render identically.
//
//   npm run verify:listing-speed
//
// Every check here encodes a real regression that shipped. The listing page was
// a client component that fetched its own listing on mount, so the row was read
// three times per visit (`generateMetadata`, the JSON-LD, and then again from
// the browser) and nothing was on screen until the third read came back — after
// a 100KB bundle had downloaded and hydrated. The route was therefore `ƒ
// Dynamic`, which also means Next refuses to prefetch it. And the two links
// people actually use to reach it — a browse card and the map popup's "View
// home" — were bare `<a href>`s, so each click threw the whole app away and
// booted it again from scratch.
//
// None of that is visible in a diff. This is.

import { readFileSync, existsSync } from 'node:fs'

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

const LISTING_DIR = 'src/app/(marketing)/homes/[slug]'
const read = p => readFileSync(p, 'utf8')

const page = read(`${LISTING_DIR}/page.tsx`)
const client = read(`${LISTING_DIR}/PropertyPageClient.tsx`)
const faqPage = read(`${LISTING_DIR}/faq/page.tsx`)
const browse = read('src/app/(marketing)/homes/HomesPageClient.tsx')
const map = read('src/components/listing/BrowseMap.tsx')
const proxy = read('src/proxy.ts')

/** Strip comments, so a rule is never satisfied by prose describing it. */
function code(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

console.log('\nListing speed\n')

// ── The route must stay prerenderable ───────────────────────────────────────
for (const [label, src] of [['listing', page], ['listing FAQ', faqPage]]) {
  check(`the ${label} route is cached, not rendered per visitor`, () => {
    assert(
      /export const revalidate = \d+/.test(code(src)),
      `${label} page must export a \`revalidate\`. Without it the route is ` +
        '`ƒ Dynamic`: server-rendered on every single visit, and skipped by ' +
        "Next's prefetcher, so a click waits for a full server render.",
    )
    assert(
      /export async function generateStaticParams/.test(code(src)),
      `${label} page must export generateStaticParams so live listings are ` +
        'prerendered at build time instead of each costing a first visitor ' +
        'the full cold render.',
    )
  })
}

check('the listing page does not read searchParams on the server', () => {
  assert(
    !/searchParams/.test(code(page)),
    'Reading searchParams in the listing page opts the whole route out of ' +
      'prerendering. The four personalisation params belong in the client ' +
      'component, via useSearchParams.',
  )
})

check('a dead listing answers 404, not a soft 404', () => {
  assert(
    !existsSync(`${LISTING_DIR}/loading.tsx`),
    `${LISTING_DIR}/loading.tsx must not exist. It reads like a pure win and ` +
      'is not: it makes Next start streaming before the page body runs, which ' +
      'commits a `200` to the wire, and the page\'s own notFound() can then ' +
      'only change the markup, never the status. A slug with no live listing ' +
      'answers 200 with 404 markup — a soft 404, which search engines index ' +
      'as a real page. Measured both ways: with it a dead slug is 200, ' +
      'without it 404. Nothing is lost, because the route is prerendered and ' +
      'prefetched, so the loading frame was for a wait that no longer happens.',
  )
  assert(
    /notFound\(\)/.test(code(page)),
    'The listing page must call notFound() for a slug with no live listing, ' +
      'on the server. Deciding it in the browser costs a whole bundle ' +
      'download to admit the link is dead.',
  )
})

// ── The listing must be read once, on the server ────────────────────────────
check('the listing is read on the server, not refetched by the browser', () => {
  assert(
    !/getPropertyBySlug|getFaqsByPropertyId/.test(code(client)),
    'PropertyPageClient must not fetch the listing or its FAQ itself. Both ' +
      'arrive as props from the server page; fetching them again on mount is ' +
      'what made opening a listing wait on a round trip that could not even ' +
      'start until the bundle had hydrated.',
  )
  assert(
    /initialProperty/.test(code(client)) && /initialProperty=/.test(code(page)),
    'The server page must hand the listing to PropertyPageClient as ' +
      '`initialProperty`.',
  )
})

check('the listing row is queried once per render, not once per consumer', () => {
  const data = read('src/lib/homeData.ts')
  assert(
    /export const getListingBySlug = cache\(/.test(code(data)),
    'getListingBySlug must be wrapped in React `cache()` so generateMetadata ' +
      'and the page body share one query instead of each issuing their own.',
  )
})

check('the recommendation rail is not a browser round trip', () => {
  assert(
    !/\.from\('properties'\)/.test(code(client)),
    'PropertyPageClient must not query `properties` directly. The ' +
      '"similar homes" rail is read on the server, where it is cached with ' +
      'the route, rather than fetched again by every visitor.',
  )
})

// ── Reaching the listing must stay a client-side navigation ────────────────
check('browse cards navigate client-side', () => {
  assert(
    /<Link\b[\s\S]{0,200}href={`\/homes\/\$\{home\.slug\}`}/.test(code(browse)),
    'The browse card must be a `<Link>`. A bare `<a href>` makes every click ' +
      'a full document load — new bundle, root layout re-run, no prefetch.',
  )
})

check('the map popup navigates client-side and prefetches', () => {
  assert(
    /router\.push\(/.test(code(map)),
    "BrowseMap must intercept its popup's \"View home\" click and hand it to " +
      'the router. The popup link is injected markup, so it stays a real ' +
      '<a href> for middle-click and crawlers, but a plain left click must ' +
      'not reload the site.',
  )
  assert(
    /router\.prefetch\(/.test(code(map)),
    'BrowseMap must prefetch a listing when its popup opens, so the click ' +
      'that follows has nothing left to wait for.',
  )
})

check('the listing page has no bare internal anchors left', () => {
  const bare = [...code(client).matchAll(/<a\s[^>]*href=(?:"\/|\{`\/)/g)]
  assert(
    bare.length === 0,
    `${bare.length} bare <a> to an internal route remain in ` +
      'PropertyPageClient (breadcrumbs, the back link, the FAQ link and the ' +
      'recommendation rail). Each one is a full page load between two pages ' +
      'the router already has. Use <Link>.',
  )
})

// ── The proxy runs ahead of every page, so it must stay cheap ──────────────
check('the proxy does not call Supabase auth for anonymous visitors', () => {
  const src = code(proxy)
  const cookieGuard = src.indexOf('hasSessionCookie(request)')
  const getUser = src.indexOf('auth.getUser()')
  assert(cookieGuard !== -1, 'proxy.ts must check for a session cookie first.')
  assert(getUser !== -1, 'proxy.ts should still refresh a real session.')
  assert(
    cookieGuard < getUser,
    'proxy.ts must check for a session cookie *before* calling ' +
      'auth.getUser(). The proxy runs ahead of every page, prerendered ones ' +
      'included, and getUser() is a network round trip to the Supabase auth ' +
      'server. On a request with no session there is nothing to refresh and ' +
      'nobody to find, but every visitor waited for the answer anyway. Next ' +
      'is explicit that the proxy is "not intended for slow data fetching".',
  )
})

console.log(
  failures === 0
    ? '\nAll listing-speed checks passed.\n'
    : `\n${failures} listing-speed check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
