import type { Metadata } from 'next'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import {
  getListingBySlug,
  getListingFaqs,
  getListingSlugs,
  getRecommendedListings,
} from '@/lib/homeData'
import PropertyPageClient from './PropertyPageClient'
import ListingSkeleton from './ListingSkeleton'

// The listing page is the same for everyone who opens it, so it is prerendered
// and re-read at most once a minute rather than rebuilt per visitor. Everything
// that *is* per-visitor — the `?name=` personalisation, the saved view, the
// signed-in user's prefilled form — is read in the browser, which is what lets
// this route be static at all. Being static is the point: Next prefetches a
// static route in full, so a click from the browse map paints immediately
// instead of waiting on a server render.
export const revalidate = 60

// Warms the cache for every live listing at build time. Anything new (or
// anything missed because the database was unreachable mid-build) is still
// generated on demand and then cached.
export async function generateStaticParams() {
  const slugs = await getListingSlugs()
  return slugs.map(slug => ({ slug }))
}

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'
const DEFAULT_OG = `${SITE_URL}/opengraph-image`

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const property = await getListingBySlug(slug)

  if (!property) {
    return {
      title: 'Home Not Found — HomeHive',
      description: 'This listing is no longer available.',
    }
  }

  const title = `${property.name} — Off-Campus Housing Near ASU Tempe | HomeHive`
  const descParts = [
    property.description?.slice(0, 140) ?? null,
    property.price ? `From $${property.price.toLocaleString()}/mo` : null,
    property.beds ? `${property.beds} bed · ${property.baths} bath` : null,
    property.address ? `📍 ${property.address}` : null,
    'No broker fees.',
  ].filter(Boolean)
  const description = descParts.join(' · ')

  const ogImage = property.images?.[0] || DEFAULT_OG
  const url = `${SITE_URL}/homes/${slug}`

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      siteName: 'HomeHive',
      type: 'website',
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: property.name,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
    alternates: {
      canonical: url,
    },
  }
}

export default async function PropertyPage(props: Props) {
  const { slug } = await props.params
  const property = await getListingBySlug(slug)

  // A slug with no live listing behind it is a 404, decided here. It used to be
  // decided in the browser, which meant a dead link still cost a full bundle
  // download and a hydration pass before it could say so - and answered 200
  // while it did.
  if (!property) notFound()

  // Read alongside the listing rather than after it: these used to be three
  // more browser round trips that could not even start until the page had
  // hydrated and the listing had come back.
  const [faqs, recommended] = await Promise.all([
    getListingFaqs(property.id),
    getRecommendedListings(slug),
  ])

  const jsonLd = property
    ? {
        '@context': 'https://schema.org',
        '@type': 'RealEstateListing',
        name: property.name,
        description: property.description || `${property.beds}-bed, ${property.baths}-bath student housing near ASU in Tempe, AZ.`,
        url: `${SITE_URL}/homes/${slug}`,
        image: property.images?.length ? property.images : undefined,
        address: {
          '@type': 'PostalAddress',
          streetAddress: property.address,
          addressLocality: 'Tempe',
          addressRegion: 'AZ',
          addressCountry: 'US',
        },
        offers: {
          '@type': 'Offer',
          price: property.price,
          priceCurrency: 'USD',
          priceSpecification: {
            '@type': 'UnitPriceSpecification',
            price: property.price,
            priceCurrency: 'USD',
            unitText: 'MONTH',
          },
        },
        numberOfRooms: property.beds,
        numberOfBathroomsTotal: property.baths,
        floorSize: property.sqft
          ? { '@type': 'QuantitativeValue', value: property.sqft, unitCode: 'FTK' }
          : undefined,
        amenityFeature: property.tags?.map(tag => ({
          '@type': 'LocationFeatureSpecification',
          name: tag,
          value: true,
        })),
        additionalProperty: [
          {
            '@type': 'PropertyValue',
            name: 'Distance to ASU Tempe campus',
            value: property.asu_distance ? `${property.asu_distance} miles` : 'Near campus',
          },
          {
            '@type': 'PropertyValue',
            name: 'Listing type',
            value: property.listing_type === 'sublease' ? 'Sublease' :
                   property.listing_type === 'lease_transfer' ? 'Lease Transfer' : 'Standard Rental',
          },
        ],
      }
    : null

  const breadcrumbJsonLd = property ? {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'HomeHive', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Homes Near ASU', item: `${SITE_URL}/homes` },
      { '@type': 'ListItem', position: 3, name: property.name, item: `${SITE_URL}/homes/${slug}` },
    ],
  } : null

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      )}
      {breadcrumbJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
        />
      )}
      <Suspense fallback={<ListingSkeleton />}>
        <PropertyPageClient
          slug={slug}
          initialProperty={property}
          initialFaqs={faqs}
          initialRecommended={recommended}
        />
      </Suspense>
    </>
  )
}
