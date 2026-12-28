'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { hidden } from './honeyBubbleRoutes'

/**
 * Decides whether this route gets Honey's launcher, before loading it.
 *
 * `HoneyBubble` mounts in the root layout, and on `/admin`, `/landlord`,
 * `/dashboard`, `/profile`, `/groups` and Honey's own page it renders `null`.
 * It was still shipped to all of them: the component plus `honey.ts` and
 * `honeyQuickActions.ts` is roughly 2,300 lines, downloaded and parsed on
 * every page of the admin portal in order to return nothing.
 *
 * The gate reads the prefix list from `honeyBubbleRoutes.ts` — a module small
 * enough to be free — and only then imports the launcher. Public pages are
 * unchanged, including their server-rendered HTML, because the dynamic import
 * keeps SSR on; the portals simply never ask for the chunk.
 */
const HoneyBubble = dynamic(() => import('./HoneyBubble'))

export default function HoneyBubbleGate() {
  const pathname = usePathname()
  if (hidden(pathname)) return null
  return <HoneyBubble />
}
