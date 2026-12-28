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

import type { SpotlightSpec, SpotlightSize } from '@/lib/promoSpotlight'

const SERIF = "'Fraunces', Georgia, serif"
const SANS = "'DM Sans', system-ui, sans-serif"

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
    : size.key === 'square' ? Math.round(h * 0.46)
      : Math.round(h * 0.50)

  if (cover) {
    drawCover(ctx, cover, 0, 0, w, heroH)
  } else {
    ctx.fillStyle = t.band
    ctx.fillRect(0, 0, w, heroH)
    ctx.fillStyle = t.bandAccent
    ctx.globalAlpha = 0.18
    ctx.beginPath()
    ctx.arc(w - 120, heroH - 120, 180, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.font = `600 28px ${SANS}`
    ctx.fillStyle = t.onBand
    ctx.globalAlpha = 0.6
    ctx.textAlign = 'center'
    ctx.fillText('Photo coming soon', w / 2, heroH / 2)
    ctx.textAlign = 'left'
    ctx.globalAlpha = 1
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

  // ── Detail panel ──────────────────────────────────────────────────────────
  let y = heroH + 56

  // Kind — above the name, because "sublease" or "room in a house" changes
  // how the rent underneath it should be read.
  ctx.font = `700 24px ${SANS}`
  ctx.fillStyle = t.price
  ctx.fillText(spec.kind.toUpperCase(), PAD, y)
  y += 44

  // Name
  ctx.font = `italic 600 ${size.key === 'square' ? 54 : 60}px ${SERIF}`
  ctx.fillStyle = t.ink
  for (const l of wrapLines(ctx, spec.title, innerW, 2)) {
    ctx.fillText(l, PAD, y)
    y += size.key === 'square' ? 58 : 64
  }

  if (spec.landlordLine) {
    ctx.font = `400 24px ${SANS}`
    ctx.fillStyle = t.inkSoft
    ctx.fillText(ellipsize(ctx, spec.landlordLine, innerW), PAD, y + 4)
    y += 40
  }

  // Rent — the single largest thing on the panel.
  y += 18
  ctx.font = `700 ${size.key === 'square' ? 64 : 72}px ${SANS}`
  ctx.fillStyle = t.price
  ctx.fillText(spec.price, PAD, y)
  const priceW = ctx.measureText(spec.price).width
  ctx.font = `500 28px ${SANS}`
  ctx.fillStyle = t.inkSoft
  ctx.fillText(spec.priceNote, PAD + priceW + 12, y)
  y += 40

  ctx.strokeStyle = t.line
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(PAD, y)
  ctx.lineTo(PAD + innerW, y)
  ctx.stroke()
  y += 44

  // ── Footer band, measured first: the facts get what is left ───────────────
  const footerH = size.key === 'story' ? 150 : 132
  const footerTop = h - footerH

  // ── Facts, two columns ────────────────────────────────────────────────────
  //
  // Two columns rather than one because the single-column version ran out of
  // vertical room at five facts and silently dropped "Utilities included" —
  // and the renderer must never be the thing that decides a listing's best
  // feature is not worth mentioning. The row budget is computed against the
  // footer so a squeeze shortens the list visibly rather than drawing over
  // the URL.
  const colW = (innerW - 28) / 2
  const rowH = 46
  const factRows = Math.max(0, Math.floor((footerTop - 46 - y) / rowH))
  const factCap = Math.min(spec.facts.length, factRows * 2)

  ctx.font = `500 25px ${SANS}`
  spec.facts.slice(0, factCap).forEach((f, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const fx = PAD + col * (colW + 28)
    const fy = y + row * rowH
    ctx.fillStyle = t.ink
    ctx.fillText(ellipsize(ctx, `${f.icon}  ${f.text}`, colW), fx, fy)
  })
  y += Math.ceil(factCap / 2) * rowH + 6

  // ── Amenity chips, if anything is left ────────────────────────────────────
  if (spec.highlights.length && y + 52 < footerTop - 30) {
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

  ctx.font = `500 25px ${SANS}`
  ctx.fillStyle = t.onBand
  ctx.globalAlpha = 0.82
  ctx.fillText('Photos, details and tours →', PAD, footerTop + 52)
  ctx.globalAlpha = 1

  // The path, for the screenshot that gets re-shared without the caption.
  ctx.font = `italic 600 ${size.key === 'story' ? 44 : 40}px ${SERIF}`
  ctx.fillStyle = t.bandAccent
  ctx.fillText(ellipsize(ctx, spec.path, innerW), PAD, footerTop + 104)

  // Reset, so a caller reusing the context is not silently scaled.
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}
