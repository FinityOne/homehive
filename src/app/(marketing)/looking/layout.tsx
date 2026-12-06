import type { Metadata } from 'next'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

/**
 * The search terms this page is for are the ones students type when browsing
 * has already failed them — "ASU student looking for a room", "need a sublease
 * near ASU", "take over my lease Tempe". Those are demand-side queries, and
 * /homes (which answers supply-side ones) cannot rank for both.
 */
export const metadata: Metadata = {
  title: 'Looking for a Place Near ASU? Tell Us What You Need — HomeHive',
  description:
    'Post what you are looking for near ASU Tempe — a private or shared room, a whole place, a lease takeover or a sublease — and see matching homes instantly. Free, no account, about 90 seconds.',
  keywords: [
    'ASU student looking for housing',
    'need a room near ASU',
    'lease takeover Tempe AZ',
    'sublease near ASU',
    'ASU housing wanted',
    'student looking for apartment Tempe',
    'private room near ASU',
    'shared room ASU Tempe',
  ],
  openGraph: {
    title: 'Tell us what you are looking for near ASU — HomeHive',
    description:
      'A room, a whole place, a lease takeover or a short-term sublease. Answer six quick questions and see what matches — no account needed.',
    url: `${SITE_URL}/looking`,
    siteName: 'HomeHive',
    type: 'website',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Looking for a place near ASU? Tell HomeHive what you need',
    description: 'Six questions, no account, matches on the spot.',
  },
  alternates: { canonical: `${SITE_URL}/looking` },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
