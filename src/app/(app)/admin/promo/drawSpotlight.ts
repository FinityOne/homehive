/**
 * The spotlight, drawn.
 *
 * Same contract as `drawPoster.ts` — Canvas 2D, exact pixel sizes, fonts
 * awaited before the first stroke, photos same-origin so `toBlob` does not
 * throw on a tainted canvas — but a different composition, because a
 * spotlight has one subject instead of four. The photograph is the post: it
 * takes the top half full-bleed, and everything else is a caption to it.
 *
 * Two things here are not obvious.
 *
 * **Scale.** Every coordinate below is in *logical* pixels (1080 wide), and
 * the device scale is applied once as a transform. Facebook re-encodes every
 * upload; a 1080px source comes back with visible ringing on 20px type, and
 * the identical poster rendered at 2160 survives the same pass because the
 * re-encode is downscaling rather than guessing. So the export is 2× by
 * default and nothing in the layout had to change to get there.
 *
 * **The scrim.** Badge pills and the wordmark sit *on* the photograph, whose
 * brightness is unknown — a white kitchen makes white text invisible. Every
 * overlay is therefore drawn on a gradient scrim rather than straight onto
 * the image. That is a correctness measure, not a style one: the alternative
 * is a verified badge that disappears on exactly the bright, well-lit photos
 * most worth spotlighting.
 */

import { PHOTOS_COMING_SOON, placeholderTheme } from '@/lib/listingPlaceholder'
import type { SpotlightSpec, SpotlightSize } from '@/lib/promoSpotlight'

const SERIF = "'Fraunces', Georgia, serif"
const SANS = "'DM Sans', system-ui, sans-serif"

// ─── PRIMITIVES ───────────────────────────────────────────────────────────────

/**
 * The vertical space one line of `font` actually occupies.
 *
 * This exists because the first version of the detail panel advanced its
 * cursor by hand-tuned baseline deltas — 40px between the landlord byline and
 * a 72px rent figure — and a 72px figure has roughly 54px of ascent above its
 * baseline. The rent therefore climbed into the line above it on every
 * spotlight that had a landlord name, which is most of them. Measuring the em
 * box instead makes an overlap impossible unless a gap is written negative.
 *
 * `fontBoundingBox*` is the right metric (it is the face's own line box, not
 * this string's ink) but it is absent on older engines and on the recording
 * context `verify:spotlight` draws into, so there is a proportional fallback.
 * Both are clamped: a display face with freakish vertical metrics should not
 * be able to push the facts list off the bottom of the poster.
 */
function fontBox(ctx: CanvasRenderingContext2D, font: string): {
  ascent: number; descent: number; height: number
} {
  const prev = ctx.font
  ctx.font = font
  const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16)
  const m = ctx.measureText('Hg$1,') as TextMetrics
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
  const ascent = clamp(m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || px * 0.86, px * 0.74, px * 1.12)
  const descent = clamp(m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || px * 0.26, px * 0.14, px * 0.34)
  ctx.font = prev
  return { ascent, descent, height: ascent + descent }
}

/** `#RRGGBB` at an alpha, for the placeholder scene's glows. */
function rgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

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

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width <= maxW) { line = next; continue }
    if (line) lines.push(line)
    line = w
    if (lines.length === maxLines) break
  }
  if (lines.length < maxLines && line) lines.push(line)
  if (lines.length === maxLines) lines[maxLines - 1] = ellipsize(ctx, lines[maxLines - 1], maxW)
  return lines
}

/** Cropped to fill, centred — never stretched. */
function drawCover(
  ctx: CanvasRenderingContext2D, img: HTMLImageElement,
  x: number, y: number, w: number, h: number,
) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  const scale = Math.max(w / img.width, h / img.height)
  const dw = img.width * scale
  const dh = img.height * scale
  // Biased upward: a listing photo's subject is the building, and centring a
  // wide photo in a tall box crops the roof off in favour of the driveway.
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) * 0.35, dw, dh)
  ctx.restore()
}

/** A filled pill. Returns the width consumed, so pills can be laid in a row. */
function pill(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  bg: string, ink: string, size = 24,
): number {
  ctx.font = `700 ${size}px ${SANS}`
  const tw = ctx.measureText(text).width
  const padX = size * 0.75
  const w = tw + padX * 2
  const h = size * 1.85
  ctx.fillStyle = bg
  roundRect(ctx, x, y, w, h, h / 2)
  ctx.fill()
  ctx.fillStyle = ink
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + padX, y + h / 2 + 1)
  ctx.textBaseline = 'alphabetic'
  return w + 12
}

/** An outlined chip, for amenity tags that must not outshout the facts. */
function outlineChip(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  stroke: string, ink: string,
): number {
  ctx.font = `600 22px ${SANS}`
  const w = ctx.measureText(text).width + 32
  const h = 42
  ctx.strokeStyle = stroke
  ctx.lineWidth = 2
  roundRect(ctx, x, y, w, h, 21)
  ctx.stroke()
  ctx.fillStyle = ink
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + 16, y + h / 2 + 1)
  ctx.textBaseline = 'alphabetic'
  return w + 10
}

// ─── THE PHOTO-LESS HERO ──────────────────────────────────────────────────────

/**
 * The scene a listing with no photographs gets in place of one.
 *
 * This is a canvas port of `PhotoPlaceholder.tsx`, drawn from the same theme
 * (`placeholderTheme(slug)`) and in the same 400×300 coordinate space, scaled
 * to cover exactly as that component's `preserveAspectRatio="xMidYMid slice"`
 * does. Same slug, same picture — so the image an admin pastes into a group
 * is the one a student sees when they tap the link, rather than two different
 * apologies for the same missing photograph.
 *
 * It is architectural line-work and it is captioned, for the reason set out
 * at the top of `src/lib/listingPlaceholder.ts`: a generated or stock
 * interior on a promo post is a bait-and-switch, and a flat grey rectangle is
 * the easiest thing in a feed to scroll past. Nothing here is a picture *of*
 * this home, and the listing's name is never drawn into the scene.
 */
function drawPlaceholderScene(
  ctx: CanvasRenderingContext2D, slug: string,
  x: number, y: number, w: number, h: number,
) {
  const p = placeholderTheme(slug)

  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()

  // The wash, at the theme's angle so two posters are not the same picture.
  const rad = (p.angle * Math.PI) / 180
  const cx = x + w / 2
  const cy = y + h / 2
  const reach = (Math.abs(Math.cos(rad)) * w + Math.abs(Math.sin(rad)) * h) / 2
  const wash = ctx.createLinearGradient(
    cx - Math.cos(rad) * reach, cy - Math.sin(rad) * reach,
    cx + Math.cos(rad) * reach, cy + Math.sin(rad) * reach,
  )
  wash.addColorStop(0, p.from)
  wash.addColorStop(1, p.to)
  ctx.fillStyle = wash
  ctx.fillRect(x, y, w, h)

  // Into the SVG's coordinate space, cover-scaled.
  const s = Math.max(w / 400, h / 300)
  ctx.translate(x + (w - 400 * s) / 2, y + (h - 300 * s) / 2)
  ctx.scale(s, s)

  // Low desert sun: the one warm thing in the picture, and the reason the
  // frame reads as evening rather than as a failed image.
  const sun = ctx.createRadialGradient(306, 92, 0, 306, 92, 96)
  sun.addColorStop(0, rgba(p.accent, 0.85))
  sun.addColorStop(0.55, rgba(p.accent, 0.22))
  sun.addColorStop(1, rgba(p.accent, 0))
  ctx.fillStyle = sun
  ctx.beginPath()
  ctx.arc(306, 92, 96, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = rgba(p.accent, 0.55)
  ctx.beginPath()
  ctx.arc(306, 92, 17, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = p.line
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  /** One stroked polyline in scene coordinates. */
  const path = (pts: [number, number][], alpha = 1, width = 2) => {
    ctx.globalAlpha = alpha
    ctx.lineWidth = width
    ctx.beginPath()
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)))
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  // The neighbourhood behind the home.
  path([[-10, 196], [58, 150], [126, 196]], 0.45)
  path([[126, 196], [196, 146], [266, 196]], 0.35)

  // The house: walls, pitched roof, door, two windows. Generic on purpose.
  path([[96, 206], [96, 140], [176, 92], [256, 140], [256, 206]])
  path([[70, 140], [176, 76], [282, 140]], 1, 2.4)
  path([[160, 206], [160, 162], [196, 162], [196, 206]])
  for (const wx of [112, 212]) {
    ctx.globalAlpha = 1
    ctx.lineWidth = 2
    roundRect(ctx, wx, 150, 30, 26, 2)
    ctx.stroke()
    path([[wx + 15, 150], [wx + 15, 176]], 0.6)
    path([[wx, 163], [wx + 30, 163]], 0.6)
  }

  // Ground line, and a hint of planting so the house is somewhere.
  path([[-10, 206], [410, 206]], 0.7)
  path([[318, 206], [318, 176]], 0.5)
  ctx.globalAlpha = 0.5
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(318, 184)
  ctx.bezierCurveTo(330, 176, 338, 168, 340, 156)
  ctx.moveTo(318, 184)
  ctx.bezierCurveTo(306, 176, 298, 168, 296, 156)
  ctx.stroke()
  ctx.globalAlpha = 0.4
  ctx.beginPath()
  ctx.moveTo(44, 206)
  ctx.lineTo(44, 188)
  ctx.moveTo(44, 194)
  ctx.bezierCurveTo(52, 188, 56, 182, 57, 174)
  ctx.stroke()
  ctx.globalAlpha = 1

  // The lit window: the single filled shape, and the whole reason the scene
  // reads as a home somebody lives in.
  ctx.fillStyle = rgba(p.accent, 0.3)
  roundRect(ctx, 212, 150, 30, 26, 2)
  ctx.fill()

  ctx.restore()
}

/**
 * "Photos coming soon", on its own scrim.
 *
 * The caption is not decoration: without it the scene is a drawing of a house
 * sitting where a photograph belongs, and somebody will read it as the home.
 * The wording is `PHOTOS_COMING_SOON` from the shared module and nothing else
 * — it promises no date, because we do not have one.
 */
function drawPhotoCaption(
  ctx: CanvasRenderingContext2D, text: string, centreX: number, bottomY: number,
) {
  const font = `600 28px ${SANS}`
  ctx.font = font
  const box = fontBox(ctx, font)
  const padX = 26
  const h = Math.round(box.height + 26)
  const w = ctx.measureText(text).width + padX * 2
  const x = centreX - w / 2
  const yTop = bottomY - h

  ctx.fillStyle = 'rgba(22,10,14,0.72)'
  roundRect(ctx, x, yTop, w, h, h / 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(251,247,241,0.22)'
  ctx.lineWidth = 2
  roundRect(ctx, x, yTop, w, h, h / 2)
  ctx.stroke()

  ctx.fillStyle = '#FBF7F1'
  ctx.fillText(text, x + padX, yTop + (h - box.height) / 2 + box.ascent)
}

// ─── THE SPOTLIGHT ────────────────────────────────────────────────────────────

/**
 * Renders `spec` into `canvas` at `size`, at `scale` device pixels per
 * logical pixel.
 *
 * `cover` is the already-loaded listing photograph. It is allowed to be null
 * — the placeholder below draws a branded panel rather than a hole — but
 * `verifyListing` will not have passed, so a spotlight in that state carries
 * no badge.
 */
export function drawSpotlight(
  canvas: HTMLCanvasElement,
  spec: SpotlightSpec,
  size: SpotlightSize,
  cover: HTMLImageElement | null,
  scale = 1,
) {
  const { w, h } = size
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // Everything below is written in logical pixels; this is the only place
  // the export resolution is mentioned.
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'

  const t = spec.theme
  const PAD = 56
  const innerW = w - PAD * 2

  ctx.fillStyle = t.bg
  ctx.fillRect(0, 0, w, h)

  // ── Hero photograph ───────────────────────────────────────────────────────
  // A story is tall enough to give the photo more of the frame; a square is
  // not, and the detail block is what has to survive.
  const heroH = size.key === 'story' ? Math.round(h * 0.52)
    : size.key === 'square' ? Math.round(h * 0.42)
      : Math.round(h * 0.50)

  // A listing with no photograph is still postable — an admin doing a
  // landlord a favour should not be blocked by an upload the landlord has not
  // got round to. What it cannot have is the verified badge (`verifyListing`
  // requires a real photo) and it must say, on the image, that the picture is
  // not the home.
  if (cover) {
    drawCover(ctx, cover, 0, 0, w, heroH)
  } else {
    drawPlaceholderScene(ctx, spec.slug, 0, 0, w, heroH)
  }

  // Top scrim — the wordmark and the badges live here and the photo under
  // them could be anything.
  const topScrim = ctx.createLinearGradient(0, 0, 0, 240)
  topScrim.addColorStop(0, 'rgba(0,0,0,0.62)')
  topScrim.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = topScrim
  ctx.fillRect(0, 0, w, 240)

  // Bottom scrim — the photo meets the detail panel here, and an abrupt edge
  // over a busy photo reads as two images pasted together.
  const botScrim = ctx.createLinearGradient(0, heroH - 160, 0, heroH)
  botScrim.addColorStop(0, 'rgba(0,0,0,0)')
  botScrim.addColorStop(1, 'rgba(0,0,0,0.45)')
  ctx.fillStyle = botScrim
  ctx.fillRect(0, heroH - 160, w, 160)

  // Wordmark
  ctx.font = `italic 600 42px ${SERIF}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText('HomeHive', PAD, 74)
  ctx.fillStyle = t.bandAccent
  ctx.beginPath()
  ctx.arc(PAD + ctx.measureText('HomeHive').width + 14, 62, 7, 0, Math.PI * 2)
  ctx.fill()

  ctx.font = `500 22px ${SANS}`
  ctx.fillStyle = '#FFFFFF'
  ctx.globalAlpha = 0.78
  ctx.textAlign = 'right'
  ctx.fillText(spec.dateLabel, w - PAD, 72)
  ctx.textAlign = 'left'
  ctx.globalAlpha = 1

  // ── Badges, over the photo ────────────────────────────────────────────────
  // Gold fills, dark ink. Gold is 1.6:1 on cream and would be illegible as
  // text on a light surface, but as a pill *fill* carrying near-black type it
  // is the loudest, most legible thing on the poster — which is what a
  // verified badge is for.
  let bx = PAD
  const badgeY = heroH - 108
  if (spec.verified) {
    bx += pill(ctx, `✓  ${spec.badgeLabel.toUpperCase()}`, bx, badgeY, t.bandAccent, '#1F1517', 26)
  }
  if (spec.featured) {
    bx += pill(ctx, '★  FEATURED', bx, badgeY, '#8C1D40', '#FFFFFF', 26)
  }

  // The "photos coming soon" caption. It sits at the foot of the frame, where
  // a card's caption pill sits on the site — except when a badge is already
  // there (a photo-less listing can still be featured), in which case it
  // moves up to clear it rather than printing through it.
  if (!cover) {
    const hasBadge = spec.verified || spec.featured
    drawPhotoCaption(ctx, PHOTOS_COMING_SOON, w / 2, hasBadge ? badgeY - 24 : heroH - 20)
  }

  // ── Detail panel ──────────────────────────────────────────────────────────
  //
  // Two things make this section longer than it looks like it should be.
  //
  // **Every row is placed by its em box**, not by a hand-tuned baseline
  // delta: `top` is the top of the box, the baseline is `top + ascent`, and
  // the next row starts at `top + height + gap`. See the note on `fontBox`
  // for the bug that bought that — the rent printed straight through the
  // landlord's name on every spotlight that named a landlord.
  //
  // **The panel is budgeted before it is drawn.** Measuring alone only moves
  // the collision: on a square frame with a name that wraps to two lines,
  // honest spacing ran the facts list down to nothing, and the poster lost
  // "Utilities included", "Available now" and the distance to campus while
  // the rent sat in a comfortable pool of white. So the heights are totalled
  // first, the discretionary gaps take the strain, and the two things the
  // panel can live without — the amenity chips, then the third row of facts
  // — are given up in that order. What it will not give up is a fact the
  // listing actually has while there is any room left to print it.
  const kindFont = `700 24px ${SANS}`
  const titleFont = `italic 600 ${size.key === 'square' ? 52 : 58}px ${SERIF}`
  const bylineFont = `400 24px ${SANS}`
  const priceFont = `700 ${size.key === 'square' ? 62 : 70}px ${SANS}`
  const noteFont = `500 28px ${SANS}`
  const factFont = `500 25px ${SANS}`

  const kindBox = fontBox(ctx, kindFont)
  const titleBox = fontBox(ctx, titleFont)
  const bylineBox = fontBox(ctx, bylineFont)
  const priceBox = fontBox(ctx, priceFont)
  const factBox = fontBox(ctx, factFont)

  const TITLE_LEAD = 2
  const CHIP_H = 42
  // A rent figure is a currency sign, digits and a comma: nothing descends,
  // so reserving its full box under it costs the facts list a row it can see.
  const priceH = priceBox.ascent + Math.round(priceBox.descent * 0.4)
  const rowH = Math.round(factBox.height + 16)

  ctx.font = titleFont
  const titleLines = wrapLines(ctx, spec.title, innerW, size.key === 'square' ? 2 : 3)

  const footerH = size.key === 'story' ? 150 : 132
  const footerTop = h - footerH
  const panelTop = heroH + 34
  // 30px of clear air between the last thing on the panel and the band.
  const panelBottom = footerTop - 30

  const fixedH =
    kindBox.height +
    titleLines.length * titleBox.height + (titleLines.length - 1) * TITLE_LEAD +
    (spec.landlordLine ? bylineBox.height : 0) +
    priceH

  /** The gaps, at full size. Everything here is allowed to be squeezed. */
  const GAPS = { kind: 10, byline: 8, price: 14, rule: 20, afterRule: 28, chips: 8 }

  // In descending order of what we would rather keep. The first plan whose
  // content fits with its gaps squeezed to 45% is the one that is drawn.
  const wantRows = Math.min(Math.ceil(spec.facts.length / 2), 3)
  const plans: { rows: number; chips: boolean }[] = []
  for (const rows of [wantRows, 2, 1, 0]) {
    if (rows > wantRows) continue
    if (spec.highlights.length) plans.push({ rows, chips: true })
    plans.push({ rows, chips: false })
  }
  const gapsFor = (p: { chips: boolean }) =>
    GAPS.kind + (spec.landlordLine ? GAPS.byline : 0) + GAPS.price + GAPS.rule +
    GAPS.afterRule + (p.chips ? GAPS.chips : 0)
  const heightFor = (p: { rows: number; chips: boolean }) =>
    fixedH + p.rows * rowH + (p.chips ? CHIP_H : 0)

  const room = panelBottom - panelTop
  const plan = plans.find(p => heightFor(p) + gapsFor(p) * 0.45 <= room) ?? plans[plans.length - 1]
  // 1.6 at the top end so a story frame's extra height goes into the rhythm
  // rather than into one dead band above the footer.
  const squeeze = Math.min(1.6, Math.max(0.45, (room - heightFor(plan)) / gapsFor(plan)))
  const gap = (k: keyof typeof GAPS) => Math.round(GAPS[k] * squeeze)

  let top = panelTop

  // Kind — above the name, because "sublease" or "room in a house" changes
  // how the rent underneath it should be read.
  ctx.font = kindFont
  ctx.fillStyle = t.price
  ctx.fillText(spec.kind.toUpperCase(), PAD, top + kindBox.ascent)
  top += kindBox.height + gap('kind')

  // Name. Three lines where the frame has the room for them: the title is
  // trimmed by the spec, and ellipsizing it a second time mid-word — "Near
  // A…" — loses the one word a student searches the group for.
  ctx.font = titleFont
  ctx.fillStyle = t.ink
  titleLines.forEach((l, i) => {
    ctx.fillText(l, PAD, top + i * (titleBox.height + TITLE_LEAD) + titleBox.ascent)
  })
  top += titleLines.length * titleBox.height + (titleLines.length - 1) * TITLE_LEAD

  if (spec.landlordLine) {
    top += gap('byline')
    ctx.font = bylineFont
    ctx.fillStyle = t.inkSoft
    ctx.fillText(ellipsize(ctx, spec.landlordLine, innerW), PAD, top + bylineBox.ascent)
    top += bylineBox.height
  }

  // Rent — the single largest thing on the panel, and the line the old
  // layout collided with. `/mo` sits on the rent's baseline, not its box.
  top += gap('price')
  const priceBase = top + priceBox.ascent
  ctx.font = priceFont
  ctx.fillStyle = t.price
  ctx.fillText(spec.price, PAD, priceBase)
  const priceW = ctx.measureText(spec.price).width
  ctx.font = noteFont
  ctx.fillStyle = t.inkSoft
  ctx.fillText(spec.priceNote, PAD + priceW + 14, priceBase)
  top += priceH

  top += gap('rule')
  ctx.strokeStyle = t.line
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(PAD, top)
  ctx.lineTo(PAD + innerW, top)
  ctx.stroke()
  top += gap('afterRule')
  let y = top

  // ── Facts, two columns ────────────────────────────────────────────────────
  //
  // Two columns rather than one because the single-column version ran out of
  // vertical room at five facts and silently dropped "Utilities included" —
  // and the renderer must never be the thing that decides a listing's best
  // feature is not worth mentioning.
  const colW = (innerW - 28) / 2
  // The plan above said how many rows there is room for; this is the
  // backstop, and it asks the only question that matters — does the last
  // row's ink clear the footer band — rather than re-deriving a row budget
  // from a cursor the rounded gaps have already nudged. Dividing instead
  // cost a whole row to a one-pixel rounding, which is how the square frame
  // lost half its facts.
  const clearsBand = (rows: number) =>
    y + Math.max(0, rows - 1) * rowH + factBox.height <= footerTop - 8
  let factRows = plan.rows
  while (factRows > 0 && !clearsBand(factRows)) factRows--
  const factCap = Math.min(spec.facts.length, factRows * 2)

  ctx.font = factFont
  spec.facts.slice(0, factCap).forEach((f, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const fx = PAD + col * (colW + 28)
    const fy = y + row * rowH + factBox.ascent
    ctx.fillStyle = t.ink
    ctx.fillText(ellipsize(ctx, `${f.icon}  ${f.text}`, colW), fx, fy)
  })
  y += Math.ceil(factCap / 2) * rowH

  // ── Amenity chips, if the plan kept them ──────────────────────────────────
  if (plan.chips && spec.highlights.length && y + gap('chips') + CHIP_H <= panelBottom + 4) {
    y += gap('chips')
    let cx = PAD
    for (const tag of spec.highlights) {
      ctx.font = `600 22px ${SANS}`
      if (cx + ctx.measureText(tag).width + 32 > PAD + innerW) break
      cx += outlineChip(ctx, tag, cx, y, t.line, t.inkSoft)
    }
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  ctx.fillStyle = t.band
  ctx.fillRect(0, footerTop, w, footerH)

  // Both lines are centred in the band as one block, so the band's padding is
  // even top and bottom at every frame size rather than at the one it was
  // eyeballed on.
  const leadFont = `500 25px ${SANS}`
  const urlFont = `italic 600 ${size.key === 'story' ? 44 : 40}px ${SERIF}`
  const leadBox = fontBox(ctx, leadFont)
  const urlBox = fontBox(ctx, urlFont)
  const FOOT_GAP = 12
  let fy = footerTop + (footerH - (leadBox.height + FOOT_GAP + urlBox.height)) / 2

  ctx.font = leadFont
  ctx.fillStyle = t.onBand
  ctx.globalAlpha = 0.82
  ctx.fillText('Photos, details and tours →', PAD, fy + leadBox.ascent)
  ctx.globalAlpha = 1
  fy += leadBox.height + FOOT_GAP

  // The path, for the screenshot that gets re-shared without the caption.
  ctx.font = urlFont
  ctx.fillStyle = t.bandAccent
  ctx.fillText(ellipsize(ctx, spec.path, innerW), PAD, fy + urlBox.ascent)

  // Reset, so a caller reusing the context is not silently scaled.
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}
