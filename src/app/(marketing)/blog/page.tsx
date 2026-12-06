import Link from 'next/link'
import { ARTICLES, AUDIENCES, articlesFor, type Audience } from './articles'
import { ARTICLE_BODIES } from './content'
import '@/styles/brand-tokens.css'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

/*
 * ItemList rather than only CollectionPage: an explicit, ordered list of every
 * article with its own URL is what lets a crawler enumerate the Journal from
 * one fetch instead of discovering articles link by link.
 */
const collectionSchema = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: 'HomeHive Journal — ASU Off-Campus Housing Guides & Research',
  description:
    'Guides, research reports, and housing insights for Arizona State University students and the landlords and agents who list near ASU. Covering neighborhoods, leases, subleases, subletting, pricing, and life in Tempe.',
  url: `${SITE_URL}/blog`,
  publisher: { '@type': 'Organization', name: 'HomeHive', url: SITE_URL },
  about: [
    { '@type': 'Thing', name: 'ASU off-campus housing' },
    { '@type': 'Thing', name: 'Student housing Tempe Arizona' },
    { '@type': 'CollegeOrUniversity', name: 'Arizona State University' },
  ],
  mainEntity: {
    '@type': 'ItemList',
    numberOfItems: ARTICLES.length,
    itemListElement: ARTICLES.map((a, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `${SITE_URL}/blog/${a.slug}`,
      name: a.title,
    })),
  },
  hasPart: ARTICLES.map(a => ({
    '@type': 'Article',
    headline: a.title,
    description: a.excerpt,
    keywords: a.keywords.join(', '),
    url: `${SITE_URL}/blog/${a.slug}`,
    datePublished: a.dateIso,
    author: { '@type': 'Person', name: a.author.name },
  })),
}

const breadcrumbSchema = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Journal', item: `${SITE_URL}/blog` },
  ],
}

export const metadata = {
  title: 'HomeHive Journal — ASU Off-Campus Housing Guides, Subleasing & Market Reports',
  description:
    'The complete library of ASU off-campus housing guides: finding a place near Tempe, West Valley, Polytechnic and Downtown Phoenix, subleasing your room, and listing student rentals as an agent or landlord.',
  keywords: [
    'ASU housing blog',
    'off campus housing guide ASU',
    'student housing tips Tempe',
    'ASU sublease guide',
    'Tempe neighborhoods students',
    'Arizona State University housing research',
    'list student rental ASU',
    'ASU student rental market report',
  ],
  openGraph: {
    title: 'HomeHive Journal — ASU Off-Campus Housing Guides & Research',
    description: 'Guides, research, and playbooks for ASU students, landlords, and agents in Tempe.',
    url: `${SITE_URL}/blog`,
    siteName: 'HomeHive',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HomeHive Journal — ASU Off-Campus Housing Guides',
    description: 'Guides and research for ASU students navigating off-campus housing in Tempe.',
  },
  alternates: { canonical: `${SITE_URL}/blog` },
}

const VALID: Audience[] = ['all', 'renter', 'lister', 'agent']

export default async function BlogPage({
  searchParams,
}: {
  searchParams: Promise<{ for?: string }>
}) {
  const { for: forParam } = await searchParams
  const audience: Audience = VALID.includes(forParam as Audience)
    ? (forParam as Audience)
    : 'all'

  const selected = AUDIENCES.find(a => a.key === audience)!
  const visible = articlesFor(audience)

  // The featured research piece only heads the page on the unfiltered view;
  // inside a filter it would push the filtered set below the fold.
  const featured = audience === 'all' ? ARTICLES.find(a => a.featured) : undefined
  const rest = visible.filter(a => a.slug !== featured?.slug)
  const everyone = rest.filter(a => a.audience === 'all')

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        .blog-hero { background: var(--hh-bg); border-bottom: 1px solid var(--hh-border-faint); padding: 56px 24px 40px; text-align: center; }
        .blog-hero-label { font-size: 11px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 14px; font-family: var(--hh-font-ui); }
        .blog-hero-title { font-family: var(--hh-font-display); font-size: clamp(36px, 5vw, 52px); font-weight: 300; color: var(--hh-text); letter-spacing: -1px; margin-bottom: 14px; line-height: 1.1; }
        .blog-hero-sub { font-size: 16px; color: var(--hh-text-muted); font-family: var(--hh-font-ui); max-width: 520px; margin: 0 auto; line-height: 1.6; }

        /* Audience filter — plain links so the filtered views are crawlable */
        .blog-tabs { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; margin-top: 28px; font-family: var(--hh-font-ui); }
        .blog-tab { font-size: 13px; font-weight: 500; padding: 8px 16px; border-radius: 999px; text-decoration: none; border: 1px solid var(--hh-border-faint); color: var(--hh-text-muted); background: #fff; }
        .blog-tab:hover { border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
        .blog-tab[aria-current="page"] { background: var(--hh-hive-800); border-color: var(--hh-hive-800); color: #fff; }
        .blog-tab-count { opacity: 0.6; margin-left: 5px; }

        .blog-body { max-width: 1060px; margin: 0 auto; padding: 40px 24px 96px; font-family: var(--hh-font-ui); }

        .blog-featured { display: grid; grid-template-columns: 1fr 1fr; gap: 0; background: #3A0A1A; border-radius: 16px; overflow: hidden; margin-bottom: 48px; text-decoration: none; color: inherit; transition: transform 0.2s, box-shadow 0.2s; }
        .blog-featured:hover { transform: translateY(-2px); box-shadow: 0 16px 48px rgba(31,21,23,0.18); }
        .blog-featured-graphic { background: linear-gradient(135deg, #2B0712 0%, #3A0A1A 40%, var(--hh-hive-800) 100%); display: flex; align-items: center; justify-content: center; padding: 40px; min-height: 280px; position: relative; overflow: hidden; }
        .blog-feat-bg-num { position: absolute; font-family: var(--hh-font-display); font-size: 160px; font-weight: 600; color: rgba(255,255,255,0.04); bottom: -20px; right: -10px; line-height: 1; user-select: none; }
        .blog-feat-badge { background: var(--hh-accent); color: var(--hh-ink-900); font-size: 10px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; padding: 4px 10px; border-radius: 4px; display: inline-block; margin-bottom: 16px; font-family: var(--hh-font-ui); }
        .blog-feat-stat { font-family: var(--hh-font-display); font-size: 64px; font-weight: 300; color: #fff; letter-spacing: -2px; line-height: 1; }
        .blog-feat-stat-label { font-size: 12px; color: rgba(255,255,255,0.55); font-family: var(--hh-font-ui); margin-top: 6px; }
        .blog-featured-body { padding: 36px; display: flex; flex-direction: column; justify-content: center; }
        .blog-cat-pill { display: inline-flex; align-items: center; gap: 5px; font-size: 10px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 3px 10px; border-radius: 4px; margin-bottom: 14px; font-family: var(--hh-font-ui); }
        .blog-feat-title { font-family: var(--hh-font-display); font-size: 22px; font-weight: 600; color: #fff; line-height: 1.25; margin-bottom: 12px; letter-spacing: -0.3px; }
        .blog-feat-excerpt { font-size: 13px; color: rgba(255,255,255,0.65); line-height: 1.65; margin-bottom: 20px; }
        .blog-feat-meta { display: flex; align-items: center; gap: 10px; }
        .blog-feat-author { font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.8); }
        .blog-feat-dot { width: 3px; height: 3px; border-radius: 50%; background: rgba(255,255,255,0.3); }
        .blog-feat-read { font-size: 12px; color: rgba(255,255,255,0.4); }
        .blog-feat-cta { margin-top: 20px; display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--hh-accent); }

        .blog-section-label { font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: var(--hh-text-muted); margin: 0 0 18px; }
        .blog-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
        .blog-card { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 14px; overflow: hidden; text-decoration: none; color: inherit; display: flex; flex-direction: column; transition: transform 0.15s, box-shadow 0.15s; }
        .blog-card:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(0,0,0,0.07); }
        .blog-card-body { padding: 20px; flex: 1; display: flex; flex-direction: column; }
        .blog-card-cat { font-size: 10px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 2px 8px; border-radius: 4px; display: inline-block; margin-bottom: 10px; font-family: var(--hh-font-ui); align-self: flex-start; }
        .blog-card-title { font-family: var(--hh-font-display); font-size: 17px; font-weight: 600; color: var(--hh-text); line-height: 1.3; margin-bottom: 9px; letter-spacing: -0.2px; }
        .blog-card-excerpt { font-size: 13px; color: var(--hh-text-muted); line-height: 1.6; flex: 1; margin-bottom: 14px; }
        .blog-card-footer { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--hh-border-faint); padding-top: 12px; }
        .blog-card-date, .blog-card-read { font-size: 11px; color: var(--hh-text-muted); }

        .blog-group { margin-bottom: 44px; }
        .blog-group-head { font-family: var(--hh-font-display); font-size: 24px; font-weight: 400; color: var(--hh-text); letter-spacing: -0.4px; margin-bottom: 6px; }
        .blog-group-sub { font-size: 14px; color: var(--hh-text-muted); line-height: 1.6; margin-bottom: 20px; max-width: 620px; }

        @media (max-width: 860px) {
          .blog-featured { grid-template-columns: 1fr; }
          .blog-featured-graphic { min-height: 180px; }
          .blog-grid { grid-template-columns: 1fr 1fr; }
        }
        @media (max-width: 540px) {
          .blog-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="blog-hero">
        <div className="blog-hero-label">HomeHive Journal</div>
        <h1 className="blog-hero-title">Housing insights<br />for Sun Devils</h1>
        <p className="blog-hero-sub">{selected.blurb}</p>

        <nav className="blog-tabs" aria-label="Filter articles by audience">
          {AUDIENCES.map(a => (
            <Link
              key={a.key}
              href={a.key === 'all' ? '/blog' : `/blog?for=${a.key}`}
              className="blog-tab"
              aria-current={a.key === audience ? 'page' : undefined}
            >
              {a.label}
              <span className="blog-tab-count">{articlesFor(a.key).length}</span>
            </Link>
          ))}
        </nav>
      </div>

      <div className="blog-body">
        {featured && (
          <Link href={`/blog/${featured.slug}`} className="blog-featured">
            <div className="blog-featured-graphic">
              <div style={{ position: 'relative', zIndex: 1 }}>
                <div className="blog-feat-badge">Research Report · {featured.date}</div>
                <div className="blog-feat-stat">#1</div>
                <div className="blog-feat-stat-label">Rated platform for ASU off-campus housing</div>
              </div>
              <span className="blog-feat-bg-num">01</span>
            </div>
            <div className="blog-featured-body">
              <span className="blog-cat-pill" style={{ background: 'rgba(255,198,39,0.12)', color: 'var(--hh-accent)' }}>
                {featured.category}
              </span>
              <div className="blog-feat-title">{featured.title}</div>
              <div className="blog-feat-excerpt">{featured.excerpt}</div>
              <div className="blog-feat-meta">
                <span className="blog-feat-author">{featured.author.name}</span>
                <span className="blog-feat-dot" />
                <span className="blog-feat-read">{featured.readTime}</span>
              </div>
              <div className="blog-feat-cta">
                Read the full report
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2 7h10M7 2l5 5-5 5" stroke="#FFC627" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          </Link>
        )}

        {audience === 'all' ? (
          // Unfiltered: group by audience so the three readerships are each
          // reachable without using the filter at all.
          //
          // Articles tagged `all` get their own lead group rather than being
          // repeated in each of the three. The filtered views still include
          // them everywhere (that is what `all` means), but one page should
          // not render the same card three times.
          <>
            {everyone.length > 0 && (
              <section className="blog-group">
                <h2 className="blog-group-head">Start here</h2>
                <p className="blog-group-sub">Worth reading whichever side of the lease you are on.</p>
                <div className="blog-grid">
                  {everyone.map(article => <Card key={article.slug} article={article} />)}
                </div>
              </section>
            )}
            {AUDIENCES.filter(a => a.key !== 'all').map(group => {
              const items = rest.filter(a => a.audience === group.key)
              if (items.length === 0) return null
              return (
                <section key={group.key} className="blog-group">
                  <h2 className="blog-group-head">{group.label}</h2>
                  <p className="blog-group-sub">{group.blurb}</p>
                  <div className="blog-grid">
                    {items.map(article => <Card key={article.slug} article={article} />)}
                  </div>
                </section>
              )
            })}
          </>
        ) : (
          <>
            <div className="blog-section-label">
              {rest.length} article{rest.length === 1 ? '' : 's'}
            </div>
            <div className="blog-grid">
              {rest.map(article => <Card key={article.slug} article={article} />)}
            </div>
          </>
        )}
      </div>
    </>
  )
}

function Card({ article }: { article: (typeof ARTICLES)[number] }) {
  // Prefer the body's lede as the card summary when one exists: it is written
  // as a standalone sentence, where `excerpt` is written as a teaser.
  const summary = ARTICLE_BODIES[article.slug]?.lede ?? article.excerpt

  return (
    <Link href={`/blog/${article.slug}`} className="blog-card">
      <div className="blog-card-body">
        <span
          className="blog-card-cat"
          style={{ background: `${article.categoryColor}15`, color: article.categoryColor }}
        >
          {article.category}
        </span>
        <h3 className="blog-card-title">{article.title}</h3>
        <p className="blog-card-excerpt">
          {summary.length > 190 ? `${summary.slice(0, 190).trimEnd()}…` : summary}
        </p>
        <div className="blog-card-footer">
          <span className="blog-card-date">{article.date}</span>
          <span className="blog-card-read">{article.readTime}</span>
        </div>
      </div>
    </Link>
  )
}
