import type { MetadataRoute } from 'next'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

/*
 * Answer-engine and LLM crawlers, named explicitly.
 *
 * The wildcard rule below already allows them, but these agents are the ones
 * most often blocked by default at the CDN or by a copied robots.txt, and an
 * explicit allow is the signal that the Journal is meant to be read and cited.
 * The private-area disallow list is repeated for them deliberately: a named
 * group does not inherit the wildcard group's rules.
 */
const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
  'CCBot',
  'cohere-ai',
  'meta-externalagent',
]

const PRIVATE_AREAS = [
  '/admin',
  '/api/',
  '/dashboard',
  '/landlord',
  '/profile',
  '/login',
  '/signup',
  '/pre-screen',
  '/claim',
  '/book-tour',
  '/reserve',
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: 'facebookexternalhit',
        allow: '/',
      },
      {
        userAgent: AI_CRAWLERS,
        allow: ['/', '/llms.txt'],
        disallow: PRIVATE_AREAS,
      },
      {
        userAgent: '*',
        allow: '/',
        disallow: PRIVATE_AREAS,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}
