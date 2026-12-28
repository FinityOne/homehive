'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

/**
 * The one piece of loading feedback that is genuinely global: a hairline that
 * crawls across the top of the viewport from the moment a link is clicked
 * until the new route commits.
 *
 * It is driven from the **click**, in the capture phase, not from a React
 * render. That is the whole point. Ninety of the signed-in pages are client
 * components, so the sequence after a click is: fetch the page's JS chunk,
 * render it, fire its effect, await Supabase. Anything that waits for React to
 * tell it a navigation started reports the news long after the user has
 * decided nothing happened. A capture-phase listener on `document` beats all
 * of it, and costs one listener for the entire application.
 *
 * Three things are deliberate:
 *
 *   • **It waits ~90ms before painting.** A prefetched route commits faster
 *     than that, and a bar that flashes on every instant navigation trains
 *     people to read the bar as noise. Below the threshold the navigation
 *     stays visually silent, which is the honest signal for "that was
 *     instant".
 *
 *   • **It crawls, it does not predict.** The width eases toward 90% with
 *     shrinking increments and never reaches it on its own. We do not know how
 *     long Supabase will take, and a bar that fills to 100% and then sits
 *     there is a worse lie than one that is visibly still working.
 *
 *   • **It ends at the route commit, not at the data.** The bar's job is
 *     "navigation accepted"; the skeleton underneath it owns "data still
 *     coming". Holding the bar until every query in the page settled would
 *     leave it stuck on screens that poll.
 *
 * `usePathname` is the only router hook used here. `useSearchParams` would
 * opt every page that renders this out of static prerendering, which the
 * public pages depend on — so a query-only navigation (`?tab=…`) is finished
 * by the safety timer instead.
 */

/** Live handle on the bar, so `router.push` callers can drive it too. */
type Controller = { start: () => void; done: () => void }
let controller: Controller | null = null

/**
 * Show the bar for a navigation that does not go through an `<a>` — a
 * `router.push()` after a form submit, say. Safe to call when the bar is not
 * mounted (it no-ops) and safe to call twice (the second is ignored).
 */
export function startRouteProgress() { controller?.start() }

/** Finish a bar started by hand. The route commit also finishes it. */
export function finishRouteProgress() { controller?.done() }

/** Milliseconds of navigation we tolerate before admitting it is a wait. */
const PAINT_AFTER = 90
/** Nothing should crawl forever — a hung navigation still clears the bar. */
const SAFETY_MS = 12_000

export default function RouteProgress() {
  const pathname = usePathname()
  const barRef = useRef<HTMLDivElement>(null)

  // Everything mutable lives in one ref so the effect below can be mount-only:
  // re-subscribing the document listener on every navigation would be a leak
  // waiting to happen, and the listener has no dependencies worth tracking.
  const st = useRef({
    active: false,
    width: 0,
    paintTimer: 0 as number | ReturnType<typeof setTimeout>,
    crawlTimer: 0 as number | ReturnType<typeof setInterval>,
    safetyTimer: 0 as number | ReturnType<typeof setTimeout>,
    clearTimer: 0 as number | ReturnType<typeof setTimeout>,
  })

  useEffect(() => {
    const s = st.current
    const clearTimers = () => {
      clearTimeout(s.paintTimer as number)
      clearInterval(s.crawlTimer as number)
      clearTimeout(s.safetyTimer as number)
    }

    const paint = (width: number, done = false) => {
      const el = barRef.current
      if (!el) return
      el.style.width = `${width}%`
      el.dataset.done = done ? '1' : '0'
    }

    const start = () => {
      if (s.active) return
      s.active = true
      s.width = 0
      clearTimeout(s.clearTimer as number)

      // Snap back to the left edge with the transition switched off. A click
      // that lands while the previous bar is still fading out would otherwise
      // animate from 100% *backwards* to 12% — a bar visibly running the wrong
      // way, which is a worse signal than no bar at all. Reading offsetWidth
      // forces the reflow that makes the browser apply the reset before the
      // transition comes back.
      const el = barRef.current
      if (el) {
        el.style.transition = 'none'
        el.style.width = '0'
        el.dataset.done = '1'
        void el.offsetWidth
        el.style.transition = ''
      }

      // Hold the paint back: an instant navigation finishes inside this window
      // and never shows a bar at all.
      s.paintTimer = setTimeout(() => {
        if (!s.active) return
        s.width = 12
        paint(s.width)
        // Ease toward 90% — each tick adds a tenth of what is left, so the bar
        // is always moving and never arrives.
        s.crawlTimer = setInterval(() => {
          if (!s.active) return
          s.width += (90 - s.width) * 0.1
          paint(s.width)
        }, 220)
      }, PAINT_AFTER)

      s.safetyTimer = setTimeout(done, SAFETY_MS)
    }

    const done = () => {
      if (!s.active) return
      s.active = false
      clearTimers()
      // Never painted — the navigation beat the threshold, so leave no trace.
      if (s.width === 0) { paint(0); return }
      paint(100)
      // Fade out, then snap back to zero *after* the fade so the retreat is
      // never visible as a second animation.
      s.clearTimer = setTimeout(() => {
        const el = barRef.current
        if (!el) return
        el.dataset.done = '1'
        setTimeout(() => { if (!s.active) paint(0, true) }, 200)
      }, 120)
    }

    controller = { start, done }

    /**
     * Which clicks mean "take me somewhere else". Everything excluded here is
     * a click the browser handles itself, or one that does not leave the page.
     */
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return
      if (e.button !== 0) return                                    // not a left click
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return  // new tab / download / save

      const anchor = (e.target as Element | null)?.closest?.('a')
      if (!anchor) return

      const href = anchor.getAttribute('href')
      if (!href) return
      if (anchor.hasAttribute('download')) return
      const target = anchor.getAttribute('target')
      if (target && target !== '_self') return

      let url: URL
      try { url = new URL(href, window.location.href) } catch { return }

      if (url.origin !== window.location.origin) return             // leaving the site
      if (!/^https?:$/.test(url.protocol)) return                   // mailto:, tel:
      // A jump inside the current page is not a navigation. Same path *and*
      // same query means only the hash moved.
      if (url.pathname === window.location.pathname &&
          url.search === window.location.search) return

      start()
    }

    // Back/forward is a navigation nobody clicked a link for, and it is the
    // one people are quickest to assume has failed.
    const onPopState = () => start()

    // Leaving for another document: keep the bar up until the browser paints
    // the next page, so the gap is not blank. pageshow covers the bfcache
    // restore, where the old DOM comes back with the bar frozen mid-crawl.
    const onPageHide = () => clearTimers()
    const onPageShow = () => { s.active = false; s.width = 0; clearTimers(); paint(0, true) }

    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPopState)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)

    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      clearTimers()
      clearTimeout(s.clearTimer as number)
      controller = null
    }
  }, [])

  // The route committed. This runs on mount too, which is harmless: nothing is
  // active then, so `done()` returns immediately.
  useEffect(() => { controller?.done() }, [pathname])

  return (
    <div
      ref={barRef}
      className="hh-progress"
      data-done="1"
      // The bar is decoration for anyone who can see it and noise for anyone
      // who cannot — the page being navigated to announces itself.
      aria-hidden="true"
    />
  )
}
