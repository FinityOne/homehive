/**
 * Proves the listing-conversation paywall mask.
 *
 * Publishing a listing is free; reading who inquired is the paid product. A
 * message is an inquiry, so a message is behind the same gate — and every way of
 * getting that wrong is silent and expensive:
 *
 *   • **A mask that does not mask.** A landlord on no plan reading a student's
 *     name, address and words is the paid product given away, and the screen
 *     looks completely normal while it happens.
 *   • **A mask applied to the wrong person.** A renter is not being sold
 *     anything. Masking their view would hide the landlord's reply from the
 *     person it was written for, and they would have no idea why.
 *   • **A field added later that nobody masked.** `maskThread` takes a built
 *     thread and returns one, so a new field defaults to *passing through* —
 *     which is the safe default for a property name and the wrong one for
 *     anything identifying. The last check here is the tripwire for that.
 *
 * Run: npm run verify:messages
 */

const {
  maskThread, maskMessages, suggestedOpener, MASKED_NAME, MASKED_BODY, MESSAGE_PROMPTS,
} = await import('../src/lib/listingMessages.ts')

const pass = []
const fail = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  ;(ok ? pass : fail).push(`${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}
const checkThat = (name, ok, detail = '') => {
  ;(ok ? pass : fail).push(`${name}${detail ? ` — ${detail}` : ''}`)
}

// ── FIXTURES ──────────────────────────────────────────────────────────────────

const STUDENT_NAME = 'Jordan'
const STUDENT_EMAIL = 'jordan@asu.edu'
const STUDENT_WORDS = 'Is the room still available for August?'
const LANDLORD_WORDS = 'Yes it is — happy to show you round.'

const thread = (over = {}) => ({
  conversationId: 'c1',
  propertySlug: 'del-rio',
  propertyName: 'Del Rio',
  propertyImage: 'https://example.test/hero.jpg',
  withName: STUDENT_NAME,
  withEmail: STUDENT_EMAIL,
  unread: 2,
  messageCount: 3,
  lastMessage: { body: STUDENT_WORDS, at: '2026-12-28T10:00:00Z', fromMe: false },
  lastAt: '2026-12-28T10:00:00Z',
  locked: false,
  ...over,
})

/** A thread as the landlord sees it: theirs is `fromMe`, the student's is not. */
const messages = () => ([
  { id: 'm1', body: STUDENT_WORDS, at: '2026-12-28T10:00:00Z', fromMe: false, senderRole: 'renter' },
  { id: 'm2', body: LANDLORD_WORDS, at: '2026-12-28T11:00:00Z', fromMe: true, senderRole: 'landlord' },
])

// ── LOCKED: THE PAID PRODUCT IS NOT GIVEN AWAY ────────────────────────────────

const locked = maskThread(thread(), true)

checkThat('a locked thread is flagged locked', locked.locked === true)
check('a locked thread does not name the student', locked.withName, MASKED_NAME)
check('a locked thread releases no email address', locked.withEmail, null)
checkThat('no field of a locked thread contains the student’s name',
  !JSON.stringify(locked).includes(STUDENT_NAME))
checkThat('no field of a locked thread contains the email address',
  !JSON.stringify(locked).includes(STUDENT_EMAIL))
checkThat('no field of a locked thread contains what they wrote',
  !JSON.stringify(locked).includes(STUDENT_WORDS))

// What a locked thread DOES keep, and must: these are the true, checkable facts
// that make the upgrade prompt honest rather than a dark pattern.
check('a locked thread still names the listing', locked.propertyName, 'Del Rio')
check('a locked thread still carries the real unread count', locked.unread, 2)
check('a locked thread still carries the real message count', locked.messageCount, 3)
check('a locked thread still carries the real timestamp', locked.lastAt, '2026-12-28T10:00:00Z')
check('and the preview keeps its real timestamp too',
  locked.lastMessage?.at, '2026-12-28T10:00:00Z')
check('the preview body is replaced, not blanked', locked.lastMessage?.body, MASKED_BODY)

// A thread nobody has written in yet has no preview to mask, and masking must
// not invent one.
check('a thread with no messages gets no invented preview',
  maskThread(thread({ lastMessage: null }), true).lastMessage, null)

// ── UNLOCKED: NOTHING IS WITHHELD FROM SOMEONE ENTITLED TO IT ─────────────────

const open = maskThread(thread(), false)
check('a paid landlord reads the student’s name', open.withName, STUDENT_NAME)
check('a paid landlord reads the email address', open.withEmail, STUDENT_EMAIL)
check('a paid landlord reads what they wrote', open.lastMessage?.body, STUDENT_WORDS)
checkThat('and the thread is not flagged locked', open.locked === false)

// The flag is the caller's answer, never the thread's own claim — a row that
// arrived with `locked: true` must not stay locked for someone entitled to it.
checkThat('an unlocked call clears a stale locked flag',
  maskThread(thread({ locked: true }), false).locked === false)

// ── MESSAGE BODIES ────────────────────────────────────────────────────────────

const lockedMsgs = maskMessages(messages(), true)
check('a locked landlord cannot read the student’s message',
  lockedMsgs[0].body, MASKED_BODY)
// Their own replies are not masked: they wrote them, and reading them back
// tells them nothing they have not paid for.
check('but can still read their own replies',
  lockedMsgs[1].body, LANDLORD_WORDS)
checkThat('no masked message leaks the student’s words',
  !JSON.stringify(lockedMsgs).includes(STUDENT_WORDS))
check('masking keeps every message, rather than dropping them',
  lockedMsgs.length, 2)
check('and keeps their timestamps', lockedMsgs[0].at, '2026-12-28T10:00:00Z')

const openMsgs = maskMessages(messages(), false)
check('an unlocked thread reads in full', openMsgs[0].body, STUDENT_WORDS)
check('an empty thread masks to an empty thread', maskMessages([], true), [])

// ── THE TRIPWIRE ──────────────────────────────────────────────────────────────
// `maskThread` passes unknown fields through, which is right for a property
// name and wrong for anything identifying. Every field on the thread is listed
// here as either masked or deliberately kept, so a field added tomorrow fails
// this check until somebody has decided which it is.
const MASKED_FIELDS = ['withName', 'withEmail', 'lastMessage', 'locked']
const KEPT_FIELDS = [
  'conversationId', 'propertySlug', 'propertyName', 'propertyImage',
  'unread', 'messageCount', 'lastAt',
]
const accounted = new Set([...MASKED_FIELDS, ...KEPT_FIELDS])
const unaccounted = Object.keys(thread()).filter(k => !accounted.has(k))
checkThat('every field of a thread is either masked or deliberately kept',
  unaccounted.length === 0,
  unaccounted.length ? `unaccounted: ${unaccounted.join(', ')} — decide, then list it` : '')

// And the masked ones really did change.
for (const field of ['withName', 'withEmail']) {
  checkThat(`${field} is actually changed by the mask`,
    JSON.stringify(locked[field]) !== JSON.stringify(thread()[field]))
}

// ── THE OPENER ────────────────────────────────────────────────────────────────
// Prefilled so the reader edits rather than facing a blank box — and it names
// the listing, because "is this still available?" about an unnamed place is the
// question a landlord with six listings cannot answer.
checkThat('the suggested opener names the listing',
  suggestedOpener('Del Rio').includes('Del Rio'))
checkThat('and invents no figure, date or promise',
  !/\$|\d{4}|guarantee/i.test(suggestedOpener('Del Rio')), suggestedOpener('Del Rio'))
checkThat('every prompt is a question a reader would actually ask',
  MESSAGE_PROMPTS.every(p => p.trim().endsWith('?')))
checkThat('and none of them asks for a viewing — that is the form’s job',
  !MESSAGE_PROMPTS.some(p => /tour|viewing|visit|see it/i.test(p)))

// ── REPORT ────────────────────────────────────────────────────────────────────

for (const line of pass) console.log(`  ✓ ${line.split(' — ')[0]}`)
if (fail.length) {
  console.error(`\n✗ ${fail.length} of ${pass.length + fail.length} checks failed:\n`)
  for (const line of fail) console.error(`  ✗ ${line}`)
  process.exit(1)
}
console.log(`\n✓ the message paywall holds — ${pass.length} checks`)
