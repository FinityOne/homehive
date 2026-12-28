// Guards the browse map's pins, popups and layout switch.
//
//   npm run verify:browse-map
//
// Everything here is a mistake that renders perfectly. A featured pin that
// lost its gold still draws; a gold pin with gold lettering still draws, at
// 1.6:1; an approximate pin drawn like an exact one still draws, and sends
// someone to the wrong building. None of it fails in a browser, and all of it
// is one careless edit away, because the markers are HTML strings and the
// colours in them are literals that no token resolves.

import { readFileSync } from 'node:fs'
import { MAP_GOLD, MAP_GOLD_BRIGHT, MAP_MAROON, MAP_MAROON_DEEP } from '../src/lib/mapChrome.ts'

const mapSource = readFileSync(
  new URL('../src/components/listing/BrowseMap.tsx', import.meta.url),
  'utf8',
)

/**
 * The component's CSS is a template literal, so a colour in it is written
 * `${GOLD_BRIGHT}`, not `#FFD84D` — that is the whole point of rule 2 in
 * BrowseMap, which cannot use a CSS variable inside a marker. Resolving the
 * aliases here is what lets the checks below assert on actual colours rather
 * than on the spelling of an import alias.
 */
const map = mapSource
  .replace(/\$\{GOLD_BRIGHT\}/g, MAP_GOLD_BRIGHT)
  .replace(/\$\{GOLD\}/g, MAP_GOLD)
  .replace(/\$\{MAROON_DEEP\}/g, MAP_MAROON_DEEP)
  .replace(/\$\{MAROON\}/g, MAP_MAROON)
const browse = readFileSync(
  new URL('../src/app/(marketing)/homes/HomesPageClient.tsx', import.meta.url),
  'utf8',
)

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

/** The declarations of one CSS rule, by selector, out of the component. */
function rule(source, selector) {
  const i = source.indexOf(selector)
  if (i === -1) return null
  const open = source.indexOf('{', i)
  const close = source.indexOf('}', open)
  if (open === -1 || close === -1) return null
  return source.slice(open + 1, close)
}

console.log('\nFeatured pins\n')

check('a featured listing gets its own pin class, from `is_featured` and nothing else', () => {
  assert(
    /is-featured/.test(map) && /home\.is_featured/.test(map),
    'nothing in BrowseMap distinguishes a featured listing',
  )
  assert(
    !/is_promoted|marketing_enabled.*is-featured/.test(map),
    'the gold pin is keyed on something other than is_featured — the home page ' +
      'and this map must agree about what "featured" means',
  )
})

check('the featured pin is filled with the brighter gold', () => {
  const featured = rule(map, '.browse-map-canvas .home-pin.is-featured')
  assert(featured, 'no .home-pin.is-featured rule — featured pins look like every other pin')
  assert(
    featured.includes(MAP_GOLD_BRIGHT),
    `the featured pin does not use MAP_GOLD_BRIGHT (${MAP_GOLD_BRIGHT}). The brand ` +
      `gold alone (${MAP_GOLD}) reads as dull mustard over a pale basemap, which ` +
      'is what made a featured listing look like a cheaper maroon pin.',
  )
})

check('the lettering on a gold pin is dark ink, never gold', () => {
  // The trap this palette is full of: gold on cream is 1.6:1, and gold on gold
  // is worse. The fill may be gold; the text on it may not.
  const price = rule(map, '.browse-map-canvas .home-pin.is-featured .home-pin-price')
  assert(price, 'no colour is set for the price on a featured pin — it inherits white on gold')
  assert(
    price.includes(MAP_MAROON_DEEP) || price.includes(MAP_MAROON),
    `the price on a featured pin is not maroon ink: "${price.trim()}"`,
  )
  assert(
    !/color:\s*(#fff|#FFF|white)/.test(price),
    'white lettering on a gold fill — that is the contrast failure in its ' +
      'most common form',
  )
})

check('a featured pin keeps its gold while hovered', () => {
  const hover = rule(map, '.browse-map-canvas .home-pin.is-featured:hover')
  assert(
    hover && (hover.includes(MAP_GOLD_BRIGHT) || hover.includes(MAP_GOLD)),
    'the featured pin drops back to maroon on hover, so the premium treatment ' +
      'disappears exactly when someone is looking at it',
  )
})

check('featured pins are stacked above the rest', () => {
  assert(
    /is_featured \? 700 : 400/.test(map),
    'featured pins share a zIndexOffset with ordinary ones, so at a shared ' +
      'building whichever drew last wins',
  )
  assert(
    /sort\(\s*\n?\s*\(a, b\) => Number\(a\.is_featured\) - Number\(b\.is_featured\)/.test(map),
    'pins are not ordered so featured ones are added last',
  )
})

console.log('\nApproximate locations\n')

check('an approximate pin is visibly not an exact one', () => {
  const approx = rule(map, '.browse-map-canvas .home-pin.is-approx')
  assert(approx, 'no .home-pin.is-approx rule — a complex-located pin looks exactly like a verified one')
  assert(
    /border-style:\s*dashed/.test(approx),
    'the approximate pin carries no dashed edge, which is the only difference ' +
      'available at this size',
  )
})

check('an approximate listing is drawn with an area under it', () => {
  assert(/L\.circle\(/.test(map), 'no circle is drawn under an approximate pin')
  assert(
    /precision === 'approximate'/.test(map),
    'the area is not conditioned on the precision the engine returned',
  )
  assert(
    /interactive: false/.test(rule(map, 'L.circle(at, {') ?? ''),
    'the area is clickable, so it steals the click from the pin above it',
  )
})

check('the popup says the pin is approximate, and names the complex', () => {
  assert(
    /Approximate — at \$\{escapeMapHtml\(resolved\.label/.test(map),
    'the popup does not tell a renter that the pin is the complex rather than ' +
      'the unit — which is the one moment they are deciding whether to drive there',
  )
})

check('the map counts the approximate pins out loud', () => {
  assert(
    /shown at \{approximate === 1 \? 'its' : 'their'\} complex/.test(map),
    'the note over the map does not say how many pins are a complex rather ' +
      'than an address',
  )
})

check('where a listing is comes from the shared engine, not from this file', () => {
  assert(
    /from '@\/lib\/complexGeo'/.test(map),
    'BrowseMap does not use src/lib/complexGeo — a second copy of the matching ' +
      'would drift from the backfill script, and a pin that moves depending on ' +
      'which code located it is unexplainable',
  )
  assert(
    !/\bhomes\.filter\(isMappable\)/.test(map),
    'BrowseMap still filters on isMappable alone, so every listing located by ' +
      'its complex has silently dropped off the map again',
  )
})

console.log('\nThe popup\n')

check('the popup carries a photo slider with its controls', () => {
  for (const [cls, what] of [
    ['hps-track', 'the sliding track'],
    ['hps-prev', 'the previous arrow'],
    ['hps-next', 'the next arrow'],
    ['hps-dot', 'the dots'],
  ]) {
    assert(map.includes(cls), `${what} (.${cls}) is missing from the popup`)
  }
})

check('the slider is wired on popupopen, because Leaflet rebuilds the popup each time', () => {
  assert(/popupopen/.test(map), 'nothing listens for popupopen')
  assert(/function wireSlider/.test(map), 'there is no slider wiring at all')
})

check('every slider handler stops the click reaching the map', () => {
  const wiring = map.slice(map.indexOf('function wireSlider'))
  assert(
    /stopPropagation\(\)/.test(wiring),
    'a click on a slider control propagates to Leaflet, which closes the popup ' +
      '— so the first tap on "next" dismisses the thing being navigated',
  )
})

check('a popup does not preload a whole listing gallery', () => {
  assert(/POPUP_PHOTOS/.test(map), 'the popup slider has no cap on how many photos it builds')
  assert(
    /loading="\$\{i === 0 \? 'eager' : 'lazy'\}"/.test(map),
    'every photo in the slider is fetched up front, so opening a pin costs a ' +
      'gallery download',
  )
})

check('the popup summarises the listing, not just its price', () => {
  for (const fact of ['bed', 'bath', 'mi to ASU']) {
    assert(map.includes(fact), `the popup does not show "${fact}"`)
  }
})

console.log('\nThe list / map switch\n')

check('there are three views and the control says which one you are in', () => {
  assert(/type ViewMode = 'list' \| 'split' \| 'map'/.test(browse), 'the three view modes are gone')
  assert(/aria-pressed=\{view === mode\.id\}/.test(browse), 'the segmented control has no pressed state')
  // The comment in the component quotes the old label, so the check looks for
  // it as a rendered string rather than anywhere in the file.
  assert(
    !/>\s*(?:⊟ Hide map|⊞ Show map)/.test(browse) && !/\? '⊟ Hide map'/.test(browse),
    'the old toggle is back: a button labelled with the thing it is about to ' +
      'do reads as a statement about the page it is on',
  )
})

check('split is unreachable on a phone', () => {
  assert(
    /\.view-opt--split \{ display: none; \}/.test(browse),
    'the split view is offered on phones, where 50/50 of a 390px screen is two ' +
      'useless panes',
  )
})

check('the map is not mounted in list view', () => {
  assert(
    /\{view !== 'list' && \(/.test(browse),
    'BrowseMap renders in list view, which drags Leaflet into the bundle of ' +
      'every phone that never opens the map',
  )
})

check('switching to map-only hides the list rather than unmounting it', () => {
  assert(
    /\.homes-list\.hidden \{ display: none; \}/.test(browse),
    'the list unmounts in map view, so the impression observers re-arm and ' +
      'every card is counted as newly seen on the way back',
  )
})

check('clicking a pin selects its card in the list', () => {
  assert(/onSelect=\{slug =>/.test(browse), 'the map cannot tell the list which pin was clicked')
  assert(/scrollIntoView/.test(browse), 'the selected card is never scrolled into view')
  assert(/hc2-selected/.test(browse), 'the selected card is not marked, so nothing points at it')
})

check('a pin raised by hover goes back to its own resting height', () => {
  assert(
    /baseZRef\.current\.get\(slug\)/.test(map),
    'the pin\'s resting z-index is read back from marker.options, which ' +
      'setZIndexOffset has already overwritten — every pin hovered once then ' +
      'stays on top of the featured ones forever',
  )
})

console.log('\nThe way back out of the map\n')

// A map that covers the only button back to the list is the exact bug this
// section exists for: Leaflet numbers its own panes 200–700, its controls 800
// and its corner containers 1000, and *none* of that is contained unless the
// element wrapping the map is a stacking context. Without that, the floating
// Map/List pill paints underneath the tile pane — visible in a screenshot,
// untappable in a browser, which is the worst way for this to fail.
check('the map cannot paint over the page around it', () => {
  const rule = map.match(/\.browse-map \{[^}]*\}/)?.[0] ?? ''
  assert(/isolation:\s*isolate/.test(rule),
    'the browse map is not an isolated stacking context, so Leaflet\'s panes ' +
      'escape it and cover whatever the page has floating over the map')
})

check('the pane holding the map is isolated too', () => {
  assert((browse.match(/\.homes-map[^{]*\{[^}]*isolation:\s*isolate/g) || []).length >= 2,
    'the .homes-map pane stopped containing the map on one of its two layouts')
})

check('the pill back to the list outranks everything under it', () => {
  const fab = browse.match(/\.map-fab \{[^}]*\}/)?.[0] ?? ''
  const z = Number(fab.match(/z-index:\s*(\d+)/)?.[1] ?? 0)
  const toolbar = Number(
    browse.match(/position: sticky; top: 58px; z-index: (\d+)/)?.[1] ?? 0)
  assert(z > toolbar && z >= 150,
    `the Map/List pill sits at z-index ${z}, which is not clear of the page ` +
      'chrome it has to float above')
})

console.log(
  failures === 0 ? '\nAll browse-map checks passed.\n' : `\n${failures} browse-map check(s) FAILED.\n`,
)
process.exit(failures === 0 ? 0 : 1)
