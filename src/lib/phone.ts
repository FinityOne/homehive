/**
 * One phone format for the whole app.
 *
 * Storage shape is E.164 (`+1XXXXXXXXXX`) — that is what every lead surface,
 * `tel:` link and email reads back. Display shape is `(XXX) XXX-XXXX`. These
 * helpers are pure so the server routes can normalise what a client posted
 * without importing the input component.
 */

/** Strip any formatting and return at most the 10 local digits (no country code). */
export function phoneDigits(val: string | null | undefined): string {
  let stripped = (val ?? '').replace(/\D/g, '')
  // A US number pasted or typed with its country code: 1 (480) 555-1234.
  if (stripped.length > 10 && stripped[0] === '1') stripped = stripped.slice(1)
  return stripped.slice(0, 10)
}

/**
 * The 10 digits of a US number, or '' if this is not one.
 *
 * Unlike `phoneDigits` this does not truncate: "+44 20 7946 0958" has twelve
 * digits and is not a US number, and taking its first ten would print a London
 * landline as "(442) 079-4609".
 */
function strictUsDigits(val: string | null | undefined): string {
  let stripped = (val ?? '').replace(/\D/g, '')
  if (stripped.length === 11 && stripped[0] === '1') stripped = stripped.slice(1)
  return stripped.length === 10 ? stripped : ''
}

/** Convert any phone-ish value to E.164 (+1XXXXXXXXXX). '' when there are no digits. */
export function toE164(value: string | null | undefined): string {
  const d = phoneDigits(value)
  return d ? `+1${d}` : ''
}

/** True only for a complete 10-digit US number. */
export function isCompletePhone(value: string | null | undefined): boolean {
  return strictUsDigits(value) !== ''
}

/** Format any stored phone value (E.164, formatted, or raw) to (XXX) XXX-XXXX. */
export function formatPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) return ''
  const digits = strictUsDigits(phone)
  // Not a US 10-digit number — show what we were given rather than mangle it.
  if (!digits) return phone
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

/** Progressive display used while someone is typing. */
export function formatPhoneWhileTyping(digits: string): string {
  if (!digits) return ''
  if (digits.length <= 3) return `(${digits}`
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

// ─── The editing engine ──────────────────────────────────────────────────────
// Formatting a field as it is typed moves the text under the caret, so the
// caret has to be recomputed from the one thing the formatting cannot move:
// how many digits sit to its left. These two functions are the whole of it,
// kept pure so `npm run verify:phone` can type and backspace through them.

export interface PhoneEdit {
  /** The 10-or-fewer local digits. */
  digits: string
  /** What the field should show. */
  display: string
  /** Where the caret belongs in `display`. */
  caret: number
}

function countDigits(s: string): number {
  let n = 0
  for (const ch of s) if (ch >= '0' && ch <= '9') n++
  return n
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9'
}

/** Index in `formatted` just after its `n`-th digit. */
function caretAfterDigit(formatted: string, n: number): number {
  if (n <= 0) return formatted ? 1 : 0 // just inside the leading "("
  let seen = 0
  for (let i = 0; i < formatted.length; i++) {
    if (isDigit(formatted[i])) {
      seen++
      if (seen === n) return i + 1
    }
  }
  return formatted.length
}

function edit(digits: string, digitsBeforeCaret: number): PhoneEdit {
  const display = formatPhoneWhileTyping(digits)
  return { digits, display, caret: caretAfterDigit(display, digitsBeforeCaret) }
}

/**
 * The user typed, pasted, or deleted a selection, leaving `nextValue` in the
 * field with the caret at `caret`. Letters and extra digits fall away; the
 * caret stays with the digit it was behind.
 */
export function applyPhoneEdit(nextValue: string, caret: number): PhoneEdit {
  const digits = phoneDigits(nextValue)
  return edit(digits, Math.min(countDigits(nextValue.slice(0, caret)), digits.length))
}

/**
 * Backspace (`-1`) or Delete (`+1`) pressed with the caret against a
 * formatting character — "(", ")", " " or "-". The browser would remove that
 * character, the formatter would put it straight back, and the key would feel
 * dead; so eat the neighbouring digit instead.
 *
 * Returns null when the keypress is an ordinary one the browser should handle.
 */
export function applyPhoneDelete(display: string, caret: number, direction: -1 | 1): PhoneEdit | null {
  const digits = phoneDigits(display)
  const before = countDigits(display.slice(0, caret))

  if (direction === -1) {
    if (caret === 0 || isDigit(display[caret - 1])) return null // ordinary backspace
    if (before === 0) return edit(digits, 0) // nothing behind the "(" to eat
    return edit(digits.slice(0, before - 1) + digits.slice(before), before - 1)
  }

  if (display[caret] === undefined || isDigit(display[caret])) return null // ordinary delete
  return edit(digits.slice(0, before) + digits.slice(before + 1), before)
}
