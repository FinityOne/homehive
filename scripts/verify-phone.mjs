/**
 * The phone field, typed into.
 *
 * A formatted input is a trap: every keystroke rewrites the text around the
 * caret, so unless the caret is recomputed from the digits to its left, the
 * field drags the cursor to the end mid-number and backspace lands on a ")"
 * that the formatter instantly puts back — the key goes dead and the renter
 * gives up on the lead form. The cases that have to keep holding:
 *
 *   • Typing ten digits produces (XXX) XXX-XXXX with the caret at the end.
 *   • Ten backspaces empty the field, each one removing exactly one digit.
 *     A press that removes nothing is the bug this file exists to catch.
 *   • Editing mid-number keeps the caret on the digit it was behind.
 *   • A pasted "+1 (480) 555-1234" or "480.555.1234" lands as ten digits.
 *   • Letters are refused outright; an 11th digit cannot be appended.
 *   • Storage is E.164 and only a complete ten-digit number counts as one,
 *     so a half-typed phone can never pass a form's submit check.
 */
const {
  applyPhoneEdit, applyPhoneDelete, formatPhoneWhileTyping,
  phoneDigits, toE164, isCompletePhone, formatPhoneDisplay,
} = await import('../src/lib/phone.ts')

let failures = 0
const ok = (name, cond, detail = '') => {
  if (cond) { console.log(`  ✓ ${name}`) }
  else { failures += 1; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}

/**
 * A stand-in for the field: holds what is on screen and where the caret is,
 * and routes each keystroke exactly as PhoneInput does — the browser's own
 * edit first, then the engine's reformat.
 */
function field(initialDigits = '') {
  const state = {
    display: formatPhoneWhileTyping(phoneDigits(initialDigits)),
    caret: 0,
  }
  state.caret = state.display.length
  const put = (next) => { state.display = next.display; state.caret = next.caret }

  return {
    get display() { return state.display },
    get caret() { return state.caret },
    get digits() { return phoneDigits(state.display) },
    get e164() { return toE164(state.display) },
    moveTo(caret) { state.caret = caret; return this },
    /** Type or paste text at the caret. */
    type(text) {
      for (const ch of text) {
        const raw = state.display.slice(0, state.caret) + ch + state.display.slice(state.caret)
        put(applyPhoneEdit(raw, state.caret + 1))
      }
      return this
    },
    paste(text) {
      const raw = state.display.slice(0, state.caret) + text + state.display.slice(state.caret)
      put(applyPhoneEdit(raw, state.caret + text.length))
      return this
    },
    backspace() {
      const handled = applyPhoneDelete(state.display, state.caret, -1)
      if (handled) { put(handled); return this }
      // The browser's own backspace, then reformat what is left.
      const raw = state.display.slice(0, state.caret - 1) + state.display.slice(state.caret)
      put(applyPhoneEdit(raw, state.caret - 1))
      return this
    },
    forwardDelete() {
      const handled = applyPhoneDelete(state.display, state.caret, 1)
      if (handled) { put(handled); return this }
      const raw = state.display.slice(0, state.caret) + state.display.slice(state.caret + 1)
      put(applyPhoneEdit(raw, state.caret))
      return this
    },
    /** cmd+A then type — the browser hands us just the typed text. */
    selectAllAndType(text) {
      put(applyPhoneEdit(text, text.length))
      return this
    },
  }
}

console.log('\nTyping')
{
  const f = field()
  const seen = []
  for (const ch of '4805551234') { f.type(ch); seen.push(f.display) }
  ok('ten digits format to (480) 555-1234', f.display === '(480) 555-1234', f.display)
  ok('caret ends after the last digit', f.caret === 14, String(f.caret))
  ok('the caret trails every keystroke',
    seen.every((d, i) => d.length >= i + 1),
    seen.join(' | '))
  ok('stores E.164', f.e164 === '+14805551234', f.e164)
  ok('an 11th digit is refused', field().type('48055512345').digits === '4805551234')
  ok('letters never land', field().type('48a0b5551c234').digits === '4805551234')
  ok('the 1 of a dictated "1 480 555 1234" is dropped',
    field().type('14805551234').digits === '4805551234',
    field().type('14805551234').digits)
}

console.log('\nBackspace')
{
  const f = field('4805551234').moveTo(14)
  const counts = []
  for (let i = 0; i < 10; i++) { f.backspace(); counts.push(f.digits.length) }
  ok('ten presses clear the field', f.display === '' && f.digits === '', JSON.stringify(f.display))
  ok('every press removes exactly one digit',
    counts.join(',') === '9,8,7,6,5,4,3,2,1,0',
    counts.join(','))
  // The separators are where a naive field goes dead: the caret sits behind
  // ")", " " or "-", the browser deletes that character, and the formatter
  // writes it straight back — nothing happens, however hard the key is hit.
  const sep = field('4805551234').moveTo(6) // "(480) |555-1234"
  sep.backspace()
  ok('backspacing a separator eats the digit before it',
    sep.digits === '485551234' && sep.display === '(485) 551-234',
    `${sep.digits} / ${sep.display}`)
  ok('…and leaves the caret behind that digit', sep.caret === 3, String(sep.caret))
  ok('a backspace at the very start is harmless',
    field().moveTo(0).backspace().display === '')
  // Caret between the "(" and the first digit: there is nothing to its left,
  // so the press does nothing — but it must not corrupt what is there either.
  ok('backspace behind the first digit is inert',
    field('4').moveTo(1).backspace().display === '(4',
    field('4').moveTo(1).backspace().display)
}

console.log('\nEditing mid-number')
{
  // "(480) 555-1234" — caret after the "8" (index 3). Typing 9 there.
  const f = field('4805551234').moveTo(3)
  f.type('9')
  ok('an inserted digit pushes the rest along', f.digits === '4890555123', f.digits)
  ok('the caret stays behind the digit just typed', f.caret === 4, `${f.caret} in ${f.display}`)

  const d = field('4805551234').moveTo(5) // "(480)| 555-1234"
  d.forwardDelete()
  ok('forward-delete over a separator eats the digit after it',
    d.digits === '480551234' && d.display === '(480) 551-234',
    `${d.digits} / ${d.display}`)
  ok('select-all and retype replaces the number',
    field('4805551234').selectAllAndType('6025559999').digits === '6025559999')
}

console.log('\nPasting')
{
  for (const pasted of ['+1 (480) 555-1234', '480.555.1234', '480-555-1234', '1 480 555 1234', '(480)5551234']) {
    const f = field().paste(pasted)
    ok(`paste ${pasted}`, f.digits === '4805551234' && f.display === '(480) 555-1234', `${f.digits} / ${f.display}`)
  }
}

console.log('\nStorage and validity')
{
  ok('round trip through E.164', formatPhoneDisplay(toE164('(480) 555-1234')) === '(480) 555-1234')
  ok('no digits stores nothing', toE164('') === '' && toE164(null) === '')
  ok('a complete number is complete', isCompletePhone('+14805551234'))
  ok('a part-typed number is not',
    !['4', '480', '48055512', '', null, undefined].some(v => isCompletePhone(v)))
  ok('a non-US value is shown, not mangled', formatPhoneDisplay('+44 20 7946 0958') === '+44 20 7946 0958')
}

console.log(failures === 0 ? '\nAll phone checks passed.\n' : `\n${failures} phone check(s) failed.\n`)
process.exit(failures === 0 ? 0 : 1)
