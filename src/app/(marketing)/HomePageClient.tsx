'use client'

import '@/styles/brand-tokens.css'
import { Suspense, useState, useEffect, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { getProperties, type Property } from '@/lib/properties'
import SaveButton from '@/components/SaveButton'
import { QUICK_ACTION_EVENT } from '@/lib/honeyQuickActions'
import { featuredHomes, heroSlides, moveInLabel } from '@/lib/featuredHomes'
import PhotoPlaceholder from '@/components/listing/PhotoPlaceholder'
import { needsPlaceholder } from '@/lib/listingPlaceholder'

/*
 * ─────────────────────────────────────────────────────────────────────────────
 * THE HOME PAGE, REBUILT AROUND ONE JOB
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A student arriving on a phone wants one thing: to see places. Everything
 * that is not a place, a filter, or the way to more places has been deleted —
 * the trust manifesto, the four-item "why us" grid, the landlord pitch bands,
 * the three-figure stat strip. None of them were what anyone came for, and on
 * a 390px screen they were eight scrolls of reading between the visitor and
 * the inventory.
 *
 * What is left, in order, is what Zillow/Redfin/Apartments.com all converge
 * on for a phone: a photograph with a search field on it, one hairline of
 * proof, a row of one-tap searches, then the homes — with the first card
 * breaking the fold on a 390×844 screen so the page visibly *has* listings
 * before anybody scrolls. Three thumb-flicks gets to the end of the shelf.
 *
 * The landlord side is not deleted from the site, only from this page: the
 * hamburger menu's second group and the footer both carry it. This page sells
 * one audience at a time.
 */

// ─── SLIM PROOF LINE ─────────────────────────────────────────────────────────
// What used to be a three-figure stat strip with count-up animation. The
// figures are real (a `security definer` aggregate over leads/site_visits) but
// a student does not choose a flat because a counter spun, so they are one
// 12px line that wraps, not a band. Anything we cannot count is not here:
// there is no invented "12 people viewing" any more.
function ProofLine({ homeCount, renterCount }: { homeCount: number; renterCount: number }) {
  const bits = [
    homeCount > 0 ? `${homeCount} verified ${homeCount === 1 ? 'home' : 'homes'}` : null,
    'Walk, bike or light rail to ASU',
    renterCount >= 25 ? `${renterCount.toLocaleString()} students have inquired` : null,
    'No broker fees',
  ].filter(Boolean) as string[]

  return (
    <div className="proof" role="note">
      {bits.map((b, i) => (
        <span key={b} className="proof-bit">
          {i > 0 && <span className="proof-sep" aria-hidden="true">·</span>}
          {b}
        </span>
      ))}
    </div>
  )
}

// ─── ONE-TAP SEARCHES ────────────────────────────────────────────────────────
// Each chip is a real, linkable browse query — the five params `/homes` reads.
// `?q=` matches a listing's name and address only, so nothing here is a word
// like "furnished" that would land on a guaranteed-empty page.
const QUICK_SEARCHES: { href: string; label: string }[] = [
  { href: '/homes?price_max=800',   label: 'Under $800' },
  { href: '/homes?distance_max=0.6', label: 'Walk to campus' },
  { href: '/homes?beds=2',          label: '2+ beds' },
  { href: '/homes?type=sublease',   label: 'Subleases' },
  { href: '/homes?type=lease_transfer', label: 'Lease takeovers' },
  { href: '/homes',                 label: 'See everything' },
]

// ─── LISTING CARD ────────────────────────────────────────────────────────────
// The same card the browse page draws, so a student learns one object once.
// Scan order is Redfin's, because it is the order the decision is made in:
// price → beds/baths/distance → name → when you can move in.
function ListingCard({ h, today, eager = false }: { h: Property; today: string; eager?: boolean }) {
  const img = h.images?.[0]
  const moveIn = moveInLabel(h, today)
  const dist = typeof h.asu_distance === 'number' && h.asu_distance > 0
    ? (h.asu_distance <= 0.4 ? 'Walk to ASU' : `${h.asu_distance} mi to ASU`)
    : null
  const typeLabel = h.listing_type === 'sublease' ? 'Sublease'
    : h.listing_type === 'lease_transfer' ? 'Lease takeover'
    : null
  // Where it is, in the words a student uses — the first line of the address,
  // which is the street or the complex, never the city/state tail.
  const where = (h.address || '').split(',')[0]?.trim() || 'Tempe, AZ'

  return (
    <Link href={`/homes/${h.slug}`} prefetch className="card">
      <div className="card-media">
        {needsPlaceholder(h.images)
          ? <PhotoPlaceholder slug={h.slug} name={h.name} variant="card" />
          /* eslint-disable-next-line @next/next/no-img-element */
          : <img src={img} alt={h.name} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} />}
        <SaveButton slug={h.slug} />
        {typeLabel && <span className="card-tag">{typeLabel}</span>}
      </div>

      <div className="card-body">
        {/* Price is the headline. It is the first thing read and the only
            thing at this size, so a card can be sorted by eye. */}
        <div className="card-price">
          ${h.price?.toLocaleString()}<span>/mo</span>
        </div>
        <div className="card-facts">
          {[
            h.beds > 0 ? `${h.beds} bd` : null,
            h.baths > 0 ? `${h.baths} ba` : null,
            dist,
          ].filter(Boolean).join(' · ')}
        </div>
        <div className="card-name">{h.name}</div>
        <div className="card-where">{where}</div>
        {moveIn && <div className="card-movein">{moveIn}</div>}
      </div>
    </Link>
  )
}

// ─── HERO SEARCH ─────────────────────────────────────────────────────────────
// One white pill on the photograph: where, and Search. Beds and budget are NOT
// in here on a phone — they are two taps that answer nothing until there are
// results on screen, and the chips below plus the browse filters cover them.
//
// Deliberately not a native GET form: a document load would throw away the
// prerendered browse page. The param names match HomesPageClient's.
function HeroSearch({ loading }: { loading: boolean }) {
  const router = useRouter()
  const [q, setQ] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const term = q.trim()
    router.push(term ? `/homes?q=${encodeURIComponent(term)}` : '/homes')
  }

  return (
    <form className="hs" onSubmit={submit} role="search">
      <label className="hs-sr" htmlFor="hs-q">Search homes near ASU</label>
      <div className="hs-bar">
        <span className="hs-icon" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 20.5 20.5" />
          </svg>
        </span>
        <input
          id="hs-q"
          type="search"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Complex, street or area"
          autoComplete="off"
        />
        <button type="submit" className="hs-go" disabled={loading}>
          <span className="hs-go-full">Search</span>
          <span className="hs-go-short" aria-hidden="true">→</span>
        </button>
      </div>
    </form>
  )
}

// ─── HERO PHOTO ──────────────────────────────────────────────────────────────
/** The featured homes the hero rotates through. */
export function pickHeroSlides(list: Property[]): Property[] {
  return heroSlides(list, 'delrio-house')
}

const HERO_ROTATE_MS = 7000

function HeroPhoto({ home, eager }: { home: Property; eager: boolean }) {
  const img = home.images?.[0]
  return (
    <div className="hero-bg">
      {needsPlaceholder(home.images)
        ? <PhotoPlaceholder slug={home.slug} name={home.name} variant="hero" />
        /* eslint-disable-next-line @next/next/no-img-element */
        : <img src={img} alt="" loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'low'} />}
      <div className="hero-scrim" aria-hidden="true" />
    </div>
  )
}

/**
 * Crossfading layers, not a translating track: the copy is written ON the
 * photograph and sliding it sideways would drag the headline with it. Every
 * slide is in the DOM from first paint so the markup still names each
 * featured home to a crawler.
 */
function HeroSlider({ homes, children }: { homes: Property[]; children: React.ReactNode }) {
  const [index, setIndex] = useState(0)
  const count = homes.length

  useEffect(() => {
    if (count < 2) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => setIndex(i => (i + 1) % count), HERO_ROTATE_MS)
    return () => window.clearInterval(id)
  }, [count])

  const go = useCallback((n: number) => setIndex(((n % count) + count) % count), [count])
  const current = homes[Math.min(index, count - 1)]

  return (
    <section className="hero">
      {homes.map((h, i) => (
        <div key={h.slug} className={`hero-slide${i === index ? ' is-current' : ''}`} aria-hidden={i !== index}>
          <HeroPhoto home={h} eager={i === 0} />
        </div>
      ))}

      <div className="hero-inner">
        {children}

        {/* The home in the photograph, named. One line, because the card for
            it is a few hundred pixels below and says everything else. */}
        <div className="hero-foot">
          <Link href={`/homes/${current.slug}`} className="hero-credit">
            <span className="hero-credit-name">{current.name}</span>
            <span className="hero-credit-price">${current.price?.toLocaleString()}/mo</span>
            <span aria-hidden="true">→</span>
          </Link>
          {count > 1 && (
            <div className="hero-dots" role="group" aria-label="Featured homes">
              {homes.map((h, i) => (
                <button
                  key={h.slug}
                  type="button"
                  className={`hero-dot${i === index ? ' is-current' : ''}`}
                  aria-label={`Show ${h.name}`}
                  aria-current={i === index}
                  onClick={() => go(i)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

// ─── SKELETON ────────────────────────────────────────────────────────────────
function CardSkeleton() {
  return (
    <div className="grid">
      {[1, 2, 3, 4].map(n => (
        <div key={n} className="card card--skel" aria-hidden="true">
          <div className="card-media skel-media" />
          <div className="card-body">
            <div className="skel-line" style={{ width: '42%', height: 18 }} />
            <div className="skel-line" style={{ width: '64%' }} />
            <div className="skel-line" style={{ width: '54%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── MAIN ────────────────────────────────────────────────────────────────────
type HomePageProps = {
  initialProperties?: Property[]
  /** Real all-time visits lifted by the hero's floor — see heroActivity.ts. */
  visitCount?: number
  /** Inquiries ever sent through the platform. Counted, never floored. */
  inquiryCount?: number
  /** Distinct renters who have inquired. Counted, never floored. */
  renterCount?: number
}

function HomePageInner({ initialProperties, renterCount = 0 }: HomePageProps) {
  const searchParams = useSearchParams()
  const guestName = searchParams.get('name') || ''

  const hasInitial = !!(initialProperties && initialProperties.length > 0)
  const [properties, setProperties] = useState<Property[]>(initialProperties ?? [])
  const [loading, setLoading] = useState(!hasInitial)

  useEffect(() => {
    // Listings are server-rendered into the initial HTML; the client fetch is
    // only a fallback for when they were not provided.
    if (!hasInitial) {
      getProperties({ marketingOnly: true }).then(data => { setProperties(data); setLoading(false) })
    }
  }, [hasInitial])

  // Honey's "View Photos" from the launcher, which cannot reach into this tree
  // from the root layout. With no listing chosen there is nothing to open full
  // screen, so the honest answer is the homes already on this page.
  useEffect(() => {
    const onAction = (e: Event) => {
      if ((e as CustomEvent<{ action?: string }>).detail?.action !== 'photos') return
      document.getElementById('listings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    window.addEventListener(QUICK_ACTION_EVENT, onAction)
    return () => window.removeEventListener(QUICK_ACTION_EVENT, onAction)
  }, [])

  // Only featured listings reach the shelf; everything live is at /homes, and
  // `properties.length` still counts all of it — the link under the shelf
  // would be lying if it counted only the featured ones.
  const shelf = useMemo(() => featuredHomes(properties), [properties])
  const slides = useMemo(() => pickHeroSlides(properties), [properties])

  // One "today" per render, in Phoenix — the day boundary every date in this
  // product is decided on, so every card agrees on what "now" is.
  const today = useMemo(
    () => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date()),
    [],
  )

  const heroHead = (
    <div className="hero-head">
      <div className="hero-live">
        <span className="hero-live-dot" aria-hidden="true" />
        {loading ? 'Verified homes near ASU · Tempe' : `${properties.length} verified ${properties.length === 1 ? 'home' : 'homes'} near ASU`}
      </div>
      <h1 className="hero-h1">
        Housing near ASU,<br /><em>found in minutes.</em>
      </h1>
      <HeroSearch loading={loading} />
    </div>
  )

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html { scroll-behavior: smooth; }
        body { font-family: var(--hh-font-ui); background: var(--hh-bg); color: var(--hh-text); }

        .wrap { max-width: 1200px; margin: 0 auto; padding: 0 16px; }

        /* ── PERSONAL BAR ── */
        .personal-bar { background: var(--hh-surface-dark); padding: 8px 16px; display: flex; align-items: center;
          justify-content: center; gap: 7px; font-size: 12.5px; color: #F3DDE3; text-align: center; line-height: 1.4; }
        .personal-bar strong { color: var(--hh-accent); font-weight: 600; }

        /* ── HERO ─────────────────────────────────────────────────────────
           Sized so the top of the first listing card is visible on a 390×844
           phone: the photograph is the welcome, not the destination. It used
           to be min(84vh,620px) on a phone, which filled the screen and told
           a visitor the site had nothing under it.

           Outside .wrap on purpose, so the photo runs edge to edge without
           any 100vw arithmetic — that trick measures the viewport *including*
           the scrollbar and is what once let this page scroll sideways. */
        .hero { position: relative; isolation: isolate; overflow: hidden;
          min-height: 420px; display: flex; background: var(--hh-hive-900); }
        .hero-slide { position: absolute; inset: 0; opacity: 0; transition: opacity 0.7s ease; pointer-events: none; }
        .hero-slide.is-current { opacity: 1; pointer-events: auto; }
        @media (prefers-reduced-motion: reduce) { .hero-slide { transition: none } }

        .hero-bg { position: absolute; inset: 0; }
        .hero-bg img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .hero-scrim { position: absolute; inset: 0;
          background:
            linear-gradient(to top, rgba(28,8,16,0.82) 0%, rgba(28,8,16,0.38) 44%, rgba(28,8,16,0.30) 70%, rgba(28,8,16,0.55) 100%),
            radial-gradient(ellipse 80% 60% at 50% 44%, rgba(28,8,16,0.50) 0%, rgba(28,8,16,0.12) 70%, rgba(28,8,16,0) 100%); }

        .hero-inner { position: relative; z-index: 2; width: 100%; max-width: 1200px; margin: 0 auto;
          padding: 30px 16px 14px; display: flex; flex-direction: column; justify-content: center; gap: 18px; }
        .hero-head { flex: 1; width: 100%; max-width: 760px; margin: 0 auto;
          display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }

        .hero-live { display: inline-flex; align-items: center; gap: 7px; background: rgba(255,255,255,0.94);
          border: 1px solid rgba(255,255,255,0.5); border-radius: 100px; padding: 5px 12px 5px 9px;
          font-size: 11.5px; font-weight: 600; color: var(--hh-ink-900); backdrop-filter: blur(8px); margin-bottom: 12px; }
        .hero-live-dot { position: relative; width: 6px; height: 6px; border-radius: 50%; background: var(--hh-status-live); flex-shrink: 0; }
        .hero-live-dot::after { content: ''; position: absolute; inset: -4px; border-radius: 50%;
          border: 1px solid var(--hh-status-live); animation: livePulse 2.4s ease-out infinite; }
        @keyframes livePulse { 0% { transform: scale(0.6); opacity: 0.9 } 70%,100% { transform: scale(1.5); opacity: 0 } }
        @media (prefers-reduced-motion: reduce) { .hero-live-dot::after { animation: none; opacity: 0.35 } }

        .hero-h1 { font-family: var(--hh-font-display); font-size: 30px; font-weight: 350; line-height: 1.04;
          letter-spacing: -0.03em; color: #fff; margin: 0 0 16px; text-wrap: balance;
          text-shadow: 0 2px 18px rgba(28,8,16,0.4); }
        /* Gold, not maroon: maroon italic on a dark scrim is near-invisible.
           The rule it must never break is the other direction — gold text
           never goes on a LIGHT band, where it is 1.6:1. */
        .hero-h1 em { color: var(--hh-accent); font-style: italic; }

        /* ── HERO SEARCH ── */
        .hs { width: 100%; max-width: 560px; }
        .hs-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        .hs-bar { display: flex; align-items: center; gap: 8px; background: #fff; border-radius: 100px;
          padding: 5px 5px 5px 15px; box-shadow: 0 18px 42px -16px rgba(28,8,16,0.6), 0 2px 6px rgba(28,8,16,0.16); }
        .hs-icon { display: flex; color: var(--hh-ink-400); flex-shrink: 0; }
        .hs-bar input { flex: 1; min-width: 0; border: none; outline: none; background: none;
          /* 16px or iOS Safari zooms the whole page on focus. */
          font-size: 16px; font-family: var(--hh-font-ui); color: var(--hh-text); letter-spacing: -0.01em; }
        .hs-bar input::placeholder { color: var(--hh-text-placeholder); }
        .hs-bar input::-webkit-search-cancel-button { -webkit-appearance: none }
        /* The one honey element in the band. Gold FILLS, with ink on top —
           never gold text. */
        .hs-go { flex-shrink: 0; height: 42px; min-width: 42px; padding: 0 20px; border: none; border-radius: 100px;
          background: var(--hh-accent); color: var(--hh-ink-900); font-family: var(--hh-font-ui);
          font-size: 14.5px; font-weight: 700; letter-spacing: -0.01em; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
          transition: background 0.15s, transform 0.12s; }
        .hs-go:hover { background: var(--hh-accent-strong); color: #fff }
        .hs-go:active { transform: scale(0.97) }
        .hs-go:disabled { opacity: 0.7; cursor: default }
        .hs-go-short { display: none }

        /* ── HERO FOOT ── */
        .hero-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .hero-credit { display: inline-flex; align-items: center; gap: 8px; min-width: 0;
          background: rgba(22,14,18,0.55); border: 1px solid rgba(255,255,255,0.2); backdrop-filter: blur(10px);
          border-radius: 100px; padding: 7px 14px; color: #fff; text-decoration: none; font-size: 12.5px; }
        .hero-credit-name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hero-credit-price { color: var(--hh-accent-soft); font-weight: 600; flex-shrink: 0; }
        .hero-dots { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
        .hero-dot { width: 7px; height: 7px; padding: 0; border: none; border-radius: 50%; cursor: pointer;
          background: rgba(255,255,255,0.45); transition: background 0.15s, width 0.15s; }
        .hero-dot.is-current { background: #fff; width: 18px; border-radius: 100px; }
        .hero-dot:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }

        /* ── PROOF (a hairline, not a band) ── */
        .proof { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0 4px;
          padding: 11px 16px 2px; font-size: 12px; color: var(--hh-text-muted); line-height: 1.5; text-align: center; }
        .proof-bit { white-space: nowrap }
        .proof-sep { padding: 0 6px; color: var(--hh-ink-300) }

        /* ── ONE-TAP SEARCHES ──
           A single row that scrolls sideways on a phone, the way every app
           store and marketplace does it — a wrapping grid of six chips was
           three rows of the first screen. */
        .chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none;
          padding: 12px 16px 14px; scroll-snap-type: x proximity; -webkit-overflow-scrolling: touch; }
        .chips::-webkit-scrollbar { display: none }
        .chip { flex-shrink: 0; scroll-snap-align: start; display: inline-flex; align-items: center; height: 36px;
          padding: 0 15px; border-radius: 100px; border: 1px solid var(--hh-border-faint); background: #fff;
          font-size: 13px; font-weight: 500; color: var(--hh-text-2); text-decoration: none;
          white-space: nowrap; transition: border-color 0.15s, color 0.15s, background 0.15s; }
        .chip:hover { border-color: var(--hh-primary); color: var(--hh-primary); background: var(--hh-hive-50) }

        /* ── SHELF HEAD ── */
        .shelf-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
          padding: 6px 0 12px; }
        .shelf-title { font-family: var(--hh-font-display); font-size: 20px; font-weight: 400;
          letter-spacing: -0.02em; color: var(--hh-text); }
        .shelf-all { font-size: 13px; font-weight: 600; color: var(--hh-primary); text-decoration: none;
          white-space: nowrap; flex-shrink: 0; }
        .shelf-all:hover { text-decoration: underline }

        /* ── GRID ── */
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

        /* ── CARD ── */
        .card { display: block; text-decoration: none; color: inherit; background: #fff;
          border: 1px solid var(--hh-border-faint); border-radius: 14px; overflow: hidden;
          box-shadow: var(--hh-shadow-sm); transition: transform 0.18s, box-shadow 0.18s, border-color 0.18s; }
        .card:hover { transform: translateY(-3px); box-shadow: var(--hh-shadow-md); border-color: var(--hh-border) }
        .card-media { position: relative; aspect-ratio: 4 / 3; background: var(--hh-bg-alt); overflow: hidden }
        .card-media img { width: 100%; height: 100%; object-fit: cover; display: block }
        .card-tag { position: absolute; top: 8px; left: 8px; z-index: 2; font-size: 9.5px; font-weight: 800;
          letter-spacing: 0.04em; text-transform: uppercase; padding: 4px 9px; border-radius: 100px;
          background: rgba(108,0,42,0.92); color: #fff; backdrop-filter: blur(6px); }
        .card-body { padding: 10px 12px 12px }
        .card-price { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; color: var(--hh-text); line-height: 1.1 }
        .card-price span { font-size: 11.5px; font-weight: 500; color: var(--hh-text-muted) }
        .card-facts { margin-top: 3px; font-size: 12.5px; font-weight: 500; color: var(--hh-text-2) }
        .card-name { margin-top: 5px; font-size: 13px; font-weight: 500; color: var(--hh-text);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .card-where { font-size: 12px; color: var(--hh-text-muted);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .card-movein { margin-top: 6px; display: inline-block; font-size: 11px; font-weight: 600; color: #0f6b43;
          background: rgba(16,185,129,0.09); border: 1px solid rgba(16,185,129,0.22);
          padding: 2px 8px; border-radius: 100px; }

        /* Skeleton */
        .card--skel { pointer-events: none }
        .skel-media { background: linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%);
          background-size: 200% 100%; animation: shimmer 1.4s infinite; }
        .skel-line { height: 12px; border-radius: 4px; background: var(--hh-bg-alt); margin-top: 8px }
        @keyframes shimmer { 0% { background-position: 100% 0 } 100% { background-position: -100% 0 } }

        /* ── SEE ALL ── */
        .all-cta { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%;
          margin: 18px 0 44px; padding: 15px 22px; border-radius: 100px; border: 1.5px solid var(--hh-border);
          background: #fff; color: var(--hh-text); font-family: var(--hh-font-ui); font-size: 15px;
          font-weight: 600; letter-spacing: -0.01em; text-decoration: none; transition: border-color 0.15s, background 0.15s; }
        .all-cta:hover { border-color: var(--hh-primary); color: var(--hh-primary); background: var(--hh-hive-50) }

        /* ── EMPTY ── */
        .empty { text-align: center; padding: 44px 16px 52px }
        .empty-title { font-family: var(--hh-font-display); font-size: 21px; font-weight: 350; margin-bottom: 6px }
        .empty-sub { font-size: 13.5px; color: var(--hh-text-muted); margin-bottom: 18px; line-height: 1.6 }
        .empty-cta { display: inline-flex; align-items: center; gap: 8px; padding: 13px 22px; border-radius: 100px;
          background: var(--hh-accent); color: var(--hh-ink-900); font-size: 14.5px; font-weight: 700; text-decoration: none }

        /* ── TABLET AND UP ──────────────────────────────────────────────── */
        @media (min-width: 700px) {
          .wrap { padding: 0 24px }
          .hero { min-height: min(62vh, 520px) }
          .hero-inner { padding: 48px 24px 20px; gap: 26px }
          .hero-h1 { font-size: clamp(38px, 4.6vw, 56px); margin-bottom: 22px }
          .hero-live { font-size: 12px; margin-bottom: 16px }
          .hs-bar { padding: 6px 6px 6px 18px }
          .hs-go { height: 46px; font-size: 15px }
          .proof { padding: 16px 24px 4px; font-size: 13px }
          .chips { padding: 14px 24px 18px; flex-wrap: wrap; overflow: visible; justify-content: center }
          .shelf-head { padding: 10px 0 16px }
          .shelf-title { font-size: 26px }
          .grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 16px }
          .card-body { padding: 12px 14px 14px }
          .card-price { font-size: 19px }
          .all-cta { width: auto; margin: 26px auto 60px }
        }
        @media (min-width: 1100px) {
          .hero-h1 { font-size: 56px }
        }
      `}</style>

      {/* A named visitor, in one line. */}
      {guestName && (
        <div className="personal-bar">
          <span>Hey <strong>{guestName}</strong> — these are live near ASU right now.</span>
        </div>
      )}

      {slides.length > 0 ? (
        <HeroSlider homes={slides}>{heroHead}</HeroSlider>
      ) : (
        /* Nothing featured: the band keeps its shape rather than collapsing
           the headline onto bare cream, and deliberately does NOT fall back
           to an unfeatured listing — the shelf below says these are the
           featured homes and a hero contradicting it is worse than none. */
        <section className="hero">
          <div className="hero-bg"><div className="hero-scrim" aria-hidden="true" /></div>
          <div className="hero-inner">{heroHead}</div>
        </section>
      )}

      <ProofLine homeCount={loading ? 0 : properties.length} renterCount={renterCount} />

      <div className="chips">
        {QUICK_SEARCHES.map(c => (
          <Link key={c.href} href={c.href} className="chip">{c.label}</Link>
        ))}
      </div>

      <div className="wrap">
        {/* Honey's "View Photos" target. */}
        <div id="listings" style={{ scrollMarginTop: 72 }} />

        {loading ? (
          <CardSkeleton />
        ) : properties.length === 0 ? (
          <div className="empty">
            <div className="empty-title">No homes live right now</div>
            <p className="empty-sub">Tell us what you need and we will match you the day one lists.</p>
            <Link href="/looking" className="empty-cta">Tell us what you need<span aria-hidden="true">→</span></Link>
          </div>
        ) : (
          <>
            <div className="shelf-head">
              <h2 className="shelf-title">{shelf.length > 0 ? 'Featured near ASU' : 'Live near ASU'}</h2>
              <Link href="/homes" className="shelf-all">All {properties.length} homes →</Link>
            </div>

            {shelf.length > 0 ? (
              <div className="grid">
                {shelf.map((h, i) => <ListingCard key={h.slug} h={h} today={today} eager={i < 2} />)}
              </div>
            ) : (
              /* Nothing featured. Rather than an apology, the newest live
                 listings — a student does not care which toggle is off. */
              <div className="grid">
                {properties.slice(0, 8).map((h, i) => <ListingCard key={h.slug} h={h} today={today} eager={i < 2} />)}
              </div>
            )}

            <Link href="/homes" className="all-cta">
              See all {properties.length} homes<span aria-hidden="true">→</span>
            </Link>
          </>
        )}
      </div>
    </>
  )
}

export default function HomePageClient(props: HomePageProps) {
  return (
    <Suspense fallback={null}>
      <HomePageInner {...props} />
    </Suspense>
  )
}
