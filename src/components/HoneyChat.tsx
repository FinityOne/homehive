'use client'

/**
 * Honey's chat surface — the whole of `/honey`.
 *
 * The script lives in `src/lib/honey.ts`; this file only plays it. It holds the
 * transcript, walks the journey's nodes, and calls `/api/honey/matches` when a
 * node asks for listings.
 *
 * Three decisions worth knowing before editing:
 *
 *  1. The background moves, the content does not. Everything animated is on a
 *     fixed layer behind the panel at low opacity and a 40–70s period, so it
 *     reads as ambient light rather than motion you track. `prefers-reduced-
 *     motion` freezes it outright. The message bubbles and the composer sit on
 *     near-opaque surfaces for the same reason: glass is the frame, never the
 *     thing you are trying to read through.
 *
 *  2. Gold fills, dark text. The page is dark, which is the only place the
 *     brand's gold is allowed to be a fill — it is 1.6:1 on cream. Every gold
 *     surface here carries ink-900 text, and no gold is ever used as text.
 *
 *  3. The search params are read from `window.location` in an effect rather
 *     than `useSearchParams`, which would drag a Suspense boundary into a page
 *     whose shell should render instantly. `?start=<journey>` opens a journey,
 *     `?restart=1` returns to the menu.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  HONEY_GREETING,
  HONEY_NAME,
  HONEY_PATH,
  JOURNEYS,
  JOURNEY_BY_ID,
  criteriaFrom,
  mergeAnswers,
  nextNode,
  routeFreeText,
  summaryChips,
  type CostLine,
  type HoneyAction,
  type HoneyAnswers,
  type HoneyJourney,
  type HoneyJourneyId,
  type HoneyNode,
  type HoneyOption,
} from '@/lib/honey'
import type { HoneyMatchCard } from '@/app/api/honey/matches/route'

// ── TRANSCRIPT ───────────────────────────────────────────────────────────────

type Msg =
  | { id: string; from: 'honey'; kind: 'text'; text: string }
  | { id: string; from: 'you'; kind: 'text'; text: string }
  | { id: string; from: 'honey'; kind: 'brief'; lines: readonly CostLine[] }
  | {
      id: string
      from: 'honey'
      kind: 'matches'
      chips: string[]
      cards: HoneyMatchCard[]
      note: string | null
    }
  | { id: string; from: 'honey'; kind: 'actions'; actions: readonly HoneyAction[] }
  | { id: string; from: 'honey'; kind: 'menu' }

/** What the composer area is offering right now. */
type Prompt =
  | { kind: 'menu' }
  | { kind: 'options'; node: HoneyNode & { kind: 'ask' | 'brief' }; journey: HoneyJourney }
  | { kind: 'none' }

let seq = 0
const nextId = () => `m${++seq}`

const money = (n: number) => `$${n.toLocaleString('en-US')}`

/**
 * How long Honey appears to think before a line lands. Long enough to read as
 * a person typing, short enough that a six-line journey never feels gated —
 * and capped, because a long paragraph should not cost four seconds.
 */
const typingFor = (text: string) => Math.min(1150, 320 + text.length * 7)

const EMPTY_NOTE: Record<string, string> = {
  no_inventory:
    "There is nothing live on HomeHive at this second — which happens between terms. Post what you need and you will be first in line when it changes.",
  nothing_close:
    "Nothing live right now clears that bar, and I would rather say so than pad the list. Two things that work: widen the budget or the commute, or post what you need so hosts come to you.",
  roommate_request:
    "You are looking for a person rather than a place, so listings are not the answer — the roommates board is.",
}

export default function HoneyChat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [typing, setTyping] = useState(false)
  const [prompt, setPrompt] = useState<Prompt>({ kind: 'none' })
  const [picked, setPicked] = useState<string[]>([])
  const [draft, setDraft] = useState('')

  const answersRef = useRef<HoneyAnswers>({})
  const journeyRef = useRef<HoneyJourney | null>(null)
  const aliveRef = useRef(true)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => () => { aliveRef.current = false }, [])

  const push = useCallback((m: Msg) => {
    setMessages(prev => [...prev, m])
  }, [])

  /** Honey's lines land one at a time, with the typing dots in between. */
  const say = useCallback(async (lines: readonly string[]) => {
    for (const line of lines) {
      if (!aliveRef.current) return
      setTyping(true)
      await new Promise(r => setTimeout(r, typingFor(line)))
      if (!aliveRef.current) return
      setTyping(false)
      push({ id: nextId(), from: 'honey', kind: 'text', text: line })
    }
  }, [push])

  // ── WALKING A JOURNEY ──────────────────────────────────────────────────────

  const enter = useCallback(async (node: HoneyNode | null) => {
    const journey = journeyRef.current
    if (!node || !journey) {
      setPrompt({ kind: 'menu' })
      push({ id: nextId(), from: 'honey', kind: 'menu' })
      return
    }

    setPrompt({ kind: 'none' })
    setPicked([])
    await say(node.say)
    if (!aliveRef.current) return

    if (node.kind === 'ask' || node.kind === 'brief') {
      if (node.kind === 'brief') push({ id: nextId(), from: 'honey', kind: 'brief', lines: node.lines })
      setPrompt({ kind: 'options', node, journey })
      return
    }

    if (node.kind === 'wrap') {
      push({ id: nextId(), from: 'honey', kind: 'actions', actions: node.actions })
      setPrompt({ kind: 'menu' })
      return
    }

    // ── matches ──
    setTyping(true)
    const answers = answersRef.current
    let cards: HoneyMatchCard[] = []
    let emptyReason: string | null = 'no_inventory'
    let chips = summaryChips(answers)

    try {
      const res = await fetch('/api/honey/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: criteriaFrom(answers) }),
      })
      if (res.ok) {
        const data = await res.json()
        cards = Array.isArray(data.matches) ? data.matches : []
        emptyReason = data.emptyReason ?? null
        if (Array.isArray(data.chips) && data.chips.length) chips = data.chips
      } else {
        emptyReason = 'fetch_failed'
      }
    } catch {
      emptyReason = 'fetch_failed'
    }

    if (!aliveRef.current) return
    setTyping(false)

    const note = cards.length
      ? null
      : emptyReason === 'fetch_failed'
        ? 'I could not reach the listings just now. The browse page has all of them if you want to look while I sort myself out.'
        : EMPTY_NOTE[emptyReason ?? ''] ?? EMPTY_NOTE.nothing_close

    push({ id: nextId(), from: 'honey', kind: 'matches', chips, cards, note })

    await enter(nextNode(journey, node.id))
  }, [push, say])

  const startJourney = useCallback(async (id: HoneyJourneyId, echo?: string) => {
    const journey = JOURNEY_BY_ID[id]
    if (!journey) return
    if (echo) push({ id: nextId(), from: 'you', kind: 'text', text: echo })
    journeyRef.current = journey
    answersRef.current = mergeAnswers({ journey: id }, journey.seed)
    await enter(journey.nodes[0] ?? null)
  }, [enter, push])

  const choose = useCallback(async (option: HoneyOption, node: HoneyNode) => {
    const journey = journeyRef.current
    if (!journey) return
    push({ id: nextId(), from: 'you', kind: 'text', text: option.label })
    answersRef.current = mergeAnswers(answersRef.current, option.patch)
    await enter(nextNode(journey, node.id, option))
  }, [enter, push])

  /** A multi question's "that's everything" — commit each picked chip, then move. */
  const commitPicked = useCallback(async (node: HoneyNode & { kind: 'ask' }) => {
    const journey = journeyRef.current
    if (!journey) return
    const chosen = node.options.filter(o => picked.includes(o.id))
    push({
      id: nextId(),
      from: 'you',
      kind: 'text',
      text: chosen.length ? chosen.map(o => o.label).join(', ') : 'Nothing in particular',
    })
    let answers = answersRef.current
    for (const o of chosen) answers = mergeAnswers(answers, o.patch)
    answersRef.current = answers
    await enter(nextNode(journey, node.id))
  }, [enter, picked, push])

  // ── TYPED MESSAGES ─────────────────────────────────────────────────────────

  /**
   * Honey does not interpret sentences, and does not pretend to. At the menu a
   * typed message is keyword-routed to a journey; inside one it is kept as a
   * note on the request and the question is asked again. Both are true
   * statements about what just happened, which is the bar.
   */
  const send = useCallback(async () => {
    const text = draft.trim()
    if (!text || typing) return
    setDraft('')
    push({ id: nextId(), from: 'you', kind: 'text', text })

    const current = prompt
    const routed = routeFreeText(text)

    if (current.kind === 'menu' || current.kind === 'none') {
      if (routed) {
        await startJourney(routed)
      } else {
        await say([
          "I am a guided concierge rather than a chatbot that guesses — so I would rather hand you a real answer than a plausible one.",
          'Pick whichever of these is closest and I will take it from there.',
        ])
        push({ id: nextId(), from: 'honey', kind: 'menu' })
        setPrompt({ kind: 'menu' })
      }
      return
    }

    // Mid-journey: keep it, acknowledge it honestly, re-ask.
    answersRef.current = mergeAnswers(answersRef.current, { notes: [text] })
    setPrompt({ kind: 'none' })
    await say([
      'Noted — I have added that to what I am matching on.',
      current.node.say[current.node.say.length - 1],
    ])
    if (aliveRef.current) setPrompt(current)
  }, [draft, prompt, push, say, startJourney, typing])

  // ── OPENING ────────────────────────────────────────────────────────────────

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const start = params.get('start')
    const asked = start && start in JOURNEY_BY_ID ? (start as HoneyJourneyId) : null

    void (async () => {
      if (asked) {
        await say(HONEY_GREETING.slice(0, 1))
        await startJourney(asked, JOURNEY_BY_ID[asked].prompt)
        return
      }
      await say(HONEY_GREETING)
      if (!aliveRef.current) return
      push({ id: nextId(), from: 'honey', kind: 'menu' })
      setPrompt({ kind: 'menu' })
    })()
    // Runs once: this is the opening of the conversation, not a reaction to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const restart = useCallback(() => {
    journeyRef.current = null
    answersRef.current = {}
    setMessages([])
    setPicked([])
    setPrompt({ kind: 'none' })
    void (async () => {
      await say(['Clean slate. What do you need?'])
      if (!aliveRef.current) return
      push({ id: nextId(), from: 'honey', kind: 'menu' })
      setPrompt({ kind: 'menu' })
    })()
  }, [push, say])

  // Keep the newest message in view — inside the scroller, never by moving the
  // page, which on a phone would fight the on-screen keyboard.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages, typing, prompt])

  const studentJourneys = useMemo(() => JOURNEYS.filter(j => j.audience === 'student'), [])
  const hostJourneys = useMemo(() => JOURNEYS.filter(j => j.audience === 'host'), [])

  return (
    <div className="honey">
      <HoneyBackdrop />

      <header className="hc-top">
        <Link href="/" className="hc-back" aria-label="Back to HomeHive">
          <span className="hc-back-arrow" aria-hidden="true">←</span>
          <span className="hc-back-word">HomeHive</span>
        </Link>
        <div className="hc-id">
          <HexMark size={30} />
          <div className="hc-id-text">
            <strong>{HONEY_NAME}</strong>
            <span>HomeHive concierge</span>
          </div>
        </div>
        <nav className="hc-top-links">
          <Link href="/homes">Browse</Link>
          <Link href="/looking">Post a request</Link>
        </nav>
      </header>

      <main className="hc-shell">
        <div className="hc-panel">
          <div className="hc-scroll" ref={scrollRef}>
            <div className="hc-thread">
              {messages.map(m => (
                <MessageRow key={m.id} msg={m} onStart={startJourney} onRestart={restart}
                  studentJourneys={studentJourneys} hostJourneys={hostJourneys} />
              ))}
              {typing && (
                <div className="hc-row hc-row-honey">
                  <HexMark size={28} />
                  <div className="hc-bubble hc-bubble-honey hc-typing" aria-label={`${HONEY_NAME} is typing`}>
                    <span /><span /><span />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="hc-foot">
            {prompt.kind === 'options' && (
              <Chips
                node={prompt.node}
                picked={picked}
                onToggle={id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))}
                onChoose={o => void choose(o, prompt.node)}
                onCommit={() => void commitPicked(prompt.node as HoneyNode & { kind: 'ask' })}
              />
            )}

            <form
              className="hc-composer"
              onSubmit={e => { e.preventDefault(); void send() }}
            >
              <input
                value={draft}
                onChange={e => setDraft(e.target.value)}
                placeholder={
                  prompt.kind === 'options'
                    ? 'Tap an answer, or type anything else…'
                    : 'Tell me what you need…'
                }
                aria-label={`Message ${HONEY_NAME}`}
                enterKeyHint="send"
                autoComplete="off"
              />
              <button type="submit" className="hc-send" disabled={!draft.trim() || typing} aria-label="Send">
                <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                  <path d="M3.4 20.4 21 12 3.4 3.6l.1 6.5L15 12 3.5 13.9z" fill="currentColor" />
                </svg>
              </button>
            </form>

            <div className="hc-foot-note">
              <button type="button" onClick={restart} className="hc-restart">Start over</button>
              <span>{HONEY_NAME} is a guided assistant — listings and prices come straight from the hosts.</span>
            </div>
          </div>
        </div>
      </main>

      <HoneyStyles />
    </div>
  )
}

// ── PIECES ───────────────────────────────────────────────────────────────────

function MessageRow({
  msg, onStart, onRestart, studentJourneys, hostJourneys,
}: {
  msg: Msg
  onStart: (id: HoneyJourneyId, echo?: string) => void
  onRestart: () => void
  studentJourneys: readonly HoneyJourney[]
  hostJourneys: readonly HoneyJourney[]
}) {
  if (msg.from === 'you') {
    return (
      <div className="hc-row hc-row-you">
        <div className="hc-bubble hc-bubble-you">{msg.text}</div>
      </div>
    )
  }

  const inner = (() => {
    switch (msg.kind) {
      case 'text':
        return <div className="hc-bubble hc-bubble-honey">{msg.text}</div>

      case 'brief':
        return (
          <div className="hc-bubble hc-bubble-honey hc-brief">
            {msg.lines.map(l => (
              <div className="hc-brief-row" key={l.label}>
                <span className="hc-brief-label">{l.label}</span>
                <span className="hc-brief-detail">{l.detail}</span>
              </div>
            ))}
          </div>
        )

      case 'matches':
        return (
          <div className="hc-bubble hc-bubble-honey hc-matches">
            {msg.chips.length > 0 && (
              <div className="hc-crit" aria-label="What I matched on">
                {msg.chips.map(c => <span key={c}>{c}</span>)}
              </div>
            )}
            {msg.cards.length > 0 ? (
              <div className="hc-cards">
                {msg.cards.map(c => <MatchCard key={c.slug} card={c} />)}
              </div>
            ) : (
              <p className="hc-empty">{msg.note}</p>
            )}
          </div>
        )

      case 'actions':
        return (
          <div className="hc-bubble hc-bubble-honey hc-actions">
            {msg.actions.map(a => {
              const className = a.primary ? 'hc-act hc-act-primary' : 'hc-act'
              const body = (
                <>
                  <span className="hc-act-label">{a.label}</span>
                  {a.hint && <span className="hc-act-hint">{a.hint}</span>}
                </>
              )
              // An action pointing back at Honey is a restart, and has to be a
              // button: a client-side navigation to the route we are already on
              // would not remount the chat, so the link would do nothing at all.
              return a.href.startsWith(HONEY_PATH) ? (
                <button key={a.href + a.label} type="button" className={className} onClick={onRestart}>
                  {body}
                </button>
              ) : (
                <Link key={a.href + a.label} href={a.href} className={className}>
                  {body}
                </Link>
              )
            })}
          </div>
        )

      case 'menu':
        return (
          <div className="hc-bubble hc-bubble-honey hc-menu">
            <div className="hc-menu-grid">
              {studentJourneys.map(j => (
                <button key={j.id} type="button" className="hc-start"
                  onClick={() => onStart(j.id, j.prompt)}>
                  <span className="hc-start-glyph" aria-hidden="true">{j.glyph}</span>
                  <span className="hc-start-text">
                    <strong>{j.prompt}</strong>
                    <span>{j.blurb}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="hc-menu-split">Listing a place instead?</div>
            <div className="hc-menu-grid">
              {hostJourneys.map(j => (
                <button key={j.id} type="button" className="hc-start hc-start-host"
                  onClick={() => onStart(j.id, j.prompt)}>
                  <span className="hc-start-glyph" aria-hidden="true">{j.glyph}</span>
                  <span className="hc-start-text">
                    <strong>{j.prompt}</strong>
                    <span>{j.blurb}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )
    }
  })()

  return (
    <div className="hc-row hc-row-honey">
      <HexMark size={28} />
      {inner}
    </div>
  )
}

function MatchCard({ card }: { card: HoneyMatchCard }) {
  return (
    <Link href={card.href} className="hc-card">
      {card.image
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={card.image} alt="" className="hc-card-img" loading="lazy" />
        : <div className="hc-card-img hc-card-noimg" aria-hidden="true" />}
      <div className="hc-card-body">
        <div className="hc-card-head">
          <strong>{card.name}</strong>
          <span className={card.tier === 'strong' ? 'hc-tier hc-tier-strong' : 'hc-tier'}>
            {card.tier === 'strong' ? 'Fits what you asked' : 'Close'}
          </span>
        </div>
        <div className="hc-card-meta">
          {money(card.monthly)}/mo
          {card.perPerson != null && <> · {money(card.perPerson)} each</>}
          {' · '}{card.commuteMinutes} min to campus
          {card.beds ? <> · {card.beds} bed{card.beds === 1 ? '' : 's'}</> : null}
        </div>
        <div className="hc-card-chips">
          {card.reasons.map(r => <span key={r} className="hc-chip-good">{r}</span>)}
          {card.misses.map(r => <span key={r} className="hc-chip-miss">{r}</span>)}
        </div>
      </div>
    </Link>
  )
}

function Chips({
  node, picked, onToggle, onChoose, onCommit,
}: {
  node: HoneyNode & { kind: 'ask' | 'brief' }
  picked: string[]
  onToggle: (id: string) => void
  onChoose: (o: HoneyOption) => void
  onCommit: () => void
}) {
  const multi = node.kind === 'ask' && node.multi === true

  return (
    <div className="hc-chips" role="group" aria-label="Answers">
      {node.options.map(o => {
        const on = multi && picked.includes(o.id)
        return (
          <button
            key={o.id}
            type="button"
            className={on ? 'hc-opt hc-opt-on' : 'hc-opt'}
            aria-pressed={multi ? on : undefined}
            onClick={() => (multi ? onToggle(o.id) : onChoose(o))}
          >
            <span className="hc-opt-label">{o.label}</span>
            {o.hint && <span className="hc-opt-hint">{o.hint}</span>}
          </button>
        )
      })}
      {multi && (
        <button type="button" className="hc-opt hc-opt-done" onClick={onCommit}>
          <span className="hc-opt-label">
            {(node as HoneyNode & { kind: 'ask' }).doneLabel ?? 'Done'}
          </span>
        </button>
      )}
    </div>
  )
}

/**
 * Honey's mark: the logo's relationship in miniature — a maroon hexagon with
 * one lit gold cell. Inline so it costs no request and inherits no colour.
 */
function HexMark({ size = 28 }: { size?: number }) {
  return (
    <span className="hc-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <polygon points="16,2 29,9.5 29,22.5 16,30 3,22.5 3,9.5" fill="#8C1D40" />
        <polygon points="16,9 22.5,12.75 22.5,20.25 16,24 9.5,20.25 9.5,12.75" fill="#FFC627" />
      </svg>
    </span>
  )
}

/**
 * The moving background: three very large, very soft colour fields drifting on
 * long periods over a dark maroon base, plus a static honeycomb at 3% opacity.
 * Nothing here is sharp enough to read as an object, which is what keeps it
 * from competing with the text in front of it.
 */
function HoneyBackdrop() {
  return (
    <div className="hc-bg" aria-hidden="true">
      <div className="hc-blob hc-blob-1" />
      <div className="hc-blob hc-blob-2" />
      <div className="hc-blob hc-blob-3" />
      <div className="hc-comb" />
      <div className="hc-vignette" />
    </div>
  )
}

function HoneyStyles() {
  return (
    <style jsx global>{`
      @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..600&family=Geist:wght@300;400;500;600;700&display=swap');

      /* Only while the chat is mounted (styled-jsx injects and removes these
         with the component). The page is a fixed-height app frame, not a
         document: the transcript scrolls inside the panel, and the page behind
         it must not scroll at all, or the composer rides off the bottom. */
      html, body { margin: 0; height: 100%; overflow: hidden; }

      .honey {
        /* Dark-surface aliases. The page is the one place in the public app
           where gold may be a fill, so these are declared locally rather than
           bent out of the cream-page tokens. */
        --h-ink:        #1F1517;
        --h-cream:      #FFF7F2;
        --h-maroon:     #8C1D40;
        --h-maroon-d:   #4A0F22;
        --h-gold:       #FFC627;
        --h-glass:      rgba(255, 247, 242, 0.07);
        --h-glass-line: rgba(255, 247, 242, 0.14);
        --h-on-dark:    rgba(255, 247, 242, 0.92);
        --h-on-dark-2:  rgba(255, 247, 242, 0.62);

        position: relative;
        /* A fixed height, never a minimum. With min-height, a long transcript
           grows the root past the viewport instead of being constrained by it,
           so the scroller never gets a bounded height to scroll within — the
           thread runs off the bottom of the screen and takes the composer with
           it, while the page cannot scroll either. vh first, as the fallback
           for browsers without dvh. */
        height: 100vh;
        height: 100dvh;
        max-height: 100dvh;
        display: flex;
        flex-direction: column;
        font-family: 'Geist', system-ui, -apple-system, sans-serif;
        color: var(--h-on-dark);
        background: #2A0B15;
        overflow: hidden;
      }

      /* ── THE MOVING BACKGROUND ────────────────────────────────────────── */

      .hc-bg { position: fixed; inset: 0; z-index: 0; pointer-events: none; }

      .hc-blob {
        position: absolute;
        border-radius: 50%;
        filter: blur(90px);
        will-change: transform;
      }
      .hc-blob-1 {
        width: 62vmax; height: 62vmax; top: -22vmax; left: -14vmax;
        background: radial-gradient(circle, rgba(140,29,64,0.85), rgba(140,29,64,0) 68%);
        animation: hc-drift-1 54s ease-in-out infinite;
      }
      .hc-blob-2 {
        width: 48vmax; height: 48vmax; bottom: -20vmax; right: -12vmax;
        /* The only gold in the backdrop, and kept faint: a lit cell, not a lamp. */
        background: radial-gradient(circle, rgba(255,198,39,0.30), rgba(255,198,39,0) 66%);
        animation: hc-drift-2 68s ease-in-out infinite;
      }
      .hc-blob-3 {
        width: 54vmax; height: 54vmax; top: 28vmax; left: 22vmax;
        background: radial-gradient(circle, rgba(74,15,34,0.95), rgba(74,15,34,0) 70%);
        animation: hc-drift-3 61s ease-in-out infinite;
      }

      @keyframes hc-drift-1 {
        0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
        50%      { transform: translate3d(7vmax, 5vmax, 0) scale(1.12); }
      }
      @keyframes hc-drift-2 {
        0%, 100% { transform: translate3d(0, 0, 0) scale(1.06); }
        50%      { transform: translate3d(-8vmax, -6vmax, 0) scale(1); }
      }
      @keyframes hc-drift-3 {
        0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
        50%      { transform: translate3d(-6vmax, 7vmax, 0) scale(1.1); }
      }

      /* The hive, barely there. */
      .hc-comb {
        position: absolute; inset: 0;
        opacity: 0.045;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='64' viewBox='0 0 56 64'%3E%3Cg fill='none' stroke='%23FFF7F2' stroke-width='1.4'%3E%3Cpath d='M28 1 46 11.5v21L28 43 10 32.5v-21z'/%3E%3Cpath d='M0 33.5 10 39.5v12L0 57.5'/%3E%3Cpath d='M56 33.5 46 39.5v12l10 6'/%3E%3C/g%3E%3C/svg%3E");
        background-size: 56px 64px;
      }

      .hc-vignette {
        position: absolute; inset: 0;
        background:
          radial-gradient(120% 80% at 50% 0%, rgba(0,0,0,0) 40%, rgba(20,6,11,0.55) 100%);
      }

      @media (prefers-reduced-motion: reduce) {
        .hc-blob { animation: none !important; }
      }

      /* ── CHROME ───────────────────────────────────────────────────────── */

      .hc-top {
        position: relative; z-index: 2;
        display: flex; align-items: center; gap: 14px;
        padding: 14px max(16px, env(safe-area-inset-left)) 10px;
      }
      .hc-back {
        display: inline-flex; align-items: center; gap: 7px;
        color: var(--h-on-dark-2); text-decoration: none;
        font-size: 13.5px; font-weight: 500;
        padding: 7px 12px 7px 10px; border-radius: 999px;
        border: 1px solid var(--h-glass-line);
        background: var(--h-glass);
        backdrop-filter: blur(14px);
        transition: color .18s, border-color .18s;
      }
      .hc-back:hover { color: var(--h-cream); border-color: rgba(255,247,242,0.3); }
      .hc-back-arrow { font-size: 15px; line-height: 1; }

      .hc-id { display: flex; align-items: center; gap: 10px; margin-inline: auto 0; }
      .hc-id-text { display: flex; flex-direction: column; line-height: 1.18; }
      .hc-id-text strong {
        font-family: 'Newsreader', Georgia, serif;
        font-size: 19px; font-weight: 500; letter-spacing: -0.01em; color: var(--h-cream);
      }
      .hc-id-text span { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--h-on-dark-2); }

      .hc-top-links { margin-left: auto; display: flex; gap: 6px; }
      .hc-top-links a {
        color: var(--h-on-dark-2); text-decoration: none; font-size: 13.5px; font-weight: 500;
        padding: 8px 13px; border-radius: 999px; transition: background .18s, color .18s;
      }
      .hc-top-links a:hover { background: var(--h-glass); color: var(--h-cream); }

      /* ── THE GLASS PANEL ──────────────────────────────────────────────── */

      .hc-shell {
        position: relative; z-index: 2;
        flex: 1; min-height: 0; overflow: hidden;
        display: flex; justify-content: center;
        padding: 0 max(12px, env(safe-area-inset-left)) max(14px, env(safe-area-inset-bottom));
      }
      .hc-panel {
        width: 100%; max-width: 860px;
        /* max-height as well as min-height: 0 — the panel must never be taller
           than the space the shell gives it, whatever the thread does. */
        display: flex; flex-direction: column; min-height: 0; max-height: 100%;
        border-radius: 26px;
        border: 1px solid var(--h-glass-line);
        background: linear-gradient(180deg, rgba(255,247,242,0.09), rgba(255,247,242,0.045));
        backdrop-filter: blur(22px) saturate(120%);
        -webkit-backdrop-filter: blur(22px) saturate(120%);
        box-shadow: 0 30px 70px -30px rgba(10,3,6,0.75), inset 0 1px 0 rgba(255,247,242,0.16);
        overflow: hidden;
      }

      .hc-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
      .hc-thread {
        display: flex; flex-direction: column; gap: 12px;
        padding: 22px 20px 8px;
      }

      /* ── BUBBLES ──────────────────────────────────────────────────────── */

      .hc-row { display: flex; gap: 9px; align-items: flex-end; max-width: 100%; }
      .hc-row-honey { justify-content: flex-start; }
      .hc-row-you { justify-content: flex-end; }
      .hc-mark { flex: 0 0 auto; display: block; margin-bottom: 2px; }

      .hc-bubble {
        max-width: min(78%, 560px);
        padding: 12px 15px;
        font-size: 15px; line-height: 1.52;
        border-radius: 18px;
        animation: hc-rise .26s cubic-bezier(.2,.8,.2,1) both;
      }
      @keyframes hc-rise {
        from { opacity: 0; transform: translateY(6px); }
        to   { opacity: 1; transform: none; }
      }
      @media (prefers-reduced-motion: reduce) {
        .hc-bubble { animation: none; }
      }

      /* Honey speaks on near-opaque cream: the frame is glass, the message is not. */
      .hc-bubble-honey {
        background: rgba(255, 247, 242, 0.96);
        color: var(--h-ink);
        border-bottom-left-radius: 6px;
        box-shadow: 0 10px 26px -14px rgba(10,3,6,0.6);
      }
      /* Gold fill, ink text — ~10:1, and gold is never the text. */
      .hc-bubble-you {
        background: linear-gradient(180deg, #FFD24D, var(--h-gold));
        color: var(--h-ink);
        font-weight: 500;
        border-bottom-right-radius: 6px;
        box-shadow: 0 10px 26px -14px rgba(255,198,39,0.5);
      }

      .hc-typing { display: flex; gap: 5px; padding: 15px 16px; }
      .hc-typing span {
        width: 7px; height: 7px; border-radius: 50%; background: #8E7B79;
        animation: hc-dot 1.1s ease-in-out infinite;
      }
      .hc-typing span:nth-child(2) { animation-delay: .15s; }
      .hc-typing span:nth-child(3) { animation-delay: .3s; }
      @keyframes hc-dot {
        0%, 60%, 100% { opacity: .35; transform: translateY(0); }
        30%           { opacity: 1;   transform: translateY(-3px); }
      }

      /* ── THE OPENING MENU ─────────────────────────────────────────────── */

      .hc-menu, .hc-matches, .hc-actions, .hc-brief { max-width: min(94%, 620px); }
      .hc-menu-grid { display: grid; gap: 8px; }
      .hc-start {
        display: flex; gap: 11px; align-items: flex-start; text-align: left;
        width: 100%; padding: 12px 13px;
        background: #FFF; border: 1px solid #E3D9D5; border-radius: 14px;
        cursor: pointer; font: inherit; color: var(--h-ink);
        transition: border-color .16s, box-shadow .16s, transform .16s;
      }
      .hc-start:hover {
        border-color: var(--h-maroon); transform: translateY(-1px);
        box-shadow: 0 10px 22px -14px rgba(74,15,34,0.4);
      }
      .hc-start-glyph { font-size: 19px; line-height: 1.25; }
      .hc-start-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .hc-start-text strong { font-size: 14.5px; font-weight: 600; }
      .hc-start-text span { font-size: 12.5px; color: #6E5B59; line-height: 1.4; }
      .hc-start-host { background: #FBEEF2; border-color: #F3DDE3; }

      .hc-menu-split {
        margin: 13px 0 9px;
        font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase;
        color: #8E7B79; display: flex; align-items: center; gap: 10px;
      }
      .hc-menu-split::after { content: ''; flex: 1; height: 1px; background: #E3D9D5; }

      /* ── THE EXPLAINER CARD ───────────────────────────────────────────── */

      .hc-brief { display: grid; gap: 10px; }
      .hc-brief-row { display: grid; gap: 2px; }
      .hc-brief-label {
        font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase;
        color: var(--h-maroon); font-weight: 600;
      }
      .hc-brief-detail { font-size: 13.5px; line-height: 1.5; color: #40302F; }

      /* ── MATCHES ──────────────────────────────────────────────────────── */

      .hc-crit { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 11px; }
      .hc-crit span {
        font-size: 11.5px; font-weight: 500; color: #574645;
        background: #FBEFE7; border: 1px solid #E3D9D5;
        padding: 3px 9px; border-radius: 999px;
      }
      .hc-cards { display: grid; gap: 9px; }
      .hc-card {
        display: flex; gap: 11px; text-decoration: none; color: inherit;
        border: 1px solid #E3D9D5; border-radius: 14px; overflow: hidden;
        background: #FFF; transition: border-color .16s, box-shadow .16s, transform .16s;
      }
      .hc-card:hover {
        border-color: var(--h-maroon); transform: translateY(-1px);
        box-shadow: 0 12px 26px -16px rgba(74,15,34,0.45);
      }
      .hc-card-img { width: 96px; height: 100%; min-height: 96px; object-fit: cover; flex: 0 0 96px; }
      .hc-card-noimg { background: linear-gradient(140deg, #FBEEF2, #F3DDE3); }
      .hc-card-body { padding: 10px 12px 10px 0; min-width: 0; display: grid; gap: 5px; align-content: start; }
      .hc-card-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
      .hc-card-head strong { font-size: 14.5px; font-weight: 600; }
      .hc-tier {
        font-size: 10.5px; font-weight: 600; letter-spacing: 0.04em;
        padding: 2px 7px; border-radius: 999px;
        background: #FBEFE7; color: #6E5B59; border: 1px solid #E3D9D5;
      }
      .hc-tier-strong { background: #ecfdf5; color: #065f46; border-color: #6ee7b7; }
      .hc-card-meta { font-size: 12.5px; color: #574645; }
      .hc-card-chips { display: flex; flex-wrap: wrap; gap: 4px; }
      .hc-chip-good, .hc-chip-miss {
        font-size: 11px; font-weight: 500; padding: 2.5px 8px; border-radius: 999px;
      }
      .hc-chip-good { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
      /* Misses are shown, never hidden — they are why the ranking is trustworthy. */
      .hc-chip-miss { background: #fffbeb; color: #8A5A00; border: 1px solid #fde68a; }
      .hc-empty { margin: 0; font-size: 14px; line-height: 1.55; color: #40302F; }

      /* ── WRAP ACTIONS ─────────────────────────────────────────────────── */

      .hc-actions { display: grid; gap: 7px; }
      .hc-act {
        display: grid; gap: 1px; text-decoration: none;
        padding: 11px 14px; border-radius: 13px;
        border: 1px solid #E3D9D5; background: #FFF; color: var(--h-ink);
        transition: border-color .16s, transform .16s, box-shadow .16s;
        /* A restart action renders as a <button>; these keep it identical to
           the links beside it. */
        font: inherit; text-align: left; width: 100%; cursor: pointer;
      }
      .hc-act:hover { border-color: var(--h-maroon); transform: translateY(-1px); }
      .hc-act-label { font-size: 14.5px; font-weight: 600; }
      .hc-act-hint { font-size: 12.5px; color: #6E5B59; }
      .hc-act-primary {
        background: linear-gradient(180deg, #FFD24D, var(--h-gold));
        border-color: #E0A800;
        box-shadow: 0 10px 24px -12px rgba(214,160,20,0.7);
      }
      .hc-act-primary .hc-act-hint { color: #6B4A00; }

      /* ── THE FOOT: CHIPS + COMPOSER ───────────────────────────────────── */

      .hc-foot {
        border-top: 1px solid var(--h-glass-line);
        background: linear-gradient(180deg, rgba(31,10,18,0.22), rgba(31,10,18,0.42));
        padding: 12px 14px 11px;
      }

      .hc-chips {
        display: flex; flex-wrap: wrap; gap: 7px;
        margin-bottom: 11px;
        max-height: 36dvh; overflow-y: auto;
      }
      .hc-opt {
        display: grid; gap: 1px; text-align: left;
        padding: 9px 14px; min-height: 44px;
        border-radius: 999px; cursor: pointer; font: inherit;
        border: 1px solid rgba(255,247,242,0.3);
        background: rgba(255,247,242,0.1);
        backdrop-filter: blur(10px);
        color: var(--h-cream);
        transition: background .16s, border-color .16s, transform .14s;
      }
      .hc-opt:hover {
        background: rgba(255,247,242,0.2); border-color: rgba(255,247,242,0.55);
        transform: translateY(-1px);
      }
      .hc-opt-label { font-size: 14px; font-weight: 500; }
      .hc-opt-hint { font-size: 11.5px; color: var(--h-on-dark-2); }
      .hc-opt-on, .hc-opt-done {
        background: linear-gradient(180deg, #FFD24D, var(--h-gold));
        border-color: #E0A800; color: var(--h-ink);
      }
      .hc-opt-on .hc-opt-hint, .hc-opt-done .hc-opt-hint { color: #6B4A00; }
      .hc-opt-on:hover, .hc-opt-done:hover {
        background: linear-gradient(180deg, #FFDA6B, #FFCE45);
        border-color: #E0A800;
      }

      .hc-composer {
        display: flex; align-items: center; gap: 8px;
        padding: 6px 6px 6px 16px;
        border-radius: 999px;
        /* The one fully opaque surface on the page. A text field you squint at
           is the fastest way to make glass feel like a mistake. */
        background: rgba(255, 247, 242, 0.97);
        border: 1px solid rgba(255,247,242,0.55);
        box-shadow: 0 14px 34px -18px rgba(10,3,6,0.8);
      }
      .hc-composer input {
        flex: 1; min-width: 0; border: 0; outline: none; background: none;
        font: inherit; font-size: 15.5px; color: var(--h-ink);
        padding: 11px 0;
      }
      .hc-composer input::placeholder { color: #8E7B79; }
      .hc-composer:focus-within {
        box-shadow: 0 14px 34px -18px rgba(10,3,6,0.8), 0 0 0 4px rgba(255,198,39,0.42);
      }
      .hc-send {
        flex: 0 0 auto; width: 42px; height: 42px; border-radius: 50%;
        display: grid; place-items: center; cursor: pointer;
        border: 1px solid #E0A800; color: var(--h-ink);
        background: linear-gradient(180deg, #FFD24D, var(--h-gold));
        transition: filter .16s, opacity .16s;
      }
      .hc-send:disabled { opacity: .4; cursor: default; }
      .hc-send:not(:disabled):hover { filter: brightness(1.06); }

      .hc-foot-note {
        display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
        margin-top: 9px; font-size: 11.5px; color: var(--h-on-dark-2);
      }
      .hc-restart {
        font: inherit; font-size: 11.5px; font-weight: 500;
        background: none; border: 0; padding: 0; cursor: pointer;
        color: var(--h-cream); text-decoration: underline; text-underline-offset: 3px;
      }

      /* ── PHONE ────────────────────────────────────────────────────────── */

      @media (max-width: 720px) {
        .hc-top { padding: 10px 14px 8px; gap: 10px; }
        .hc-back-word { display: none; }
        .hc-back { padding: 8px 11px; }
        .hc-id { gap: 8px; }
        .hc-id-text strong { font-size: 17px; }
        .hc-top-links a:not(:last-child) { display: none; }
        .hc-shell { padding: 0 8px max(8px, env(safe-area-inset-bottom)); }
        .hc-panel { border-radius: 20px; }
        .hc-thread { padding: 16px 13px 6px; gap: 10px; }
        .hc-bubble { max-width: 86%; font-size: 14.5px; padding: 11px 14px; }
        .hc-menu, .hc-matches, .hc-actions, .hc-brief { max-width: 97%; }
        .hc-card-img { flex-basis: 84px; width: 84px; min-height: 84px; }
        .hc-foot { padding: 10px 11px 9px; }
        .hc-chips { max-height: 33dvh; gap: 6px; }
        .hc-opt { padding: 8px 13px; }
        .hc-composer { padding-left: 14px; }
        .hc-composer input { font-size: 16px; } /* 16px stops iOS zooming on focus */
      }
    `}</style>
  )
}
