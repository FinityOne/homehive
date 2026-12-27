/**
 * Proves a listing only ever names the landlord who owns and pays for it, and
 * that both reads of the listing page name the same one.
 *
 * Worth a script because this failure is silent and defamatory in a small way:
 * the page renders perfectly, the renter writes to a confident-looking name,
 * and the person named has nothing to do with the home. Nobody sees an error —
 * least of all the landlord who paid, whose inquiries are being addressed to
 * someone else.
 *
 * The bug it was written for: the listing page carried a literal first name as
 * the fallback sender for a personalised share. Any share link that did not
 * spell out a sender put that one person's name on every other landlord's
 * listing, including a paid Atmosphere listing owned by somebody else. The
 * second half of the same bug: the immersive read — the DEFAULT read — named
 * no owner at all, so the two reads of one home disagreed about whose it was.
 *
 * Run: npm run verify:listing-contact
 */
import { readFileSync } from 'node:fs'

const { describeListingContact, shareSenderName } =
  await import('../src/lib/listingContact.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const OWNER = {
  ownerId: 'cbe8c936-0000-0000-0000-000000000000',
  ownerFullName: "Anne'Marie Dupont",
  ownerPlanActive: true,
}

// ── The contact is the owner, and nobody else ───────────────────────────────

{
  const c = describeListingContact(OWNER)
  check('a paid owner is named', c.firstName, "Anne'Marie")
  check('and sourced from the owner', c.source, 'owner')
  check('and the card says they own it', c.label, "Posted by Anne'Marie")
  check('and an inquiry reaches them', c.reachesOwner, true)
}

{
  const c = describeListingContact({ ...OWNER, ownerPlanActive: false })
  check('an unpaid owner is still the owner on the page', c.firstName, "Anne'Marie")
  check('but the inquiry does not reach them', c.reachesOwner, false)
  check('and the note says so rather than promising a reply',
    c.note, "Owns this listing · HomeHive passes your inquiry on")
}

{
  // An unset flag reads as paid, the same as it does in the leads route. The
  // two must agree: a page that says "we will pass it on" while the lead goes
  // straight to the landlord is the same wrong-contact bug wearing a hat.
  const c = describeListingContact({ ...OWNER, ownerPlanActive: null })
  check('an unset plan flag reads the same here as in the lead route', c.reachesOwner, true)
}

// ── A listing with nobody behind it names nobody ────────────────────────────

{
  const c = describeListingContact({})
  check('an unowned listing names no person', c.firstName, null)
  check('and says who does answer', c.source, 'homehive')
  check('and never claims an owner reads the inquiry', c.reachesOwner, false)
}

{
  const c = describeListingContact({ ownerId: 'x', ownerFullName: null })
  check('an owner with no readable name is not shown as "?"', c.source, 'homehive')
}

{
  const c = describeListingContact({ ownerId: null, ownerFullName: 'Someone Else' })
  // A name without an owner id is a name from somewhere that is not ownership.
  check('a name with no owner id is ignored, not displayed', c.firstName, null)
}

// ── A share link may name a sender; its absence invents nobody ──────────────

{
  const owned = describeListingContact(OWNER)
  check('a named sender is used', shareSenderName(owned, 'Priya'), 'Priya')
  check('a blank sender falls back to the listing owner',
    shareSenderName(owned, '   '), "Anne'Marie")
  check('and an absent sender does too', shareSenderName(owned, undefined), "Anne'Marie")
  check('an unowned listing falls back to us, never to a person',
    shareSenderName(describeListingContact({}), null), 'HomeHive')
}

// ── No listing surface may hardcode a human name ────────────────────────────
//
// The guard that matters most: the original bug was one string literal. A
// fallback sender that is a bare capitalised word is exactly that shape.

const SURFACES = [
  'src/app/(marketing)/homes/[slug]/PropertyPageClient.tsx',
  'src/components/listing/ImmersiveListing.tsx',
  'src/components/listing/ListingContactCard.tsx',
]

/** Names of real people on this platform that must never be baked into a page. */
const FORBIDDEN = ['Heran', 'Sachin', 'Anne', "Anne'Marie", 'Arjun', 'Dan ', 'Cameron']

for (const file of SURFACES) {
  const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const code = src
    .split('\n')
    .filter(l => !l.trimStart().startsWith('*') && !l.trimStart().startsWith('//'))
    .join('\n')
  const hit = FORBIDDEN.find(n => code.includes(`'${n}`) || code.includes(`"${n}`) || code.includes(`\`${n}`))
  check(`${file} hardcodes no person's name`, hit ?? null, null)
}

// Both reads must render the one card, from the one resolved contact.
{
  const classic = readFileSync(
    new URL('../src/app/(marketing)/homes/[slug]/PropertyPageClient.tsx', import.meta.url), 'utf8')
  const immersive = readFileSync(
    new URL('../src/components/listing/ImmersiveListing.tsx', import.meta.url), 'utf8')

  check('the conventional read renders the shared contact card',
    classic.includes('<ListingContactCard contact={listingContact}'), true)
  check('the immersive read renders it too',
    immersive.includes('<ListingContactCard contact={contact}'), true)
  check('and the page asks for the contact by slug, not by an id it was handed',
    classic.includes('/api/listings/${slug}/contact'), true)
}

// ── Report ──────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ a listing names only the landlord who owns it, the same one in both reads')
