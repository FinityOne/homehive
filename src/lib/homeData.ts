// Server-side data for the public home + browse pages. Uses a plain anonymous
// client (no cookies/session) so the marketing pages can be statically rendered
// / ISR-cached instead of doing a per-request authed round-trip. Public listing
// rows are readable by anon under RLS, exactly like the client path.
import { cache } from 'react'
import { createClient } from '@supabase/supabase-js'
import {
  PROPERTY_CARD_SELECT,
  PROPERTY_SELECT,
  PUBLIC_STATUS_FILTER,
  mapProperty,
  mapPropertyCard,
  type Property,
} from './properties'
import type { PropertyFaq } from './faqs'

export type ListingFaq = PropertyFaq

/** The shape the recommendation query selects, before it is flattened. */
type RecommendedRow = Omit<RecommendedListing, 'cover' | 'rental_mode'> & {
  rental_mode: string | null
  property_images: { url: string; position: number }[] | null
}

export type RecommendedListing = {
  slug: string; name: string; address: string; price: number; beds: number; baths: number
  available: number; total_rooms: number; asu_distance: number; is_featured: boolean
  asu_score: number; rental_mode: string; cover: string | null
}

/**
 * Shared anonymous, session-less client for the public marketing pages.
 * Exported so the home page can read its hero figures through the same client
 * instead of standing up a second one per request.
 */
export const publicDb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

const supabase = publicDb

/**
 * Card feed for the public pages.
 * `marketingOnly` (homepage) drops listings whose landlord turned promotion off
 * and anything not currently Live; the browse page passes nothing and also gets
 * Rented-with-waitlist listings.
 */
export async function getHomeCardsServer(opts: { marketingOnly?: boolean } = {}): Promise<Property[]> {
  let query = supabase
    .from('properties')
    .select(PROPERTY_CARD_SELECT)
    .eq('is_active', true)
    .eq('admin_status', 'active')
    .eq('is_test', false)
    // Unpaid landlords' listings stay off the public feed — see
    // PUBLIC_STATUS_FILTER in properties.ts for why this is a column.
    .is('archived_at', null)
    .or(PUBLIC_STATUS_FILTER)

  if (opts.marketingOnly) {
    query = query.eq('marketing_enabled', true).eq('listing_status', 'active')
  }

  const { data, error } = await query.order('created_at', { ascending: true })

  if (error || !data) {
    console.error('getHomeCardsServer error:', error)
    return []
  }
  return data.map(mapPropertyCard)
}

// ── Single listing, read on the server ───────────────────────────────────────
// The listing page used to be rendered entirely in the browser: the server read
// the row twice (once for `generateMetadata`, once for the JSON-LD) and then
// threw it away, and the client component asked Supabase for the *same row* a
// third time after the bundle had downloaded and hydrated. Nothing was on
// screen until that third round trip came back, which is what made opening a
// listing from the map feel like a cold page load — because it was one.
//
// These readers run through `publicDb` (anonymous, session-less) so the route
// can be ISR-cached instead of re-queried per visitor, and are wrapped in
// React's `cache()` so `generateMetadata` and the page body share one query.

/** Everything the listing page renders above the fold. */
export const getListingBySlug = cache(async (slug: string): Promise<Property | null> => {
  const { data, error } = await publicDb
    .from('properties')
    .select(PROPERTY_SELECT)
    .eq('slug', slug)
    .eq('is_active', true)
    .eq('is_test', false)
    .or(PUBLIC_STATUS_FILTER)
    .maybeSingle()

  if (error || !data) return null
  return mapProperty(data)
})

/** The published FAQ for a listing — answered entries only, in author order. */
export const getListingFaqs = cache(async (propertyId: string): Promise<ListingFaq[]> => {
  const { data, error } = await publicDb
    .from('property_faqs')
    .select('id, property_id, question, answer, category, position')
    .eq('property_id', propertyId)
    .order('position', { ascending: true })

  if (error || !data) return []
  return (data as ListingFaq[]).filter(f => f.answer?.trim())
})

/** The "you might also like" rail. Three featured listings, never this one. */
export const getRecommendedListings = cache(async (excludeSlug: string): Promise<RecommendedListing[]> => {
  const { data, error } = await publicDb
    .from('properties')
    .select('slug, name, address, price, beds, baths, available, total_rooms, asu_distance, is_featured, asu_score, rental_mode, property_images(url, position)')
    .eq('is_active', true)
    .eq('admin_status', 'active')
    .eq('is_test', false)
    .eq('is_featured', true)
    .neq('slug', excludeSlug)
    .order('asu_score', { ascending: false })
    .limit(3)

  if (error || !data) return []
  return (data as unknown as RecommendedRow[]).map(p => ({
    slug: p.slug, name: p.name, address: p.address, price: p.price,
    beds: p.beds, baths: p.baths, available: p.available, total_rooms: p.total_rooms,
    asu_distance: p.asu_distance, is_featured: p.is_featured, asu_score: p.asu_score,
    rental_mode: p.rental_mode ?? 'whole_home',
    cover: [...(p.property_images ?? [])].sort((a, b) => a.position - b.position)[0]?.url ?? null,
  }))
})

/** Slugs worth prerendering at build time. Empty on any failure, never throws. */
export async function getListingSlugs(): Promise<string[]> {
  try {
    const { data, error } = await publicDb
      .from('properties')
      .select('slug')
      .eq('is_active', true)
      .eq('admin_status', 'active')
      .eq('is_test', false)
      .is('archived_at', null)
      .or(PUBLIC_STATUS_FILTER)
    if (error || !data) return []
    return (data as { slug: string | null }[]).map(r => r.slug).filter((s): s is string => !!s)
  } catch {
    // A build must not fail because the database was unreachable for a
    // nice-to-have warm cache; these routes fall back to on-demand ISR.
    return []
  }
}
