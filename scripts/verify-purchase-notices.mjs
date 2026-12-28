/**
 * Proves the admin hears about every purchase, once.
 *
 * Worth a script because both failure modes are silent. A missed notice means
 * money arrived and nobody knew; a doubled one means the inbox stops being
 * trusted — and neither shows up as an error anywhere, because the purchase
 * itself succeeds either way.
 *
 * The subscription decision is the whole of the risk. Two callers write the
 * plan row within a second of each other on every single purchase (the Stripe
 * webhook and the success redirect's confirm call), both carrying identical
 * subscription data, and neither can tell on its own whether it is looking at a
 * first sale, an upgrade, a renewal, or simply the other one repeating itself.
 * The answer comes only from comparing the row before the write with the row
 * after it, which is what `subscriptionEvent` does.
 *
 * Run: npm run verify:purchases
 */
const { subscriptionEvent } = await import('../src/lib/landlordPlanServer.ts')
const { moneyFromCents } = await import('../src/lib/purchaseNotify.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const SUB = 'sub_live'
const MONTH = 2_000_000_000          // a period end, in Stripe's unix seconds
const NEXT_MONTH = MONTH + 2_592_000

/** The plan row as it stands before a sync. */
const row = (over = {}) => ({
  plan_type: 'starter',
  status: 'active',
  stripe_customer_id: 'cus_1',
  stripe_subscription_id: SUB,
  current_period_end: new Date(MONTH * 1000).toISOString(),
  property_limit: null,
  ...over,
})

/** What the sync is about to write. */
const next = (over = {}) => ({ tier: 'starter', status: 'active', periodEnd: MONTH, subId: SUB, ...over })

// ── A sale ──────────────────────────────────────────────────────────────────

check('a landlord with no plan row at all is a new subscription',
  subscriptionEvent(null, next()), 'new')

check('and so is one whose plan was cancelled before today',
  subscriptionEvent(row({ status: 'cancelled' }), next()), 'new')

check('a landlord who resubscribed under a different subscription id is new again',
  subscriptionEvent(row({ stripe_subscription_id: 'sub_old' }), next()), 'new')

// ── The duplicate every purchase produces ───────────────────────────────────

check('THE RACE: the second caller writing the identical state announces nothing',
  subscriptionEvent(row(), next()), null)

check('and neither does a webhook retry of an unchanged subscription',
  subscriptionEvent(row({ plan_type: 'growth' }), next({ tier: 'growth' })), null)

// ── Changing tier ───────────────────────────────────────────────────────────

check('an upgrade is a plan change, not a new subscription',
  subscriptionEvent(row(), next({ tier: 'growth' })), 'changed')

check('a downgrade is reported the same way — it is still money changing',
  subscriptionEvent(row({ plan_type: 'unlimited' }), next({ tier: 'growth' })), 'changed')

// ── Renewals ────────────────────────────────────────────────────────────────

check('the period moving on is a renewal',
  subscriptionEvent(row(), next({ periodEnd: NEXT_MONTH })), 'renewed')

check('a period end going backwards is not a renewal — it is stale data',
  subscriptionEvent(row({ current_period_end: new Date(NEXT_MONTH * 1000).toISOString() }), next()), null)

check('a row with no period end on file cannot be read as a renewal',
  subscriptionEvent(row({ current_period_end: null }), next({ periodEnd: NEXT_MONTH })), null)

check('and neither can an event that carries no period end',
  subscriptionEvent(row(), next({ periodEnd: null })), null)

// ── Not purchases ───────────────────────────────────────────────────────────

check('a cancellation is not announced as a purchase',
  subscriptionEvent(row(), next({ status: 'cancelled' })), null)

check('a failed renewal is announced, because it is the one that needs chasing',
  subscriptionEvent(row(), next({ status: 'past_due' })), 'past_due')

check('a past-due plan that pays up is announced, once',
  subscriptionEvent(row({ status: 'past_due' }), next({ periodEnd: NEXT_MONTH })), 'new')

// ── The figure in the subject line ──────────────────────────────────────────

check('a Featured Boost reads as its price, not its cents', moneyFromCents(499), '$4.99')
check('a plan reads the same way', moneyFromCents(4999), '$49.99')
check('no amount is no figure, never "$0.00"', moneyFromCents(null), null)
check('and neither is a nonsense one', moneyFromCents(Number.NaN), null)

// ── Report ──────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ a sale, an upgrade, a renewal and a failed charge are told apart — and the duplicate every purchase produces is not announced')
