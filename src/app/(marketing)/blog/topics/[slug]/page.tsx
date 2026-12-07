import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TOPICS, topicBySlug, topicArticles } from '../../collections'
import { ARTICLE_BODIES } from '../../content'
import '@/styles/brand-tokens.css'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

export async function generateStaticParams() {
  return TOPICS.map(t => ({ slug: t.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const topic = topicBySlug(slug)
  if (!topic) return {}

  const url = `${SITE_URL}/blog/topics/${slug}`
  const count = topicArticles(topic).length

  return {
    title: `${topic.title} — ASU Housing Guides | HomeHive`,
    description: topic.intro,
    keywords: [
      ...topic.keywords,
      'ASU off campus housing',
      'student housing Tempe AZ',
    ],
    openGraph: {
      title: `${topic.title} — ${count} ASU housing guides`,
      description: topic.intro,
      url,
      siteName: 'HomeHive',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${topic.title} — ASU housing guides`,
      description: topic.blurb,
    },
    alternates: { canonical: url },
  }
}

export default async function TopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const topic = topicBySlug(slug)
  if (!topic) notFound()

  const articles = topicArticles(topic)
  const others = TOPICS.filter(t => t.slug !== topic.slug)

  // An ItemList of the topic's articles is what makes the hub useful to a
  // crawler: the grouping itself becomes machine-readable, not just a page of
  // links.
  const listJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: topic.title,
    description: topic.intro,
    url: `${SITE_URL}/blog/topics/${topic.slug}`,
    isPartOf: { '@type': 'Blog', name: 'HomeHive Journal', url: `${SITE_URL}/blog` },
    publisher: { '@type': 'Organization', name: 'HomeHive', url: SITE_URL },
    about: [
      { '@type': 'Thing', name: topic.title },
      { '@type': 'CollegeOrUniversity', name: 'Arizona State University' },
    ],
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: articles.length,
      itemListElement: articles.map((a, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${SITE_URL}/blog/${a.slug}`,
        name: a.title,
      })),
    },
  }

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Journal', item: `${SITE_URL}/blog` },
      { '@type': 'ListItem', position: 3, name: topic.title, item: `${SITE_URL}/blog/topics/${topic.slug}` },
    ],
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(listJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        .th-hero { background: var(--hh-bg); border-bottom: 1px solid var(--hh-border-faint); padding: 44px 24px 40px; }
        .th-hero-inner { max-width: 820px; margin: 0 auto; }
        .th-crumbs { font-size: 12px; color: var(--hh-text-muted); font-family: var(--hh-font-ui); margin-bottom: 20px; display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
        .th-crumbs a { color: var(--hh-text-muted); text-decoration: none; }
        .th-crumbs a:hover { color: var(--hh-hive-800); }
        .th-rule { width: 40px; height: 3px; border-radius: 2px; margin-bottom: 18px; }
        .th-title { font-family: var(--hh-font-display); font-size: clamp(30px, 4.4vw, 44px); font-weight: 400; color: var(--hh-text); letter-spacing: -0.9px; line-height: 1.12; margin-bottom: 14px; }
        .th-intro { font-size: 16.5px; line-height: 1.7; color: var(--hh-text-2); font-family: var(--hh-font-ui); max-width: 660px; }
        .th-count { font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; font-family: var(--hh-font-ui); margin-top: 20px; display: inline-block; padding: 5px 12px; border-radius: 999px; }

        .th-body { max-width: 820px; margin: 0 auto; padding: 44px 24px 80px; font-family: var(--hh-font-ui); }

        /* Numbered reading list — the order is the recommended path */
        .th-list { display: flex; flex-direction: column; gap: 2px; }
        .th-item { display: grid; grid-template-columns: 44px 1fr; gap: 4px; padding: 20px 18px; border-radius: 12px; text-decoration: none; color: inherit; border: 1px solid transparent; }
        .th-item:hover { background: #fff; border-color: var(--hh-border-faint); }
        .th-num { font-family: var(--hh-font-display); font-size: 20px; font-weight: 400; color: var(--hh-text-placeholder); line-height: 1.5; }
        .th-item-main { min-width: 0; }
        .th-item-title { font-family: var(--hh-font-display); font-size: 19px; font-weight: 600; color: var(--hh-text); line-height: 1.35; letter-spacing: -0.2px; margin-bottom: 7px; }
        .th-item:hover .th-item-title { color: var(--hh-hive-800); }
        .th-item-sum { font-size: 14px; line-height: 1.65; color: var(--hh-text-muted); margin-bottom: 10px; }
        .th-item-meta { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
        .th-item-cat { font-size: 9.5px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 2px 8px; border-radius: 4px; }
        .th-item-read { font-size: 11.5px; color: var(--hh-text-placeholder); }

        /* Other topics */
        .th-more { border-top: 1px solid var(--hh-border-faint); margin-top: 48px; padding-top: 32px; }
        .th-more-label { font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 18px; }
        .th-more-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .th-chip { display: flex; align-items: center; gap: 11px; padding: 14px 16px; border: 1px solid var(--hh-border-faint); border-radius: 10px; background: #fff; text-decoration: none; }
        .th-chip:hover { border-color: var(--hh-hive-800); }
        .th-chip-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
        .th-chip-text { min-width: 0; }
        .th-chip-title { font-size: 13.5px; font-weight: 600; color: var(--hh-text); line-height: 1.3; }
        .th-chip-count { font-size: 11.5px; color: var(--hh-text-muted); margin-top: 2px; }

        .th-cta { margin-top: 40px; background: var(--hh-surface-dark); border-radius: 14px; padding: 28px 30px; display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
        .th-cta-title { font-family: var(--hh-font-display); font-size: 20px; font-weight: 500; color: #fff; margin-bottom: 5px; }
        .th-cta-sub { font-size: 13.5px; color: rgba(255,255,255,0.65); }
        .th-cta-btn { background: var(--hh-accent); color: var(--hh-ink-900); padding: 12px 22px; border-radius: 8px; text-decoration: none; font-size: 13.5px; font-weight: 600; white-space: nowrap; }

        @media (max-width: 600px) {
          .th-more-grid { grid-template-columns: 1fr; }
          .th-item { grid-template-columns: 30px 1fr; padding: 18px 12px; }
        }
      `}</style>

      <div className="th-hero">
        <div className="th-hero-inner">
          <nav className="th-crumbs" aria-label="Breadcrumb">
            <Link href="/blog">Journal</Link>
            <span aria-hidden="true">›</span>
            <span>{topic.title}</span>
          </nav>
          <div className="th-rule" style={{ background: topic.color }} />
          <h1 className="th-title">{topic.title}</h1>
          <p className="th-intro">{topic.intro}</p>
          <span className="th-count" style={{ background: `${topic.color}15`, color: topic.color }}>
            {articles.length} guide{articles.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      <div className="th-body">
        <div className="th-list">
          {articles.map((article, i) => {
            const summary = ARTICLE_BODIES[article.slug]?.lede ?? article.excerpt
            return (
              <Link key={article.slug} href={`/blog/${article.slug}`} className="th-item">
                <span className="th-num">{String(i + 1).padStart(2, '0')}</span>
                <span className="th-item-main">
                  <span className="th-item-title">{article.title}</span>
                  <span className="th-item-sum">
                    {summary.length > 180 ? `${summary.slice(0, 180).trimEnd()}…` : summary}
                  </span>
                  <span className="th-item-meta">
                    <span
                      className="th-item-cat"
                      style={{ background: `${article.categoryColor}15`, color: article.categoryColor }}
                    >
                      {article.category}
                    </span>
                    <span className="th-item-read">{article.readTime}</span>
                  </span>
                </span>
              </Link>
            )
          })}
        </div>

        <div className="th-more">
          <div className="th-more-label">Other topics</div>
          <div className="th-more-grid">
            {others.map(t => (
              <Link key={t.slug} href={`/blog/topics/${t.slug}`} className="th-chip">
                <span className="th-chip-dot" style={{ background: t.color }} />
                <span className="th-chip-text">
                  <span className="th-chip-title">{t.title}</span>
                  <span className="th-chip-count">{t.articles.length} guides</span>
                </span>
              </Link>
            ))}
          </div>
        </div>

        <div className="th-cta">
          <div>
            <div className="th-cta-title">
              {topic.audience === 'agent' ? 'List a student rental near ASU' : 'Ready to find your place?'}
            </div>
            <div className="th-cta-sub">
              {topic.audience === 'agent'
                ? 'Reach ASU students where they are already searching.'
                : 'Browse verified listings near every ASU campus.'}
            </div>
          </div>
          <Link href={topic.audience === 'agent' ? '/for-landlords' : '/homes'} className="th-cta-btn">
            {topic.audience === 'agent' ? 'See how listing works →' : 'Browse homes →'}
          </Link>
        </div>
      </div>
    </>
  )
}
