import Link from 'next/link'
import { ARTICLES, AUDIENCES, articlesFor, type Audience, type ArticleMeta } from './articles'
import { TOPICS, topicsFor, topicArticles } from './collections'
import { ARTICLE_BODIES } from './content'
import '@/styles/brand-tokens.css'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

/*
 * ItemList rather than only CollectionPage: an explicit, ordered list of every
 * article with its own URL is what lets a crawler enumerate the Journal from
 * one fetch instead of discovering articles link by link. The topic hubs are
 * listed too, since they are the pages that express the groupings.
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
  significantLink: TOPICS.map(t => `${SITE_URL}/blog/topics/${t.slug}`),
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
    'The complete library of ASU off-campus housing guides: what it costs, where to live, housing by ASU campus, your first lease, subleasing your room, and listing student rentals as an agent or landlord.',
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
  const topics = topicsFor(audience)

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

        /* ── Bands: full-bleed backgrounds are what separate the sections ── */
        .bl-band { padding: 56px 24px; }
        .bl-band--cream { background: var(--hh-bg); }
        .bl-band--white { background: #fff; border-top: 1px solid var(--hh-border-faint); border-bottom: 1px solid var(--hh-border-faint); }
        .bl-inner { max-width: 1080px; margin: 0 auto; font-family: var(--hh-font-ui); }

        /* ── Hero ── */
        .bl-hero { background: var(--hh-bg); border-bottom: 1px solid var(--hh-border-faint); padding: 56px 24px 36px; text-align: center; }
        .bl-hero-label { font-size: 11px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 14px; font-family: var(--hh-font-ui); }
        .bl-hero-title { font-family: var(--hh-font-display); font-size: clamp(36px, 5vw, 52px); font-weight: 300; color: var(--hh-text); letter-spacing: -1px; margin-bottom: 14px; line-height: 1.1; }
        .bl-hero-sub { font-size: 16px; color: var(--hh-text-muted); font-family: var(--hh-font-ui); max-width: 520px; margin: 0 auto; line-height: 1.6; }

        /* Audience filter — plain links so the filtered views are crawlable */
        .bl-tabs { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; margin-top: 28px; font-family: var(--hh-font-ui); }
        .bl-tab { font-size: 13px; font-weight: 500; padding: 8px 16px; border-radius: 999px; text-decoration: none; border: 1px solid var(--hh-border-faint); color: var(--hh-text-muted); background: #fff; }
        .bl-tab:hover { border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
        .bl-tab[aria-current="page"] { background: var(--hh-hive-800); border-color: var(--hh-hive-800); color: #fff; }
        .bl-tab-count { opacity: 0.6; margin-left: 5px; }

        /* ── Section heading ── */
        .bl-head { margin-bottom: 28px; }
        .bl-eyebrow { display: flex; align-items: center; gap: 10px; font-size: 11px; font-weight: 700; letter-spacing: 1.1px; text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 12px; }
        .bl-eyebrow::after { content: ''; flex: 1; height: 1px; background: var(--hh-border-faint); }
        .bl-head-title { font-family: var(--hh-font-display); font-size: clamp(24px, 3vw, 31px); font-weight: 400; color: var(--hh-text); letter-spacing: -0.6px; line-height: 1.2; margin-bottom: 8px; }
        .bl-head-sub { font-size: 14.5px; color: var(--hh-text-muted); line-height: 1.65; max-width: 640px; }

        /* ── Topic cards: the groupings, each with its own sub-links ── */
        .bl-topics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
        .bl-topic { background: var(--hh-bg); border: 1px solid var(--hh-border-faint); border-radius: 14px; padding: 22px 22px 18px; display: flex; flex-direction: column; }
        .bl-topic-rule { width: 32px; height: 3px; border-radius: 2px; margin-bottom: 14px; }
        .bl-topic-title { font-family: var(--hh-font-display); font-size: 19px; font-weight: 600; color: var(--hh-text); letter-spacing: -0.25px; line-height: 1.25; margin-bottom: 7px; }
        .bl-topic-title a { color: inherit; text-decoration: none; }
        .bl-topic-title a:hover { color: var(--hh-hive-800); }
        .bl-topic-blurb { font-size: 13.5px; color: var(--hh-text-muted); line-height: 1.6; margin-bottom: 16px; }

        /* Sub-links — the whole point: a student lands on a named question */
        .bl-sublinks { list-style: none; margin: 0 0 14px; padding: 0; border-top: 1px solid var(--hh-border-faint); flex: 1; }
        .bl-sublink { border-bottom: 1px solid var(--hh-border-faint); }
        .bl-sublink a { display: block; padding: 10px 0; font-size: 13.5px; line-height: 1.45; color: var(--hh-text-2); text-decoration: none; }
        .bl-sublink a:hover { color: var(--hh-hive-800); }
        .bl-topic-all { font-size: 12.5px; font-weight: 600; text-decoration: none; align-self: flex-start; }
        .bl-topic-all:hover { text-decoration: underline; }

        /* ── Featured ── */
        .bl-featured { display: grid; grid-template-columns: 1fr 1fr; gap: 0; background: #3A0A1A; border-radius: 16px; overflow: hidden; text-decoration: none; color: inherit; transition: transform 0.2s, box-shadow 0.2s; }
        .bl-featured:hover { transform: translateY(-2px); box-shadow: 0 16px 48px rgba(31,21,23,0.18); }
        .bl-feat-graphic { background: linear-gradient(135deg, #2B0712 0%, #3A0A1A 40%, var(--hh-hive-800) 100%); display: flex; align-items: center; justify-content: center; padding: 40px; min-height: 260px; position: relative; overflow: hidden; }
        .bl-feat-bg-num { position: absolute; font-family: var(--hh-font-display); font-size: 160px; font-weight: 600; color: rgba(255,255,255,0.04); bottom: -20px; right: -10px; line-height: 1; user-select: none; }
        .bl-feat-badge { background: var(--hh-accent); color: var(--hh-ink-900); font-size: 10px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; padding: 4px 10px; border-radius: 4px; display: inline-block; margin-bottom: 16px; }
        .bl-feat-stat { font-family: var(--hh-font-display); font-size: 64px; font-weight: 300; color: #fff; letter-spacing: -2px; line-height: 1; }
        .bl-feat-stat-label { font-size: 12px; color: rgba(255,255,255,0.55); margin-top: 6px; }
        .bl-feat-body { padding: 36px; display: flex; flex-direction: column; justify-content: center; }
        .bl-feat-pill { display: inline-flex; align-items: center; font-size: 10px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 3px 10px; border-radius: 4px; margin-bottom: 14px; align-self: flex-start; background: rgba(255,198,39,0.12); color: var(--hh-accent); }
        .bl-feat-title { font-family: var(--hh-font-display); font-size: 23px; font-weight: 600; color: #fff; line-height: 1.25; margin-bottom: 12px; letter-spacing: -0.3px; }
        .bl-feat-excerpt { font-size: 13.5px; color: rgba(255,255,255,0.65); line-height: 1.65; margin-bottom: 18px; }
        .bl-feat-meta { display: flex; align-items: center; gap: 10px; }
        .bl-feat-author { font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.8); }
        .bl-feat-dot { width: 3px; height: 3px; border-radius: 50%; background: rgba(255,255,255,0.3); }
        .bl-feat-read { font-size: 12px; color: rgba(255,255,255,0.4); }
        .bl-feat-cta { margin-top: 18px; display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--hh-accent); }

        /* ── The pinned guide ──────────────────────────────────────────────
           The nav used to carry "Guides" and "Blog" as two words for one
           library. Now there is one word, and it points here — so the long
           guide the other word used to point at has to be the first thing on
           this page, not a card buried among forty. It is one row rather than
           a card in the grid because it is not one of forty: it is the thing
           you read before any of them. */
        .bl-pinned { display: flex; align-items: center; gap: 26px; background: var(--hh-bg); border: 1px solid var(--hh-border-faint); border-left: 3px solid var(--hh-primary); border-radius: 14px; padding: 26px 28px; text-decoration: none; color: inherit; transition: transform 0.15s, box-shadow 0.15s, border-color 0.15s; }
        .bl-pinned:hover { transform: translateY(-2px); box-shadow: 0 10px 30px rgba(31,21,23,0.09); border-color: var(--hh-border); border-left-color: var(--hh-primary); }
        .bl-pinned-main { flex: 1; min-width: 0; }
        .bl-pinned-pill { display: inline-flex; align-items: center; font-size: 10px; font-weight: 700; letter-spacing: 0.9px; text-transform: uppercase; padding: 3px 9px; border-radius: 4px; margin-bottom: 11px; background: var(--hh-hive-50); color: var(--hh-hive-800); }
        .bl-pinned-title { font-family: var(--hh-font-display); font-size: clamp(21px, 2.6vw, 26px); font-weight: 600; color: var(--hh-text); line-height: 1.22; letter-spacing: -0.4px; margin-bottom: 9px; }
        .bl-pinned-sub { font-size: 14px; color: var(--hh-text-muted); line-height: 1.65; max-width: 620px; }
        .bl-pinned-chapters { list-style: none; margin: 14px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 7px; }
        .bl-pinned-chapters li { font-size: 11.5px; font-weight: 500; color: var(--hh-text-2); background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 999px; padding: 4px 11px; }
        .bl-pinned-go { flex-shrink: 0; display: inline-flex; align-items: center; gap: 7px; font-size: 13.5px; font-weight: 600; color: var(--hh-primary); white-space: nowrap; }
        .bl-pinned:hover .bl-pinned-go svg { transform: translateX(3px); }
        .bl-pinned-go svg { transition: transform 0.15s; }

        /* ── Article cards ── */
        .bl-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
        /* Cards sit on the white bands, so they take the cream surface — the
           same relationship .bl-topic has. A white card on a white band is
           delineated only by a hairline and reads as one flat sheet. */
        .bl-card { background: var(--hh-bg); border: 1px solid var(--hh-border-faint); border-radius: 14px; overflow: hidden; text-decoration: none; color: inherit; display: flex; flex-direction: column; transition: transform 0.15s, box-shadow 0.15s; }
        .bl-card:hover { border-color: var(--hh-border); }
        .bl-card:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(0,0,0,0.07); }
        .bl-card-body { padding: 20px; flex: 1; display: flex; flex-direction: column; }
        .bl-card-cat { font-size: 10px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 2px 8px; border-radius: 4px; margin-bottom: 11px; align-self: flex-start; }
        .bl-card-title { font-family: var(--hh-font-display); font-size: 17px; font-weight: 600; color: var(--hh-text); line-height: 1.3; margin-bottom: 9px; letter-spacing: -0.2px; }
        .bl-card-excerpt { font-size: 13px; color: var(--hh-text-muted); line-height: 1.6; flex: 1; margin-bottom: 14px; }
        .bl-card-footer { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--hh-border-faint); padding-top: 12px; }
        .bl-card-date, .bl-card-read { font-size: 11px; color: var(--hh-text-muted); }

        .bl-group { margin-bottom: 44px; }
        .bl-group:last-child { margin-bottom: 0; }

        @media (max-width: 920px) {
          .bl-pinned { flex-direction: column; align-items: flex-start; gap: 18px; }
          .bl-topics { grid-template-columns: 1fr 1fr; }
          .bl-grid { grid-template-columns: 1fr 1fr; }
          .bl-featured { grid-template-columns: 1fr; }
          .bl-feat-graphic { min-height: 170px; }
        }
        @media (max-width: 560px) {
          .bl-band { padding: 40px 20px; }
          .bl-topics, .bl-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      {/* ── Hero + audience filter ─────────────────────────────────────── */}
      <div className="bl-hero">
        <div className="bl-hero-label">HomeHive Journal</div>
        <h1 className="bl-hero-title">Housing insights<br />for Sun Devils</h1>
        <p className="bl-hero-sub">{selected.blurb}</p>

        <nav className="bl-tabs" aria-label="Filter articles by audience">
          {AUDIENCES.map(a => (
            <Link
              key={a.key}
              href={a.key === 'all' ? '/blog' : `/blog?for=${a.key}`}
              className="bl-tab"
              aria-current={a.key === audience ? 'page' : undefined}
            >
              {a.label}
              <span className="bl-tab-count">{articlesFor(a.key).length}</span>
            </Link>
          ))}
        </nav>
      </div>

      {/* ── Start here: the long guide ──────────────────────────────────
          Hidden on the lister and agent filters — it is written for someone
          moving in, and on those views it would sit above the thing they
          filtered for. */}
      {(audience === 'all' || audience === 'renter') && (
        <section className="bl-band bl-band--cream" style={{ paddingBottom: 0 }}>
          <div className="bl-inner">
            <Link href="/student-guide" className="bl-pinned">
              <div className="bl-pinned-main">
                <span className="bl-pinned-pill">Start here · The long read</span>
                <h2 className="bl-pinned-title">The ASU off-campus housing guide</h2>
                <p className="bl-pinned-sub">
                  Everything below in one sitting: which neighbourhoods suit which campus, what
                  a month actually costs once utilities and parking are in, how to split a place
                  with roommates, and what to do in the week you move in.
                </p>
                <ul className="bl-pinned-chapters">
                  <li>Neighborhoods</li>
                  <li>Budgeting</li>
                  <li>Commuting</li>
                  <li>Roommates</li>
                  <li>Tempe life</li>
                  <li>By year</li>
                  <li>International</li>
                  <li>Move-in checklist</li>
                </ul>
              </div>
              <span className="bl-pinned-go">
                Read the guide
                <svg width="15" height="15" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2 7h10M7 2l5 5-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </Link>
          </div>
        </section>
      )}

      {/* ── Browse by topic ────────────────────────────────────────────────
          The primary way in. Each card is a genre hub with its own page, and
          exposes its first few articles directly so a student can land on the
          named question rather than on a list of lists. */}
      <section className="bl-band bl-band--white">
        <div className="bl-inner">
          <div className="bl-head">
            <div className="bl-eyebrow">Browse by topic</div>
            <h2 className="bl-head-title">Start with the question you came with</h2>
            <p className="bl-head-sub">
              {topics.length} topics covering all {ARTICLES.length} guides — from what it really
              costs to live off campus, to which ASU campus you are commuting to, to subleasing a
              room you are leaving behind.
            </p>
          </div>

          <div className="bl-topics">
            {topics.map(topic => {
              const items = topicArticles(topic)
              return (
                <article key={topic.slug} className="bl-topic">
                  <div className="bl-topic-rule" style={{ background: topic.color }} />
                  <h3 className="bl-topic-title">
                    <Link href={`/blog/topics/${topic.slug}`}>{topic.title}</Link>
                  </h3>
                  <p className="bl-topic-blurb">{topic.blurb}</p>

                  <ul className="bl-sublinks">
                    {items.slice(0, 3).map(a => (
                      <li key={a.slug} className="bl-sublink">
                        <Link href={`/blog/${a.slug}`}>{a.title}</Link>
                      </li>
                    ))}
                  </ul>

                  <Link
                    href={`/blog/topics/${topic.slug}`}
                    className="bl-topic-all"
                    style={{ color: topic.color }}
                  >
                    All {items.length} guides →
                  </Link>
                </article>
              )
            })}
          </div>
        </div>
      </section>

      {/* ── Featured research ──────────────────────────────────────────── */}
      {featured && (
        <section className="bl-band bl-band--cream">
          <div className="bl-inner">
            <div className="bl-head">
              <div className="bl-eyebrow">Featured report</div>
            </div>
            <Link href={`/blog/${featured.slug}`} className="bl-featured">
              <div className="bl-feat-graphic">
                <div style={{ position: 'relative', zIndex: 1 }}>
                  <div className="bl-feat-badge">Research Report · {featured.date}</div>
                  <div className="bl-feat-stat">#1</div>
                  <div className="bl-feat-stat-label">Rated platform for ASU off-campus housing</div>
                </div>
                <span className="bl-feat-bg-num">01</span>
              </div>
              <div className="bl-feat-body">
                <span className="bl-feat-pill">{featured.category}</span>
                <div className="bl-feat-title">{featured.title}</div>
                <div className="bl-feat-excerpt">{featured.excerpt}</div>
                <div className="bl-feat-meta">
                  <span className="bl-feat-author">{featured.author.name}</span>
                  <span className="bl-feat-dot" />
                  <span className="bl-feat-read">{featured.readTime}</span>
                </div>
                <div className="bl-feat-cta">
                  Read the full report
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path d="M2 7h10M7 2l5 5-5 5" stroke="#FFC627" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>
            </Link>
          </div>
        </section>
      )}

      {/* ── Every article ──────────────────────────────────────────────── */}
      <section className="bl-band bl-band--white">
        <div className="bl-inner">
          {audience === 'all' ? (
            <>
              <div className="bl-head">
                <div className="bl-eyebrow">Every guide</div>
                <h2 className="bl-head-title">The full library</h2>
                <p className="bl-head-sub">
                  Grouped by who it is for. Use the filter at the top of the page to see one
                  group on its own.
                </p>
              </div>

              {/* Articles tagged `all` get their own lead group rather than
                  being repeated in each of the three below. */}
              {everyone.length > 0 && (
                <div className="bl-group">
                  <div className="bl-eyebrow">Start here</div>
                  <div className="bl-grid">
                    {everyone.map(a => <Card key={a.slug} article={a} />)}
                  </div>
                </div>
              )}

              {AUDIENCES.filter(a => a.key !== 'all').map(group => {
                const items = rest.filter(a => a.audience === group.key)
                if (items.length === 0) return null
                return (
                  <div key={group.key} className="bl-group">
                    <div className="bl-eyebrow">{group.label} · {items.length}</div>
                    <div className="bl-grid">
                      {items.map(a => <Card key={a.slug} article={a} />)}
                    </div>
                  </div>
                )
              })}
            </>
          ) : (
            <>
              <div className="bl-head">
                <div className="bl-eyebrow">{selected.label}</div>
                <h2 className="bl-head-title">
                  {rest.length} guide{rest.length === 1 ? '' : 's'}
                </h2>
                <p className="bl-head-sub">{selected.blurb}</p>
              </div>
              <div className="bl-grid">
                {rest.map(a => <Card key={a.slug} article={a} />)}
              </div>
            </>
          )}
        </div>
      </section>
    </>
  )
}

function Card({ article }: { article: ArticleMeta }) {
  // Prefer the body's lede as the card summary when one exists: it is written
  // as a standalone sentence, where `excerpt` is written as a teaser.
  const summary = ARTICLE_BODIES[article.slug]?.lede ?? article.excerpt

  return (
    <Link href={`/blog/${article.slug}`} className="bl-card">
      <div className="bl-card-body">
        <span
          className="bl-card-cat"
          style={{ background: `${article.categoryColor}15`, color: article.categoryColor }}
        >
          {article.category}
        </span>
        <h3 className="bl-card-title">{article.title}</h3>
        <p className="bl-card-excerpt">
          {summary.length > 165 ? `${summary.slice(0, 165).trimEnd()}…` : summary}
        </p>
        <div className="bl-card-footer">
          <span className="bl-card-date">{article.date}</span>
          <span className="bl-card-read">{article.readTime}</span>
        </div>
      </div>
    </Link>
  )
}
