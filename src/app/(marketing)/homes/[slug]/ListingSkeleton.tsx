import '@/styles/brand-tokens.css'

/**
 * The listing page's shape before its content is there.
 *
 * One component, two jobs: it is the `loading.tsx` for the route (so a cache
 * miss paints a page frame immediately instead of a white screen) and the
 * Suspense fallback for the client component that reads `useSearchParams`.
 * Both used to be nothing at all.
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
