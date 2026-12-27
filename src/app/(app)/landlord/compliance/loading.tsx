/**
 * Shown the instant a navigation into this section commits, while the page's
 * own chunk and first query are still outstanding.
 *
 * Next renders this as the Suspense fallback for everything below this
 * segment, so it is what stands between the click and the screen. The page
 * falls back to the same scaffolding once its chunk is warm, which makes the
 * two halves of a wait one continuous state. See `src/lib/loadingTheme.ts`
 * for why this is a skeleton and not a spinner.
 */

import PageSkeleton from '@/components/loading/PageSkeleton'

export default function Loading() {
  return <PageSkeleton variant="table" label="compliance documents" rows={5} />
}
