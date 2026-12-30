'use client'

import { hasFixedTerm, termSummary } from '@/lib/leaseTerms'

import '@/styles/brand-tokens.css'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useAnalytics } from '@/lib/analytics'
import { supabase } from '@/lib/supabase'
import { schoolYearLongLabel } from '@/lib/schoolYear'
import { Property } from '@/lib/properties'
import type { PropertyFaq } from '@/lib/faqs'
import type { RecommendedListing } from '@/lib/homeData'
import { acceptsInquiries, acceptsWaitlist } from '@/lib/listingStatus'
import { notFound, useSearchParams } from 'next/navigation'
// Every internal hop on this page goes through `Link`. The bare anchors these
// replace each cost a full document load - new bundle, root layout re-run - to
// move between two pages the router already had.
import Link from 'next/link'
import PhoneInput, { isCompletePhone, toE164 } from '@/components/ui/PhoneInput'
import SaveButton from '@/components/SaveButton'
import ListingContactCard from '@/components/listing/ListingContactCard'
import MessageLandlord from '@/components/listing/MessageLandlord'
import { shareSenderName, type ListingContact } from '@/lib/listingContact'
import { identifyVisitor, getAnonId, getSessionId } from '@/lib/visitorId'
import type { SocialProof } from '@/lib/listingPulse'
import { trackListingEvent } from '@/lib/listingEvents'
import { isMappable } from '@/lib/listingGeo'
import ListingMap from '@/components/listing/ListingMap'
import ImmersiveListing from '@/components/listing/ImmersiveListing'
import PhotoPlaceholder from '@/components/listing/PhotoPlaceholder'
import { needsPlaceholder, photoRequestCopy, PHOTOS_COMING_SOON } from '@/lib/listingPlaceholder'
import { QUICK_ACTION_EVENT } from '@/lib/honeyQuickActions'

/**
 * Which read of the listing the page opens in.
 *
 * **The conventional page is the default.** It is the layout every renter
 * already knows from Zillow, Redfin and Apartments.com — gallery left, inquiry
 * form right — and a reader who lands on an unfamiliar scroll-driven flight
 * spends their first seconds working out the interface instead of the home.
 * The immersive read is an opt-in, and it opens in a **new tab**, so choosing
 * it never costs the reader the page they were on: they close the tab and the
 * listing, their scroll position and anything typed into the form are all
 * still there.
 *
 * There is no stored preference. `?view=immersive` is the only way in, which
 * is what makes the new tab possible and keeps the two reads from disagreeing
 * about which one a shared link opens.
 */
type ListingView = 'immersive' | 'classic'

// Platform-wide amenity icons mapped to common tag keywords
const TAG_ICONS: Record<string, string> = {
  wifi: '⚡', internet: '⚡', 'high-speed': '⚡',
  washer: '🧺', laundry: '🧺', 'in-unit': '🧺',
  ac: '❄️', 'air conditioning': '❄️', heat: '❄️',
  parking: '🚗', garage: '🚗',
  pet: '🐾', pets: '🐾', 'pet friendly': '🐾',
  furnished: '🛋️', furniture: '🛋️',
  pool: '🏊', jacuzzi: '🛁', hottub: '🛁',
  gym: '💪', fitness: '💪',
  yard: '🌿', garden: '🌿', backyard: '🌿',
  dishwasher: '🍽️',
  balcony: '🏠', patio: '🏠',
  study: '📚',
}

function tagIcon(tag: string): string {
  const lower = tag.toLowerCase()
  for (const [key, icon] of Object.entries(TAG_ICONS)) {
    if (lower.includes(key)) return icon
  }
  return '✓'
}

/**
 * Availability, said once and said quietly.
 *
 * This page used to carry five palettes at once — a purple listing type, a
 * blue trust badge, a green room count, an amber "popular", a red scarcity —
 * and a reader cannot tell which of five coloured things is the one that
 * matters. So the conventional read keeps exactly ONE status colour, for
 * scarcity, and spends it only when the shortage is real: one or two rooms.
 * Everything else is ink on cream, and the gold belongs to the CTA alone.
 */
function availabilityConfig(available: number, total: number) {
  if (available === 0) return { text: 'Waitlist only', urgent: false }
  if (available === 1) return { text: 'Last room', urgent: true }
  if (available === 2) return { text: '2 rooms left', urgent: true }
  return { text: `${available} of ${total} rooms open`, urgent: false }
}

/**
 * Dates read the same way everywhere on this page: short month, no weekday,
 * parsed at noon so a date-only string never slips a day across a timezone.
 */
const fmtDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** The unzoomed viewer. Module-level so effects can reset to it freely. */
const ZOOM_OFF = { scale: 1, x: 0, y: 0 }
/** Past 4x a listing photo is pixels, not detail. */
const ZOOM_MAX = 4

export default function PropertyPageClient({
  slug,
  initialProperty,
  initialFaqs,
  initialRecommended,
}: {
  slug: string
  /**
   * The listing, already read on the server. This component used to fetch it
   * itself on mount, so the page showed a shimmer until a Supabase round trip
   * finished *after* this 100KB bundle had downloaded and hydrated. `null`
   * means the server looked and there is no such live listing.
   */
  initialProperty: Property | null
  initialFaqs: PropertyFaq[]
  initialRecommended: RecommendedListing[]
}) {
  // Read in the browser rather than handed down from the server: a page that
  // reads searchParams on the server cannot be prerendered, and these four
  // values are personalisation, not content.
  const sp = useSearchParams()
  const resolvedSearch = {
    name: sp.get('name') ?? undefined,
    msg: sp.get('msg') ?? undefined,
    from: sp.get('from') ?? undefined,
    view: sp.get('view') ?? undefined,
  }

  // ── All hooks unconditionally at the top ─────────────────────────────────
  const [home, setHome] = useState<Property | null | undefined>(initialProperty)
  const [formData, setFormData] = useState({ first_name: '', email: '', phone: '', move_in_date: '' })
  const [loggedInUser, setLoggedInUser] = useState<{ id: string; name: string; email: string; phone: string; avatarUrl: string | null } | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submittedLeadId, setSubmittedLeadId] = useState<string | null>(null)
  const [existingLead, setExistingLead] = useState<{ id: string; status: string } | null | undefined>(undefined)
  const [mobileFormOpen, setMobileFormOpen] = useState(false)
  // Set when the reader opened the form from the "ask for photos" note, so the
  // landlord's email can say what this inquiry is actually asking for — the
  // most answerable request there is, since the reply is one upload.
  const [photoRequested, setPhotoRequested] = useState(false)
  const [showStickyBar, setShowStickyBar] = useState(false)
  const [badgeHover, setBadgeHover] = useState(false)
  // How many people have opened this listing this week. Set from the
  // page-view write's own response, and null until it answers — or when there
  // are too few people for the sentence to help (see describeSocialProof).
  const [socialProof, setSocialProof] = useState<SocialProof | null>(null)
  /**
   * Who owns this listing and pays for it — the one person a renter is told
   * to contact. Resolved server-side from the slug, so nothing on this page
   * can nominate anybody else.
   */
  const [listingContact, setListingContact] = useState<ListingContact | null>(null)
  const recommended = initialRecommended
  const titleRef = useRef<HTMLDivElement>(null)
  const formStartedRef = useRef(false)
  const submittedRef = useRef(false)
  const [roomLightbox, setRoomLightbox] = useState<{ images: string[]; index: number; roomName: string } | null>(null)
  const [comments, setComments] = useState<{ id: string; author_name: string; avatar_url: string | null; content: string; created_at: string }[]>([])
  const [commentText, setCommentText] = useState('')
  const [submittingComment, setSubmittingComment] = useState(false)
  const [commentError, setCommentError] = useState<string | null>(null)
  const [faqs] = useState<PropertyFaq[]>(initialFaqs)
  // A long description gets five lines and a "Read more" rather than the
  // page's whole first screen.
  const [descOpen, setDescOpen] = useState(false)
  // Starts on the default for everyone so the first paint matches the
  // server's; `?view=` is applied in an effect below.
  const [view, setView] = useState<ListingView>('classic')

  const openRoomLightbox = useCallback((images: string[], index: number, roomName: string) => {
    setRoomLightbox({ images, index, roomName })
    trackListingEvent({ property_slug: slug, event_type: 'gallery_open', surface: 'listing' })
  }, [slug])
  const closeRoomLightbox = useCallback(() => setRoomLightbox(null), [])

  // `?view=immersive` is what the new tab opens on. Nothing is remembered:
  // the conventional page is the default on every listing, every visit.
  useEffect(() => {
    const asked = resolvedSearch?.view
    if (asked === 'classic' || asked === 'immersive') setView(asked)
  }, [resolvedSearch?.view])

  // Switches the read *within this tab* — used by the immersive tab's own
  // "conventional page" links, and by the quick actions that need a section
  // only the conventional page has.
  const chooseView = useCallback((next: ListingView) => {
    setView(next)
    // Keep the URL honest without a navigation — a reload, or a link the
    // reader copies, should open the read they are actually looking at.
    try {
      const url = new URL(window.location.href)
      url.searchParams.set('view', next)
      window.history.replaceState(null, '', url.toString())
    } catch { /* ignore */ }
    window.scrollTo({ top: 0 })
  }, [])

  // Started the inquiry form and left without sending it. `pagehide` rather
  // than `beforeunload`: Safari and every mobile browser fire it reliably on
  // a real exit, and the event helper posts with keepalive so the write
  // survives the teardown.
  useEffect(() => {
    const onLeave = () => {
      if (formStartedRef.current && !submittedRef.current) {
        trackListingEvent({ property_slug: slug, event_type: 'form_abandon', surface: 'listing' })
      }
    }
    window.addEventListener('pagehide', onLeave)
    return () => window.removeEventListener('pagehide', onLeave)
  }, [slug])
  const roomLbPrev = useCallback(() => setRoomLightbox(lb => lb ? { ...lb, index: (lb.index - 1 + lb.images.length) % lb.images.length } : lb), [])
  const roomLbNext = useCallback(() => setRoomLightbox(lb => lb ? { ...lb, index: (lb.index + 1) % lb.images.length } : lb), [])

  // ── Zoom ──────────────────────────────────────────────────────────────────
  // A renter looking at a kitchen wants to read the countertop, not admire the
  // composition, so the viewer magnifies in place: `scale` with a pan offset,
  // on one transform. Zoom always returns to 1 when the photo changes — a
  // leftover magnification would open the next photo on a corner of it.
  const [zoom, setZoom] = useState(ZOOM_OFF)
  const zoomBoxRef = useRef<HTMLDivElement>(null)
  const panRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null)

  /** Keep the image overlapping its frame: panning must not lose it off-screen. */
  const clampPan = useCallback((scale: number, x: number, y: number) => {
    const box = zoomBoxRef.current?.getBoundingClientRect()
    if (!box || scale <= 1) return { scale, x: 0, y: 0 }
    const mx = (box.width * (scale - 1)) / 2
    const my = (box.height * (scale - 1)) / 2
    return {
      scale,
      x: Math.max(-mx, Math.min(mx, x)),
      y: Math.max(-my, Math.min(my, y)),
    }
  }, [])

  /**
   * Zoom about a point, so the pixel under the cursor stays under it. With
   * `transform: translate(x,y) scale(s)` and a centred origin, a point `p`
   * measured from the centre lands at `x + s·p`; holding it still gives
   * `x = p·(1 − s)`.
   */
  const zoomAbout = useCallback((scale: number, clientX: number, clientY: number) => {
    const box = zoomBoxRef.current?.getBoundingClientRect()
    const next = Math.max(1, Math.min(ZOOM_MAX, scale))
    if (!box || next <= 1) { setZoom(ZOOM_OFF); return }
    const px = clientX - (box.left + box.width / 2)
    const py = clientY - (box.top + box.height / 2)
    setZoom(clampPan(next, px * (1 - next), py * (1 - next)))
  }, [clampPan])

  // Every photo opens unzoomed, whichever way the reader got to it.
  useEffect(() => { setZoom(ZOOM_OFF) }, [roomLightbox?.index, roomLightbox?.images])

  useEffect(() => {
    if (!roomLightbox) return
    const handler = (e: KeyboardEvent) => {
      // While zoomed the arrows pan rather than skipping to the next photo:
      // stepping away from a detail the reader has just magnified reads as the
      // viewer losing their place.
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir = e.key === 'ArrowLeft' ? -1 : 1
        if (zoom.scale > 1) setZoom(z => clampPan(z.scale, z.x - dir * 60, z.y))
        else if (dir === 1) roomLbNext()
        else roomLbPrev()
      } else if (e.key === '+' || e.key === '=') {
        setZoom(z => clampPan(Math.min(ZOOM_MAX, z.scale + 0.5), z.x, z.y))
      } else if (e.key === '-' || e.key === '_') {
        setZoom(z => clampPan(Math.max(1, z.scale - 0.5), z.x, z.y))
      } else if (e.key === '0') {
        setZoom(ZOOM_OFF)
      } else if (e.key === 'Escape') {
        // One Escape backs out of the magnification, the next closes the
        // viewer — so a reader deep in a photo is never thrown out of both.
        if (zoom.scale > 1) setZoom(ZOOM_OFF)
        else closeRoomLightbox()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [roomLightbox, roomLbPrev, roomLbNext, closeRoomLightbox, zoom.scale, clampPan])

  const ph = useAnalytics()

  const guestName   = resolvedSearch?.name || ''
  const customMsg   = resolvedSearch?.msg  || ''
  // A personalised share can say who sent it. When it does not, the sender is
  // the listing's own owner — never a name baked into this file, which is how
  // one landlord's first name ended up on another landlord's home.
  const fromName    = listingContact
    ? shareSenderName(listingContact, resolvedSearch?.from)
    : (resolvedSearch?.from || 'HomeHive')
  /** The share named nobody, so the listing's own owner is signing it. */
  const senderIsOwner = !resolvedSearch?.from && listingContact?.source === 'owner'
  const isPersonalized = !!guestName

  // The listing and its FAQ arrive as props, read on the server alongside the
  // page. `setHome` survives for the inquiry flow, which updates the room
  // availability in place after a submission.
  useEffect(() => { setHome(initialProperty) }, [initialProperty])

  // Asked by slug, not by owner id: the server does the join, so the page
  // cannot name a landlord this listing does not belong to.
  useEffect(() => {
    fetch(`/api/listings/${slug}/contact`)
      .then(r => r.ok ? r.json() : null)
      .then((data: ListingContact | null) => { if (data) setListingContact(data) })
      .catch(() => {})
  }, [slug])

  useEffect(() => {
    fetch(`/api/comments?property=${slug}`)
      .then(r => r.ok ? r.json() : [])
      .then(data => setComments(data))
      .catch(() => {})
  }, [slug])

  const submitComment = async () => {
    if (!commentText.trim()) return
    setSubmittingComment(true)
    setCommentError(null)
    try {
      const res = await fetch('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_slug: slug, content: commentText.trim() }),
      })
      const data = await res.json()
      if (!res.ok) { setCommentError(data.error || 'Failed to post comment'); return }
      setComments(prev => [data, ...prev])
      setCommentText('')
    } catch { setCommentError('Failed to post comment') }
    finally { setSubmittingComment(false) }
  }

  useEffect(() => {
    if (!home) return
    ph?.capture('property_viewed', {
      property_slug: slug,
      property_name: home.name,
      property_price: home.price,
      beds: home.beds,
      baths: home.baths,
      available_rooms: home.available,
      is_personalized: isPersonalized,
    })

    // Meta Pixel — ViewContent
    if (typeof window !== 'undefined' && (window as any).fbq) {
      ;(window as any).fbq('track', 'ViewContent', {
        content_name: home.name,
        content_ids: [slug],
        content_type: 'product',
        value: home.price,
        currency: 'USD',
      })
    }

    // Property page view attribution tracking
    const utm_source   = localStorage.getItem('utm_source')   || undefined
    const utm_medium   = localStorage.getItem('utm_medium')   || undefined
    const utm_campaign = localStorage.getItem('utm_campaign') || undefined
    const utm_content  = localStorage.getItem('utm_content')  || undefined
    const landing_page = localStorage.getItem('utm_landing_page') || window.location.pathname
    const referrer     = localStorage.getItem('utm_referrer') || document.referrer || undefined
    const device_type  = /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop'

    // Two identities, and the difference matters to the landlord reading the
    // other end of this: `session_id` dies with the tab, so it counts visits;
    // `anonymous_id` is the 1-year cookie the rest of the tracking already
    // keeps, so it counts people. The overview leads on unique visitors, which
    // only means anything with the second one attached.
    const session_id   = getSessionId()
    const anonymous_id = getAnonId()

    fetch('/api/page-views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ property_slug: slug, session_id, anonymous_id, utm_source, utm_medium, utm_campaign, utm_content, landing_page, referrer, device_type }),
    })
      // The response carries how many people have opened this listing this
      // week — counted after this view, so the number includes the reader.
      .then(r => r.json())
      .then(d => { if (d?.proof) setSocialProof(d.proof) })
      .catch(() => {})
  }, [home]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (guestName) {
      setFormData(prev => ({ ...prev, first_name: guestName.trim().split(' ')[0] || '' }))
    }
  }, [guestName])

  // Pre-fill form for logged-in users + check for existing lead
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) { setExistingLead(null); return }
      const userId = session.user.id
      const [profileResult, leadResult] = await Promise.all([
        supabase.from('profiles').select('full_name, phone, avatar_url').eq('id', userId).single(),
        supabase.from('leads').select('id, status').eq('email', session.user.email ?? '').eq('property', slug).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      const profile = profileResult.data
      const fullName = profile?.full_name || session.user.user_metadata?.full_name || ''
      const firstName = fullName.trim().split(/\s+/)[0] || ''
      const phone = profile?.phone || ''
      const avatarUrl = profile?.avatar_url || null
      setLoggedInUser({ id: userId, name: fullName, email: session.user.email || '', phone, avatarUrl })
      setFormData(prev => ({
        ...prev,
        first_name: firstName || prev.first_name,
        email: session.user.email || prev.email,
        phone: phone || prev.phone,
      }))
      setExistingLead(leadResult.data ?? null)
    })
  }, [slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // Show sticky mobile bar once user scrolls past the title
  useEffect(() => {
    const onScroll = () => {
      const titleBottom = titleRef.current?.getBoundingClientRect().bottom ?? 0
      setShowStickyBar(titleBottom < 0)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Track mobile form open (must be before early returns)
  useEffect(() => {
    if (mobileFormOpen && home) {
      ph?.capture('inquiry_form_opened_mobile', { property_slug: slug, property_name: home.name })
    }
  }, [mobileFormOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * The Honey launcher's quick actions, answered by the page they are about.
   *
   * The launcher lives in the root layout and cannot reach into this tree, so
   * it dispatches an intent and this is where the intent becomes behaviour —
   * which has to be decided here anyway, because what "show me the photos"
   * means depends on the read the student is in. Nothing is navigated: every
   * one of these keeps them on the listing they were already reading.
   */
  useEffect(() => {
    const scrollTo = (id: string) => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

    const onAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string; index?: number }>).detail
      const action = detail?.action
      if (!home) return

      if (action === 'photos') {
        // The chat shows the same photos it would open, so a tap there names
        // which one — clamped, because the index crossed a window event.
        const images = home.images.filter(Boolean)
        if (!images.length) return
        const asked = Number(detail?.index ?? 0)
        const index = Number.isInteger(asked) && asked >= 0 && asked < images.length ? asked : 0
        openRoomLightbox(images, index, home.name)
        return
      }

      if (action === 'tour') {
        // The inquiry form *is* the tour request — one lead, one funnel. On a
        // phone in the classic read the form lives in the drawer, so opening
        // it is the only thing scrolling would not achieve.
        if (view === 'immersive') { scrollTo('imm-outro'); return }
        if (window.matchMedia('(max-width: 968px)').matches) { setMobileFormOpen(true); return }
        scrollTo('inquiry')
        return
      }

      if (action === 'pricing') {
        // The pricing table is part of the classic read. Asking for prices
        // from the immersive flight switches to the read that has them rather
        // than scrolling to something that is not on the page.
        if (view === 'immersive') {
          chooseView('classic')
          requestAnimationFrame(() => requestAnimationFrame(() => scrollTo('pricing')))
          return
        }
        scrollTo('pricing')
      }
    }

    window.addEventListener(QUICK_ACTION_EVENT, onAction)
    return () => window.removeEventListener(QUICK_ACTION_EVENT, onAction)
  }, [home, view, chooseView, openRoomLightbox])

  // ── Loading / not-found guards ────────────────────────────────────────────
  if (home === undefined) {
    return (
      <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '40px 24px' }}>
        <style>{`@keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>
        <div style={{ height: '28px', width: '30%', borderRadius: '6px', marginBottom: '20px', background: 'linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%)', backgroundSize: '400% 100%', animation: 'shimmer 1.4s infinite' }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 360px', gap: '28px' }}>
          <div style={{ height: '500px', borderRadius: '16px', background: 'linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%)', backgroundSize: '400% 100%', animation: 'shimmer 1.4s infinite' }} />
          <div style={{ height: '460px', borderRadius: '16px', background: 'linear-gradient(90deg,var(--hh-bg-alt) 25%,var(--hh-bg) 50%,var(--hh-bg-alt) 75%)', backgroundSize: '400% 100%', animation: 'shimmer 1.4s infinite' }} />
        </div>
      </div>
    )
  }

  if (home === null) return notFound()

  // ── Derived values ────────────────────────────────────────────────────────
  const allImages  = home.images.filter(Boolean)
  // The mosaic shows five; the rest live one click away in the viewer.
  const shownPhotos = allImages.slice(0, 5)
  // One decider for every surface on this page, so the hero, the note under it
  // and the immersive stage can never disagree about whether photos exist.
  const noPhotos   = needsPlaceholder(home.images)
  const photoAsk   = photoRequestCopy(listingContact?.firstName ?? null)
  // A rented home has no rooms to offer — override the urgency badge so the page
  // never advertises availability the landlord has switched off.
  const avail      = home.listing_status === 'rented'
    ? { text: 'Currently rented', urgent: false }
    : availabilityConfig(home.available, home.total_rooms)

  // Earliest selectable move-in: the listing's available_from if it's set and in
  // the future, otherwise today. Locks out every date before the home is ready.
  const todayStr   = new Date().toISOString().split('T')[0]
  const minMoveIn  = home.available_from && home.available_from > todayStr ? home.available_from : todayStr
  const availFromLabel = home.available_from ? fmtDate(home.available_from) : null
  const effectivePhone = loggedInUser?.phone || formData.phone.trim()
  // A phone we cannot dial is as good as no phone: demand all ten digits.
  const phoneOk    = isCompletePhone(effectivePhone)
  const canSubmit  = formData.first_name.trim() !== '' && formData.email.trim() !== '' && phoneOk && formData.move_in_date !== '' && formData.move_in_date >= minMoveIn

  // What kind of lease this is reads as a fact, not a warning, so it wears
  // the page's ink like every other fact on the strip.
  const listingTypeLabel = home.listing_type === 'sublease'
    ? 'Sublease'
    : home.listing_type === 'lease_transfer'
      ? 'Lease transfer'
      : 'Whole home'
  // A sublease or transfer window, folded into the fact strip instead of
  // claiming a whole tinted card of its own.
  // The label says which end of the window the date is, because "Sublease
  // Jul 31" next to a "Sublease" type chip reads as a start date to anyone
  // who has not already read the row.
  // Every listing type, not only the transfers: a 12-month standard rental
  // has a term too, and `termSummary` is the one place that decides how a
  // term is worded on any surface (see src/lib/leaseTerms.ts).
  const term = termSummary(home)
  const leaseWindow = term
    ? { label: hasFixedTerm(home.listing_type) ? 'Lease runs' : 'Term', text: term }
    : null
  const missingFields = [
    !formData.first_name.trim() && 'name',
    !formData.email.trim() && 'email',
    !phoneOk && 'phone',
    !formData.move_in_date && 'move-in date',
  ].filter(Boolean)
  const waitlistMode = acceptsWaitlist(home)
  const ctaCopy = canSubmit
    ? waitlistMode
      ? `Join the waitlist as ${formData.first_name.trim().split(' ')[0]} →`
      : `Check availability for ${formData.first_name.trim().split(' ')[0]} →`
    : missingFields.length === 4
      ? waitlistMode ? 'Join the Waitlist →' : 'Check Availability →'
      : `Add your ${missingFields[0]} to continue`

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }))
    if (!formStartedRef.current && home) {
      formStartedRef.current = true
      // A started form that never arrives is the most recoverable loss on the
      // platform: the renter wanted this home enough to type into it. The
      // landlord cannot see who, but they can see how many, which is what
      // turns "my conversion is low" into something with a cause.
      trackListingEvent({ property_slug: slug, event_type: 'form_start', surface: 'listing' })
      ph?.capture('inquiry_form_started', {
        property_slug: slug,
        property_name: home.name,
        property_price: home.price,
        available_rooms: home.available,
        first_field: e.target.name,
      })
    }
  }

  const handleSubmit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    try {
      // Pull attribution from localStorage (set by UtmCapture on any marketing page)
      const attribution = {
        utm_source:   localStorage.getItem('utm_source')        || undefined,
        utm_medium:   localStorage.getItem('utm_medium')        || undefined,
        utm_campaign: localStorage.getItem('utm_campaign')      || undefined,
        utm_content:  localStorage.getItem('utm_content')       || undefined,
        landing_page: localStorage.getItem('utm_landing_page')  || window.location.pathname,
        referrer:     localStorage.getItem('utm_referrer')      || document.referrer || undefined,
        device_type:  /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
        browser:      navigator.userAgent.split(' ').pop() || undefined,
      }

      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // phone is normalised here too: a profile-prefilled number may arrive
        // in any shape, and every lead surface reads it back as E.164.
        body: JSON.stringify({ ...formData, phone: toE164(effectivePhone), property: slug, asked_for_photos: photoRequested, ...attribution }),
      })
      if (res.ok) {
        const data = await res.json()
        // Stitch this email onto all of the visitor's prior anonymous hits.
        if (formData.email) {
          localStorage.setItem('hh_identified_email', formData.email)
          identifyVisitor(formData.email, formData.first_name || null, 'lead_form')
        }
        ph?.capture('inquiry_submitted', {
          property_slug: slug,
          property_name: home?.name,
          move_in_date: formData.move_in_date,
          is_personalized: isPersonalized,
          utm_source: attribution.utm_source,
          utm_campaign: attribution.utm_campaign,
        })

        // Meta Pixel — Lead conversion event
        if (typeof window !== 'undefined' && (window as any).fbq) {
          ;(window as any).fbq('track', 'Lead', {
            content_name: home?.name,
            content_ids: [slug],
            value: home?.price,
            currency: 'USD',
          })
        }

        setSubmittedLeadId(data.leadId ?? null)
        submittedRef.current = true
        setSubmitted(true)
        setMobileFormOpen(false)
        if (loggedInUser && data.leadId) {
          setTimeout(() => { window.location.href = `/pre-screen/${data.leadId}` }, 1800)
        }
      }
    } catch (e) { console.error(e) }
    setSubmitting(false)
  }

  // ── Lead status config ───────────────────────────────────────────────────
  // Six statuses used to mean six colours. The words already say which one
  // this is, so they all wear the same quiet panel.
  const LEAD_STATUS_LABEL: Record<string, { label: string; desc: string }> = {
    new:            { label: 'Pending Review',  desc: 'Your inquiry is in the queue — we\'ll be in touch within a few hours.' },
    contacted:      { label: 'We Reached Out',  desc: 'Check your email or phone — a team member has already been in contact.' },
    engaged:        { label: 'In Conversation', desc: 'You\'re in active conversation with us. Keep an eye on your messages.' },
    qualified:      { label: 'Pre-Qualified',   desc: 'You\'ve been pre-qualified! A team member will schedule your tour soon.' },
    tour_scheduled: { label: 'Tour Scheduled',  desc: 'Your tour is booked — check your email for confirmation details.' },
    closed:         { label: 'Closed',          desc: 'This inquiry has been closed.' },
  }

  // ── Landlord-set availability (see src/lib/listingStatus.ts) ─────────────
  const isRented    = home.listing_status === 'rented'
  const canInquire  = acceptsInquiries(home)
  const isWaitlist  = acceptsWaitlist(home)
  const availAgain  = home.rented_until
    ? new Date(home.rented_until + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : null

  // ── Form JSX (shared between sidebar + mobile drawer) ────────────────────
  const FormContent = () => {
    // Rented but kept public — reframe the form as a waitlist rather than
    // pretending the home is available.
    const RentedBanner = isRented ? (
      <div style={{ background: 'var(--hh-bg-alt)', border: '1px solid var(--hh-border-faint)', borderRadius: '10px', padding: '12px 14px', marginBottom: '12px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--hh-text)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '5px' }}>
          Currently rented
        </div>
        <p style={{ fontSize: '13px', color: 'var(--hh-text-2)', lineHeight: 1.6 }}>
          This home is leased{availAgain ? ` until ${availAgain}` : ''}. Join the waitlist and you&apos;ll be
          first to hear when it opens up — waitlist renters usually get a look before it goes public.
        </p>
      </div>
    ) : null

    // Landlord paused inquiries — the listing stays browsable, the form doesn't.
    if (!canInquire && !isWaitlist) {
      return (
        <div style={{ background: 'var(--hh-bg-alt)', border: '1px solid var(--hh-border-faint)', borderRadius: '10px', padding: '14px 16px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--hh-text)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '5px' }}>
            Not taking inquiries right now
          </div>
          <p style={{ fontSize: '13px', color: 'var(--hh-text-2)', lineHeight: 1.6, marginBottom: '12px' }}>
            This home isn&apos;t accepting new requests at the moment. Browse other verified homes near
            campus — most students find a match the same week.
          </p>
          <Link href="/homes" style={{ display: 'block', textAlign: 'center', padding: '12px', background: 'var(--hh-ink-900)', color: '#fff', borderRadius: '9px', fontSize: '13px', fontWeight: 700, textDecoration: 'none' }}>
            See similar homes →
          </Link>
        </div>
      )
    }

    // Offer banner (shown above form if offer exists)
    const OfferBanner = home.offer_amount ? (
      <div style={{ background: 'linear-gradient(135deg, #4A0F22 0%, var(--hh-hive-800) 100%)', border: '1px solid rgba(255,198,39,0.5)', borderRadius: '12px', padding: '16px 18px', marginBottom: '14px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-30px', right: '-30px', width: '120px', height: '120px', borderRadius: '50%', background: 'radial-gradient(circle,rgba(255,198,39,0.2) 0%,transparent 70%)', pointerEvents: 'none' }} />
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: 'rgba(255,198,39,0.15)', border: '1px solid rgba(255,198,39,0.4)', borderRadius: '20px', padding: '3px 10px', marginBottom: '8px' }}>
          <span style={{ fontSize: '9px', color: 'var(--hh-accent)', fontWeight: 700, letterSpacing: '0.8px', textTransform: 'uppercase' }}>🎁 Limited offer</span>
        </div>
        <div style={{ fontFamily: "var(--hh-font-display)", fontSize: '20px', color: 'var(--hh-accent)', lineHeight: 1.2, marginBottom: '4px' }}>
          ${home.offer_amount.toLocaleString()} lease credit
        </div>
        <div style={{ fontSize: '12px', color: '#C9BDBA', lineHeight: 1.5, marginBottom: home.offer_deadline ? '8px' : '0' }}>
          {home.offer_description || 'Cash credit applied when you sign your lease.'}
        </div>
        {home.offer_deadline && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--hh-accent)', fontWeight: 600 }}>
            <span>⏰</span>
            <span>Sign by {new Date(home.offer_deadline + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} to claim</span>
          </div>
        )}
      </div>
    ) : null

    // Existing lead — show status (skip if closed so they can re-inquire)
    if (existingLead && existingLead.status !== 'closed') {
      const cfg = LEAD_STATUS_LABEL[existingLead.status] ?? LEAD_STATUS_LABEL['new']
      const needsPrescreen = existingLead.status === 'new' || existingLead.status === 'contacted'
      return (
        <>
          {RentedBanner}
      {OfferBanner}
          <div style={{ background: 'var(--hh-bg-alt)', border: '1px solid var(--hh-border-faint)', borderRadius: '10px', padding: '14px 16px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--hh-primary)', flexShrink: 0 }} />
              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--hh-text)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{cfg.label}</span>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--hh-text-2)', lineHeight: 1.6 }}>{cfg.desc}</p>
          </div>
          {needsPrescreen && (
            <Link
              href={`/pre-screen/${existingLead.id}`}
              style={{ display: 'block', width: '100%', padding: '14px', background: 'var(--hh-accent)', color: 'var(--hh-ink-900)', border: 'none', borderRadius: '9px', fontSize: '14px', fontWeight: 800, cursor: 'pointer', fontFamily: "var(--hh-font-ui)", letterSpacing: '0.1px', textAlign: 'center', textDecoration: 'none', boxShadow: '0 4px 18px rgba(255,198,39,0.45)', animation: 'goldPulse 2.8s ease-in-out infinite' }}
            >
              Complete your pre-screen →
            </Link>
          )}
          {!needsPrescreen && (
            <div style={{ textAlign: 'center', fontSize: '12px', color: 'var(--hh-text-muted)', marginTop: '4px' }}>
              Questions? <a href="mailto:hello@homehive.live" style={{ color: 'var(--hh-primary)', fontWeight: 600 }}>Contact us</a>
            </div>
          )}
        </>
      )
    }

    // Post-submit state
    if (submitted) {
      // Only name a person the inquiry actually reaches. An owner without a
      // plan owns the listing but does not read its leads — telling the renter
      // they will "review it shortly" would be a promise nobody is keeping.
      const landlordName = listingContact?.reachesOwner ? listingContact.firstName : null
      return (
        <div style={{ padding: '18px 4px' }}>
          {/* Sent confirmation */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--hh-bg-alt)', border: '1px solid var(--hh-border-faint)', borderRadius: '10px', padding: '12px 14px', marginBottom: '16px' }}>
            <div style={{ width: '30px', height: '30px', borderRadius: '50%', background: 'var(--hh-status-verified)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '15px', flexShrink: 0 }}>✓</div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--hh-text)' }}>
                {landlordName ? `Sent to ${landlordName}!` : 'Interest sent!'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--hh-text-muted)', marginTop: '2px' }}>
                {landlordName ? `${landlordName} will review your inquiry shortly.` : 'The landlord will review your inquiry shortly.'}
              </div>
            </div>
          </div>

          {/* Pre-screen pitch */}
          <div style={{ fontFamily: "var(--hh-font-display)", fontSize: '18px', color: 'var(--hh-text)', lineHeight: 1.3, marginBottom: '8px' }}>
            Let's get to know you better.
          </div>
          <p style={{ fontSize: '13px', color: 'var(--hh-text-2)', lineHeight: 1.65, marginBottom: '14px' }}>
            Your inquiry is in — now take 2 minutes to complete your pre-screen. Tenants who do are reviewed <strong>first</strong> and move to the top of the list.
          </p>

          {/* What's in it */}
          <div style={{ background: 'var(--hh-bg)', border: '1px solid #E6DCD7', borderRadius: '10px', padding: '12px 14px', marginBottom: '16px' }}>
            {[
              'A little about you (30 sec)',
              'Your move-in plan & group size',
              'Budget & lifestyle fit',
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '9px', fontSize: '12px', color: 'var(--hh-text-2)', marginBottom: i < 2 ? '7px' : 0 }}>
                <div style={{ width: '16px', height: '16px', borderRadius: '50%', background: 'var(--hh-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '9px', fontWeight: 700, color: 'var(--hh-text)', flexShrink: 0 }}>✓</div>
                {item}
              </div>
            ))}
          </div>

          {/* CTA */}
          {submittedLeadId && (
            <Link
              href={`/pre-screen/${submittedLeadId}`}
              style={{ display: 'block', padding: '14px', background: 'var(--hh-accent)', color: 'var(--hh-ink-900)', borderRadius: '9px', fontSize: '15px', fontWeight: 800, textDecoration: 'none', textAlign: 'center', boxShadow: '0 4px 18px rgba(255,198,39,0.45)', marginBottom: '10px' }}
            >
              Complete my pre-screen →
            </Link>
          )}

          {loggedInUser && (
            <p style={{ fontSize: '11px', color: '#A8938F', textAlign: 'center', margin: 0 }}>Taking you there automatically…</p>
          )}
          {!loggedInUser && (
            <p style={{ fontSize: '11px', color: '#A8938F', textAlign: 'center', margin: 0 }}>No account needed · Takes 2 minutes · No commitment</p>
          )}
        </div>
      )
    }

    return (
    <>
      {RentedBanner}
      {OfferBanner}

      {/* Price header */}
      <div style={{ marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '2px' }}>
          <span style={{ fontFamily: "var(--hh-font-display)", fontSize: '28px', color: 'var(--hh-text)', letterSpacing: '-0.02em' }}>
            {home.rental_mode === 'by_room' ? `from $${home.price.toLocaleString()}` : `$${home.price.toLocaleString()}`}
          </span>
          <span style={{ fontSize: '13px', color: 'var(--hh-text-muted)' }}>
            {home.rental_mode === 'by_room' ? '/mo per room' : '/mo'}
          </span>
        </div>
        {!home.utilities_included && (
          <div style={{ fontSize: '12px', color: 'var(--hh-text-muted)' }}>Est. all-in: <strong style={{ color: 'var(--hh-text)' }}>${home.price + 65}–${home.price + 140}/mo</strong> <span style={{ color: '#C9BDBA' }}>incl. utilities</span></div>
        )}
        {home.utilities_included && (
          <div style={{ fontSize: '12px', color: 'var(--hh-text-2)', fontWeight: 500 }}>✓ Utilities included</div>
        )}
      </div>

      {/* Availability — a line of type, not a badge. The scarcity colour is
          the only one in the card besides the button. */}
      <div style={{ fontSize: '12.5px', fontWeight: 600, color: avail.urgent ? 'var(--hh-status-error)' : 'var(--hh-text-2)', marginBottom: '12px' }}>
        {avail.text}
      </div>

      <div style={{ height: '1px', background: 'var(--hh-border-faint)', marginBottom: '14px' }} />

      {/* Form fields */}
      {loggedInUser ? (
        /* ── Logged-in: compact pre-filled form ── */
        <div style={{ marginBottom: '14px' }}>
          {/* Identity row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'var(--hh-bg-alt)', border: '1px solid #E6DCD7', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px' }}>
            {loggedInUser.avatarUrl ? (
              <img src={loggedInUser.avatarUrl} alt={loggedInUser.name} style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
            ) : (
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--hh-primary)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, flexShrink: 0 }}>
                {(loggedInUser.name || loggedInUser.email)[0].toUpperCase()}
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--hh-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {loggedInUser.name || 'You'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--hh-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {loggedInUser.email}
              </div>
            </div>
            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--hh-text-muted)', border: '1px solid var(--hh-border-faint)', background: '#fff', padding: '2px 7px', borderRadius: '4px', flexShrink: 0 }}>Verified ✓</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {/* Phone — hidden only when the profile already holds a dialable
                one. A half-saved number has to stay editable, or submit is
                blocked by a field nobody can see. */}
            {!isCompletePhone(loggedInUser.phone) && (
              <PhoneInput
                value={formData.phone}
                onChange={e164 => setFormData(prev => ({ ...prev, phone: e164 }))}
                placeholder="(555) 000-0000 (optional)"
                borderRadius="9px"
              />
            )}
            {/* Move-in date — required */}
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--hh-text-muted)', marginBottom: '5px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                When do you want to move in? <span style={{ color: 'var(--hh-primary)' }}>*</span>
              </div>
              <input
                name="move_in_date"
                type="date"
                value={formData.move_in_date}
                onChange={handleChange}
                min={minMoveIn}
                style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${formData.move_in_date ? '#1F1517' : 'var(--hh-border-faint)'}`, borderRadius: '9px', fontSize: '14px', fontFamily: "var(--hh-font-ui)", outline: 'none', color: formData.move_in_date ? '#1F1517' : '#8E7B79', background: '#fff', boxSizing: 'border-box' }}
                onFocus={e => e.target.style.borderColor = 'var(--hh-primary)'}
                onBlur={e => e.target.style.borderColor = formData.move_in_date ? '#1F1517' : 'var(--hh-border-faint)'}
              />
              {availFromLabel && (
                <div style={{ fontSize: '11px', color: 'var(--hh-text-muted)', marginTop: '6px', paddingLeft: '2px' }}>
                  Available from <strong style={{ color: 'var(--hh-text-2)' }}>{availFromLabel}</strong> — earlier dates are locked
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ── Guest: full form ── */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
          <input
            name="first_name"
            placeholder="Your first name *"
            value={formData.first_name}
            onChange={handleChange}
            autoFocus={!isPersonalized}
            style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${formData.first_name ? '#1F1517' : 'var(--hh-border-faint)'}`, borderRadius: '9px', fontSize: '14px', fontFamily: "var(--hh-font-ui)", outline: 'none', transition: 'border-color 0.15s', boxSizing: 'border-box' }}
            onFocus={e => e.target.style.borderColor = 'var(--hh-primary)'}
            onBlur={e => e.target.style.borderColor = formData.first_name ? '#1F1517' : 'var(--hh-border-faint)'}
          />
          <input
            name="email"
            type="email"
            placeholder="Email address *"
            value={formData.email}
            onChange={handleChange}
            style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${formData.email ? '#1F1517' : 'var(--hh-border-faint)'}`, borderRadius: '9px', fontSize: '14px', fontFamily: "var(--hh-font-ui)", outline: 'none', transition: 'border-color 0.15s', boxSizing: 'border-box' }}
            onFocus={e => e.target.style.borderColor = 'var(--hh-primary)'}
            onBlur={e => e.target.style.borderColor = formData.email ? '#1F1517' : 'var(--hh-border-faint)'}
          />
          <PhoneInput
            value={formData.phone}
            onChange={e164 => setFormData(prev => ({ ...prev, phone: e164 }))}
            placeholder="Phone number *"
            required
            borderRadius="9px"
          />
          <div>
            <input
              name="move_in_date"
              type="date"
              value={formData.move_in_date}
              onChange={handleChange}
              min={minMoveIn}
              style={{ width: '100%', padding: '11px 14px', border: `1.5px solid ${formData.move_in_date ? '#1F1517' : 'var(--hh-border-faint)'}`, borderRadius: '9px', fontSize: '14px', fontFamily: "var(--hh-font-ui)", outline: 'none', color: formData.move_in_date ? '#1F1517' : '#8E7B79', background: '#fff', boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = 'var(--hh-primary)'}
              onBlur={e => e.target.style.borderColor = formData.move_in_date ? '#1F1517' : 'var(--hh-border-faint)'}
            />
            {availFromLabel ? (
              <div style={{ fontSize: '11px', color: 'var(--hh-text-muted)', marginTop: '6px', paddingLeft: '2px' }}>
                Available from <strong style={{ color: 'var(--hh-text-2)' }}>{availFromLabel}</strong> — earlier dates are locked
              </div>
            ) : !formData.move_in_date && (
              <div style={{ fontSize: '10px', color: '#A8938F', marginTop: '4px', paddingLeft: '2px' }}>When do you want to move in? *</div>
            )}
          </div>
        </div>
      )}

      {/* CTA Button — gold always, never grey */}
      <button
        onClick={handleSubmit}
        disabled={submitting}
        style={{
          width: '100%', padding: '15px', border: 'none', borderRadius: '9px',
          background: 'var(--hh-accent)',
          color: 'var(--hh-ink-900)', fontSize: '15px', fontWeight: 800,
          cursor: submitting ? 'wait' : 'pointer',
          fontFamily: "var(--hh-font-ui)",
          transition: 'transform 0.1s, box-shadow 0.2s, opacity 0.2s',
          letterSpacing: '0.1px',
          opacity: canSubmit ? 1 : 0.72,
          boxShadow: canSubmit ? '0 4px 20px rgba(255,198,39,0.45)' : 'none',
          animation: canSubmit && !submitting ? 'goldPulse 2.8s ease-in-out infinite' : 'none',
        }}
        onMouseEnter={e => { if (!submitting) { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)'; (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 6px 28px rgba(255,198,39,0.55)' } }}
        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(0)'; (e.currentTarget as HTMLButtonElement).style.boxShadow = canSubmit ? '0 4px 20px rgba(255,198,39,0.45)' : 'none' }}
        onMouseDown={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(1px)' }}
        onMouseUp={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)' }}
      >
        {submitting ? 'Submitting…' : ctaCopy}
      </button>

      {/* Trust row */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '14px', marginTop: '10px', flexWrap: 'wrap' }}>
        {['Replies within 2 hrs', 'No spam', 'No commitment'].map(t => (
          <div key={t} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--hh-text-muted)' }}>
            <div style={{ width: '4px', height: '4px', borderRadius: '50%', background: 'var(--hh-accent)' }} />
            {t}
          </div>
        ))}
      </div>
    </>
  )
  }

  // ── Photo lightbox ───────────────────────────────────────────────────────
  // Shared by both reads: a tap on a photo in the immersive flight opens the
  // same fullscreen viewer the conventional gallery uses, with the same
  // keyboard handling, rather than a second implementation of it.
  function renderLightbox() {
    if (!roomLightbox) return null
    return (
        <div
          onClick={() => { if (zoom.scale === 1) closeRoomLightbox() }}
          style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.93)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--hh-font-ui)' }}
        >
          <div onClick={e => e.stopPropagation()} style={{ position: 'relative', maxWidth: '90vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            {/* The frame is what clips the magnified photo, so the image can
                grow past its own edges without pushing the thumbnail strip and
                the caption around. */}
            <div
              ref={zoomBoxRef}
              style={{ position: 'relative', overflow: 'hidden', borderRadius: 10, maxWidth: '90vw', maxHeight: '78vh', touchAction: zoom.scale > 1 ? 'none' : 'auto' }}
              onWheel={e => {
                // Trackpad pinch arrives as a ctrl-wheel; a plain wheel is the
                // reader scrolling the page, which the viewer leaves alone.
                if (!e.ctrlKey && zoom.scale === 1) return
                e.preventDefault()
                zoomAbout(zoom.scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX, e.clientY)
              }}
              onPointerDown={e => {
                if (zoom.scale <= 1) return
                panRef.current = { px: e.clientX, py: e.clientY, x: zoom.x, y: zoom.y }
                ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
              }}
              onPointerMove={e => {
                const p = panRef.current
                if (!p) return
                setZoom(z => clampPan(z.scale, p.x + (e.clientX - p.px), p.y + (e.clientY - p.py)))
              }}
              onPointerUp={() => { panRef.current = null }}
              onPointerCancel={() => { panRef.current = null }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={roomLightbox.images[roomLightbox.index]}
                alt={`${roomLightbox.roomName} photo ${roomLightbox.index + 1}`}
                style={{
                  maxWidth: '90vw', maxHeight: '78vh', objectFit: 'contain',
                  userSelect: 'none', display: 'block',
                  transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
                  transition: panRef.current ? 'none' : 'transform 0.18s ease-out',
                  cursor: zoom.scale > 1 ? 'grab' : 'zoom-in',
                }}
                draggable={false}
                onClick={e => {
                  e.stopPropagation()
                  // A click magnifies where the reader pointed; a second one
                  // puts the whole photo back.
                  if (zoom.scale > 1) setZoom(ZOOM_OFF)
                  else zoomAbout(2.4, e.clientX, e.clientY)
                }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', opacity: 0.9 }}>{roomLightbox.roomName}</span>
              {roomLightbox.images.length > 1 && (
                <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>{roomLightbox.index + 1} / {roomLightbox.images.length}</span>
              )}
              {/* Zoom is the one control a tap cannot discover on its own. */}
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  onClick={e => { e.stopPropagation(); setZoom(z => clampPan(Math.max(1, z.scale - 0.6), z.x, z.y)) }}
                  disabled={zoom.scale <= 1}
                  aria-label="Zoom out"
                  style={{ width: 30, height: 30, borderRadius: '50%', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', fontSize: 16, lineHeight: 1, cursor: zoom.scale <= 1 ? 'default' : 'pointer', opacity: zoom.scale <= 1 ? 0.4 : 1, fontFamily: 'var(--hh-font-ui)' }}
                >−</button>
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)', minWidth: 30, textAlign: 'center' }}>
                  {zoom.scale.toFixed(1)}×
                </span>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    // Magnify about what is already in the middle of the frame:
                    // the content point at the centre is `−x/s`, so holding it
                    // there scales the offset by the same factor as the zoom.
                    setZoom(z => {
                      const next = Math.min(ZOOM_MAX, z.scale + 0.6)
                      return clampPan(next, (z.x * next) / z.scale, (z.y * next) / z.scale)
                    })
                  }}
                  disabled={zoom.scale >= ZOOM_MAX}
                  aria-label="Zoom in"
                  style={{ width: 30, height: 30, borderRadius: '50%', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', fontSize: 15, lineHeight: 1, cursor: zoom.scale >= ZOOM_MAX ? 'default' : 'pointer', opacity: zoom.scale >= ZOOM_MAX ? 0.4 : 1, fontFamily: 'var(--hh-font-ui)' }}
                >+</button>
              </span>
            </div>
            {roomLightbox.images.length > 1 && zoom.scale === 1 && (
              <>
                <button onClick={e => { e.stopPropagation(); roomLbPrev() }} style={{ position: 'absolute', left: -60, top: '40%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: '50%', width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 20, color: '#fff', fontFamily: 'var(--hh-font-ui)' }}>‹</button>
                <button onClick={e => { e.stopPropagation(); roomLbNext() }} style={{ position: 'absolute', right: -60, top: '40%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: '50%', width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 20, color: '#fff', fontFamily: 'var(--hh-font-ui)' }}>›</button>
              </>
            )}
            {roomLightbox.images.length > 1 && (
              <div style={{ display: 'flex', gap: 6 }}>
                {roomLightbox.images.map((_, di) => (
                  <button key={di} onClick={e => { e.stopPropagation(); setRoomLightbox(lb => lb ? { ...lb, index: di } : lb) }} style={{ width: di === roomLightbox.index ? 20 : 8, height: 8, borderRadius: 4, background: di === roomLightbox.index ? '#fff' : 'rgba(255,255,255,0.3)', border: 'none', cursor: 'pointer', padding: 0, transition: 'all 0.2s' }} />
                ))}
              </div>
            )}
            {/* Thumbnail strip */}
            {roomLightbox.images.length > 1 && (
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto', maxWidth: '80vw', paddingBottom: 2 }}>
                {roomLightbox.images.map((url, ti) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={ti}
                    src={url}
                    alt=""
                    onClick={e => { e.stopPropagation(); setRoomLightbox(lb => lb ? { ...lb, index: ti } : lb) }}
                    style={{ height: 52, width: 70, objectFit: 'cover', borderRadius: 6, flexShrink: 0, cursor: 'pointer', border: `2px solid ${ti === roomLightbox.index ? '#fff' : 'transparent'}`, opacity: ti === roomLightbox.index ? 1 : 0.55, transition: 'all 0.15s' }}
                  />
                ))}
              </div>
            )}
          </div>
          <button onClick={closeRoomLightbox} style={{ position: 'fixed', top: 18, right: 18, background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '50%', width: 38, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 18, color: '#fff', fontFamily: 'var(--hh-font-ui)' }}>×</button>
          {/* Mobile tap zones */}
          {roomLightbox.images.length > 1 && (
            <style>{`@media (max-width: 767px) { .rlb-arrow { display: none !important; } }`}</style>
          )}
          {roomLightbox.images.length > 1 && zoom.scale === 1 && (
            <>
              <div onClick={e => { e.stopPropagation(); roomLbPrev() }} style={{ position: 'fixed', left: 0, top: 60, bottom: 80, width: '38%', cursor: 'pointer', zIndex: 1 }} />
              <div onClick={e => { e.stopPropagation(); roomLbNext() }} style={{ position: 'fixed', right: 0, top: 60, bottom: 80, width: '38%', cursor: 'pointer', zIndex: 1 }} />
            </>
          )}
        </div>
    )
  }
  // ── The immersive read ────────────────────────────────────────────────────
  // Rendered from inside this component rather than from the route, so both
  // reads share one data fetch, one lead form and one set of trackers. The
  // form is handed over as a node: it has to be the same form, or a renter
  // who inquires from the immersive page would be a lead the landlord's
  // funnel never sees.
  if (view === 'immersive') {
    return (
      <>
        <ImmersiveListing
          home={home}
          faqs={faqs}
          socialProof={socialProof}
          iconFor={tagIcon}
          contact={listingContact}
          form={<FormContent />}
          onUseClassic={() => chooseView('classic')}
          onPhotoClick={i => openRoomLightbox(allImages, i, home.name)}
        />
        {renderLightbox()}
      </>
    )
  }

  /**
   * ── The conventional read ──────────────────────────────────────────────
   *
   * Rebuilt for density and restraint. Three rules hold it together:
   *
   *  1. **One accent.** Gold is the CTA and nothing else. Maroon marks what
   *     is interactive (links, the verified mark, a "read more"). Scarcity is
   *     the single status colour on the page, and only when it is true.
   *  2. **Hairlines, not cards.** The old page stacked eight 28px-padded
   *     white cards down an 1,100px column; the facts now sit in panels half
   *     that size, paired two across wherever they are short enough.
   *  3. **Nothing says the same thing twice.** The room count was in three
   *     places, the move-in date in two, the verified promise in a badge AND
   *     a dark panel. Each is now stated once.
   */
  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: var(--hh-font-ui); background: var(--hh-bg); color: var(--hh-text); }

        .prop-page  { max-width: 1240px; margin: 0 auto; padding: 16px 24px 110px; }

        /* ── TOP BAR ────────────────────────────────────── */
        .prop-bar   { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
        .crumbs     { font-size: 12px; color: var(--hh-text-muted); }
        .crumbs a   { color: var(--hh-text-muted); text-decoration: none; }
        .crumbs a:hover { color: var(--hh-text); }
        .imm-link   { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;
                      color: var(--hh-primary); text-decoration: none; background: #fff;
                      border: 1px solid var(--hh-border-faint); border-radius: 100px; padding: 5px 12px; }
        .imm-link:hover { border-color: var(--hh-primary); }

        /* ── HEAD ───────────────────────────────────────── */
        .prop-title { font-family: var(--hh-font-display); font-size: clamp(24px, 3.1vw, 32px); font-weight: 400;
                      line-height: 1.08; letter-spacing: -0.02em; color: var(--hh-text); }
        .prop-sub   { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 6px;
                      font-size: 13px; color: var(--hh-text-muted); }
        /* Chips are outlines. The only one that carries colour is scarcity. */
        .chip       { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 600;
                      color: var(--hh-text-2); background: #fff; border: 1px solid var(--hh-border-faint);
                      border-radius: 100px; padding: 3px 10px; white-space: nowrap; }
        .chip.verified { color: var(--hh-primary); border-color: rgba(140,29,64,0.3); cursor: default; }
        .chip.alert    { color: var(--hh-status-error); border-color: rgba(192,57,43,0.32); }

        /* ── SPLIT LAYOUT ───────────────────────────────── */
        .prop-split { display: grid; grid-template-columns: minmax(0,1fr) 352px; gap: 24px; align-items: start; margin-top: 14px; }
        .prop-left  { min-width: 0; }
        .prop-right { position: sticky; top: 76px; }

        /* ── GALLERY MOSAIC ─────────────────────────────── */
        /* Five photos in 360px, where the old hero spent 520px on one and
           then asked for another 70 for a thumbnail strip. */
        .mosaic     { position: relative; display: grid; gap: 4px; height: 360px;
                      border-radius: 14px; overflow: hidden; background: var(--hh-bg-alt); }
        .mosaic[data-n="1"] { grid-template-columns: 1fr; }
        .mosaic[data-n="2"] { grid-template-columns: 1fr 1fr; }
        .mosaic[data-n="3"] { grid-template-columns: 2fr 1fr; grid-template-rows: 1fr 1fr; }
        .mosaic[data-n="3"] .mos-hero { grid-row: span 2; }
        .mosaic[data-n="4"] { grid-template-columns: 2fr 1fr; grid-template-rows: repeat(3, 1fr); }
        .mosaic[data-n="4"] .mos-hero { grid-row: span 3; }
        .mosaic[data-n="5"] { grid-template-columns: 2fr 1fr 1fr; grid-template-rows: 1fr 1fr; }
        .mosaic[data-n="5"] .mos-hero { grid-row: span 2; }
        .mos-cell   { position: relative; display: block; padding: 0; border: none; overflow: hidden;
                      background: var(--hh-bg-alt); cursor: zoom-in; }
        .mos-cell img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.4s ease; }
        .mos-cell:hover img { transform: scale(1.04); }
        .mos-all    { position: absolute; right: 12px; bottom: 12px; z-index: 3;
                      background: rgba(31,21,23,0.78); color: #fff; border: 1px solid rgba(255,255,255,0.16);
                      border-radius: 100px; padding: 7px 14px; font-size: 12px; font-weight: 600;
                      font-family: var(--hh-font-ui); cursor: pointer; backdrop-filter: blur(6px); }
        .mos-all:hover { background: rgba(31,21,23,0.92); }

        /* ── "NO PHOTOS YET" NOTE ───────────────────────── */
        /* Cream card, maroon structure, and the gold only on the button —
           the one action in the block. Never gold type on the cream. */
        .photo-ask { display: flex; align-items: center; gap: 14px; margin-top: 10px; padding: 13px 16px;
          background: #fff; border: 1px solid var(--hh-border-faint); border-left: 3px solid var(--hh-primary);
          border-radius: 12px; }
        .photo-ask-icon { font-size: 20px; line-height: 1; flex-shrink: 0; }
        .photo-ask-head { font-size: 13.5px; font-weight: 700; color: var(--hh-text); margin-bottom: 2px; }
        .photo-ask-body { font-size: 12.5px; color: var(--hh-text-2); line-height: 1.55; }
        .photo-ask-cta { flex-shrink: 0; background: var(--hh-accent); color: var(--hh-ink-900); border: none;
          border-radius: 8px; padding: 10px 15px; font-size: 13px; font-weight: 800; cursor: pointer;
          font-family: var(--hh-font-ui); transition: transform 0.1s, box-shadow 0.2s; }
        .photo-ask-cta:hover { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(255,198,39,0.45); }
        @media (max-width: 640px) {
          .photo-ask { flex-wrap: wrap; }
          .photo-ask-cta { width: 100%; }
        }

        /* ── FACT STRIP ─────────────────────────────────── */
        /* Replaces a 90px-tall boxed stat row plus two tinted date cards. */
        .facts      { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 16px; margin-top: 10px;
                      padding: 11px 16px; background: #fff; border: 1px solid var(--hh-border-faint);
                      border-radius: 12px; font-size: 13px; color: var(--hh-text-muted); }
        .facts b    { font-weight: 600; color: var(--hh-text); }
        .facts-sep  { width: 1px; height: 15px; background: var(--hh-border-faint); }

        /* ── PANELS ─────────────────────────────────────── */
        .panel      { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 12px;
                      padding: 15px 17px; margin-top: 10px; min-width: 0; }
        .panel-h    { font-size: 11px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase;
                      color: var(--hh-text-muted); margin-bottom: 10px; }
        /* Two short panels side by side rather than stacked. */
        .cols       { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: start; margin-top: 10px; }
        .cols > .panel { margin-top: 0; }

        /* ── AMENITIES ──────────────────────────────────── */
        .tags-wrap  { display: flex; flex-wrap: wrap; gap: 6px; }
        .tag-pill   { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; background: var(--hh-bg);
                      border: 1px solid var(--hh-border-faint); border-radius: 8px; font-size: 12.5px; color: var(--hh-text-2); }

        /* ── LABEL / VALUE ROWS ─────────────────────────── */
        .row        { display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
                      padding: 6px 0; border-bottom: 1px solid var(--hh-border-faint); font-size: 13px; }
        .row:last-of-type { border-bottom: none; }
        .row-l      { color: var(--hh-text-muted); display: flex; align-items: baseline; gap: 6px; min-width: 0; }
        .row-v      { color: var(--hh-text); font-weight: 500; white-space: nowrap; }
        .row-total  { display: flex; justify-content: space-between; gap: 12px; padding-top: 9px; margin-top: 4px;
                      border-top: 1.5px solid var(--hh-text); font-size: 14.5px; font-weight: 700; }
        .row-sub    { font-size: 10.5px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;
                      color: var(--hh-text-muted); margin: 2px 0 4px; }
        .fine       { font-size: 11.5px; color: var(--hh-text-muted); line-height: 1.5; margin-top: 8px; }

        /* ── DESCRIPTION ────────────────────────────────── */
        .desc       { font-size: 13.5px; color: var(--hh-text-2); line-height: 1.65; white-space: pre-wrap; }
        .desc.clamp { display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
        .link-btn   { margin-top: 7px; background: none; border: none; padding: 0; font-family: var(--hh-font-ui);
                      font-size: 12.5px; font-weight: 600; color: var(--hh-primary); cursor: pointer; }
        .link-btn:hover { text-decoration: underline; }

        /* ── REASONS ────────────────────────────────────── */
        .reasons    { display: flex; flex-direction: column; gap: 6px; }
        .reason     { display: flex; gap: 9px; font-size: 13px; color: var(--hh-text-2); line-height: 1.6; }
        .reason::before { content: '·'; color: var(--hh-primary); font-weight: 700; flex-shrink: 0; }

        /* ── ROOMS ──────────────────────────────────────── */
        .room-grid  { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
        .room-card  { border: 1px solid var(--hh-border-faint); border-radius: 10px; overflow: hidden; background: var(--hh-bg); }
        .room-shot  { position: relative; width: 100%; height: 118px; display: block; padding: 0; border: none;
                      overflow: hidden; background: var(--hh-bg-alt); cursor: zoom-in; }
        .room-shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .room-more  { position: absolute; right: 7px; bottom: 7px; background: rgba(31,21,23,0.75); color: #fff;
                      border-radius: 100px; padding: 2px 8px; font-size: 10.5px; font-weight: 600; }
        .room-bar   { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 8px 11px; }
        .room-name  { font-size: 13px; font-weight: 600; color: var(--hh-text); }
        .room-state { font-size: 11px; color: var(--hh-text-muted); margin-top: 1px; }
        .room-price { font-size: 13.5px; font-weight: 700; color: var(--hh-text); white-space: nowrap; }

        /* ── NEARBY ─────────────────────────────────────── */
        .nearby     { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }
        .nearby-item{ display: flex; justify-content: space-between; align-items: baseline; gap: 10px;
                      padding: 6px 0; border-bottom: 1px solid var(--hh-border-faint); font-size: 12.5px;
                      color: var(--hh-text-muted); }
        .nearby-time{ color: var(--hh-text); font-weight: 600; white-space: nowrap; }

        /* ── FAQ ────────────────────────────────────────── */
        .faq-grid   { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }
        .faq-inline { border-bottom: 1px solid var(--hh-border-faint); }
        .faq-inline summary { list-style: none; cursor: pointer; padding: 9px 0; font-size: 13px; font-weight: 600;
                      color: var(--hh-text); display: flex; justify-content: space-between; align-items: center; gap: 10px; }
        .faq-inline summary::-webkit-details-marker { display: none; }
        .faq-inline summary::after { content: '+'; font-size: 16px; color: var(--hh-primary); font-weight: 400; flex-shrink: 0; line-height: 1; }
        .faq-inline[open] summary::after { content: '\\2212'; }
        .faq-inline-a { padding: 0 0 10px; font-size: 12.5px; color: var(--hh-text-2); line-height: 1.6; white-space: pre-wrap; }
        .faq-inline-more { display: inline-block; margin-top: 9px; font-size: 12.5px; font-weight: 600; color: var(--hh-primary); text-decoration: none; }
        .faq-inline-more:hover { text-decoration: underline; }

        /* ── SIMILAR HOMES ──────────────────────────────── */
        /* Rows, not cards: three fit in the height one card used to need. */
        .rec-row    { display: flex; align-items: center; gap: 11px; padding: 8px 0; text-decoration: none;
                      color: inherit; border-bottom: 1px solid var(--hh-border-faint); }
        .rec-row:last-of-type { border-bottom: none; }
        .rec-thumb  { position: relative; width: 84px; height: 60px; flex-shrink: 0; border-radius: 8px;
                      overflow: hidden; background: var(--hh-bg-alt); }
        .rec-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .rec-main   { flex: 1; min-width: 0; }
        .rec-name   { font-size: 13.5px; font-weight: 600; color: var(--hh-text); white-space: nowrap;
                      overflow: hidden; text-overflow: ellipsis; }
        .rec-meta   { font-size: 11.5px; color: var(--hh-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
        .rec-price  { font-size: 13.5px; font-weight: 700; color: var(--hh-text); white-space: nowrap; text-align: right; }
        .rec-per    { display: block; font-size: 10.5px; font-weight: 500; color: var(--hh-text-muted); }

        /* ── FOLDED SECTIONS ────────────────────────────── */
        /* Questions sit behind one line until somebody wants them. */
        .fold > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 8px;
                      font-size: 13px; font-weight: 600; color: var(--hh-primary); padding: 4px 0; }
        .fold > summary::-webkit-details-marker { display: none; }
        .fold > summary::after { content: '▾'; font-size: 11px; opacity: 0.7; }
        .fold[open] > summary::after { content: '▴'; }

        /* ── FORM CARD (right column) ───────────────────── */
        .form-card  { background: #fff; border-radius: 14px; padding: 18px; border: 1px solid var(--hh-border-faint);
                      box-shadow: 0 6px 26px -14px rgba(74,15,34,0.30); }
        .promise    { font-size: 11.5px; color: var(--hh-text-muted); line-height: 1.55; margin-top: 10px; padding: 0 2px; }

        /* ── MOBILE STICKY BAR ──────────────────────────── */
        .mobile-sticky-bar {
          display: none;
          position: fixed; bottom: 0; left: 0; right: 0; z-index: 100;
          background: #fff; border-top: 1px solid var(--hh-border-faint);
          padding: 10px 18px 18px;
          box-shadow: 0 -8px 32px rgba(31,21,23,0.1);
        }
        .mobile-bar-inner { display: flex; align-items: center; gap: 12px; }
        .mobile-bar-price { flex-shrink: 0; }
        .mobile-bar-cta { flex: 1; padding: 13px; background: var(--hh-accent); color: var(--hh-ink-900); border: none; border-radius: 100px; font-size: 15px; font-weight: 700; cursor: pointer; font-family: var(--hh-font-ui); letter-spacing: -0.01em; box-shadow: 0 4px 16px rgba(255,198,39,0.4); }

        /* ── MOBILE FORM DRAWER ─────────────────────────── */
        .drawer-backdrop { display: none; position: fixed; inset: 0; background: rgba(31,21,23,0.5); z-index: 200; backdrop-filter: blur(4px); }
        .drawer-backdrop.open { display: block; }
        .drawer { position: fixed; bottom: 0; left: 0; right: 0; z-index: 201; background: #fff; border-radius: 22px 22px 0 0; padding: 20px 18px 36px; max-height: 90vh; overflow-y: auto; transform: translateY(100%); transition: transform 0.3s cubic-bezier(0.32,0.72,0,1); }
        .drawer.open { transform: translateY(0); }
        .drawer-handle { width: 36px; height: 4px; background: var(--hh-border); border-radius: 10px; margin: 0 auto 16px; }

        /* ── ANIMATIONS ─────────────────────────────────── */
        @keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
        @keyframes pulse   { 0%,100%{opacity:1} 50%{opacity:0.5} }
        @keyframes goldPulse { 0%,100%{box-shadow:0 4px 20px rgba(255,198,39,0.45)} 50%{box-shadow:0 4px 32px rgba(255,198,39,0.75)} }

        /* ── RESPONSIVE ─────────────────────────────────── */
        @media (max-width: 1000px) {
          .prop-split { grid-template-columns: 1fr; }
          .prop-right { display: none; }
          .mobile-sticky-bar { display: block; }
        }
        @media (max-width: 700px) {
          .prop-page { padding: 12px 16px 96px; }
          .cols, .nearby, .faq-grid { grid-template-columns: 1fr; }
          /* A mosaic at phone width is five postage stamps, so the hero
             takes the full strip and the rest stay in the viewer. */
          .mosaic { height: 230px; grid-template-columns: 1fr !important; grid-template-rows: 1fr !important; }
          .mos-cell:not(.mos-hero) { display: none; }
          .mosaic .mos-hero { grid-row: auto !important; }
        }
      `}</style>

      <div className="prop-page">

        {/* PERSONALIZED BANNER — one line of welcome, not a hero of its own */}
        {isPersonalized && (
          <div style={{ background: 'var(--hh-hive-900)', borderRadius: '12px', padding: '14px 18px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ width: '30px', height: '30px', borderRadius: '50%', background: 'var(--hh-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, color: 'var(--hh-ink-900)', flexShrink: 0 }}>{fromName[0].toUpperCase()}</div>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontSize: '14px', color: '#fff', fontWeight: 600 }}>
                {guestName}, this one&apos;s for you.
              </div>
              {/* "from HomeHive" is only true of HomeHive. Hanging it on the
                  listing's owner would make them staff, which they are not,
                  and point the renter at the wrong inbox. */}
              <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.68)', marginTop: '2px' }}>
                {customMsg ? `${customMsg} · ` : 'Sent to you by '}
                {senderIsOwner ? `${fromName}, who owns this home` : `${fromName} from HomeHive`}
              </div>
            </div>
          </div>
        )}

        {/* TOP BAR — the way back, and the way into the immersive read */}
        <div className="prop-bar">
          <div className="crumbs">
            <Link href="/homes">← All homes</Link>
            <span style={{ margin: '0 6px', opacity: 0.5 }}>·</span>
            <Link href="/">HomeHive</Link> › <Link href="/homes">Homes</Link>
          </div>
          {/* The immersive read opens in a NEW TAB, and says so. Two reasons:
              the reader keeps this page — their scroll position, their place
              in the form — and the flight takes over the whole window, which
              is not something to do to a page somebody was already reading.
              A `target="_blank"` <Link> rather than a router push, because
              the point is a second document; `rel=noopener` because
              `target=_blank` without it hands the new tab a handle on this
              one. It stays a <Link> so the verify rule about bare internal
              anchors keeps meaning what it says. */}
          <Link href={`/homes/${slug}?view=immersive`} target="_blank" rel="noopener" className="imm-link">
            <span aria-hidden="true">✦</span> Immersive view ↗
          </Link>
        </div>

        {/* HEAD — name, address and the facts that qualify it, on two lines */}
        <div ref={titleRef}>
          <h1 className="prop-title">{home.name}</h1>
          <div className="prop-sub">
            <span>{home.address}</span>
            <span
              className="chip verified"
              style={{ position: 'relative' }}
              onMouseEnter={() => setBadgeHover(true)}
              onMouseLeave={() => setBadgeHover(false)}
            >
              ✓ HomeHive Verified
              {badgeHover && (
                <span style={{ position: 'absolute', top: 'calc(100% + 7px)', left: '50%', transform: 'translateX(-50%)', background: '#fff', border: '1px solid var(--hh-border-faint)', borderRadius: '10px', padding: '10px 12px', boxShadow: 'var(--hh-shadow-md)', zIndex: 50, minWidth: '215px', pointerEvents: 'none', display: 'block', fontWeight: 400 }}>
                  {[
                    'Zero-tolerance scam policy',
                    'Every listing manually reviewed',
                    'Landlord identity verified',
                  ].map(item => (
                    <span key={item} style={{ display: 'block', fontSize: '11.5px', color: 'var(--hh-text-2)', lineHeight: 1.7, whiteSpace: 'nowrap' }}>
                      ✓ {item}
                    </span>
                  ))}
                </span>
              )}
            </span>
            <span className={`chip${avail.urgent ? ' alert' : ''}`}>{avail.text}</span>
            {/* How many others are looking. One line of muted text, never a
                badge: it sits beside a scarcity chip that is already doing the
                urgency, and a second urgent-looking thing makes a renter
                trust the first one less. Nothing is shown below five people. */}
            {socialProof && (
              <span>
                · {socialProof.text}
                {socialProof.urgency && <> · <strong style={{ color: 'var(--hh-text-2)', fontWeight: 600 }}>{socialProof.urgency}</strong></>}
              </span>
            )}
          </div>
        </div>

        {/* ── SPLIT LAYOUT ────────────────────────────────── */}
        <div className="prop-split">

          {/* LEFT — gallery + all details */}
          <div className="prop-left">

            {/* GALLERY — one mosaic. Every tile opens the same viewer, so the
                thumbnail strip that used to sit under a 520px hero is gone
                and five photos arrive in less height than one did. */}
            {noPhotos ? (
              <div className="mosaic" data-n={1}>
                <div className="mos-cell mos-hero" style={{ cursor: 'default' }}>
                  <PhotoPlaceholder slug={home.slug} name={home.name} variant="hero" />
                </div>
                <SaveButton slug={home.slug} />
              </div>
            ) : (
              <div className="mosaic" data-n={shownPhotos.length}>
                {shownPhotos.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`mos-cell${i === 0 ? ' mos-hero' : ''}`}
                    onClick={() => openRoomLightbox(allImages, i, home.name)}
                    aria-label={`Open photo ${i + 1} of ${allImages.length}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img} alt={`${home.name} — photo ${i + 1}`} />
                  </button>
                ))}
                <SaveButton slug={home.slug} />
                {allImages.length > 1 && (
                  <button type="button" className="mos-all" onClick={() => openRoomLightbox(allImages, 0, home.name)}>
                    🖼 All {allImages.length} photos
                  </button>
                )}
              </div>
            )}

            {/* No photographs yet. Rather than leave the reader to work out
                that the drawn scene is not the home, the page says so and
                turns the gap into the one thing a renter can do about it:
                ask. The button opens the same inquiry form every other CTA
                on the page opens — a second contact path here would file
                leads the landlord's funnel never sees. */}
            {noPhotos && (
              <div className="photo-ask">
                <div className="photo-ask-icon" aria-hidden="true">📷</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="photo-ask-head">{photoAsk.heading}</div>
                  <div className="photo-ask-body">{photoAsk.body}</div>
                </div>
                <button
                  className="photo-ask-cta"
                  onClick={() => {
                    setPhotoRequested(true)
                    if (window.matchMedia('(max-width: 1000px)').matches) setMobileFormOpen(true)
                    else document.getElementById('inquiry')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                >
                  {photoAsk.cta} →
                </button>
              </div>
            )}

            {/* FACT STRIP — beds, baths, size, distance, lease shape and the
                dates, in one 44px line. These used to be a boxed four-up stat
                row, a tinted "Move-In Ready" card and a tinted sublease card:
                three sections, ~330px, for eight facts. */}
            <div className="facts">
              <span><b>{home.beds}</b> bd</span>
              <span><b>{home.baths}</b> ba</span>
              {home.sqft?.trim() ? <span><b>{home.sqft}</b> sq ft</span> : null}
              {home.asu_distance > 0 ? <span><b>{home.asu_distance} mi</b> to ASU</span> : null}
              <span className="facts-sep" aria-hidden="true" />
              <span><b>{listingTypeLabel}</b></span>
              {availFromLabel ? <span>Available <b>{availFromLabel}</b></span> : null}
              {leaseWindow ? <span>{leaseWindow.label} <b>{leaseWindow.text}</b></span> : null}
              {home.school_year_start != null ? <span><b>{schoolYearLongLabel(home.school_year_start)}</b></span> : null}
            </div>

            {/* ABOUT + WHY — the two pieces of prose, side by side */}
            {(home.description || home.asu_reasons.length > 0) && (
              <div className="cols">
                {home.description && (
                  <div className="panel">
                    <div className="panel-h">About this home</div>
                    <p className={`desc${descOpen ? '' : ' clamp'}`}>{home.description}</p>
                    {home.description.length > 320 && (
                      <button className="link-btn" onClick={() => setDescOpen(o => !o)}>
                        {descOpen ? 'Show less' : 'Read more'}
                      </button>
                    )}
                  </div>
                )}
                {home.asu_reasons.length > 0 && (
                  <div className="panel">
                    <div className="panel-h">Why ASU students love it</div>
                    <div className="reasons">
                      {home.asu_reasons.map((text, i) => (
                        <p className="reason" key={i}>{text}</p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* AMENITIES */}
            {home.tags.length > 0 && (
              <div className="panel">
                <div className="panel-h">Amenities</div>
                <div className="tags-wrap">
                  {home.tags.map(tag => (
                    <span key={tag} className="tag-pill">
                      <span aria-hidden="true">{tagIcon(tag)}</span>
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* PRICING — id is the target of Honey's "Prices / Availability". */}
            <div className="panel" id="pricing">
              <div className="panel-h">What it costs</div>

              {home.rental_mode === 'by_room' && home.rooms.length > 0 ? (
                /* ── By-room: each room with its price ── */
                <>
                  <div className="row-sub">Room pricing</div>
                  {home.rooms.map(room => (
                    <div className="row" key={room.id}>
                      <span className="row-l">
                        {room.name}
                        {!room.is_available && <span style={{ fontSize: '11px' }}>— filled</span>}
                      </span>
                      <span className="row-v">${room.price.toLocaleString()}/mo</span>
                    </div>
                  ))}
                  <div className="row" style={{ fontWeight: 600 }}>
                    <span className="row-l" style={{ color: 'var(--hh-text)' }}>All rooms let</span>
                    <span className="row-v">${home.rooms.reduce((s, r) => s + r.price, 0).toLocaleString()}/mo</span>
                  </div>
                  <div className="row-sub" style={{ marginTop: '10px' }}>Everything else</div>
                  {[
                    ['Utilities (water, electric, gas)', home.utilities_included ? 'Included' : 'Not included'] as const,
                    ['Move-in fee', '$0'] as const,
                    ['Broker / agency fee', '$0'] as const,
                    ['Security deposit',
                      home.security_deposit === 0 ? '$0 — none required' :
                      home.security_deposit != null ? `$${home.security_deposit.toLocaleString()} (refundable)` :
                      'Contact landlord'] as const,
                  ].map(([l, v]) => (
                    <div className="row" key={l}>
                      <span className="row-l">{l}</span>
                      <span className="row-v">{v}</span>
                    </div>
                  ))}
                  <div className="row-total">
                    <span>Move-in cost (1 room)</span>
                    <span>
                      {home.security_deposit === 0
                        ? `from $${home.price.toLocaleString()}`
                        : home.security_deposit != null
                          ? `from $${(home.price + home.security_deposit).toLocaleString()}`
                          : `from $${home.price.toLocaleString()}`}
                    </span>
                  </div>
                </>
              ) : (
                /* ── Whole home: single price ── */
                <>
                  {[
                    ['Monthly rent', `$${home.price.toLocaleString()}`],
                    ['Utilities (water, electric, gas)', home.utilities_included ? 'Included' : 'Not included'],
                    ['Move-in fee', '$0'],
                    ['Broker / agency fee', '$0'],
                    ['Security deposit',
                      home.security_deposit === 0 ? '$0 — none required' :
                      home.security_deposit != null ? `$${home.security_deposit.toLocaleString()} (refundable)` :
                      `$${home.price.toLocaleString()} (refundable)`],
                  ].map(([l, v]) => (
                    <div className="row" key={String(l)}>
                      <span className="row-l">{l}</span>
                      <span className="row-v">{v}</span>
                    </div>
                  ))}
                  <div className="row-total">
                    <span>Total to move in</span>
                    <span>
                      {home.security_deposit === 0
                        ? `$${home.price.toLocaleString()}`
                        : `$${(home.price + (home.security_deposit ?? home.price)).toLocaleString()}`}
                    </span>
                  </div>
                </>
              )}

              <p className="fine">The price you see is the price you pay. No hidden charges at signing, and the deposit is refunded at move-out.</p>
            </div>

            {/* ROOMS — by-room listings with room photos. A grid of small
                cards rather than a stack of 280px-tall collages. */}
            {home.rental_mode === 'by_room' && home.rooms.some(r => r.images.length > 0) && (
              <div className="panel">
                <div className="panel-h">The rooms</div>
                <div className="room-grid">
                  {home.rooms.filter(r => r.images.length > 0).map(room => (
                    <div className="room-card" key={room.id}>
                      <button
                        type="button"
                        className="room-shot"
                        onClick={() => openRoomLightbox(room.images, 0, room.name)}
                        aria-label={`Open ${room.name} photos`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={room.images[0]} alt={room.name} />
                        {room.images.length > 1 && (
                          <span className="room-more">🖼 {room.images.length}</span>
                        )}
                      </button>
                      <div className="room-bar">
                        <div style={{ minWidth: 0 }}>
                          <div className="room-name">{room.name}</div>
                          <div className="room-state">{room.is_available ? 'Available' : 'Filled'}</div>
                        </div>
                        <div className="room-price">${room.price.toLocaleString()}<span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--hh-text-muted)' }}>/mo</span></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* LOCATION — the map and what is near it, side by side, so the
                nearby list no longer costs another 200px below the map.
                The map draws from the `lat`/`lng` the row already has; the
                nearby list stands on its own when there are no coordinates. */}
            {(isMappable(home) || home.map_embed_url || home.nearby.length > 0) && (
              <div className="cols" style={{ gridTemplateColumns: home.nearby.length > 0 && (isMappable(home) || home.map_embed_url) ? '1.15fr 1fr' : '1fr' }}>
                {(isMappable(home) || home.map_embed_url) && (
                  <div className="panel">
                    <div className="panel-h">Where it is</div>
                    {isMappable(home) ? (
                      <ListingMap lat={home.lat} lng={home.lng} label={home.name} height={232} />
                    ) : (
                      <div style={{ borderRadius: 10, overflow: 'hidden', border: '1px solid var(--hh-border-faint)' }}>
                        <iframe src={home.map_embed_url ?? ''} style={{ width: '100%', height: '232px', border: 'none', display: 'block' }} loading="lazy" />
                      </div>
                    )}
                  </div>
                )}
                {home.nearby.length > 0 && (
                  <div className="panel">
                    <div className="panel-h">Getting around</div>
                    <div className="nearby">
                      {home.nearby.map(n => (
                        <div className="nearby-item" key={n.place}>
                          <span>{n.place}</span>
                          <span className="nearby-time">{n.travel_time}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* FAQ + SIMILAR HOMES — the two lists, paired */}
            {(faqs.length > 0 || recommended.length > 0) && (
              <div className="cols">
                {faqs.length > 0 && (
                  <div className="panel">
                    <div className="panel-h">Questions people ask</div>
                    <div>
                      {faqs.slice(0, 5).map(f => (
                        <details
                          key={f.id}
                          className="faq-inline"
                          onToggle={e => {
                            if ((e.currentTarget as HTMLDetailsElement).open) {
                              trackListingEvent({ property_slug: slug, event_type: 'faq_open', surface: 'listing' })
                            }
                          }}
                        >
                          <summary>{f.question}</summary>
                          <div className="faq-inline-a">{f.answer}</div>
                        </details>
                      ))}
                    </div>
                    <Link href={`/homes/${home.slug}/faq`} className="faq-inline-more">
                      {faqs.length > 5 ? `All ${faqs.length} questions` : 'Full FAQ page'} →
                    </Link>
                  </div>
                )}

                {recommended.length > 0 && (
                  <div className="panel">
                    <div className="panel-h">Similar homes</div>
                    {recommended.map(p => {
                      const pAvail = availabilityConfig(p.available, p.total_rooms)
                      return (
                        <Link key={p.slug} href={`/homes/${p.slug}`} className="rec-row">
                          <div className="rec-thumb">
                            {p.cover ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={p.cover} alt={p.name} />
                            ) : (
                              <PhotoPlaceholder slug={p.slug} name={p.name} variant="tile" caption={PHOTOS_COMING_SOON} />
                            )}
                          </div>
                          <div className="rec-main">
                            <div className="rec-name">{p.name}</div>
                            <div className="rec-meta">
                              {p.beds} bd · {p.baths} ba
                              {p.asu_distance > 0 ? ` · ${p.asu_distance} mi` : ''}
                              {' · '}
                              <span style={{ color: pAvail.urgent ? 'var(--hh-status-error)' : 'inherit', fontWeight: pAvail.urgent ? 600 : 400 }}>
                                {pAvail.text}
                              </span>
                            </div>
                          </div>
                          <div className="rec-price">
                            {p.rental_mode === 'by_room' ? `from $${p.price.toLocaleString()}` : `$${p.price.toLocaleString()}`}
                            <span className="rec-per">{p.rental_mode === 'by_room' ? 'per room' : 'per month'}</span>
                          </div>
                        </Link>
                      )
                    })}
                    <Link href="/homes" className="faq-inline-more">Browse all homes →</Link>
                  </div>
                )}
              </div>
            )}

            {/* ── COMMENTS ──
                Folded. On a listing with a dozen questions this was the
                longest thing on the page, below everything a renter came to
                read, and it pushed the similar-homes rail off the bottom. */}
            <details className="fold panel" open={comments.length > 0 && comments.length <= 3}>
              <summary>
                {comments.length > 0
                  ? `${comments.length} question${comments.length !== 1 ? 's' : ''} about this home`
                  : 'Ask a question about this home'}
              </summary>

              <div style={{ marginTop: '12px' }}>
                {/* Composer */}
                {loggedInUser ? (
                  <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                    {loggedInUser.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={loggedInUser.avatarUrl} alt={loggedInUser.name} style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                    ) : (
                      <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--hh-primary)', color: '#fff', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {loggedInUser.name?.[0]?.toUpperCase() || '?'}
                      </div>
                    )}
                    <div style={{ flex: 1 }}>
                      <textarea
                        value={commentText}
                        onChange={e => setCommentText(e.target.value)}
                        placeholder="Ask a question or share your experience…"
                        maxLength={1000}
                        rows={1}
                        style={{ width: '100%', border: 'none', borderBottom: '1.5px solid var(--hh-border-faint)', borderRadius: 0, padding: '5px 0', fontSize: 13.5, fontFamily: 'var(--hh-font-ui)', resize: 'none', outline: 'none', boxSizing: 'border-box', lineHeight: 1.6, color: 'var(--hh-text)', background: 'transparent', minHeight: 30 }}
                        onFocus={e => { e.target.style.borderBottomColor = 'var(--hh-primary)'; e.target.rows = 3 }}
                        onBlur={e => { if (!commentText.trim()) { e.target.style.borderBottomColor = 'var(--hh-border-faint)'; e.target.rows = 1 } }}
                      />
                      {(commentText.trim() || submittingComment) && (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                          {commentError && <span style={{ fontSize: 12, color: 'var(--hh-status-error)', marginRight: 'auto' }}>{commentError}</span>}
                          <button onClick={() => setCommentText('')} style={{ background: 'none', color: 'var(--hh-text-muted)', border: 'none', borderRadius: 20, padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                            Cancel
                          </button>
                          <button onClick={submitComment} disabled={submittingComment || !commentText.trim()}
                            style={{ background: submittingComment || !commentText.trim() ? 'var(--hh-border-faint)' : 'var(--hh-primary)', color: submittingComment || !commentText.trim() ? 'var(--hh-text-muted)' : '#fff', border: 'none', borderRadius: 20, padding: '5px 14px', fontSize: 12, fontWeight: 700, cursor: submittingComment || !commentText.trim() ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
                            {submittingComment ? 'Posting…' : 'Post'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: 'var(--hh-text-muted)', marginBottom: 14 }}>
                    <Link href="/login" style={{ color: 'var(--hh-primary)', fontWeight: 600, textDecoration: 'none' }}>Sign in</Link> to ask a question or leave a comment
                  </div>
                )}

                {/* Comments list */}
                {comments.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--hh-text-muted)' }}>
                    No questions yet — be the first to ask.
                  </div>
                ) : (
                  comments.map(c => (
                    <div key={c.id} style={{ display: 'flex', gap: 10, padding: '11px 0', borderTop: '1px solid var(--hh-border-faint)' }}>
                      {c.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.avatar_url} alt={c.author_name} style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                      ) : (
                        <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--hh-primary)', color: '#fff', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {c.author_name?.[0]?.toUpperCase() || '?'}
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 3 }}>
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--hh-text)' }}>{c.author_name}</span>
                          <span style={{ fontSize: 11, color: 'var(--hh-text-muted)' }}>{new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                        </div>
                        <p style={{ margin: 0, fontSize: 13, color: 'var(--hh-text-2)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{c.content}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </details>

          </div>{/* /prop-left */}

          {/* RIGHT — sticky form card */}
          <div className="prop-right" id="inquiry">

            {/* Who owns this listing — the one card, shared with the
                immersive read so the two can never name different people. */}
            <ListingContactCard contact={listingContact} />

            <div className="form-card">
              {FormContent()}
            </div>

            {/* The lower door, directly under the form rather than instead of
                it. A reader who wants a viewing has the form; a reader with one
                question had nothing until now and left. Only shown while the
                listing is taking inquiries, because a message to a paused
                listing is refused by the route and a box that cannot send is
                worse than no box. */}
            {canInquire && (
              <MessageLandlord
                slug={slug}
                propertyName={home.name}
                landlordFirstName={listingContact?.firstName ?? null}
                initialEmail={loggedInUser?.email ?? ''}
                initialName={loggedInUser?.name?.split(' ')[0] ?? ''}
              />
            )}

            {/* The promise, in one sentence. It used to be a dark panel
                repeating what the verified chip's own tooltip says. */}
            <p className="promise">
              Every listing is reviewed before it goes live — we verify ownership and check for red flags.
            </p>
          </div>

        </div>{/* /prop-split */}
      </div>{/* /prop-page */}

      {/* ── MOBILE STICKY BAR ─────────────────────────── */}
      <div className="mobile-sticky-bar" style={{ transform: showStickyBar || mobileFormOpen ? 'translateY(0)' : 'translateY(100%)', transition: 'transform 0.3s cubic-bezier(0.32,0.72,0,1)' }}>
        {submitted ? (
          <div style={{ textAlign: 'center', padding: '8px 0', fontSize: '14px', fontWeight: 600, color: 'var(--hh-text)' }}>✓ You&apos;re on the list! Check your email.</div>
        ) : (
          <div className="mobile-bar-inner">
            <div className="mobile-bar-price">
              <div style={{ fontFamily: "var(--hh-font-display)", fontSize: '21px', color: 'var(--hh-text)', lineHeight: 1 }}>
                {home.rental_mode === 'by_room' ? `from $${home.price.toLocaleString()}` : `$${home.price.toLocaleString()}`}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--hh-text-muted)' }}>
                {home.rental_mode === 'by_room' ? '/mo per room' : '/mo'}
              </div>
            </div>
            <button className="mobile-bar-cta" onClick={() => setMobileFormOpen(true)}>
              Check Availability →
            </button>
          </div>
        )}
      </div>

      {/* ── MOBILE FORM DRAWER ────────────────────────── */}
      <div className={`drawer-backdrop${mobileFormOpen ? ' open' : ''}`} onClick={() => setMobileFormOpen(false)} />
      <div className={`drawer${mobileFormOpen ? ' open' : ''}`}>
        <div className="drawer-handle" />
        <div style={{ fontSize: '17px', fontWeight: 700, color: 'var(--hh-text)', marginBottom: '2px' }}>{home.name}</div>
        <div style={{ fontSize: '12px', color: 'var(--hh-text-muted)', marginBottom: '16px' }}>{home.address}</div>
        {FormContent()}
      </div>

      {renderLightbox()}
    </>
  )
}
