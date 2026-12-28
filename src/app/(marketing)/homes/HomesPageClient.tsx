'use client'

import '@/styles/brand-tokens.css'
import { useState, useMemo, useEffect, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { getProperties, Property } from '@/lib/properties'
import { useAnalytics } from '@/lib/analytics'
import SaveButton from '@/components/SaveButton'
import { createImpressionTracker, trackListingEvent } from '@/lib/listingEvents'
import BrowseMap from '@/components/listing/BrowseMap'
import PhotoPlaceholder from '@/components/listing/PhotoPlaceholder'
import { needsPlaceholder } from '@/lib/listingPlaceholder'
import { moveInLabel } from '@/lib/featuredHomes'
import { roommateLine, shareChip } from '@/lib/leaseTerms'

/*
 * ─────────────────────────────────────────────────────────────────────────────
 * BROWSE
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * On a phone this page opens *in the results*: one 52px toolbar and then
 * listings. What was here before cost five rows of controls — search, four
 * filter pills, a sort select, a three-way view switch, then a section
 * heading — so the first photograph began below the fold on every phone made.
 *
 * Filters still exist; they are a sheet, reached from one button that carries
 * its own count. Sort rides in the sheet, because sorting is a refinement of a
 * list you are already looking at. The map is a floating pill at the foot,
 * which is how Redfin and Zillow both do it: the map is a mode you *ask* for,
 * not a permanent tax on the width of the list.
 *
 * The card is the real work. A student deciding whether to open a listing is
 * asking five things in this order — how much, how many beds, how far from
 * campus, where is it, when can I move in — so the card answers them in that
 * order and says nothing else. The ASU score, the amenity tag, the school-year
 * pill and the hover-reveal arrow are gone: four pieces of chrome that never
 * changed a decision.
 */

// ─── FILTER STATE ────────────────────────────────────────────────────────────
type ListingKind = keyof typeof TYPE_CONFIG

type Filters = {
  maxPrice: number
  minBeds: number
  maxDistance: number   // miles from ASU
  search: string
  /**
   * Listing type, or 'all'. This is what lets something link straight to one
   * kind — the home page's "Subleases" chip arrives as `?type=sublease`.
   * Without it the only way in was `?q=sublease`, and `search` matches name
   * and address only, so that link could never match anything.
   */
  type: ListingKind | 'all'
}

const MAX_PRICE = 2000
const MAX_DISTANCE = 5

const DEFAULT_FILTERS: Filters = {
  maxPrice: MAX_PRICE,
  minBeds: 1,
  maxDistance: MAX_DISTANCE,
  search: '',
  type: 'all',
}

function useInitialFilters(): Filters {
  const sp = useSearchParams()
  return {
    maxPrice: sp.get('price_max') ? Number(sp.get('price_max')) : DEFAULT_FILTERS.maxPrice,
    minBeds:  sp.get('beds')      ? Number(sp.get('beds'))      : DEFAULT_FILTERS.minBeds,
    // Distance is linkable too, so "walk to campus" style links can be shared.
    maxDistance: sp.get('distance_max') ? Number(sp.get('distance_max')) : DEFAULT_FILTERS.maxDistance,
    search: sp.get('q') || DEFAULT_FILTERS.search,
    // Validated against TYPE_CONFIG rather than cast: ?type=anything would
    // otherwise filter every listing out and look like an empty database.
    type: isListingKind(sp.get('type')) ? sp.get('type') as ListingKind : DEFAULT_FILTERS.type,
  }
}

function isListingKind(v: string | null): v is ListingKind {
  return !!v && Object.prototype.hasOwnProperty.call(TYPE_CONFIG, v)
}

// ─── VIEW MODES ──────────────────────────────────────────────────────────────
/**
 * The list, the list beside the map, the map.
 *
 * `split` is the desktop default and the only one that answers both questions
 * a renter holds at once — what is available, and where it is. Phones get List
 * and Map only: a 50/50 split of a 390px screen is two useless panes, so the
 * split segment is hidden there rather than removed from this list.
 */
type ViewMode = 'list' | 'split' | 'map'

const VIEW_MODES: { id: ViewMode; label: string; glyph: string }[] = [
  { id: 'list',  label: 'List',  glyph: '▤' },
  { id: 'split', label: 'Split', glyph: '◫' },
  { id: 'map',   label: 'Map',   glyph: '◉' },
]

// ─── LISTING TYPE CONFIG ─────────────────────────────────────────────────────
// One badge, and only when the listing is not an ordinary rental: "For Rent"
// on nine cards out of ten is noise, and the two that are not ordinary are
// exactly the ones a student must not mistake for a year lease.
const TYPE_CONFIG = {
  standard_rental: { label: 'For Rent',       short: null },
  sublease:        { label: 'Sublease',       short: 'Sublease' },
  lease_transfer:  { label: 'Lease Transfer', short: 'Takeover' },
} as const

function fmtDate(d: string | null | undefined) {
  if (!d) return null
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Phoenix today, ISO — the day boundary every date in this product uses. */
function phoenixToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

/** The street or complex, never the ", Tempe, AZ 85281" tail. */
function whereLine(address: string): string {
  return (address || '').split(',')[0]?.trim() || 'Tempe, AZ'
}

/** "Walk to ASU" under half a mile, otherwise the distance. */
function distanceLabel(mi: number | null | undefined): string | null {
  if (typeof mi !== 'number' || !(mi > 0)) return null
  return mi <= 0.4 ? 'Walk to ASU' : `${mi} mi to ASU`
}

// ─── HOME CARD ───────────────────────────────────────────────────────────────
function HomeCard({ home, onHover, rank, observe, selected = false, today, eager = false }: {
  home: Property
  onHover: (id: string | null) => void
  /** 1-based place in the result list, so being skipped at 2 and at 40 read differently. */
  rank?: number
  observe?: (el: Element | null, slug: string, position: number) => void
  /** True when this listing's pin was the one clicked on the map. */
  selected?: boolean
  today: string
  eager?: boolean
}) {
  const short    = TYPE_CONFIG[home.listing_type]?.short ?? null
  const isSub    = home.listing_type === 'sublease' || home.listing_type === 'lease_transfer'
  const start    = fmtDate(home.available_from)
  const end      = fmtDate(home.lease_end_date)
  // Rented homes only reach this list when the landlord kept them up for a
  // waitlist — label them so nobody inquires expecting a move-in date.
  const isRented = home.listing_status === 'rented'
  const dist     = distanceLabel(home.asu_distance)
  const moveIn   = moveInLabel(home, today)
  const perRoom  = home.rental_mode === 'by_room'
  const share    = shareChip(home)
  const mates    = roommateLine(home)

  // When. A sublease advertises its window, a rented home its waitlist, and
  // everything else the day you can move in. Exactly one of the three.
  const when = isRented
    ? (home.rented_until ? `Waitlist · opens ${fmtDate(home.rented_until)}` : 'Waitlist open')
    : isSub && start
      ? `${start}${end ? ` – ${end}` : ''}`
      : moveIn

  return (
    // A `<Link>`, not an `<a>`: the bare anchor this used to be made every
    // click from the browse grid a full document load — the whole bundle and
    // the root layout again, with no prefetch.
    <Link
      href={`/homes/${home.slug}`}
      prefetch
      className={`hc2-card${isRented ? ' hc2-rented' : ''}${selected ? ' hc2-selected' : ''}`}
      data-slug={home.slug}
      // An impression is recorded when this card is genuinely on screen, and
      // the click beside it is what turns the pair into a click-through rate.
      ref={el => { observe?.(el, home.slug, rank ?? 0) }}
      onMouseEnter={() => onHover(home.slug)}
      onMouseLeave={() => onHover(null)}
      onClick={() => trackListingEvent(
        { property_slug: home.slug, event_type: 'card_click', surface: 'search', position: rank },
        { dedupe: false },
      )}
    >
      <div className="hc2-media">
        {needsPlaceholder(home.images)
          ? <PhotoPlaceholder slug={home.slug} name={home.name} variant="card" />
          /* eslint-disable-next-line @next/next/no-img-element */
          : <img src={home.images[0]} alt={home.name} className="hc2-img" loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} />
        }
        <SaveButton slug={home.slug} />
        {/* At most one tag, top-left. Featured outranks the type because it is
            the rarer claim; both at once was two badges stacked on a photo. */}
        {home.is_featured
          ? <span className="hc2-tag hc2-tag--feat">Featured</span>
          : short ? <span className="hc2-tag">{short}</span> : null}
        {isRented && <span className="hc2-tag hc2-tag--rented">Rented</span>}
      </div>

      <div className="hc2-body">
        {/* 1. How much. The decision starts here, so it is the only thing on
               the card set at this size. */}
        <div className="hc2-row">
          <span className="hc2-price">
            ${home.price.toLocaleString()}<span className="hc2-per">/mo{perRoom ? ' · room' : ''}</span>
          </span>
          {dist && <span className="hc2-dist">{dist}</span>}
        </div>
        {/* 2. How much of it. The share leads, because "$650" over "4 bd"
               reads as a four-bedroom house for $650 and the listing is one
               bedroom of one. `shareChip` prints nothing when the place is
               going whole, which is when "4 bd" is already the truth. */}
        <div className="hc2-facts">
          {[
            share ?? (home.beds > 0 ? `${home.beds} bd` : null),
            home.baths > 0 ? `${home.baths} ba` : null,
            home.sqft ? `${home.sqft} sqft` : null,
          ].filter(Boolean).join(' · ')}
        </div>
        {mates && <div className="hc2-facts">{mates}</div>}
        {/* 3. Which place, and where. */}
        <div className="hc2-name">{home.name}</div>
        <div className="hc2-where">{whereLine(home.address)}</div>
        {/* 4. When. */}
        {when && <div className={`hc2-when${isRented ? ' hc2-when--rented' : ''}`}>{when}</div>}
      </div>
    </Link>
  )
}

// ─── MAIN PAGE ───────────────────────────────────────────────────────────────
function HomesPageInner({ initialProperties }: { initialProperties?: Property[] }) {
  const ph = useAnalytics()
  const initialFilters = useInitialFilters()
  const hasInitial = !!(initialProperties && initialProperties.length > 0)
  const [properties, setProperties] = useState<Property[]>(initialProperties ?? [])
  const [loading, setLoading] = useState(!hasInitial)
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [sortBy, setSortBy] = useState<'price' | 'score' | 'distance'>('price')
  const today = useMemo(() => phoenixToday(), [])
  const activeFilterCount =
    (filters.maxPrice < MAX_PRICE ? 1 : 0) +
    (filters.minBeds > 1 ? 1 : 0) +
    (filters.maxDistance < MAX_DISTANCE ? 1 : 0) +
    (filters.type !== 'all' ? 1 : 0)
  const [view, setView] = useState<ViewMode>('split')
  const [filtersOpen, setFiltersOpen] = useState(false)
  /** The listing whose pin was last clicked, so the list can follow the map. */
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Phones open with the list, not the map: the map costs the whole first
  // screen and a student came here to see homes. Because <BrowseMap> is gated
  // on the view, this also keeps MapLibre off the phone bundle entirely until
  // they ask for it. Set after mount so the server HTML still hydrates
  // cleanly, and only forced once — flipping to the map and then resizing the
  // window should not throw someone back to the list.
  const forcedPhoneView = useRef(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)')
    const sync = () => {
      if (mq.matches && !forcedPhoneView.current) {
        forcedPhoneView.current = true
        setView('list')
      }
    }
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // The filter sheet is modal on a phone; the page behind it must not scroll.
  useEffect(() => {
    if (!filtersOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFiltersOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKey)
    }
  }, [filtersOpen])

  // A pin click selects its listing; the list scrolls that card into view and
  // rings it. This is the half of the two-pane behaviour that runs map → list;
  // hover already runs list → map.
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!selectedId) return
    const card = listRef.current?.querySelector<HTMLElement>(`[data-slug="${CSS.escape(selectedId)}"]`)
    card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [selectedId])
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // Server-rendered into the initial HTML; only client-fetch as a fallback.
    if (!hasInitial) {
      getProperties().then(data => { setProperties(data); setLoading(false) })
    }
  }, [hasInitial])

  const filtered = useMemo(() => {
    return properties
      .filter(h => {
        // The top of each slider means "Any", not a ceiling. It used to mean
        // the number: a $2,400 four-bedroom and anything over five miles were
        // filtered out of the *default* view, so a browse page that promised
        // every home quietly answered with a subset of it.
        if (filters.maxPrice < MAX_PRICE && h.price > filters.maxPrice) return false
        if (h.beds < filters.minBeds) return false
        if (filters.maxDistance < MAX_DISTANCE && h.asu_distance > filters.maxDistance) return false
        if (filters.type !== 'all' && h.listing_type !== filters.type) return false
        if (filters.search) {
          const q = filters.search.toLowerCase()
          if (!h.name.toLowerCase().includes(q) && !h.address.toLowerCase().includes(q)) return false
        }
        return true
      })
      .sort((a, b) => {
        // Rented (waitlist) listings always sort below anything move-in ready.
        const rentedDiff = Number(a.listing_status === 'rented') - Number(b.listing_status === 'rented')
        if (rentedDiff !== 0) return rentedDiff
        // Featured homes lead their sort order rather than sitting in a
        // section of their own — one list scans in one pass.
        const featDiff = Number(b.is_featured) - Number(a.is_featured)
        if (featDiff !== 0) return featDiff
        if (sortBy === 'price') return a.price - b.price
        if (sortBy === 'score') return b.asu_score - a.asu_score
        if (sortBy === 'distance') return a.asu_distance - b.asu_distance
        return 0
      })
  }, [properties, filters, sortBy])

  // Impressions: one observer for the whole result list, re-armed whenever the
  // list changes, because filtering to four homes means four different cards
  // are now the ones being seen.
  const tracker = useRef<ReturnType<typeof createImpressionTracker> | null>(null)
  if (tracker.current === null && typeof window !== 'undefined') {
    tracker.current = createImpressionTracker('search')
  }
  useEffect(() => () => { tracker.current?.disconnect(); tracker.current = null }, [])
  const observe = tracker.current?.observe

  // Rank is the card's place in the list exactly as rendered — the list is one
  // flat sorted run now, so the index is the rank.
  const rankBySlug = useMemo(
    () => new Map(filtered.map((h, i) => [h.slug, i + 1])),
    [filtered],
  )

  const resultLabel = loading ? 'Loading…' : `${filtered.length} home${filtered.length !== 1 ? 's' : ''}`
  const sortLabel = sortBy === 'price' ? 'Price: low to high' : sortBy === 'score' ? 'Best ASU fit' : 'Closest to ASU'

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: var(--hh-font-ui); background: var(--hh-bg); }

        /* ── LAYOUT ── */
        .homes-page { display: flex; flex-direction: column; height: calc(100vh - 94px); overflow: hidden; }
        .homes-toolbar {
          background: var(--hh-bg);
          border-bottom: 1px solid var(--hh-border-faint);
          padding: 10px 20px;
          display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
          flex-shrink: 0; z-index: 10;
        }

        /* ── SEARCH ── */
        .search-box {
          display: flex; align-items: center; gap: 8px;
          background: #fff; border: 1.5px solid var(--hh-border-faint);
          border-radius: 100px; padding: 0 14px; height: 38px;
          min-width: 200px; flex: 1; max-width: 300px;
          transition: border-color 0.15s;
        }
        .search-box:focus-within { border-color: var(--hh-primary); }
        .search-box input { border: none; background: none; outline: none; font-size: 13px; color: var(--hh-text); font-family: var(--hh-font-ui); width: 100%; min-width: 0; }
        .search-box input::placeholder { color: var(--hh-text-placeholder); }
        .search-box input::-webkit-search-cancel-button { -webkit-appearance: none; }

        /* ── FILTER PILLS (desktop) ── */
        .filter-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .filter-pill {
          display: flex; align-items: center; gap: 6px;
          background: #fff; border: 1.5px solid var(--hh-border-faint);
          border-radius: 100px; padding: 0 14px; height: 38px;
          font-size: 13px; color: var(--hh-text);
          cursor: pointer; white-space: nowrap;
          font-family: var(--hh-font-ui); transition: border-color 0.15s, background 0.15s;
        }
        .filter-pill:hover { border-color: var(--hh-primary); }
        .filter-pill.active { border-color: var(--hh-primary); background: rgba(140,29,64,0.06); color: var(--hh-primary); }
        .filter-pill select { border: none; background: none; outline: none; font-size: 13px; color: inherit; font-family: var(--hh-font-ui); cursor: pointer; }
        .filter-pill label { font-size: 11px; color: var(--hh-text-muted); font-weight: 500; }
        .filter-pill input[type=range] { width: 86px; accent-color: var(--hh-primary); cursor: pointer; }

        .toolbar-right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
        .sort-select {
          border: 1.5px solid var(--hh-border-faint); border-radius: 100px;
          padding: 0 14px; height: 38px; font-size: 13px;
          color: var(--hh-text); font-family: var(--hh-font-ui);
          background: #fff; outline: none; cursor: pointer;
          transition: border-color 0.15s;
        }
        .sort-select:focus { border-color: var(--hh-primary); }

        /* ── VIEW SWITCH (List · Split · Map) ──
           A segmented control, not three buttons: the current view is held
           down, so the control says where you are rather than what will
           happen. Maroon is structure here and the selected segment wears it;
           gold stays with the page's one call to action. */
        .view-switch {
          display: inline-flex; align-items: center;
          background: #fff; border: 1.5px solid var(--hh-border-faint);
          border-radius: 100px; padding: 2px; height: 38px;
          flex-shrink: 0;
        }
        .view-opt {
          display: inline-flex; align-items: center; gap: 5px;
          height: 30px; padding: 0 13px; border: none; border-radius: 100px;
          background: none; cursor: pointer; white-space: nowrap;
          font-family: var(--hh-font-ui); font-size: 12.5px; font-weight: 500;
          color: var(--hh-text-muted); letter-spacing: -0.01em;
          transition: background 0.15s, color 0.15s;
        }
        .view-opt:hover { color: var(--hh-text); }
        .view-opt.is-on { background: var(--hh-primary); color: #fff; font-weight: 600; }
        .view-opt-glyph { font-size: 11px; line-height: 1; opacity: 0.85; }
        .result-count { font-size: 13px; color: var(--hh-text-muted); white-space: nowrap; }

        /* ── BODY ── */
        .homes-body { display: flex; flex: 1; overflow: hidden; }

        /* ── LIST ── */
        .homes-list { width: 50%; flex-shrink: 0; overflow-y: auto; padding: 16px 20px 40px; background: var(--hh-bg); }
        .homes-list.full { width: 100%; }
        /* Map-only hides the list rather than unmounting it: the impression
           observers and the scroll position both survive the round trip, so
           switching back does not re-count every card as newly seen. */
        .homes-list.hidden { display: none; }

        /* The one line above the results: how many, and how they are ordered.
           It scrolls away with the list — it is a caption, not a control. */
        .list-caption {
          display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
          padding: 0 2px 12px; font-size: 12.5px; color: var(--hh-text-muted);
        }
        .list-caption strong { color: var(--hh-text); font-weight: 600; font-size: 13.5px; }

        /* ── GRID ── */
        .homes-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .homes-list.full .homes-grid { grid-template-columns: repeat(auto-fill, minmax(258px, 1fr)); }

        /* ── CARD ── */
        .hc2-card {
          display: block; text-decoration: none; color: inherit;
          background: #fff; border-radius: 14px; overflow: hidden;
          cursor: pointer; border: 1px solid var(--hh-border-faint);
          transition: transform 0.2s cubic-bezier(0.25,0.46,0.45,0.94), box-shadow 0.2s, border-color 0.2s;
          box-shadow: 0 1px 3px rgba(31,21,23,0.05);
        }
        .hc2-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 14px 36px rgba(31,21,23,0.11), 0 3px 10px rgba(31,21,23,0.05);
          border-color: var(--hh-border);
        }
        /* The card whose pin was clicked on the map. A ring rather than a
           lift: the card has just been scrolled to, and moving it at the same
           moment reads as a glitch. */
        .hc2-selected {
          border-color: var(--hh-primary);
          box-shadow: 0 0 0 3px rgba(140,29,64,0.16), 0 10px 30px rgba(31,21,23,0.1);
        }

        /* ── IMAGE ── */
        .hc2-media { position: relative; aspect-ratio: 4 / 3; overflow: hidden; background: var(--hh-bg-alt); }
        .hc2-img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.5s cubic-bezier(0.25,0.46,0.45,0.94); }
        .hc2-card:hover .hc2-img { transform: scale(1.05); }
        /* Rented listings stay browsable for waitlist interest, de-emphasised */
        .hc2-rented .hc2-img { filter: grayscale(0.35); }
        .hc2-rented:hover .hc2-img { filter: grayscale(0); }

        /* ── THE ONE TAG ── */
        .hc2-tag {
          position: absolute; top: 9px; left: 9px; z-index: 2;
          font-size: 9.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase;
          padding: 4px 9px; border-radius: 100px; backdrop-filter: blur(8px);
          background: rgba(255,247,242,0.95); color: var(--hh-primary);
          border: 1px solid rgba(140,29,64,0.22);
        }
        /* Maroon fill, matching the home page so the two surfaces say the same
           word in the same colour. Never honey: gold belongs to the one call
           to action on a page, not to a label repeated down a grid. */
        .hc2-tag--feat { background: rgba(108,0,42,0.92); color: #fff; border-color: transparent; }
        .hc2-tag--rented { top: auto; bottom: 9px; left: 9px; background: rgba(31,21,23,0.82); color: #fff; border-color: transparent; }

        /* ── CARD BODY ── */
        .hc2-body { padding: 10px 12px 12px; }
        .hc2-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
        .hc2-price { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; color: var(--hh-text); line-height: 1.15; white-space: nowrap; }
        .hc2-per { font-size: 11.5px; font-weight: 500; color: var(--hh-text-muted); }
        /* Distance is the second-most-asked question near a campus, so it sits
           on the price line rather than in the facts run-on. */
        .hc2-dist { font-size: 11.5px; font-weight: 600; color: var(--hh-primary); white-space: nowrap; flex-shrink: 0; }
        .hc2-facts { margin-top: 3px; font-size: 12.5px; font-weight: 500; color: var(--hh-text-2); }
        .hc2-name { margin-top: 5px; font-size: 13px; font-weight: 500; color: var(--hh-text); letter-spacing: -0.01em;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hc2-where { font-size: 12px; color: var(--hh-text-muted);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hc2-when { margin-top: 7px; display: inline-block; font-size: 11px; font-weight: 600;
          color: #0f6b43; background: rgba(16,185,129,0.09); border: 1px solid rgba(16,185,129,0.22);
          padding: 2px 8px; border-radius: 100px; }
        .hc2-when--rented { color: var(--hh-text-2); background: var(--hh-bg-alt); border-color: var(--hh-border-faint); }

        /* ── MAP ── */
        /* The isolation here is load-bearing, not tidiness: see the note in BrowseMap.
           Leaflet's panes and controls (200–1000) are only contained if the
           element holding the map is a stacking context. */
        .homes-map { width: 50%; flex-shrink: 0; position: sticky; top: 0; height: 100%;
          isolation: isolate; z-index: 0; background: var(--hh-bg-alt); }
        .homes-map.full { width: 100%; }

        /* ── EMPTY STATE ── */
        .empty-state { text-align: center; padding: 56px 20px; }
        .empty-title { font-family: var(--hh-font-display); font-size: 24px; font-weight: 380; color: var(--hh-text); margin-bottom: 8px; }
        .empty-sub { font-size: 13.5px; color: var(--hh-text-muted); margin-bottom: 18px; line-height: 1.6; }
        .reset-btn {
          background: var(--hh-primary); color: #fff; border: none;
          padding: 12px 24px; border-radius: 100px; font-size: 14px;
          font-weight: 600; cursor: pointer; font-family: var(--hh-font-ui);
          letter-spacing: -0.01em; transition: opacity 0.15s;
        }
        .reset-btn:hover { opacity: 0.85; }

        @keyframes shimmer { 0% { background-position: 100% 0 } 100% { background-position: -100% 0 } }
        .skel-card { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 14px; overflow: hidden; }
        .skel-media { aspect-ratio: 4 / 3; background: linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%); background-size: 200% 100%; animation: shimmer 1.4s infinite; }
        .skel-line { height: 12px; border-radius: 4px; background: var(--hh-bg-alt); margin-top: 8px; }

        /* Phone-only controls stay out of the desktop DOM flow entirely. */
        .filters-toggle, .map-fab, .sheet-backdrop, .filter-sheet { display: none; }

        /* ── PHONE ───────────────────────────────────────────────────────
           One toolbar, then homes. Everything that was a row of its own —
           four pills, a sort select, a view switch — is either in the sheet
           or on the floating map pill. */
        @media (max-width: 900px) {
          .homes-page { height: auto; overflow: visible; }
          .homes-body { flex-direction: column; }
          .homes-list, .homes-list.full { width: 100%; padding: 12px 12px 90px; }
          .homes-grid, .homes-list.full .homes-grid { grid-template-columns: 1fr; gap: 14px; }
          /* A 16:10 photo, so roughly two and a half cards fill a phone
             screen: enough to compare, not so many that each is a thumbnail. */
          .hc2-media { aspect-ratio: 16 / 10; }
          .hc2-price { font-size: 19px; }
          .hc2-facts { font-size: 13px; }
          .hc2-name { font-size: 13.5px; }
          .homes-map { width: 100%; height: 300px; position: relative; isolation: isolate; z-index: 0; }

          /* Sticky, because scrolling 40 listings and then wanting a filter
             should not mean scrolling 40 listings back. */
          .homes-toolbar {
            position: sticky; top: 58px; z-index: 20;
            padding: 8px 12px;
            display: flex; flex-wrap: nowrap; gap: 8px;
            box-shadow: 0 1px 10px rgba(31,21,23,0.05);
          }
          .search-box { max-width: none; min-width: 0; height: 40px; flex: 1; }
          /* 16px or iOS Safari zooms the whole page on focus. */
          .search-box input, .filter-pill select, .sort-select { font-size: 16px; }

          .filters-toggle {
            display: inline-flex; align-items: center; justify-content: center; gap: 6px;
            height: 40px; padding: 0 14px; border-radius: 100px;
            background: #fff; border: 1.5px solid var(--hh-border-faint);
            font-family: var(--hh-font-ui); font-size: 13.5px; font-weight: 600;
            color: var(--hh-text); cursor: pointer; white-space: nowrap; flex-shrink: 0;
            -webkit-tap-highlight-color: transparent;
          }
          .filters-toggle.active { border-color: var(--hh-primary); color: var(--hh-primary); background: rgba(140,29,64,0.06); }
          .filters-count {
            display: inline-flex; align-items: center; justify-content: center;
            min-width: 17px; height: 17px; padding: 0 5px; border-radius: 100px;
            background: var(--hh-primary); color: #fff; font-size: 10.5px; font-weight: 700;
          }

          /* The desktop pill rail and the segmented switch are not on a phone
             at all — the sheet and the map pill replace them. */
          .filter-group, .toolbar-right { display: none; }
          /* Belt and braces: the whole switch is hidden above, and the split
             segment is hidden in its own right, so no future phone layout can
             reintroduce two useless 195px panes. */
          .view-opt--split { display: none; }

          /* ── MAP PILL ──
             Floating, centred, above the list: the map is a mode you ask for.
             Ink fill rather than gold — gold is the site's action colour and
             this is a view toggle, not the page's call to action. */
          .map-fab {
            position: fixed; left: 50%; transform: translateX(-50%);
            bottom: calc(18px + env(safe-area-inset-bottom, 0px));
            z-index: 150;
            display: inline-flex; align-items: center; gap: 7px;
            height: 44px; padding: 0 20px; border-radius: 100px; border: none;
            background: var(--hh-ink-900); color: #fff;
            font-family: var(--hh-font-ui); font-size: 14px; font-weight: 600; letter-spacing: -0.01em;
            box-shadow: 0 8px 24px rgba(31,21,23,0.28); cursor: pointer;
            -webkit-tap-highlight-color: transparent;
          }
          .map-fab:active { transform: translateX(-50%) scale(0.97); }

          /* Map-only on a phone is the whole screen under the toolbar, which
             is the only size at which a map is worth opening there. */
          .homes-map.full { height: calc(100vh - 160px); min-height: 440px; }

          /* ── FILTER SHEET ── */
          .sheet-backdrop {
            display: block; position: fixed; inset: 0; z-index: 240;
            background: rgba(31,21,23,0.5); backdrop-filter: blur(3px);
            animation: fadeIn 0.18s ease; border: none;
          }
          @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
          .filter-sheet {
            display: block; position: fixed; left: 0; right: 0; bottom: 0; z-index: 241;
            background: var(--hh-bg); border-radius: 20px 20px 0 0;
            padding: 10px 16px calc(16px + env(safe-area-inset-bottom, 0px));
            box-shadow: 0 -10px 40px rgba(31,21,23,0.18);
            animation: sheetUp 0.26s cubic-bezier(0.32,0.72,0,1);
            max-height: 86vh; overflow-y: auto;
            font-family: var(--hh-font-ui);
          }
          @keyframes sheetUp { from { transform: translateY(100%) } to { transform: translateY(0) } }
          .sheet-handle { width: 38px; height: 4px; background: var(--hh-border); border-radius: 10px; margin: 0 auto 14px; }
          .sheet-row { padding: 14px 0; border-bottom: 1px solid var(--hh-border-faint); }
          .sheet-row:last-of-type { border-bottom: none; }
          .sheet-label {
            display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
            font-size: 13px; font-weight: 600; color: var(--hh-text); margin-bottom: 10px;
          }
          .sheet-value { font-size: 13px; font-weight: 700; color: var(--hh-primary); }
          .sheet-range { width: 100%; accent-color: var(--hh-primary); height: 28px; }
          /* Segmented choices rather than a <select>: three taps of context
             beats a native wheel that hides the other options. */
          .seg { display: flex; gap: 7px; flex-wrap: wrap; }
          .seg-opt {
            flex: 1 0 auto; min-width: 64px; min-height: 40px; padding: 0 12px;
            border-radius: 10px; border: 1.5px solid var(--hh-border-faint); background: #fff;
            font-family: var(--hh-font-ui); font-size: 13.5px; font-weight: 500; color: var(--hh-text-2);
            cursor: pointer; -webkit-tap-highlight-color: transparent;
          }
          .seg-opt.is-on { border-color: var(--hh-primary); background: rgba(140,29,64,0.07); color: var(--hh-primary); font-weight: 700; }
          .sheet-actions { display: flex; align-items: center; gap: 10px; padding-top: 14px; }
          .sheet-clear {
            height: 48px; padding: 0 18px; border-radius: 100px; background: none;
            border: 1.5px solid var(--hh-border); color: var(--hh-text-2);
            font-family: var(--hh-font-ui); font-size: 14.5px; font-weight: 500; cursor: pointer;
          }
          /* The sheet's one action, and the page's: gold fills, ink on top. */
          .sheet-apply {
            flex: 1; height: 48px; border-radius: 100px; border: none;
            background: var(--hh-accent); color: var(--hh-ink-900);
            font-family: var(--hh-font-ui); font-size: 15px; font-weight: 700; letter-spacing: -0.01em;
            cursor: pointer;
          }
          .sheet-apply:active { transform: scale(0.99); }
        }
      `}</style>

      <div className="homes-page">

        {/* TOOLBAR */}
        <div className="homes-toolbar">

          {/* Search */}
          <div className="search-box">
            <span style={{ color: 'var(--hh-text-muted)', fontSize: '14px', flexShrink: 0 }} aria-hidden="true">🔍</span>
            <input
              type="search"
              placeholder="Complex, street or area"
              aria-label="Search listings by name or address"
              value={filters.search}
              onChange={e => {
                const q = e.target.value
                setFilters(f => ({ ...f, search: q }))
                if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
                searchDebounceRef.current = setTimeout(() => {
                  if (q.trim()) ph?.capture('homes_searched', { query: q.trim(), results_count: filtered.length })
                }, 1500)
              }}
            />
          </div>

          {/* Phone-only: one button that opens the sheet, rather than five
              rows of controls above the first photograph. */}
          <button
            className={`filters-toggle${activeFilterCount > 0 ? ' active' : ''}`}
            onClick={() => setFiltersOpen(true)}
            aria-expanded={filtersOpen}
            aria-haspopup="dialog"
          >
            <span>Filters</span>
            {activeFilterCount > 0 && <span className="filters-count">{activeFilterCount}</span>}
          </button>

          {/* Desktop pill rail */}
          <div className="filter-group">

            {/* Max price */}
            <div className={`filter-pill ${filters.maxPrice < MAX_PRICE ? 'active' : ''}`}>
              <label htmlFor="f-price">Max $</label>
              <input
                id="f-price"
                type="range"
                min={500} max={MAX_PRICE} step={50}
                value={filters.maxPrice}
                onChange={e => setFilters(f => ({ ...f, maxPrice: Number(e.target.value) }))}
                onMouseUp={e => ph?.capture('homes_filter_changed', { filter: 'max_price', value: Number((e.target as HTMLInputElement).value) })}
                onTouchEnd={e => ph?.capture('homes_filter_changed', { filter: 'max_price', value: Number((e.target as HTMLInputElement).value) })}
              />
              <span style={{ fontSize: '12px', fontWeight: 600, minWidth: '46px' }}>
                {filters.maxPrice >= MAX_PRICE ? 'Any' : `$${filters.maxPrice}`}
              </span>
            </div>

            {/* Min beds */}
            <div className={`filter-pill ${filters.minBeds > 1 ? 'active' : ''}`}>
              <label htmlFor="f-beds">Beds</label>
              <select
                id="f-beds"
                value={filters.minBeds}
                onChange={e => {
                  const v = Number(e.target.value)
                  setFilters(f => ({ ...f, minBeds: v }))
                  ph?.capture('homes_filter_changed', { filter: 'min_beds', value: v })
                }}
              >
                <option value={1}>Any</option>
                <option value={2}>2+</option>
                <option value={3}>3+</option>
                <option value={4}>4+</option>
              </select>
            </div>

            {/* Listing type */}
            <div className={`filter-pill ${filters.type !== 'all' ? 'active' : ''}`}>
              <label htmlFor="f-type">Type</label>
              <select
                id="f-type"
                value={filters.type}
                onChange={e => {
                  const v = e.target.value as Filters['type']
                  setFilters(f => ({ ...f, type: v }))
                  ph?.capture('homes_filter_changed', { filter: 'listing_type', value: v })
                }}
              >
                <option value="all">All</option>
                <option value="standard_rental">For rent</option>
                <option value="sublease">Sublease</option>
                <option value="lease_transfer">Lease transfer</option>
              </select>
            </div>

            {/* Distance */}
            <div className={`filter-pill ${filters.maxDistance < MAX_DISTANCE ? 'active' : ''}`}>
              <label htmlFor="f-dist">To ASU</label>
              <input
                id="f-dist"
                type="range"
                min={0.2} max={MAX_DISTANCE} step={0.1}
                value={filters.maxDistance}
                onChange={e => setFilters(f => ({ ...f, maxDistance: Number(e.target.value) }))}
                onMouseUp={e => ph?.capture('homes_filter_changed', { filter: 'max_distance_mi', value: Number((e.target as HTMLInputElement).value) })}
                onTouchEnd={e => ph?.capture('homes_filter_changed', { filter: 'max_distance_mi', value: Number((e.target as HTMLInputElement).value) })}
              />
              <span style={{ fontSize: '12px', fontWeight: 600, minWidth: '38px' }}>
                {filters.maxDistance >= MAX_DISTANCE ? 'Any' : `${filters.maxDistance}mi`}
              </span>
            </div>

            {activeFilterCount > 0 && (
              <button
                className="filter-pill active"
                onClick={() => { setFilters(DEFAULT_FILTERS); ph?.capture('homes_filter_reset') }}
              >
                Reset
              </button>
            )}
          </div>

          <div className="toolbar-right">
            <span className="result-count">{resultLabel}</span>
            <select
              className="sort-select"
              aria-label="Sort results"
              value={sortBy}
              onChange={e => {
                const v = e.target.value as 'price' | 'score' | 'distance'
                setSortBy(v)
                ph?.capture('homes_sorted', { sort_by: v, results_count: filtered.length })
              }}
            >
              <option value="price">Price: low to high</option>
              <option value="score">Best ASU fit</option>
              <option value="distance">Closest to ASU</option>
            </select>
            <div className="view-switch" role="group" aria-label="Result layout">
              {VIEW_MODES.map(mode => (
                <button
                  key={mode.id}
                  type="button"
                  className={`view-opt view-opt--${mode.id}${view === mode.id ? ' is-on' : ''}`}
                  aria-pressed={view === mode.id}
                  onClick={() => {
                    setView(mode.id)
                    ph?.capture('homes_view_changed', { view: mode.id, results_count: filtered.length })
                  }}
                >
                  <span className="view-opt-glyph" aria-hidden="true">{mode.glyph}</span>
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* BODY */}
        <div className="homes-body">

          {/* LIST */}
          <div className={`homes-list${view === 'list' ? ' full' : ''}${view === 'map' ? ' hidden' : ''}`} ref={listRef}>
            {loading ? (
              <div className="homes-grid">
                {[0, 1, 2, 3, 4, 5].map(i => (
                  <div key={i} className="skel-card">
                    <div className="skel-media" />
                    <div style={{ padding: '10px 12px 14px' }}>
                      <div className="skel-line" style={{ width: '45%', height: 18 }} />
                      <div className="skel-line" style={{ width: '62%' }} />
                      <div className="skel-line" style={{ width: '52%' }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="empty-state">
                <div className="empty-title">Nothing matches that yet</div>
                <p className="empty-sub">Widen the price or the distance — or tell us what you need and we will match you when it lists.</p>
                <button className="reset-btn" onClick={() => setFilters(DEFAULT_FILTERS)}>Clear filters</button>
              </div>
            ) : (
              <>
                <div className="list-caption">
                  <span><strong>{filtered.length}</strong> {filtered.length === 1 ? 'home' : 'homes'} near ASU</span>
                  <span>{sortLabel}</span>
                </div>
                <div className="homes-grid">
                  {filtered.map((home, i) => (
                    <HomeCard
                      key={home.slug}
                      home={home}
                      onHover={setHoveredId}
                      rank={rankBySlug.get(home.slug)}
                      observe={observe}
                      selected={home.slug === selectedId}
                      today={today}
                      eager={i < 2}
                    />
                  ))}
                </div>
              </>
            )}
          </div>

          {/* MAP */}
          {view !== 'list' && (
            <div className={`homes-map${view === 'map' ? ' full' : ''}`}>
              <BrowseMap
                homes={filtered}
                hoveredId={hoveredId}
                selectedId={selectedId}
                onSelect={slug => {
                  setSelectedId(slug)
                  ph?.capture('map_pin_opened', { slug })
                }}
              />
            </div>
          )}

        </div>
      </div>

      {/* PHONE: the map as a mode you ask for */}
      <button
        className="map-fab"
        onClick={() => {
          const next: ViewMode = view === 'map' ? 'list' : 'map'
          setView(next)
          ph?.capture('homes_view_changed', { view: next, results_count: filtered.length })
          if (next === 'list') window.scrollTo({ top: 0 })
        }}
      >
        <span aria-hidden="true">{view === 'map' ? '▤' : '◉'}</span>
        {view === 'map' ? 'List' : 'Map'}
      </button>

      {/* PHONE: the filter sheet */}
      {filtersOpen && (
        <>
          <div className="sheet-backdrop" onClick={() => setFiltersOpen(false)} />
          <div className="filter-sheet" role="dialog" aria-modal="true" aria-label="Filter listings">
            <div className="sheet-handle" aria-hidden="true" />

            <div className="sheet-row">
              <div className="sheet-label">
                <span>Max rent</span>
                <span className="sheet-value">
                  {filters.maxPrice >= MAX_PRICE ? 'Any' : `$${filters.maxPrice.toLocaleString()}/mo`}
                </span>
              </div>
              <input
                className="sheet-range"
                type="range"
                min={500} max={MAX_PRICE} step={50}
                value={filters.maxPrice}
                aria-label="Maximum rent"
                onChange={e => setFilters(f => ({ ...f, maxPrice: Number(e.target.value) }))}
                onTouchEnd={e => ph?.capture('homes_filter_changed', { filter: 'max_price', value: Number((e.target as HTMLInputElement).value) })}
              />
            </div>

            <div className="sheet-row">
              <div className="sheet-label">
                <span>Distance to ASU</span>
                <span className="sheet-value">{filters.maxDistance >= MAX_DISTANCE ? 'Any' : `${filters.maxDistance} mi`}</span>
              </div>
              <input
                className="sheet-range"
                type="range"
                min={0.2} max={MAX_DISTANCE} step={0.1}
                value={filters.maxDistance}
                aria-label="Maximum distance to ASU in miles"
                onChange={e => setFilters(f => ({ ...f, maxDistance: Number(e.target.value) }))}
                onTouchEnd={e => ph?.capture('homes_filter_changed', { filter: 'max_distance_mi', value: Number((e.target as HTMLInputElement).value) })}
              />
            </div>

            <div className="sheet-row">
              <div className="sheet-label"><span>Bedrooms</span></div>
              <div className="seg" role="group" aria-label="Minimum bedrooms">
                {[1, 2, 3, 4].map(n => (
                  <button
                    key={n}
                    type="button"
                    className={`seg-opt${filters.minBeds === n ? ' is-on' : ''}`}
                    aria-pressed={filters.minBeds === n}
                    onClick={() => {
                      setFilters(f => ({ ...f, minBeds: n }))
                      ph?.capture('homes_filter_changed', { filter: 'min_beds', value: n })
                    }}
                  >
                    {n === 1 ? 'Any' : `${n}+`}
                  </button>
                ))}
              </div>
            </div>

            <div className="sheet-row">
              <div className="sheet-label"><span>Lease type</span></div>
              <div className="seg" role="group" aria-label="Listing type">
                {([
                  ['all', 'All'],
                  ['standard_rental', 'For rent'],
                  ['sublease', 'Sublease'],
                  ['lease_transfer', 'Takeover'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`seg-opt${filters.type === id ? ' is-on' : ''}`}
                    aria-pressed={filters.type === id}
                    onClick={() => {
                      setFilters(f => ({ ...f, type: id as Filters['type'] }))
                      ph?.capture('homes_filter_changed', { filter: 'listing_type', value: id })
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sheet-row">
              <div className="sheet-label"><span>Sort by</span></div>
              <div className="seg" role="group" aria-label="Sort results">
                {([
                  ['price', 'Price'],
                  ['distance', 'Closest'],
                  ['score', 'Best fit'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`seg-opt${sortBy === id ? ' is-on' : ''}`}
                    aria-pressed={sortBy === id}
                    onClick={() => {
                      setSortBy(id)
                      ph?.capture('homes_sorted', { sort_by: id, results_count: filtered.length })
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sheet-actions">
              <button
                className="sheet-clear"
                onClick={() => { setFilters(DEFAULT_FILTERS); ph?.capture('homes_filter_reset') }}
              >
                Clear
              </button>
              {/* The sheet filters live as you touch it, so this only closes —
                  and says what closing will show, which is the one number a
                  filter sheet exists to move. */}
              <button className="sheet-apply" onClick={() => setFiltersOpen(false)}>
                Show {filtered.length} {filtered.length === 1 ? 'home' : 'homes'}
              </button>
            </div>
          </div>
        </>
      )}
    </>
  )
}

export default function HomesPageClient({ initialProperties }: { initialProperties?: Property[] }) {
  return (
    <Suspense fallback={null}>
      <HomesPageInner initialProperties={initialProperties} />
    </Suspense>
  )
}
