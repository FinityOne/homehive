/**
 * Proves the compliance clock derives every status from the dates, treats a
 * missing expiry as "does not expire" rather than "expired", and never invents
 * an occupancy ordinance it has no permit to quote.
 *
 * Worth a script because this screen's output is a legal claim. "Current" over
 * an expired rental licence tells a landlord they may collect rent and file to
 * evict when in several states they may do neither, and the product said so
 * with a green pill. There is no error message for that; there is a letter from
 * code enforcement eight weeks later.
 *
 * The four failures it is written against:
 *
 *   1. **The stored status.** Caching "current" and letting it go stale at
 *      midnight. The table has no status column precisely so this cannot
 *      happen — `late_fees_applied` is already a corrupt column nothing trusts,
 *      and `leases.status` is barred from holding 'expired' for the same
 *      reason. This script pins the derivation.
 *
 *   2. **Null read as expired.** A permanent certificate with no renewal date
 *      rendered red. Fill a board with permanent red and nobody reads it, which
 *      loses the genuinely expired licence sitting next to it.
 *
 *   3. **"Filed" covering a lapse.** A renewal posted to the city does not make
 *      an expired licence lawful today. Showing "filed, waiting" over an
 *      expired document tells the landlord they are covered when they are not.
 *
 *   4. **The invented ordinance.** Assuming the classic three unrelated adults
 *      when no permit is on file, and then warning a landlord they are in
 *      breach of a rule nobody has shown them. Confidently wrong about the law
 *      is worse than silent.
 *
 * Run: npm run verify:compliance
 */
const {
  complianceStatus, daysUntil, describeExpiry, sortCompliance, tallyCompliance,
  occupancyBreaches, missingKinds, KIND_META, KIND_ORDER, STATUS_META,
} = await import('../src/lib/compliance.ts')
const { billingToday } = await import('../src/lib/rentPayments.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const TODAY = billingToday()
const shift = (days) => {
  const d = new Date(`${TODAY}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const item = (over = {}) => ({
  id: 'c1', owner_id: 'o1', property_id: 'p1', kind: 'rental_license',
  label: 'City rental licence', authority: 'City of Tempe', reference: 'RL-1234',
  issued_on: shift(-300), expires_on: shift(60), renew_lead_days: 60,
  renewal_filed_at: null, occupancy_cap: null, document_url: null, notes: null,
  created_at: '', updated_at: '',
  property: { id: 'p1', name: 'Del Rio', slug: 'del-rio' },
  ...over,
})
const lease = (over = {}) => ({
  property_id: 'p1', start_date: shift(-100), end_date: shift(200),
  tenantCount: 1, ...over,
})
const prop = { id: 'p1', name: 'Del Rio', slug: 'del-rio' }

// ── Trap 1: status comes from the dates, every time ────────────────────────
check('a licence good for months is current', complianceStatus(item({ expires_on: shift(200) }), TODAY), 'current')
check('…one inside its renewal lead is due', complianceStatus(item({ expires_on: shift(30) }), TODAY), 'due')
check('…one past its date is expired', complianceStatus(item({ expires_on: shift(-1) }), TODAY), 'expired')
// The whole expiry day belongs to the document: a licence good through the
// 31st is good on the 31st, judged on the Phoenix calendar like rent is.
check('a licence expiring today is NOT yet expired', complianceStatus(item({ expires_on: TODAY }), TODAY), 'due')
check('…and the lead time is honoured as the landlord set it', complianceStatus(item({ expires_on: shift(20), renew_lead_days: 14 }), TODAY), 'current')
check('…a longer lead catches it earlier', complianceStatus(item({ expires_on: shift(20), renew_lead_days: 45 }), TODAY), 'due')
// A city that takes six weeks has to appear in week seven.
check('a zero lead means only the day itself', complianceStatus(item({ expires_on: shift(1), renew_lead_days: 0 }), TODAY), 'current')

// ── Trap 2: null expiry is never expired ───────────────────────────────────
check('a document with no expiry does not expire', complianceStatus(item({ expires_on: null }), TODAY), 'no_expiry')
check('…and is not red', STATUS_META['no_expiry'].urgent, false)
check('…and with no dates at all is simply unknown', complianceStatus(item({ expires_on: null, issued_on: null }), TODAY), 'unknown')
check('…neither of which demands the landlord today', [STATUS_META['no_expiry'].urgent, STATUS_META['unknown'].urgent], [false, false])
check('…and the copy never claims a date', describeExpiry(item({ expires_on: null }), TODAY), 'no expiry recorded')

// ── Trap 3: filing does not cover a lapse ──────────────────────────────────
{
  const lapsedButFiled = item({ expires_on: shift(-10), renewal_filed_at: '2026-01-01T00:00:00Z' })
  check('a renewal in the post does not make an expired licence lawful', complianceStatus(lapsedButFiled, TODAY), 'expired')
  check('…and "filed" is never shown as urgent cover', STATUS_META['filed'].urgent, false)

  const dueAndFiled = item({ expires_on: shift(20), renewal_filed_at: '2026-01-01T00:00:00Z' })
  check('filing a renewal that is still valid does reassure', complianceStatus(dueAndFiled, TODAY), 'filed')
}

// ── Trap 4: never invent an ordinance ──────────────────────────────────────
{
  // Four people signed, and no permit on file at all. The app must say nothing.
  const breaches = occupancyBreaches(
    [item({ kind: 'rental_license', occupancy_cap: null })],
    [lease({ tenantCount: 4 })],
    [prop], TODAY,
  )
  check('no permit on file means no opinion about occupancy', breaches.length, 0)
}
{
  // A permit exists but states no cap. Still silence — the document is the
  // only source, and it does not say.
  const breaches = occupancyBreaches(
    [item({ kind: 'occupancy_permit', occupancy_cap: null })],
    [lease({ tenantCount: 4 })],
    [prop], TODAY,
  )
  check('a permit that states no cap is still silence', breaches.length, 0)
}

// ── The cross-check, when there IS a permit to quote ───────────────────────
{
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3, label: 'Occupancy permit' })
  const breaches = occupancyBreaches(
    [permit],
    [lease({ tenantCount: 4 })],
    [prop], TODAY,
  )
  check('four signed against a cap of three is a breach', breaches.length, 1)
  check('…by one', breaches[0].over, 1)
  check('…already the case today, so there is no "from"', breaches[0].from, null)
  check('…and the permit is named, so the figure has a source', breaches[0].permit.id, 'perm')
  check('…with its authority quotable', breaches[0].permit.authority, 'City of Tempe')
}
{
  // Three now, a fourth signed from August. The whole point: warn while the
  // fourth lease is still a draft.
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3 })
  const breaches = occupancyBreaches(
    [permit],
    [
      lease({ tenantCount: 3, start_date: shift(-100), end_date: shift(300) }),
      lease({ tenantCount: 1, start_date: shift(40), end_date: shift(400) }),
    ],
    [prop], TODAY,
  )
  check('a future breach is caught before it happens', breaches.length, 1)
  check('…and dated to the day it starts', breaches[0].from, shift(40))
  check('…with the headcount on that day', breaches[0].signed, 4)
}
{
  // The ordinance counts people, not tenancies. Four roommates on ONE joint
  // lease are four unrelated adults.
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3 })
  const joint = occupancyBreaches([permit], [lease({ tenantCount: 4 })], [prop], TODAY)
  const byRoom = occupancyBreaches([permit], [
    lease({ tenantCount: 1 }), lease({ tenantCount: 1 }),
    lease({ tenantCount: 1 }), lease({ tenantCount: 1 }),
  ], [prop], TODAY)
  check('one joint lease of four is four occupants', joint[0].signed, 4)
  check('…and four by-the-room leases are the same four', byRoom[0].signed, 4)
  check('…so the same house gets the same answer either way', joint[0].over, byRoom[0].over)
}
{
  // A lease with no tenant rows entered yet is still a let room, floored at 1 —
  // the same rule occupancy.ts uses, so the two engines cannot disagree.
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3 })
  const breaches = occupancyBreaches([permit], [
    lease({ tenantCount: 0 }), lease({ tenantCount: 0 }),
    lease({ tenantCount: 0 }), lease({ tenantCount: 0 }),
  ], [prop], TODAY)
  check('a signed lease with no tenants recorded still counts as one', breaches[0].signed, 4)
}
{
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 4 })
  const breaches = occupancyBreaches([permit], [lease({ tenantCount: 4 })], [prop], TODAY)
  check('exactly at the cap is not a breach', breaches.length, 0)
}
{
  // A demo lease is a rehearsal and houses nobody.
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3 })
  const breaches = occupancyBreaches([permit], [
    lease({ tenantCount: 3 }), lease({ tenantCount: 4, is_demo: true }),
  ], [prop], TODAY)
  check('a demo lease never puts a house in breach', breaches.length, 0)
}
{
  // An expired lease is not occupancy.
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3 })
  const breaches = occupancyBreaches([permit], [
    lease({ tenantCount: 3 }),
    lease({ tenantCount: 2, start_date: shift(-400), end_date: shift(-200) }),
  ], [prop], TODAY)
  check('a tenancy that ended is not in the house', breaches.length, 0)
}
{
  // Beyond a year out there is nothing useful to say, and a lease signed for
  // the year after next should not make today's board red.
  const permit = item({ id: 'perm', kind: 'occupancy_permit', occupancy_cap: 3 })
  const breaches = occupancyBreaches([permit], [
    lease({ tenantCount: 3, start_date: shift(-10), end_date: shift(900) }),
    lease({ tenantCount: 2, start_date: shift(500), end_date: shift(900) }),
  ], [prop], TODAY)
  check('a breach beyond the one-year horizon is not today’s problem', breaches.length, 0)
}

// ── Sorting: the date-less row never outranks the expired one ──────────────
{
  const sorted = sortCompliance([
    item({ id: 'forever', expires_on: null }),
    item({ id: 'ok', expires_on: shift(300) }),
    item({ id: 'lapsed', expires_on: shift(-5) }),
    item({ id: 'soon', expires_on: shift(10) }),
  ], TODAY)
  check('worst first, and a permanent document never leads', sorted.map(i => i.id), ['lapsed', 'soon', 'ok', 'forever'])
}

// ── Totals ─────────────────────────────────────────────────────────────────
{
  const t = tallyCompliance([
    item({ id: 'a', property_id: 'p1', expires_on: shift(-5) }),
    item({ id: 'b', property_id: 'p1', expires_on: shift(10) }),
    item({ id: 'c', property_id: 'p2', expires_on: shift(300) }),
    item({ id: 'd', property_id: 'p2', expires_on: null }),
  ], 4, TODAY)
  check('expired and due are the headline', t.needsYou, 2)
  check('…one property is actually at risk', t.propertiesAtRisk, 1)
  check('…two of four properties have nothing on file', t.propertiesUnrecorded, 2)
  check('…and an undated document is counted apart, not as a problem', t.undated, 1)
}
{
  // Items against an archived property must never make this read as negative.
  const t = tallyCompliance([item({ property_id: 'gone' })], 0, TODAY)
  check('more recorded properties than live ones is zero, never negative', t.propertiesUnrecorded, 0)
}

// ── The checklist nags only about what is near-universal ───────────────────
{
  const missing = missingKinds([item({ kind: 'rental_license', property_id: 'p1' })], 'p1')
  check('a property with a licence is still missing insurance and safety', missing, ['insurance', 'safety_inspection'])
  check('…and is never nagged about an HOA it may not have', missing.includes('hoa'), false)
}

// ── Metadata is complete, so no kind renders unlabelled ────────────────────
check('every kind has display metadata', KIND_ORDER.every(k => !!KIND_META[k]), true)
check('…and every kind is in the order', Object.keys(KIND_META).length, KIND_ORDER.length)
check('…and every kind names what a lapse costs', KIND_ORDER.every(k => KIND_META[k].stake.length > 20), true)

// ── Dates ──────────────────────────────────────────────────────────────────
check('days until today is zero', daysUntil(TODAY, TODAY), 0)
check('…and a passed date is negative', daysUntil(shift(-3), TODAY), -3)
check('…and the copy pluralises', describeExpiry(item({ expires_on: shift(1) }), TODAY), 'expires in 1 day')
check('…both ways', describeExpiry(item({ expires_on: shift(-1) }), TODAY), 'expired 1 day ago')
check('…and names today as today', describeExpiry(item({ expires_on: TODAY }), TODAY), 'expires today')

// ── Report ─────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ compliance status is derived from the dates, a missing expiry never reads as expired, and no occupancy warning is issued without a permit to quote')
