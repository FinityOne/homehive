/**
 * Proves a takeover never releases anybody the landlord did not release.
 *
 * This is the highest-stakes derivation in the portal, because its output is
 * not a number a landlord can sanity-check — it is a sentence telling them who
 * they may chase for unpaid rent. Get it wrong in the reassuring direction and
 * there is no error, no red pill and no exception: there is a tenant who left
 * in January, a replacement who stopped paying in April, and a landlord who was
 * told on this screen that it was handled.
 *
 * The failures it is written against, in order of how expensive they are:
 *
 *   1. **Silence read as release.** `undecided` treated as "released", or shown
 *      as a neutral grey "to be confirmed". Nobody is released from a signed
 *      lease by nobody saying anything. `undecided` must read exactly as
 *      `guaranteed`, and must be flagged as unpapered.
 *
 *   2. **The release backdated.** A reassignment agreed in March applied to
 *      January's rent. A release takes effect from its handover date and not a
 *      day before it, or the landlord loses a claim they still had.
 *
 *   3. **The invented handover.** Deriving a rent gap, a lateness verdict or a
 *      liability answer from an `effective_from` that was never agreed.
 *
 *   4. **Signed mistaken for safe.** A takeover marked `signed` over a
 *      replacement nobody screened, shown as ready. Signed is not screened.
 *
 *   5. **A declined request that changed something.** The landlord said no, so
 *      the lease is exactly as it was, and no figure here may suggest otherwise.
 *
 * Run: npm run verify:takeovers
 */
const {
  liableOn, takeoverState, takeoverBlockers, rentGap, sortTakeovers,
  tallyTakeovers, daysBetween, CHECKLIST, RELEASE_META, STATE_META,
  REASON_META, STATUS_LABEL, STATUS_ORDER, DEPOSIT_META,
} = await import('../src/lib/takeovers.ts')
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

const t = (over = {}) => ({
  id: 'tk1', owner_id: 'o1', lease_id: 'l1', property_id: 'p1',
  outgoing_tenant_id: 'lt1', outgoing_name: 'Priya', outgoing_email: 'p@x.com',
  reason: 'study_abroad', release_type: 'guaranteed',
  effective_from: shift(-30),
  replacement_lead_id: null, replacement_name: 'Marco', replacement_email: 'm@x.com',
  status: 'signed', fee_amount: 150, deposit_handling: 'transferred',
  replacement_screened: true, paperwork_signed: true,
  rent_chain_confirmed: true, keys_handed_over: true,
  notes: null, requested_at: '2026-10-01T00:00:00Z', decided_at: '2026-10-02T00:00:00Z',
  created_at: '', updated_at: '',
  property: { id: 'p1', name: 'Del Rio', slug: 'del-rio' },
  lease: { id: 'l1', start_date: shift(-200), end_date: shift(200), rent_amount: 900, unit_number: 'Room B' },
  ...over,
})

// ── Trap 1: silence releases nobody ────────────────────────────────────────
{
  const undecided = liableOn(t({ release_type: 'undecided' }), TODAY)
  check('an unagreed release still leaves the original tenant liable', undecided.outgoingStillLiable, true)
  check('…and is never read as released', undecided.party !== 'replacement', true)
  check('…it is read as both, exactly like a guarantee', undecided.party, 'both')
  check('…and is flagged as unpapered', undecided.unagreed, true)
  check('…and the sentence says why', undecided.statement.includes('silence does not release anyone'), true)

  const guaranteed = liableOn(t({ release_type: 'guaranteed' }), TODAY)
  check('a guarantee reaches the same party', guaranteed.party, undecided.party)
  check('…but is not flagged as unagreed', guaranteed.unagreed, false)

  // Shown in a warning colour, never a neutral grey.
  check('an unagreed release is coloured as a warning', RELEASE_META['undecided'].color, '#9f1239')
  check('…and its meaning line says who is liable', RELEASE_META['undecided'].meaning.includes('still liable'), true)
}

// ── Trap 2: a release is never backdated ───────────────────────────────────
{
  const released = t({ release_type: 'released', effective_from: shift(-30) })
  const before = liableOn(released, shift(-60))
  check('rent before the handover is the original tenant’s', before.party, 'outgoing')
  check('…even under a full reassignment', before.outgoingStillLiable, true)

  const after = liableOn(released, shift(-10))
  check('rent after the handover is the replacement’s', after.party, 'replacement')
  check('…and only then is the original tenant free', after.outgoingStillLiable, false)
  check('…and the sentence says they cannot be chased', after.statement.includes('cannot be chased'), true)

  // The boundary day itself belongs to the replacement: `effective_from` is the
  // FIRST day they are responsible, not the day after.
  const onTheDay = liableOn(released, shift(-30))
  check('the handover day itself is the replacement’s first day', onTheDay.party, 'replacement')
}

// ── Trap 3: never invent a handover date ───────────────────────────────────
{
  const noDate = t({
    effective_from: null, status: 'approved',
    replacement_lead_id: null, replacement_name: null, replacement_email: null,
  })
  const l = liableOn(noDate, TODAY)
  check('with no date agreed the original tenant is liable', l.party, 'outgoing')
  check('…and the sentence says no date is agreed', l.statement.includes('no handover date'), true)
  check('…and it is flagged as unagreed', l.unagreed, true)
  check('…and no rent gap is computed from nothing', rentGap(noDate, TODAY), null)
  check('…and it reads as searching, not as late', takeoverState(noDate, TODAY), 'searching')
}
{
  // A replacement found, every box ticked, and still no day on which the rent
  // changes hands. That is the "month that is nobody's" in its purest form, and
  // it is emphatically not "papered and ready".
  const dateless = t({ status: 'signed', effective_from: null })
  check('all boxes ticked with no handover date is still blocked', takeoverState(dateless, TODAY), 'blocked')
  check('…and the missing date is named as the blocker', takeoverBlockers(dateless, TODAY), ['Handover date agreed'])
}
{
  // A release to nobody is not a release. With no replacement found, the
  // original tenant owes the rent outright whatever the agreed terms say —
  // there is no second party for a guarantee to stand behind.
  const nobody = t({
    status: 'approved', release_type: 'released', effective_from: shift(-10),
    replacement_lead_id: null, replacement_name: null, replacement_email: null,
  })
  const l = liableOn(nobody, TODAY)
  check('a reassignment with nobody to reassign to releases nobody', l.party, 'outgoing')
  check('…and the original tenant is still liable', l.outgoingStillLiable, true)
  check('…and the sentence says there is nobody to pass it to', l.statement.includes('nobody for the rent to pass to'), true)
}
{
  // Even a full reassignment with no date cannot release anyone — there is no
  // day for the release to start on.
  const l = liableOn(t({ release_type: 'released', effective_from: null }), TODAY)
  check('a reassignment with no date releases nobody', l.outgoingStillLiable, true)
}

// ── Trap 4: signed is not screened ─────────────────────────────────────────
{
  const unscreened = t({ status: 'signed', replacement_screened: false })
  check('a papered takeover with an unscreened replacement is blocked', takeoverState(unscreened, TODAY), 'blocked')
  check('…and says what is outstanding', takeoverBlockers(unscreened, TODAY), ['Replacement screened'])
  check('…and blocked demands the landlord', STATE_META['blocked'].urgent, true)

  const clear = t({ status: 'signed' })
  check('everything checked is ready', takeoverState(clear, TODAY), 'ready')
  check('…with nothing outstanding', takeoverBlockers(clear, TODAY), [])
}
{
  // An unagreed release is a blocker in its own right — the one gap that costs
  // money rather than time, and invisible on four booleans.
  const b = takeoverBlockers(t({ release_type: 'undecided' }), TODAY)
  check('an unagreed release blocks completion', b, ['Release terms agreed in writing'])
}
{
  // Keys cannot have been handed over for a tenancy that has not started, so
  // they are not a blocker yet. Otherwise every well-run takeover looks
  // incomplete for weeks.
  const future = t({ effective_from: shift(30), keys_handed_over: false })
  check('keys are not outstanding before the handover date', takeoverBlockers(future, TODAY), [])
  check('…and the takeover reads as ready', takeoverState(future, TODAY), 'ready')

  const past = t({ effective_from: shift(-5), keys_handed_over: false })
  check('…but they are outstanding once it has passed', takeoverBlockers(past, TODAY), ['Keys handed over'])
}

// ── Trap 5: a declined request changed nothing ─────────────────────────────
{
  for (const status of ['declined', 'withdrawn']) {
    const dead = t({ status, release_type: 'released', effective_from: shift(-60) })
    const l = liableOn(dead, TODAY)
    check(`a ${status} request leaves the original tenant liable`, l.party, 'outgoing')
    check(`…even though it named a release`, l.outgoingStillLiable, true)
    check(`…and says the lease is unchanged`, l.statement.includes('unchanged'), true)
    check(`…and it is closed`, takeoverState(dead, TODAY), 'closed')
    check(`…and carries no rent gap`, rentGap(dead, TODAY), null)
  }
}

// ── State: what is true, not what was clicked ──────────────────────────────
check('an unanswered request needs the landlord', takeoverState(t({ status: 'requested' }), TODAY), 'awaiting_decision')
check('…and that is urgent', STATE_META['awaiting_decision'].urgent, true)
{
  const noReplacement = { replacement_lead_id: null, replacement_name: null, replacement_email: null }
  const searching = t({ status: 'approved', effective_from: shift(30), ...noReplacement })
  check('approved with the date ahead and nobody found is searching', takeoverState(searching, TODAY), 'searching')

  const late = t({ status: 'approved', effective_from: shift(-10), ...noReplacement })
  check('…and once the date passes with nobody found it is unfilled', takeoverState(late, TODAY), 'unfilled')
  check('…which is urgent', STATE_META['unfilled'].urgent, true)
  check('…and the blurb names who still owes the rent', STATE_META['unfilled'].blurb.includes('original tenant still owes'), true)
}
{
  // A lead with no name typed is still a replacement — the join to the leads
  // pipeline is the whole point, and it must count.
  const viaLead = t({
    status: 'approved', replacement_lead_id: 'lead-1',
    replacement_name: null, replacement_email: null,
    replacement_screened: false,
  })
  check('a replacement identified only by lead still counts as found', takeoverState(viaLead, TODAY), 'blocked')
}
check('completed is done', takeoverState(t({ status: 'completed' }), TODAY), 'done')

// ── The rent gap: only when it is real, and always with a name ─────────────
{
  const noReplacement = { replacement_lead_id: null, replacement_name: null, replacement_email: null }
  const unfilled = t({ status: 'approved', effective_from: shift(-10), ...noReplacement })
  const gap = rentGap(unfilled, TODAY)
  check('ten days past an unfilled handover is a ten-day gap', gap.days, 10)
  check('…priced from the lease rent', gap.amount, 300)
  check('…and owed by the original tenant', gap.owedBy, 'outgoing')

  const future = t({ status: 'approved', effective_from: shift(10), ...noReplacement })
  check('a handover still ahead is a plan, not a gap', rentGap(future, TODAY), null)

  const filled = t({ status: 'signed', effective_from: shift(-10) })
  check('a papered takeover has no gap', rentGap(filled, TODAY), null)
}
{
  // No rent on the lease: report the days, withhold the money. A reassuring
  // "$0" over a real gap is worse than no figure.
  const noReplacement = { replacement_lead_id: null, replacement_name: null, replacement_email: null }
  const unpriced = t({
    status: 'approved', effective_from: shift(-10), ...noReplacement,
    lease: { id: 'l1', start_date: shift(-200), end_date: shift(200), rent_amount: null, unit_number: 'Room B' },
  })
  const gap = rentGap(unpriced, TODAY)
  check('an unpriced lease still reports the days', gap.days, 10)
  check('…but never a zero-dollar gap', gap.amount, null)
}

// ── Totals ─────────────────────────────────────────────────────────────────
{
  const noReplacement = { replacement_lead_id: null, replacement_name: null, replacement_email: null }
  const rows = [
    t({ id: 'a', status: 'requested' }),
    t({ id: 'b', status: 'approved', effective_from: shift(-10), ...noReplacement }),
    t({ id: 'c', status: 'signed', replacement_screened: false }),
    t({ id: 'd', status: 'completed' }),
    t({ id: 'e', status: 'declined' }),
    t({ id: 'f', status: 'approved', effective_from: shift(30), ...noReplacement, release_type: 'undecided' }),
  ]
  const tot = tallyTakeovers(rows, TODAY)
  check('the headline counts only what needs the landlord', tot.needsYou, 3)
  check('…one awaiting an answer', tot.awaitingDecision, 1)
  check('…one unfilled', tot.unfilled, 1)
  check('…one blocked', tot.blocked, 1)
  check('…one still searching', tot.searching, 1)
  check('…with the unfilled rent counted', tot.rentAtRisk, 300)
  check('…one release unpapered', tot.unagreed, 1)
  // Fees on live takeovers only: a closed request earned nothing.
  check('…and fees exclude the closed request', tot.fees, 750)
}
{
  // A release nobody agreed on a takeover that already completed is history.
  const tot = tallyTakeovers([t({ status: 'completed', release_type: 'undecided' })], TODAY)
  check('a completed takeover is not nagged about its paperwork', tot.unagreed, 0)
}

// ── Sorting ────────────────────────────────────────────────────────────────
{
  const noReplacement = { replacement_lead_id: null, replacement_name: null, replacement_email: null }
  const sorted = sortTakeovers([
    t({ id: 'done', status: 'completed' }),
    t({ id: 'ready', status: 'signed' }),
    t({ id: 'ask', status: 'requested' }),
    t({ id: 'late', status: 'approved', effective_from: shift(-10), ...noReplacement }),
    t({ id: 'blocked', status: 'signed', replacement_screened: false }),
  ], TODAY)
  check('the landlord’s answer is wanted first', sorted.map(r => r.id), ['ask', 'late', 'blocked', 'ready', 'done'])
}

// ── Metadata is complete, so nothing renders unlabelled ────────────────────
check('every status has a label', STATUS_ORDER.every(s => !!STATUS_LABEL[s]), true)
check('every reason has display metadata', Object.keys(REASON_META).length, 8)
check('every deposit handling explains itself', Object.values(DEPOSIT_META).every(d => d.meaning.length > 20), true)
check('every checklist step names its risk', CHECKLIST.every(c => c.risk.length > 20), true)
check('…and there are four of them', CHECKLIST.length, 4)
check('an undecided deposit says what you are holding', DEPOSIT_META['undecided'].meaning.includes('somebody who is leaving'), true)

// ── Dates ──────────────────────────────────────────────────────────────────
check('days between is a plain subtraction', daysBetween(shift(-10), TODAY), 10)
check('…and runs backwards', daysBetween(TODAY, shift(-10)), -10)

// ── Report ─────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ok   ${line}`)
if (fail.length) {
  console.log(`\n${pass.length} passed\n\n${fail.length} FAILED:`)
  for (const line of fail) console.log(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n${pass.length} passed`)
console.log('✓ a takeover never releases anybody the landlord did not release, never backdates a release, and never calls a signed takeover safe')
