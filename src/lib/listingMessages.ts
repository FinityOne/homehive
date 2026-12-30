/**
 * Renter ↔ landlord conversations about a listing: their shape, and the one
 * place that decides how much of a thread a landlord on no plan may read.
 *
 * This file is the counterpart to `roommateProfile.ts` for the other half of
 * the messaging product, and it carries the same kind of single boundary. There
 * it was consent — a surname is released on an acceptance and not before. Here
 * it is the paywall: publishing a listing is free, and reading who inquired is
 * what a landlord pays for. A message is an inquiry, so a message is behind the
 * same gate, and `maskThread` is the only thing that applies it.
 *
 * ── WHY MASKED AND NOT HIDDEN ────────────────────────────────────────────────
 * A locked thread still appears in the inbox, still says a real person wrote a
 * real message, still says which listing and when. What it withholds is the
 * name, the address and the words. That is the same shape `leadInterestEmails`
 * already uses for a locked lead, and it is deliberate on both: "three people
 * messaged you about Del Rio this week" is true, checkable, and a reason to
 * start a plan. An empty inbox is none of those, and a free landlord with an
 * empty inbox concludes the product does not work rather than that it is
 * locked.
 *
 * Nothing here is invented. If the mask is on, the counts and the timestamps
 * are the real counts and the real timestamps — only the identifying fields and
 * the message bodies are withheld.
 */

/** Which side of a thread the caller is. Derived server-side, never passed in. */
export type ThreadSide = 'renter' | 'landlord'

export type ListingMessage = {
  id: string
  body: string
  at: string
  /** True when the caller wrote it, whichever side they are. */
  fromMe: boolean
  senderRole: ThreadSide
}

export type ListingThread = {
  conversationId: string
  propertySlug: string
  propertyName: string
  propertyImage: string | null
  /** The other participant, as this caller may see them. */
  withName: string
  withEmail: string | null
  unread: number
  messageCount: number
  lastMessage: { body: string; at: string; fromMe: boolean } | null
  lastAt: string
  /**
   * Set only for a landlord with no active plan. When true, `withName`,
   * `withEmail` and every message body have been replaced — see `maskThread`.
   * The UI reads this to draw the lock and the upgrade prompt; it does not
   * decide it.
   */
  locked: boolean
}

/** What a locked thread shows where the renter's name would be. */
export const MASKED_NAME = 'A student'
export const MASKED_BODY = 'Message hidden — start a plan to read it and reply.'

/**
 * Hide a locked thread's identifying fields and its contents.
 *
 * Takes an already-built thread rather than raw rows, so there is exactly one
 * shape to mask and a field added to `ListingThread` tomorrow is visibly either
 * masked here or deliberately left alone. `locked` is the caller's answer to
 * "is this landlord on a plan", required rather than optional for the same
 * reason `publicCard`'s `connected` is: a caller who has not thought about it
 * cannot get the unmasked version by forgetting an argument.
 */
export function maskThread(thread: ListingThread, locked: boolean): ListingThread {
  if (!locked) return { ...thread, locked: false }
  return {
    ...thread,
    withName: MASKED_NAME,
    withEmail: null,
    lastMessage: thread.lastMessage
      ? { body: MASKED_BODY, at: thread.lastMessage.at, fromMe: thread.lastMessage.fromMe }
      : null,
    locked: true,
  }
}

/** The same mask, over the messages of an opened thread. */
export function maskMessages(messages: ListingMessage[], locked: boolean): ListingMessage[] {
  if (!locked) return messages
  // A landlord's own replies are not masked: they wrote them, and reading them
  // back tells them nothing they have not paid for. Only the renter's words are
  // behind the gate.
  return messages.map(m => (m.fromMe ? m : { ...m, body: MASKED_BODY }))
}

/**
 * The opening line a listing page offers to send.
 *
 * Offered as a starting point in the box rather than sent on the reader's
 * behalf: a prefilled message the reader can edit gets past the blank-page
 * problem, and a message they never saw being sent in their name is something
 * else entirely. The listing's own name is in it because "is this still
 * available?" about an unnamed place is the question a landlord with six
 * listings cannot answer.
 */
export function suggestedOpener(propertyName: string): string {
  return `Hi — is ${propertyName} still available? I had a couple of questions about it.`
}

/**
 * The prompts under the box.
 *
 * These are the questions this audience actually asks, which is why there is no
 * "schedule a viewing" among them — that is the inquiry form's job, it is one
 * tap away, and a reader who wanted it would have pressed it. These are for the
 * reader who is not ready to ask for a tour and currently leaves instead.
 */
export const MESSAGE_PROMPTS = [
  'Is it still available?',
  'Is it furnished?',
  'What is included in rent?',
  'Can I move in earlier?',
  'Are pets allowed?',
] as const
