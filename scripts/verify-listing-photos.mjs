/**
 * Proves two things about a listing with no photographs, and one about the
 * listing page's default read.
 *
 * 1. **The scene is never a photograph.** What stands in for missing photos is
 *    drawn line-work with a "Photos coming soon" caption. The temptation to
 *    drop in a generated or stock interior is real and the damage is silent: a
 *    renter drives to Tempe expecting the kitchen in the picture, and nobody
 *    on our side ever learns why they stopped replying. The script fails if a
 *    placeholder surface starts pointing at an image file or a remote host.
 * 2. **Every surface agrees.** Card, hero and immersive stage all ask
 *    `needsPlaceholder`, so a card captioned "photos coming soon" can never
 *    link to a page with a gallery, and vice versa.
 * 3. **The conventional page is the default read**, and the immersive one is
 *    reached by a `target="_blank"` link. This is the thing a refactor would
 *    quietly undo, and it is the difference between the layout every renter
 *    knows and one they have to learn.
 *
 * Run: npm run verify:listing-photos
 */
import { readFileSync } from 'node:fs'

const {
  needsPlaceholder,
  placeholderTheme,
  photoRequestCopy,
  PHOTOS_COMING_SOON,
  PLACEHOLDER_THEME_COUNT,
} = await import('../src/lib/listingPlaceholder.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8')
const placeholder = read('../src/components/listing/PhotoPlaceholder.tsx')
const listing = read('../src/app/(marketing)/homes/[slug]/PropertyPageClient.tsx')
const browse = read('../src/app/(marketing)/homes/HomesPageClient.tsx')
const home = read('../src/app/(marketing)/HomePageClient.tsx')
const immersive = read('../src/components/listing/ImmersiveListing.tsx')

// ── When the scene stands in ────────────────────────────────────────────────

check('no images at all needs the scene', needsPlaceholder([]), true)
check('null needs it', needsPlaceholder(null), true)
check('a blank string is not a photo', needsPlaceholder(['', '  ']), true)
check('one real photo does not need it', needsPlaceholder(['https://cdn/a.jpg']), false)
check('a photo after a blank still counts', needsPlaceholder(['', 'https://cdn/a.jpg']), false)

// ── The scene is stable per listing, and varied across listings ─────────────

check('the same slug always draws the same scene',
  placeholderTheme('del-rio-4b') === placeholderTheme('del-rio-4b'), true)
check('there is more than one scene to draw',
  PLACEHOLDER_THEME_COUNT > 1, true)
{
  // A grid of photo-less listings must not be the same picture repeated.
  const slugs = ['del-rio-4b', 'atmosphere-2a', 'university-house', 'tempe-station', 'hub-on-campus', 'vista-del-sol']
  const distinct = new Set(slugs.map(s => placeholderTheme(s).from))
  check('a handful of slugs spread across scenes', distinct.size > 1, true)
}

// ── What it is allowed to say ───────────────────────────────────────────────

check('the caption promises no date', /\d/.test(PHOTOS_COMING_SOON), false)
{
  const named = photoRequestCopy('Marcus')
  const anon = photoRequestCopy(null)
  check('the note names the resolved contact', named.cta.includes('Marcus'), true)
  check('and names nobody when there is nobody to name',
    /\b(Marcus|Heran)\b/.test(anon.cta + anon.body), false)
  check('a blank name is treated as no name', photoRequestCopy('   ').cta, anon.cta)
  check('the note never promises a reply time',
    /(same day|within|hours|24)/i.test(named.body + anon.body), false)
}

// ── It is drawn, not photographed ───────────────────────────────────────────

check('the placeholder draws an <svg>', placeholder.includes('<svg'), true)
check('the placeholder loads no image file',
  /<img|url\((?!#)|\.jpg|\.png|\.webp|https?:\/\//.test(
    placeholder.replace(/^[\s\S]*?^import/m, 'import'),
  ), false)

// ── Every surface asks the same question ────────────────────────────────────

for (const [name, src] of [
  ['the browse card', browse],
  ['the home page card', home],
  ['the listing page', listing],
]) {
  check(`${name} decides with needsPlaceholder`, src.includes('needsPlaceholder('), true)
  check(`${name} renders the shared scene`, src.includes('<PhotoPlaceholder'), true)
}
check('the immersive stage draws the scene when the script found no photos',
  /script\.photoCount === 0[\s\S]{0,400}<PhotoPlaceholder/.test(immersive), true)

// ── The note turns the gap into a lead ──────────────────────────────────────

check('the note opens the page\'s own inquiry form',
  /photo-ask-cta[\s\S]{0,400}setMobileFormOpen|photo-ask-cta[\s\S]{0,400}getElementById\('inquiry'\)/.test(listing), true)
check('and the lead carries why it was sent',
  listing.includes('asked_for_photos: photoRequested'), true)
{
  const route = read('../src/app/api/leads/route.ts')
  check('the leads route stores the flag',
    /asked_for_photos: asked_for_photos === true/.test(route), true)
  check('and the landlord is told photos are the ask',
    /asked_for_photos === true \? `/.test(route), true)
}

// ── The conventional page is the default read ───────────────────────────────

check('the page opens on the conventional read',
  /useState<ListingView>\('classic'\)/.test(listing), true)
check('no stored preference can override that',
  /hh_listing_view|localStorage\.(get|set)Item\(\s*VIEW_KEY/.test(listing), false)
check('the immersive read is reached by a link to ?view=immersive',
  /href=\{`\/homes\/\$\{slug\}\?view=immersive`\}/.test(listing), true)
check('and that link opens a new tab',
  /\?view=immersive`\}[\s\S]{0,120}target="_blank"/.test(listing), true)
check('with rel=noopener, so the new tab gets no handle on this one',
  /\?view=immersive`\}[\s\S]{0,200}rel="noopener"/.test(listing), true)

// ── Report ──────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ a photo-less listing draws a scene, says so, and asks — and the conventional read is the default')
