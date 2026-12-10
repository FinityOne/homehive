import type { MetadataRoute } from 'next'
import { createClient } from '@supabase/supabase-js'
import { ARTICLES } from './(marketing)/blog/articles'
import { TOPICS } from './(marketing)/blog/collections'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

// Featured listings get elevated priority — these are the two we want in sitelinks
const FEATURED_SLUGS = new Set(['palace-jacuzzi', 'delrio-house'])

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    // Primary conversion page — students browse listings here
    {
      url: `${SITE_URL}/homes`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.95,
    },
    // Key editorial pages — core for sitelinks
    {
      url: `${SITE_URL}/how-it-works`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${SITE_URL}/student-guide`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${SITE_URL}/for-landlords`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.80,
    },
    {
      url: `${SITE_URL}/pricing`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.75,
    },
    {
      // The full free-versus-plan breakdown. Ranked with pricing rather than
      // below it: "what is free" is the question a landlord searches first.
      url: `${SITE_URL}/features`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.78,
    },
    {
      url: `${SITE_URL}/blog`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.75,
    },
    {
      url: `${SITE_URL}/roommates`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.65,
    },
    {
      url: `${SITE_URL}/contact`,
      lastModified: now,
      changeFrequency: 'yearly',
      priority: 0.40,
    },
  ]

  // Blog articles
  const blogRoutes: MetadataRoute.Sitemap = ARTICLES.map(article => ({
    url: `${SITE_URL}/blog/${article.slug}`,
    lastModified: new Date(article.dateIso),
    changeFrequency: 'monthly' as const,
    priority: article.featured ? 0.80 : 0.65,
  }))

  // Topic hubs — these group the articles by the question a student arrived
  // with, so they outrank individual articles as landing pages and are
  // prioritised above them here.
  const topicRoutes: MetadataRoute.Sitemap = TOPICS.map(topic => ({
    url: `${SITE_URL}/blog/topics/${topic.slug}`,
    lastModified: now,
    changeFrequency: 'weekly' as const,
    priority: 0.70,
  }))

  // Active property listings — featured ones get priority 0.95 to signal importance
  let propertyRoutes: MetadataRoute.Sitemap = []
  try {
    const { data } = await supabase
      .from('properties')
      .select('slug, created_at')
      .eq('is_active', true)
      .eq('is_test', false)
      // The sitemap is a promotional surface: only Live listings whose landlord
      // left marketing on get submitted to search engines — and only while
      // that landlord is paying, or we would be indexing a 404.
      .eq('listing_status', 'active')
      .eq('marketing_enabled', true)
      .order('created_at', { ascending: false })

    if (data) {
      propertyRoutes = data.map(p => ({
        url: `${SITE_URL}/homes/${p.slug}`,
        lastModified: new Date(p.created_at),
        changeFrequency: FEATURED_SLUGS.has(p.slug) ? ('daily' as const) : ('weekly' as const),
        priority: FEATURED_SLUGS.has(p.slug) ? 0.95 : 0.80,
      }))
    }
  } catch {
    // Gracefully skip if DB unavailable at build time
  }

  return [...staticRoutes, ...topicRoutes, ...blogRoutes, ...propertyRoutes]
}
