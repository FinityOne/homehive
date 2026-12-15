'use client'

/**
 * The Honey launcher — the gold cell in the corner of every public page.
 *
 * It is a *launcher*, not a chat. Tapping a prompt opens `/honey` in a new tab
 * with that journey already started, which is the whole design: a conversation
 * about where to live does not belong in a 320px box floating over a listing
 * the student was in the middle of reading, and leaving the page they were on
 * intact means the pop-up never costs them their place in a search.
 *
 * It mounts in the **root** layout, not the marketing one, so the way back to
 * Honey exists on every page of the site — the public pages, the auth pages and
 * the token-linked flows alike. `HIDDEN_PREFIXES` names the only exceptions:
 * the signed-in portals, which have their own navigation and their own support
 * routes, and Honey's own page, where a button to open Honey would be absurd.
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
 * On the home page and on a listing it opens a different menu. There the
 * student is looking at a *place*, not at the product, so an interview about
 * where they might like to live is the wrong offer: `src/lib/honeyQuickActions.ts`
 * declares the four things they actually want — be texted, see it, see the
 * photos, know the price — and the ones the page can already do are dispatched
 * to it as a window event instead of navigating away. Everywhere else the
 * journey card below is unchanged.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import {
  HONEY_NAME,
  HONEY_PATH,
  JOURNEY_BY_ID,
  POPUP_PROMPTS,
} from '@/lib/honey'
import {
  QUICK_ACTION_EVENT,
  listingSlug,
  normalizePhone,
  quickActionContext,
  quickActionsFor,
  type PageActionId,
  type QuickAction,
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

export default function HoneyBubble() {
  const pathname = usePathname() || '/'
  const storedDismissal = useSyncExternalStore(neverChanges, readDismissed, () => true)
  const [closedNow, setClosedNow] = useState(false)

  /** Non-null on the home page and on a listing: the quick menu, not the card. */
  const quickContext = quickActionContext(pathname)

  /** The phone field, which only ever opens from the Text me action. */
  const [textOpen, setTextOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [sendError, setSendError] = useState<string | null>(null)
  const phoneRef = useRef<HTMLInputElement | null>(null)

  /**
   * The card is open *for a path*, not open in the abstract. Deriving it that
   * way means a navigation closes the card by itself — whatever they just
   * opened is now the thing they are reading.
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

  /**
   * Closing the launcher puts the menu back. Without this, reopening it lands
   * on a phone field somebody already sent, or on the half-typed one they
   * closed to get away from.
   */
  useEffect(() => {
    if (open) return
    setTextOpen(false)
    setSendError(null)
    setSendState('idle')
    setPhone('')
    setName('')
  }, [open])

  const closeForGood = () => {
    setOpenPath(null)
    setClosedNow(true)
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
  }

  /**
   * A page action is a request to the page underneath, so the launcher gets
   * out of the way: the gallery it just opened, or the form it just scrolled
   * to, is the thing they asked to look at.
   */
  const runPageAction = (action: PageActionId) => {
    setOpenPath(null)
    window.dispatchEvent(new CustomEvent(QUICK_ACTION_EVENT, { detail: { action } }))
  }

  const openTextPanel = () => {
    setTextOpen(true)
    setSendError(null)
    // After the panel has rendered, not before it exists.
    requestAnimationFrame(() => phoneRef.current?.focus())
  }

  const submitPhone = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sendState === 'sending') return

    // Checked here as well as in the route: told while they are still looking
    // at the field, a wrong number costs one keystroke to fix.
    if (!normalizePhone(phone)) {
      setSendError('Enter a 10-digit US mobile number.')
      phoneRef.current?.focus()
      return
    }

    setSendState('sending')
    setSendError(null)
    try {
      const res = await fetch('/api/honey/text-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          name: name.trim() || undefined,
          page: pathname,
          slug: listingSlug(pathname) || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'That did not go through.')
      setSendState('sent')
    } catch (err) {
      setSendState('idle')
      setSendError(err instanceof Error ? err.message : 'That did not go through.')
    }
  }

  if (hidden(pathname) || dismissed) return null

  const classes = ['hb', open ? 'hb-open' : '', lifted(pathname) ? 'hb-lifted' : '']
    .filter(Boolean)
    .join(' ')

  const quickActions = quickContext ? quickActionsFor(quickContext) : []

  /** One pill in the quick menu. The kind decides what tapping it does. */
  function renderQuickAction(a: QuickAction) {
    const inner = (
      <>
        <span className="hb-qa-glyph" aria-hidden="true">{a.glyph}</span>
        <span className="hb-qa-text">
          <span className="hb-qa-label">{a.label}</span>
          <span className="hb-qa-hint">{a.hint}</span>
        </span>
      </>
    )

    if (a.kind === 'text') {
      return (
        <button key={a.id} type="button" className="hb-qa" onClick={openTextPanel} aria-expanded={textOpen}>
          {inner}
        </button>
      )
    }
    if (a.kind === 'page') {
      return (
        <button key={a.id} type="button" className="hb-qa" onClick={() => runPageAction(a.action)}>
          {inner}
        </button>
      )
    }
    // A new tab for Honey, the way the journey prompts open her; an in-app
    // route goes through Link, because a bare anchor to an internal page is a
    // full reload of a prerendered page.
    if (a.newTab) {
      return (
        <a key={a.id} className="hb-qa" href={a.href} target="_blank" rel="noopener noreferrer">
          {inner}
        </a>
      )
    }
    return (
      <Link key={a.id} className="hb-qa" href={a.href} onClick={() => setOpenPath(null)}>
        {inner}
      </Link>
    )
  }

  return (
    <div className={classes}>
      {open && quickContext && (
        <div className="hb-quick" role="dialog" aria-label={`${HONEY_NAME} — quick actions`}>
          <div className="hb-quick-top">
            <button type="button" className="hb-x hb-x--solo" onClick={closeForGood} aria-label="Close and don't show again">
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2"
                  strokeLinecap="round" fill="none" />
              </svg>
            </button>
          </div>

          {textOpen ? (
            <div className="hb-text">
              <div className="hb-text-top">
                <strong>Text me instead</strong>
                <button type="button" className="hb-back" onClick={() => setTextOpen(false)}>
                  Back
                </button>
              </div>

              {sendState === 'sent' ? (
                <p className="hb-text-done">
                  Got it — we&rsquo;ll text you from the HomeHive number. No charge, and you can
                  stop any time by replying STOP.
                </p>
              ) : (
                <form onSubmit={submitPhone}>
                  <p className="hb-text-say">
                    Leave your mobile number and a person will text you back
                    {quickContext === 'listing' ? ' about this home.' : '.'}
                  </p>
                  <input
                    ref={phoneRef}
                    className="hb-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    name="phone"
                    placeholder="(480) 555-0123"
                    aria-label="Your mobile number"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    maxLength={24}
                  />
                  <input
                    className="hb-input"
                    type="text"
                    autoComplete="given-name"
                    name="name"
                    placeholder="First name (optional)"
                    aria-label="Your first name, optional"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    maxLength={60}
                  />
                  {sendError && <p className="hb-text-err">{sendError}</p>}
                  <button type="submit" className="hb-full hb-full--submit" disabled={sendState === 'sending'}>
                    {sendState === 'sending' ? 'Sending…' : 'Send my number'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="hb-qas">{quickActions.map(renderQuickAction)}</div>
          )}
        </div>
      )}

      {open && !quickContext && (
        <div className="hb-card" role="dialog" aria-label={`Chat with ${HONEY_NAME}`}>
          <div className="hb-card-top">
            <HexMark size={32} />
            <div className="hb-card-id">
              <strong>{HONEY_NAME}</strong>
              <span>HomeHive concierge</span>
            </div>
            <button type="button" className="hb-x" onClick={closeForGood} aria-label="Close and don't show again">
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2"
                  strokeLinecap="round" fill="none" />
              </svg>
            </button>
          </div>

          <p className="hb-say">
            Tell me what you need and I&rsquo;ll narrow it to the places that actually fit. Free, and no account.
          </p>

          <div className="hb-prompts">
            {POPUP_PROMPTS.map(id => {
              const j = JOURNEY_BY_ID[id]
              if (!j) return null
              return (
                <a
                  key={id}
                  href={`${HONEY_PATH}?start=${id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hb-prompt"
                >
                  <span aria-hidden="true">{j.glyph}</span>
                  <span className="hb-prompt-label">{j.prompt}</span>
                </a>
              )
            })}
          </div>

          <a href={HONEY_PATH} target="_blank" rel="noopener noreferrer" className="hb-full">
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

      <style jsx>{`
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
        .hb > :global(*) { pointer-events: auto; }

        /* Pages whose own action bar sits at the bottom. Measured, not guessed:
           the bar on /looking and /list-your-place is 107px tall at both phone
           and desktop width, so this is one rule rather than a mobile override,
           and it leaves a real gap above it. The doubled class is deliberate —
           the phone media query below re-declares bottom on .hb, and at equal
           specificity that later rule would quietly undo the lift. */
        .hb.hb-lifted { bottom: calc(124px + env(safe-area-inset-bottom, 0px)); }

        /* ── THE CARD ── */

        .hb-card {
          width: min(324px, calc(100vw - 32px));
          padding: 14px 14px 12px;
          border-radius: 20px;
          background: linear-gradient(180deg, rgba(74,15,34,0.94), rgba(31,10,18,0.96));
          backdrop-filter: blur(18px) saturate(130%);
          -webkit-backdrop-filter: blur(18px) saturate(130%);
          border: 1px solid rgba(255,247,242,0.16);
          box-shadow: 0 26px 60px -24px rgba(10,3,6,0.75);
          color: rgba(255,247,242,0.94);
          animation: hb-in .28s cubic-bezier(.2,.8,.2,1) both;
        }
        @keyframes hb-in {
          from { opacity: 0; transform: translateY(10px) scale(.97); }
          to   { opacity: 1; transform: none; }
        }

        .hb-card-top { display: flex; align-items: center; gap: 10px; }
        .hb-card-id { display: flex; flex-direction: column; line-height: 1.2; min-width: 0; }
        .hb-card-id strong {
          font-family: 'Newsreader', Georgia, serif;
          font-size: 18px; font-weight: 500; color: #FFF7F2;
        }
        .hb-card-id span {
          font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase;
          color: rgba(255,247,242,0.6);
        }
        .hb-x {
          margin-left: auto; width: 30px; height: 30px; border-radius: 50%;
          display: grid; place-items: center; cursor: pointer;
          background: rgba(255,247,242,0.08); border: 1px solid rgba(255,247,242,0.14);
          color: rgba(255,247,242,0.75);
          transition: background .16s, color .16s;
        }
        .hb-x:hover { background: rgba(255,247,242,0.18); color: #FFF7F2; }

        .hb-say {
          margin: 11px 0 12px;
          font-size: 13.5px; line-height: 1.5;
          color: rgba(255,247,242,0.82);
        }

        .hb-prompts { display: grid; gap: 7px; }
        .hb-prompt {
          display: flex; align-items: center; gap: 9px;
          padding: 10px 12px; border-radius: 12px;
          text-decoration: none;
          background: rgba(255,247,242,0.1);
          border: 1px solid rgba(255,247,242,0.18);
          color: #FFF7F2;
          transition: background .16s, border-color .16s, transform .14s;
        }
        .hb-prompt:hover {
          background: rgba(255,247,242,0.2);
          border-color: rgba(255,247,242,0.4);
          transform: translateY(-1px);
        }
        .hb-prompt-label { font-size: 13.5px; font-weight: 500; line-height: 1.35; }

        .hb-full {
          display: block; margin-top: 11px; text-align: center;
          font-size: 12.5px; font-weight: 600;
          /* Gold as a fill on a dark panel — never as text on a light one. */
          color: #1F1517;
          background: linear-gradient(180deg, #FFD24D, #FFC627);
          border: 1px solid #E0A800;
          padding: 10px 12px; border-radius: 999px; text-decoration: none;
        }
        .hb-full:hover { filter: brightness(1.05); }

        /* ── THE QUICK MENU (home page and a listing) ── */

        .hb-quick {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 8px;
          width: min(300px, calc(100vw - 32px));
          animation: hb-in .28s cubic-bezier(.2,.8,.2,1) both;
        }
        .hb-quick-top { display: flex; justify-content: flex-end; }
        .hb-x--solo {
          margin-left: 0;
          background: rgba(31,10,18,0.9);
          border-color: rgba(255,247,242,0.22);
          color: rgba(255,247,242,0.85);
          box-shadow: 0 10px 24px -12px rgba(10,3,6,0.7);
        }

        .hb-qas { display: grid; gap: 8px; width: 100%; justify-items: end; }

        /* Stacked pills, each sized to its own copy, reading up to the
           launcher. Dark glass rather than white so they stay legible over a
           listing photograph, which is what is usually underneath them. */
        .hb-qa {
          display: inline-flex; align-items: center; gap: 10px;
          padding: 10px 14px; border-radius: 14px;
          text-align: left; text-decoration: none; cursor: pointer;
          background: linear-gradient(180deg, rgba(74,15,34,0.95), rgba(31,10,18,0.96));
          backdrop-filter: blur(14px) saturate(130%);
          -webkit-backdrop-filter: blur(14px) saturate(130%);
          border: 1px solid rgba(255,247,242,0.2);
          box-shadow: 0 16px 34px -18px rgba(10,3,6,0.75);
          color: #FFF7F2;
          font-family: inherit;
          transition: border-color .16s, transform .14s, box-shadow .16s;
        }
        .hb-qa:hover {
          border-color: rgba(255,198,39,0.55);
          transform: translateY(-1px);
          box-shadow: 0 20px 40px -18px rgba(10,3,6,0.85);
        }
        .hb-qa-glyph { font-size: 15px; line-height: 1; flex: 0 0 auto; }
        .hb-qa-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
        .hb-qa-label { font-size: 14px; font-weight: 600; letter-spacing: -0.005em; }
        .hb-qa-hint { font-size: 11.5px; line-height: 1.35; color: rgba(255,247,242,0.66); }

        /* ── THE PHONE FIELD ── */

        .hb-text {
          width: 100%;
          padding: 14px;
          border-radius: 18px;
          background: linear-gradient(180deg, rgba(74,15,34,0.96), rgba(31,10,18,0.97));
          backdrop-filter: blur(18px) saturate(130%);
          -webkit-backdrop-filter: blur(18px) saturate(130%);
          border: 1px solid rgba(255,247,242,0.18);
          box-shadow: 0 26px 60px -24px rgba(10,3,6,0.75);
          color: rgba(255,247,242,0.94);
        }
        .hb-text-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
        .hb-text-top strong {
          font-family: 'Newsreader', Georgia, serif;
          font-size: 17px; font-weight: 500; color: #FFF7F2;
        }
        .hb-back {
          background: none; border: none; cursor: pointer; padding: 4px 2px;
          font-family: inherit; font-size: 12.5px; font-weight: 600;
          color: rgba(255,247,242,0.66); text-decoration: underline;
        }
        .hb-back:hover { color: #FFF7F2; }
        .hb-text-say {
          margin: 9px 0 11px;
          font-size: 13px; line-height: 1.5; color: rgba(255,247,242,0.82);
        }
        .hb-text-done {
          margin: 10px 0 2px;
          font-size: 13px; line-height: 1.55; color: rgba(255,247,242,0.9);
        }
        .hb-input {
          display: block; width: 100%; margin-bottom: 8px;
          padding: 11px 12px; border-radius: 11px;
          font-family: inherit; font-size: 14px;
          color: #FFF7F2;
          background: rgba(255,247,242,0.1);
          border: 1px solid rgba(255,247,242,0.2);
        }
        .hb-input::placeholder { color: rgba(255,247,242,0.45); }
        .hb-input:focus {
          outline: none;
          border-color: rgba(255,198,39,0.7);
          background: rgba(255,247,242,0.14);
        }
        .hb-text-err {
          margin: 0 0 8px; font-size: 12.5px; line-height: 1.4;
          color: #FFC9C9;
        }
        .hb-full--submit {
          width: 100%; margin-top: 3px; cursor: pointer;
          font-family: inherit; font-size: 13px;
        }
        .hb-full--submit:disabled { opacity: 0.65; cursor: default; }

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
          .hb-fab { padding: 9px 13px 9px 10px; }
          .hb-fab-label { font-size: 13.5px; }
        }

        @media (prefers-reduced-motion: reduce) {
          .hb-card { animation: none; }
          .hb-fab, .hb-prompt { transition: none; }
        }
      `}</style>
    </div>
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
