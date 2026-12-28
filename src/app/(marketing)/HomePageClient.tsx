'use client'

import '@/styles/brand-tokens.css'
import { Suspense, useState, useEffect, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { getProperties, type Property } from '@/lib/properties'
import { PLANS, formatMonthly } from '@/lib/landlordPlans'
import { FREE_PROPERTY_LIMIT } from '@/lib/landlordAccess'
import {
  viewersRightNow,
  nextVisitTick,
  VISIT_TICK_MS,
  COUNT_UP_MS,
  COUNT_UP_RUNWAY,
} from '@/lib/heroActivity'
import SaveButton from '@/components/SaveButton'
import { QUICK_ACTION_EVENT } from '@/lib/honeyQuickActions'
import { featuredHomes, heroSlides, moveInLabel } from '@/lib/featuredHomes'
import PhotoPlaceholder from '@/components/listing/PhotoPlaceholder'
import { needsPlaceholder } from '@/lib/listingPlaceholder'

// ─── TRUST SECTION ────────────────────────────────────────────────────────────
const TRUST_ITEMS = [
  {
    n: '01',
    title: 'ID-verified hosts',
    desc: 'Government ID + proof of ownership before any home goes live.',
  },
  {
    n: '02',
    title: 'Photos from this month',
    desc: 'No bait-and-switch. We require fresh imagery every 60 days.',
  },
  {
    n: '03',
    title: 'No-ghost policy',
    desc: 'Hosts who go silent get delisted. Period.',
  },
  {
    n: '04',
    title: 'Real reviews only',
    desc: 'Reviews come from verified lease signers. No bots, no astroturf.',
  },
]

function TrustSection() {
  return (
    <div className="trust-section">
      <div className="trust-left">
        <div className="trust-eyebrow">Why ASU students trust us</div>
        <h2 className="trust-title">The anti-scam<br /><em>marketplace.</em></h2>
        <p className="trust-desc">
          Facebook groups and Craigslist gave us deposit scams and ghost landlords.
          HomeHive is built so that can&rsquo;t happen.
        </p>
        <div className="trust-btns">
          <a href="/how-it-works#trust" className="trust-btn-primary">Read our trust policy</a>
          <a href="/how-it-works#verification" className="trust-btn-ghost">How verification works</a>
        </div>
      </div>
      <div className="trust-right">
        {TRUST_ITEMS.map(item => (
          <div key={item.n} className="trust-card">
            <div className="trust-card-num">{item.n}</div>
            <div className="trust-card-title">{item.title}</div>
            <div className="trust-card-desc">{item.desc}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── SKELETON ─────────────────────────────────────────────────────────────────
function SkeletonRow() {
  return (
    <div style={{ marginBottom: '52px' }}>
      <div style={{ height: '22px', width: '200px', background: 'var(--hh-bg-alt)', borderRadius: '6px', marginBottom: '8px' }} />
      <div style={{ height: '13px', width: '140px', background: 'var(--hh-bg-alt)', borderRadius: '6px', marginBottom: '22px' }} />
      {/* Shaped like the real card — one bordered white surface with the photo
          flush to the top and a divided price foot — so the swap from skeleton
          to listings does not change the geometry of the row. */}
      <div className="lc-grid">
        {[1, 2, 3, 4].map(n => (
          <div key={n} style={{ background: '#fff', border: '1px solid var(--hh-border-faint)', borderRadius: '16px', overflow: 'hidden', boxShadow: 'var(--hh-shadow-sm)' }}>
            <div style={{ aspectRatio: '4 / 3', background: 'linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite' }} />
            <div style={{ padding: '13px 15px 14px' }}>
              <div style={{ height: '15px', background: 'var(--hh-bg-alt)', borderRadius: '4px', width: '75%' }} />
              <div style={{ height: '13px', background: 'var(--hh-bg-alt)', borderRadius: '4px', width: '50%', marginTop: '8px' }} />
            </div>
            <div style={{ padding: '11px 15px 13px', borderTop: '1px solid var(--hh-border-faint)' }}>
              <div style={{ height: '17px', background: 'var(--hh-border-faint)', borderRadius: '4px', width: '42%' }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── BUDGET POPOVER ───────────────────────────────────────────────────────────
// ─── LISTING CARD ───────────────────────────────────────────────────────────
function ListingCard({ h, today }: { h: Property; today: string }) {
  const img = h.images?.[0]
  // The shelf is ordered by move-in date, so each card says what its place in
  // that order is based on. `today` is passed down rather than read from the
  // clock here so every card on a render agrees on what "now" is.
  const moveIn = moveInLabel(h, today)
  const dist = typeof h.asu_distance === 'number'
    ? (h.asu_distance <= 0.4 ? 'Walk to ASU' : `${h.asu_distance} mi to ASU`)
    : null
  const typeLabel = h.listing_type === 'sublease' ? 'Sublease' : h.listing_type === 'lease_transfer' ? 'Lease transfer' : null
  return (
    <a href={`/homes/${h.slug}`} className="lc-card">
      <div className="lc-media">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {needsPlaceholder(h.images)
          ? <PhotoPlaceholder slug={h.slug} name={h.name} variant="card" />
          : <img src={img} alt={h.name} loading="lazy" />}
        <SaveButton slug={h.slug} />
        {/* The Featured tag goes where the type badge used to sit alone: a
            featured home keeps its type label, the tag sits above it. Drawn
            from `is_featured` on the row rather than from the card's position
            in a list, so it means the same thing on every surface. */}
        {h.is_featured && <span className="lc-feat">⭐ Featured</span>}
        {typeLabel && <span className={`lc-type${h.is_featured ? ' lc-type--under' : ''}`}>{typeLabel}</span>}
        {dist && <span className="lc-badge">📍 {dist}</span>}
      </div>
      <div className="lc-body">
        <div className="lc-top">
          <span className="lc-name">{h.name}</span>
          {h.asu_score ? <span className="lc-score">★ {h.asu_score.toFixed(1)}</span> : null}
        </div>
        <div className="lc-meta">
          {[h.beds > 0 ? `${h.beds} bd` : null, h.baths > 0 ? `${h.baths} ba` : null, h.tags?.[0] || null]
            .filter(Boolean).join(' · ')}
        </div>
      </div>
      <div className="lc-foot">
        <div className="lc-price"><strong>${h.price?.toLocaleString()}</strong> <span>/mo</span></div>
        {moveIn && <span className="lc-movein">{moveIn}</span>}
      </div>
    </a>
  )
}

// ─── HERO CONTENT ────────────────────────────────────────────────────────────
// The hero holds exactly three things the eye can land on: the headline, the
// search box, and the photo — stacked down the centre, which is the gesture a
// renter already knows from Redfin, Zillow and Apartments.com. The promises
// that used to be a four-item tick list are compressed into one quiet line
// under the box. If a claim needs a row of its own it goes in TrustSection,
// not here.

// Shortcuts, not calls to action — and they sit *under* the photo, so the
// first screen stays at three things. If one of these ever earns a fill, the
// hero no longer has a single CTA.
const LEAD_SHORTCUTS = [
  { href: '/homes?distance_max=0.5&price_max=800', label: 'Walk to campus under $800' },
  { href: '/homes?beds=2&price_max=1000',          label: '2 beds under $1,000'       },
  { href: '/homes?type=lease_transfer',            label: 'Lease transfers'           },
  { href: '/roommates',                            label: 'Find roommates'            },
]

// ─── HERO SEARCH ─────────────────────────────────────────────────
// The familiar rental-site gesture: one box across the middle of the photo —
// say where and what you can pay, press Search. It pushes to /homes with the
// filters already in the URL. `q`, `beds` and `price_max` are exactly the
// params `useInitialFilters` in HomesPageClient reads on mount, so the browse
// page opens already narrowed; keep those three names in step with it.
//
// This button is the page's ONE honey element. The hero used to spend it on
// "Browse N verified homes" — a filled Search *and* a filled Browse are two
// answers to "what do I click", so browsing everything became the quiet link
// underneath.

/** `beds` on the browse page is a *minimum*, so these read as "N+". */
const BED_OPTIONS = [
  { value: '',  label: 'Any beds' },
  { value: '1', label: '1+ bed'   },
  { value: '2', label: '2+ beds'  },
  { value: '3', label: '3+ beds'  },
  { value: '4', label: '4+ beds'  },
]

/** Ceilings, inside the browse page's own price domain (its slider caps at 2000). */
const PRICE_OPTIONS = [
  { value: '',     label: 'Any price'    },
  { value: '600',  label: 'Up to $600'   },
  { value: '800',  label: 'Up to $800'   },
  { value: '1000', label: 'Up to $1,000' },
  { value: '1200', label: 'Up to $1,200' },
  { value: '1500', label: 'Up to $1,500' },
  { value: '2000', label: 'Up to $2,000' },
]

function HeroSearch({ homeCount, loading }: { homeCount: number; loading: boolean }) {
  const router = useRouter()
  const [q, setQ]               = useState('')
  const [beds, setBeds]         = useState('')
  const [maxPrice, setMaxPrice] = useState('')

  const target = () => {
    const params = new URLSearchParams()
    const term = q.trim()
    if (term) params.set('q', term)
    if (beds) params.set('beds', beds)
    if (maxPrice) params.set('price_max', maxPrice)
    const qs = params.toString()
    return qs ? `/homes?${qs}` : '/homes'
  }

  return (
    <form
      className="hs-form"
      role="search"
      aria-label="Search homes near ASU"
      onSubmit={e => { e.preventDefault(); router.push(target()) }}
    >
      <div className="hs-bar">
        <div className="hs-field hs-field--q">
          <svg className="hs-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12.8 12.8 L17 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <input
            id="hs-q"
            className="hs-input"
            type="search"
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Neighborhood, street, or ZIP near ASU"
            aria-label="Where do you want to live?"
            enterKeyHint="search"
            autoComplete="off"
          />
        </div>

        <div className="hs-field hs-field--sel">
          <label className="hs-sr" htmlFor="hs-beds">Bedrooms</label>
          <select id="hs-beds" className="hs-select" value={beds} onChange={e => setBeds(e.target.value)}>
            {BED_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <span className="hs-caret" aria-hidden="true">▾</span>
        </div>

        <div className="hs-field hs-field--sel">
          <label className="hs-sr" htmlFor="hs-price">Max rent</label>
          <select id="hs-price" className="hs-select" value={maxPrice} onChange={e => setMaxPrice(e.target.value)}>
            {PRICE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <span className="hs-caret" aria-hidden="true">▾</span>
        </div>

        <button type="submit" className="hs-submit">
          <span>Search</span>
          <span className="lead-cta-arrow" aria-hidden="true">→</span>
        </button>
      </div>

      <div className="hs-foot">
        <Link href="/homes" className="hs-browse">
          {loading || homeCount === 0 ? 'Browse every home' : `Browse all ${homeCount} homes`}
          <span className="lead-cta-arrow" aria-hidden="true">→</span>
        </Link>
        <span className="hs-note">ID-verified hosts · no broker fees · free for students</span>
      </div>
    </form>
  )
}

// ─── BROWSE BY ────────────────────────────────────────────────────
// The other half of the search gesture: a renter who does not want to type
// picks the shape of the place instead. Every tile is a real /homes query, so
// nothing behind them is a dead end — and none of them is filled, which keeps
// Search the only honey thing above the fold.
const BROWSE_TILES = [
  { href: '/homes?distance_max=0.5', icon: '🚶', label: 'Walk to campus', note: 'Under half a mile' },
  { href: '/homes?price_max=700',    icon: '💸', label: 'Under $700',     note: 'Budget rooms'       },
  { href: '/homes?beds=1',           icon: '🛏',  label: '1+ bedroom',     note: 'Studios & singles'  },
  { href: '/homes?beds=2',           icon: '👫', label: '2+ bedrooms',    note: 'Split the rent'     },
  { href: '/homes?beds=3',           icon: '🏡', label: '3+ bedrooms',    note: 'Houses for groups'  },
  { href: '/homes?type=sublease',    icon: '📄', label: 'Subleases',      note: 'Semester takeovers' },
]

function BrowseByBand() {
  return (
    <section className="bb-band" aria-labelledby="bb-title">
      <h2 className="bb-title" id="bb-title">Or start from what matters most</h2>
      <div className="bb-grid">
        {BROWSE_TILES.map(t => (
          <Link key={t.href} href={t.href} className="bb-tile">
            <span className="bb-icon" aria-hidden="true">{t.icon}</span>
            <span className="bb-label">{t.label}</span>
            <span className="bb-note">{t.note}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

// ─── HERO FEATURE ────────────────────────────────────────────────────────────
// 80% of this page's traffic is a student looking for a room, so the hero
// leads with one home shot properly: the first thing on the page is the thing
// they came for, at a size they can judge from. The second audience — someone
// with a place to lease — is served by the same band reading busy, which is
// what the activity strip underneath is for.

/**
 * The home the hero features.
 *
 * Pinned to the listing we have full photography for, but as a *preference*,
 * never a hard reference. `properties` has already been filtered to Live,
 * promotable, paid listings, so if that home is marked Rented or its
 * landlord's plan lapses it is simply not in the list and the hero falls back
 * to whatever is featured. Hard-coding a slug and then trusting it is the
 * mistake the listing schema in `page.tsx` was rewritten to stop making.
 */
const HERO_SLUG = 'delrio-house'

/**
 * The homes the hero rotates through: the featured shelf, soonest move-in
 * first, with the listing we have full photography for brought to the front
 * *if it is on the shelf*.
 *
 * The hero no longer falls back to `list[0]` when nothing is featured. It used
 * to, and that would now be a lie by omission: the page below it says these
 * are the featured homes, so a hero showing an unfeatured listing would
 * contradict it. An empty shelf gives an empty hero, which is the signal an
 * admin needs that nothing is featured.
 */
export function pickHeroSlides(list: Property[]): Property[] {
  return heroSlides(list, HERO_SLUG)
}

/**
 * Visit counter: counts up on first paint, then drifts upward while the tab
 * is open.
 *
 * Renders `target` on the server and on the first client frame, so the figure
 * in the HTML — and the one a visitor with JS off sees — is the real one. The
 * animation only ever runs from just below it.
 */
function LiveVisitCounter({ target }: { target: number }) {
  const [shown, setShown] = useState(target)

  useEffect(() => {
    if (target <= 0) return

    let raf = 0
    let timer = 0
    let live = target

    const drift = () => {
      live = nextVisitTick(live, Math.random())
      setShown(live)
      timer = window.setTimeout(drift, VISIT_TICK_MS)
    }

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      // No count-up sweep, but the number still moves: that part is
      // information, not decoration, so it survives the motion preference.
      // The frame callback only matters if `target` changed after mount —
      // on first mount it is already the rendered value.
      raf = requestAnimationFrame(() => setShown(target))
      timer = window.setTimeout(drift, VISIT_TICK_MS)
    } else {
      const from = Math.max(0, target - COUNT_UP_RUNWAY)
      const begun = performance.now()
      const step = (now: number) => {
        const p = Math.min(1, (now - begun) / COUNT_UP_MS)
        const eased = 1 - Math.pow(1 - p, 3)
        setShown(Math.round(from + (target - from) * eased))
        if (p < 1) raf = requestAnimationFrame(step)
        else timer = window.setTimeout(drift, VISIT_TICK_MS)
      }
      raf = requestAnimationFrame(step)
    }

    return () => { cancelAnimationFrame(raf); window.clearTimeout(timer) }
  }, [target])

  return <span className="hh-live-num">{shown.toLocaleString('en-US')}</span>
}

/**
 * "N browsing now", over the photo.
 *
 * Mounts empty and fills in after hydration on purpose: the figure is modelled
 * from the viewer's local hour, so server-rendering it would both mismatch and
 * freeze one value into the ISR-cached HTML for a minute.
 */
function BrowsingNow() {
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    const read = () => setCount(viewersRightNow(new Date().getHours(), Math.random()))
    read()
    const id = window.setInterval(read, 9_000)
    return () => window.clearInterval(id)
  }, [])

  if (count === null) return null
  return (
    <span className="hh-now">
      <span className="hh-now-dot" aria-hidden="true" />
      {count} browsing now
    </span>
  )
}

/**
 * The hero's photo, as the backdrop for the whole band.
 *
 * It used to be a card *below* the headline: copy on cream, then a 21:9 shot.
 * That gave the page two focal points competing at the same size, and the one
 * thing a student actually came for — the home — was the one you had to scroll
 * to reach. So the photo is now the surface everything else sits on.
 *
 * Three things this has to get right, and they pull against each other:
 *
 *   1. **Legibility beats the photograph.** Hero shots here are bright skies
 *      and pale stucco, so white text straight onto one is a coin flip. The
 *      scrim is load-bearing, not decorative: a flat wash to hold the headline
 *      plus a heavier foot so the listing bar survives a sunlit pool. Both are
 *      tinted with the brand maroon rather than neutral black, which stops a
 *      cream page from suddenly reading grey.
 *   2. **It must not become a second button.** The band still has exactly ONE
 *      honey element, `.lead-cta`. The photo is loud but inert, and the only
 *      other interactive thing over it is the listing bar's own link — white
 *      glass, never gold.
 *   3. **It is still the LCP element.** Eager, `fetchPriority="high"`, and a
 *      raw `<img>` because these photos are served from an R2 bucket that is
 *      not in next.config's `remotePatterns` — next/image would reject it.
 */
function HeroShotBackdrop({ home, eager = true }: { home: Property; eager?: boolean }) {
  const img = home.images?.[0]
  const perRoom = home.rental_mode === 'by_room'
  // Only meaningful when the home is let by the room — a whole-home listing is
  // one unit, and "1 room open" on it reads like a bug.
  const openRooms = perRoom ? Number(home.available) || 0 : 0

  return (
    <div className="hh-shot-bg">
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={img}
          alt={`${home.name} — ${home.beds}-bedroom student home near ASU in Tempe, AZ`}
          /* Only the first slide is the LCP element. The rest of the slider
             loads lazily and at normal priority, so adding featured homes to
             the rotation cannot make the first screen slower. */
          fetchPriority={eager ? 'high' : 'auto'}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
        />
      ) : (
        <div className="hh-shot-ph" aria-hidden="true">🏠</div>
      )}

      {/* Rule 1. Two stops in one layer: one gradient cannot both hold a
          centred headline and a bottom bar without crushing the photo's
          midriff, so the wash is flat through the middle and deepens at the
          foot. */}
      <div className="hh-shot-scrim" aria-hidden="true" />

      {/* One row, not two anchored corners: on a phone the left pills and the
          live count were wide enough to sit on top of each other. */}
      <div className="hh-shot-chips">
        <span className="hh-glass">
          <span className="hh-glass-dot" aria-hidden="true" />
          Verified host
        </span>
        {openRooms > 0 && <span className="hh-glass">{openRooms} rooms open</span>}
        <BrowsingNow />
      </div>
    </div>
  )
}

/**
 * The featured listing's facts, along the foot of the hero.
 *
 * A link in its own right rather than making the whole hero clickable: the
 * block above it holds the page's primary CTA, and nesting a button inside an
 * anchor is invalid markup that swallows the tap on a phone.
 */
function HeroShotListing({ home }: { home: Property }) {
  const perRoom = home.rental_mode === 'by_room'
  const distance = Number(home.asu_distance)
  const dist = Number.isFinite(distance) && distance > 0
    ? (distance <= 0.4 ? 'Walk to campus' : `${distance.toFixed(1)} mi to campus`)
    : null
  const meta = [
    home.beds > 0 ? `${home.beds} bd` : null,
    home.baths > 0 ? `${home.baths} ba` : null,
    home.sqft ? `${home.sqft} sqft` : null,
  ].filter(Boolean).join(' · ')

  return (
    <Link href={`/homes/${home.slug}`} className="hh-shot-listing" aria-label={`See ${home.name}`}>
      <span className="hh-shot-listing-text">
        <span className="hh-shot-eyebrow">Featured now · Tempe{dist ? ` · ${dist}` : ''}</span>
        <span className="hh-shot-name">{home.name}</span>
        <span className="hh-shot-row">
          <span className="hh-shot-price">
            <strong>${home.price?.toLocaleString()}</strong>
            <span>/mo{perRoom ? ' per room' : ''}</span>
          </span>
          {meta && <span className="hh-shot-meta">{meta}</span>}
        </span>
      </span>
      <span className="hh-shot-btn">
        See this home
        <span className="lead-cta-arrow" aria-hidden="true">→</span>
      </span>
    </Link>
  )
}

// ─── HERO SLIDER ─────────────────────────────────────────────────────────────
/**
 * The hero rotates through the featured homes instead of showing one.
 *
 * Built as a crossfade over stacked layers rather than a horizontal track:
 * the hero is a full-bleed photograph with copy written on it, and a
 * translating track would drag that copy across the screen with it. Every
 * slide is in the DOM from the first paint, so the HTML a crawler or a
 * JS-disabled visitor sees still names every featured home.
 *
 * Three things it deliberately does:
 *   • Stops rotating the moment anyone touches it — a photo that slides away
 *     mid-read is worse than no rotation at all. Clicking a dot or an arrow is
 *     a decision, and the slider does not then override it.
 *   • Honours `prefers-reduced-motion` by not auto-advancing at all. The dots
 *     and arrows still work, so the content is never unreachable.
 *   • Pauses while the tab is hidden, so a background tab does not burn
 *     through the whole shelf and land on an arbitrary home.
 */
const HERO_ROTATE_MS = 6500

function HeroSlider({ homes, children }: { homes: Property[]; children: React.ReactNode }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const count = homes.length

  const go = useCallback((next: number) => {
    setPaused(true)
    setIndex(((next % count) + count) % count)
  }, [count])

  useEffect(() => {
    if (count < 2 || paused) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

    let timer = window.setTimeout(function tick() {
      // A hidden tab does not advance: coming back to the page should show the
      // home you left, not the end of the rotation.
      if (!document.hidden) setIndex(i => (i + 1) % count)
      timer = window.setTimeout(tick, HERO_ROTATE_MS)
    }, HERO_ROTATE_MS)

    return () => window.clearTimeout(timer)
  }, [count, paused])

  // The shelf can change under us (client-side refetch fallback). Clamp rather
  // than leaving the index pointing past the end, which would blank the hero.
  useEffect(() => { setIndex(i => (i < count ? i : 0)) }, [count])

  const current = homes[Math.min(index, count - 1)]

  return (
    <section
      className="hh-shot"
      aria-roledescription="carousel"
      aria-label="Featured homes near ASU"
      onMouseEnter={() => setPaused(true)}
      onFocusCapture={() => setPaused(true)}
    >
      {homes.map((home, i) => (
        <div
          key={home.slug}
          className={`hh-slide${i === index ? ' is-current' : ''}`}
          aria-hidden={i === index ? undefined : true}
          // Inert when off-screen, so a tab press cannot land on a link inside
          // a photo nobody can see.
          {...(i === index ? {} : { inert: '' as unknown as boolean })}
        >
          <HeroShotBackdrop home={home} eager={i === 0} />
        </div>
      ))}

      <div className="hh-shot-inner">
        {children}

        {/* The home this photograph actually is, named at its foot. */}
        {current && <HeroShotListing home={current} />}

        {count > 1 && (
          <div className="hh-slider-nav">
            <button
              type="button"
              className="hh-slider-arrow"
              onClick={() => go(index - 1)}
              aria-label="Previous featured home"
            >‹</button>
            <div className="hh-slider-dots" role="tablist" aria-label="Featured homes">
              {homes.map((home, i) => (
                <button
                  key={home.slug}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={home.name}
                  className={`hh-slider-dot${i === index ? ' is-current' : ''}`}
                  onClick={() => go(i)}
                />
              ))}
            </div>
            <button
              type="button"
              className="hh-slider-arrow"
              onClick={() => go(index + 1)}
              aria-label="Next featured home"
            >›</button>
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * The buzz bar under the hero: one moving figure, two counted from live rows
 * (see `platformStats.ts`), and the landlord's way in.
 *
 * A zero means the aggregate could not be read, and a zero reads as "nobody
 * uses this platform", so a figure hides itself rather than printing one.
 * None of these are honey — the band still has exactly one filled CTA.
 */
function LiveActivityStrip({
  visitCount,
  inquiryCount,
  renterCount,
}: {
  visitCount: number
  inquiryCount: number
  renterCount: number
}) {
  const hasAny = visitCount > 0 || inquiryCount > 0 || renterCount > 0
  return (
    <div className="hh-live">
      {hasAny && (
        <div className="hh-live-figures">
          {visitCount > 0 && (
            <div className="hh-live-item">
              <LiveVisitCounter target={visitCount} />
              <span className="hh-live-label">
                <span className="hh-live-dot" aria-hidden="true" />
                visits to HomeHive
              </span>
            </div>
          )}
          {inquiryCount > 0 && (
            <div className="hh-live-item">
              <span className="hh-live-num">{inquiryCount.toLocaleString('en-US')}</span>
              <span className="hh-live-label">inquiries sent to hosts</span>
            </div>
          )}
          {renterCount > 0 && (
            <div className="hh-live-item">
              <span className="hh-live-num">{renterCount.toLocaleString('en-US')}</span>
              <span className="hh-live-label">ASU students house-hunting</span>
            </div>
          )}
        </div>
      )}
      <Link href="/for-landlords" className="hh-live-landlord">
        Own a place near ASU? Get in front of these students
        <span className="lead-cta-arrow" aria-hidden="true">→</span>
      </Link>
    </div>
  )
}

// ─── LIST-YOUR-PLACE CTA ─────────────────────────────────────────────────────
// Rendered in both the empty and populated branches, so it lives here rather
// than inline twice. The price comes from the landlord paywall's own source of
// truth — a hardcoded one drifted into claiming the product was free.
//
// It used to send everyone to /landlord/signup, which asked for an account
// before showing anybody a single question. Most of the people this band is
// aimed at are not landlords and would not describe themselves as one: they are
// students with a spring semester to cover, and the Facebook group they use
// instead costs them nothing and asks for nothing. So the button now opens the
// public form (/list-your-place), where writing the listing is free and the
// account and the card come at the end — which is also why the price still
// appears here, in the same breath. Finding out it is paid at the end would be
// a worse experience than knowing now.
//
// The chips are not decoration. Each one deep-links the form with the first
// question already answered (`?kind=`), so the two most common cases — a
// sublease and a lease handoff — start on step 2 rather than step 1.
const LIST_SHORTCUTS = [
  { kind: 'sublease',         label: 'Sublease my place' },
  { kind: 'lease_takeover',   label: 'Hand off my lease' },
  { kind: 'room_in_my_place', label: 'Rent out a room' },
  { kind: 'whole_place',      label: 'Rent the whole place' },
]

// ─── "FREE TO POST" BAND ──────────────────────────────────────────────────────
// Since 8 Dec 2026 a listing is public the moment it is saved, whether or not
// its owner pays. That removed the biggest objection this page carried — "and
// then I find out it costs money" — and nothing on the public site said so, so
// it is said here, in the band directly above the listing CTA, before anybody
// has opened the form.
//
// The three facts are checkable ones, and the line under them is the honest
// limit: a free listing collects real inquiries, and the owner is emailed about
// every one with the student's name, email and phone masked. Leaving that out
// would make this band a bait they discover in the first email.
const FREE_FACTS = [
  {
    k: 'Live the moment you post it',
    v: 'No review queue and no waiting room. Students can find it, save it and inquire on it straight away.',
  },
  {
    k: `Up to ${FREE_PROPERTY_LIMIT} places, still free`,
    v: 'A spare room, a spring sublease and a whole house all count the same. No card on file to keep them up.',
  },
  {
    k: 'No account to write it',
    v: 'Start the listing as a guest and finish it in one sitting. You only make an account to claim what you wrote.',
  },
]

function FreeToPostBand() {
  return (
    <section className="free-band" id="free-to-post">
      <div className="free-band-head">
        <div className="free-band-eyebrow">New &middot; Free listings</div>
        <h2 className="free-band-title">
          Posting your place near ASU<br /><em>is free.</em>
        </h2>
        <p className="free-band-sub">
          Students subleasing a semester and landlords with a house down the street put
          a listing up the same way, for the same price: nothing. Your place is live to
          every student browsing HomeHive from the second you post it.
        </p>
      </div>

      <div className="free-band-facts">
        {FREE_FACTS.map(f => (
          <div className="free-fact" key={f.k}>
            <div className="free-fact-k">{f.k}</div>
            <p className="free-fact-v">{f.v}</p>
          </div>
        ))}
      </div>

      <div className="free-band-foot">
        <p className="free-band-fine">
          <strong>What costs money is answering back.</strong> A free listing collects
          real inquiries and we email you about every one — we just mask the student&rsquo;s
          name, email and phone until a plan is active, from {formatMonthly(PLANS.starter.priceCents)},
          which also opens screening, tours, leases and online rent.
        </p>
        <span className="free-band-links">
          <Link href="/blog/list-your-place-free-near-asu" className="free-band-link">Why it is free &rarr;</Link>
          <Link href="/pricing" className="free-band-link">What a plan adds &rarr;</Link>
        </span>
      </div>
    </section>
  )
}

function ListYourPlaceCta() {
  return (
    <div className="list-cta">
      <div>
        <div className="list-cta-eyebrow">For ASU students subleasing &amp; landlords</div>
        <div className="list-cta-title">
          Got a place near ASU?<br /><em>Post it in two minutes.</em>
        </div>
        <div className="list-cta-sub">
          Subleasing a semester, handing off a lease, or renting out one room — no account
          needed to write it, it goes live the moment you submit it, and posting it costs
          nothing at all.
        </div>
        <div className="list-cta-chips">
          {LIST_SHORTCUTS.map(c => (
            <Link key={c.kind} href={`/list-your-place?kind=${c.kind}`} className="list-cta-chip">
              {c.label}
            </Link>
          ))}
        </div>
      </div>
      <Link href="/list-your-place" className="list-cta-btn">List your place →</Link>
    </div>
  )
}

// ─── "TELL US WHAT YOU NEED" BAND ────────────────────────────────────────────
// The demand-side counterpart to the listings grid above it, and it sits
// directly under that grid on purpose: the moment a student has scrolled past
// everything we have and not found it is the moment this band is worth having.
// Anywhere higher and it competes with the inventory; anywhere lower and it is
// below the landlord pitch, which is the wrong audience for it.
//
// The chips are not decoration — each one deep-links the form with that answer
// already given (see `?for=` in the /looking form), so the most common requests
// start on step 2 rather than step 1.
const NEED_SHORTCUTS = [
  { for: 'room',           label: 'A room' },
  { for: 'whole_place',    label: 'A whole place' },
  { for: 'lease_takeover', label: 'A lease takeover' },
  { for: 'sublease',       label: 'Something short-term' },
  { for: 'roommate',       label: 'A roommate' },
]

function TellUsBand() {
  return (
    <section className="need-band">
      <div className="need-copy">
        <div className="need-eyebrow">Can&rsquo;t find it above?</div>
        <h2 className="need-title">
          Tell us what you need.<br /><em>We&rsquo;ll find it.</em>
        </h2>
        <p className="need-sub">
          Six quick questions — no account, about 90 seconds. You see matching homes
          the moment you finish, and we keep looking as new places go live.
        </p>
        <div className="need-chips">
          {NEED_SHORTCUTS.map(c => (
            <Link key={c.for} href={`/looking?for=${c.for}`} className="need-chip">{c.label}</Link>
          ))}
        </div>
      </div>
      <div className="need-action">
        <Link href="/looking" className="need-btn">Start my request →</Link>
        <span className="need-note">Free for students &middot; no login</span>
      </div>
    </section>
  )
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
type HomePageProps = {
  initialProperties?: Property[]
  /** Real all-time visits lifted by the hero's floor — see heroActivity.ts. */
  visitCount?: number
  /** Inquiries ever sent through the platform. Counted, never floored. */
  inquiryCount?: number
  /** Distinct renters who have inquired. Counted, never floored. */
  renterCount?: number
}

function HomePageInner({ initialProperties, visitCount = 0, inquiryCount = 0, renterCount = 0 }: HomePageProps) {
  const searchParams    = useSearchParams()
  const guestName       = searchParams.get('name') || ''
  const isPersonalized  = !!guestName

  const hasInitial = !!(initialProperties && initialProperties.length > 0)
  const [properties, setProperties]                 = useState<Property[]>(initialProperties ?? [])
  const [loading, setLoading]                       = useState(!hasInitial)

  useEffect(() => {
    // Listings are server-rendered into the initial HTML; only fetch on the
    // client as a fallback when they weren't provided (e.g. dev/edge cases).
    if (!hasInitial) {
      getProperties({ marketingOnly: true }).then(data => { setProperties(data); setLoading(false) })
    }
  }, [hasInitial])

  // Honey's "View Photos" from the launcher, which cannot reach into this
  // tree from the root layout. One listener, one intent: with no listing
  // chosen there is nothing to open full screen, so the honest answer is to
  // put the homes that are already on this page in front of them.
  useEffect(() => {
    const onAction = (e: Event) => {
      if ((e as CustomEvent<{ action?: string }>).detail?.action !== 'photos') return
      document.getElementById('listings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    window.addEventListener(QUICK_ACTION_EVENT, onAction)
    return () => window.removeEventListener(QUICK_ACTION_EVENT, onAction)
  }, [])

  // The home page is a curated shelf now, not a catalogue: only featured
  // listings appear on it, soonest move-in first. Everything live is still one
  // click away at /homes, and `properties.length` below still counts all of it
  // — the CTA would be lying if it counted only the shelf.
  const shelf = useMemo(() => featuredHomes(properties), [properties])
  const slides = useMemo(() => pickHeroSlides(properties), [properties])

  // One "today" per render, in Phoenix — the day boundary every date in this
  // product is decided on. Computed once so every card on the page agrees.
  const today = useMemo(
    () => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date()),
    [],
  )

  /* The pitch and the single action, as one short block. Short on purpose:
     every line here is a line of photograph it covers. Lifted out of the hero
     markup so the slider and the empty state render the identical head rather
     than two copies that can drift apart. */
  const heroHead = (
    <div className="hh-shot-head">
      <div className="lead-live lead-live--onshot">
        <span className="lead-live-dot" aria-hidden="true" />
        {loading
          ? 'Verified homes for ASU students · Tempe'
          : `${properties.length} verified ${properties.length === 1 ? 'home' : 'homes'} live for ASU students`}
      </div>
      <h1 className="lead-h1 lead-h1--onshot">
        Housing near ASU,<br />
        <em>found in minutes.</em>
      </h1>

      <HeroSearch homeCount={properties.length} loading={loading} />
    </div>
  )

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html { scroll-behavior: smooth; }
        body { font-family: var(--hh-font-ui); background: var(--hh-bg); color: var(--hh-text); }

        .wrap { max-width: 1200px; margin: 0 auto; padding: 0 24px; }

        /* ── BANNERS ── */
        .personal-bar { background: var(--hh-surface-dark); padding: 9px 24px; display: flex; align-items: center; justify-content: center; gap: 8px; font-size: var(--hh-sz-small); color: var(--hh-ink-300); }
        .personal-bar strong { color: var(--hh-accent); font-weight: 500; }
        .pbar-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--hh-status-live); animation: pulse 2s infinite; flex-shrink: 0; }
        @keyframes pulse { 0%,100%{opacity:1}50%{opacity:0.3} }

        /* ── DIVIDER ── */
        .section-divider { border: none; border-top: 1px solid var(--hh-border-faint); margin: 40px 0; }

        /* ── LEAD BAND (what sits under the hero photo) ───────────────────
           Hierarchy here is deliberate and load-bearing: exactly ONE honey
           element across the hero and this band (.lead-cta, up on the photo).
           Everything here — popular searches, the activity strip — is
           deliberately quiet. Don't give the chips a fill.

           The warm radial wash that used to live here is gone: it existed so
           cream-on-cream wouldn't read flat behind the headline, and the
           headline now sits on a photograph. Its cautionary tale is worth
           keeping though — it bled 10% past each edge, which on a phone
           pushed the document wider than the screen and let the whole page
           scroll sideways. That is why .hh-shot reaches full width by
           sitting outside .wrap rather than by any 100vw arithmetic. */
        .lead-band { position: relative; padding: 40px 0 30px; }
        .lead-inner { position: relative; z-index: 1; }

        /* Live inventory — social proof, reads as a status not a button. */
        .lead-live { display: inline-flex; align-items: center; gap: 8px; background: #fff; border: 1px solid var(--hh-border-faint);
          border-radius: 100px; padding: 6px 14px 6px 11px; font-size: 12px; font-weight: 600; letter-spacing: 0.01em;
          color: var(--hh-text-2); box-shadow: var(--hh-shadow-sm); margin-bottom: 18px; }
        .lead-live-dot { position: relative; width: 7px; height: 7px; border-radius: 50%; background: var(--hh-status-live); flex-shrink: 0; }
        .lead-live-dot::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 1px solid var(--hh-status-live);
          animation: livePulse 2.4s ease-out infinite; }
        @keyframes livePulse { 0% { transform: scale(0.6); opacity: 0.9 } 70%,100% { transform: scale(1.5); opacity: 0 } }
        @media (prefers-reduced-motion: reduce) { .lead-live-dot::after { animation: none; opacity: 0.35 } }

        .lead-h1 { font-family: var(--hh-font-display); font-size: clamp(34px, 5vw, 60px); font-weight: 350; line-height: 1.03; letter-spacing: -0.03em; color: var(--hh-text); margin: 0 0 16px; }
        .lead-h1 em { font-style: italic; color: var(--hh-primary); }

        /* ── THE one call to action ── */
        .lead-cta { display: inline-flex; align-items: center; gap: 10px; background: var(--hh-accent); color: var(--hh-ink-900);
          font-family: var(--hh-font-ui); font-size: 16px; font-weight: 700; letter-spacing: -0.01em;
          padding: 16px 28px; border-radius: 100px; border: none; text-decoration: none; white-space: nowrap;
          box-shadow: var(--hh-shadow-cta); transition: background 0.16s, transform 0.16s, box-shadow 0.16s; }
        .lead-cta:hover { background: var(--hh-accent-strong); color: #fff; transform: translateY(-2px); box-shadow: 0 14px 32px -10px rgba(138,90,0,0.75); }
        .lead-cta:active { transform: translateY(0); box-shadow: var(--hh-shadow-sm); }
        .lead-cta:focus-visible { outline: none; box-shadow: var(--hh-ring-accent), var(--hh-shadow-cta); }
        .lead-cta-arrow { display: inline-block; transition: transform 0.16s; }
        .lead-cta:hover .lead-cta-arrow { transform: translateX(3px); }

        /* Secondary action — outline teal, never honey. */
        .lead-cta--ghost { background: transparent; color: var(--hh-primary); border: 1.5px solid var(--hh-border);
          font-size: 15px; padding: 13px 26px; box-shadow: none; }
        .lead-cta--ghost:hover { background: var(--hh-hive-50); color: var(--hh-primary); border-color: var(--hh-primary); box-shadow: none; }

        /* Popular searches — shortcuts, intentionally lighter than the CTA. */
        .lead-jump { margin-top: 26px; display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; }
        .lead-jump-label { font-size: var(--hh-sz-eyebrow); font-weight: var(--hh-wt-eyebrow); letter-spacing: var(--hh-ls-eyebrow); text-transform: uppercase; color: var(--hh-text-placeholder); white-space: nowrap; }
        .lead-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .lead-chip { display: inline-flex; align-items: center; font-size: 13px; font-weight: 500; color: var(--hh-text-2); background: transparent; border: 1px solid var(--hh-border-faint); border-radius: 100px; padding: 7px 14px; text-decoration: none; transition: color 0.15s, border-color 0.15s, background 0.15s; white-space: nowrap; }
        .lead-chip:hover { background: var(--hh-hive-50); border-color: var(--hh-primary); color: var(--hh-primary); }

        /* ── HERO SHOT (the photograph the pitch is written on) ───────────
           The photo is the hero's surface, not an item inside it. It runs the
           full width of the viewport, the copy sits on top, and the featured
           listing names itself along the foot.

           Everything drawn over it is white, glass, or the one honey CTA —
           nothing else in the band gets a fill, so "what do I click" has a
           single answer even with a loud photograph underneath. */
        .hh-shot { position: relative; isolation: isolate; overflow: hidden;
          /* Tall enough to dominate the first screen, capped so a short laptop
             viewport does not push the listings grid entirely out of sight. */
          min-height: min(78vh, 680px); display: flex; align-items: stretch;
          background: var(--hh-hive-900); }

        /* The photo layer. inset:0 rather than an aspect-ratio box: the
           section's height is set by its content plus the min-height above,
           and the image's job is to fill whatever that comes to. */
        .hh-shot-bg { position: absolute; inset: 0; z-index: 0; }
        .hh-shot-bg img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .hh-shot-ph { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 52px;
          background: linear-gradient(135deg, #F6EBE4 0%, #E3D9D5 100%); }

        /* Load-bearing, not decoration — see HeroShotBackdrop. Maroon-tinted
           so a cream page never reads grey, flat through the middle so the
           photograph survives, heavier at the foot for the listing bar. */
        .hh-shot-scrim { position: absolute; inset: 0;
          background:
            linear-gradient(to top, rgba(28,8,16,0.88) 0%, rgba(28,8,16,0.44) 42%, rgba(28,8,16,0.30) 68%, rgba(28,8,16,0.52) 100%),
            /* A pool under the middle of the band, where the headline and the
               search box now sit. The left-to-right wash this replaced was
               there for copy pinned to the left edge — centred text over it
               read bright on one side and dim on the other. */
            radial-gradient(ellipse 78% 62% at 50% 46%, rgba(28,8,16,0.52) 0%, rgba(28,8,16,0.16) 68%, rgba(28,8,16,0) 100%); }

        /* ── HERO SLIDER ──
           Stacked layers that crossfade, not a translating track: the hero's
           copy is written ON the photograph, and sliding the photo sideways
           would drag the headline across the screen with it. Only opacity is
           animated, which is the one property that composites without a
           repaint of the whole band.

           Every slide is in the DOM from first paint — the off-screen ones are
           just transparent — so the markup a crawler or a JS-disabled visitor
           reads still names every featured home. */
        .hh-slide { position: absolute; inset: 0; z-index: 0; opacity: 0; transition: opacity 0.8s ease;
          pointer-events: none; }
        .hh-slide.is-current { opacity: 1; pointer-events: auto; }
        @media (prefers-reduced-motion: reduce) { .hh-slide { transition: none; } }

        /* Dots and arrows: white glass, never a fill. The band still has
           exactly one honey element and it is not in here. */
        .hh-slider-nav { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: -6px; }
        .hh-slider-arrow { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px;
          border-radius: 50%; border: 1px solid rgba(255,255,255,0.4); background: rgba(255,255,255,0.14);
          backdrop-filter: blur(8px); color: #fff; font-size: 19px; line-height: 1; cursor: pointer; padding: 0 0 2px;
          transition: background 0.15s, border-color 0.15s; }
        .hh-slider-arrow:hover { background: rgba(255,255,255,0.28); border-color: rgba(255,255,255,0.7); }
        .hh-slider-arrow:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
        .hh-slider-dots { display: flex; align-items: center; gap: 7px; }
        .hh-slider-dot { width: 7px; height: 7px; padding: 0; border-radius: 50%; border: none; cursor: pointer;
          background: rgba(255,255,255,0.42); transition: background 0.15s, width 0.15s; }
        .hh-slider-dot.is-current { background: #fff; width: 20px; border-radius: 100px; }
        .hh-slider-dot:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }

        /* The 1200px column, re-established inside a full-bleed section. */
        .hh-shot-inner { position: relative; z-index: 2; width: 100%; max-width: 1200px; margin: 0 auto;
          padding: 92px 24px 26px; display: flex; flex-direction: column; justify-content: flex-end; gap: 34px; }
        /* The pitch and the search box are CENTRED, and the flex:1 below is
           what centres them against the photograph rather than against their
           own text: the head claims the band's free height, the featured
           listing bar keeps the foot, and nothing needs an auto margin that
           would fight the column's gap. */
        .hh-shot-head { flex: 1; width: 100%; max-width: 840px; margin: 0 auto;
          display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }

        /* Glass pills, top of the photo */
        .hh-shot-chips { position: absolute; top: 18px; left: 50%; transform: translateX(-50%);
          width: 100%; max-width: 1200px; padding: 0 24px; display: flex; gap: 7px; flex-wrap: wrap; z-index: 3; }
        /* Pushed to the far end, and onto its own line once the row wraps. */
        .hh-now { margin-left: auto; }
        .hh-glass, .hh-now { display: inline-flex; align-items: center; gap: 6px; background: rgba(22,32,30,0.72);
          backdrop-filter: blur(10px); color: #fff; font-size: 11.5px; font-weight: 600; letter-spacing: 0.01em;
          padding: 6px 12px; border-radius: 100px; border: 1px solid rgba(255,255,255,0.16); white-space: nowrap; }
        .hh-glass-dot, .hh-now-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--hh-status-live); flex-shrink: 0; }
        .hh-now-dot { position: relative; }
        .hh-now-dot::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 1px solid var(--hh-status-live);
          animation: livePulse 2.4s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) { .hh-now-dot::after { animation: none; opacity: 0.35 } }

        /* ── Copy ON the photograph ───────────────────────────────────────
           The cream-page defaults are dark-on-light and unreadable here, so
           each one gets an --onshot variant rather than being overridden
           globally — .lead-h1 and .lead-live are still used on cream bands
           further down the page. */
        .lead-live--onshot { background: rgba(255,255,255,0.94); border-color: rgba(255,255,255,0.55);
          color: var(--hh-ink-900); backdrop-filter: blur(8px); }
        .lead-h1--onshot { color: #fff; font-size: clamp(36px, 5vw, 64px); text-wrap: balance;
          margin-bottom: 26px; text-shadow: 0 2px 20px rgba(28,8,16,0.4); }
        /* Gold, not maroon. Maroon italic on a dark scrim is near-invisible;
           gold on this depth of scrim clears AA comfortably. The brand rule it
           must not break is the other direction — gold text never goes on a
           LIGHT band, where it is 1.6:1. */
        .lead-h1--onshot em { color: var(--hh-accent); }

        /* ── HERO SEARCH ──────────────────────────────────────────
           One white pill on the photograph: where, how many beds, how much,
           Search. The pill is white and the button is the honey — that pairing
           is the whole rule here, because gold is 1.6:1 on white and could
           never be the field's own text.

           Deliberately NOT a native GET form to /homes: a full document load
           would throw away the prerendered browse page. The submit handler
           pushes the same URL through the router instead, which is why the
           param names have to match HomesPageClient's. */
        .hs-form { width: 100%; max-width: 780px; margin: 0 auto; }
        /* Visible labels would double the pill's height; the selects still
           need names, so they get them off-screen. */
        .hs-sr { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden;
          clip-path: inset(50%); white-space: nowrap; border: 0; }
        .hs-bar { display: flex; align-items: stretch; background: #fff; border-radius: 100px; padding: 6px;
          text-align: left; box-shadow: 0 20px 48px -18px rgba(28,8,16,0.6), 0 2px 6px rgba(28,8,16,0.16);
          transition: box-shadow 0.16s; }
        .hs-bar:focus-within { box-shadow: var(--hh-ring-accent), 0 20px 48px -18px rgba(28,8,16,0.6); }
        .hs-field { position: relative; display: flex; align-items: center; min-width: 0; }
        .hs-field--q { flex: 1 1 auto; gap: 10px; padding-left: 18px; }
        .hs-field--sel { flex: 0 0 auto; border-left: 1px solid var(--hh-border-faint); }
        .hs-icon { width: 18px; height: 18px; flex-shrink: 0; color: var(--hh-text-muted); }
        .hs-input { flex: 1; min-width: 0; border: none; outline: none; background: transparent;
          font-family: var(--hh-font-ui); font-size: 15.5px; color: var(--hh-text); padding: 15px 8px 15px 0; }
        .hs-input::placeholder { color: var(--hh-text-placeholder); }
        /* Safari draws its own clear button inside the pill; ours is a pill, not a field. */
        .hs-input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
        .hs-select { appearance: none; -webkit-appearance: none; border: none; outline: none; background: transparent;
          font-family: var(--hh-font-ui); font-size: 14px; font-weight: 600; color: var(--hh-text-2);
          padding: 15px 28px 15px 16px; cursor: pointer; }
        .hs-caret { position: absolute; right: 12px; font-size: 10px; color: var(--hh-text-muted); pointer-events: none; }
        .hs-submit { flex-shrink: 0; margin-left: 6px; display: inline-flex; align-items: center; gap: 8px;
          background: var(--hh-accent); color: var(--hh-ink-900); border: none; border-radius: 100px; cursor: pointer;
          font-family: var(--hh-font-ui); font-size: 15px; font-weight: 700; letter-spacing: -0.01em; padding: 0 30px;
          box-shadow: var(--hh-shadow-cta); transition: background 0.16s, transform 0.16s, color 0.16s; }
        .hs-submit:hover { background: var(--hh-accent-strong); color: #fff; transform: translateY(-1px); }
        .hs-submit:active { transform: translateY(0); }
        .hs-submit:focus-visible { outline: none; box-shadow: var(--hh-ring-accent); }
        .hs-submit:hover .lead-cta-arrow { transform: translateX(3px); }

        /* Under the pill: the escape hatch for "just show me everything", and
           the promises. Both quiet — the pill is the action. */
        .hs-foot { display: flex; flex-direction: column; align-items: center; gap: 9px; margin-top: 18px; }
        .hs-browse { display: inline-flex; align-items: center; gap: 7px; color: #fff; font-size: 14px; font-weight: 600;
          text-decoration: none; padding-bottom: 2px; border-bottom: 1px solid rgba(255,255,255,0.4);
          transition: border-color 0.15s; }
        .hs-browse:hover { border-bottom-color: #fff; }
        .hs-browse:hover .lead-cta-arrow { transform: translateX(3px); }
        .hs-browse:focus-visible { outline: none; box-shadow: var(--hh-ring-accent); border-radius: 6px; }
        .hs-note { font-size: 13px; color: rgba(255,255,255,0.84); }

        /* ── BROWSE BY ────────────────────────────────────────────
           White tiles on cream, outlined on hover — never filled. They are a
           second way into the same search, so if one ever takes a gold fill
           the page has two competing primary actions again. */
        .bb-band { margin-top: 32px; }
        .bb-title { font-family: var(--hh-font-display); font-size: clamp(19px, 2.1vw, 25px); font-weight: 350;
          letter-spacing: -0.02em; color: var(--hh-text); text-align: center; margin-bottom: 18px; }
        .bb-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
        .bb-tile { display: flex; flex-direction: column; align-items: center; gap: 3px; text-align: center;
          text-decoration: none; background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 14px;
          padding: 18px 12px 16px; box-shadow: var(--hh-shadow-sm);
          transition: transform 0.16s, border-color 0.16s, box-shadow 0.16s; }
        .bb-tile:hover { transform: translateY(-2px); border-color: var(--hh-primary); box-shadow: var(--hh-shadow-md); }
        .bb-tile:focus-visible { outline: none; box-shadow: var(--hh-ring-accent); border-color: var(--hh-accent); }
        .bb-icon { font-size: 20px; line-height: 1; margin-bottom: 5px; }
        .bb-label { font-size: 13.5px; font-weight: 600; letter-spacing: -0.01em; color: var(--hh-text); }
        .bb-tile:hover .bb-label { color: var(--hh-primary); }
        .bb-note { font-size: 11.5px; color: var(--hh-text-muted); }

        /* ── LISTINGS HEADER ──────────────────────────────────────
           The grid used to start with no heading at all, so a row of cards
           under a search box read as "some homes" rather than as results with
           an order to them. The subtitle states the order out loud. */
        .grid-head { text-align: center; margin: 4px 0 24px; }
        .grid-title { font-family: var(--hh-font-display); font-size: clamp(24px, 3vw, 34px); font-weight: 350;
          line-height: 1.1; letter-spacing: -0.03em; color: var(--hh-text); }
        .grid-sub { font-size: 13.5px; color: var(--hh-text-muted); margin-top: 8px; }

        /* ── The featured listing, along the foot ─────────────────────────
           White glass, never gold: the honey CTA above it has to stay the
           only filled action in the band. */
        .hh-shot-listing { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px 24px;
          flex-wrap: wrap; text-decoration: none; color: #fff; padding-top: 20px;
          border-top: 1px solid rgba(255,255,255,0.22); transition: border-color 0.18s; }
        .hh-shot-listing:hover { border-top-color: rgba(255,255,255,0.45); }
        .hh-shot-listing:focus-visible { outline: none; box-shadow: var(--hh-ring-accent); border-radius: 10px; }
        .hh-shot-listing-text { display: flex; flex-direction: column; min-width: 0; }
        .hh-shot-eyebrow { font-size: 10.5px; font-weight: 700; letter-spacing: 0.13em; text-transform: uppercase;
          color: rgba(255,255,255,0.78); margin-bottom: 7px; }
        .hh-shot-name { font-family: var(--hh-font-display); font-size: clamp(22px, 2.5vw, 32px); font-weight: 400;
          line-height: 1.12; letter-spacing: -0.02em; color: #fff; }
        .hh-shot-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-top: 10px; }
        .hh-shot-price { font-size: 14px; color: rgba(255,255,255,0.82); }
        .hh-shot-price strong { font-size: 21px; font-weight: 700; color: #fff; letter-spacing: -0.02em; }
        .hh-shot-meta { font-size: 13px; color: rgba(255,255,255,0.78); }
        .hh-shot-btn { flex-shrink: 0; display: inline-flex; align-items: center; gap: 7px; background: rgba(255,255,255,0.95);
          color: var(--hh-ink-900); font-size: 13px; font-weight: 700; padding: 11px 19px; border-radius: 100px;
          transition: background 0.16s; }
        .hh-shot-listing:hover .hh-shot-btn { background: #fff; }
        .hh-shot-listing:hover .hh-shot-btn .lead-cta-arrow { transform: translateX(3px); }

        /* ── ACTIVITY STRIP — the "this place is busy" bar ── */
        .hh-live { display: flex; align-items: center; justify-content: space-between; gap: 20px 32px; flex-wrap: wrap;
          margin-top: 38px; padding-top: 22px; border-top: 1px solid var(--hh-border-faint); }
        .hh-live-figures { display: flex; align-items: flex-start; gap: 34px; flex-wrap: wrap; }
        .hh-live-item { display: flex; flex-direction: column; gap: 3px; }
        .hh-live-num { font-family: var(--hh-font-display); font-size: 27px; font-weight: 400; line-height: 1;
          letter-spacing: -0.03em; color: var(--hh-text); font-variant-numeric: tabular-nums; }
        .hh-live-label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--hh-text-muted); }
        .hh-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--hh-status-live); flex-shrink: 0; }
        .hh-live-landlord { display: inline-flex; align-items: center; gap: 7px; font-size: 13.5px; font-weight: 600;
          color: var(--hh-primary); text-decoration: none; border-bottom: 1px solid transparent; transition: border-color 0.15s; }
        .hh-live-landlord:hover { border-bottom-color: var(--hh-primary); }
        .hh-live-landlord:hover .lead-cta-arrow { transform: translateX(3px); }

        /* ── LISTINGS GRID ──────────────────────────────────────────────
           The cards are *contained*, not floating: before this, a listing was
           a rounded photo with loose text under it, so a row of them read as
           three images and some drifting captions rather than three objects.
           Each card is now one white surface with a hairline edge — the photo
           is flush to the top corners, the copy lives inside the same box, and
           the price sits on its own divided foot. The shadow belongs to the
           whole card, so hover lifts one *thing*.

           The body stretches and the foot is pushed down, which keeps the
           prices on a single baseline across the row even when one home's
           name wraps. */
        .lc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 24px 20px;
          align-items: stretch; }
        .lc-card { text-decoration: none; color: inherit; display: flex; flex-direction: column; height: 100%;
          background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 16px; overflow: hidden;
          box-shadow: var(--hh-shadow-sm);
          transition: transform 0.18s, box-shadow 0.18s, border-color 0.18s; }
        .lc-card:hover { transform: translateY(-3px); box-shadow: var(--hh-shadow-md); border-color: var(--hh-border); }
        .lc-card:focus-visible { outline: none; box-shadow: var(--hh-ring-accent); border-color: var(--hh-accent); }
        /* Flush to the card's top corners — the photo no longer has a radius of
           its own, because it is no longer its own object. */
        .lc-media { position: relative; aspect-ratio: 4 / 3; overflow: hidden; background: var(--hh-bg-alt); }
        .lc-media::after { content: ''; position: absolute; inset: 0; pointer-events: none;
          box-shadow: inset 0 -1px 0 var(--hh-border-faint); }
        .lc-media img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.4s ease; }
        .lc-card:hover .lc-media img { transform: scale(1.045); }
        .lc-badge { position: absolute; left: 12px; bottom: 12px; background: rgba(74,15,34,0.84); backdrop-filter: blur(8px); color: #fff; font-size: 11px; font-weight: 600; padding: 5px 11px; border-radius: 100px; z-index: 1; }
        .lc-type { position: absolute; top: 12px; left: 12px; background: var(--hh-accent); color: #1F1517; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; padding: 4px 9px; border-radius: 6px; z-index: 1; }
        .lc-body { flex: 1; display: flex; flex-direction: column; padding: 13px 15px 0; }
        .lc-top { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
        .lc-name { font-size: 15px; font-weight: 600; color: var(--hh-text); line-height: 1.3; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color 0.15s; }
        .lc-card:hover .lc-name { color: var(--hh-primary); }
        .lc-score { flex-shrink: 0; font-size: 13px; font-weight: 600; color: var(--hh-text); }
        .lc-meta { font-size: 13px; color: var(--hh-text-muted); margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        /* margin-top:auto is what holds the price line to the bottom of the
           card rather than to the bottom of the text above it. */
        .lc-foot { margin-top: auto; padding: 11px 15px 13px; border-top: 1px solid var(--hh-border-faint);
          display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
        .lc-price { font-size: 14px; color: var(--hh-text); }
        .lc-price strong { font-size: 17px; font-weight: 700; }
        .lc-price span { color: var(--hh-text-muted); font-size: 13px; }
        /* Why the shelf is in the order it is in. Quiet — it is a fact about
           the card, not a thing to click. */
        .lc-movein { font-size: 11.5px; font-weight: 600; color: var(--hh-text-muted); white-space: nowrap; }

        /* ── FEATURED TAG ──
           Maroon, not honey: gold is reserved for the single call to action on
           any surface, and a tag that wears the CTA's colour on every card
           turns the whole grid into a row of buttons. The type badge steps
           down to make room for it rather than the two overlapping. */
        .lc-feat { position: absolute; top: 12px; left: 12px; display: inline-flex; align-items: center; gap: 4px;
          background: rgba(108,0,42,0.92); backdrop-filter: blur(8px); color: #fff; font-size: 10px; font-weight: 800;
          text-transform: uppercase; letter-spacing: 0.06em; padding: 4px 9px; border-radius: 6px; z-index: 2; }
        .lc-type--under { top: 40px; }
        @media (max-width: 600px) {
          .lc-grid { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px 12px; }
          .lc-card { border-radius: 14px; }
          .lc-body { padding: 11px 12px 0; }
          .lc-foot { padding: 9px 12px 11px; }
        }

        /* ── LIST CTA ── */
        .list-cta { background: var(--hh-surface-dark); border-radius: 16px; padding: 44px; display: flex; align-items: center; justify-content: space-between; gap: 28px; margin-bottom: 64px; flex-wrap: wrap; }
        .list-cta-eyebrow { font-size: var(--hh-sz-eyebrow); font-weight: var(--hh-wt-eyebrow); letter-spacing: var(--hh-ls-eyebrow); text-transform: uppercase; color: rgba(255,255,255,0.35); margin-bottom: 10px; }
        .list-cta-title { font-family: var(--hh-font-display); font-size: 30px; font-weight: 300; color: #fff; letter-spacing: -0.5px; line-height: 1.15; }
        .list-cta-title em { font-style: italic; color: var(--hh-accent); }
        .list-cta-sub { font-size: var(--hh-sz-small); color: rgba(255,255,255,0.45); margin-top: 8px; max-width: 52ch; line-height: 1.6; }
        /* Shortcut chips on the dark band. Outlined rather than filled: gold is
           the action colour and the one gold thing here has to be the button. */
        .list-cta-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
        .list-cta-chip { font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.78); text-decoration: none; border: 1px solid rgba(255,255,255,0.22); border-radius: 100px; padding: 9px 15px; white-space: nowrap; transition: border-color 0.15s, color 0.15s, background 0.15s; }
        .list-cta-chip:hover { border-color: var(--hh-accent); color: var(--hh-accent); background: rgba(255,255,255,0.04); }
        .list-cta-btn { background: var(--hh-accent); color: var(--hh-ink-900); font-size: 15px; font-weight: 700; padding: 15px 30px; border-radius: 100px; text-decoration: none; white-space: nowrap; font-family: var(--hh-font-ui); box-shadow: var(--hh-shadow-cta); transition: background 0.15s, transform 0.15s, box-shadow 0.15s; flex-shrink: 0; }
        .list-cta-btn:hover { background: var(--hh-accent-strong); color: #fff; transform: translateY(-1px); }

        /* ── "TELL US WHAT YOU NEED" BAND ──
           Tinted cream rather than the dark surface the landlord band uses:
           two dark full-bleed bands in a row flatten the page, and this one is
           addressed to the same reader as the listings above it, so it should
           feel like a continuation of them and not a different product. The
           honey button is the only accent, and it carries ink — gold is 1.6:1
           on cream and never holds text on a light band. */
        .need-band { display: grid; grid-template-columns: 1fr auto; gap: 48px; align-items: center; background: var(--hh-hive-100); border: 1px solid var(--hh-honey-200); border-radius: 24px; padding: 42px 46px; margin-bottom: 28px; }
        .need-eyebrow { font-size: var(--hh-sz-eyebrow); font-weight: var(--hh-wt-eyebrow); letter-spacing: var(--hh-ls-eyebrow); text-transform: uppercase; color: var(--hh-hive-800); opacity: 0.75; margin-bottom: 12px; }
        .need-title { font-family: var(--hh-font-display); font-size: clamp(28px, 3.4vw, 40px); font-weight: 300; line-height: 1.12; letter-spacing: -0.03em; color: var(--hh-hive-800); margin-bottom: 14px; }
        .need-title em { font-style: italic; }
        .need-sub { font-size: 14.5px; line-height: 1.65; color: var(--hh-ink-700); max-width: 50ch; margin-bottom: 20px; }
        .need-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .need-chip { display: inline-flex; align-items: center; background: rgba(255,255,255,0.75); border: 1px solid var(--hh-border-faint); color: var(--hh-ink-700); font-size: 13px; font-weight: 500; padding: 9px 16px; border-radius: 100px; text-decoration: none; transition: background 0.15s, border-color 0.15s, color 0.15s; min-height: 40px; }
        .need-chip:hover { background: #fff; border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
        .need-action { display: flex; flex-direction: column; align-items: center; gap: 10px; flex-shrink: 0; }
        .need-btn { background: var(--hh-accent); color: var(--hh-ink-900); font-size: 15px; font-weight: 700; padding: 16px 30px; border-radius: 100px; text-decoration: none; white-space: nowrap; font-family: var(--hh-font-ui); box-shadow: var(--hh-shadow-cta); transition: background 0.15s, transform 0.15s, color 0.15s; }
        .need-btn:hover { background: var(--hh-hive-800); color: #fff; transform: translateY(-1px); }
        .need-note { font-size: var(--hh-sz-small); color: var(--hh-ink-500); }

        /* ── "FREE TO POST" BAND ──
           Cream like the "tell us what you need" band rather than the dark
           surface of the band below it: this is the first half of one pitch and
           the list-your-place CTA is the second, so the pair reads
           light-then-dark and the dark one keeps the only button. Gold appears here as the rule above the band and inside
           the eyebrow, never as text on the cream — it is 1.6:1 there. */
        .free-band { background: var(--hh-hive-100); border: 1px solid var(--hh-honey-200); border-top: 3px solid var(--hh-accent); border-radius: 24px; padding: 42px 46px 34px; margin-bottom: 20px; }
        .free-band-eyebrow { display: inline-block; font-size: var(--hh-sz-eyebrow); font-weight: var(--hh-wt-eyebrow); letter-spacing: var(--hh-ls-eyebrow); text-transform: uppercase; color: var(--hh-accent-strong); margin-bottom: 12px; }
        .free-band-title { font-family: var(--hh-font-display); font-size: clamp(28px, 3.4vw, 40px); font-weight: 300; line-height: 1.12; letter-spacing: -0.03em; color: var(--hh-hive-800); margin-bottom: 14px; }
        .free-band-title em { font-style: italic; }
        .free-band-sub { font-size: 14.5px; line-height: 1.65; color: var(--hh-ink-700); max-width: 62ch; }
        .free-band-facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 26px; }
        .free-fact { background: rgba(255,255,255,0.78); border: 1px solid var(--hh-border-faint); border-radius: 14px; padding: 18px 20px; }
        .free-fact-k { font-size: 14.5px; font-weight: 650; color: var(--hh-hive-800); margin-bottom: 6px; line-height: 1.3; }
        .free-fact-v { font-size: 13.5px; line-height: 1.6; color: var(--hh-ink-700); }
        .free-band-foot { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; flex-wrap: wrap; margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--hh-honey-200); }
        .free-band-fine { font-size: 13px; line-height: 1.65; color: var(--hh-ink-500); max-width: 72ch; }
        .free-band-fine strong { color: var(--hh-ink-700); font-weight: 650; }
        .free-band-links { display: flex; gap: 18px; flex-wrap: wrap; }
        .free-band-link { font-size: 13.5px; font-weight: 600; color: var(--hh-hive-800); text-decoration: none; white-space: nowrap; border-bottom: 1px solid var(--hh-honey-200); transition: border-color 0.15s; }
        .free-band-link:hover { border-color: var(--hh-hive-800); }

        /* ── SHIMMER ── */
        @keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }

        /* ── TRUST SECTION ── */
        .trust-section { display: grid; grid-template-columns: 1fr 1.4fr; gap: 64px; align-items: center; background: var(--hh-surface-dark); border-radius: 24px; padding: 56px 56px 56px 52px; margin-bottom: 72px; }
        .trust-eyebrow { font-size: var(--hh-sz-eyebrow); font-weight: var(--hh-wt-eyebrow); letter-spacing: var(--hh-ls-eyebrow); text-transform: uppercase; color: var(--hh-accent); margin-bottom: 18px; opacity: 0.9; }
        .trust-title { font-family: var(--hh-font-display); font-size: clamp(38px, 4.5vw, 60px); font-weight: 350; line-height: 1.05; letter-spacing: -0.03em; color: #fff; margin-bottom: 20px; }
        .trust-title em { font-style: italic; color: var(--hh-accent); }
        .trust-desc { font-size: 15px; line-height: 1.7; color: rgba(255,255,255,0.5); margin-bottom: 32px; max-width: 360px; }
        .trust-btns { display: flex; gap: 10px; flex-wrap: wrap; }
        .trust-btn-primary { display: inline-flex; align-items: center; background: var(--hh-accent); color: var(--hh-ink-900); font-size: 13px; font-weight: 700; padding: 11px 22px; border-radius: 100px; text-decoration: none; transition: background 0.15s, transform 0.15s; }
        .trust-btn-primary:hover { background: var(--hh-accent-strong); color: #fff; transform: translateY(-1px); }
        .trust-btn-ghost { display: inline-flex; align-items: center; background: transparent; color: rgba(255,255,255,0.7); font-size: 13px; font-weight: 500; padding: 11px 22px; border-radius: 100px; border: 1.5px solid rgba(255,255,255,0.18); text-decoration: none; transition: border-color 0.15s, color 0.15s; }
        .trust-btn-ghost:hover { border-color: rgba(255,255,255,0.4); color: #fff; }

        .trust-right { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .trust-card { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; padding: 24px 22px 26px; transition: background 0.15s; }
        .trust-card:hover { background: rgba(255,255,255,0.08); }
        .trust-card-num { width: 32px; height: 32px; border-radius: 50%; background: rgba(255,198,39,0.15); border: 1px solid rgba(255,198,39,0.25); display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; color: var(--hh-accent); margin-bottom: 16px; letter-spacing: 0.05em; }
        .trust-card-title { font-family: var(--hh-font-display); font-size: 18px; font-weight: 400; color: #fff; letter-spacing: -0.02em; line-height: 1.25; margin-bottom: 10px; }
        .trust-card-desc { font-size: 13px; line-height: 1.65; color: rgba(255,255,255,0.45); }

        /* ── RESPONSIVE ── */
        @media (max-width: 1000px) {
          .hh-shot { min-height: min(72vh, 600px); }
          .hh-shot-inner { gap: 26px; padding-top: 84px; }
          .hh-live-figures { gap: 26px; }
          .bb-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }

        /* The pill breaks before the fields get too narrow to read: the query
           takes its own row, the two selects share the next one, and Search
           becomes a full-width target. */
        @media (max-width: 780px) {
          .hs-bar { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8px; border-radius: 22px; padding: 6px 14px 14px; }
          .hs-field--q { grid-column: 1 / -1; padding-left: 2px; border-bottom: 1px solid var(--hh-border-faint); }
          .hs-field--sel { border-left: none; }
          .hs-field--sel + .hs-field--sel { border-left: 1px solid var(--hh-border-faint); }
          .hs-select { width: 100%; padding-left: 12px; }
          .hs-field--sel:first-of-type .hs-select { padding-left: 2px; }
          .hs-submit { grid-column: 1 / -1; width: 100%; justify-content: center; margin: 10px 0 0; padding: 15px 24px; }
        }

        @media (max-width: 900px) {
          .trust-section { grid-template-columns: 1fr; gap: 36px; padding: 36px; }
          .trust-right { grid-template-columns: 1fr 1fr; }
          /* The button stops being a column of its own and becomes the band's
             last line, full width — a 300px-wide target under the thumb. */
          .need-band { grid-template-columns: 1fr; gap: 26px; padding: 32px 26px; }
          .free-band { padding: 34px 28px 28px; }
          .free-band-facts { grid-template-columns: 1fr; }
          .need-action { align-items: stretch; }
          .need-btn { text-align: center; }
          .need-note { text-align: center; }
        }
        @media (max-width: 640px) {
          .wrap { padding: 0 16px; }
          /* One CTA, full width — the easiest thing on the screen to hit. */
          .lead-band { padding: 30px 0 22px; }
          .lead-cta { width: 100%; justify-content: center; font-size: 15px; padding: 15px 22px; }

          /* The hero keeps its full-bleed photo on a phone — it is the whole
             point of it — but the gutters come in to match .wrap and the
             scrim gets heavier: the copy covers proportionally more of a
             portrait crop, so there is less photograph left to protect. */
          .hh-shot { min-height: min(84vh, 620px); }
          .hh-shot-inner { padding: 72px 16px 22px; gap: 22px; }
          .hh-shot-chips { padding: 0 16px; top: 14px; }
          .hh-shot-scrim {
            background:
              linear-gradient(to top, rgba(28,8,16,0.90) 0%, rgba(28,8,16,0.60) 46%, rgba(28,8,16,0.46) 72%, rgba(28,8,16,0.60) 100%); }
          .lead-h1--onshot { font-size: 34px; margin-bottom: 20px; }

          /* Button under the facts, full width — a 13px pill pushed to the
             far end of a wrapped row is a thumb-sized miss on a phone. */
          .hh-shot-listing { align-items: stretch; gap: 16px; }
          .hh-shot-btn { width: 100%; justify-content: center; padding: 13px 19px; font-size: 14px; }
          .hh-shot-row { gap: 10px; }
          .hh-live { margin-top: 28px; gap: 16px 22px; }
          .hh-live-figures { gap: 18px; width: 100%; }
          .hh-live-num { font-size: 22px; }
          .hh-live-label { font-size: 11.5px; }
          .lead-jump { flex-direction: column; align-items: center; gap: 10px; }
          .bb-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
          .bb-band { margin-top: 26px; }
          .hs-foot { margin-top: 14px; gap: 7px; }
          .hs-note { font-size: 12.5px; }
          .trust-right { grid-template-columns: 1fr; }
          .trust-section { padding: 28px 24px; }
          /* This was a space-between row at every width, so on a phone the
             pitch and the full-width button fought over the same line. */
          .free-band { padding: 28px 22px 24px; }
          .free-band-title { font-size: 26px; }
          .list-cta { padding: 28px 24px; flex-direction: column; align-items: stretch; gap: 20px; }
          .list-cta-title { font-size: 24px; }
          .list-cta-btn { width: 100%; text-align: center; }
          .list-cta-chips { gap: 7px; }
          .list-cta-chip { font-size: 12.5px; padding: 8px 13px; }

          /* Announcement bars: let the copy wrap and keep the close button
             out of the text rather than centred on top of it. */
          .personal-bar { padding: 10px 40px 10px 16px; text-align: center; line-height: 1.45; }

          /* Thumb-sized chips — 13px text in a hairline border is a 26px target. */
          .lead-chip { min-height: 40px; padding-left: 14px; padding-right: 14px; }
        }
      `}</style>


      {/* PERSONALIZED BAR */}
      {isPersonalized && (
        <div className="personal-bar">
          <span className="pbar-dot" />
          <span>Hey <strong>{guestName}</strong> — we picked these homes for you near ASU. Spots go fast.</span>
        </div>
      )}

      {/* ── HERO — one photograph, with the pitch written on it ──
           Deliberately OUTSIDE `.wrap`, so the photo runs edge to edge
           instead of stopping at a 1200px column with cream either side. Its
           own content re-establishes that column inside (`.hh-shot-inner`),
           which is why this is a sibling of `.wrap` rather than a child
           escaping it with negative margins or `100vw` — that trick measures
           the viewport *including* the scrollbar and is exactly what once let
           this page scroll sideways on a phone. See `.lead-band`. */}
      {slides.length > 0 ? (
        <HeroSlider homes={slides}>{heroHead}</HeroSlider>
      ) : (
        /* Nothing featured: the band keeps its shape and its gradient rather
           than collapsing the headline onto bare cream. It deliberately does
           NOT fall back to an unfeatured listing — the page below says these
           are the featured homes, and a hero contradicting it is worse than
           an empty one. */
        <section className="hh-shot">
          <div className="hh-shot-bg"><div className="hh-shot-ph" aria-hidden="true">🏠</div><div className="hh-shot-scrim" aria-hidden="true" /></div>
          <div className="hh-shot-inner">{heroHead}</div>
        </section>
      )}

      <div className="wrap">

        <div className="lead-band">
          {/* Below the photo: navigation, then the busy bar. */}
          <div className="lead-inner">
            <div className="lead-jump">
              <span className="lead-jump-label">Popular searches</span>
              <div className="lead-chips">
                {LEAD_SHORTCUTS.map(c => (
                  <Link key={c.href} href={c.href} className="lead-chip">{c.label}</Link>
                ))}
              </div>
            </div>

            {!loading && properties.length > 0 && <BrowseByBand />}

            <LiveActivityStrip
              visitCount={visitCount}
              inquiryCount={inquiryCount}
              renterCount={renterCount}
            />
          </div>
        </div>

        {/* ── LISTINGS GRID — the whole point of the page ──
             The id is Honey's "View Photos" target: with no listing chosen
             yet, the honest answer to "show me photos" is the homes already
             on this page, not a route that promises something else. */}
        <div id="listings" style={{ scrollMarginTop: 90 }} />
        {loading ? (
          <SkeletonRow />
        ) : properties.length === 0 ? (
          <>
            <div style={{ textAlign: 'center', padding: '80px 20px', marginBottom: '48px' }}>
              <div style={{ fontSize: '32px', marginBottom: '12px' }}>🏠</div>
              <div style={{ fontFamily: 'var(--hh-font-display)', fontSize: '22px', fontWeight: 300, color: 'var(--hh-text)', marginBottom: '8px' }}>No listings right now</div>
              <div style={{ fontSize: '14px', color: 'var(--hh-text-muted)' }}>Check back soon — new homes are added regularly.</div>
            </div>
            <TellUsBand />
            <FreeToPostBand />
            <ListYourPlaceCta />
          </>
        ) : (
          <>
            {/* The shelf. Only featured homes reach this grid — the whole
                catalogue lives at /homes, and the CTA under it still counts
                every live listing, not just the featured ones, because a
                visitor clicking "see all" is being told how many there are. */}
            <div className="grid-head">
              <h2 className="grid-title">Featured homes near ASU</h2>
              <p className="grid-sub">
                {shelf.length > 0
                  ? <>Hand-picked by HomeHive · soonest move-in first</>
                  : <>Nothing featured right now — browse every verified listing in Tempe</>}
              </p>
            </div>
            {shelf.length > 0 ? (
              <div className="lc-grid">
                {shelf.map(h => <ListingCard key={h.slug} h={h} today={today} />)}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '48px 20px', border: '1px dashed var(--hh-border-faint)', borderRadius: 16 }}>
                <div style={{ fontSize: '28px', marginBottom: '10px' }}>⭐</div>
                <div style={{ fontFamily: 'var(--hh-font-display)', fontSize: '20px', fontWeight: 300, color: 'var(--hh-text)', marginBottom: '6px' }}>No featured homes yet</div>
                <div style={{ fontSize: '14px', color: 'var(--hh-text-muted)' }}>
                  {properties.length} verified {properties.length === 1 ? 'listing is' : 'listings are'} live in Tempe right now.
                </div>
              </div>
            )}
            <div style={{ textAlign: 'center', marginTop: 28 }}>
              <Link href="/homes" className="lead-cta lead-cta--ghost">
                <span>See all {properties.length} homes</span>
                <span className="lead-cta-arrow" aria-hidden="true">→</span>
              </Link>
            </div>

            <hr className="section-divider" />

            <TellUsBand />

            <TrustSection />

            <FreeToPostBand />

            <ListYourPlaceCta />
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
