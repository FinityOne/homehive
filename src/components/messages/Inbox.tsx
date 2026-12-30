'use client'

/**
 * The listing-conversation inbox, used by both portals.
 *
 * One component rather than two because the landlord's inbox and the renter's
 * are the same object seen from opposite ends — the server already decided
 * which side the caller is on and masked accordingly, so the client has no
 * side-specific logic left beyond the words in the empty state. Two copies
 * would be two places for the bubble alignment, the read marking and the
 * optimistic send to drift.
 *
 * ── WHY IT LOOKS LIKE WHATSAPP ───────────────────────────────────────────────
 * Not decoration. A landlord answering ten students needs to see, in one glance,
 * who is waiting and what was last said — which is a thread list with an unread
 * count, sorted by recency, next to the open conversation. That layout is
 * WhatsApp's because it is the right one for the job, and because it is the one
 * this audience already knows: nobody has to be taught where the reply box is.
 * The pieces that are load-bearing:
 *
 *   • **Two panes on desktop, one at a time on mobile.** A phone shows the list
 *     or the thread, never a 140px-wide version of both.
 *   • **Outgoing bubbles right and tinted, incoming left and white**, with the
 *     tail on the outer corner. This is the only thing that makes a long thread
 *     readable without labels on every line.
 *   • **Day separators.** "Tuesday" between two bubbles is what turns a list of
 *     times into a conversation with a shape.
 *   • **Enter sends, Shift+Enter breaks.** Every chat box this audience uses
 *     behaves this way; one that does not feels broken rather than different.
 *
 * What it deliberately does not have: typing indicators, read receipts shown to
 * the sender, and online status. All three are real-time presence we do not
 * have, and faking any of them would be inventing a fact about a person.
 */

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { ListingMessage, ListingThread } from '@/lib/listingMessages'

type Flavor = 'landlord' | 'member'

type OpenThread = {
  conversationId: string
  side: 'renter' | 'landlord'
  locked: boolean
  propertySlug: string
  propertyName: string
  propertyImage: string | null
  withName: string
  withEmail: string | null
  messages: ListingMessage[]
}

async function authedFetch(url: string, init?: RequestInit) {
  const { data: { session } } = await supabase.auth.getSession()
  return fetch(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token ?? ''}`,
    },
  })
}

export default function Inbox({ flavor }: { flavor: Flavor }) {
  const [threads, setThreads] = useState<ListingThread[] | null>(null)
  const [locked, setLocked] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [open, setOpen] = useState<OpenThread | null>(null)
  const [openLoading, setOpenLoading] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const endRef = useRef<HTMLDivElement | null>(null)

  const loadThreads = useCallback(async () => {
    const res = await authedFetch('/api/messages')
    if (!res.ok) { setThreads([]); return }
    const json = await res.json().catch(() => null)
    setThreads(json?.threads ?? [])
    setLocked(!!json?.locked)
  }, [])

  useEffect(() => { loadThreads() }, [loadThreads])

  // Opening a thread re-fetches it: the list carries only the last message, and
  // opening is also what marks the other side's messages read, which is a
  // server decision rather than something the client can assert.
  useEffect(() => {
    if (!openId) { setOpen(null); return }
    let cancelled = false
    setOpenLoading(true)
    setError(null)
    authedFetch(`/api/messages?conversationId=${encodeURIComponent(openId)}`)
      .then(async res => {
        const json = await res.json().catch(() => ({}))
        if (cancelled) return
        setOpenLoading(false)
        if (!res.ok) { setError(json.error || 'Could not open that conversation.'); return }
        setOpen(json as OpenThread)
        // The unread badge clears as soon as it is read, without waiting for a
        // refetch of the whole list.
        setThreads(prev => prev?.map(t =>
          t.conversationId === openId ? { ...t, unread: 0 } : t) ?? prev)
      })
      .catch(() => { if (!cancelled) { setOpenLoading(false); setError('Could not open that conversation.') } })
    return () => { cancelled = true }
  }, [openId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'auto' })
  }, [open?.messages])

  const send = async () => {
    const body = draft.trim()
    if (!body || sending || !open) return
    setSending(true)
    setError(null)
    const res = await authedFetch('/api/messages', {
      method: 'POST',
      body: JSON.stringify({ conversationId: open.conversationId, body }),
    })
    const json = await res.json().catch(() => ({}))
    setSending(false)
    if (!res.ok) { setError(json.error || 'That did not send.'); return }
    const message = json.message as ListingMessage
    setOpen(prev => (prev ? { ...prev, messages: [...prev.messages, message] } : prev))
    setDraft('')
    // The list's preview and its order both depend on this message, so the
    // cheapest correct thing is to re-read it.
    loadThreads()
  }

  const visible = (threads ?? []).filter(t => {
    if (!query.trim()) return true
    const q = query.trim().toLowerCase()
    return t.withName.toLowerCase().includes(q) || t.propertyName.toLowerCase().includes(q)
  })

  const isLandlord = flavor === 'landlord'

  return (
    <div className={`mi mi-${flavor}`}>
      <style>{INBOX_CSS}</style>

      {/* The paywall notice, once above the list rather than once per locked
          row. Never shown to a renter — they are not being sold anything. */}
      {locked && (
        <div className="mi-locked-banner">
          <div>
            <strong>Your messages are locked.</strong> Students are writing to you —
            we can tell you how many and when, but not who or what they said. A plan
            unlocks every conversation, including the ones already waiting.
          </div>
          <Link className="mi-locked-cta" href="/landlord/subscribe">See plans</Link>
        </div>
      )}

      <div className={`mi-panes${openId ? ' thread-open' : ''}`}>
        {/* ── Thread list ── */}
        <aside className="mi-list">
          <div className="mi-list-head">
            <input
              className="mi-search"
              type="search"
              placeholder={isLandlord ? 'Search students or listings' : 'Search landlords or listings'}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>

          <div className="mi-list-scroll">
            {threads === null ? (
              <div className="mi-list-note">Loading…</div>
            ) : visible.length === 0 ? (
              <div className="mi-list-note">
                {threads.length === 0
                  ? (isLandlord
                      ? 'No messages yet. Students who message you about a listing land here.'
                      : 'No messages yet. Ask a landlord a question from any listing and the conversation opens here.')
                  : 'Nothing matches that search.'}
              </div>
            ) : visible.map(t => (
              <button
                key={t.conversationId}
                className={`mi-row${t.conversationId === openId ? ' on' : ''}`}
                onClick={() => setOpenId(t.conversationId)}
              >
                <div className="mi-thumb">
                  {t.propertyImage
                    ? <img src={t.propertyImage} alt="" />
                    : <span>{t.propertyName[0]?.toUpperCase()}</span>}
                </div>
                <div className="mi-row-body">
                  <div className="mi-row-top">
                    <span className="mi-row-name">{t.withName}</span>
                    <span className="mi-row-when">{shortWhen(t.lastAt)}</span>
                  </div>
                  <div className="mi-row-prop">{t.propertyName}</div>
                  <div className={`mi-row-last${t.unread > 0 ? ' unread' : ''}`}>
                    {t.locked && <span className="mi-lock" aria-label="locked">🔒 </span>}
                    {t.lastMessage
                      ? `${t.lastMessage.fromMe ? 'You: ' : ''}${t.lastMessage.body}`
                      : 'No messages yet'}
                  </div>
                </div>
                {t.unread > 0 && <span className="mi-badge">{t.unread}</span>}
              </button>
            ))}
          </div>
        </aside>

        {/* ── Conversation ── */}
        <section className="mi-thread">
          {!openId ? (
            <div className="mi-blank">
              <div className="mi-blank-icon" aria-hidden="true">✉</div>
              <p>{isLandlord
                ? 'Pick a conversation to read and reply.'
                : 'Pick a conversation to read.'}</p>
            </div>
          ) : openLoading || !open ? (
            <div className="mi-blank"><p>{error ?? 'Opening…'}</p></div>
          ) : (
            <>
              <header className="mi-thread-head">
                <button className="mi-back" onClick={() => setOpenId(null)} aria-label="Back to conversations">←</button>
                <div className="mi-thumb sm">
                  {open.propertyImage
                    ? <img src={open.propertyImage} alt="" />
                    : <span>{open.propertyName[0]?.toUpperCase()}</span>}
                </div>
                <div className="mi-thread-id">
                  <div className="mi-thread-name">{open.withName}</div>
                  <Link className="mi-thread-prop" href={`/homes/${open.propertySlug}`}>
                    {open.propertyName} →
                  </Link>
                </div>
                {open.withEmail && (
                  <a className="mi-thread-mail" href={`mailto:${open.withEmail}`}>{open.withEmail}</a>
                )}
              </header>

              <div className="mi-bubbles">
                {open.messages.length === 0 ? (
                  <div className="mi-list-note">Nothing said yet.</div>
                ) : open.messages.map((m, i) => {
                  const prev = open.messages[i - 1]
                  const newDay = !prev || !sameDay(prev.at, m.at)
                  return (
                    <div key={m.id}>
                      {newDay && <div className="mi-day"><span>{dayLabel(m.at)}</span></div>}
                      <div className={`mi-bubble${m.fromMe ? ' mine' : ''}${open.locked && !m.fromMe ? ' locked' : ''}`}>
                        <div className="mi-bubble-body">{m.body}</div>
                        <div className="mi-bubble-when">{clock(m.at)}</div>
                      </div>
                    </div>
                  )
                })}
                <div ref={endRef} />
              </div>

              {open.locked ? (
                <div className="mi-composer locked">
                  <span>Start a plan to read this conversation and reply to it.</span>
                  <Link className="mi-send" href="/landlord/subscribe">See plans</Link>
                </div>
              ) : (
                <div className="mi-composer">
                  <textarea
                    className="mi-input"
                    rows={1}
                    maxLength={4000}
                    placeholder={`Message ${open.withName}…`}
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
                    }}
                  />
                  <button
                    className="mi-send"
                    onClick={send}
                    disabled={sending || draft.trim().length === 0}
                  >
                    {sending ? '…' : 'Send'}
                  </button>
                </div>
              )}

              {error && <div className="mi-error">{error}</div>}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

// ── Time ─────────────────────────────────────────────────────────────────────
// All of it is rendered in the reader's own locale and zone, deliberately: a
// message is a wall-clock event between two people, unlike rent, which is
// judged in America/Phoenix and must never use the browser's zone.

function clock(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function sameDay(a: string, b: string): boolean {
  const x = new Date(a), y = new Date(b)
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
}

function dayLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const today = new Date()
  const yest = new Date(); yest.setDate(today.getDate() - 1)
  if (sameDay(iso, today.toISOString())) return 'Today'
  if (sameDay(iso, yest.toISOString())) return 'Yesterday'
  const days = (Date.now() - d.getTime()) / 86_400_000
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'long' })
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function shortWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const days = (Date.now() - d.getTime()) / 86_400_000
  if (days < 1) return clock(iso)
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' })
  return d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' })
}

/**
 * Rendered as a plain `<style>` rather than `<style jsx>`, which does not reach
 * JSX returned from a helper. The two flavours differ only in their accent
 * variables, set on `.mi-landlord` / `.mi-member` — the layout is identical
 * because it is the same screen.
 */
const INBOX_CSS = `
  .mi { --mi-ink: #1F1517; --mi-ink-2: #6E5B59; --mi-ink-3: #8E7B79;
    --mi-line: #E3D9D5; --mi-surface: #ffffff; --mi-field: #F4EFEA;
    font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
  /* Landlord chrome is the portal's teal; the member portal is the logo maroon.
     Only these three tokens change between them. */
  .mi-landlord { --mi-accent: #146b7d; --mi-accent-ink: #0f5663; --mi-mine: #DCF3F6; }
  .mi-member   { --mi-accent: #8C1D40; --mi-accent-ink: #6E1733; --mi-mine: #FBEEF2; }

  .mi-locked-banner { display: flex; align-items: center; justify-content: space-between;
    gap: 16px; flex-wrap: wrap; margin-bottom: 14px; padding: 14px 18px;
    background: #FFF8E6; border: 1px solid #FFE4A3; border-radius: 12px;
    font-size: 13.5px; line-height: 1.6; color: #6E5B59; }
  .mi-locked-banner strong { color: #8A5A00; }
  .mi-locked-cta { flex-shrink: 0; text-decoration: none; padding: 9px 18px; border-radius: 999px;
    background: var(--mi-accent); color: #fff; font-size: 13px; font-weight: 700; }

  .mi-panes { display: grid; grid-template-columns: 340px 1fr; gap: 0;
    height: calc(100vh - 190px); min-height: 460px;
    border: 1px solid var(--mi-line); border-radius: 14px; overflow: hidden;
    background: var(--mi-surface); }

  /* ── List ── */
  .mi-list { display: flex; flex-direction: column; min-width: 0;
    border-right: 1px solid var(--mi-line); background: var(--mi-surface); }
  .mi-list-head { padding: 12px; border-bottom: 1px solid var(--mi-line); }
  .mi-search { width: 100%; padding: 9px 14px; border-radius: 999px; font-size: 13px;
    border: 1px solid var(--mi-line); background: var(--mi-field); outline: none;
    font-family: inherit; color: var(--mi-ink); }
  .mi-search:focus { border-color: var(--mi-accent); background: #fff; }
  .mi-list-scroll { flex: 1; overflow-y: auto; }
  .mi-list-note { padding: 22px 18px; font-size: 13px; line-height: 1.6; color: var(--mi-ink-3); }

  .mi-row { display: flex; align-items: center; gap: 11px; width: 100%; text-align: left;
    padding: 12px 14px; background: none; border: none; border-bottom: 1px solid #F2EBE7;
    cursor: pointer; font-family: inherit; }
  .mi-row:hover { background: #FBF8F5; }
  .mi-row.on { background: var(--mi-mine); }
  .mi-row-body { min-width: 0; flex: 1; }
  .mi-row-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .mi-row-name { font-size: 14px; font-weight: 600; color: var(--mi-ink);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mi-row-when { font-size: 11px; color: var(--mi-ink-3); flex-shrink: 0; }
  .mi-row-prop { font-size: 11.5px; color: var(--mi-accent-ink); font-weight: 600; margin-top: 1px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mi-row-last { font-size: 12.5px; color: var(--mi-ink-3); margin-top: 3px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mi-row-last.unread { color: var(--mi-ink); font-weight: 600; }
  .mi-lock { font-size: 11px; }
  .mi-badge { flex-shrink: 0; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
    background: var(--mi-accent); color: #fff; font-size: 11px; font-weight: 700;
    display: grid; place-items: center; }

  .mi-thumb { width: 42px; height: 42px; border-radius: 10px; flex-shrink: 0; overflow: hidden;
    background: var(--mi-field); display: grid; place-items: center;
    font-size: 16px; font-weight: 700; color: var(--mi-accent-ink); }
  .mi-thumb.sm { width: 36px; height: 36px; border-radius: 8px; font-size: 14px; }
  .mi-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }

  /* ── Thread ── */
  .mi-thread { display: flex; flex-direction: column; min-width: 0;
    /* The faint weave behind the bubbles. Two tiny repeating gradients rather
       than an image: it is the texture that stops a long thread reading as a
       flat document, and it must not cost a request. */
    background-color: #FBF8F5;
    background-image:
      repeating-linear-gradient(45deg, rgba(31,21,23,0.014) 0 2px, transparent 2px 7px),
      repeating-linear-gradient(-45deg, rgba(31,21,23,0.014) 0 2px, transparent 2px 7px); }

  .mi-blank { flex: 1; display: grid; place-content: center; justify-items: center; gap: 10px;
    padding: 40px; text-align: center; color: var(--mi-ink-3); font-size: 14px; }
  .mi-blank-icon { width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center;
    background: var(--mi-field); font-size: 22px; color: var(--mi-accent-ink); }

  .mi-thread-head { display: flex; align-items: center; gap: 11px; padding: 11px 16px;
    background: var(--mi-surface); border-bottom: 1px solid var(--mi-line); }
  .mi-back { display: none; background: none; border: none; cursor: pointer; font-size: 20px;
    color: var(--mi-ink-2); padding: 0 4px 0 0; line-height: 1; }
  .mi-thread-id { min-width: 0; flex: 1; }
  .mi-thread-name { font-size: 15px; font-weight: 700; color: var(--mi-ink); }
  .mi-thread-prop { font-size: 12px; color: var(--mi-accent-ink); text-decoration: none; font-weight: 600; }
  .mi-thread-prop:hover { text-decoration: underline; }
  .mi-thread-mail { font-size: 12px; color: var(--mi-ink-3); text-decoration: none;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
  .mi-thread-mail:hover { color: var(--mi-accent); }

  .mi-bubbles { flex: 1; overflow-y: auto; padding: 18px 16px; display: flex;
    flex-direction: column; gap: 4px; }

  .mi-day { text-align: center; margin: 14px 0 10px; }
  .mi-day span { display: inline-block; padding: 3px 12px; border-radius: 999px;
    background: rgba(255,255,255,0.9); border: 1px solid var(--mi-line);
    font-size: 11px; font-weight: 600; color: var(--mi-ink-2); }

  .mi-bubble { max-width: 74%; width: fit-content; margin: 3px 0; padding: 7px 11px 5px;
    background: var(--mi-surface); border-radius: 10px; border-top-left-radius: 3px;
    box-shadow: 0 1px 1px rgba(31,21,23,0.07); }
  .mi-bubble.mine { margin-left: auto; background: var(--mi-mine);
    border-top-left-radius: 10px; border-top-right-radius: 3px; }
  .mi-bubble.locked { font-style: italic; color: var(--mi-ink-3); }
  .mi-bubble-body { font-size: 14px; line-height: 1.55; color: var(--mi-ink);
    white-space: pre-wrap; overflow-wrap: anywhere; }
  .mi-bubble.locked .mi-bubble-body { color: var(--mi-ink-3); }
  .mi-bubble-when { font-size: 10.5px; color: var(--mi-ink-3); text-align: right; margin-top: 2px; }

  .mi-composer { display: flex; align-items: flex-end; gap: 9px; padding: 11px 14px;
    background: var(--mi-surface); border-top: 1px solid var(--mi-line); }
  .mi-composer.locked { align-items: center; justify-content: space-between; gap: 14px;
    font-size: 13px; color: var(--mi-ink-3); }
  .mi-input { flex: 1; resize: none; max-height: 120px; padding: 10px 14px; border-radius: 18px;
    border: 1px solid var(--mi-line); background: var(--mi-field); font-family: inherit;
    font-size: 14px; line-height: 1.5; color: var(--mi-ink); outline: none; }
  .mi-input:focus { border-color: var(--mi-accent); background: #fff; }
  .mi-send { flex-shrink: 0; padding: 10px 20px; border-radius: 999px; border: none;
    background: var(--mi-accent); color: #fff; font-size: 13.5px; font-weight: 700;
    cursor: pointer; font-family: inherit; text-decoration: none; }
  .mi-send:disabled { opacity: .45; cursor: not-allowed; }

  .mi-error { padding: 10px 16px; background: #FDECEA; border-top: 1px solid #F6CFCB;
    font-size: 13px; color: #B3261E; }

  /* ── One pane at a time on a phone ── */
  @media (max-width: 860px) {
    .mi-panes { grid-template-columns: 1fr; height: calc(100vh - 170px); }
    .mi-panes .mi-thread { display: none; }
    .mi-panes.thread-open .mi-list { display: none; }
    .mi-panes.thread-open .mi-thread { display: flex; }
    .mi-back { display: block; }
    .mi-bubble { max-width: 86%; }
    .mi-thread-mail { display: none; }
  }
`
