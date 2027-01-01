'use client'

import '@/styles/brand-tokens.css'
import { Suspense, useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { getProperties, type Property } from '@/lib/properties'
import SaveButton from '@/components/SaveButton'
import { QUICK_ACTION_EVENT } from '@/lib/honeyQuickActions'
import { featuredHomes, heroSlides, moveInLabel } from '@/lib/featuredHomes'
import PhotoPlaceholder from '@/components/listing/PhotoPlaceholder'
import { needsPlaceholder } from '@/lib/listingPlaceholder'
import {
  ILLUSTRATIVE_BADGE,
  ILLUSTRATIVE_NOTE,
  initialOf,
  type Testimonial,
} from '@/lib/testimonials'
import { SERVICE_CITIES, SERVICE_AREA_LABEL } from '@/lib/serviceArea'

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
 * What is left, in order: a 75svh band with one photograph, one sentence and
 * one button into /homes, one hairline of proof, then the shelf. The band is
 * sized to three quarters of the screen precisely so the whole of it is
 * readable at once *and* the top of the first listing card shows under it —
 * the page visibly has homes on it before anybody scrolls, and a line under
 * the button says so.
 *
 * The band used to be a slider of the featured homes, naming the one on
 * screen and sending you into it. That was the shelf's job done twice, four
 * lines apart, and it put three touchable things on the photograph. The homes
 * are listed once now, in the shelf; the hero's job is to say where this is
 * and point at them.
 *
 * There is deliberately no search field and no filter chips here. Both were
 * asked to be removed: on a page whose whole body is listings they were a
 * second and third thing to decide before seeing anything, and /homes — which
 * every route out of here lands on — carries the real search and the real
 * filters. The band's single action is "Browse homes near ASU", which is why
 * that button, and nothing else on the page's dark band, wears the honey
 * fill.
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

// ─── HERO PHOTO ──────────────────────────────────────────────────────────────
/** The featured homes the band may stand on; only the first is drawn. */
export function pickHeroSlides(list: Property[]): Property[] {
  return heroSlides(list, 'delrio-house')
}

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
 * ONE BAND, ONE PHOTOGRAPH, ONE BUTTON.
 *
 * This used to rotate through the featured homes, name the one on screen and
 * send you into it. That was the shelf's job done twice: the same homes, in
 * the same order, four lines further down the page — and it left the band with
 * three competing things to touch (a credit, a "View details", a row of dots)
 * before a visitor had decided anything at all.
 *
 * So the photograph is now a still, it carries no controls, and the band's
 * only action is the one action this page wants: browse. Under it, a quiet
 * line pointing down at the featured shelf, because the homes are the next
 * thing on the page and a visitor should know that without guessing.
 */
function HeroBand({ photo, children }: { photo: Property | null; children: React.ReactNode }) {
  return (
    <section className="hero">
      {photo
        ? <HeroPhoto home={photo} eager />
        : <div className="hero-bg"><div className="hero-scrim" aria-hidden="true" /></div>}
      <div className="hero-inner">
        {children}

        {/* Not a second button: a hint that the page continues, and what is
            under it. Quiet type, no fill, and at the foot of the band rather
            than in the centred stack — it is pointing at the edge of the
            photograph, which is where the listings start. */}
        <a href="#listings" className="hero-scroll">
          <span>Featured homes below</span>
          <span className="hero-scroll-chev" aria-hidden="true">↓</span>
        </a>
      </div>
    </section>
  )
}

// ─── VOICES ──────────────────────────────────────────────────────────────────
/**
 * Six quotes, under the listings.
 *
 * Placed *after* the shelf and the "see all" button on purpose. This page sells
 * inventory first — a student who is already scrolling past the homes is the
 * one deciding whether to trust the site enough to message a stranger about a
 * lease, and that is the question a quote answers. Above the shelf it would be
 * one more band between the visitor and the listings, which is exactly what the
 * phone-first rebuild deleted.
 *
 * Two states, and the difference between them is the whole design:
 *
 *   - **Real quotes** (`illustrative === false`) — rows from
 *     `public.testimonials`, consent recorded, published under the author's
 *     name. The heading says students said this, because they did.
 *   - **Illustrative** (`illustrative === true`) — the invented set in
 *     `src/lib/testimonials.ts`. The heading does NOT claim anyone said
 *     anything, a badge sits in the section head, and the full note prints
 *     under the rail. None of that is decoration: unmarked invented
 *     testimonials are prohibited outright (FTC 16 CFR Part 465), and the
 *     marking is the only thing between this section and that.
 *
 * On a phone it is a snap rail rather than six stacked cards, for the same
 * reason the shelf is a shelf: a wall of text under the listings reads as the
 * page being over. Flicking through quotes is optional in a way scrolling past
 * them is not.
 */
function Voices({ items, illustrative }: { items: Testimonial[]; illustrative: boolean }) {
  if (items.length === 0) return null

  return (
    <section className="voices" aria-labelledby="voices-title">
      <div className="voices-head">
        <h2 className="voices-title" id="voices-title">
          {illustrative ? 'What a search here looks like' : 'What students say'}
        </h2>
        {illustrative && <span className="voices-badge">{ILLUSTRATIVE_BADGE}</span>}
      </div>

      <ul className="voices-rail">
        {items.map(v => (
          <li key={v.quote} className="voice">
            {/* A decorative open quote, not a character in the text — it sits
                behind the words and is hidden from a screen reader, which gets
                the blockquote instead. */}
            <span className="voice-mark" aria-hidden="true">&ldquo;</span>
            <blockquote className="voice-quote">{v.quote}</blockquote>
            <div className="voice-who">
              {/* A monogram, not a stock headshot. A face we hold no photo
                  release for is a worse invention than no face at all. */}
              <span className="voice-mono" aria-hidden="true">{initialOf(v.name)}</span>
              <span className="voice-id">
                <span className="voice-name">{v.name}</span>
                <span className="voice-meta">{[v.study, v.area].filter(Boolean).join(' · ')}</span>
              </span>
            </div>
          </li>
        ))}
      </ul>

      {illustrative && <p className="voices-note">{ILLUSTRATIVE_NOTE}</p>}
    </section>
  )
}

// ─── NEW YEAR BANNER ─────────────────────────────────────────────────────────
/**
 * One line at the very top of the page, for the turn of the year into 2027.
 *
 * It is a banner and not a band: 2027 is the year both ASU leasing waves land
 * (the three-week Spring scramble in January, the Fall pre-lease opening in
 * February) and the point is to hand somebody the article that explains what
 * to do about it — not to spend a screen of a phone saying Happy New Year.
 *
 * Two things about it are deliberate:
 *
 *   • It SELF-RETIRES. `BANNER_UNTIL` is a Phoenix date and the banner is gone
 *     the day after, because a "welcoming 2027" greeting still up in April is
 *     the clearest possible signal that nobody is tending this page. The date
 *     is compared against the same Phoenix `today` the listing cards use, so
 *     the whole page agrees on what day it is.
 *   • It is a LINK, not a decoration. The whole bar is the target, and it
 *     lands on the article rather than on /homes, because a visitor who taps a
 *     banner promising an explanation and gets a search results page has been
 *     lied to in a small way.
 *
 * Colour: this is the dark surface, so the gold is legible here — gold on the
 * cream bands below is 1.6:1 and is never used for text there.
 */
const NEW_YEAR_ARTICLE = '/blog/homehive-2027-asu-students-guide'
/** Phoenix date, inclusive, after which the banner is gone. */
const BANNER_UNTIL = '2027-01-31'

function NewYearBanner({ today }: { today: string }) {
  if (today > BANNER_UNTIL) return null

  return (
    <Link href={NEW_YEAR_ARTICLE} prefetch={false} className="nye-bar">
      <span className="nye-glyph" aria-hidden="true">✦</span>
      <span className="nye-text">
        <strong>Happy New Year, ASU.</strong>{' '}
        <span className="nye-sub">What HomeHive does for you in 2027 — securing a place, or listing one</span>
      </span>
      <span className="nye-go" aria-hidden="true">→</span>
    </Link>
  )
}

// ─── THE MARKET ──────────────────────────────────────────────────────────────
/**
 * Which market this is, said plainly, under the inventory.
 *
 * HomeHive covers three cities and nothing else, and since Dec 2026 that is
 * enforced when a listing is created (`src/lib/serviceArea.ts`) rather than
 * merely implied by the copy. A limit that is actually enforced is worth
 * stating: it is the reason every card can carry a distance measured to the
 * ASU Tempe campus instead of to a city centroid in an office park.
 *
 * It sits BELOW the shelf for the same reason the quotes do. A student arrives
 * to see places; "here is our service area" above the listings is a band
 * between the visitor and the inventory, which is what the phone-first rebuild
 * of this page deleted eight of.
 *
 * The cities come from SERVICE_CITIES, so this section cannot claim a coverage
 * area the listing form would refuse.
 */
function MarketBand() {
  return (
    <section className="market" aria-labelledby="market-title">
      <div className="market-tag">The Tempe market</div>
      <h2 className="market-title" id="market-title">
        Built for one campus, not every city.
      </h2>
      <p className="market-copy">
        HomeHive lists {SERVICE_AREA_LABEL} — the three cities around the ASU Tempe
        campus — and nowhere else. That is why every home here carries a real distance
        to campus, and why a listing from outside the area cannot be posted at all.
      </p>
      <ul className="market-cities">
        {SERVICE_CITIES.map(city => (
          <li key={city} className="market-city">{city}, AZ</li>
        ))}
      </ul>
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
  /** Quotes for the voices section — real rows, or the illustrative set. */
  voices?: Testimonial[]
  /** True when `voices` is the invented set, which the section must then say. */
  voicesIllustrative?: boolean
}

function HomePageInner({
  initialProperties,
  renterCount = 0,
  voices = [],
  voicesIllustrative = true,
}: HomePageProps) {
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
  // One still behind the band. The hero no longer rotates — the same homes
  // are the shelf underneath it — so only the first of these is ever drawn,
  // and when nothing is featured the band keeps its shape on bare maroon
  // rather than borrowing an unfeatured listing it does not claim.
  const heroPhoto = useMemo(() => pickHeroSlides(properties)[0] ?? null, [properties])

  // One "today" per render, in Phoenix — the day boundary every date in this
  // product is decided on, so every card agrees on what "now" is.
  const today = useMemo(
    () => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date()),
    [],
  )

  /*
   * THE BAND SAYS ONE THING AND ASKS FOR ONE THING.
   *
   * What was here: a 72px "ASU" stacked over a label line over a second
   * sentence — three type sizes doing the work of one, with the headline's
   * descenders crowding the letters above and below it, and the one word a
   * visitor needed ("housing") set smaller than the decoration.
   *
   * Now the sentence is the headline and ASU sits inside it, in gold, at the
   * same size as the words around it: it is still the first thing the eye
   * lands on because of the colour, without the page shouting an acronym at
   * somebody who already knows where they go to school. One supporting line
   * under it naming what is actually listed, then the button.
   *
   * ASU stays an <abbr> with the expansion on it, so a screen reader and a
   * crawler both read "Arizona State University".
   *
   * Gold, on the dark scrim only. The rule it must never break is the other
   * direction: gold text on a light band is 1.6:1.
   */
  const heroHead = (
    <div className="hero-head">
      <div className="hero-live">
        <span className="hero-live-dot" aria-hidden="true" />
        {loading ? 'Verified homes near ASU · Tempe' : `${properties.length} verified ${properties.length === 1 ? 'home' : 'homes'} near ASU`}
      </div>

      {/* One sentence, wrapped by `text-wrap: balance` rather than by a hard
          break: a <br /> here makes the first line unbreakable, and at 390px
          its min-content width is wider than the screen — which pushed the
          whole band sideways out of the photograph. */}
      <h1 className="hero-h1">
        Off-campus housing for{' '}
        <abbr className="hero-asu" title="Arizona State University">ASU</abbr>,{' '}
        <em>found in minutes.</em>
      </h1>

      <p className="hero-sub">
        Houses, apartments, subleases and lease takeovers around the Tempe
        campus, listed by the people who own them.
      </p>

      {/* The band's one action, and the only filled thing on the photograph. */}
      <Link href="/homes" prefetch className="hero-cta">
        <span>Browse homes near ASU</span>
        <span aria-hidden="true">→</span>
      </Link>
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

        /* ── NEW YEAR BANNER ──────────────────────────────────────────────
           The topmost thing on the page, and one line of it. Dark surface, so
           the gold glyph and the arrow are legible; on a phone the subtitle
           drops rather than wrapping the bar to three lines, because a banner
           tall enough to push the photograph off the screen is not a banner. */
        .nye-bar { display: flex; align-items: center; justify-content: center; gap: 10px;
          padding: 9px 16px; background: var(--hh-surface-dark); color: #F6E6EA;
          text-decoration: none; font-size: 13px; line-height: 1.35; text-align: center;
          border-bottom: 1px solid rgba(255,255,255,0.08); transition: background 0.15s; }
        .nye-bar:hover { background: var(--hh-hive-900) }
        .nye-glyph { color: var(--hh-accent); font-size: 13px; flex-shrink: 0 }
        .nye-text strong { color: #fff; font-weight: 700 }
        .nye-sub { color: #E4C9D1 }
        .nye-go { color: var(--hh-accent); font-weight: 700; flex-shrink: 0 }
        @media (max-width: 599px) {
          .nye-sub { display: none }
          .nye-bar { font-size: 12.5px; padding: 8px 14px }
        }

        /* ── HERO ─────────────────────────────────────────────
           Three quarters of the viewport, deliberately: the whole band —
           badge, headline, line, button, the hint — lands inside one screen
           with nothing clipped, and the quarter left over is the top of the
           shelf, which is the proof that the page has homes on it.

           svh, not vh, so a phone's collapsing address bar cannot make this
           taller than the screen it is measured against. The floor stops it
           collapsing on a short laptop window; the ceiling stops a 1440px-tall
           monitor turning it into a poster.

           Outside .wrap on purpose, so the photo runs edge to edge without
           any 100vw arithmetic — that trick measures the viewport *including*
           the scrollbar and is what once let this page scroll sideways. */
        .hero { position: relative; isolation: isolate; overflow: hidden;
          min-height: 75vh; min-height: 75svh;
          display: flex; background: var(--hh-hive-900); }

        .hero-bg { position: absolute; inset: 0; }
        .hero-bg img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .hero-scrim { position: absolute; inset: 0;
          background:
            linear-gradient(to top, rgba(28,8,16,0.82) 0%, rgba(28,8,16,0.42) 48%, rgba(28,8,16,0.36) 72%, rgba(28,8,16,0.58) 100%),
            radial-gradient(ellipse 80% 62% at 50% 46%, rgba(28,8,16,0.54) 0%, rgba(28,8,16,0.14) 70%, rgba(28,8,16,0) 100%); }

        .hero-inner { position: relative; z-index: 2; width: 100%; max-width: 1200px; margin: 0 auto;
          padding: 32px 16px 26px; display: flex; flex-direction: column; justify-content: center; gap: 18px; }
        /* One column, one rhythm. Every gap in the band is set here rather
           than as a margin on each child, so the stack stays even when a
           piece of it changes length. */
        .hero-head { flex: 1; width: 100%; max-width: 680px; margin: 0 auto;
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          text-align: center; gap: 18px; }

        .hero-live { display: inline-flex; align-items: center; gap: 7px; background: rgba(255,255,255,0.94);
          border: 1px solid rgba(255,255,255,0.5); border-radius: 100px; padding: 5px 12px 5px 9px;
          font-size: 11.5px; font-weight: 600; color: var(--hh-ink-900); backdrop-filter: blur(8px); }
        .hero-live-dot { position: relative; width: 6px; height: 6px; border-radius: 50%; background: var(--hh-status-live); flex-shrink: 0; }
        .hero-live-dot::after { content: ''; position: absolute; inset: -4px; border-radius: 50%;
          border: 1px solid var(--hh-status-live); animation: livePulse 2.4s ease-out infinite; }
        @keyframes livePulse { 0% { transform: scale(0.6); opacity: 0.9 } 70%,100% { transform: scale(1.5); opacity: 0 } }
        @media (prefers-reduced-motion: reduce) { .hero-live-dot::after { animation: none; opacity: 0.35 } }

        /* One size for the whole sentence. line-height is 1.12 rather than
           1.04: at this weight the display face's descenders were touching
           the line under them, which is what made the old stack look cramped
           however much margin sat around it. */
        .hero-h1 { font-family: var(--hh-font-display); font-size: clamp(29px, 8.4vw, 36px); font-weight: 350; line-height: 1.12;
          letter-spacing: -0.025em; color: #fff; margin: 0; text-wrap: balance;
          text-shadow: 0 2px 18px rgba(28,8,16,0.4); }
        /* Gold, not maroon: maroon italic on a dark scrim is near-invisible.
           The rule it must never break is the other direction — gold text
           never goes on a LIGHT band, where it is 1.6:1. */
        .hero-h1 em { color: var(--hh-accent); font-style: italic; }

        /* In the sentence, at the sentence's size. The abbr carries no
           text-decoration: a dotted underline under display type reads as a
           rendering fault, and the title attribute still announces it. */
        .hero-asu { color: var(--hh-accent); font-weight: 600; text-decoration: none;
          border: none; cursor: inherit; letter-spacing: -0.01em; }

        .hero-sub { font-family: var(--hh-font-ui); font-size: 14.5px; line-height: 1.55;
          color: rgba(255,255,255,0.88); max-width: 46ch; margin: 0;
          text-shadow: 0 1px 10px rgba(28,8,16,0.45); }

        /* The band's one action. Gold FILLS with ink on top — never gold text,
           and never a second filled thing beside it. Full width on a phone,
           where a centred pill with a thumb under it is the easiest target on
           the screen; its natural width from 700px up. */
        .hero-cta { display: inline-flex; align-items: center; justify-content: center; gap: 8px;
          width: 100%; max-width: 340px; height: 50px; padding: 0 26px; border-radius: 100px;
          background: var(--hh-accent); color: var(--hh-ink-900);
          font-family: var(--hh-font-ui); font-size: 16px; font-weight: 700;
          letter-spacing: -0.01em; text-decoration: none; white-space: nowrap;
          box-shadow: 0 14px 34px -14px rgba(28,8,16,0.85);
          transition: background 0.15s, transform 0.12s, box-shadow 0.15s; }
        .hero-cta:hover { background: var(--hh-accent-strong); color: #fff;
          box-shadow: 0 18px 40px -14px rgba(28,8,16,0.9) }
        .hero-cta:active { transform: scale(0.985) }
        .hero-cta:focus-visible { outline: 3px solid #fff; outline-offset: 3px }

        /* The hint, not a button: no fill, no border, small type. It nudges
           rather than competes, and the arrow is the only thing that moves. */
        .hero-scroll { align-self: center; display: inline-flex; align-items: center; gap: 7px;
          font-size: 12.5px; font-weight: 600; letter-spacing: 0.02em;
          color: rgba(255,255,255,0.82); text-decoration: none;
          padding: 4px 6px; transition: color 0.15s; }
        .hero-scroll:hover { color: #fff }
        .hero-scroll:focus-visible { outline: 2px solid #fff; outline-offset: 3px; border-radius: 8px }
        .hero-scroll-chev { display: inline-block; animation: heroNudge 2.2s ease-in-out infinite }
        @keyframes heroNudge { 0%,100% { transform: translateY(0) } 50% { transform: translateY(3px) } }
        @media (prefers-reduced-motion: reduce) { .hero-scroll-chev { animation: none } }

        /* ── PROOF (a hairline, not a band) ── */
        .proof { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0 4px;
          padding: 11px 16px 2px; font-size: 12px; color: var(--hh-text-muted); line-height: 1.5; text-align: center; }
        .proof-bit { white-space: nowrap }
        .proof-sep { padding: 0 6px; color: var(--hh-ink-300) }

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

        /* ── MARKET ───────────────────────────────────────────────────────
           Maroon structure on cream, which is this page's palette for a thing
           that is a statement rather than an action. No gold text: on cream it
           is 1.6:1. The city list is a row of outlines, not filled chips —
           they are facts, and a filled pill on this page means something is
           tappable. */
        .market { margin: 0 0 40px; padding: 20px; border-radius: 16px;
          background: var(--hh-hive-50); border: 1px solid var(--hh-border-faint) }
        .market-tag { font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em;
          text-transform: uppercase; color: var(--hh-primary) }
        .market-title { margin-top: 7px; font-family: var(--hh-font-display); font-size: 21px;
          font-weight: 400; letter-spacing: -0.02em; line-height: 1.15; color: var(--hh-text) }
        .market-copy { margin-top: 8px; font-size: 13.5px; line-height: 1.6;
          color: var(--hh-text-2); max-width: 62ch }
        .market-cities { list-style: none; display: flex; flex-wrap: wrap; gap: 7px; margin-top: 14px }
        .market-city { font-size: 12px; font-weight: 600; color: var(--hh-primary);
          background: #fff; border: 1px solid var(--hh-accent-soft);
          padding: 4px 11px; border-radius: 100px; white-space: nowrap }

        /* ── VOICES ───────────────────────────────────────────────────────
           A snap rail on a phone, a grid from 700px. Six quotes stacked
           vertically under the shelf is four screens of reading, which is how
           a proof section turns into the thing people scroll past to reach the
           footer.

           Colour: the monogram is maroon with cream on it, and the badge is
           --hh-accent-strong on the accent wash. Gold is 1.6:1 on cream, so
           the only gold here is the hairline around that badge. */
        .voices { padding: 2px 0 40px }
        .voices-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; padding: 0 0 12px }
        .voices-title { font-family: var(--hh-font-display); font-size: 20px; font-weight: 400;
          letter-spacing: -0.02em; color: var(--hh-text) }
        .voices-badge { font-size: 10px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase;
          color: var(--hh-accent-strong); background: var(--hh-accent-wash);
          border: 1px solid var(--hh-accent-soft); padding: 3px 9px; border-radius: 100px;
          white-space: nowrap }

        .voices-rail { list-style: none; display: flex; gap: 12px; overflow-x: auto;
          scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch;
          padding-bottom: 4px; scrollbar-width: none }
        .voices-rail::-webkit-scrollbar { display: none }

        .voice { position: relative; flex: 0 0 82%; scroll-snap-align: start; background: #fff;
          border: 1px solid var(--hh-border-faint); border-radius: 14px; padding: 16px;
          box-shadow: var(--hh-shadow-sm); display: flex; flex-direction: column; gap: 14px }
        /* Behind the words, not in them. */
        .voice-mark { position: absolute; top: 0; right: 12px; font-family: var(--hh-font-display);
          font-size: 56px; line-height: 1; color: var(--hh-hive-50); user-select: none; pointer-events: none }
        .voice-quote { position: relative; font-family: var(--hh-font-display); font-size: 16px;
          font-weight: 400; line-height: 1.5; letter-spacing: -0.01em; color: var(--hh-text) }
        .voice-who { display: flex; align-items: center; gap: 10px; margin-top: auto }
        .voice-mono { flex-shrink: 0; width: 30px; height: 30px; border-radius: 50%; display: grid;
          place-items: center; background: var(--hh-primary); color: var(--hh-cream-50);
          font-family: var(--hh-font-ui); font-size: 13px; font-weight: 700 }
        .voice-id { display: flex; flex-direction: column; min-width: 0 }
        .voice-name { font-size: 12.5px; font-weight: 600; color: var(--hh-text) }
        .voice-meta { font-size: 11.5px; line-height: 1.35; color: var(--hh-text-muted) }

        /* The disclosure. Small, because it is a footnote — but present, legible
           and directly under the quotes it is about. */
        .voices-note { margin-top: 12px; font-size: 11.5px; line-height: 1.55;
          color: var(--hh-text-muted); max-width: 72ch }

        /* ── EMPTY ── */
        .empty { text-align: center; padding: 44px 16px 52px }
        .empty-title { font-family: var(--hh-font-display); font-size: 21px; font-weight: 350; margin-bottom: 6px }
        .empty-sub { font-size: 13.5px; color: var(--hh-text-muted); margin-bottom: 18px; line-height: 1.6 }
        .empty-cta { display: inline-flex; align-items: center; gap: 8px; padding: 13px 22px; border-radius: 100px;
          background: var(--hh-accent); color: var(--hh-ink-900); font-size: 14.5px; font-weight: 700; text-decoration: none }

        /* ── TABLET AND UP ──────────────────────────────────────────────── */
        @media (min-width: 700px) {
          .wrap { padding: 0 24px }
          .hero-inner { padding: 48px 24px 40px }
          .hero-head { max-width: 760px; gap: 22px }
          .hero-h1 { font-size: clamp(44px, 5vw, 62px) }
          .hero-live { font-size: 12px }
          .hero-sub { font-size: 16px; line-height: 1.6 }
          .hero-cta { width: auto; height: 56px; padding: 0 34px; font-size: 17px }
          .hero-scroll { font-size: 13px }
          .proof { padding: 16px 24px 4px; font-size: 13px }
          .shelf-head { padding: 10px 0 16px }
          .shelf-title { font-size: 26px }
          .grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 16px }
          .card-body { padding: 12px 14px 14px }
          .card-price { font-size: 19px }
          .all-cta { width: auto; margin: 26px auto 44px }
          .market { padding: 26px 28px; margin-bottom: 48px }
          .market-title { font-size: 26px }
          .market-copy { font-size: 14.5px }
          .voices { padding: 6px 0 56px }
          .voices-title { font-size: 26px }
          /* Grid, not a rail: with room for three across there is nothing to
             flick through and a horizontal scrollbar under a desktop section
             reads as a bug. */
          .voices-rail { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
            gap: 16px; overflow: visible }
          .voice { flex: none; padding: 20px }
          .voice-quote { font-size: 17px }
          .voices-note { font-size: 12px }
        }
        @media (min-width: 1100px) {
          .hero-h1 { font-size: 62px }
        }
        /* A short window — a laptop at 1280×720, a browser with devtools
           open — is where 75svh stops being generous and starts being tight.
           Below 620px of viewport the band gives up the ratio and takes the
           height the words actually need. */
        @media (max-height: 620px) {
          .hero { min-height: 0 }
          .hero-inner { padding-top: 26px; padding-bottom: 24px }
          .hero-head { gap: 14px }
        }
      `}</style>

      {/* The turn of the year, above everything — and gone after January. */}
      <NewYearBanner today={today} />

      {/* A named visitor, in one line. */}
      {guestName && (
        <div className="personal-bar">
          <span>Hey <strong>{guestName}</strong> — these are live near ASU right now.</span>
        </div>
      )}

      <HeroBand photo={heroPhoto}>{heroHead}</HeroBand>

      <ProofLine homeCount={loading ? 0 : properties.length} renterCount={renterCount} />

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

        {/* Which market this is. Under the inventory, like the quotes: a
            student came to see places, and the service area is the answer to
            the question they ask *after* seeing them. */}
        <MarketBand />

        {/* Proof, after the inventory — and on the empty state too, where it is
            the only reason to believe the request form is worth filling in. */}
        <Voices items={voices} illustrative={voicesIllustrative} />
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
