'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, Suspense } from 'react'
import { analytics, scheduleAnalytics } from '@/lib/analytics'

/**
 * Starts analytics and reports route changes — without putting the SDK in the
 * first load.
 *
 * This used to `import posthog from 'posthog-js'` at module scope and init it
 * as a side effect of being imported, which made a 240 KB analytics SDK part
 * of the first JavaScript every page of the site needed. It now hands that off
 * to `@/lib/analytics`, which fetches posthog-js on idle and replays whatever
 * was captured in the meantime.
 *
 * There is no longer a context provider in the tree: `useAnalytics()` returns
 * a module singleton, so nothing here renders anything, and nothing a page
 * draws is waiting on it.
 */
function PageViewTracker() {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useEffect(() => {
    const qs = searchParams.toString()
    const url = pathname + (qs ? `?${qs}` : '')
    analytics.capture('$pageview', { $current_url: window.location.origin + url })
  }, [pathname, searchParams])

  return null
}

export default function PostHogProvider({ children }: { children: React.ReactNode }) {
  // Kicked off once, from the root. Every `capture` before it lands is queued.
  useEffect(() => scheduleAnalytics(), [])

  return (
    <>
      {/* Suspense because useSearchParams opts its subtree into client
          rendering, and that must not reach the page below. */}
      <Suspense fallback={null}>
        <PageViewTracker />
      </Suspense>
      {children}
    </>
  )
}
