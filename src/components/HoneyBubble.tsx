'use client'

/**
 * The Honey launcher — the gold cell in the corner of every public page.
 *
 * It opens a **chat panel**, shaped like the concierge widgets students have
 * already met on every apartment site they looked at before this one: a header
 * saying who they are talking to, a transcript of bubbles, their own choices
 * sent back as a right-aligned bubble, and a numbered form card when something
 * is actually being collected. Familiarity is the point — the one surface
 * where a student should not have to learn anything is the one they open when
 * they are stuck.
 *
 * **Every answer hands back more options.** The script lives in
 * `src/lib/honeyQuickActions.ts`; a branch can carry an attachment, which is
 * the listing's own photos or its own prices, read from
 * `/api/honey/listing/<slug>` only when somebody asks. Photos exist only where
 * there is a property: the home page's menu offers what is true without one.
 *
 * It is still a *launcher*, not the whole chat. Honey's interview lives at
 * `/honey` and opens in a new tab, because a conversation about where to live
 * does not belong in a 370px box floating over a listing the student was in
 * the middle of reading. Away from the home page and a listing, the panel
 * offers those journeys instead of the quick menu.
 *
 * Actions the page underneath can already do — open its full-screen gallery,
 * scroll to the request form, show the pricing table — are dispatched as a
 * window event (`QUICK_ACTION_EVENT`) rather than wired through props, because
 * this mounts in the **root** layout and the listing is a separate client tree.
 *
 * `HIDDEN_PREFIXES` names the exceptions: the signed-in portals, which have
 * their own navigation and support routes, and Honey's own page, where a
 * button to open Honey would be absurd.
 *
 * Where it sits is load-bearing, because several pages already own the bottom
 * of the screen:
 *   • the mobile tab bar in `Nav.tsx` — 58px plus the home-bar inset, z-index 150
 *   • `.lk-bar` on /looking and /list-your-place — ~62px, at every width
 *   • `.mobile-sticky-bar` on a listing page — ~78px, mobile, after scrolling
 * `LIFTED_PREFIXES` raises the launcher clear of the second and third. It used
 * to hide on those routes instead, which solved the overlap by removing the
 * thing people were meant to be able to reach. Its z-index stays under the
 * drawers and sheets (190/200/201) so an open sheet always wins.
 *
 * The panel has a **fixed height, never a minimum** — the same trap the full
 * chat page hit: with a minimum, a long thread grows the panel past the
 * viewport and pushes its own foot off the screen.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import {
  HONEY_NAME,
  HONEY_PATH,
  JOURNEY_BY_ID,
  POPUP_PROMPTS,
} from '@/lib/honey'
import {
  BRANCHES,
  QUICK_ACTION_EVENT,
  listingSlug,
  normalizePhone,
  priceLines,
  quickActionContext,
  quickActionsFor,
  sayLines,
  type Attachment,
  type Choice,
  type HoneyListing,
  type PageActionId,
} from '@/lib/honeyQuickActions'

/**
 * The signed-in portals — the `(app)` route group — plus Honey's own page.
 * Everything else on the site gets the launcher.
 */
const HIDDEN_PREFIXES = [
  HONEY_PATH,
  '/admin',
  '/dashboard',
  '/landlord',
  '/profile',
  '/groups',
] as const

/** Public routes that already own the bottom of the screen. */
const LIFTED_PREFIXES = ['/looking', '/list-your-place', '/homes/'] as const

const matches = (pathname: string, prefixes: readonly string[]) =>
  prefixes.some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))

function hidden(pathname: string): boolean {
  return matches(pathname, HIDDEN_PREFIXES)
}

function lifted(pathname: string): boolean {
  return matches(pathname, LIFTED_PREFIXES)
}

const DISMISS_KEY = 'hh.honey.dismissed'
const PEEKED_KEY = 'hh.honey.peeked'

/** Long enough that it reads as an offer rather than an interruption. */
const PEEK_AFTER_MS = 7000

/**
 * Whether this visitor closed the launcher for good.
 *
 * Read through `useSyncExternalStore` rather than in an effect, which is what
 * makes it hydration-safe: the server snapshot is "dismissed", so nothing is
 * rendered server-side and there is no markup to mismatch. Storage can be
 * unavailable or throw outright (private windows, blocked site data), and the
 * fallback is a launcher that shows and simply never auto-opens.
 */
const neverChanges = () => () => {}
const readDismissed = () => {
  try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
}

/**
 * One line in the transcript. Honey's half is scripted and may carry an
 * attachment; the student's half is only ever the label of something they
 * tapped, or the number they typed. Nothing is ever interpreted.
 */
type Line = { from: 'bot' | 'user'; text: string; show?: Attachment }

/** What the panel is collecting, if anything. */
type Phase = 'idle' | 'name' | 'phone' | 'sending' | 'done'

export default function HoneyBubble() {
  const pathname = usePathname() || '/'
  const storedDismissal = useSyncExternalStore(neverChanges, readDismissed, () => true)
  const [closedNow, setClosedNow] = useState(false)

  /** Non-null on the home page and on a listing: the quick menu, not journeys. */
  const quickContext = quickActionContext(pathname)
  const slug = listingSlug(pathname)

  const [thread, setThread] = useState<Line[]>([])
  /** The chips under the thread — the opening menu, or a branch's next steps. */
  const [choices, setChoices] = useState<readonly Choice[] | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  /** The listing this panel is standing on, fetched only when asked for. */
  const [listing, setListing] = useState<HoneyListing | null>(null)
  const [listingFailed, setListingFailed] = useState(false)

  const firstNameRef = useRef<HTMLInputElement | null>(null)
  const phoneRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  /**
   * The panel is open *for a path*, not open in the abstract. Deriving it that
   * way means a navigation closes it by itself — whatever they just opened is
   * now the thing they are reading.
   */
  const [openPath, setOpenPath] = useState<string | null>(null)
  const open = openPath === pathname

  const dismissed = storedDismissal || closedNow

  useEffect(() => {
    if (dismissed) return

    let peeked = true
    try { peeked = sessionStorage.getItem(PEEKED_KEY) === '1' } catch { /* ignore */ }
    if (peeked) return

    const t = setTimeout(() => {
      setOpenPath(pathname)
      try { sessionStorage.setItem(PEEKED_KEY, '1') } catch { /* ignore */ }
    }, PEEK_AFTER_MS)
    return () => clearTimeout(t)
  }, [dismissed, pathname])

  /** A new line should be the line they can see. */
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [thread, phase, listing, open])

  const resetConversation = useCallback(() => {
    setThread([])
    setChoices(null)
    setPhase('idle')
    setFirstName('')
    setLastName('')
    setPhone('')
    setFormError(null)
  }, [])

  /**
   * Closing the panel starts the conversation over. Without this, reopening it
   * lands on a form somebody already sent, or on the half-typed one they
   * closed to get away from. The fetched listing survives — it is the page
   * they are still on.
   */
  useEffect(() => {
    if (!open) resetConversation()
  }, [open, resetConversation])

  const closeForGood = () => {
    setOpenPath(null)
    setClosedNow(true)
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
  }

  /**
   * A page action is a request to the page underneath, so the panel gets out
   * of the way: the gallery it just opened, or the form it just scrolled to,
   * is the thing they asked to look at.
   */
  const runPageAction = (action: PageActionId, index?: number) => {
    setOpenPath(null)
    window.dispatchEvent(new CustomEvent(QUICK_ACTION_EVENT, { detail: { action, index } }))
  }

  /**
   * Read the listing as soon as the panel opens on one — one small request,
   * and it is what lets Honey say the home's *name* in her first reply rather
   * than "this home". Nothing is fetched on a page nobody opens the panel on.
   */
  useEffect(() => {
    if (open && slug) void loadListingRef.current?.()
  }, [open, slug])

  /** One read of the listing, the first time a branch needs its data. */
  const loadListingRef = useRef<(() => Promise<void>) | null>(null)

  const loadListing = useCallback(async () => {
    if (!slug || listing) return
    try {
      const res = await fetch(`/api/honey/listing/${encodeURIComponent(slug)}`)
      if (!res.ok) throw new Error('no listing')
      setListing(await res.json())
      setListingFailed(false)
    } catch {
      // The panel says so rather than showing an empty frame; the page itself
      // still has everything, and the chips below point at it.
      setListingFailed(true)
    }
  }, [slug, listing])
  loadListingRef.current = loadListing

  /** Honey answers in the thread, then offers where to go next. */
  const openBranch = (choice: Extract<Choice, { kind: 'branch' }>) => {
    const branch = BRANCHES[choice.branch]
    // Unresolved on purpose: `{name}` is filled in at render, so a reply
    // written while the listing was still in flight names it the moment it
    // lands instead of being frozen as "this home".
    const lines = [...branch.say]
    setThread(t => [
      ...t,
      { from: 'user', text: choice.label },
      ...lines.map((text, i) => ({
        from: 'bot' as const,
        text,
        // The attachment hangs off the first thing she says, so the photos or
        // the prices sit above the "worth asking" line rather than under it.
        ...(i === 0 && branch.show ? { show: branch.show } : {}),
      })),
    ])
    setChoices(branch.choices)
    setPhase('idle')
    if (branch.show) void loadListing()
  }

  /** Tapping "Text me" answers like a conversation, then asks for the name. */
  const startTextFlow = (label: string) => {
    setThread(t => [
      ...t,
      { from: 'user', text: label },
      {
        from: 'bot',
        text: 'Please provide your name and phone number so our team can reach out and text you.',
      },
    ])
    setChoices(null)
    setPhase('name')
    setFormError(null)
    requestAnimationFrame(() => firstNameRef.current?.focus())
  }

  const onChoice = (c: Choice) => {
    if (c.kind === 'text') return startTextFlow(c.label)
    if (c.kind === 'branch') return openBranch(c)
    if (c.kind === 'page') return runPageAction(c.action)
  }

  const submitName = (e: React.FormEvent) => {
    e.preventDefault()
    const first = firstName.trim()
    if (!first) {
      setFormError('A first name, so we know who we are texting.')
      firstNameRef.current?.focus()
      return
    }
    setFormError(null)
    setPhase('phone')
    requestAnimationFrame(() => phoneRef.current?.focus())
  }

  const submitPhone = async (e: React.FormEvent) => {
    e.preventDefault()
    if (phase === 'sending') return

    // Checked here as well as in the route: told while they are still looking
    // at the field, a wrong number costs one keystroke to fix.
    if (!normalizePhone(phone)) {
      setFormError('Enter a 10-digit US mobile number.')
      phoneRef.current?.focus()
      return
    }

    setFormError(null)
    setPhase('sending')
    try {
      const res = await fetch('/api/honey/text-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          name: [firstName.trim(), lastName.trim()].filter(Boolean).join(' ') || undefined,
          page: pathname,
          slug: slug || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'That did not go through.')

      const them = firstName.trim()
      setThread(t => [
        ...t,
        { from: 'user', text: data.phone || phone },
        {
          from: 'bot',
          text: `Thanks${them ? `, ${them}` : ''} — a person has your number and will text you from the HomeHive line. Reply STOP any time to stop.`,
        },
      ])
      // Not a dead end: there is always something else they can do.
      setChoices(quickContext ? quickActionsFor(quickContext).filter(c => c.kind !== 'text') : null)
      setPhase('done')
    } catch (err) {
      setPhase('phone')
      setFormError(err instanceof Error ? err.message : 'That did not go through.')
    }
  }

  if (hidden(pathname) || dismissed) return null

  const classes = ['hb', open ? 'hb-open' : '', lifted(pathname) ? 'hb-lifted' : '']
    .filter(Boolean)
    .join(' ')

  /** `{name}` → the listing's name, the moment we have it. */
  const say = (text: string) => sayLines({ say: [text], choices: [] }, listing?.name ?? null)[0]

  /** The opening menu: the quick choices, or Honey's journeys. */
  const openingChoices: readonly Choice[] | null = quickContext
    ? quickActionsFor(quickContext)
    : null

  const visibleChoices = choices ?? openingChoices

  /** One chip. The kind decides what tapping it does. */
  function renderChip(c: Choice) {
    const inner = (
      <>
        <span aria-hidden="true">{c.glyph}</span>
        <span className="hb-chip-label">{c.label}</span>
      </>
    )

    // A new tab for Honey, the way the journey prompts open her; an in-app
    // route goes through Link, because a bare anchor to an internal page is a
    // full reload of a prerendered page.
    if (c.kind === 'link') {
      return c.newTab ? (
        <a key={c.id} className="hb-chip" href={c.href} target="_blank" rel="noopener noreferrer">
          {inner}
        </a>
      ) : (
        <Link key={c.id} className="hb-chip" href={c.href} onClick={() => setOpenPath(null)}>
          {inner}
        </Link>
      )
    }

    return (
      <button key={c.id} type="button" className="hb-chip" onClick={() => onChoice(c)}>
        {inner}
      </button>
    )
  }

  /** The journey prompts, for every page that is not a home or a listing. */
  function renderJourneyChips() {
    return POPUP_PROMPTS.map(id => {
      const j = JOURNEY_BY_ID[id]
      if (!j) return null
      return (
        <a
          key={id}
          className="hb-chip"
          href={`${HONEY_PATH}?start=${id}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span aria-hidden="true">{j.glyph}</span>
          <span className="hb-chip-label">{j.prompt}</span>
        </a>
      )
    })
  }

  /** The photos, in the thread. Tapping one opens the page's own viewer. */
  function renderPhotos() {
    if (listingFailed) {
      return <p className="hb-note">I could not reach the photos just now — they are all on the page behind me.</p>
    }
    if (!listing) {
      return <div className="hb-strip">{[0, 1, 2].map(i => <div className="hb-shot hb-shot--wait" key={i} />)}</div>
    }
    if (listing.photos.length === 0) {
      return <p className="hb-note">This host has not added photos yet. Ask them for some — I can pass the message on.</p>
    }
    return (
      <>
        <div className="hb-strip">
          {listing.photos.map((url, i) => (
            <button
              key={url}
              type="button"
              className="hb-shot"
              onClick={() => runPageAction('photos', i)}
              aria-label={`Open photo ${i + 1} of ${listing.photos.length} full screen`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
        <p className="hb-note">{listing.photos.length} photos · swipe sideways</p>
      </>
    )
  }

  /** The prices, as a card of rows. Every figure is the listing's own. */
  function renderPrices() {
    if (listingFailed) {
      return <p className="hb-note">I could not read the price just now — it is on the page behind me, and the host can confirm it.</p>
    }
    if (!listing) return <p className="hb-note">One moment…</p>
    return (
      <div className="hb-facts">
        {priceLines(listing).map(row => (
          <div className="hb-fact" key={row.label}>
            <span className="hb-fact-label">{row.label}</span>
            <span className="hb-fact-value">{row.value}</span>
          </div>
        ))}
      </div>
    )
  }

  const inForm = phase === 'name' || phase === 'phone' || phase === 'sending'
  const started = thread.length > 0

  return (
    <div className={classes}>
      {open && (
        <div className="hb-panel" role="dialog" aria-label={`Chat with ${HONEY_NAME}`}>

          {/* ── HEADER ── */}
          <div className="hb-head">
            {started ? (
              <button type="button" className="hb-round" onClick={resetConversation} aria-label="Back to the start">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2"
                    strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </svg>
              </button>
            ) : (
              <span className="hb-head-spacer" aria-hidden="true" />
            )}

            <span className="hb-avatar"><HexMark size={26} /></span>
            <span className="hb-head-id">
              <strong>{HONEY_NAME}</strong>
              <span>HomeHive concierge</span>
            </span>

            <button type="button" className="hb-round hb-round--end" onClick={closeForGood} aria-label="Close and don't show again">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2"
                  strokeLinecap="round" fill="none" />
              </svg>
            </button>
          </div>

          {/* ── TRANSCRIPT ── */}
          <div className="hb-thread" ref={scrollRef}>
            <div className="hb-row">
              <span className="hb-bot-mark" aria-hidden="true"><HexMark size={18} /></span>
              <div className="hb-bubble hb-bubble--welcome">
                <strong>Hi, I&rsquo;m {HONEY_NAME}</strong>
                <span>What can I help you with today?</span>
              </div>
            </div>

            {thread.map((line, i) =>
              line.from === 'bot' ? (
                <div key={i}>
                  <div className="hb-row">
                    <span className="hb-bot-mark" aria-hidden="true"><HexMark size={18} /></span>
                    <div className="hb-bubble">{say(line.text)}</div>
                  </div>
                  {line.show === 'photos' && <div className="hb-attach">{renderPhotos()}</div>}
                  {line.show === 'prices' && <div className="hb-attach">{renderPrices()}</div>}
                </div>
              ) : (
                <div className="hb-row hb-row--me" key={i}>
                  <div className="hb-bubble hb-bubble--me">{line.text}</div>
                </div>
              ),
            )}

            {/* ── THE FORM CARD, one numbered step at a time ── */}
            {inForm && (
              <div className="hb-form">
                {phase === 'name' ? (
                  <form onSubmit={submitName}>
                    <label className="hb-form-label" htmlFor="hb-first">1. Name</label>
                    <div className="hb-form-row">
                      <input
                        id="hb-first"
                        ref={firstNameRef}
                        className="hb-input"
                        type="text"
                        autoComplete="given-name"
                        placeholder="First Name"
                        aria-label="First name"
                        value={firstName}
                        onChange={e => setFirstName(e.target.value)}
                        maxLength={60}
                      />
                      <input
                        className="hb-input"
                        type="text"
                        autoComplete="family-name"
                        placeholder="Last Name"
                        aria-label="Last name, optional"
                        value={lastName}
                        onChange={e => setLastName(e.target.value)}
                        maxLength={60}
                      />
                      <button type="submit" className="hb-go" aria-label="Next">
                        <Chevron />
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={submitPhone}>
                    <label className="hb-form-label" htmlFor="hb-phone">2. Mobile number</label>
                    <div className="hb-form-row">
                      <input
                        id="hb-phone"
                        ref={phoneRef}
                        className="hb-input"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="(480) 555-0123"
                        aria-label="Your mobile number"
                        value={phone}
                        onChange={e => setPhone(e.target.value)}
                        maxLength={24}
                        disabled={phase === 'sending'}
                      />
                      <button type="submit" className="hb-go" aria-label="Send my number" disabled={phase === 'sending'}>
                        {phase === 'sending' ? <span className="hb-go-dots">···</span> : <Chevron />}
                      </button>
                    </div>
                  </form>
                )}
                {formError && <p className="hb-err">{formError}</p>}
              </div>
            )}

            {/* ── WHERE THEY CAN GO NEXT ── */}
            {!inForm && (
              <div className="hb-chips">
                {visibleChoices ? visibleChoices.map(renderChip) : renderJourneyChips()}
                {started && (
                  <button type="button" className="hb-chip hb-chip--quiet" onClick={resetConversation}>
                    <span aria-hidden="true">↩</span>
                    <span className="hb-chip-label">Something else</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* ── FOOT ── */}
          <a className="hb-foot" href={HONEY_PATH} target="_blank" rel="noopener noreferrer">
            Open the full chat
            <span aria-hidden="true"> ↗</span>
          </a>
        </div>
      )}

      <button
        type="button"
        className="hb-fab"
        onClick={() => setOpenPath(open ? null : pathname)}
        aria-expanded={open}
        aria-label={open ? `Hide ${HONEY_NAME}` : `Ask ${HONEY_NAME} about housing`}
      >
        <HexMark size={30} />
        <span className="hb-fab-label">{open ? 'Hide' : `Ask ${HONEY_NAME}`}</span>
      </button>

      {/* Deliberately `global`, not the default scoped block: styled-jsx only
          stamps its generated class onto JSX written directly in the component
          body, so every chip, photo and fact row below — all rendered by the
          helper functions above — came out completely unstyled. Every selector
          here is under the `.hb` prefix this component owns. */}
      <style jsx global>{`
        .hb {
          position: fixed;
          right: 18px;
          bottom: calc(18px + env(safe-area-inset-bottom, 0px));
          z-index: 140;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 10px;
          font-family: 'Geist', system-ui, -apple-system, sans-serif;
          pointer-events: none;
        }
        .hb > * { pointer-events: auto; }

        /* Pages whose own action bar sits at the bottom. Measured, not guessed:
           the bar on /looking and /list-your-place is 107px tall at both phone
           and desktop width, so this is one rule rather than a mobile override,
           and it leaves a real gap above it. The doubled class is deliberate —
           the phone media query below re-declares bottom on .hb, and at equal
           specificity that later rule would quietly undo the lift. */
        .hb.hb-lifted { bottom: calc(124px + env(safe-area-inset-bottom, 0px)); }

        /* ── THE PANEL ──
           A light panel with white bubbles, which is what every concierge
           widget a student has already met looks like. The maroon is kept for
           the header mark, their own bubbles and the one filled button. */
        .hb-panel {
          display: flex;
          flex-direction: column;
          width: min(372px, calc(100vw - 28px));
          /* Fixed, never a minimum: the thread scrolls inside this, and a
             panel that grows with the transcript pushes its own foot off the
             screen. */
          height: min(560px, calc(100vh - 150px));
          border-radius: 20px;
          overflow: hidden;
          background: #F7F5F2;
          border: 1px solid rgba(31,21,23,0.1);
          box-shadow: 0 30px 70px -26px rgba(10,3,6,0.45);
          animation: hb-in .28s cubic-bezier(.2,.8,.2,1) both;
        }
        @keyframes hb-in {
          from { opacity: 0; transform: translateY(10px) scale(.97); }
          to   { opacity: 1; transform: none; }
        }

        .hb-head {
          display: flex; align-items: center; gap: 10px;
          padding: 12px;
          background: #fff;
          border-bottom: 1px solid rgba(31,21,23,0.08);
          flex: 0 0 auto;
        }
        .hb-head-spacer { width: 2px; }
        .hb-avatar {
          width: 38px; height: 38px; border-radius: 50%;
          display: grid; place-items: center; flex: 0 0 auto;
          background: linear-gradient(180deg, #8C1D40, #4A0F22);
        }
        .hb-head-id { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
        .hb-head-id strong {
          font-family: 'Newsreader', Georgia, serif;
          font-size: 17px; font-weight: 500; color: #1F1517;
        }
        .hb-head-id span {
          font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase;
          color: rgba(31,21,23,0.5);
        }
        .hb-round {
          width: 32px; height: 32px; border-radius: 50%;
          display: grid; place-items: center; cursor: pointer; flex: 0 0 auto;
          background: rgba(31,21,23,0.05);
          border: 1px solid rgba(31,21,23,0.1);
          color: rgba(31,21,23,0.65);
          transition: background .16s, color .16s;
        }
        .hb-round:hover { background: rgba(31,21,23,0.1); color: #1F1517; }
        .hb-round--end { margin-left: auto; }

        /* ── THE TRANSCRIPT ── */

        .hb-thread {
          flex: 1 1 auto;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
          padding: 14px 14px 16px;
          display: flex; flex-direction: column; gap: 10px;
        }

        .hb-row { display: flex; align-items: flex-end; gap: 8px; }
        .hb-row--me { justify-content: flex-end; }
        .hb-bot-mark {
          width: 28px; height: 28px; border-radius: 50%;
          display: grid; place-items: center; flex: 0 0 auto;
          background: linear-gradient(180deg, #8C1D40, #4A0F22);
        }

        .hb-bubble {
          max-width: 78%;
          padding: 11px 13px;
          border-radius: 14px 14px 14px 4px;
          background: #fff;
          border: 1px solid rgba(31,21,23,0.08);
          box-shadow: 0 1px 2px rgba(10,3,6,0.04);
          font-size: 13.5px; line-height: 1.5; color: #1F1517;
        }
        .hb-bubble--welcome { display: flex; flex-direction: column; gap: 5px; padding: 14px; }
        .hb-bubble--welcome strong {
          font-family: 'Newsreader', Georgia, serif;
          font-size: 20px; font-weight: 500; letter-spacing: -0.01em;
        }
        .hb-bubble--welcome span { color: rgba(31,21,23,0.66); }

        /* Their own half of the conversation: maroon fill, cream text. */
        .hb-bubble--me {
          background: linear-gradient(180deg, #8C1D40, #6E1431);
          border-color: #6E1431;
          border-radius: 14px 14px 4px 14px;
          color: #FFF7F2;
          font-weight: 500;
        }

        /* ── ATTACHMENTS: the listing's own photos and figures ── */

        .hb-attach { margin: 8px 0 0 36px; }

        .hb-strip {
          display: flex; gap: 8px;
          overflow-x: auto;
          padding-bottom: 6px;
          scroll-snap-type: x mandatory;
        }
        .hb-strip::-webkit-scrollbar { height: 3px; }
        .hb-strip::-webkit-scrollbar-thumb { background: rgba(31,21,23,0.2); border-radius: 10px; }
        .hb-shot {
          flex: 0 0 auto;
          width: 148px; height: 104px;
          padding: 0; cursor: pointer; overflow: hidden;
          border-radius: 12px;
          border: 1px solid rgba(31,21,23,0.1);
          background: rgba(31,21,23,0.05);
          scroll-snap-align: start;
          transition: border-color .16s, transform .14s;
        }
        .hb-shot:hover { border-color: #8C1D40; transform: translateY(-1px); }
        .hb-shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .hb-shot--wait { animation: hb-pulse 1.4s ease-in-out infinite; cursor: default; }
        @keyframes hb-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }

        .hb-note {
          margin: 6px 2px 0;
          font-size: 12px; line-height: 1.45; color: rgba(31,21,23,0.55);
        }

        .hb-facts {
          background: #fff;
          border: 1px solid rgba(31,21,23,0.1);
          border-radius: 14px;
          padding: 4px 13px;
          box-shadow: 0 1px 2px rgba(10,3,6,0.04);
        }
        .hb-fact {
          display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
          padding: 9px 0;
          border-bottom: 1px solid rgba(31,21,23,0.07);
          font-size: 13px;
        }
        .hb-fact:last-child { border-bottom: none; }
        .hb-fact-label { color: rgba(31,21,23,0.6); }
        .hb-fact-value { font-weight: 600; color: #1F1517; text-align: right; }

        /* ── CHOICES ── */

        .hb-chips { display: flex; flex-direction: column; align-items: flex-end; gap: 7px; }
        .hb-chip {
          display: inline-flex; align-items: center; gap: 8px;
          max-width: 88%;
          padding: 10px 14px;
          border-radius: 14px 14px 4px 14px;
          cursor: pointer; text-decoration: none; text-align: left;
          background: #fff;
          border: 1px solid rgba(140,29,64,0.35);
          color: #8C1D40;
          font-family: inherit; font-size: 13.5px; font-weight: 600;
          box-shadow: 0 1px 2px rgba(10,3,6,0.05);
          transition: background .16s, border-color .16s, color .16s, transform .14s;
        }
        .hb-chip:hover {
          background: #8C1D40;
          border-color: #8C1D40;
          color: #FFF7F2;
          transform: translateY(-1px);
        }
        .hb-chip-label { line-height: 1.35; }
        .hb-chip--quiet {
          border-color: rgba(31,21,23,0.16);
          color: rgba(31,21,23,0.6);
          font-weight: 500;
        }
        .hb-chip--quiet:hover { background: rgba(31,21,23,0.75); border-color: rgba(31,21,23,0.75); }

        /* ── THE FORM CARD ──
           A card in the thread rather than a composer at the foot: what is
           being asked for is a name and a number, not a sentence, and a
           numbered step says how much more there is to do. */
        .hb-form {
          background: #fff;
          border: 1px solid rgba(31,21,23,0.1);
          border-radius: 14px;
          padding: 13px;
          box-shadow: 0 2px 6px rgba(10,3,6,0.05);
        }
        .hb-form-label {
          display: block; margin-bottom: 9px;
          font-size: 12.5px; font-weight: 600; color: rgba(31,21,23,0.72);
        }
        .hb-form-row { display: flex; gap: 7px; }
        .hb-input {
          flex: 1 1 0; min-width: 0;
          padding: 10px 11px;
          border-radius: 9px;
          font-family: inherit; font-size: 13.5px; color: #1F1517;
          background: #fff;
          border: 1px solid rgba(31,21,23,0.18);
        }
        .hb-input::placeholder { color: rgba(31,21,23,0.38); }
        .hb-input:focus {
          outline: none;
          border-color: #8C1D40;
          box-shadow: 0 0 0 3px rgba(140,29,64,0.12);
        }
        .hb-input:disabled { background: rgba(31,21,23,0.04); }
        .hb-go {
          flex: 0 0 auto; width: 40px;
          display: grid; place-items: center; cursor: pointer;
          border-radius: 9px;
          background: #8C1D40;
          border: 1px solid #6E1431;
          color: #FFF7F2;
          transition: background .16s;
        }
        .hb-go:hover { background: #6E1431; }
        .hb-go:disabled { opacity: 0.6; cursor: default; }
        .hb-go-dots { font-size: 14px; letter-spacing: 1px; }
        .hb-err {
          margin: 9px 0 0;
          font-size: 12.5px; line-height: 1.4; color: #A3122B;
        }

        /* ── FOOT ── */

        .hb-foot {
          flex: 0 0 auto;
          display: block; text-align: center;
          padding: 11px 12px;
          background: #fff;
          border-top: 1px solid rgba(31,21,23,0.08);
          font-size: 12.5px; font-weight: 600;
          color: #8C1D40; text-decoration: none;
        }
        .hb-foot:hover { background: #F7F5F2; }

        /* ── THE LAUNCHER ── */

        .hb-fab {
          display: inline-flex; align-items: center; gap: 9px;
          padding: 9px 16px 9px 11px;
          border-radius: 999px; cursor: pointer;
          background: linear-gradient(180deg, rgba(140,29,64,0.97), rgba(74,15,34,0.97));
          border: 1px solid rgba(255,198,39,0.5);
          color: #FFF7F2;
          box-shadow: 0 14px 32px -14px rgba(10,3,6,0.7);
          transition: transform .16s, box-shadow .16s;
        }
        .hb-fab:hover {
          transform: translateY(-2px);
          box-shadow: 0 18px 38px -14px rgba(10,3,6,0.8);
        }
        .hb-fab-label { font-size: 14px; font-weight: 600; letter-spacing: -0.005em; }

        @media (max-width: 720px) {
          .hb {
            right: 14px;
            /* Above the tab bar, which is 58px tall plus the home-bar inset. */
            bottom: calc(70px + env(safe-area-inset-bottom, 0px));
          }
          .hb-panel { height: min(520px, calc(100vh - 190px)); }
          .hb-fab { padding: 9px 13px 9px 10px; }
          .hb-fab-label { font-size: 13.5px; }
        }

        @media (prefers-reduced-motion: reduce) {
          .hb-panel { animation: none; }
          .hb-fab, .hb-chip, .hb-shot { transition: none; }
          .hb-shot--wait { animation: none; }
        }
      `}</style>
    </div>
  )
}

/** The chevron on the step buttons — the mock's "next", not a word. */
function Chevron() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="2.4"
        strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

/** The logo's relationship in miniature: a maroon hexagon, one lit gold cell. */
function HexMark({ size = 30 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" style={{ display: 'block', flex: '0 0 auto' }}>
      <polygon points="16,2 29,9.5 29,22.5 16,30 3,22.5 3,9.5" fill="#FFF7F2" opacity="0.14" />
      <polygon points="16,9 22.5,12.75 22.5,20.25 16,24 9.5,20.25 9.5,12.75" fill="#FFC627" />
    </svg>
  )
}
