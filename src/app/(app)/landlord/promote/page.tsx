'use client'

/**
 * /landlord/promote — the share pack.
 *
 * A listing on HomeHive publishes for free, which makes this page the other
 * half of that promise: free to list is worth nothing if nobody sees the
 * listing, and the landlord is the person who knows which laundry room has a
 * board, which group chat the current tenants are in and which neighbour is
 * graduating. Until now the platform had no way for them to do any of it.
 *
 * The page is one flow, in the order the work actually happens:
 *
 *   1. Pick the place.
 *   2. Pick where you are going to post it. That mints a tracked link, so the
 *      arrival is attributable later — the whole reason /landlord/promote/links
 *      has anything to show.
 *   3. Copy the words, or print the paper. Both carry that same link.
 *
 * Minting on channel selection rather than behind a "create link" button is
 * deliberate: a landlord came here to post something, not to administer
 * campaigns, and a link they have to remember to make is a link that does not
 * get made. Reuse is handled server-side, so coming back next week and
 * pressing the same channel does not split one push across two rows.
 *
 * ── Free, and said out loud ──────────────────────────────────────────────────
 *
 * Nothing on this page is gated (see `FREE_LANDLORD_PATHS`). It says so in a
 * banner, because a landlord on no plan has learned to expect a paywall behind
 * every door in a portal and will not click one they assume is locked.
 */

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import QrCode from '@/components/growth/QrCode'
import ListingSheet, { SHEET_CSS } from '@/components/growth/ListingSheet'
import { type KitListing, type Material, factLine } from '@/lib/distributionKits'
import { buildLandlordCopy, isLandlordMaterial } from '@/lib/landlordPromote'

type Listing = KitListing & { id: string }
type Channel = { id: string; label: string; kind: string; guidance: string }

type Payload = {
  site: string
  listings: Listing[]
  channels: Channel[]
  materials: Material[]
  links: Array<{ id: string; channel: string; propertyId: string | null; shortUrl: string }>
}

export default function PromotePage() {
  const router = useRouter()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [listingId, setListingId] = useState('')
  const [channelId, setChannelId] = useState('')
  const [materialId, setMaterialId] = useState('flyer')
  const [copies, setCopies] = useState(1)

  /** The link for the current (listing, channel) pair, once minted. */
  const [link, setLink] = useState<{ key: string; url: string } | null>(null)
  const [minting, setMinting] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => { document.title = 'Promote your place — Landlord | HomeHive' }, [])

  const authed = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login?next=/landlord/promote'); return null }
    return session.access_token
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const token = await authed()
      if (!token) return
      const res = await fetch('/api/landlord/promote', { headers: { Authorization: `Bearer ${token}` } })
      const json = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok) { setError(json.error || 'Could not load your listings.'); return }
      setData(json as Payload)
      const first = (json as Payload).listings[0]
      if (first) setListingId(first.id)
    })()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const listing = data?.listings.find(l => l.id === listingId) ?? null
  const channel = data?.channels.find(c => c.id === channelId) ?? null
  const material = data?.materials.find(m => m.id === materialId) ?? null
  const pairKey = `${listingId}:${channelId}`

  /**
   * A link already minted for this pair, so re-opening the page shows the same
   * one without a round trip — the short code on paper and the one on screen
   * have to be the same string.
   */
  const known = useMemo(
    () => data?.links.find(l => l.propertyId === listingId && l.channel === channelId) ?? null,
    [data, listingId, channelId],
  )
  const shortLink = link?.key === pairKey ? link.url : known?.shortUrl ?? null

  /**
   * Mint on selection. Reuse is the server's job; see the module header.
   *
   * Both ids are arguments rather than read from state because this is also
   * called when the *listing* changes with a channel already picked — reading
   * `listingId` there would mint against the listing they just navigated away
   * from, which is the kind of bug that prints the wrong house on a flyer.
   */
  const pickChannel = async (channel: string, place: string) => {
    setChannelId(channel)
    setError(null)
    if (!place) return
    const already = data?.links.find(l => l.propertyId === place && l.channel === channel)
    if (already) { setLink({ key: `${place}:${channel}`, url: already.shortUrl }); return }

    setMinting(true)
    try {
      const token = await authed()
      if (!token) return
      const res = await fetch('/api/landlord/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ listingId: place, channel }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setError(json.error || 'Could not make that link.'); return }
      setLink({ key: `${place}:${channel}`, url: json.shortUrl })
      // Keep the local list in step so switching away and back does not mint again.
      setData(d => d && ({
        ...d,
        links: [...d.links, { id: json.campaign.id, channel, propertyId: place, shortUrl: json.shortUrl }],
      }))
    } finally {
      setMinting(false)
    }
  }

  /**
   * Changing the place keeps the channel, and gets the link for the new pair.
   *
   * Dropping the channel instead would empty the copy and the paper below, and
   * a landlord who is working through three houses in one sitting would have to
   * re-pick "Facebook group" every time.
   */
  const pickListing = (place: string) => {
    setListingId(place)
    setLink(null)
    if (channelId) void pickChannel(channelId, place)
  }

  const copy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(c => (c === key ? null : c)), 1600)
  }

  const blocks = useMemo(
    () => (listing && shortLink ? buildLandlordCopy({ listing, url: shortLink }) : []),
    [listing, shortLink],
  )

  const sheets = Array.from({ length: Math.max(1, Math.min(copies, 20)) }, (_, i) => i)
  const printable = material && isLandlordMaterial(material.id) ? material : null

  if (error && !data) {
    return (
      <div className="pm-body">
        <style>{CSS}</style>
        <h1 className="pm-h1">Promote your place</h1>
        <div className="pm-err">{error}</div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="pm-body">
        <style>{CSS}</style>
        <h1 className="pm-h1">Promote your place</h1>
        <div className="pm-empty">Loading your listings…</div>
      </div>
    )
  }

  return (
    <div className="pm-body">
      <style>{`${CSS}${SHEET_CSS}`}</style>

      <div className="gm-noprint">
        <div className="pm-head">
          <div>
            <h1 className="pm-h1">Promote your place</h1>
            <p className="pm-sub">
              The words to post and the paper to print, built from your listing so the rent on the
              flyer and the rent in the group post cannot disagree. Every piece carries a tracked
              link, so <Link href="/landlord/promote/links" className="pm-ln">Share links</Link> can
              tell you which one actually sent people.
            </p>
          </div>
          <div className="pm-free">Free · no plan needed</div>
        </div>

        {error && <div className="pm-err">{error}</div>}

        {/* ── The paid step past this page ─────────────────────────────────
            Everything on this page is work the landlord does themselves, and
            it is free. Boost is the distribution they cannot do: the home page
            shelf, our student list, and our groups. It belongs here because
            this is where somebody is already thinking about getting the place
            seen — and it is named with its price so nobody clicks expecting
            another free tool. */}
        {data.listings.length > 0 && (
          <div className="pm-boost">
            <div>
              <strong>Want us to do it too?</strong> Featured Boost puts one listing on the HomeHive
              home page for 30 days, emails the students who have told us what they are looking for,
              and gets it posted in the ASU groups as an official HomeHive listing. $4.99 once — no
              plan, nothing to cancel.
            </div>
            <Link href="/landlord/boost" className="pm-btn primary pm-boost-btn">
              Feature a listing
            </Link>
          </div>
        )}

        {!data.listings.length ? (
          <div className="pm-empty">
            <strong>Nothing live to promote yet.</strong>
            <div style={{ marginTop: 6 }}>
              Publishing a listing is free. Once one is live it shows up here with its flyer and its
              posts ready to go.
            </div>
            <Link href="/landlord/listings" className="pm-btn primary" style={{ marginTop: 14, display: 'inline-block' }}>
              Go to Listings
            </Link>
          </div>
        ) : (
          <>
            {/* ── 1. The place ─────────────────────────────────────────────── */}
            <div className="pm-card">
              <div className="pm-step">Step 1</div>
              <div className="pm-h2">Which place are you promoting?</div>
              <p className="pm-note">
                Only listings a student can open right now. A draft has nothing to point a flyer at.
              </p>
              <select
                className="pm-sel"
                value={listingId}
                onChange={e => pickListing(e.target.value)}
              >
                {data.listings.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              {listing && (
                <div className="pm-facts">
                  {factLine(listing).length
                    ? factLine(listing).join(' · ')
                    : 'This listing has no rent, size or distance set, so nothing here can print one. '
                      + 'Fill those in on the listing and the flyer fills itself.'}
                </div>
              )}
            </div>

            {/* ── 2. The channel ───────────────────────────────────────────── */}
            <div className="pm-card">
              <div className="pm-step">Step 2</div>
              <div className="pm-h2">Where are you going to post it?</div>
              <p className="pm-note">
                Picking one makes a tracked link for that place. Same link every time you come
                back — reposting in the same group this month is one push, not two.
              </p>
              <div className="pm-chips">
                {data.channels.map(c => (
                  <button
                    key={c.id}
                    className={`pm-chip${channelId === c.id ? ' on' : ''}`}
                    onClick={() => pickChannel(c.id, listingId)}
                    disabled={minting}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {channel && <div className="pm-guide">{channel.guidance}</div>}
              {minting && <div className="pm-note" style={{ marginTop: 10 }}>Making your link…</div>}

              {shortLink && (
                <div className="pm-link">
                  <QrCode text={shortLink} size={104} quiet={2} />
                  <div style={{ minWidth: 0 }}>
                    <div className="pm-lab">Your tracked link</div>
                    <div className="pm-code">{shortLink}</div>
                    <div className="pm-row" style={{ marginTop: 9 }}>
                      <button className="pm-btn primary" onClick={() => copy(shortLink, 'link')}>
                        {copied === 'link' ? 'Copied' : 'Copy link'}
                      </button>
                      <a className="pm-btn" href={shortLink} target="_blank" rel="noreferrer">Open it</a>
                    </div>
                    <div className="pm-note" style={{ marginTop: 8 }}>
                      Short on purpose: it is typeable off a flyer, it makes a QR code that scans
                      from across a corridor, and it keeps working if the listing changes.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ── 3a. The words ────────────────────────────────────────────── */}
            {!!blocks.length && (
              <div className="pm-card">
                <div className="pm-step">Step 3</div>
                <div className="pm-h2">Copy the words</div>
                <p className="pm-note">
                  Written as you, not as us — the groups that delete agent spam keep posts from an
                  owner. Edit freely before you send; nothing here is sent for you.
                </p>
                <div className="pm-blocks">
                  {blocks.map(b => (
                    <div className="pm-block" key={b.id}>
                      <div className="pm-brow">
                        <div>
                          <div className="pm-blab">{b.label}</div>
                          <div className="pm-bblurb">{b.blurb}</div>
                        </div>
                        <button className="pm-btn tiny" onClick={() => copy(b.text, b.id)}>
                          {copied === b.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <div className="pm-cap">{b.text}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── 3b. The paper ────────────────────────────────────────────── */}
            {shortLink && listing && (
              <div className="pm-card">
                <div className="pm-step">Step 3 · on paper</div>
                <div className="pm-h2">Print it</div>
                <p className="pm-note">
                  Real paper dimensions, so what you see is what comes out. The QR is drawn here
                  rather than fetched, which is why it stays sharp at any printer resolution.
                </p>
                <div className="pm-mats">
                  {data.materials.map(m => (
                    <button
                      key={m.id}
                      className={`pm-mat${materialId === m.id ? ' on' : ''}`}
                      onClick={() => setMaterialId(m.id)}
                    >
                      <div className="t">{m.label}</div>
                      <div className="b">
                        {m.perSheet} per sheet{m.tearOffs ? ` · ${m.tearOffs} tear-off tabs` : ''}
                      </div>
                      <div className="b">{m.blurb}</div>
                    </button>
                  ))}
                </div>
                <div className="pm-row" style={{ marginTop: 14 }}>
                  <label className="pm-lab" htmlFor="pm-copies">Sheets</label>
                  <input
                    id="pm-copies" className="pm-in" type="number" min={1} max={20}
                    value={copies}
                    onChange={e => setCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                    style={{ width: 80 }}
                  />
                  <button className="pm-btn primary" onClick={() => window.print()}>Print</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* The paper itself, outside the `.gm-noprint` chrome. */}
      {printable && listing && shortLink && (
        <div className="gm-stage" style={{ marginTop: 18 }}>
          {sheets.map(i => (
            <div className="gm-sheet" key={i}>
              <ListingSheet material={printable} listing={listing} shortLink={shortLink} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&display=swap');

  .pm-body { max-width: 980px; margin: 0 auto; padding: 28px 20px 90px; font-family: 'DM Sans', sans-serif; }
  .pm-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 18px; }
  .pm-h1 { font-size: 24px; font-weight: 700; color: #0f172a; letter-spacing: -0.4px; }
  .pm-sub { font-size: 13px; color: #64748b; margin-top: 5px; max-width: 620px; line-height: 1.6; }
  .pm-ln { color: #0f7a43; font-weight: 600; text-decoration: none; }
  .pm-ln:hover { text-decoration: underline; }
  .pm-free { flex-shrink: 0; background: #ecfdf5; border: 1.5px solid #a7f3d0; color: #065f46; border-radius: 20px; padding: 6px 14px; font-size: 11.5px; font-weight: 700; }
  .pm-boost { display: flex; gap: 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; background: #fffafb; border: 1.5px solid #f3cdd8; border-radius: 12px; padding: 15px 17px; margin-bottom: 16px; font-size: 13px; color: #4a4a4a; line-height: 1.65; }
  .pm-boost strong { color: #6c002a; }
  .pm-boost-btn { flex-shrink: 0; text-decoration: none; }

  .pm-card { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 13px; padding: 18px 20px; margin-bottom: 14px; }
  .pm-step { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: #94a3b8; margin-bottom: 5px; }
  .pm-h2 { font-size: 16px; font-weight: 700; color: #0f172a; letter-spacing: -0.2px; }
  .pm-note { font-size: 12px; color: #64748b; line-height: 1.6; margin-top: 5px; max-width: 640px; }
  .pm-lab { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #94a3b8; }

  .pm-sel, .pm-in { border: 1.5px solid #e2e8f0; border-radius: 9px; padding: 9px 11px; font-size: 13.5px; color: #0f172a; background: #fff; font-family: inherit; margin-top: 12px; }
  .pm-sel { width: 100%; max-width: 420px; }
  .pm-in { margin-top: 0; }
  .pm-facts { font-size: 12.5px; color: #475569; line-height: 1.6; margin-top: 10px; background: #f8fafc; border-radius: 9px; padding: 10px 12px; }

  .pm-chips { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
  .pm-chip { background: #fff; border: 1.5px solid #e2e8f0; border-radius: 20px; padding: 7px 15px; font-size: 12.5px; font-weight: 600; color: #475569; cursor: pointer; font-family: inherit; }
  .pm-chip:hover:not(:disabled) { border-color: #0f7a43; color: #0f7a43; }
  .pm-chip.on { background: #0f7a43; border-color: #0f7a43; color: #fff; }
  .pm-chip:disabled { opacity: 0.55; cursor: progress; }
  .pm-guide { font-size: 12.5px; color: #475569; line-height: 1.6; margin-top: 11px; border-left: 3px solid #a7f3d0; padding-left: 11px; }

  .pm-link { display: flex; gap: 16px; align-items: flex-start; margin-top: 16px; background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 11px; padding: 14px; }
  .pm-code { font-family: ui-monospace, Menlo, monospace; font-size: 13px; font-weight: 700; color: #0f172a; margin-top: 4px; word-break: break-all; }
  .pm-row { display: flex; gap: 9px; align-items: center; flex-wrap: wrap; }

  .pm-btn { border: 1.5px solid #e2e8f0; background: #fff; border-radius: 9px; padding: 8px 14px; font-size: 12.5px; font-weight: 700; color: #0f172a; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
  .pm-btn:hover { border-color: #cbd5e1; }
  .pm-btn.primary { background: #0f7a43; border-color: #0f7a43; color: #fff; }
  .pm-btn.primary:hover { background: #0c6336; }
  .pm-btn.tiny { padding: 5px 10px; font-size: 11.5px; }

  .pm-blocks { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
  .pm-block { border: 1.5px solid #e2e8f0; border-radius: 11px; padding: 13px; }
  .pm-brow { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; margin-bottom: 9px; }
  .pm-blab { font-size: 12.5px; font-weight: 700; color: #0f172a; }
  .pm-bblurb { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-top: 2px; }
  .pm-cap { background: #f8fafc; border: 1px solid #eef2f6; border-radius: 9px; padding: 11px 12px; font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; line-height: 1.65; white-space: pre-wrap; color: #0f172a; }

  .pm-mats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 13px; }
  .pm-mat { text-align: left; background: #fff; border: 1.5px solid #e2e8f0; border-radius: 11px; padding: 12px 13px; cursor: pointer; font-family: inherit; }
  .pm-mat:hover { border-color: #0f7a43; }
  .pm-mat.on { border-color: #0f7a43; background: #f0fdf4; }
  .pm-mat .t { font-size: 13px; font-weight: 700; color: #0f172a; }
  .pm-mat .b { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-top: 3px; }

  .pm-err { background: #fef2f2; border: 1.5px solid #fecaca; color: #991b1b; border-radius: 10px; padding: 11px 14px; font-size: 13px; margin-bottom: 14px; }
  .pm-empty { background: #fff; border: 1.5px dashed #cbd5e1; border-radius: 13px; padding: 26px 22px; font-size: 13.5px; color: #475569; line-height: 1.65; }

  @media (max-width: 760px) {
    .pm-blocks, .pm-mats { grid-template-columns: 1fr; }
    .pm-link { flex-direction: column; }
  }
`
