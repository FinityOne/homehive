/**
 * `/honey` — the concierge's own page.
 *
 * Deliberately outside the `(marketing)` route group: the chat owns the whole
 * viewport, and the marketing shell's nav, footer and mobile tab bar would all
 * be competing with a composer that has to sit at the bottom of the screen on a
 * phone. The page carries its own slim chrome back to the site instead.
 *
 * `noindex, follow` because there is nothing here for a crawler — the content
 * is a conversation that has not happened yet. The links out are still worth
 * following, so the listings and the guides keep their internal links.
 */
import type { Metadata, Viewport } from 'next'
import HoneyChat from '@/components/HoneyChat'

export const metadata: Metadata = {
  title: 'Honey — your HomeHive housing concierge',
  description:
    'Tell Honey what you need and she narrows ASU off-campus housing down to the listings that actually fit — rooms, subleases, lease transfers and whole houses in Tempe. Free, no account.',
  robots: { index: false, follow: true },
}

/** The chat is the app frame on a phone, so the browser chrome goes dark with it. */
export const viewport: Viewport = {
  themeColor: '#2A0B15',
}

export default function HoneyPage() {
  return <HoneyChat />
}
