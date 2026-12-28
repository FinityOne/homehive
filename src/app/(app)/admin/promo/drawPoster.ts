/**
 * The poster, drawn.
 *
 * Canvas 2D rather than a screenshot library: the export has to be an exact
 * pixel size (1080×1350 is what Facebook serves uncropped in-feed), and
 * nothing in this repo rasterises DOM. It also keeps the dependency list
 * where it is.
 *
 * Everything *said* on the image is decided in src/lib/promoPoster.ts; this
 * file only decides where it sits. Two consequences worth knowing:
 *
 *  • Fonts must be loaded before the first stroke. Canvas does not wait for a
 *    webfont — it silently falls back and you get a poster in Times. Call
 *    `ensurePosterFonts()` and await it before `drawPoster`.
 *  • Photos must be same-origin, or `canvas.toBlob` throws SecurityError on a
 *    tainted canvas. `photoProxyUrl` routes every photo through our own
 *    origin for that reason.
 */

import type { PosterSpec, PosterSize } from '@/lib/promoPoster'

const SERIF = "'Fraunces', Georgia, serif"
const SANS = "'DM Sans', system-ui, sans-serif"

/** Same-origin URL for a listing photo, so the canvas stays exportable. */
export function photoProxyUrl(url: string): string {
  return `/api/admin/promo/photo?url=${encodeURIComponent(url)}`
}

/**
 * Canvas text does not trigger a webfont fetch, so every face the poster uses
 * is requested explicitly here and awaited. `document.fonts.load` resolves
 * (empty) rather than rejecting when a family is missing, so a blocked Google
 * Fonts request degrades to the fallback stack instead of failing the export.
 */
export async function ensurePosterFonts(): Promise<void> {
  const faces = [
    'italic 600 64px Fraunces',
    '600 40px "DM Sans"',
    '700 38px "DM Sans"',
    '500 26px "DM Sans"',
    '400 24px "DM Sans"',
  ]
  try {
    await Promise.all(faces.map(f => document.fonts.load(f)))
    await document.fonts.ready
  } catch { /* fallback stack is acceptable; never block the export */ }
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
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

/** Truncates with an ellipsis so a long name can never overrun its card. */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
  return `${s.trimEnd()}…`
}

/** Wraps on words, capped at `maxLines` with the last line ellipsized. */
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

/** Draws an image cropped to fill the box, centred — never stretched. */
function drawCover(
  ctx: CanvasRenderingContext2D, img: HTMLImageElement,
  x: number, y: number, w: number, h: number, r: number,
) {
  ctx.save()
  roundRect(ctx, x, y, w, h, r)
  ctx.clip()
  const scale = Math.max(w / img.width, h / img.height)
  const dw = img.width * scale
  const dh = img.height * scale
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  ctx.restore()
}

/** A pill, returning the width it consumed so chips can be laid out in a row. */
function chip(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  bg: string, ink: string,
): number {
  ctx.font = `600 20px ${SANS}`
  const tw = ctx.measureText(text).width
  const w = tw + 24
  const h = 32
  ctx.fillStyle = bg
  roundRect(ctx, x, y, w, h, 16)
  ctx.fill()
  ctx.fillStyle = ink
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + 12, y + h / 2 + 1)
  ctx.textBaseline = 'alphabetic'
  return w + 8
}

// ─── THE POSTER ───────────────────────────────────────────────────────────────

/**
 * Renders `spec` into `canvas` at `size`, using photos already loaded and
 * keyed by slug. A missing photo draws a tinted placeholder rather than a
 * hole, so an export never half-fails.
 */
export function drawPoster(
  canvas: HTMLCanvasElement,
  spec: PosterSpec,
  size: PosterSize,
  photos: Map<string, HTMLImageElement>,
  scale = 1,
) {
  const { w, h } = size
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  // Every coordinate below is a logical pixel (1080 wide); the export
  // resolution is applied once, here, so no layout constant had to move to
  // get a 2× file. See the note on `ExportScale` in src/lib/promoSpotlight.ts
  // for why 1080 is not enough to survive Facebook's re-encode.
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  const t = spec.theme

  const PAD = 64
  const innerW = w - PAD * 2

  ctx.fillStyle = t.bg
  ctx.fillRect(0, 0, w, h)

  // ── Header band ────────────────────────────────────────────────────────────
  // Deliberately lean. Every pixel the chrome takes comes out of the cards,
  // and a first render at 300px here squeezed three cards to 180px each —
  // which silently dropped the move-in date and the rooms-left chip off the
  // bottom of every card that had one.
  const bandH = size.key === 'portrait' ? 262 : 240
  ctx.fillStyle = t.band
  ctx.fillRect(0, 0, w, bandH)

  // One of three motifs, so two posters in the same colour way still differ.
  ctx.save()
  ctx.globalAlpha = 0.16
  ctx.fillStyle = t.bandAccent
  if (spec.motif === 1) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.arc(w - 60 - i * 86, bandH - 36, 34, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (spec.motif === 2) {
    for (let i = 0; i < 6; i++) {
      ctx.save()
      ctx.translate(w - 40 - i * 34, 0)
      ctx.rotate(0.35)
      ctx.fillRect(0, -40, 10, bandH + 80)
      ctx.restore()
    }
  } else {
    ctx.beginPath()
    ctx.arc(w - 90, 70, 120, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // Wordmark + date
  ctx.font = `italic 600 44px ${SERIF}`
  ctx.fillStyle = t.onBand
  ctx.fillText('HomeHive', PAD, 92)
  ctx.fillStyle = t.bandAccent
  ctx.beginPath()
  ctx.arc(PAD + ctx.measureText('HomeHive').width + 16, 80, 8, 0, Math.PI * 2)
  ctx.fill()

  ctx.font = `500 24px ${SANS}`
  ctx.fillStyle = t.onBand
  ctx.globalAlpha = 0.72
  ctx.textAlign = 'right'
  ctx.fillText(spec.dateLabel, w - PAD, 90)
  ctx.textAlign = 'left'
  ctx.globalAlpha = 1

  // The personalised greeting — the whole reason the band is this tall.
  ctx.font = `600 ${size.key === 'portrait' ? 46 : 42}px ${SANS}`
  ctx.fillStyle = t.onBand
  const greetLines = wrapLines(ctx, spec.greeting, innerW, 2)
  greetLines.forEach((l, i) => ctx.fillText(l, PAD, 172 + i * 52))

  // Gold rule under the greeting: the only gold on a light surface would be
  // illegible, so it lives inside the band.
  ctx.fillStyle = t.bandAccent
  ctx.fillRect(PAD, bandH - 42, 108, 7)

  // ── Headline block ─────────────────────────────────────────────────────────
  let y = bandH + 70
  ctx.font = `italic 600 ${size.key === 'portrait' ? 62 : 56}px ${SERIF}`
  ctx.fillStyle = t.ink
  for (const line of wrapLines(ctx, spec.headline, innerW, 2)) {
    ctx.fillText(line, PAD, y)
    y += size.key === 'portrait' ? 64 : 60
  }

  ctx.font = `400 27px ${SANS}`
  ctx.fillStyle = t.inkSoft
  for (const line of wrapLines(ctx, spec.subhead, innerW, 2)) {
    ctx.fillText(line, PAD, y + 8)
    y += 38
  }

  // ── Footer band (measured first: the cards get whatever is left) ───────────
  const footerH = 142
  const footerTop = h - footerH
  ctx.fillStyle = t.band
  ctx.fillRect(0, footerTop, w, footerH)

  const [footerLead, footerUrl] = splitFooter(spec.footer)
  ctx.font = `500 28px ${SANS}`
  ctx.fillStyle = t.onBand
  ctx.globalAlpha = 0.85
  ctx.fillText(footerLead, PAD, footerTop + 52)
  ctx.globalAlpha = 1
  ctx.font = `italic 600 50px ${SERIF}`
  ctx.fillStyle = t.bandAccent
  ctx.fillText(footerUrl, PAD, footerTop + 108)

  // ── Listing cards ─────────────────────────────────────────────────────────
  const cardsTop = y + 26
  const region = footerTop - 26 - cardsTop
  const n = Math.max(1, spec.cards.length)
  const gap = 18
  const cardH = Math.max(150, (region - gap * (n - 1)) / n)

  spec.cards.forEach((card, i) => {
    const cy = cardsTop + i * (cardH + gap)
    if (cy + cardH > footerTop - 8) return

    ctx.fillStyle = t.card
    roundRect(ctx, PAD, cy, innerW, cardH, 22)
    ctx.fill()
    ctx.strokeStyle = t.line
    ctx.lineWidth = 2
    roundRect(ctx, PAD, cy, innerW, cardH, 22)
    ctx.stroke()

    // Photo
    const photoSide = cardH - 36
    const px = PAD + 18
    const py = cy + 18
    const img = photos.get(card.slug)
    if (img) drawCover(ctx, img, px, py, photoSide, photoSide, 16)
    else {
      ctx.fillStyle = t.chipBg
      roundRect(ctx, px, py, photoSide, photoSide, 16)
      ctx.fill()
      ctx.fillStyle = t.chipInk
      ctx.font = `600 22px ${SANS}`
      ctx.textAlign = 'center'
      ctx.fillText('no photo', px + photoSide / 2, py + photoSide / 2 + 8)
      ctx.textAlign = 'left'
    }

    // Text column.
    //
    // Four cards on a 1350px canvas leaves each one about 150px of height, so
    // what gets drawn has to be decided by priority rather than by order: the
    // rows below are laid out strongest-first and the first one that does not
    // fit ends the card. That ordering is the whole point — rent, distance and
    // the flags (which carry "Opens Jan 15", the one fact that changes whether
    // a student should click at all) must survive a squeeze that drops the
    // square footage and the URL, not the other way round.
    const tx = px + photoSide + 26
    const tw = PAD + innerW - 24 - tx
    const compact = cardH < 195
    const bottom = cy + cardH - 12
    let ty = cy + (compact ? 42 : 56)

    /** Draws `fn` only if `h` pixels remain. Returns whether it drew. */
    const row = (h: number, fn: () => void): boolean => {
      if (ty + h > bottom) return false
      fn()
      ty += h
      return true
    }

    row(compact ? 34 : 44, () => {
      ctx.font = `600 ${compact ? 27 : 32}px ${SANS}`
      ctx.fillStyle = t.ink
      ctx.fillText(ellipsize(ctx, card.title, tw), tx, ty)
    })

    row(compact ? 34 : 38, () => {
      ctx.font = `700 ${compact ? 32 : 38}px ${SANS}`
      ctx.fillStyle = t.price
      ctx.fillText(card.price, tx, ty)
      const priceW = ctx.measureText(card.price).width
      ctx.font = `500 ${compact ? 20 : 22}px ${SANS}`
      ctx.fillStyle = t.inkSoft
      ctx.fillText(card.priceNote, tx + priceW + 8, ty)
    })

    // Distance and flags.
    //
    // At four cards there is not room for a proximity line AND a row of chips,
    // and the chips are where "Opens Jan 15" lives — the fact that decides
    // whether a student should click at all. So a squeezed card merges both
    // into one text line instead of dropping either: one 29px row that still
    // says everything, rather than two pretty ones where the second never
    // renders.
    if (compact) {
      const parts = [card.proximity ? `📍 ${card.proximity}` : null, ...card.flags].filter(Boolean)
      if (parts.length) {
        row(29, () => {
          ctx.font = `600 21px ${SANS}`
          ctx.fillStyle = t.ink
          ctx.fillText(ellipsize(ctx, parts.join(' · '), tw), tx, ty)
        })
      }
    } else {
      if (card.proximity) {
        row(34, () => {
          ctx.font = `600 25px ${SANS}`
          ctx.fillStyle = t.ink
          ctx.fillText(`📍 ${card.proximity}`, tx, ty)
        })
      }
      if (card.flags.length) {
        row(40, () => {
          let cx = tx
          for (const f of card.flags) {
            ctx.font = `600 20px ${SANS}`
            if (cx + ctx.measureText(f).width + 24 > tx + tw) break
            cx += chip(ctx, f, cx, ty - 24, t.chipBg, t.chipInk)
          }
        })
      }
    }

    if (card.commute) {
      row(30, () => {
        ctx.font = `400 23px ${SANS}`
        ctx.fillStyle = t.inkSoft
        ctx.fillText(ellipsize(ctx, `🚲 ${card.commute}`, tw), tx, ty)
      })
    }

    if (card.specs) {
      row(30, () => {
        ctx.font = `400 23px ${SANS}`
        ctx.fillStyle = t.inkSoft
        ctx.fillText(ellipsize(ctx, card.specs, tw), tx, ty)
      })
    }

    // The path, for the screenshot that gets re-shared without the caption.
    row(26, () => {
      ctx.font = `500 21px ${SANS}`
      ctx.fillStyle = t.inkSoft
      ctx.fillText(ellipsize(ctx, card.path, tw), tx, ty)
    })
  })

  // Reset, so a caller reusing the context is not silently scaled.
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

/** "Tour any of these → homehive.live" → lead + url, for two-tone footers. */
function splitFooter(footer: string): [string, string] {
  const i = footer.indexOf('→')
  if (i < 0) return [footer, 'homehive.live']
  return [footer.slice(0, i).trim(), footer.slice(i + 1).trim()]
}
