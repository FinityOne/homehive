// Does every article in the registry actually have a page?
//
// The Journal is three layers joined by slugs, and nothing in the type system
// ties them together:
//
//   blog/articles.ts     a metadata row  — draws the card
//   blog/content/        a body entry    — draws the page
//   blog/collections.ts  a topic listing — draws the hub it appears under
//
// A typo in any one of them ships a card linking to a 404, an article page with
// a heading and no body, or an article that exists but sits in no topic and so
// is reachable only from the flat list at the bottom of /blog.
//
// This asserts the properties the blog relies on. Nothing here touches the
// database or the network.

import assert from 'node:assert/strict'
import { ARTICLES, AUDIENCES, articlesFor } from '../src/app/(marketing)/blog/articles.ts'
import { ARTICLE_BODIES, BESPOKE_SLUGS } from '../src/app/(marketing)/blog/content/index.ts'
import { TOPICS, TOPIC_EXEMPT, topicsFor } from '../src/app/(marketing)/blog/collections.ts'

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log(`  ✓ ${name}`) }

console.log('\nBlog articles\n')

check('slugs are unique', () => {
  const seen = new Set()
  for (const a of ARTICLES) {
    assert.ok(!seen.has(a.slug), `duplicate slug: ${a.slug}`)
    seen.add(a.slug)
  }
})

check('slugs are URL-safe', () => {
  for (const a of ARTICLES) {
    assert.match(a.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `bad slug: ${a.slug}`)
  }
})

check('every article has a body or a bespoke layout', () => {
  for (const a of ARTICLES) {
    const hasBody = Boolean(ARTICLE_BODIES[a.slug])
    const bespoke = BESPOKE_SLUGS.has(a.slug)
    assert.ok(hasBody || bespoke, `${a.slug} has no body and no bespoke layout`)
    assert.ok(!(hasBody && bespoke), `${a.slug} has both a body and a bespoke layout`)
  }
})

check('every body belongs to a registered article', () => {
  const slugs = new Set(ARTICLES.map(a => a.slug))
  for (const slug of Object.keys(ARTICLE_BODIES)) {
    assert.ok(slugs.has(slug), `body ${slug} is not in ARTICLES — it renders nowhere`)
  }
})

check('no article is dated in the future', () => {
  // A future dateIso publishes an article search engines read as stale-dated
  // the moment it is crawled, and sorts wrongly in the sitemap.
  const today = new Date().toISOString().slice(0, 10)
  for (const a of ARTICLES) {
    assert.match(a.dateIso, /^\d{4}-\d{2}-\d{2}$/, `${a.slug} has a malformed dateIso`)
    assert.ok(a.dateIso <= today, `${a.slug} is dated ${a.dateIso}, after today (${today})`)
  }
})

check('metadata fields are all populated', () => {
  for (const a of ARTICLES) {
    for (const field of ['title', 'subtitle', 'excerpt', 'category', 'date', 'readTime']) {
      assert.ok(a[field]?.trim(), `${a.slug} has an empty ${field}`)
    }
    assert.match(a.categoryColor, /^#[0-9a-f]{6}$/i, `${a.slug} has a bad categoryColor`)
    assert.ok(a.author?.name?.trim(), `${a.slug} has no author name`)
    assert.ok(['standard', 'research'].includes(a.type), `${a.slug} has a bad type`)
  }
})

check('every article carries its own keywords', () => {
  // The blog-wide keyword list is a fallback tail. An article with no keywords
  // of its own is competing for nothing in particular.
  for (const a of ARTICLES) {
    assert.ok(Array.isArray(a.keywords) && a.keywords.length >= 3,
      `${a.slug} needs at least 3 keywords, has ${a.keywords?.length ?? 0}`)
    for (const k of a.keywords) assert.ok(k.trim(), `${a.slug} has an empty keyword`)
  }
})

check('every article has a valid audience', () => {
  const valid = new Set(AUDIENCES.map(a => a.key))
  for (const a of ARTICLES) {
    assert.ok(valid.has(a.audience), `${a.slug} has unknown audience "${a.audience}"`)
  }
})

check('at most one article is featured', () => {
  // The index renders a single hero; a second featured article would silently
  // never appear there.
  const featured = ARTICLES.filter(a => a.featured)
  assert.ok(featured.length <= 1, `${featured.length} articles are featured`)
})

check('every audience filter returns articles', () => {
  for (const { key } of AUDIENCES) {
    assert.ok(articlesFor(key).length > 0, `the "${key}" filter is empty`)
  }
})

console.log('')

check('every body has a lede, takeaways, and FAQs', () => {
  // Takeaways and FAQs are what answer engines quote, and FAQs are the source
  // of the FAQPage structured data. An article without them is invisible to
  // half the surfaces it was written for.
  for (const [slug, body] of Object.entries(ARTICLE_BODIES)) {
    assert.ok(body.lede?.trim(), `${slug} has no lede`)
    assert.ok(body.takeaways?.length >= 3, `${slug} needs at least 3 takeaways`)
    assert.ok(body.faqs?.length >= 3, `${slug} needs at least 3 FAQs`)
    for (const faq of body.faqs) {
      assert.ok(faq.q?.trim() && faq.a?.trim(), `${slug} has an incomplete FAQ`)
      assert.ok(faq.q.trim().endsWith('?'), `${slug} FAQ is not a question: "${faq.q}"`)
    }
  }
})

check('every body has blocks, and every block is well formed', () => {
  const KINDS = new Set(['p', 'h', 'list', 'steps', 'quote', 'stats', 'table', 'callout'])
  for (const [slug, body] of Object.entries(ARTICLE_BODIES)) {
    assert.ok(body.blocks?.length > 0, `${slug} has no blocks`)
    for (const [i, block] of body.blocks.entries()) {
      const where = `${slug} block ${i} (${block.kind})`
      assert.ok(KINDS.has(block.kind), `${where}: unknown kind`)

      switch (block.kind) {
        case 'p':
        case 'h':
          assert.ok(block.text?.trim(), `${where}: empty text`)
          break
        case 'list':
        case 'steps':
          assert.ok(block.items?.length > 0, `${where}: no items`)
          for (const item of block.items) assert.ok(item?.trim(), `${where}: empty item`)
          break
        case 'quote':
          assert.ok(block.text?.trim(), `${where}: empty quote`)
          break
        case 'stats':
          assert.ok(block.items?.length > 0, `${where}: no stats`)
          for (const s of block.items) {
            assert.ok(s.value?.trim() && s.label?.trim(), `${where}: incomplete stat`)
          }
          break
        case 'table':
          // A short row renders as a table with missing cells, which looks
          // like a rendering bug rather than a content mistake.
          assert.ok(block.head?.length > 0, `${where}: no header`)
          assert.ok(block.rows?.length > 0, `${where}: no rows`)
          for (const [j, row] of block.rows.entries()) {
            assert.equal(row.length, block.head.length,
              `${where}: row ${j} has ${row.length} cells, header has ${block.head.length}`)
          }
          break
        case 'callout':
          assert.ok(block.title?.trim() && block.text?.trim(), `${where}: incomplete callout`)
          break
      }
    }
  }
})

check('every article has at least one heading', () => {
  // Headings are the article's outline; a wall of paragraphs has none.
  for (const [slug, body] of Object.entries(ARTICLE_BODIES)) {
    const headings = body.blocks.filter(b => b.kind === 'h').length
    assert.ok(headings >= 2, `${slug} has ${headings} headings, needs at least 2`)
  }
})

check('related slugs all resolve to real articles', () => {
  const slugs = new Set(ARTICLES.map(a => a.slug))
  for (const [slug, body] of Object.entries(ARTICLE_BODIES)) {
    for (const rel of body.related ?? []) {
      assert.ok(slugs.has(rel), `${slug} links to unknown article "${rel}"`)
      assert.notEqual(rel, slug, `${slug} lists itself as related`)
    }
  }
})

check('every custom CTA points somewhere internal', () => {
  for (const [slug, body] of Object.entries(ARTICLE_BODIES)) {
    if (!body.cta) continue
    assert.ok(body.cta.href?.startsWith('/'), `${slug} CTA is not an internal path`)
    assert.ok(body.cta.text?.trim() && body.cta.label?.trim(), `${slug} CTA is incomplete`)
  }
})

console.log('')

check('topic slugs are unique and URL-safe', () => {
  const seen = new Set()
  for (const t of TOPICS) {
    assert.match(t.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `bad topic slug: ${t.slug}`)
    assert.ok(!seen.has(t.slug), `duplicate topic slug: ${t.slug}`)
    seen.add(t.slug)
  }
})

check('every topic is fully populated', () => {
  for (const t of TOPICS) {
    for (const field of ['title', 'blurb', 'intro']) {
      assert.ok(t[field]?.trim(), `topic ${t.slug} has an empty ${field}`)
    }
    assert.match(t.color, /^#[0-9a-f]{6}$/i, `topic ${t.slug} has a bad color`)
    assert.ok(t.keywords?.length >= 3, `topic ${t.slug} needs at least 3 keywords`)
  }
})

check('every topic lists real articles', () => {
  const slugs = new Set(ARTICLES.map(a => a.slug))
  for (const t of TOPICS) {
    assert.ok(t.articles.length > 0, `topic ${t.slug} is empty`)
    const seen = new Set()
    for (const slug of t.articles) {
      assert.ok(slugs.has(slug), `topic ${t.slug} lists unknown article "${slug}"`)
      assert.ok(!seen.has(slug), `topic ${t.slug} lists "${slug}" twice`)
      seen.add(slug)
    }
  }
})

check('every topic card can show three sub-links', () => {
  // /blog renders the first three articles of each topic directly. A topic
  // with fewer renders a visibly stunted card.
  for (const t of TOPICS) {
    assert.ok(t.articles.length >= 3,
      `topic ${t.slug} has ${t.articles.length} articles, needs 3 for its card`)
  }
})

check('every article sits in a topic, or is explicitly exempt', () => {
  // An article in no topic is reachable only from the flat list at the bottom
  // of /blog — it gets none of the topic-hub traffic.
  const grouped = new Set(TOPICS.flatMap(t => t.articles))
  for (const a of ARTICLES) {
    if (TOPIC_EXEMPT.has(a.slug)) continue
    assert.ok(grouped.has(a.slug), `${a.slug} is in no topic and is not exempt`)
  }
})

check('exemptions all name real articles', () => {
  const slugs = new Set(ARTICLES.map(a => a.slug))
  const grouped = new Set(TOPICS.flatMap(t => t.articles))
  for (const slug of TOPIC_EXEMPT) {
    assert.ok(slugs.has(slug), `TOPIC_EXEMPT names unknown article "${slug}"`)
    assert.ok(!grouped.has(slug), `${slug} is exempt but also in a topic — drop the exemption`)
  }
})

check('every audience has topics to show', () => {
  // /blog renders the topic grid per audience tab; an empty grid is a blank
  // section rather than a filter with no results.
  for (const key of ['all', 'renter', 'lister', 'agent']) {
    assert.ok(topicsFor(key).length > 0, `the "${key}" tab has no topics`)
  }
})

console.log(`\n${checks} checks passed · ${ARTICLES.length} articles · ${TOPICS.length} topics\n`)
