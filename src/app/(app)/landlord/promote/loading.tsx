/**
 * Shown the instant a navigation into this section commits, while the page's
 * own chunk and first query are still outstanding.
 *
 * Next renders this as the Suspense fallback for everything below this
 * segment, so it is what stands between the click and the screen. The shape is
 * figures over a panel — matched to the page so nothing jumps when the real
 * thing arrives. See `src/lib/loadingTheme.ts` for why this is a skeleton and
 * not a spinner.
 */

import PageSkeleton from '@/components/loading/PageSkeleton'

export default function Loading() {
  return <PageSkeleton variant="stats" label="your promotion tools" />
}
