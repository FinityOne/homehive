'use client'

/**
 * The waiting state for roommate matching, shown the moment the navigation
 * commits.
 *
 * Same shape as the page it stands in for — a panel (the strength meter) over
 * cards — so the handover from route fallback to the page's own loading state
 * is invisible. `TenantStyles` comes with it because this renders *instead of*
 * the page, so the page's theme injection has not happened yet and the
 * scaffolding would have no tokens to read.
 */

import { TenantStyles, PageSkeleton } from '@/components/tenant/TenantFrame'

export default function Loading() {
  return (
    <>
      <TenantStyles />
      <PageSkeleton panel cards={3} />
    </>
  )
}
