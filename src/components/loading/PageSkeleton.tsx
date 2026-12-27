import { Skeleton, SkeletonCircle, SkeletonRegion } from './Skeleton'

/**
 * Page-shaped scaffolding — one composition per layout the portals actually
 * use, so a `loading.tsx` is a single line and two pages with the same shape
 * cannot drift into two different waiting states.
 *
 * The variants are named after the *shape* of the page, not the feature:
 * `/landlord/leads`, `/landlord/tenants` and `/admin/users` are all `table`,
 * and the fact that they hold different nouns is what the `label` is for. A
 * variant per feature would be ninety-odd skeletons to maintain, and they
 * would stop matching their pages within a release.
 *
 * Every variant opens with the same header block, because every portal page
 * does: a title, a line of supporting text, and an action on the right. That
 * header is the part the eye lands on first, so keeping it identical across
 * variants is what makes a navigation feel like it arrived somewhere rather
 * than like the screen was replaced.
 */

export type PageSkeletonVariant =
  /** Overview screens: a row of figures over a wide panel. */
  | 'stats'
  /** Rows of records — leads, tenants, payments, users. */
  | 'table'
  /** A grid of cards — listings, properties. */
  | 'cards'
  /** One record opened: title block, then panels. */
  | 'detail'
  /** A field stack — new listing, edit, settings. */
  | 'form'
  /** A stacked feed — activity, comments, reminders. */
  | 'list'

const PAGE: React.CSSProperties = {
  maxWidth: 1180,
  margin: '0 auto',
  padding: '28px 24px 56px',
  width: '100%',
}

const CARD: React.CSSProperties = {
  background: '#fff',
  border: '1px solid rgba(0,0,0,0.07)',
  borderRadius: 12,
  padding: 18,
}

/** Title, subtitle, and the action that sits opposite them. */
function Header() {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
      gap: 16, marginBottom: 26, flexWrap: 'wrap',
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: '1 1 240px' }}>
        <Skeleton shape="title" width={220} />
        <Skeleton shape="text" width={300} />
      </div>
      <Skeleton shape="pill" width={132} height={38} />
    </div>
  )
}

function StatRow({ n = 4 }: { n?: number }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: `repeat(auto-fit, minmax(170px, 1fr))`,
      gap: 14, marginBottom: 22,
    }}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} style={CARD}>
          <Skeleton shape="text" width={76} />
          <div style={{ height: 12 }} />
          <Skeleton shape="title" width={92} height={28} />
        </div>
      ))}
    </div>
  )
}

/** One record row. Widths are staggered so the stack does not read as a grid. */
function Row({ i }: { i: number }) {
  const nameWidths = [168, 142, 190, 154, 176, 132]
  const metaWidths = [96, 124, 88, 110, 102, 118]
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 14,
      padding: '14px 16px',
      borderBottom: '1px solid rgba(0,0,0,0.05)',
    }}>
      <SkeletonCircle size={34} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 0 }}>
        <Skeleton shape="text" width={nameWidths[i % nameWidths.length]} height={13} />
        <Skeleton shape="text" width={metaWidths[i % metaWidths.length]} height={10} />
      </div>
      <Skeleton shape="pill" width={68} height={22} />
    </div>
  )
}

export default function PageSkeleton({
  variant = 'stats',
  label,
  rows = 6,
}: {
  variant?: PageSkeletonVariant
  /** Read to screen readers as "Loading <label>…". */
  label: string
  /** How many rows or cards to scaffold. Match the page's usual density. */
  rows?: number
}) {
  return (
    <SkeletonRegion label={label} style={PAGE}>
      <Header />

      {variant === 'stats' && (
        <>
          <StatRow />
          <div style={{ ...CARD, padding: 20 }}>
            <Skeleton shape="text" width={150} />
            <div style={{ height: 18 }} />
            {/* Stands in for a chart. A plain block is honest about not
                knowing the shape of the data; a fake chart is not. */}
            <Skeleton height={176} radius={8} />
          </div>
          <div style={{ height: 14 }} />
          <div style={{ ...CARD, padding: 0, overflow: 'hidden' }}>
            {Array.from({ length: Math.min(rows, 4) }, (_, i) => <Row key={i} i={i} />)}
          </div>
        </>
      )}

      {variant === 'table' && (
        <>
          {/* The filter bar above a table is part of its shape — leaving it
              out makes the whole table jump down when the page arrives. */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <Skeleton shape="pill" width={128} height={32} />
            <Skeleton shape="pill" width={96} height={32} />
            <Skeleton shape="pill" width={110} height={32} />
          </div>
          <div style={{ ...CARD, padding: 0, overflow: 'hidden' }}>
            {Array.from({ length: rows }, (_, i) => <Row key={i} i={i} />)}
          </div>
        </>
      )}

      {variant === 'cards' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(268px, 1fr))',
          gap: 16,
        }}>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} style={{ ...CARD, padding: 0, overflow: 'hidden' }}>
              <Skeleton height={158} radius={0} />
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Skeleton shape="text" width="72%" height={14} />
                <Skeleton shape="text" width="48%" />
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <Skeleton shape="pill" width={58} height={20} />
                  <Skeleton shape="pill" width={72} height={20} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {variant === 'detail' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)',
          gap: 16, alignItems: 'start',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} style={{ ...CARD, padding: 20 }}>
                <Skeleton shape="text" width={132} />
                <div style={{ height: 16 }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Skeleton shape="text" width="92%" />
                  <Skeleton shape="text" width="84%" />
                  <Skeleton shape="text" width="60%" />
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ ...CARD, padding: 20 }}>
              <Skeleton shape="text" width={94} />
              <div style={{ height: 14 }} />
              <Skeleton shape="title" width={128} height={30} />
              <div style={{ height: 16 }} />
              <Skeleton shape="pill" height={38} />
            </div>
            <div style={{ ...CARD, padding: 20 }}>
              <Skeleton shape="text" width={108} />
              <div style={{ height: 14 }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <Skeleton shape="text" width="88%" />
                <Skeleton shape="text" width="70%" />
              </div>
            </div>
          </div>
        </div>
      )}

      {variant === 'form' && (
        <div style={{ ...CARD, padding: 24, maxWidth: 680 }}>
          {Array.from({ length: Math.max(rows, 4) }, (_, i) => (
            <div key={i} style={{ marginBottom: 20 }}>
              <Skeleton shape="text" width={[96, 124, 82, 140, 108, 90][i % 6]} height={11} />
              <div style={{ height: 9 }} />
              <Skeleton height={40} radius={8} />
            </div>
          ))}
          <Skeleton shape="pill" width={148} height={42} />
        </div>
      )}

      {variant === 'list' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} style={{ ...CARD, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <SkeletonCircle size={30} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9, flex: 1, minWidth: 0 }}>
                <Skeleton shape="text" width={['74%', '58%', '66%', '48%'][i % 4]} height={13} />
                <Skeleton shape="text" width={['38%', '46%', '30%', '52%'][i % 4]} height={10} />
              </div>
              <Skeleton shape="text" width={52} height={10} />
            </div>
          ))}
        </div>
      )}
    </SkeletonRegion>
  )
}
