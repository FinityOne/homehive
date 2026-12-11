import '@/styles/brand-tokens.css'

/**
 * The listing page's shape before its content is there.
 *
 * The Suspense fallback for the client component that reads `useSearchParams`.
 *
 * This is deliberately NOT also the route's `loading.tsx`, and that is not an
 * oversight. A `loading.tsx` here makes Next begin streaming the response
 * before the page body has run, which commits a `200` to the wire — and then
 * the page's own `notFound()` can only swap the *markup*, never the status. A
 * slug with no live listing behind it answered `200` with 404 markup: a soft
 * 404, which search engines index as a real page. Measured both ways: with a
 * `loading.tsx` a dead slug is `200`, without one it is `404`.
 *
 * Nothing is lost by dropping it. The route is prerendered per live listing and
 * prefetched on hover or when a map popup opens, so by the time anyone clicks,
 * the page is already there — the loading frame was for a wait that no longer
 * happens. See scripts/verify-listing-speed.mjs.
 */
export default function ListingSkeleton() {
  const bar = {
    background:
      'linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%)',
    backgroundSize: '400% 100%',
    animation: 'hh-shimmer 1.4s infinite',
  } as const

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '40px 24px' }}>
      <style>{`@keyframes hh-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
      @media (max-width:900px){.lsk-grid{grid-template-columns:1fr !important}.lsk-aside{display:none !important}}`}</style>
      <div style={{ ...bar, height: '28px', width: '30%', borderRadius: '6px', marginBottom: '20px' }} />
      <div className="lsk-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 360px', gap: '28px' }}>
        <div style={{ ...bar, height: '500px', borderRadius: '16px' }} />
        <div className="lsk-aside" style={{ ...bar, height: '460px', borderRadius: '16px' }} />
      </div>
    </div>
  )
}
