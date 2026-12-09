/**
 * The content card, drawn.
 *
 * Canvas 2D for the same two reasons `/admin/promo` uses it: the export has to
 * be an exact pixel size (1080×1350 is what Facebook serves uncropped in-feed,
 * 1080×1920 is a story), and nothing in this repo rasterises DOM.
 *
 * What is different here is that these cards carry **no photograph**. That is
 * deliberate and it is what makes the whole page cheap: no listing photo means
 * no same-origin proxy, no tainted canvas, no image loading race — the only
 * asynchronous thing in the pipeline is the webfont. It also means the card
 * cannot go stale the way a poster of four listings does.
 *
 * Everything *said* on a card is decided in `src/lib/weeklyContent.ts`; this
 * file only decides where it sits. Two rules it has to hold:
 *
 *  • **Fonts before the first stroke.** Canvas does not wait for a webfont — it
 *    silently falls back and you get a card set in Times. Await
 *    `ensureCardFonts()` before `drawCard`.
 *  • **Nothing may overflow.** A social card is exported unseen at the moment
 *    it is downloaded, so every text block here measures and wraps, and the
 *    body region is laid out from a height budget rather than from a guess. A
 *    headline long enough to collide with the footer shrinks instead.
 */

import type { ContentCard } from '@/lib/weeklyContent'
import type { PosterTheme } from '@/lib/promoPoster'

const SERIF = "'Fraunces', Georgia, serif"
const SANS = "'DM Sans', system-ui, sans-serif"

export type CardSize = {
  key: 'portrait' | 'square' | 'story'
  label: string
  w: number
  h: number
}

/**
 * The three shapes worth exporting.
 *
 * Portrait first because it is the only one Facebook and Instagram both serve
 * uncropped in a feed. The story is 9:16 with its content inset vertically, so
 * the headline is not sitting under the account name or behind the reply bar.
 */
export const CARD_SIZES: readonly CardSize[] = [
  { key: 'portrait', label: 'Portrait 4:5 — feed', w: 1080, h: 1350 },
  { key: 'square', label: 'Square 1:1 — feed', w: 1080, h: 1080 },
  { key: 'story', label: 'Story 9:16 — IG / FB story', w: 1080, h: 1920 },
]

/**
 * Card colour ways.
 *
 * The same token shape as `POSTER_THEMES` so the two surfaces stay comparable,
 * but a separate list: a content card has large flat areas a listing poster
 * does not, and the maroon that works as a 260px band reads as oppressive over
 * 1350px. `band` here is used for the header strip and the footer only.
 *
 * Gold (`bandAccent`) only ever fills on a dark surface — on the cream page it
 * is 1.6:1 and illegible, which the home page design system learned the hard
 * way. Every use of it below is on `band` or on the night theme's dark card.
 */
export const CARD_THEMES: readonly PosterTheme[] = [
  {
    key: 'maroon', label: 'Maroon band',
    bg: '#FBF5EA', band: '#8C1D40', onBand: '#FFFFFF', bandAccent: '#FFC627',
    card: '#FFFFFF', line: '#E3D9D5', ink: '#1F1517', inkSoft: '#6E5B59',
    price: '#8C1D40', chipBg: '#FBEEF2', chipInk: '#8C1D40',
  },
  {
    key: 'night', label: 'Night',
    bg: '#1F1517', band: '#120C0D', onBand: '#FFFFFF', bandAccent: '#FFC627',
    card: '#2C1F21', line: '#43302F', ink: '#FFF8F3', inkSoft: '#C6ADA8',
    price: '#FFC627', chipBg: '#3A2A2B', chipInk: '#FFC627',
  },
  {
    key: 'cream', label: 'Ink on cream',
    bg: '#FBF5EA', band: '#1F1517', onBand: '#FFFFFF', bandAccent: '#FFC627',
    card: '#FFFFFF', line: '#E8E4DB', ink: '#1F1517', inkSoft: '#6E5B59',
    price: '#8C1D40', chipBg: '#FFF6DC', chipInk: '#7A5B00',
  },
]

/**
 * Canvas text does not trigger a webfont fetch, so every face a card uses is
 * requested explicitly and awaited. `document.fonts.load` resolves empty rather
 * than rejecting when a family is missing, so a blocked Google Fonts request
 * degrades to the fallback stack instead of failing the export.
 */
export async function ensureCardFonts(): Promise<void> {
  const faces = [
    'italic 600 96px Fraunces',
    'italic 600 56px Fraunces',
    '400 96px Fraunces',
    '700 140px "DM Sans"',
    '600 44px "DM Sans"',
    '500 32px "DM Sans"',
    '400 30px "DM Sans"',
  ]
  try {
    await Promise.all(faces.map(f => document.fonts.load(f)))
    await document.fonts.ready
  } catch { /* fallback stack is acceptable; never block the export */ }
}

// ─── PRIMITIVES ───────────────────────────────────────────────────────────────

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
  return `${s.trimEnd()}…`
}

/** Wraps on words. Unlike the poster's version this does not cap lines. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width <= maxW || !line) { line = next; continue }
    lines.push(line)
    line = w
  }
  if (line) lines.push(line)
  return lines
}

/**
 * The largest size at or below `start` whose wrap fits in `maxLines`.
 *
 * This is the whole reason a long headline cannot collide with the footer: the
 * copy bank is edited by hand and a variant added next semester will be longer
 * than the ones measured today. Rather than clipping it, the type shrinks.
 */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string, maxW: number, maxLines: number,
  start: number, font: (px: number) => string, min = 28,
): { px: number; lines: string[] } {
  for (let px = start; px > min; px -= 2) {
    ctx.font = font(px)
    const lines = wrap(ctx, text, maxW)
    if (lines.length <= maxLines) return { px, lines }
  }
  ctx.font = font(min)
  return { px: min, lines: wrap(ctx, text, maxW).slice(0, maxLines) }
}

// ─── THE CARD ─────────────────────────────────────────────────────────────────

/**
 * Renders `card` into `canvas` at `size`.
 *
 * Synchronous and side-effect free beyond the canvas, so the page can redraw it
 * on any state change without a loading state.
 */
export function drawCard(
  canvas: HTMLCanvasElement,
  card: ContentCard,
  size: CardSize,
  theme: PosterTheme,
) {
  const { w, h } = size
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const t = theme

  const PAD = 76
  const innerW = w - PAD * 2

  ctx.fillStyle = t.bg
  ctx.fillRect(0, 0, w, h)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  // ── Header band ───────────────────────────────────────────────────────────
  const bandH = 168
  ctx.fillStyle = t.band
  ctx.fillRect(0, 0, w, bandH)

  // A single quiet motif. The poster rolls three because it goes out weekly
  // against the same audience; a content card is carrying a different message
  // every day and does not need the variety to look fresh.
  ctx.save()
  ctx.globalAlpha = 0.14
  ctx.fillStyle = t.bandAccent
  ctx.beginPath()
  ctx.arc(w - 72, 46, 132, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.font = `italic 600 50px ${SERIF}`
  ctx.fillStyle = t.onBand
  ctx.fillText('HomeHive', PAD, 78)
  const markW = ctx.measureText('HomeHive').width
  ctx.fillStyle = t.bandAccent
  ctx.beginPath()
  ctx.arc(PAD + markW + 18, 64, 9, 0, Math.PI * 2)
  ctx.fill()

  // The eyebrow is the day's angle. It tells a re-sharer what the card is for.
  ctx.font = `600 27px ${SANS}`
  ctx.fillStyle = t.bandAccent
  ctx.fillText(ellipsize(ctx, card.eyebrow.toUpperCase(), innerW), PAD, 126)

  // ── Footer band (measured before the body: the body gets what is left) ────
  const footerH = 150
  const footerTop = h - footerH
  ctx.fillStyle = t.band
  ctx.fillRect(0, footerTop, w, footerH)

  ctx.font = `500 29px ${SANS}`
  ctx.fillStyle = t.onBand
  ctx.globalAlpha = 0.82
  ctx.fillText('Find your place near campus', PAD, footerTop + 56)
  ctx.globalAlpha = 1
  ctx.font = `italic 600 52px ${SERIF}`
  ctx.fillStyle = t.bandAccent
  ctx.fillText(card.footer, PAD, footerTop + 116)

  // ── The body ──────────────────────────────────────────────────────────────
  //
  // The vertical metrics are per size, and they are not a scale factor. A
  // square is 270px shorter than a portrait, and the first version of this
  // simply reused the portrait numbers: the header, a three-line headline and a
  // three-line subhead ate the whole canvas, every body region hit its own
  // "too small to draw" guard, and a square card exported with a headline and
  // a blank middle. It looked deliberate, which is why it survived review and
  // only `scripts/verify-content.mjs` caught it.
  //
  // So the short card gets smaller type and fewer lines rather than less body.
  // A story is the opposite problem — 570px of extra height, which would look
  // like a mistake if the type were stretched into it, so it goes into the gap
  // above the headline where a story's safe area wants it anyway.
  const m = size.key === 'square'
    ? { topGap: 44, head: 68, headLines: 2, headMin: 38, rule: 24, afterRule: 40, sub: 31, subLines: 2, afterSub: 40, pad: 48 }
    : size.key === 'story'
      ? { topGap: 150, head: 92, headLines: 3, headMin: 46, rule: 30, afterRule: 48, sub: 37, subLines: 3, afterSub: 60, pad: 56 }
      : { topGap: 84, head: 86, headLines: 3, headMin: 44, rule: 30, afterRule: 48, sub: 36, subLines: 3, afterSub: 56, pad: 56 }

  let y = bandH + m.topGap
  const bottom = footerTop - m.pad

  if (card.kind === 'testimonial') {
    drawTestimonial(ctx, card, { PAD, innerW, y, bottom, t })
    return
  }

  // Headline. A stat card's headline *is* the figure, so it is set as one.
  if (card.kind === 'stat') {
    const start = size.key === 'square' ? 164 : 210
    const fit = fitFont(ctx, card.headline, innerW, 1, start, px => `700 ${px}px ${SANS}`, 80)
    ctx.fillStyle = t.price
    ctx.fillText(fit.lines[0] ?? card.headline, PAD, y + fit.px * 0.78)
    y += fit.px * 0.92
  } else {
    const fit = fitFont(ctx, card.headline, innerW, m.headLines, m.head,
      px => `italic 600 ${px}px ${SERIF}`, m.headMin)
    ctx.fillStyle = t.ink
    for (const line of fit.lines) {
      y += fit.px * 1.02
      ctx.fillText(line, PAD, y)
    }
  }

  // Gold would be illegible on the cream page, so the rule under the headline
  // takes the maroon instead and only the dark themes get the accent.
  y += m.rule
  ctx.fillStyle = t.bg === '#1F1517' ? t.bandAccent : t.price
  ctx.fillRect(PAD, y, 116, 8)
  y += m.afterRule

  // Subhead
  const sub = fitFont(ctx, card.subhead, innerW, m.subLines, m.sub, px => `400 ${px}px ${SANS}`, 25)
  ctx.fillStyle = t.inkSoft
  for (const line of sub.lines) {
    y += sub.px * 1.38
    ctx.fillText(line, PAD, y)
  }
  y += m.afterSub

  if (card.rows.length === 0) return

  if (card.kind === 'stat') drawStatGrid(ctx, card, { PAD, innerW, y, bottom, t })
  else if (card.kind === 'compare') drawCompare(ctx, card, { PAD, innerW, y, bottom, t })
  else drawList(ctx, card, { PAD, innerW, y, bottom, t, numbered: card.kind === 'steps' })
}

type Region = {
  PAD: number
  innerW: number
  y: number
  bottom: number
  t: PosterTheme
}

/**
 * A 2×2 grid of figure tiles.
 *
 * Two columns rather than four rows because the figures are short and the
 * labels are long — four full-width rows left two thirds of each row empty and
 * the card read as a list of nothing.
 */
function drawStatGrid(ctx: CanvasRenderingContext2D, card: ContentCard, r: Region) {
  const { PAD, innerW, t } = r
  const rows = card.rows.slice(0, 4)
  const cols = 2
  const gap = 22
  const tileW = (innerW - gap) / cols
  const lines = Math.ceil(rows.length / cols)
  const tileH = Math.min(220, (r.bottom - r.y - gap * (lines - 1)) / Math.max(1, lines))
  if (tileH < 110) return

  rows.forEach((row, i) => {
    const cx = PAD + (i % cols) * (tileW + gap)
    const cy = r.y + Math.floor(i / cols) * (tileH + gap)

    ctx.fillStyle = t.card
    roundRect(ctx, cx, cy, tileW, tileH, 24)
    ctx.fill()
    ctx.strokeStyle = t.line
    ctx.lineWidth = 2
    roundRect(ctx, cx, cy, tileW, tileH, 24)
    ctx.stroke()

    // The figure is sized from the tile rather than fixed, and the label is
    // what that buys. At a fixed 78px the figure filled a square card's 142px
    // tile and the label fell off the bottom of every one of them — leaving
    // four big numbers with nothing saying what they counted, which is worse
    // than no stat card at all.
    const [figure, label = ''] = row
    const figStart = Math.min(78, Math.max(34, Math.round(tileH * 0.4)))
    const fit = fitFont(ctx, figure, tileW - 56, 1, figStart, px => `700 ${px}px ${SANS}`, 30)
    const figBase = cy + 26 + fit.px * 0.82
    ctx.fillStyle = t.price
    ctx.fillText(fit.lines[0] ?? figure, cx + 28, figBase)

    const labelPx = tileH < 170 ? 22 : 27
    ctx.font = `500 ${labelPx}px ${SANS}`
    ctx.fillStyle = t.inkSoft
    let ly = figBase + 8
    for (const line of wrap(ctx, label, tileW - 56).slice(0, 2)) {
      ly += labelPx * 1.3
      if (ly > cy + tileH - 10) break
      ctx.fillText(line, cx + 28, ly)
    }
  })
}

/**
 * Two stacked panels: the status quo, then us.
 *
 * Stacked rather than side by side. Two 480px columns gave each about seven
 * characters a line at a readable size, and the comparison only works if both
 * halves are actually legible in a feed at thumbnail size.
 */
function drawCompare(ctx: CanvasRenderingContext2D, card: ContentCard, r: Region) {
  const { PAD, innerW, t } = r
  const rows = card.rows.slice(0, 2)
  const gap = 26
  const panelH = Math.min(260, (r.bottom - r.y - gap * (rows.length - 1)) / Math.max(1, rows.length))
  if (panelH < 120) return

  rows.forEach((row, i) => {
    const cy = r.y + i * (panelH + gap)
    // The second panel is the one we want read, so it wears the maroon.
    const ours = i === rows.length - 1
    const bg = ours ? t.price : t.card
    const heading = ours ? '#FFFFFF' : t.inkSoft
    const bodyInk = ours ? '#FFFFFF' : t.ink

    ctx.fillStyle = bg
    roundRect(ctx, PAD, cy, innerW, panelH, 26)
    ctx.fill()
    if (!ours) {
      ctx.strokeStyle = t.line
      ctx.lineWidth = 2
      roundRect(ctx, PAD, cy, innerW, panelH, 26)
      ctx.stroke()
    }

    const [head, body = ''] = row
    ctx.font = `600 27px ${SANS}`
    ctx.fillStyle = ours ? t.bandAccent : heading
    ctx.fillText(ellipsize(ctx, head.toUpperCase(), innerW - 72), PAD + 36, cy + 62)

    const fit = fitFont(ctx, body, innerW - 72, 3, 40, px => `500 ${px}px ${SANS}`, 26)
    ctx.fillStyle = bodyInk
    let ly = cy + 72
    for (const line of fit.lines) {
      ly += fit.px * 1.32
      if (ly > cy + panelH - 16) break
      ctx.fillText(line, PAD + 36, ly)
    }
  })
}

/**
 * The bullet list, numbered for a `steps` card and marked for an `explainer`.
 *
 * The difference matters more than it looks: a numbered list is a claim that
 * the order is the order you do them in, and Thursday's landlord card and
 * Friday's tour card both genuinely are sequences. Monday's "what this is" list
 * is not, so it gets marks.
 */
function drawList(
  ctx: CanvasRenderingContext2D,
  card: ContentCard,
  r: Region & { numbered: boolean },
) {
  const { PAD, innerW, t, numbered } = r
  const rows = card.rows.slice(0, 5)
  const avail = r.bottom - r.y
  const step = Math.min(118, avail / Math.max(1, rows.length))
  if (step < 62) return

  const markSize = 54
  const textX = PAD + markSize + 28
  const textW = PAD + innerW - textX

  rows.forEach((row, i) => {
    const cy = r.y + i * step
    const text = row.join(' — ')

    // The mark
    ctx.fillStyle = numbered ? t.price : t.chipBg
    ctx.beginPath()
    ctx.arc(PAD + markSize / 2, cy + markSize / 2, markSize / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if (numbered) {
      ctx.font = `700 29px ${SANS}`
      ctx.fillStyle = '#FFFFFF'
      ctx.fillText(String(i + 1), PAD + markSize / 2, cy + markSize / 2 + 2)
    } else {
      ctx.font = `700 27px ${SANS}`
      ctx.fillStyle = t.chipInk
      ctx.fillText('✓', PAD + markSize / 2, cy + markSize / 2 + 2)
    }
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'

    const maxLines = step > 96 ? 2 : 1
    const fit = fitFont(ctx, text, textW, maxLines, 36, px => `500 ${px}px ${SANS}`, 24)
    ctx.fillStyle = t.ink
    let ly = cy + (fit.lines.length > 1 ? 6 : 16)
    for (const line of fit.lines) {
      ly += fit.px * 1.26
      ctx.fillText(line, textX, ly)
    }
  })
}

/**
 * The quote card.
 *
 * Laid out quote-first, with the attribution pinned under it rather than under
 * the headline: the name, the major and the neighbourhood are what make the
 * quote read as a person, and separating them from the words breaks that.
 */
function drawTestimonial(ctx: CanvasRenderingContext2D, card: ContentCard, r: Region) {
  const { PAD, innerW, t } = r
  const q = card.quote
  let y = r.y

  // Headline as a small lead-in — the quote is the thing here.
  const head = fitFont(ctx, card.headline, innerW, 2, 56, px => `italic 600 ${px}px ${SERIF}`, 36)
  ctx.fillStyle = t.ink
  for (const line of head.lines) {
    y += head.px * 1.08
    ctx.fillText(line, PAD, y)
  }
  y += 22

  ctx.font = `500 30px ${SANS}`
  ctx.fillStyle = t.inkSoft
  for (const line of wrap(ctx, card.subhead, innerW).slice(0, 2)) {
    y += 42
    ctx.fillText(line, PAD, y)
  }
  y += 50

  if (!q) return

  // The panel holds the quote and the attribution together, so the card still
  // reads as one testimonial when it is cropped in a feed.
  //
  // It is sized to its contents and then centred in whatever is left, rather
  // than stretched to the footer. On a 9:16 story that stretch left 500px of
  // empty card between a four-line quote and the name pinned to the bottom,
  // which reads as a rendering fault rather than as space.
  const avail = r.bottom - y
  if (avail < 220) return

  const attrBlock = 132
  const maxLines = Math.max(2, Math.floor((avail - 86 - attrBlock) / 54))
  const probe = fitFont(ctx, q.quote, innerW - 88, maxLines, 48,
    px => `italic 600 ${px}px ${SERIF}`, 28)
  const wanted = 86 + probe.lines.length * probe.px * 1.34 + attrBlock + 28

  const panelH = Math.min(avail, Math.max(260, wanted))
  const panelTop = y + Math.max(0, (avail - panelH) / 2)

  ctx.fillStyle = t.card
  roundRect(ctx, PAD, panelTop, innerW, panelH, 28)
  ctx.fill()
  ctx.strokeStyle = t.line
  ctx.lineWidth = 2
  roundRect(ctx, PAD, panelTop, innerW, panelH, 28)
  ctx.stroke()

  const inX = PAD + 44
  const inW = innerW - 88

  // Opening mark, in the serif, oversized and set in the accent.
  ctx.font = `400 120px ${SERIF}`
  ctx.fillStyle = t.bg === '#1F1517' ? t.bandAccent : t.price
  ctx.globalAlpha = 0.28
  ctx.fillText('“', inX, panelTop + 118)
  ctx.globalAlpha = 1

  // The quote, at the size the panel was sized around. The font is set again
  // here because drawing the quote mark above moved it — `fitFont` leaves the
  // context on the size it chose, but that was several strokes ago.
  const fit = probe
  ctx.font = `italic 600 ${fit.px}px ${SERIF}`
  ctx.fillStyle = t.ink
  let qy = panelTop + 86
  for (const line of fit.lines) {
    qy += fit.px * 1.34
    ctx.fillText(line, inX, qy)
  }

  // Attribution, pinned to the bottom of the panel. Pinned rather than placed
  // under the quote so the name sits in the same spot on every card, which is
  // what makes a run of these read as one series.
  const attrY = panelTop + panelH - attrBlock + 44
  ctx.fillStyle = t.price
  ctx.fillRect(inX, attrY - 34, 52, 6)

  ctx.font = `700 34px ${SANS}`
  ctx.fillStyle = t.ink
  ctx.fillText(ellipsize(ctx, q.name, inW), inX, attrY + 14)

  ctx.font = `500 27px ${SANS}`
  ctx.fillStyle = t.inkSoft
  ctx.fillText(ellipsize(ctx, q.study, inW), inX, attrY + 54)
  ctx.fillText(ellipsize(ctx, q.area, inW), inX, attrY + 90)
}
