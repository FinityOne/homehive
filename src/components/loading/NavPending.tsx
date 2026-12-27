'use client'

import { useLinkStatus } from 'next/link'

/**
 * A dot on the nav row that was clicked, for as long as that navigation is
 * outstanding.
 *
 * The progress bar says "a navigation is happening". This says **which one** —
 * which matters in a sidebar, because the thing people do when a click seems
 * to have failed is click a *different* row, and then blame the product when
 * they land somewhere they did not mean to go. One dot answers "yes, Leads,
 * it's coming" without the row moving.
 *
 * `useLinkStatus` only reports from inside the `<Link>` it belongs to, so this
 * must be rendered as a child of one. It returns `{ pending: false }` forever
 * outside that, which fails quietly in the right direction.
 *
 * The CSS holds the element at a fixed size whether or not it is pending and
 * flips visibility rather than display, so a row never reflows mid-navigation
 * — and the 120ms animation delay means a prefetched route, which is most of
 * them, never shows a dot at all.
 */
export default function NavPending() {
  const { pending } = useLinkStatus()
  return <span className="hh-link-hint" data-pending={pending ? '1' : '0'} aria-hidden="true" />
}
