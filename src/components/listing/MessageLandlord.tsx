'use client'

/**
 * "Ask a question" — the low-barrier door on a listing page.
 *
 * It sits under the inquiry form, and it exists because that form is the wrong
 * shape for most of the people reading it. The form asks for a name, an email,
 * a phone number and a move-in date, and it should: it is a tour request, and a
 * landlord deciding whether to drive over needs all four. But the reader who is
 * not there yet — who wants to know if it is furnished, whether the price is
 * per room, whether they can move in a week early — has two options today, and
 * one of them is to leave. Most of them take it.
 *
 * So this asks for a message and an email address. Two fields, no phone, no
 * date, no account. The conversation it opens is a real `leads` row (the route
 * writes one), so nothing about the landlord's funnel, follow-ups or counts
 * changes — it is the same demand through a lower door.
 *
 * ── THE PROMPTS ──────────────────────────────────────────────────────────────
 * The chips are not suggestions for us; they are the blank-page problem. A
 * reader who would never compose a message from nothing will tap "Is it still
 * available?" and then add a sentence of their own. They fill the box rather
 * than sending anything, so nothing is ever sent in somebody's name that they
 * did not read first — which is also why the opener is prefilled and editable
 * instead of being a one-tap send.
 *
 * ── AFTER SENDING ────────────────────────────────────────────────────────────
 * The reply does not come back to this page; it goes to the member portal,
 * keyed on the address they just typed. So the confirmation says exactly that,
 * names the address, and links to sign-in — the receipt email says the same
 * thing in case they close the tab, which most of them will.
 */

import Link from 'next/link'
import { useState } from 'react'
import { MESSAGE_PROMPTS, suggestedOpener } from '@/lib/listingMessages'

type Props = {
  slug: string
  propertyName: string
  /** Resolved by the listing's own contact resolver — never hardcoded here. */
  landlordFirstName: string | null
  /** Prefilled for a signed-in reader, so they retype nothing. */
  initialEmail?: string
  initialName?: string
}

export default function MessageLandlord({
  slug, propertyName, landlordFirstName, initialEmail = '', initialName = '',
}: Props) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState(() => suggestedOpener(propertyName))
  const [email, setEmail] = useState(initialEmail)
  const [name, setName] = useState(initialName)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const who = landlordFirstName || 'the landlord'
  const canSend = body.trim().length > 0 && email.trim().length > 0

  const send = async () => {
    if (!canSend || sending) return
    setSending(true)
    setError(null)
    try {
      const res = await fetch('/api/listings/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, email: email.trim(), name: name.trim(), body: body.trim() }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setError(json.error || 'That did not send. Please try again.'); return }
      setSent(true)
    } catch {
      setError('That did not send. Please try again.')
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <div className="ml-card ml-sent">
        <style>{MESSAGE_LANDLORD_CSS}</style>
        <div className="ml-tick" aria-hidden="true">✓</div>
        <h3 className="ml-sent-title">Sent to {who}.</h3>
        <p className="ml-sent-body">
          We have emailed <strong>{email.trim()}</strong> to confirm it. When {who} replies,
          it arrives there too — sign in with that same address to read it and answer.
        </p>
        <Link className="ml-sent-cta" href={`/login?next=${encodeURIComponent('/dashboard/messages')}`}>
          Set up my account →
        </Link>
      </div>
    )
  }

  return (
    <div className="ml-card">
      <style>{MESSAGE_LANDLORD_CSS}</style>

      {!open ? (
        <button className="ml-open" onClick={() => setOpen(true)}>
          <span className="ml-open-icon" aria-hidden="true">💬</span>
          <span className="ml-open-text">
            <strong>Just have a question?</strong>
            <span>Message {who} — no phone number, no move-in date, no account.</span>
          </span>
          <span className="ml-open-arrow" aria-hidden="true">→</span>
        </button>
      ) : (
        <>
          <div className="ml-head">
            <h3>Ask {who} a question</h3>
            <p>They are emailed straight away. The reply comes to the address you give.</p>
          </div>

          <div className="ml-prompts">
            {MESSAGE_PROMPTS.map(p => (
              <button
                key={p}
                className="ml-prompt"
                type="button"
                // Appended rather than replacing: a reader who taps two prompts
                // means both, and one that wiped what they had typed would be
                // the fastest way to lose a message.
                onClick={() => setBody(prev => (prev.trim() ? `${prev.trim()} ${p}` : p))}
              >
                {p}
              </button>
            ))}
          </div>

          <textarea
            className="ml-textarea"
            rows={4}
            maxLength={4000}
            placeholder={`Hi ${who} — is ${propertyName} still available?`}
            value={body}
            onChange={e => setBody(e.target.value)}
          />

          <div className="ml-fields">
            <input
              className="ml-input"
              type="text"
              placeholder="Your first name (optional)"
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <input
              className="ml-input"
              type="email"
              inputMode="email"
              placeholder="Your email *"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </div>

          {error && <div className="ml-error">{error}</div>}

          <button className="ml-send" onClick={send} disabled={!canSend || sending}>
            {sending ? 'Sending…' : `Send to ${who}`}
          </button>

          <p className="ml-fine">
            Your email is only used to deliver the reply. Want a viewing instead?
            Use the form above — that one books a time.
          </p>
        </>
      )}
    </div>
  )
}

/**
 * A plain `<style>` rather than `<style jsx>`, which would not reach this
 * component's own JSX once it is rendered from the listing page's helpers. The
 * `--hh-*` tokens carry fallbacks so the card still renders if it is ever
 * mounted outside the marketing layout.
 */
const MESSAGE_LANDLORD_CSS = `
  .ml-card { background: #fff; border: 1.5px solid var(--hh-border-faint, #EFE6E1);
    border-radius: 14px; padding: 16px; margin-top: 12px;
    font-family: var(--hh-font-ui, 'Geist', sans-serif); }

  /* ── Collapsed: the promotion ── */
  .ml-open { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left;
    background: none; border: none; padding: 2px; cursor: pointer; font-family: inherit; }
  .ml-open-icon { font-size: 20px; flex-shrink: 0; }
  .ml-open-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .ml-open-text strong { font-size: 14px; color: var(--hh-text, #1F1517); font-weight: 700; }
  .ml-open-text span { font-size: 12.5px; color: var(--hh-text-muted, #8E7B79); line-height: 1.5; }
  .ml-open-arrow { flex-shrink: 0; font-size: 15px; color: var(--hh-text-muted, #8E7B79); }
  .ml-open:hover .ml-open-arrow { color: var(--hh-primary, #8C1D40); }

  /* ── Open ── */
  .ml-head h3 { font-family: var(--hh-font-display, 'Newsreader', Georgia, serif);
    font-size: 17px; font-weight: 500; color: var(--hh-text, #1F1517); margin-bottom: 4px; }
  .ml-head p { font-size: 12.5px; color: var(--hh-text-muted, #8E7B79); line-height: 1.55;
    margin-bottom: 12px; }

  .ml-prompts { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .ml-prompt { padding: 6px 12px; border-radius: 999px; cursor: pointer; white-space: nowrap;
    border: 1px solid var(--hh-border-faint, #EFE6E1); background: var(--hh-bg, #FFF7F2);
    color: var(--hh-text-2, #6E5B59); font-size: 12px; font-family: inherit; }
  .ml-prompt:hover { border-color: var(--hh-primary, #8C1D40); color: var(--hh-primary, #8C1D40); }

  .ml-textarea { width: 100%; padding: 11px 13px; border-radius: 9px; resize: vertical;
    border: 1.5px solid var(--hh-border-faint, #EFE6E1); font-size: 14px; line-height: 1.55;
    font-family: inherit; color: var(--hh-text, #1F1517); outline: none; background: #fff; }
  .ml-textarea:focus { border-color: var(--hh-primary, #8C1D40); }

  .ml-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
  .ml-input { width: 100%; padding: 11px 13px; border-radius: 9px; font-size: 14px;
    border: 1.5px solid var(--hh-border-faint, #EFE6E1); font-family: inherit;
    color: var(--hh-text, #1F1517); outline: none; background: #fff; }
  .ml-input:focus { border-color: var(--hh-primary, #8C1D40); }

  .ml-send { width: 100%; margin-top: 10px; padding: 13px; border: none; border-radius: 9px;
    background: var(--hh-primary, #8C1D40); color: #fff; font-size: 14.5px; font-weight: 700;
    cursor: pointer; font-family: inherit; }
  .ml-send:disabled { opacity: .45; cursor: not-allowed; }

  .ml-fine { font-size: 11.5px; color: var(--hh-text-muted, #8E7B79); line-height: 1.55;
    margin-top: 9px; }
  .ml-error { margin-top: 10px; padding: 10px 12px; border-radius: 9px; background: #FDECEA;
    border: 1px solid #F6CFCB; font-size: 12.5px; color: #B3261E; }

  /* ── Sent ── */
  .ml-sent { text-align: center; }
  .ml-tick { width: 44px; height: 44px; border-radius: 50%; margin: 2px auto 12px;
    background: #E8F4ED; color: #0F7A43; display: grid; place-items: center;
    font-size: 20px; font-weight: 700; }
  .ml-sent-title { font-family: var(--hh-font-display, 'Newsreader', Georgia, serif);
    font-size: 18px; font-weight: 500; color: var(--hh-text, #1F1517); margin-bottom: 7px; }
  .ml-sent-body { font-size: 13px; color: var(--hh-text-muted, #8E7B79); line-height: 1.6;
    margin-bottom: 14px; }
  .ml-sent-body strong { color: var(--hh-text-2, #6E5B59); }
  .ml-sent-cta { display: inline-block; text-decoration: none; padding: 10px 20px;
    border-radius: 999px; background: var(--hh-primary, #8C1D40); color: #fff;
    font-size: 13px; font-weight: 700; }

  @media (max-width: 420px) {
    .ml-fields { grid-template-columns: 1fr; }
  }
`
