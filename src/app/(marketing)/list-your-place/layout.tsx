import type { Metadata } from 'next'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

/**
 * The search terms this page is for are supply-side and overwhelmingly written
 * by students, not landlords: "sublease my apartment ASU", "need someone to
 * take over my lease Tempe", "rent out my room near ASU". /for-landlords
 * answers the landlord's question ("why would I list here") and cannot rank for
 * these — a junior looking to offload a spring semester does not think of
 * herself as a landlord, which is the entire reason this flow exists.
 */
export const metadata: Metadata = {
  title: 'List Your Place Near ASU — Sublease, Lease Transfer or Rent a Room | HomeHive',
  description:
    'Post your place for ASU students in about two minutes — a sublease, a lease takeover, one room or the whole unit. Free to post, no account needed to start, and it goes live the moment you submit it.',
  keywords: [
    'sublease my apartment ASU',
    'lease takeover Tempe',
    'transfer my lease ASU',
    'rent out my room near ASU',
    'list my place ASU students',
    'ASU sublet posting',
    'student sublease Tempe AZ',
    'rent rooms near ASU',
  ],
  openGraph: {
    title: 'List your place for ASU students — HomeHive',
    description:
      'Sublease, lease transfer, a single room or the whole place. Write it in two minutes without an account; publish when you are ready.',
    url: `${SITE_URL}/list-your-place`,
    siteName: 'HomeHive',
    type: 'website',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Got a place near ASU? List it in two minutes',
    description: 'Sublease, lease handoff or a room. Free to write, no account to start.',
  },
  alternates: { canonical: `${SITE_URL}/list-your-place` },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
