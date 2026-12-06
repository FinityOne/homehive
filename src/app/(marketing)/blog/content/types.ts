/*
 * Blog article bodies — structured content model.
 *
 * Bodies used to be hand-written JSX inside blog/[slug]/page.tsx, which does
 * not scale past a handful of posts. Articles are now DATA: a list of blocks
 * rendered by one component (`StructuredArticle`). Writing a new article means
 * adding an entry to ARTICLE_BODIES and a row to ARTICLES — no JSX.
 *
 * `takeaways` and `faqs` are not decoration. They are the fields answer engines
 * and LLM crawlers lift verbatim, and `faqs` is what emits FAQPage structured
 * data, so every article should carry both.
 */

export type Block =
  /** Body paragraph. */
  | { kind: 'p'; text: string }
  /** Section heading — becomes an <h2>, so these are the article's outline. */
  | { kind: 'h'; text: string }
  /** Unordered list. */
  | { kind: 'list'; items: string[] }
  /** Numbered list — use for genuine sequences (steps), not for emphasis. */
  | { kind: 'steps'; items: string[] }
  /** Pull quote. */
  | { kind: 'quote'; text: string; cite?: string }
  /** Figure strip. */
  | { kind: 'stats'; items: { value: string; label: string }[] }
  /** Comparison table. Every row must have head.length cells. */
  | { kind: 'table'; head: string[]; rows: string[][] }
  /** Highlighted aside — a warning, a rule of thumb, a deadline. */
  | { kind: 'callout'; title: string; text: string }

export type ArticleBody = {
  /** Opening paragraph, set larger. Also the best one-sentence summary. */
  lede: string
  /** 3–5 standalone, quotable claims. Rendered above the body. */
  takeaways: string[]
  blocks: Block[]
  /** Emitted as FAQPage JSON-LD as well as rendered. */
  faqs: { q: string; a: string }[]
  /** Slugs of related articles — internal linking for crawl depth. */
  related?: string[]
  /** Overrides the default "browse homes" CTA at the foot of the article. */
  cta?: { text: string; sub: string; href: string; label: string }
}

/**
 * Legacy bodies (the first four articles) were `{ heading?, body }` sections
 * with newline-separated paragraphs and "• " bullet lines. This turns them
 * into blocks so there is only ever one renderer.
 */
export function legacyToBlocks(
  sections: { heading?: string; body: string }[]
): Block[] {
  const blocks: Block[] = []

  for (const section of sections) {
    if (section.heading) blocks.push({ kind: 'h', text: section.heading })

    // A blank line separates paragraphs; a run of "• " lines is one list.
    for (const chunk of section.body.split(/\n\s*\n/)) {
      const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean)
      let bullets: string[] = []

      const flush = () => {
        if (bullets.length) blocks.push({ kind: 'list', items: bullets })
        bullets = []
      }

      for (const line of lines) {
        if (line.startsWith('•')) {
          bullets.push(line.replace(/^•\s*/, ''))
        } else {
          flush()
          blocks.push({ kind: 'p', text: line })
        }
      }
      flush()
    }
  }

  return blocks
}
