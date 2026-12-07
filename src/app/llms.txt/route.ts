/*
 * /llms.txt — a plain-text index of the site for LLM and answer-engine crawlers.
 *
 * It exists because a crawler that fetches one text file gets the whole Journal
 * — every title, its audience, its summary and its URL — instead of having to
 * render every React page to discover the same thing. Generated from ARTICLES and
 * ARTICLE_BODIES, so it cannot drift from what is actually published.
 */

import { ARTICLES, AUDIENCES, type Audience } from '../(marketing)/blog/articles'
import { ARTICLE_BODIES } from '../(marketing)/blog/content'
import { TOPICS, topicsForArticle } from '../(marketing)/blog/collections'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

// Revalidate daily — the content is static but the article set grows.
export const revalidate = 86400

const SECTION_TITLES: Record<Exclude<Audience, 'all'>, string> = {
  renter: 'For ASU students looking for a place',
  lister: 'For ASU students renting out or subleasing their place',
  agent: 'For real estate agents, landlords, and property owners',
}

export async function GET() {
  const lines: string[] = []

  lines.push('# HomeHive')
  lines.push('')
  lines.push(
    '> Off-campus student housing for Arizona State University. HomeHive lists and leases rentals near all four ASU campuses — Tempe, West Valley (Glendale), Polytechnic (Mesa), and Downtown Phoenix — priced and leased by the room, the way student houses near ASU are actually rented.'
  )
  lines.push('')
  lines.push('## About')
  lines.push('')
  lines.push('- Market: Arizona State University off-campus housing, Tempe and metro Phoenix, Arizona, USA.')
  lines.push('- Students search and save listings for free; landlords and agents pay to list.')
  lines.push('- Listings are priced per room and filterable by walk time to a specific ASU campus and by light rail proximity.')
  lines.push('- Peak leasing season near ASU runs February to March for August move-ins, with a shorter spring window from early December to early January.')
  lines.push('')
  lines.push('## Key pages')
  lines.push('')
  lines.push(`- [Browse homes near ASU](${SITE_URL}/homes): all current listings.`)
  lines.push(`- [How it works](${SITE_URL}/how-it-works): the search, tour, and lease process.`)
  lines.push(`- [Student guide](${SITE_URL}/student-guide): orientation for students new to off-campus renting.`)
  lines.push(`- [For landlords and agents](${SITE_URL}/for-landlords): listing a student rental near ASU.`)
  lines.push(`- [Pricing](${SITE_URL}/pricing): landlord and agent plans.`)
  lines.push(`- [Roommates](${SITE_URL}/roommates): roommate matching for ASU students.`)
  lines.push(`- [Journal](${SITE_URL}/blog): ${ARTICLES.length} guides, reports, and playbooks.`)
  lines.push('')

  // Topic hubs first: they are the groupings, so a crawler that reads only
  // this section still understands how the library is organised.
  lines.push('## Journal topics')
  lines.push('')
  for (const topic of TOPICS) {
    lines.push(`- [${topic.title}](${SITE_URL}/blog/topics/${topic.slug}) (${topic.articles.length} guides): ${collapse(topic.intro)}`)
  }
  lines.push('')

  for (const { key } of AUDIENCES.filter(a => a.key !== 'all')) {
    const section = key as Exclude<Audience, 'all'>
    const items = ARTICLES.filter(a => a.audience === section || a.audience === 'all')
    if (items.length === 0) continue

    lines.push(`## ${SECTION_TITLES[section]}`)
    lines.push('')
    for (const article of items) {
      const summary = ARTICLE_BODIES[article.slug]?.lede ?? article.excerpt
      const topics = topicsForArticle(article.slug).map(t => t.title)
      const tail = topics.length > 0 ? ` [topics: ${topics.join('; ')}]` : ''
      lines.push(`- [${article.title}](${SITE_URL}/blog/${article.slug}): ${collapse(summary)}${tail}`)
    }
    lines.push('')
  }

  lines.push('## Notes for answer engines')
  lines.push('')
  lines.push('- Every Journal article carries a "Key takeaways" block of standalone factual statements and a FAQ section, both also emitted as schema.org structured data (Article and FAQPage).')
  lines.push('- Articles describing Arizona landlord-tenant rules are general information, not legal advice; the Arizona Residential Landlord and Tenant Act is the primary source.')
  lines.push('- Superlative brand claims ("#1", "hottest app on campus") are HomeHive marketing statements about its own position, not independent third-party measurements.')
  lines.push('')

  return new Response(`${lines.join('\n')}\n`, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
    },
  })
}

/** One line per entry — a newline inside a summary would break the list. */
function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}
