'use client'

/**
 * /admin/growth/materials — the printable half of distribution.
 *
 * Pick a material, pick a listing, press print. What comes out of the printer
 * is laid out at real paper dimensions by the stylesheet below, so the QR code
 * is vector-sharp at whatever DPI the printer runs at and the tear-off tabs
 * line up with a pair of scissors.
 *
 * ── Two things this page is strict about ──────────────────────────────────────
 *
 *  1. **It mints a campaign before it will print.** A flyer with an untagged
 *     link is a flyer whose results we will never see, and the entire reason
 *     reach work on this platform has been unaccountable. The QR encodes
 *     `/g/<code>`, and `POST /api/admin/growth/materials` reuses the run's
 *     existing campaign rather than creating a second one for a reprint.
 *  2. **It prints only what the listing row carries.** Rent, distance, size,
 *     rooms open, utilities and move-in come from `factLine`, which omits what
 *     is unset rather than estimating it — including the trap that
 *     `asu_distance = 0` means *unknown*, not "on campus". Two hundred printed
 *     copies is the wrong place to discover an invented number.
 */

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import QrCode from '@/components/growth/QrCode'
import {
  MATERIALS, materialById, buildCopyBlocks, factLine, formatRent,
  milesToCampus, formatMiles, PITCH_POINTS, pitchPricingLine, type KitListing,
} from '@/lib/distributionKits'
import { buildTrackedUrl } from '@/lib/growthLinks'

type Listing = KitListing & { id: string }
type Campaign = { id: string; label: string; channel: string; property_id: string | null; short_code: string; utm_campaign: string; shortUrl: string }

export default function GrowthMaterialsPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [site, setSite] = useState('')
  const [listings, setListings] = useState<Listing[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])

  const [materialId, setMaterialId] = useState('flyer')
  const [listingId, setListingId] = useState('')
  const [copies, setCopies] = useState(1)
  /** The minted campaign, tagged with the selection it belongs to. */
  const [minted, setMinted] = useState<{ key: string; shortUrl: string; reused: boolean } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const material = materialById(materialId)
  const listing = listings.find(l => l.id === listingId) ?? null

  useEffect(() => { document.title = 'Print Materials — Admin | HomeHive' }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) router.push('/login')
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetch('/api/admin/growth/materials')
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
        return r.json()
      })
      .then(d => {
        setSite(d.site)
        setListings(d.listings)
        setCampaigns(d.campaigns)
        if (d.listings[0]) setListingId(d.listings[0].id)
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  // The campaign — and therefore the QR code — is re-minted whenever the
  // material or the listing changes, because they are what the campaign is for.
  //
  // The minted link is stored against the selection that asked for it, so the
  // code on the paper can never be one from the previous listing: a stale
  // `shortLink` would otherwise survive a switch for as long as the round trip
  // takes, which is exactly long enough to press Print. Deriving it also keeps
  // every state write inside the async body, after an await, rather than
  // cascading renders out of the effect.
  const mintKey = material.needsListing ? `${materialId}:${listingId}` : materialId
  const shortLink = minted?.key === mintKey ? minted.shortUrl : null
  const reused = minted?.key === mintKey ? minted.reused : null
  const awaitingListing = material.needsListing && !listingId
  const minting = !shortLink && !awaitingListing && !loading

  useEffect(() => {
    if (loading || awaitingListing) return
    let live = true
    void (async () => {
      try {
        const res = await fetch('/api/admin/growth/materials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ material: materialId, propertyId: material.needsListing ? listingId : null }),
        })
        const body = await res.json().catch(() => ({}))
        if (!live) return
        if (!res.ok) {
          setError(body.error ?? 'Could not prepare a tracked code')
          return
        }
        setMinted({ key: mintKey, shortUrl: body.shortUrl, reused: !!body.reused })
        setError(null)
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : 'Could not prepare a tracked code')
      }
    })()
    return () => { live = false }
  }, [mintKey, loading, awaitingListing]) // eslint-disable-line react-hooks/exhaustive-deps

  const copyBlocks = useMemo(() => {
    if (!listing) return []
    return buildCopyBlocks({
      listing,
      url: buildTrackedUrl({
        siteUrl: site || 'https://homehive.live',
        path: `/homes/${listing.slug}`,
        channel: material.channel,
        campaign: campaigns.find(c => c.property_id === listing.id)?.utm_campaign ?? 'listing-share',
      }),
    })
  }, [listing, site, material.channel, campaigns])

  const copy = (text: string, key: string) => {
    void navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(c => (c === key ? null : c)), 1600)
  }

  const facts = listing ? factLine(listing) : []
  const rent = listing ? formatRent(listing) : null
  const miles = listing ? milesToCampus(listing) : null
  const ready = !!shortLink && (!material.needsListing || !!listing)
  const sheets = Array.from({ length: Math.max(1, Math.min(copies, 20)) }, (_, i) => i)

  return (
    <>
      <style>{`
        .gm-body { padding: 28px 28px 60px; max-width: 1400px; }
        .gm-grid { display: grid; grid-template-columns: 340px 1fr; gap: 18px; align-items: start; }
        .gm-card { background: #fff; border: 1.5px solid #e8e4db; border-radius: 13px; padding: 18px; }
        .gm-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 3px; }
        .gm-sub { font-size: 11.5px; color: #9b9b9b; line-height: 1.55; margin-bottom: 14px; }
        .gm-lab { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #9b9b9b; margin: 13px 0 5px; }
        .gm-sel, .gm-in { width: 100%; border: 1.5px solid #e8e4db; border-radius: 9px; padding: 9px 11px; font-size: 13px; color: #1a1a1a; background: #fff; font-family: inherit; }
        .gm-btn { border: 1.5px solid #e8e4db; background: #fff; border-radius: 9px; padding: 8px 14px; font-size: 12.5px; font-weight: 700; color: #1a1a1a; cursor: pointer; font-family: inherit; }
        .gm-btn:hover { border-color: #8C1D40; color: #8C1D40; }
        .gm-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: transparent; color: #fff; }
        .gm-btn.primary:disabled { opacity: 0.5; cursor: not-allowed; }
        .gm-btn.tiny { padding: 5px 9px; font-size: 11px; }
        .gm-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .gm-mat { border: 1.5px solid #e8e4db; border-radius: 10px; padding: 11px 12px; cursor: pointer; margin-bottom: 7px; }
        .gm-mat:hover { border-color: #8C1D40; }
        .gm-mat.on { border-color: #8C1D40; background: #fdf6f8; }
        .gm-mat .t { font-size: 12.5px; font-weight: 700; color: #1a1a1a; }
        .gm-mat .b { font-size: 11px; color: #9b9b9b; line-height: 1.5; margin-top: 2px; }
        .gm-code { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
        .gm-err { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 14px; }
        .gm-cap { background: #faf9f6; border: 1px solid #e8e4db; border-radius: 10px; padding: 12px 13px; font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; color: #1a1a1a; }

        /* ── THE PAPER ────────────────────────────────────────────────────────
           Real dimensions, so what is on screen is what comes out. The sheet is
           a fixed 8.5×11in box; print removes the chrome around it and nothing
           else, which is why the layout inside is in inches rather than pixels. */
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

        @media (max-width: 1080px) { .gm-grid { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .gm-body { padding: 20px 16px 50px; } }
      `}</style>

      <div className="gm-body">
        <div className="gm-noprint" style={{ marginBottom: 20 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Print Materials
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b', lineHeight: 1.6, maxWidth: 780 }}>
            Flyers, handouts, table tents and the landlord one-pager — laid out at real paper size with a
            tracked QR code already on them. Every number printed comes from the listing row; anything the
            row does not carry is left off rather than guessed.
          </p>
        </div>

        {error && <div className="gm-err gm-noprint">{error}</div>}

        <div className="gm-grid">
          {/* ── LEFT: choose ───────────────────────────────────────────────── */}
          <div className="gm-noprint" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="gm-card">
              <div className="gm-h2">Material</div>
              <div className="gm-sub">What it is for and where it ends up.</div>
              {MATERIALS.map(m => (
                <div
                  key={m.id}
                  className={`gm-mat${materialId === m.id ? ' on' : ''}`}
                  onClick={() => setMaterialId(m.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setMaterialId(m.id) }}
                >
                  <div className="t">{m.label}</div>
                  <div className="b">{m.blurb}</div>
                  <div className="b" style={{ color: '#b9b9b9', marginTop: 3 }}>
                    {m.perSheet} per sheet{m.tearOffs ? ` · ${m.tearOffs} tear-off tabs` : ''}
                  </div>
                </div>
              ))}

              {material.needsListing && (
                <>
                  <label className="gm-lab" htmlFor="gm-listing">Listing</label>
                  <select id="gm-listing" className="gm-sel" value={listingId} onChange={e => setListingId(e.target.value)}>
                    {listings.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                  <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 5, lineHeight: 1.5 }}>
                    Only listings a student can actually open — printing a dead end is the one mistake
                    paper will not let you take back.
                  </div>
                </>
              )}

              <label className="gm-lab" htmlFor="gm-copies">Sheets</label>
              <input
                id="gm-copies" className="gm-in" type="number" min={1} max={20} value={copies}
                onChange={e => setCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              />
              <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 5, lineHeight: 1.5 }}>
                Identical sheets, so one print job fills a board. Your printer&apos;s own copies setting
                works too.
              </div>

              <div className="gm-row" style={{ marginTop: 16 }}>
                <button className="gm-btn primary" disabled={!ready || minting} onClick={() => window.print()}>
                  {minting ? 'Preparing code…' : 'Print'}
                </button>
                {shortLink && (
                  <button className="gm-btn tiny" onClick={() => copy(shortLink, 'short')}>
                    {copied === 'short' ? 'Copied' : 'Copy link'}
                  </button>
                )}
              </div>
            </div>

            <div className="gm-card">
              <div className="gm-h2">Tracked code</div>
              <div className="gm-sub">
                {shortLink
                  ? reused
                    ? 'Reusing this run’s existing campaign, so a reprint does not split the credit.'
                    : 'A new campaign for this run.'
                  : 'Pick a listing to mint one.'}
              </div>
              {shortLink && (
                <>
                  <div className="gm-code" style={{ fontWeight: 700, fontSize: 14, wordBreak: 'break-all' }}>{shortLink}</div>
                  <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 8, lineHeight: 1.6 }}>
                    Scans and typed visits both land on the destination with this run&apos;s UTM tags
                    attached — see them on <span className="gm-code">Links &amp; QR</span>.
                  </div>
                </>
              )}
            </div>

            {copyBlocks.length > 0 && (
              <div className="gm-card">
                <div className="gm-h2">Paste-ready copy</div>
                <div className="gm-sub">
                  Same facts as the paper, for the channels that are typed rather than printed.
                </div>
                {copyBlocks.map(b => (
                  <div key={b.id} style={{ marginBottom: 12 }}>
                    <div className="gm-row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>{b.label}</div>
                      <button className="gm-btn tiny" onClick={() => copy(b.text, b.id)}>
                        {copied === b.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="gm-cap">{b.text}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── RIGHT: the paper ───────────────────────────────────────────── */}
          <div className="gm-stage">
            {loading ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#9b9b9b', fontSize: 13 }}>Loading inventory…</div>
            ) : material.needsListing && !listing ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#9b9b9b', fontSize: 13 }}>
                No publicly visible listing to print. Publish one first.
              </div>
            ) : (
              sheets.map(i => (
                <div className="gm-sheet" key={i}>
                  {materialId === 'flyer' && listing && (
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
                        {shortLink && <QrCode text={shortLink} size={210} quiet={3} />}
                        <div>
                          <div style={{ fontSize: '15pt', fontWeight: 800, lineHeight: 1.25 }}>
                            Scan for photos,<br />rent and tours
                          </div>
                          {shortLink && (
                            <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '13pt', fontWeight: 700, marginTop: '0.1in' }}>
                              {shortLink.replace(/^https?:\/\//, '')}
                            </div>
                          )}
                          <div style={{ fontSize: '9.5pt', color: '#555', marginTop: '0.08in', lineHeight: 1.45, maxWidth: '2.6in' }}>
                            Book a tour, ask a question, apply — no fee to enquire.
                          </div>
                        </div>
                      </div>

                      <div style={{ fontSize: '9pt', color: '#666', borderTop: '1px solid #ddd', paddingTop: '0.1in' }}>
                        HomeHive · homehive.live · hello@homehive.live
                      </div>

                      {/* Tear-off tabs. The dashed rules are the cut lines, and
                          the whole strip is pushed to the bottom of the sheet by
                          `margin-top: auto` so a short listing does not leave
                          the tabs floating in the middle of the page. */}
                      <div className="gm-tabs-row">
                        {Array.from({ length: material.tearOffs }, (_, t) => (
                          <div className="gm-tab-cell" key={t}>
                            {shortLink && <QrCode text={shortLink} size={58} quiet={2} />}
                            <div className="u" style={{ marginTop: '0.03in' }}>
                              {shortLink?.replace(/^https?:\/\//, '')}
                            </div>
                            <div style={{ fontSize: '6.5pt', color: '#666', marginTop: '0.02in' }}>
                              {rent ?? 'HomeHive'}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {materialId === 'half-sheet' && listing && (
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
                            {shortLink && (
                              <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '11pt', fontWeight: 700, marginTop: '0.1in' }}>
                                {shortLink.replace(/^https?:\/\//, '')}
                              </div>
                            )}
                          </div>
                          {shortLink && <QrCode text={shortLink} size={150} quiet={3} />}
                        </div>
                      ))}
                    </div>
                  )}

                  {materialId === 'table-tent' && listing && (
                    <div style={{ display: 'flex', flexDirection: 'column', height: '10in' }}>
                      {/* Two panels that mirror each other so the tent reads from
                          both sides once folded, and a base flap to weigh it down. */}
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
                          {shortLink && <div style={{ marginTop: '0.14in' }}><QrCode text={shortLink} size={170} quiet={3} /></div>}
                          {shortLink && (
                            <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '11pt', fontWeight: 700, marginTop: '0.07in' }}>
                              {shortLink.replace(/^https?:\/\//, '')}
                            </div>
                          )}
                        </div>
                      ))}
                      <div style={{ borderTop: '1.5px dashed #999', paddingTop: '0.06in', textAlign: 'center', fontSize: '8pt', color: '#888' }}>
                        fold on the dashed lines · this flap tucks under
                      </div>
                    </div>
                  )}

                  {materialId === 'qr-cards' && (
                    <>
                      <div style={{ fontSize: '9pt', color: '#888', marginBottom: '0.14in' }}>
                        Cut along the dashed lines · 8 cards
                      </div>
                      <div className="gm-cards">
                        {Array.from({ length: 8 }, (_, c) => (
                          <div className="gm-cardlet" key={c}>
                            {shortLink && <QrCode text={shortLink} size={100} quiet={2} />}
                            <div>
                              <div style={{ fontFamily: "'Fraunces', serif", fontSize: '15pt', fontWeight: 600, letterSpacing: '-0.5px' }}>
                                Home<span style={{ fontStyle: 'italic' }}>Hive</span>
                              </div>
                              <div style={{ fontSize: '8.5pt', lineHeight: 1.4, marginTop: '0.03in', color: '#333' }}>
                                Student housing near ASU — browse, tour, apply.
                              </div>
                              {shortLink && (
                                <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '8pt', fontWeight: 700, marginTop: '0.04in' }}>
                                  {shortLink.replace(/^https?:\/\//, '')}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {materialId === 'landlord-pitch' && (
                    <>
                      <div className="gm-fl-kicker">For owners &amp; managers near ASU</div>
                      <div style={{ fontFamily: "'Fraunces', serif", fontSize: '33pt', lineHeight: 1.05, fontWeight: 600, letterSpacing: '-1.2px', margin: '0.08in 0 0.16in' }}>
                        Fill your place with students,<br />without doing it twice
                      </div>
                      <div style={{ display: 'flex', gap: '0.3in' }}>
                        <div style={{ flex: 1 }}>
                          {PITCH_POINTS.map(p => (
                            <div key={p.title} style={{ marginBottom: '0.16in' }}>
                              <div style={{ fontSize: '12pt', fontWeight: 800, marginBottom: '0.03in' }}>{p.title}</div>
                              <div style={{ fontSize: '10.5pt', lineHeight: 1.5, color: '#333' }}>{p.body}</div>
                            </div>
                          ))}
                        </div>
                        <div style={{ width: '2.1in', textAlign: 'center' }}>
                          {shortLink && <QrCode text={shortLink} size={190} quiet={3} />}
                          <div style={{ fontSize: '10.5pt', fontWeight: 800, marginTop: '0.08in', lineHeight: 1.3 }}>
                            Scan to see what students see
                          </div>
                          {shortLink && (
                            <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '10pt', fontWeight: 700, marginTop: '0.05in', wordBreak: 'break-all' }}>
                              {shortLink.replace(/^https?:\/\//, '')}
                            </div>
                          )}
                        </div>
                      </div>
                      <div style={{ marginTop: 'auto', borderTop: '1px solid #ddd', paddingTop: '0.12in' }}>
                        <div style={{ fontSize: '11pt', fontWeight: 800 }}>{pitchPricingLine()}</div>
                        <div style={{ fontSize: '9.5pt', color: '#666', marginTop: '0.05in' }}>
                          HomeHive · homehive.live/list-your-place · hello@homehive.live
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  )
}
