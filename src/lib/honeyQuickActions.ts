/**
 * The launcher's quick actions — what Honey offers on the two pages where a
 * student is already looking at a *place* rather than at the product.
 *
 * Honey's journeys (`src/lib/honey.ts`) are an interview: they are the right
 * thing when somebody does not yet know where they want to live. On the home
 * page and on a listing they are the wrong thing, because the student is
 * already standing in front of the answer and wants one of four small,
 * concrete things: to be texted, to see it, to see the photos, or to know the
 * price and whether anything is open. Those are the four here, and they are
 * declared rather than written inline so the bubble, and anything that later
 * wants the same menu, read one list.
 *
 * Three kinds of action, because the honest destination differs:
 *   • `text`  — the only one that collects anything. It opens the phone field
 *     in the launcher itself; the number is emailed to the admins and nothing
 *     is stored, because a phone number typed into a pop-up is a request to be
 *     contacted, not an account.
 *   • `page`  — a thing the page they are on can already do (open the gallery,
 *     scroll to the form, show the pricing table). It is dispatched as a window
 *     event (`QUICK_ACTION_EVENT`) rather than wired through props, because
 *     the launcher lives in the ROOT layout and the listing page is a separate
 *     client tree with its own state. The page owns the implementation;
 *     the launcher only names the intent.
 *   • `link`  — a real route. No invented destinations: a tour is arranged from
 *     a listing's own form, so on the home page "Schedule a Tour" says to pick
 *     a place rather than pretending a tour can be booked from nowhere.
 *
 * No figures live here — same rule as the rest of Honey. The copy says what
 * the action does, never what a place costs.
 */

/** The window event a `page` action dispatches. One name, two listeners. */
export const QUICK_ACTION_EVENT = 'hh:honey-action'

/** What a `page` action asks the current page to do. */
export type PageActionId = 'tour' | 'photos' | 'pricing'

export type QuickActionId = 'text' | 'tour' | 'photos' | 'pricing'

type QuickActionBase = {
  id: QuickActionId
  label: string
  /** The second line — what actually happens, so the label can stay short. */
  hint: string
  glyph: string
}

export type QuickAction =
  | (QuickActionBase & { kind: 'text' })
  | (QuickActionBase & { kind: 'page'; action: PageActionId })
  | (QuickActionBase & { kind: 'link'; href: string; newTab?: boolean })

/** Which menu a path gets. `null` means the ordinary journey card. */
export type QuickActionContext = 'home' | 'listing'

/**
 * The launcher offers the quick menu on exactly two surfaces.
 *
 * A listing is `/homes/<slug>` and nothing deeper: `/homes/<slug>/faq` is its
 * own page without the gallery or the pricing table, so the page actions would
 * have no one listening.
 */
export function quickActionContext(pathname: string): QuickActionContext | null {
  if (pathname === '/') return 'home'
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 2 && parts[0] === 'homes') return 'listing'
  return null
}

/** The slug of the listing being read, when that is where we are. */
export function listingSlug(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean)
  return parts.length === 2 && parts[0] === 'homes' ? parts[1] : null
}

const TEXT_ME: QuickAction = {
  id: 'text',
  kind: 'text',
  label: 'Text me',
  hint: 'Leave your number — we text you back',
  glyph: '💬',
}

/**
 * On a listing every action but the first is something the page can already
 * do, so none of them cost the student their place on the page.
 */
const LISTING_ACTIONS: readonly QuickAction[] = [
  TEXT_ME,
  {
    id: 'tour',
    kind: 'page',
    action: 'tour',
    label: 'Schedule a Tour',
    hint: 'Opens the request form on this home',
    glyph: '📅',
  },
  {
    id: 'photos',
    kind: 'page',
    action: 'photos',
    label: 'View Photos',
    hint: 'Every photo, full screen',
    glyph: '🖼',
  },
  {
    id: 'pricing',
    kind: 'page',
    action: 'pricing',
    label: 'Prices / Availability',
    hint: 'What it costs and what is open',
    glyph: '🏷',
  },
]

/**
 * On the home page there is no place yet, so each action goes somewhere that
 * is true without one: browse to pick a home, the grid of homes on this page,
 * and Honey's cost journey, which asks a budget and answers with live
 * listings rather than an average.
 */
const HOME_ACTIONS: readonly QuickAction[] = [
  TEXT_ME,
  {
    id: 'tour',
    kind: 'link',
    href: '/homes',
    label: 'Schedule a Tour',
    hint: 'Pick a home — tours are set up on its page',
    glyph: '📅',
  },
  {
    id: 'photos',
    kind: 'page',
    action: 'photos',
    label: 'View Photos',
    hint: 'Jump to the homes on this page',
    glyph: '🖼',
  },
  {
    id: 'pricing',
    kind: 'link',
    href: '/honey?start=cost',
    newTab: true,
    label: 'Prices / Availability',
    hint: 'Honey asks your budget, then shows what fits',
    glyph: '🏷',
  },
]

export function quickActionsFor(context: QuickActionContext): readonly QuickAction[] {
  return context === 'listing' ? LISTING_ACTIONS : HOME_ACTIONS
}

// ── THE PHONE NUMBER ─────────────────────────────────────────────────────────

/**
 * US numbers, kept deliberately narrow: ten digits, or eleven beginning with a
 * country code of 1. Anything else is rejected *in the launcher* as well as in
 * the route, because an admin email carrying a number nobody can text is worse
 * than telling the student their number looked wrong while they are still
 * standing there to fix it.
 *
 * Returns E.164, which is what a texting tool wants, or null.
 */
export function normalizePhone(raw: string): string | null {
  const digits = (raw || '').replace(/\D+/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

/** `+14805551234` → `(480) 555-1234`, for the admin email and the receipt. */
export function formatPhone(e164: string): string {
  const d = e164.replace(/\D+/g, '').slice(-10)
  if (d.length !== 10) return e164
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}
