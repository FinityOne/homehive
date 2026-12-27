/**
 * The drawn scene a listing shows in place of photographs it does not have.
 *
 * Presentation only — every rule about *when* this appears and *what it may
 * say* lives in `src/lib/listingPlaceholder.ts`, which the verify script
 * reads. Deliberately line-work on a warm wash rather than a photograph: see
 * the note at the top of that file for why a generated interior is not an
 * option here.
 *
 * No hooks and no browser APIs, so it renders on the server and keeps the
 * public pages prerendered (see the public-page-perf rules).
 */
import { PHOTOS_COMING_SOON, placeholderTheme } from '@/lib/listingPlaceholder'

type Variant =
  | 'card'   // a listing card in a grid
  | 'hero'   // the gallery hero on the listing page
  | 'tile'   // a small recommendation card
  | 'thumb'  // too small for type: scene only
  | 'stage'  // the full-bleed immersive stage

export default function PhotoPlaceholder({
  slug,
  name,
  variant = 'card',
  caption = PHOTOS_COMING_SOON,
}: {
  slug: string
  /** Used for the accessible label only — never drawn, so the scene can never
   *  be read as a picture *of* this home. */
  name: string
  variant?: Variant
  caption?: string | null
}) {
  const t = placeholderTheme(slug)
  // Ids must be unique per instance: two <defs> sharing an id on one page and
  // the second gradient silently takes the first one's stops.
  const uid = `ph-${variant}-${slug.replace(/[^a-z0-9]/gi, '')}`
  // A caption needs room for the type to breathe; under ~110px tall it would
  // crowd the scene, so the thumb draws nothing but the scene.
  const showCaption = variant !== 'thumb' && !!caption
  const big = variant === 'hero' || variant === 'stage'
  const pill = variant === 'card'

  return (
    <div
      className={`hh-ph hh-ph--${variant}`}
      role="img"
      aria-label={`${name} — ${caption || 'no photos yet'}`}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: t.from }}
    >
      <svg
        viewBox="0 0 400 300"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
      >
        <defs>
          <linearGradient id={`${uid}-wash`} gradientTransform={`rotate(${t.angle} 0.5 0.5)`}>
            <stop offset="0%" stopColor={t.from} />
            <stop offset="100%" stopColor={t.to} />
          </linearGradient>
          <radialGradient id={`${uid}-sun`}>
            <stop offset="0%" stopColor={t.accent} stopOpacity="0.85" />
            <stop offset="55%" stopColor={t.accent} stopOpacity="0.22" />
            <stop offset="100%" stopColor={t.accent} stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="400" height="300" fill={`url(#${uid}-wash)`} />

        {/* Low desert sun. The one warm thing in the picture, and the reason
            the card reads as evening rather than as a failed image. */}
        <circle cx="306" cy="92" r="96" fill={`url(#${uid}-sun)`} />
        <circle cx="306" cy="92" r="17" fill={t.accent} opacity="0.55" />

        <g fill="none" stroke={t.line} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {/* Back roofline — the neighbourhood behind the home. */}
          <path d="M-10 196 L58 150 L126 196" opacity="0.45" />
          <path d="M126 196 L196 146 L266 196" opacity="0.35" />

          {/* The house: pitched roof, door, two windows. Drawn, not traced —
              the proportions are generic on purpose. */}
          <path d="M96 206 L96 140 L176 92 L256 140 L256 206" />
          <path d="M70 140 L176 76 L282 140" strokeWidth="2.4" />
          <path d="M160 206 L160 162 L196 162 L196 206" />
          <rect x="112" y="150" width="30" height="26" rx="2" />
          <rect x="212" y="150" width="30" height="26" rx="2" />
          <path d="M127 150 L127 176 M112 163 L142 163" opacity="0.6" />
          <path d="M227 150 L227 176 M212 163 L242 163" opacity="0.6" />

          {/* Ground line and a hint of planting, so the house is somewhere. */}
          <path d="M-10 206 L410 206" opacity="0.7" />
          <path d="M318 206 L318 176 M318 184 C330 176 338 168 340 156 M318 184 C306 176 298 168 296 156" opacity="0.5" />
          <path d="M44 206 L44 188 M44 194 C52 188 56 182 57 174" opacity="0.4" />
        </g>

        {/* Lit window: the single filled shape, and the whole reason the scene
            reads as a home somebody lives in. */}
        <rect x="212" y="150" width="30" height="26" rx="2" fill={t.accent} opacity="0.3" />
      </svg>

      {showCaption && (
        /* The caption sits on an ink scrim, not on the wash: cream type on a
           maroon gradient can land on the bright end of it.
           On a grid card it is a pill floating clear of the bottom row —
           that corner already carries the price and the hover arrow, and a
           full-width band would sit on top of both. */
        <div
          style={{
            position: 'absolute',
            ...(pill
              ? {
                  left: '50%', bottom: 46, translate: '-50% 0',
                  padding: '5px 11px', borderRadius: 100,
                  background: 'rgba(22,10,14,0.72)',
                  border: '1px solid rgba(251,247,241,0.22)',
                  backdropFilter: 'blur(6px)',
                  whiteSpace: 'nowrap',
                }
              : {
                  left: 0, right: 0, bottom: 0,
                  padding: big ? '26px 24px 18px' : '20px 12px 10px',
                  background: 'linear-gradient(to top, rgba(22,10,14,0.88) 0%, rgba(22,10,14,0.55) 55%, transparent 100%)',
                }),
            display: 'flex', alignItems: 'baseline', gap: 7, flexWrap: 'wrap',
            color: '#FBF7F1',
            fontFamily: 'var(--hh-font-ui, inherit)',
            fontSize: big ? 15 : 11.5,
            fontWeight: 600,
            letterSpacing: '0.02em',
          }}
        >
          <span
            aria-hidden="true"
            style={{ width: big ? 7 : 5, height: big ? 7 : 5, borderRadius: '50%', background: t.accent, flexShrink: 0, alignSelf: 'center' }}
          />
          <span>{caption}</span>
          {big && (
            <span style={{ fontSize: 13, fontWeight: 400, color: 'rgba(251,247,241,0.72)' }}>
              Ask the landlord to send them
            </span>
          )}
        </div>
      )}
    </div>
  )
}
