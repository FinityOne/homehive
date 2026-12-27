/**
 * One-off: feature every eligible listing owned by a paying landlord, then tell
 * them.
 *
 * This is the backfill that seeds the home page's featured shelf. It exists as
 * a script rather than a migration because it sends mail to real customers,
 * and that is not something a deploy should do on its own.
 *
 *   npm run featured:preview   # prints exactly what it would do, sends nothing
 *   npm run featured:send      # does it
 *
 * What "eligible" means, and why each filter is here:
 *
 *   • The owner has a plan that grants access (`planGrantsAccess`), read from
 *     `landlord_plans` rather than from `properties.owner_plan_active`. The
 *     column is trigger-maintained and is what the public queries use, but it
 *     is derived state — the plan row is the fact. The script reports any
 *     disagreement rather than silently trusting either one.
 *   • The listing is one a student could actually open: approved, active,
 *     non-test, not archived, marketing on, status Live. Featuring a hidden
 *     listing and then emailing its owner to go look at the home page is a
 *     broken promise with a timestamp on it.
 *   • It is not already featured. Re-featuring is a no-op, and announcing it
 *     again is spam.
 *
 * Mail is one email per LANDLORD, listing all of their newly featured homes —
 * not one per listing. A landlord with five properties opening five near
 * identical emails learns something about us that we would rather they did
 * not. `email_opt_outs` is honoured and every email carries an unsubscribe
 * link, because this is a batch announcement regardless of how transactional
 * each individual one would have been.
 *
 * Safe to re-run: the toggle is idempotent, and anything already announced is
 * skipped via the `email_logs` dedup the admin toggle uses.
 */
import { createClient } from '@supabase/supabase-js'

const { planGrantsAccess } = await import('../src/lib/landlordPlans.ts')
const { moveInLabel } = await import('../src/lib/featuredHomes.ts')
const { phoenixDay } = await import('../src/lib/listingPulse.ts')
const { getPlatformStats } = await import('../src/lib/platformStats.ts')
const { sendFeaturedEmail, FEATURED_CATEGORY } = await import('../src/lib/featuredEmails.ts')
const { unsubscribeUrl } = await import('../src/lib/unsubscribeToken.ts')
const { getSiteUrl } = await import('../src/lib/siteUrl.ts')

const SEND = process.argv.includes('--send')

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
const db = createClient(url, key, { auth: { persistSession: false } })

const money = n => (n ? `$${Number(n).toLocaleString()}` : '—')

// ── 1. Who is paying ─────────────────────────────────────────────────────────

const { data: plans, error: planErr } = await db
  .from('landlord_plans')
  .select('landlord_id, plan_type, status')
if (planErr) {
  console.error('Could not read landlord_plans:', planErr.message)
  process.exit(1)
}

const payingIds = (plans ?? [])
  .filter(p => planGrantsAccess(p.plan_type, p.status))
  .map(p => p.landlord_id)

console.log(`\nLandlord plans: ${plans?.length ?? 0} rows, ${payingIds.length} granting access.`)
if (payingIds.length === 0) {
  console.log('Nobody is paying. Nothing to feature.')
  process.exit(0)
}

// ── 2. Their listings, and which are eligible ────────────────────────────────

const { data: listings, error: listErr } = await db
  .from('properties')
  .select(`
    id, slug, name, price, beds, owner_id, is_featured, owner_plan_active,
    admin_status, listing_status, is_active, is_test, archived_at, marketing_enabled,
    listing_type, available_from, sublease_start_date,
    property_images ( url, position, room_id )
  `)
  .in('owner_id', payingIds)

if (listErr) {
  console.error('Could not read properties:', listErr.message)
  process.exit(1)
}

// The same five filters the public feed uses, plus the two the home page adds.
// A listing that fails any of them is not something a student can open, and
// featuring it would be a promise we cannot keep.
const reasons = new Map()
const note = (slug, why) => reasons.set(slug, why)

const eligible = (listings ?? []).filter(l => {
  // NOTE: `is_featured` is deliberately NOT a filter here. Featuring and
  // announcing are two decisions, and conflating them means a listing that was
  // already starred by an admin months ago — before any of this existed, so
  // before anybody was ever told — gets skipped and its landlord never hears
  // about the placement they already have. Eligibility is "a student can open
  // it"; the write below is skipped for rows already featured, and the email
  // is skipped only for listings already announced.
  if (l.admin_status !== 'active') { note(l.slug, `admin_status=${l.admin_status}`); return false }
  if (l.is_active !== true) { note(l.slug, 'not active'); return false }
  if (l.is_test === true) { note(l.slug, 'test listing'); return false }
  if (l.archived_at) { note(l.slug, 'archived'); return false }
  if (l.marketing_enabled === false) { note(l.slug, 'marketing off'); return false }
  if ((l.listing_status ?? 'active') !== 'active') { note(l.slug, `listing_status=${l.listing_status}`); return false }
  return true
})

// Derived state vs the fact it is derived from. Worth printing rather than
// silently trusting: a stale `owner_plan_active` means the public feed and
// this script disagree about who is paying.
const drift = (listings ?? []).filter(l => l.owner_plan_active === false)
if (drift.length) {
  console.log(`\n⚠ ${drift.length} listing(s) belong to a paying landlord but have owner_plan_active=false:`)
  for (const l of drift) console.log(`   ${l.slug} (owner ${l.owner_id})`)
  console.log('  These are still featured below — the plan row is the fact — but the trigger may need a look.')
}

console.log(`\nListings owned by paying landlords: ${listings?.length ?? 0}`)
console.log(`Eligible (publicly visible): ${eligible.length}`)
console.log(`  already featured: ${eligible.filter(l => l.is_featured).length}`)
console.log(`  to be featured:   ${eligible.filter(l => !l.is_featured).length}`)
if (reasons.size) {
  console.log('\nSkipped:')
  for (const [slug, why] of reasons) console.log(`   ${slug.padEnd(34)} ${why}`)
}

if (eligible.length === 0) {
  console.log('\nNothing to do.')
  process.exit(0)
}

// ── 3. Group by landlord, and read the owners ────────────────────────────────

const today = phoenixDay(new Date())
const cover = imgs => {
  const sorted = [...(imgs ?? [])].sort((a, b) => a.position - b.position)
  return (sorted.filter(i => i.room_id == null)[0] ?? sorted[0])?.url ?? null
}

const byOwner = new Map()
for (const l of eligible) {
  if (!byOwner.has(l.owner_id)) byOwner.set(l.owner_id, [])
  byOwner.get(l.owner_id).push(l)
}

const ownerIds = [...byOwner.keys()]
const [{ data: profiles }, { data: optOuts }, { data: announced }] = await Promise.all([
  db.from('profiles').select('id, email, full_name').in('id', ownerIds),
  db.from('email_opt_outs').select('email').eq('category', FEATURED_CATEGORY),
  db.from('email_logs').select('metadata').eq('type', 'listing_featured'),
])

const profileById = new Map((profiles ?? []).map(p => [p.id, p]))
const optedOut = new Set((optOuts ?? []).map(o => (o.email ?? '').toLowerCase()))
// Same dedup key the admin toggle uses, so a listing announced by hand earlier
// today is not announced again by this run.
const alreadyAnnounced = new Set(
  (announced ?? []).map(r => r?.metadata?.propertySlug).filter(Boolean)
)

const site = getSiteUrl()
const stats = await getPlatformStats(db).catch(() => null)

// ── 4. Report, then (optionally) act ─────────────────────────────────────────

console.log(`\n${'─'.repeat(72)}`)
console.log(SEND ? 'SENDING — this is the real run.' : 'PREVIEW — nothing will be written or sent. Add --send to do it.')
console.log(`${'─'.repeat(72)}\n`)

let featured = 0
let emailed = 0
let skippedMail = 0

for (const [ownerId, homes] of byOwner) {
  const profile = profileById.get(ownerId)
  const email = (profile?.email ?? '').trim()
  const first = (profile?.full_name ?? '').trim().split(/\s+/)[0] || null

  const toAnnounce = homes.filter(h => !alreadyAnnounced.has(h.slug))
  const mailReason = !email
    ? 'no email on profile'
    : optedOut.has(email.toLowerCase())
      ? 'opted out of featured-listing news'
      : toAnnounce.length === 0
        ? 'all of these were already announced'
        : null

  const toFeature = homes.filter(h => !h.is_featured)

  console.log(`${first ?? '(no name)'} <${email || 'no email'}>  — ${homes.length} listing(s)`)
  for (const h of homes) {
    const mark = h.is_featured ? '=' : '⭐'
    const state = h.is_featured ? 'already featured' : 'featuring'
    console.log(`   ${mark} ${h.slug.padEnd(48)} ${money(h.price).padStart(8)}  ${(moveInLabel(h, today) ?? 'no move-in date').padEnd(22)} ${state}`)
  }
  if (mailReason) console.log(`   ✉ no email: ${mailReason}`)
  else console.log(`   ✉ announcing ${toAnnounce.length} listing(s)`)

  if (!SEND) { console.log(''); continue }

  // Feature the ones that are not. Done per landlord so a failure is
  // attributable, and before the email so we never announce a placement that
  // did not happen.
  if (toFeature.length > 0) {
    const { error: upErr } = await db
      .from('properties')
      .update({ is_featured: true })
      .in('id', toFeature.map(h => h.id))

    if (upErr) {
      console.log(`   ✗ could not feature: ${upErr.message}\n`)
      continue
    }
    featured += toFeature.length
  }

  if (mailReason) { skippedMail++; console.log('') ; continue }

  const ok = await sendFeaturedEmail({
    to: email,
    landlordName: first,
    properties: toAnnounce.map(h => ({
      name: h.name,
      slug: h.slug,
      price: h.price,
      beds: h.beds,
      moveInLabel: moveInLabel(h, today),
      heroImage: cover(h.property_images),
    })),
    ...(stats ? { stats } : {}),
    unsubscribeUrl: unsubscribeUrl(site, email, FEATURED_CATEGORY),
  })

  if (ok) { emailed++; console.log('   ✓ emailed') }
  else { skippedMail++; console.log('   ✗ email failed — the listings are still featured') }
  console.log('')
}

console.log('─'.repeat(72))
if (SEND) {
  console.log(`Featured ${featured} listing(s). Emailed ${emailed} landlord(s), ${skippedMail} not mailed.`)
} else {
  const newly = eligible.filter(l => !l.is_featured).length
  const announcing = eligible.filter(l => !alreadyAnnounced.has(l.slug)).length
  console.log(`Would feature ${newly} new listing(s) and announce ${announcing} across ${byOwner.size} landlord(s).`)
  console.log('Run `npm run featured:send` to do it.')
}
