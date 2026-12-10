'use client'

/**
 * One printable sheet about one listing, at real paper dimensions.
 *
 * Shared by `/admin/growth/materials` and `/landlord/promote`, which print the
 * same three things — a flyer with tear-off tabs, a half-sheet handout, a table
 * tent — and must keep printing them identically. Before this existed the flyer
 * layout lived inside the admin page; a second copy in the landlord portal
 * would have been a second place for the tear-off tabs to drift out of
 * alignment with the scissors.
 *
 * ── Why HTML at inch dimensions rather than a canvas ─────────────────────────
 *
 * Covered at length in `src/lib/distributionKits.ts`: a canvas bakes in a
 * resolution, renders type without hinting, and cannot hold a cut line. Laid
 * out in inches and printed by the browser, the QR stays vector-sharp at
 * whatever DPI the printer runs at and the dashed rules land where the paper
 * gets cut.
 *
 * ── The rule this component enforces ────────────────────────────────────────
 *
 * It prints only what it is handed, and it is handed only `factLine`'s output.
 * Nothing here estimates, rounds or softens a missing value into "from $X" —
 * `asu_distance = 0` is an *unset* distance, and a flyer that claims "0.0 miles
 * to ASU" is a lie printed two hundred times.
 *
 * Callers must include `SHEET_CSS` in a `<style>` once, and put the sheets
 * inside `.gm-stage` within a `.gm-body`, marking their own chrome `.gm-noprint`
 * — those three class names are what the print rules below key on.
 */

import QrCode from '@/components/growth/QrCode'
import {
  factLine, formatRent, milesToCampus, formatMiles, type KitListing, type Material,
} from '@/lib/distributionKits'

/**
 * The paper. Owned here because the print rules and the layout have to agree
 * about class names, and a page that copied one without the other would print
 * its own sidebar.
 */
export const SHEET_CSS = `
  /* ── THE PAPER ──────────────────────────────────────────────────────────────
     Real dimensions, so what is on screen is what comes out. The sheet is a
     fixed 8.5×11in box; print removes the chrome around it and nothing else,
     which is why the layout inside is in inches rather than pixels. */
  .gm-sheet { background: #fff; width: 8.5in; min-height: 11in; margin: 0 auto 18px; padding: 0.5in; box-shadow: 0 2px 18px rgba(0,0,0,0.1); border: 1px solid #e8e4db; box-sizing: border-box; color: #111; display: flex; flex-direction: column; }
  .gm-stage { background: #f1ede6; border-radius: 13px; padding: 20px; overflow-x: auto; }
  .gm-fl-kicker { font-size: 11pt; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #8C1D40; }
  .gm-fl-title { font-family: 'Fraunces', serif; font-size: 40pt; line-height: 1.02; font-weight: 600; letter-spacing: -1.5px; margin: 0.08in 0 0.1in; }
  .gm-fl-rent { font-size: 30pt; font-weight: 800; letter-spacing: -1px; }
  .gm-fl-facts { font-size: 13pt; line-height: 1.5; }
  .gm-fl-dot { color: #8C1D40; font-weight: 700; }
  .gm-tabs-row { display: flex; border-top: 1.5px dashed #999; margin-top: auto; }
  .gm-tab-cell { flex: 1; border-left: 1.5px dashed #999; padding: 0.1in 0.04in; text-align: center; }
  .gm-tab-cell:first-child { border-left: none; }
  .gm-tab-cell .u { font-size: 7pt; font-weight: 700; word-break: break-all; line-height: 1.25; }
  .gm-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 0.2in; }
  .gm-cardlet { border: 1px dashed #bbb; border-radius: 0.08in; padding: 0.16in; display: flex; gap: 0.14in; align-items: center; min-height: 1.9in; }

  @media print {
    /* Everything that is not paper goes away. */
    .gm-noprint, nav, aside, header, footer { display: none !important; }
    .gm-stage { background: #fff !important; padding: 0 !important; border-radius: 0 !important; overflow: visible !important; }
    .gm-sheet { box-shadow: none !important; border: none !important; margin: 0 auto !important; page-break-after: always; break-after: page; }
    .gm-sheet:last-child { page-break-after: auto; break-after: auto; }
    .gm-body { padding: 0 !important; max-width: none !important; }
    body { background: #fff !important; }
  }
  @page { size: letter portrait; margin: 0; }
`

/** Stripped of its scheme, because a printed URL does not need "https://". */
const bare = (url: string) => url.replace(/^https?:\/\//, '')

export type ListingSheetProps = {
  material: Material
  listing: KitListing
  /** The tracked short link the QR encodes. */
  shortLink: string
  /** Fixes the move-in line's "is this in the future" test in tests. */
  today?: string
}

/**
 * The flyer, half-sheet or table tent for one listing.
 *
 * Returns null for any other material: `qr-cards` and `landlord-pitch` are
 * about HomeHive rather than about a listing, so they have nothing to draw from
 * `listing` and stay with the admin page that owns them.
 */
export default function ListingSheet({ material, listing, shortLink, today }: ListingSheetProps) {
  const facts = factLine(listing, today)
  const rent = formatRent(listing)
  const miles = milesToCampus(listing)

  if (material.id === 'flyer') {
    return (
      <>
        <div className="gm-fl-kicker">Student housing · ASU &amp; Tempe</div>
        <div className="gm-fl-title">{listing.name}</div>
        {rent && <div className="gm-fl-rent">{rent}</div>}
        <div className="gm-fl-facts" style={{ marginTop: '0.12in' }}>
          {facts.filter(f => f !== rent).map((f, k) => (
            <span key={f}>
              {k > 0 && <span className="gm-fl-dot"> · </span>}
              {f}
            </span>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '0.3in', alignItems: 'center', margin: '0.35in 0 0.25in' }}>
          <QrCode text={shortLink} size={210} quiet={3} />
          <div>
            <div style={{ fontSize: '15pt', fontWeight: 800, lineHeight: 1.25 }}>
              Scan for photos,<br />rent and tours
            </div>
            <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '13pt', fontWeight: 700, marginTop: '0.1in' }}>
              {bare(shortLink)}
            </div>
            <div style={{ fontSize: '9.5pt', color: '#555', marginTop: '0.08in', lineHeight: 1.45, maxWidth: '2.6in' }}>
              Book a tour, ask a question, apply — no fee to enquire.
            </div>
          </div>
        </div>

        <div style={{ fontSize: '9pt', color: '#666', borderTop: '1px solid #ddd', paddingTop: '0.1in' }}>
          HomeHive · homehive.live · hello@homehive.live
        </div>

        {/* Tear-off tabs. The dashed rules are the cut lines, and the whole
            strip is pushed to the bottom of the sheet by `margin-top: auto` so a
            short listing does not leave the tabs floating mid-page. */}
        <div className="gm-tabs-row">
          {Array.from({ length: material.tearOffs }, (_, t) => (
            <div className="gm-tab-cell" key={t}>
              <QrCode text={shortLink} size={58} quiet={2} />
              <div className="u" style={{ marginTop: '0.03in' }}>{bare(shortLink)}</div>
              <div style={{ fontSize: '6.5pt', color: '#666', marginTop: '0.02in' }}>
                {rent ?? 'HomeHive'}
              </div>
            </div>
          ))}
        </div>
      </>
    )
  }

  if (material.id === 'half-sheet') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '10in' }}>
        {[0, 1].map(half => (
          <div
            key={half}
            style={{
              flex: 1, padding: '0.3in 0.2in',
              borderBottom: half === 0 ? '1.5px dashed #999' : 'none',
              display: 'flex', gap: '0.3in', alignItems: 'center',
            }}
          >
            <div style={{ flex: 1 }}>
              <div className="gm-fl-kicker" style={{ fontSize: '9pt' }}>Student housing · ASU</div>
              <div style={{ fontFamily: "'Fraunces', serif", fontSize: '26pt', lineHeight: 1.05, fontWeight: 600, letterSpacing: '-1px', margin: '0.06in 0' }}>
                {listing.name}
              </div>
              {rent && <div style={{ fontSize: '19pt', fontWeight: 800, letterSpacing: '-0.5px' }}>{rent}</div>}
              <div style={{ fontSize: '10.5pt', lineHeight: 1.45, marginTop: '0.06in' }}>
                {facts.filter(f => f !== rent).join(' · ')}
              </div>
              <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '11pt', fontWeight: 700, marginTop: '0.1in' }}>
                {bare(shortLink)}
              </div>
            </div>
            <QrCode text={shortLink} size={150} quiet={3} />
          </div>
        ))}
      </div>
    )
  }

  if (material.id === 'table-tent') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '10in' }}>
        {/* Two panels that mirror each other so the tent reads from both sides
            once folded, and a base flap to weigh it down. */}
        {[0, 1].map(panel => (
          <div
            key={panel}
            style={{
              flex: 1, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', textAlign: 'center',
              transform: panel === 0 ? 'rotate(180deg)' : 'none',
              borderBottom: panel === 0 ? '1.5px dashed #999' : 'none',
              padding: '0.25in',
            }}
          >
            <div className="gm-fl-kicker" style={{ fontSize: '9.5pt' }}>Open near campus</div>
            <div style={{ fontFamily: "'Fraunces', serif", fontSize: '28pt', lineHeight: 1.05, fontWeight: 600, letterSpacing: '-1px', margin: '0.08in 0' }}>
              {listing.name}
            </div>
            {rent && <div style={{ fontSize: '21pt', fontWeight: 800 }}>{rent}</div>}
            {miles !== null && (
              <div style={{ fontSize: '12pt', marginTop: '0.04in' }}>{formatMiles(miles)} to ASU</div>
            )}
            <div style={{ marginTop: '0.14in' }}><QrCode text={shortLink} size={170} quiet={3} /></div>
            <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '11pt', fontWeight: 700, marginTop: '0.07in' }}>
              {bare(shortLink)}
            </div>
          </div>
        ))}
        <div style={{ borderTop: '1.5px dashed #999', paddingTop: '0.06in', textAlign: 'center', fontSize: '8pt', color: '#888' }}>
          fold on the dashed lines · this flap tucks under
        </div>
      </div>
    )
  }

  return null
}
