import type { Metadata } from 'next'
// Every figure in the metadata and the rich-result schema below is interpolated
// from the one price list, so a Google answer card can never quote a number the
// checkout no longer charges.
import { PLANS, formatUsd } from '@/lib/landlordPlans'
import { FREE_PROPERTY_LIMIT } from '@/lib/landlordAccess'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

/**
 * Four questions, chosen because they are the ones a landlord types into a
 * search box before they have heard of us: what is free, what is paid, what it
 * costs, and whether there is a catch. Each answer is the same claim the page
 * itself makes — a schema that says something the page does not is both a lie
 * to the reader and a structured-data penalty.
 */
const faqSchema = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'What can landlords do on HomeHive for free?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: `Free, with no card and no trial clock: build up to ${FREE_PROPERTY_LIMIT} properties in the full listing editor, publish them live and public to students immediately, and use the whole promotion kit — paste-ready posts for housing groups, printable campus flyers with tear-off tabs, table tents, and tracked share links that show which post actually sent people. You also get an email each time a student enquires, with their contact details masked until you are on a plan.`,
      },
    },
    {
      '@type': 'Question',
      name: 'What does a HomeHive landlord plan unlock?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'A plan opens the contact details of every student who enquires, plus screening and background checks, tour scheduling, roommate groups, listing performance data, leases and e-signature, renewals, tenant records, online rent collection with late-fee rules, rent reminders, maintenance tracking and move-out inspections. No tier holds a feature back from another.',
      },
    },
    {
      '@type': 'Question',
      name: 'How much does HomeHive cost for landlords?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: `Listing and marketing a property is free. Paid plans are a flat monthly price set by how many properties you have live: ${formatUsd(PLANS.starter.priceCents)}/month for ${PLANS.starter.propertyLimit}, ${formatUsd(PLANS.growth.priceCents)}/month for up to ${PLANS.growth.propertyLimit}, and ${formatUsd(PLANS.unlimited.priceCents)}/month for unlimited properties. There is no per-lead charge, no commission on rent, no listing fee and no setup fee.`,
      },
    },
    {
      '@type': 'Question',
      name: 'Is HomeHive free for students?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes, entirely. Browsing, shortlisting, roommate matching, booking tours, signing a lease and paying rent are all free for students, with no account needed to start and no broker fee at any point. There is no student tier to upgrade to.',
      },
    },
  ],
}

export const metadata: Metadata = {
  title: 'Features & Pricing — What’s Free on HomeHive, and What a Plan Adds',
  description:
    `Every HomeHive feature with a Free or Plan badge on it. Landlords build, publish and market up to ${FREE_PROPERTY_LIMIT} properties free — flyers, group posts and tracked links included. Plans from ${formatUsd(PLANS.starter.priceCents)}/mo open leads, screening, leases and rent collection. Students pay nothing, ever.`,
  keywords: [
    'free landlord listing ASU',
    'free rental marketing tools landlord',
    'HomeHive features',
    'student housing platform pricing Tempe',
    'free property listing no fees Arizona State',
  ],
  openGraph: {
    title: 'HomeHive Features & Pricing — Free to List, Free to Market',
    description:
      `Feature-by-feature, free versus plan. Up to ${FREE_PROPERTY_LIMIT} properties live and promoted at no cost; plans from ${formatUsd(PLANS.starter.priceCents)}/mo for the leads, leases and rent collection.`,
    url: `${SITE_URL}/features`,
    siteName: 'HomeHive',
  },
  alternates: { canonical: `${SITE_URL}/features` },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      {children}
    </>
  )
}
