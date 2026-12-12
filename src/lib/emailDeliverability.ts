/**
 * Addresses that will hard-bounce, so we never send to them.
 *
 * Not validation — a syntax check passes everything here. These are the typo
 * domains people actually produce at signup (`gmail.con` is in the profiles
 * table right now), and at a list size of twenty a single hard bounce is a five
 * percent bounce rate, comfortably above the threshold where a provider starts
 * throttling or suspending a sending domain. Skipping one undeliverable address
 * protects the nineteen deliverable ones.
 *
 * Deliberately a small, certain list. Guessing at a correction and mailing the
 * guess would be worse than not mailing at all.
 *
 * Copied out of the activation cron, which still carries its own inline copy.
 * Deliberately not refactored into it: that cron works, it mails real people on
 * a schedule, and changing it to import this buys nothing visible while risking
 * a broken send. New senders import from here, so the next one does not make a
 * third copy — if the cron ever needs editing for its own reasons, that is the
 * moment to collapse the two.
 */

export const DEAD_DOMAINS = new Set([
  'gmail.con', 'gmail.cm', 'gmail.co', 'gmail.comm', 'gmail.cmo',
  'hotmail.con', 'hotmail.cmo', 'yahoo.con', 'yahoo.cmo',
  'icloud.con', 'outlook.con', 'gmai.com', 'gmial.com', 'gmaill.com',
])

/** True for an address we will not attempt — malformed, or a known typo domain. */
export function looksUndeliverable(email: string): boolean {
  const at = email.lastIndexOf('@')
  if (at < 1 || at === email.length - 1) return true
  const domain = email.slice(at + 1).toLowerCase()
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) return true
  return DEAD_DOMAINS.has(domain)
}

/**
 * A first name worth greeting someone by.
 *
 * Falls back to the local part of the address, which is usually a name, and
 * only then to "there" — "Hi there" is fine, "Hi gp85254" is not.
 */
export function firstNameOf(fullName: string | null | undefined, email: string): string {
  const n = (fullName ?? '').trim()
  if (n) return n.split(/\s+/)[0]
  const local = email.split('@')[0].replace(/[._\-+].*$/, '')
  return /^[a-z]+$/i.test(local) && local.length > 1
    ? local[0].toUpperCase() + local.slice(1).toLowerCase()
    : 'there'
}
