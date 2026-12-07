'use client'

/**
 * A QR code, rendered as inline SVG.
 *
 * Inline rather than an `<img>` of a data URI for one reason that only matters
 * on this feature: these end up on paper. An inline SVG is part of the print
 * document, so the browser rasterises it at the printer's resolution; an image
 * element with a data URI is scaled by the layout engine first and can come out
 * of a 600dpi printer with soft module edges, which is the difference between a
 * code that scans off a wall and one that does not.
 *
 * `encodeQr` throws on a payload too long for the largest symbol it supports.
 * That is deliberate upstream, and it is caught here: a page that fails to
 * render is worse than a page that says which link is too long, and both are
 * better than a flyer with a truncated code on it.
 */
import { useMemo } from 'react'
import { encodeQr, qrToSvg, type Ecc } from '@/lib/qr'

export default function QrCode({
  text, size = 160, ecc = 'M', quiet = 4, dark = '#000000', light = '#ffffff', title,
}: {
  text: string
  /** Rendered edge length in CSS pixels, quiet zone included. */
  size?: number
  ecc?: Ecc
  quiet?: number
  dark?: string
  light?: string
  title?: string
}) {
  const result = useMemo(() => {
    try {
      const sym = encodeQr(text, { ecc })
      return { svg: qrToSvg(sym, { px: size, quiet, dark, light }), version: sym.version, error: null as string | null }
    } catch (e) {
      return { svg: null, version: 0, error: e instanceof Error ? e.message : 'Could not encode' }
    }
  }, [text, size, ecc, quiet, dark, light])

  if (result.error) {
    return (
      <div
        style={{
          width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: '1.5px dashed #fecdd3', borderRadius: 8, background: '#fff1f2',
          color: '#9f1239', fontSize: 11, textAlign: 'center', padding: 8, lineHeight: 1.4,
        }}
        title={result.error}
      >
        {result.error}
      </div>
    )
  }

  return (
    <div
      aria-label={title ?? `QR code for ${text}`}
      title={title ?? text}
      style={{ width: size, height: size, lineHeight: 0 }}
      // The SVG is built from a validated symbol and carries no user text —
      // only rectangles — so there is nothing here for markup to escape.
      dangerouslySetInnerHTML={{ __html: result.svg! }}
    />
  )
}
