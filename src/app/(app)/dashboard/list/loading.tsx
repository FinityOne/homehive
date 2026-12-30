'use client'

/**
 * The member portal's waiting state, shown the moment a navigation into this
 * section commits.
 *
 * It uses the portal's own skeleton rather than the generic one in
 * `@/components/loading`, because the member portal has exactly one visual
 * language (`src/lib/tenantTheme.ts`, scoped under `.tp`) and a cool-grey
 * card scaffold dropped onto its cream field would be the second. The page
 * this stands in for renders the same component with the same props, so the
 * handover from route fallback to in-page waiting state is invisible — which
 * is the point: one wait, not two that look different.
 *
 * `TenantStyles` has to come with it. This renders *instead of* the page, so
 * the page's own theme injection has not happened yet and the scaffolding
 * would otherwise have no tokens to read.
 */

import { TenantStyles, PageSkeleton } from '@/components/tenant/TenantFrame'

export default function Loading() {
  return (
    <>
      <TenantStyles />
      <PageSkeleton panel={false} cards={3} />
    </>
  )
}
