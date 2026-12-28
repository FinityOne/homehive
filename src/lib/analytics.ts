/**
 * Analytics, without posthog-js on the critical path.
 *
 * `posthog-js` is ~240 KB of the JavaScript every signed-in page used to ship,
 * and it arrived the same way the framework does: `posthog-js/react` imports
 * `posthog-js` at module scope, `AppShell` imports `usePostHog` from it, and
 * every page in every portal renders inside `AppShell`. So the admin portal
 * downloaded, parsed and executed a product analytics SDK before it could draw
 * a single table — on a screen whose entire job is to show the operator a
 * number they are waiting for.
 *
 * Nothing in the product reads analytics back. Every call site only ever
 * *writes*: `capture`, `identify`, `reset`. That is small enough to stand
 * behind, so this module is the whole API the app sees, and the SDK behind it
 * is fetched on idle, after the page is interactive.
 *
 * Calls made before it lands are queued and replayed in order, so moving a
 * `capture` off the critical path does not quietly turn it into a no-op. The
 * one honest cost: a visitor who leaves before the idle callback fires takes
 * their queued events with them. That trade is deliberate — a bounce inside
 * the first second is not worth a 240 KB tax on every page that loads.
 */

type Props = Record<string, unknown>

type QueuedCall =
  | { kind: 'capture'; event: string; props?: Props }
  | { kind: 'identify'; id: string; props?: Props }
  | { kind: 'reset' }

/** The minimum of posthog-js this app actually uses. */
type Sink = {
  capture(event: string, props?: Props): void
  identify(id: string, props?: Props): void
  reset(): void
}

/**
 * How many calls to hold while the SDK is in flight. Analytics must never be
 * the reason a tab runs out of memory, so an unreachable CDN drops the oldest
 * events rather than growing without a ceiling.
 */
const QUEUE_LIMIT = 50

let sink: Sink | null = null
let queue: QueuedCall[] = []
let loadStarted = false

function enqueue(call: QueuedCall) {
  if (queue.length >= QUEUE_LIMIT) queue.shift()
  queue.push(call)
}

function flush() {
  if (!sink) return
  const pending = queue
  queue = []
  for (const call of pending) {
    try {
      if (call.kind === 'capture') sink.capture(call.event, call.props)
      else if (call.kind === 'identify') sink.identify(call.id, call.props)
      else sink.reset()
    } catch { /* a dropped event is never worth breaking a page over */ }
  }
}

/**
 * The object every component holds. It is a module singleton rather than a
 * React context value, which is the point: there is no provider to render, so
 * nothing about analytics is in the way of the first paint, and the reference
 * is stable enough to sit in a `useEffect` dependency list.
 */
export const analytics: Sink = {
  capture(event, props) {
    if (sink) { try { sink.capture(event, props) } catch {} return }
    enqueue({ kind: 'capture', event, props })
  },
  identify(id, props) {
    if (sink) { try { sink.identify(id, props) } catch {} return }
    enqueue({ kind: 'identify', id, props })
  },
  reset() {
    if (sink) { try { sink.reset() } catch {} return }
    // A sign-out before the SDK arrives must not let the queued identify of
    // the person who just left be replayed onto the next one.
    queue = []
    enqueue({ kind: 'reset' })
  },
}

/** Call sites read like the posthog hook they replaced: `ph.capture(...)`. */
export function useAnalytics(): Sink {
  return analytics
}

/**
 * Fetch and start posthog-js. Safe to call repeatedly; only the first call
 * does any work. Returns once the SDK is live (or has failed), so a caller
 * that needs to know can await it — nothing in the app currently does.
 */
export async function startAnalytics(): Promise<void> {
  if (loadStarted || typeof window === 'undefined') return
  loadStarted = true

  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!key) {
    // No key configured (local dev, preview builds). Stop queueing rather than
    // holding 50 events for a client that is never coming.
    queue = []
    sink = { capture() {}, identify() {}, reset() {} }
    return
  }

  try {
    const { default: posthog } = await import('posthog-js')
    posthog.init(key, {
      api_host: '/ingest',
      ui_host: 'https://us.posthog.com',
      // Pageviews are captured by the provider on every route change, because
      // this is a client-routed app and the SDK's own listener would only ever
      // see the first one.
      capture_pageview: false,
      capture_pageleave: true,
    })
    sink = posthog as unknown as Sink
    flush()
  } catch {
    // Blocked by an extension, offline, CDN down — the app does not care.
    queue = []
    sink = { capture() {}, identify() {}, reset() {} }
  }
}

/**
 * Schedule the load for after the page is interactive.
 *
 * `requestIdleCallback` with a timeout is the whole mechanism: on a fast
 * connection the SDK lands almost immediately, and on a slow one the timeout
 * stops it waiting for an idle moment that a busy main thread never offers.
 * Safari has no `requestIdleCallback`, hence the plain timer.
 */
export function scheduleAnalytics(): () => void {
  if (typeof window === 'undefined') return () => {}

  const ric = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
    cancelIdleCallback?: (handle: number) => void
  })

  if (typeof ric.requestIdleCallback === 'function') {
    const handle = ric.requestIdleCallback(() => { void startAnalytics() }, { timeout: 2000 })
    return () => ric.cancelIdleCallback?.(handle)
  }

  const timer = setTimeout(() => { void startAnalytics() }, 1200)
  return () => clearTimeout(timer)
}

/** Test seam: lets the verifier drive the queue without a browser. */
export const __analyticsInternals = {
  state: () => ({ queued: queue.length, live: sink !== null, loadStarted }),
  /** Attach a fake SDK and replay whatever is queued. */
  attach(fake: Sink) { sink = fake; flush() },
  reset() { sink = null; queue = []; loadStarted = false },
  QUEUE_LIMIT,
}
