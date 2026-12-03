/**
 * Proves the part-payment path: rent settled in instalments rather than whole.
 *
 * A tenant may now pay what they can toward a month — the point of the whole
 * flexible payment flow — which turns the rent write from an absolute
 * (`paid_amount = amount`, idempotent for free) into an increment. Settlement
 * runs twice by design: the Stripe webhook and the browser's confirm call race,
 * and an ACH debit settles once as `processing` and again days later as `paid`.
 * So every question worth asking here is about *once*:
 *
 *   • does a repeat run book the money twice?
 *   • does a clearing debit count before it has landed?
 *   • does a bounce take back exactly its own amount and nothing else?
 *   • does a part paid month still read as owed, and still accrue its fee?
 *   • does the month close properly when the last instalment lands?
 *
 * The last one is the subtle one. `submitted_at` is the date every late fee is
 * judged against (`lateFeeAsOf`), so writing it for a part payment would hand
 * the tenant a permanent amnesty: $1 toward November and the fee freezes for
 * ever on rent that is still unpaid. It is written only when the payment
 * actually finishes the month off.
 *
 * As in verify-late-fee-settlement.mjs, the database is an in-memory stand-in —
 * the logic under test is ours, not Postgres's — and the one thing a fake
 * cannot prove, that the unique constraint exists, is read out of the migration
 * instead.
 *
 * Run: npm run verify:part-payments
 */
import { readFileSync, readdirSync } from 'node:fs'

const { settleRentPayment, revertRentPayment } = await import('../src/lib/rentSettlement.ts')

const CHARGE = 'charge-1'

function makeDb(initial) {
  const state = {
    scheduled_payments: [{ id: CHARGE, plan_id: 'plan-1', ...initial }],
    rent_installments: [],
    late_fee_payments: [],
    special_payments: [],
  }

  const builder = (table) => {
    const filters = []
    let op = null
    let payload = null

    const matches = (row) =>
      filters.every(([col, val]) => (Array.isArray(val) ? val.includes(row[col]) : row[col] === val))

    const api = {
      select() { if (!op) op = 'select'; return api },
      insert(rows) { op = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return api },
      update(patch) { op = 'update'; payload = patch; return api },
      delete() { op = 'delete'; return api },
      eq(col, val) { filters.push([col, val]); return api },
      in(col, vals) { filters.push([col, vals]); return api },
      not() { return api },
      order() { return api },
      maybeSingle() { return run(true) },
      single() { return run(true) },
      then(resolve, reject) { return run(false).then(resolve, reject) },
    }

    async function run(single) {
      // Reporting the email claim as already taken keeps this test offline:
      // settlement is under test, not mail.
      if (table === 'rent_payment_notifications') {
        return { data: null, error: { code: '23505', message: 'already claimed' } }
      }
      if (!state[table]) {
        throw new Error(`fake db: unexpected table "${table}" — extend the fake`)
      }
      const rows = state[table]
      if (op === 'insert') {
        for (const row of payload) {
          // The unique (scheduled_payment_id, stripe_payment_intent_id) the
          // migrations declare on both claim tables. 23505 is the entire
          // contract settlement relies on.
          if (table === 'rent_installments' || table === 'late_fee_payments') {
            const clash = rows.some(
              r => r.scheduled_payment_id === row.scheduled_payment_id &&
                   r.stripe_payment_intent_id === row.stripe_payment_intent_id,
            )
            if (clash) return { data: null, error: { code: '23505', message: 'duplicate key' } }
          }
          rows.push({ id: `${table}-${rows.length + 1}`, ...row })
        }
        return { data: payload, error: null }
      }
      if (op === 'update') {
        const hit = rows.filter(matches)
        for (const r of hit) Object.assign(r, payload)
        return { data: hit, error: null }
      }
      if (op === 'delete') {
        state[table] = rows.filter(r => !matches(r))
        return { data: null, error: null }
      }
      const found = rows.filter(matches)
      return single ? { data: found[0] ?? null, error: null } : { data: found, error: null }
    }

    return api
  }

  return { from: (table) => builder(table), _state: state }
}

/** A payment that puts `amount` toward CHARGE without covering it. */
const part = (id, amount) => ({
  id,
  created: 1_764_547_200, // 1 Dec 2026, so submitted_at has something to write
  metadata: {
    type: 'rent_payment', method: 'card', userId: 'u1', feeCents: '250',
    scheduledIds: '', specialIds: '',
    installmentIds: CHARGE, installmentAmounts: amount,
  },
})

/** A payment that settles the whole month, the pre-existing absolute path. */
const whole = (id) => ({
  id,
  created: 1_764_547_200,
  metadata: {
    type: 'rent_payment', method: 'card', userId: 'u1', feeCents: '250',
    scheduledIds: CHARGE, specialIds: '',
    installmentIds: '', installmentAmounts: '',
  },
})

const UNPAID = {
  amount: 795, paid_amount: 0, status: 'pending', due_date: '2026-11-01',
  paid_date: null, submitted_at: null, late_fee_paid: 0,
  stripe_payment_intent_id: null, settled_at: null,
}

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

const snap = (db) => {
  const row = db._state.scheduled_payments[0]
  return {
    paid: Number(row.paid_amount),
    status: row.status,
    paidDate: row.paid_date,
    submittedAt: row.submitted_at,
    intent: row.stripe_payment_intent_id,
    claims: db._state.rent_installments.length,
  }
}

// ── 1. One part payment ────────────────────────────────────────────────────
{
  const db = makeDb(UNPAID)
  const r = await settleRentPayment(db, part('pi_1', '300.00'), 'paid')
  check('applies one instalment', [r.installments, r.installmentTotal], [1, 300])
  const s = snap(db)
  check('credits the rent it covered', s.paid, 300)
  check('the month is still open', s.status, 'partial')
  check('and not dated as settled', [s.paidDate, s.intent], [null, null])
  // The whole reason this is not just `paid_amount = x`: a part payment buys
  // no grace, so the late fee keeps accruing from the due date.
  check('no late-fee amnesty', s.submittedAt, null)
  check('one claim recorded', s.claims, 1)
  check('surcharge recorded on the claim', Number(db._state.rent_installments[0].processing_fee), 2.5)
}

// ── 2. Webhook and browser confirm both settle the same payment ───────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '300.00'), 'paid')
  const again = await settleRentPayment(db, part('pi_1', '300.00'), 'paid')
  check('repeat run applies nothing', [again.installments, again.installmentTotal], [0, 0])
  check('the money is booked once', snap(db).paid, 300)
  check('still one claim', snap(db).claims, 1)
}

// ── 3. Several instalments toward one month ───────────────────────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '300.00'), 'paid')
  await settleRentPayment(db, part('pi_2', '200.00'), 'paid')
  const s = snap(db)
  check('instalments accumulate', s.paid, 500)
  check('the month stays open until it is covered', s.status, 'partial')
  check('each payment keeps its own claim', s.claims, 2)
}

// ── 4. The instalment that finishes the month off ─────────────────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '595.00'), 'paid')
  await settleRentPayment(db, part('pi_2', '200.00'), 'paid')
  const s = snap(db)
  check('the month is paid in full', [s.paid, s.status], [795, 'paid'])
  check('and dated, so a receipt reconciles', s.paidDate !== null, true)
  // Only now is a submission date the truth: the rent is actually in.
  check('the fee is judged against the closing payment', s.submittedAt !== null, true)
  check('the closing intent is recorded on the row', s.intent, 'pi_2')
}

// ── 5. Never more than the rent ───────────────────────────────────────────
//
// Two overlapping payments on a $795 month would otherwise leave it reading
// as more than fully paid, which overstates what the landlord collected.
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '700.00'), 'paid')
  await settleRentPayment(db, part('pi_2', '300.00'), 'paid')
  check('capped at the rent', snap(db).paid, 795)
  check('and closed', snap(db).status, 'paid')
}

// ── 6. An ACH instalment still clearing ───────────────────────────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_3', '250.00'), 'processing')
  const s = snap(db)
  check('clearing money is not collected yet', [s.paid, s.status], [0, 'pending'])
  check('but it is claimed, so it cannot double-apply', s.claims, 1)
  check('and the claim says so', db._state.rent_installments[0].status, 'processing')
}

// ── 7. …and then it clears ────────────────────────────────────────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_3', '250.00'), 'processing')
  const cleared = await settleRentPayment(db, part('pi_3', '250.00'), 'paid')
  check('clearing is reported as applied', [cleared.installments, cleared.installmentTotal], [1, 250])
  check('the money lands once', snap(db).paid, 250)
  check('claim promoted, not duplicated', [
    db._state.rent_installments.length,
    db._state.rent_installments[0].status,
  ], [1, 'paid'])
  const again = await settleRentPayment(db, part('pi_3', '250.00'), 'paid')
  check('a third run applies nothing', [again.installments, snap(db).paid], [0, 250])
}

// ── 8. …or it bounces ─────────────────────────────────────────────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_3', '250.00'), 'processing')
  await revertRentPayment(db, part('pi_3', '250.00'))
  check('a bounced clearing instalment changes no total', snap(db).paid, 0)
  check('claim withdrawn so a retry can apply', snap(db).claims, 0)
}

// ── 9. A collected instalment bounces ────────────────────────────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '300.00'), 'paid')
  await settleRentPayment(db, part('pi_2', '200.00'), 'paid')
  await revertRentPayment(db, part('pi_2', '200.00'))
  const s = snap(db)
  check('only its own amount comes back off', s.paid, 300)
  check('the month is still part paid by the rest', s.status, 'partial')
  check('only its claim is withdrawn', s.claims, 1)
}

// ── 10. The last instalment bounces after closing the month ──────────────
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '595.00'), 'paid')
  await settleRentPayment(db, part('pi_2', '200.00'), 'paid')
  await revertRentPayment(db, part('pi_2', '200.00'))
  const s = snap(db)
  check('the month is owed again', [s.paid, s.status], [595, 'partial'])
  check('the settlement date is withdrawn with it', s.paidDate, null)
  // The grace the submission bought goes back with the money: a bounced
  // payment never made anything on time.
  check('and so is the fee amnesty', s.submittedAt, null)
}

// ── 11. A part payment, then the rest paid in full ───────────────────────
//
// The ordinary way a tenant catches up: $300 now, the remaining $495 later
// through the normal full-payment path, which must not be blocked by the
// earlier instalment and must not re-bill what was already paid.
{
  const db = makeDb(UNPAID)
  await settleRentPayment(db, part('pi_1', '300.00'), 'paid')
  await settleRentPayment(db, whole('pi_2'), 'paid')
  const s = snap(db)
  check('the month closes', [s.paid, s.status], [795, 'paid'])
  check('the full payment owns the row', s.intent, 'pi_2')
  check('the instalment claim is left as history', s.claims, 1)
}

// ── 12. Malformed metadata is skipped, not guessed at ────────────────────
{
  const db = makeDb(UNPAID)
  const r = await settleRentPayment(db, part('pi_4', 'not-a-number'), 'paid')
  check('unparseable amount applies nothing', [r.installments, snap(db).paid, snap(db).claims], [0, 0, 0])
}

// ── 13. The claim table's uniqueness is real ─────────────────────────────
//
// Every test above leans on 23505 arriving from Postgres. The fake produces it
// by fiat, so the constraint itself is checked where it actually lives.
{
  const dir = 'supabase/migrations'
  const sql = readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .map(f => readFileSync(`${dir}/${f}`, 'utf8'))
    .join('\n')
  const hasTable = /create table if not exists public\.rent_installments/.test(sql)
  const hasUnique = /unique \(scheduled_payment_id, stripe_payment_intent_id\)/.test(sql)
  const hasGrant = /grant all on public\.rent_installments to anon, authenticated, service_role/.test(sql)
  check('the installments table is declared', hasTable, true)
  check('one claim per (charge, intent)', hasUnique, true)
  check('and the Data API can reach it', hasGrant, true)
}

console.log(`${pass.length} passed`)
for (const p of pass) console.log('  ok   ' + p)
if (fail.length) {
  console.log(`\n${fail.length} FAILED`)
  for (const f of fail) console.log('  FAIL ' + f)
  process.exit(1)
}
console.log('\nall good — no database was touched')
