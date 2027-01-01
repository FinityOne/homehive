/**
 * Proves how a Stripe key is found, and that a BLANK variable counts as unset.
 *
 * This exists because of a real, long-lived production outage: on Vercel
 * production `STRIPE_SECRET_KEY` has existed for 274 days holding a value of
 * length zero, while `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` is a genuine
 * `pk_live_…`. The Vercel dashboard lists both as "Encrypted", so the account
 * reads as configured, and the client half of every payment flow works — which
 * is exactly why nobody noticed that the server half could not authenticate.
 *
 * The two rules this locks down:
 *
 *   1. **On Vercel production, `…_LIVE` is tried first and the unsuffixed name
 *      is the fallback.** Either one being filled in is enough, which is what
 *      makes "the key is in Vercel" true however it was added.
 *   2. **An empty string is not a value.** `??` only falls through on
 *      null/undefined, so without this an empty `STRIPE_SECRET_KEY_LIVE` would
 *      shadow a perfectly good `STRIPE_SECRET_KEY` and throw anyway. Blanking a
 *      variable is also how a key gets "removed" in the Vercel UI without the
 *      row being deleted, so this is the likely shape of the next one too.
 *
 * Run: npm run verify:stripe-env
 */
const pass = []
const fail = []
const ok = (name, cond, detail = '') => {
  ;(cond ? pass : fail).push(`${name}${detail ? ' — ' + detail : ''}`)
}

const KEYS = [
  'VERCEL_ENV', 'NEXT_PUBLIC_VERCEL_ENV', 'STRIPE_FORCE_LIVE',
  'STRIPE_SECRET_KEY', 'STRIPE_SECRET_KEY_TEST', 'STRIPE_SECRET_KEY_LIVE',
]
const saved = Object.fromEntries(KEYS.map(k => [k, process.env[k]]))
const setEnv = (patch) => {
  for (const k of KEYS) delete process.env[k]
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) process.env[k] = v
}
const restore = () => setEnv(saved)

/** Fresh import each time — the module reads process.env at call time, but the
 *  cache-buster keeps each case independent of import order. */
const load = async () => await import(`../src/lib/stripeEnv.ts?bust=${Math.random()}`)

const tryKey = async () => {
  const { stripeSecretKey } = await load()
  try { return { value: stripeSecretKey(), error: null } }
  catch (e) { return { value: null, error: e.message } }
}

// ── Production picks live mode ─────────────────────────────────────────────
{
  setEnv({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY_LIVE: 'sk_live_fromsuffixed' })
  const { stripeMode, isLiveStripe } = await load()
  ok('Vercel production is live mode', stripeMode() === 'live')
  ok('…and isLiveStripe agrees', isLiveStripe() === true)
  const r = await tryKey()
  ok('the suffixed _LIVE key is used on production', r.value === 'sk_live_fromsuffixed', r.error ?? r.value)
}

// ── The unsuffixed name is a real fallback ────────────────────────────────
{
  setEnv({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: 'sk_live_fromplain' })
  const r = await tryKey()
  ok('an unsuffixed STRIPE_SECRET_KEY works on production',
    r.value === 'sk_live_fromplain', r.error ?? r.value)
}

// ── THE OUTAGE: the variable exists and is empty ──────────────────────────
{
  setEnv({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: '' })
  const r = await tryKey()
  ok('an EMPTY STRIPE_SECRET_KEY is treated as unset, not as a key',
    r.value === null && !!r.error)
  ok('…and the error names both variables it looked for',
    !!r.error?.includes('STRIPE_SECRET_KEY_LIVE') && !!r.error?.includes('STRIPE_SECRET_KEY'))
  ok('…and says an empty variable counts as unset',
    !!r.error?.includes('empty variable counts as unset'))
  ok('…and says a redeploy is needed to pick up a change',
    !!r.error?.includes('redeploy'))
}

// ── An empty suffixed key must not shadow a good fallback ────────────────
//
// The specific bug `??` would leave behind: the operator only falls through on
// null/undefined, so '' would win and the good key below would never be read.
{
  setEnv({
    VERCEL_ENV: 'production',
    STRIPE_SECRET_KEY_LIVE: '',
    STRIPE_SECRET_KEY: 'sk_live_thegoodone',
  })
  const r = await tryKey()
  ok('an empty _LIVE key falls through to the working fallback',
    r.value === 'sk_live_thegoodone', r.error ?? r.value)
}

{
  setEnv({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY_LIVE: '   ', STRIPE_SECRET_KEY: 'sk_live_ok' })
  const r = await tryKey()
  ok('whitespace is not a value either', r.value === 'sk_live_ok', r.error ?? r.value)
}

// ── Off production, a live key is still refused ──────────────────────────
{
  setEnv({ STRIPE_SECRET_KEY_TEST: 'sk_live_oops' })
  const r = await tryKey()
  ok('a live-looking key off production is refused outright',
    r.value === null && !!r.error?.includes('Refusing to use a live Stripe key'))
}

{
  setEnv({ STRIPE_SECRET_KEY_TEST: 'sk_test_sandbox' })
  const r = await tryKey()
  ok('a sandbox key is used off production', r.value === 'sk_test_sandbox', r.error ?? r.value)
}

{
  setEnv({ VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: 'sk_live_real' })
  const { stripeMode } = await load()
  ok('a preview deploy is NOT live mode', stripeMode() === 'test')
  const r = await tryKey()
  ok('…so a preview deploy can never take a real payment',
    r.value === null && !!r.error?.includes('Refusing to use a live Stripe key'))
}

restore()

for (const p of pass) console.log('  ok  ', p)
if (fail.length) {
  console.log('')
  for (const f of fail) console.error('  FAIL', f)
  console.error(`\n${fail.length} of ${pass.length + fail.length} checks failed`)
  process.exit(1)
}
console.log(`\nall good (${pass.length} checks)`)
