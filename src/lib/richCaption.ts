/**
 * A caption that keeps its bold when it is pasted.
 *
 * The problem this solves is specific. Facebook's group composer is a
 * plain-text box: it has no bold button, it strips `<b>` out of an HTML
 * paste, and `**markdown**` lands as literal asterisks. So a caption written
 * with any kind of markup arrives in the group looking either flat or broken
 * — and the one line that has to be noticed (the rent, the badge) reads the
 * same as everything else.
 *
 * The only thing that survives is the text itself. Unicode has a
 * "mathematical sans-serif bold" alphabet — 𝗔–𝗭, 𝗮–𝘇, 𝟬–𝟵 — which is a run
 * of ordinary characters that happen to be drawn bold by every font Facebook
 * uses. Mapping the letters into that block is therefore not a formatting
 * trick; it IS the text, so it cannot be stripped.
 *
 * It costs something, and the cost is why `unicode` is a choice and not the
 * only output:
 *
 *  • A screen reader announces 𝗥𝗲𝗻𝘁 as "mathematical bold small r, …" or
 *    skips it. A whole caption in it is unreadable to a blind student.
 *  • Facebook's search does not match 𝗧𝗲𝗺𝗽𝗲 against "Tempe".
 *
 * So bold is applied to short labels only — never a link, never a whole
 * paragraph, never the words a student would search for on their own — and
 * the UI keeps a switch to turn it off entirely. Links are additionally
 * protected in code (`boldable` is false on them): a URL with a 𝗵 in it is a
 * dead link, which is the one failure here that costs a lead rather than
 * politeness.
 *
 * One source, three renderings:
 *
 *   segments → plainText()    nothing styled, every character ASCII
 *            → unicodeText()  bold/italic baked in, for a plain-text box
 *            → html()         real <strong>/<em>, for anything rich-text
 *
 * The clipboard gets the last two together, so a destination that understands
 * HTML (Gmail, Docs, LinkedIn's composer) keeps *real* bold and a destination
 * that does not (Facebook, Instagram, Reddit) still gets the glyphs.
 */

// ─── THE SEGMENT MODEL ────────────────────────────────────────────────────────

export type CaptionSegment = {
  text: string
  bold?: boolean
  italic?: boolean
  /**
   * May this segment be transliterated into the Unicode block?
   *
   * Defaults to true. Set false on anything that must stay machine-readable —
   * links above all. A bolded URL is not a styled link, it is a 404, and the
   * group member who taps it never comes back to tell you.
   */
  boldable?: boolean
}

/** One line of the caption. An empty `segments` is a blank line. */
export type CaptionLine = { segments: CaptionSegment[] }

export type RichCaption = {
  lines: CaptionLine[]
}

// Builders, so caption authors never hand-write object literals.
export const t = (text: string): CaptionSegment => ({ text })
export const b = (text: string): CaptionSegment => ({ text, bold: true })
export const i = (text: string): CaptionSegment => ({ text, italic: true })
/** A URL or anything else that must survive byte-for-byte. */
export const raw = (text: string): CaptionSegment => ({ text, boldable: false })

export const line = (...segments: CaptionSegment[]): CaptionLine => ({ segments })
export const blank = (): CaptionLine => ({ segments: [] })

// ─── THE UNICODE BLOCKS ───────────────────────────────────────────────────────

const A = 'A'.charCodeAt(0)
const Z = 'Z'.charCodeAt(0)
const a = 'a'.charCodeAt(0)
const z = 'z'.charCodeAt(0)
const ZERO = '0'.charCodeAt(0)
const NINE = '9'.charCodeAt(0)

/**
 * Mathematical sans-serif bold. Chosen over the *serif* bold block
 * (U+1D400) because Facebook, Instagram and iOS all render their UI in a
 * sans face — serif bold in a sans paragraph reads as a rendering bug, which
 * is the opposite of the "a human wrote this" impression the post needs.
 */
const BOLD_UPPER = 0x1d5d4
const BOLD_LOWER = 0x1d5ee
const BOLD_DIGIT = 0x1d7ec

/** Mathematical sans-serif italic. The block has NO digits — see below. */
const ITALIC_UPPER = 0x1d608
const ITALIC_LOWER = 0x1d622

function transliterate(text: string, upper: number, lower: number, digit: number | null): string {
  let out = ''
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    if (c >= A && c <= Z) out += String.fromCodePoint(upper + (c - A))
    else if (c >= a && c <= z) out += String.fromCodePoint(lower + (c - a))
    // The italic block stops at the letters. Mixing an italic letter with an
    // ASCII digit inside one word ("𝘪𝘯 𝘑𝘶𝘭𝘺 2027") looks like a typo, so a
    // run with no digit mapping keeps its digits upright on purpose rather
    // than borrowing the bold ones.
    else if (digit !== null && c >= ZERO && c <= NINE) out += String.fromCodePoint(digit + (c - ZERO))
    else out += ch
  }
  return out
}

export const toUnicodeBold = (text: string): string =>
  transliterate(text, BOLD_UPPER, BOLD_LOWER, BOLD_DIGIT)

export const toUnicodeItalic = (text: string): string =>
  transliterate(text, ITALIC_UPPER, ITALIC_LOWER, null)

/**
 * Is this string already in one of the styled blocks?
 *
 * Used by the verifier to assert that links are NOT, which is the invariant
 * worth a test: everything else here is cosmetic, and that one is a dead tap.
 */
export const hasStyledGlyphs = (text: string): boolean =>
  [...text].some(ch => {
    const c = ch.codePointAt(0)!
    return c >= 0x1d400 && c <= 0x1d7ff
  })

// ─── RENDERINGS ───────────────────────────────────────────────────────────────

/** Every character as typed. The fallback, and what the textarea shows. */
export function plainText(caption: RichCaption): string {
  return caption.lines.map(l => l.segments.map(s => s.text).join('')).join('\n')
}

/**
 * Bold and italic baked into the characters — what goes in a Facebook box.
 *
 * `boldable: false` wins over `bold: true` rather than erroring, so a caption
 * author cannot accidentally style a link by marking it both.
 */
export function unicodeText(caption: RichCaption): string {
  return caption.lines
    .map(l => l.segments.map(s => {
      if (s.boldable === false) return s.text
      if (s.bold) return toUnicodeBold(s.text)
      if (s.italic) return toUnicodeItalic(s.text)
      return s.text
    }).join(''))
    .join('\n')
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Real markup, for the clipboard's `text/html` flavour.
 *
 * Deliberately `<strong>`/`<em>` and no classes or inline styles: pasting
 * into Docs or Gmail should adopt THEIR type, not drag a maroon web font
 * into a document. The whole thing is wrapped in a `white-space: pre-wrap`
 * div so the line breaks survive a paste into an editor that collapses
 * whitespace.
 */
export function html(caption: RichCaption): string {
  const body = caption.lines
    .map(l => l.segments.map(s => {
      const text = escapeHtml(s.text)
      if (s.boldable === false) return text
      if (s.bold) return `<strong>${text}</strong>`
      if (s.italic) return `<em>${text}</em>`
      return text
    }).join(''))
    .join('<br>')
  return `<div style="white-space:pre-wrap">${body}</div>`
}

/**
 * Length as the *platform* counts it, which is UTF-16 code units.
 *
 * `.length` rather than `[...text].length` on purpose, and the difference is
 * the whole point: every styled letter lives outside the Basic Multilingual
 * Plane, so it occupies two code units. Turning bold on does not make the
 * caption look longer — it makes it genuinely twice as expensive per styled
 * character against the limit a group truncates at. Counting code points
 * would hide exactly the cost the admin is choosing to pay.
 */
export function captionLength(caption: RichCaption, styled: boolean): number {
  return (styled ? unicodeText(caption) : plainText(caption)).length
}

/**
 * Every link in the caption, so the UI can list what it is about to publish
 * and the verifier can assert none of them got styled.
 */
export function captionLinks(caption: RichCaption): string[] {
  const links: string[] = []
  for (const l of caption.lines) {
    for (const s of l.segments) {
      for (const m of s.text.matchAll(/https?:\/\/\S+/g)) links.push(m[0])
    }
  }
  return links
}
