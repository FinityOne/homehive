import type { CSSProperties, ReactNode } from 'react'

/**
 * The skeleton primitives. Styling lives in `src/lib/loadingTheme.ts`; these
 * are just the shapes, so a page can build scaffolding with the same footprint
 * as the thing it is standing in for.
 *
 * Deliberately *not* `'use client'`: nothing here holds state or touches the
 * browser, so leaving the directive off lets the same components render inside
 * a server `loading.tsx` and inside a client page's own waiting state. One set
 * of scaffolding for both halves of the wait is the whole reason the two look
 * alike.
 *
 * The rule that makes this work: **a skeleton takes the size of the real
 * element, not a size of its own.** That is why width and height are props
 * here and not variants — a grey block that is almost the size of the card it
 * replaces still shifts the page when the data lands, and a layout that jumps
 * at the end of a wait undoes the reassurance the skeleton just bought.
 */

type Shape = 'box' | 'text' | 'title' | 'circle' | 'pill'

export function Skeleton({
  width, height, shape = 'box', radius, style, className = '',
}: {
  width?: number | string
  height?: number | string
  shape?: Shape
  /** Overrides the shape's own corner. */
  radius?: number | string
  style?: CSSProperties
  className?: string
}) {
  return (
    <span
      className={`hh-sk hh-sk--${shape} ${className}`.trim()}
      style={{
        width: width ?? '100%',
        ...(height != null ? { height } : null),
        ...(radius != null ? { borderRadius: radius } : null),
        ...style,
      }}
    />
  )
}

/**
 * A paragraph's worth of lines. The last one is short on purpose — a stack of
 * equal-length bars reads as a table, not as prose, and the ragged end is the
 * cheapest way to say "text is coming here".
 */
export function SkeletonText({
  lines = 3, width = '100%', gap = 8, lastWidth = '62%',
}: {
  lines?: number
  width?: number | string
  gap?: number
  lastWidth?: number | string
}) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap }}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          shape="text"
          width={i === lines - 1 && lines > 1 ? lastWidth : width}
        />
      ))}
    </span>
  )
}

export function SkeletonCircle({ size = 36 }: { size?: number }) {
  return <Skeleton shape="circle" width={size} height={size} />
}

/**
 * Wraps a run of skeletons and is the single place the wait is announced.
 *
 * Assistive tech hears one sentence — "Loading leads" — rather than a reading
 * of forty anonymous grey boxes, which is what happens when each primitive
 * carries its own label. `aria-busy` lets a screen reader hold off on
 * re-announcing the region until the real content replaces it.
 *
 * It also carries the 120ms fade-in, so a wait that resolves immediately never
 * paints scaffolding at all.
 */
export function SkeletonRegion({
  label, children, style, className = '',
}: {
  /** What is being waited on, phrased for a screen reader: "your leads". */
  label: string
  children: ReactNode
  style?: CSSProperties
  className?: string
}) {
  return (
    <div
      className={`hh-sk-region ${className}`.trim()}
      style={style}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span style={{
        position: 'absolute', width: 1, height: 1, padding: 0, margin: -1,
        overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0,
      }}>
        Loading {label}…
      </span>
      {children}
    </div>
  )
}

/**
 * For actions, never for arrivals — a button that has been pressed and is
 * waiting on the server. An arrival gets a skeleton, because a skeleton says
 * *what* is coming; a spinner only says that something is.
 */
export function Spinner({ size = 14 }: { size?: number }) {
  return (
    <span
      className="hh-spinner"
      style={size === 14 ? undefined : { width: size, height: size }}
      aria-hidden="true"
    />
  )
}
