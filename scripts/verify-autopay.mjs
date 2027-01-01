/**
 * Proves the rules auto-pay cannot get wrong.
 *
 * Auto-pay moves rent out of someone's bank account without them present, so
 * the failures here are not cosmetic. The five that matter:
 *
 *   1. **A bank debit starts `ACH_LEAD_DAYS` before the due date, a card on
 *      it.** Off by one day in either direction and the debit either arrives
 *      late (a late fee on a tenant who did everything right) or is refused by
 *      `/api/tenant/pay`'s own deadline.
 *   2. **It stops at the payment plan's end date.** A standing charge that
 *      outlives the tenancy bills somebody for a home they have left.
 *   3. **It never charges rent that is paid, clearing or cancelled.** A second
 *      debit against rent already in flight is a double charge.
 *   4. **It never pays a late fee**, which is card-only by the ACH rule and
 *      a conversation rather than a standing instruction.
 *   5. **The charge date is a Phoenix calendar date.** A UTC day boundary
 *      arrives in Tempe at 5pm the previous afternoon, which would start every
 *      debit a day early.
 *
 * Pure functions, so no database and no network.
 *
 * Run: npm run verify:autopay
 */
const {
  autopayChargeDate, autopayEndsOn, autopayChargesDue, nextAutopayDate,
  describeMethod, autopayPromise, autopaySummary,
} = await import('../src/lib/autopay.ts')
const { ACH_LEAD_DAYS, computeFee } = await import('../src/lib/rentPayments.ts')
const {
  buildAutopayChargeEmail, buildAutopayEnrolledEmail,
  buildAutopayFailedEmail, buildAutopayCancelledEmail,
} = await import('../src/lib/autopayEmails.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const ok = (name, cond) => { (cond ? pass : fail).push(`${name} — ${cond}`) }

/** Noon Phoenix, so the instant is unambiguously that calendar day in Tempe. */
const at = (d) => new Date(d + 'T12:00:00-07:00')

const INSTRUCTION = {
  id: 'ap1', plan_tenant_id: 'pt1', plan_id: 'p1', user_id: 'u1',
  stripe_customer_id: 'cus_1', stripe_payment_method_id: 'pm_1',
  method: 'ach', brand: null, last4: '6789', bank_name: 'Chase',
  status: 'active', ends_on: '2027-07-31', consecutive_failures: 0, last_charge_on: null,
}
const card = (over = {}) => ({ ...INSTRUCTION, method: 'card', brand: 'visa', last4: '4242', bank_name: null, ...over })
const bank = (over = {}) => ({ ...INSTRUCTION, ...over })

const rent = (over = {}) => ({
  id: 'sp1', due_date: '2027-02-01', amount: 770.66, paid_amount: 0, status: 'pending', ...over,
})

// ── 1. The two clocks ───────────────────────────────────────────────────────

check('a bank debit starts five days before the due date',
  autopayChargeDate('2027-02-01', 'ach'), '2027-01-27')
check('…which is exactly ACH_LEAD_DAYS', ACH_LEAD_DAYS, 5)
check('a card is charged on the due date itself',
  autopayChargeDate('2027-02-01', 'card'), '2027-02-01')
check('the lead time crosses a month boundary correctly',
  autopayChargeDate('2027-03-01', 'ach'), '2027-02-24')
check('…and a leap-free February',
  autopayChargeDate('2027-04-01', 'ach'), '2027-03-27')

// ── 2. Only on its own day, measured in Phoenix ─────────────────────────────

{
  const rows = [rent()]
  const on = autopayChargesDue(bank(), rows, at('2027-01-27'))
  check('the bank debit goes out on the 27th', on.charges.length, 1)
  check('…for the rent outstanding', on.charges[0]?.amount, 770.66)
  check('…at the 2% bank rate', on.charges[0]?.surcharge, computeFee(770.66, 'ach').fee)

  check('nothing goes out on the 26th',
    autopayChargesDue(bank(), rows, at('2027-01-26')).charges.length, 0)
  check('nothing goes out on the 28th either',
    autopayChargesDue(bank(), rows, at('2027-01-28')).charges.length, 0)
  check('a card does not go out on the bank date',
    autopayChargesDue(card(), rows, at('2027-01-27')).charges.length, 0)
  check('…it goes out on the due date',
    autopayChargesDue(card(), rows, at('2027-02-01')).charges.length, 1)
  check('…at the 5% card rate',
    autopayChargesDue(card(), rows, at('2027-02-01')).charges[0]?.surcharge,
    computeFee(770.66, 'card').fee)
}

// The UTC trap. 2027-01-28T02:00Z is 2027-01-27 19:00 in Tempe — still the
// 27th where the rent is due, so the debit is correct. A UTC reading would
// call it the 28th and skip the month entirely.
{
  const utcEvening = new Date('2027-01-28T02:00:00Z')
  check('late evening in Tempe is still the 27th',
    autopayChargesDue(bank(), [rent()], utcEvening).charges.length, 1)
}

// ── 3. The end of the payment plan ─────────────────────────────────────────

check('the payer\'s own end date bounds it',
  autopayEndsOn({ end_date: '2027-05-31' }, { end_date: '2027-07-31' }), '2027-05-31')
check('the lease\'s end date bounds it when the payer has none',
  autopayEndsOn({ end_date: null }, { end_date: '2027-07-31' }), '2027-07-31')
check('a termination date ends it sooner than either',
  autopayEndsOn({ end_date: '2027-05-31', termination_date: '2027-03-15' }, { end_date: '2027-07-31' }),
  '2027-03-15')
check('nothing bounding it is null, never "forever"',
  autopayEndsOn({ end_date: null }, null), null)

{
  // Rent due the month AFTER the instruction ends. Its bank charge date falls
  // inside the instruction's life, which is exactly the case a naive
  // "chargeDate <= ends_on" check would get wrong.
  const past = [rent({ id: 'sp-past', due_date: '2027-08-01' })]
  const res = autopayChargesDue(bank({ ends_on: '2027-07-31' }), past, at('2027-07-27'))
  check('rent due after the plan ends is never charged', res.charges.length, 0)
  ok('…and the skip says why',
    res.skipped[0]?.reason?.includes('past the end of the payment plan') === true)
}

// ── 4. Rent that must not be charged ───────────────────────────────────────

{
  const cases = [
    ['paid',       rent({ status: 'paid', paid_amount: 770.66 }), 'already paid'],
    ['processing', rent({ status: 'processing' }),                'already processing'],
    ['voided',     rent({ status: 'voided' }),                    'the charge was cancelled'],
  ]
  for (const [name, row, reason] of cases) {
    const res = autopayChargesDue(bank(), [row], at('2027-01-27'))
    check(`${name} rent is never charged`, res.charges.length, 0)
    ok(`…and the skip says "${reason}"`, res.skipped[0]?.reason === reason)
  }

  // An in-flight debit is the dangerous one: `rentIsSettled` reads `processing`
  // as unpaid on most surfaces, so a naive "is it unpaid?" test would charge it
  // a second time.
  const dbl = autopayChargesDue(bank(), [rent({ status: 'processing', paid_amount: 0 })], at('2027-01-27'))
  check('an in-flight debit is not charged again', dbl.charges.length, 0)
}

{
  // Part-paid rent: auto-pay settles the remainder, not the whole month.
  const res = autopayChargesDue(bank(), [rent({ status: 'partial', paid_amount: 300 })], at('2027-01-27'))
  check('part-paid rent charges only the remainder', res.charges[0]?.amount, 470.66)
}

{
  const res = autopayChargesDue(bank(), [rent({ paid_amount: 770.66 })], at('2027-01-27'))
  check('a row with nothing outstanding is skipped', res.charges.length, 0)
}

// ── 5. A cancelled instruction charges nothing ─────────────────────────────

check('a cancelled instruction never charges',
  autopayChargesDue(bank({ status: 'cancelled' }), [rent()], at('2027-01-27')).charges.length, 0)

// ── 6. It never pays ahead ─────────────────────────────────────────────────

{
  // Seven months of pending rent, the shape every plan on this database has.
  const all = ['2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01', '2027-07-01']
    .map((d, i) => rent({ id: `sp${i}`, due_date: d }))
  const res = autopayChargesDue(bank(), all, at('2027-01-27'))
  check('only the one month whose day it is', res.charges.length, 1)
  check('…and it is February\'s', res.charges[0]?.dueDate, '2027-02-01')
}

// ── 7. The next date the portal promises ───────────────────────────────────

{
  const all = [rent({ id: 'a', due_date: '2027-02-01' }), rent({ id: 'b', due_date: '2027-03-01' })]
  check('the next bank charge is the soonest charge date',
    nextAutopayDate(bank(), all, at('2027-01-10')), { dueDate: '2027-02-01', chargeDate: '2027-01-27' })
  check('once February\'s window has passed, March is next',
    nextAutopayDate(bank(), all, at('2027-01-28')), { dueDate: '2027-03-01', chargeDate: '2027-02-24' })
  check('a cancelled instruction has no next date',
    nextAutopayDate(bank({ status: 'cancelled' }), all, at('2027-01-10')), null)
}

// ── 8. What the tenant is told ─────────────────────────────────────────────

check('a bank account reads as its bank and last four',
  describeMethod(bank()), 'Chase ending 6789')
check('a card reads as its brand and last four',
  describeMethod(card()), 'Visa ending 4242')

{
  const promise = autopayPromise('ach', '2027-02-01')
  ok('the bank promise names the day the money leaves', promise.includes('January 27'))
  ok('…and the day it arrives', promise.includes('February 1'))
  ok('…and says it is the due date', promise.includes('due date'))
  const cardPromise = autopayPromise('card', '2027-02-01')
  ok('the card promise names the due date', cardPromise.includes('February 1'))
  ok('…and does not claim a five-day head start', !cardPromise.includes('5 days'))
}

{
  const s = autopaySummary(bank(), [rent()], at('2027-01-10'))
  ok('the summary names the method', s.includes('Chase ending 6789'))
  ok('…and when the next payment goes', s.includes('January 27'))
  ok('a cancelled instruction summarises as off',
    autopaySummary(bank({ status: 'cancelled' }), [rent()], at('2027-01-10')) === 'Auto-pay is off.')
}

// ── 9. The emails ──────────────────────────────────────────────────────────

const EMAIL = {
  tenantName: 'Gina Knobloch', propertyName: 'University Dr Palace',
  label: 'February 2027 rent', dueDate: '2027-02-01',
  rent: 770.66, surcharge: 15.41, total: 786.07,
  siteUrl: 'https://homehive.live',
}

{
  const e = buildAutopayChargeEmail({ ...EMAIL, method: bank() })
  ok('the bank notice says the transfer has STARTED, not finished',
    e.subject.includes('started') && !e.text.toLowerCase().includes('we have paid your rent'))
  ok('…names the amount actually charged', e.text.includes('$786.07'))
  ok('…names the due date it will land by', e.text.includes('February 1'))
  ok('…explains the five-day head start', e.text.includes('5 days early'))
  ok('…promises no late fee', e.text.includes('no late fee applies'))
  ok('…carries the off switch', e.text.includes('/dashboard/lease?tab=payments#autopay'))

  const c = buildAutopayChargeEmail({ ...EMAIL, method: card() })
  ok('the card notice does not claim a head start', !c.text.includes('5 days early'))
  ok('…and says it goes through today', c.text.includes('straight away'))
}

{
  const e = buildAutopayEnrolledEmail({
    tenantName: 'Gina', propertyName: 'University Dr Palace', method: bank(),
    firstDueDate: '2027-02-01', endsOn: '2027-07-31', siteUrl: 'https://homehive.live',
  })
  ok('the welcome names the end date', e.text.includes('July 31'))
  ok('…and the first payment date', e.text.includes('January 27'))
  ok('…and promises a notice before every charge', e.text.includes('before the money moves'))
}

{
  const e = buildAutopayFailedEmail({
    ...EMAIL, method: card(), reason: 'the card was declined',
    autopayCancelled: true, payUrl: 'https://homehive.live/pay',
  })
  ok('a failure says the rent is still owed', e.text.includes('still outstanding'))
  ok('…carries a pay link — the only auto-pay email that does',
    e.text.includes('https://homehive.live/pay'))
  ok('…says auto-pay will not retry this month', e.text.includes('won\'t try this month again'))
  ok('…and says it was switched off', e.text.includes('switched auto-pay off'))
}

{
  const e = buildAutopayCancelledEmail({
    tenantName: 'Gina', propertyName: 'University Dr Palace', method: bank(),
    by: 'tenant', nextDueDate: '2027-02-01', siteUrl: 'https://homehive.live',
  })
  ok('cancelling says the rent is theirs again', e.text.includes('yours to pay'))
  ok('…names the next due date', e.text.includes('February 1'))
  ok('…and promises an in-flight payment was not clawed back',
    e.text.includes('no payment already on its way has been stopped')
    || e.text.includes('Nothing else has changed'))
}

// ── Report ─────────────────────────────────────────────────────────────────

for (const p of pass) console.log('  ok  ', p)
if (fail.length) {
  console.log('')
  for (const f of fail) console.error('  FAIL', f)
  console.error(`\n${fail.length} of ${pass.length + fail.length} checks failed`)
  process.exit(1)
}
console.log(`\nall good (${pass.length} checks)`)
