/**
 * The launcher's quick menu — a short branching script for the chat panel in
 * the corner, for the pages where a student is looking at a *place* rather
 * than at the product.
 *
 * Honey's journeys (`src/lib/honey.ts`) are an interview: the right thing when
 * somebody does not know where they want to live. On the home page and on a
 * listing they are the wrong offer, because the student is already standing in
 * front of the answer and wants something small and concrete. So the panel
 * opens on a menu, and **every answer hands back more options** — a reply that
 * ends the conversation is a reply that sends them back to the search bar.
 *
 * Four kinds of choice, because the honest next step differs:
 *   • `text`   — the only one that collects anything. It opens the name and
 *     number form inside the thread; the number is emailed to the admins and
 *     nothing is stored, because a phone number typed into a pop-up is a
 *     request to be contacted, not an account.
 *   • `branch` — Honey answers in the thread and offers the next options. A
 *     branch may carry an attachment (`show`), which is the listing's own
 *     photos or its own prices, fetched from `/api/honey/listing/<slug>`.
 *   • `page`   — a thing the page underneath can already do: open its
 *     full-screen gallery, scroll to the request form, show the pricing table.
 *     Dispatched as a window event (`QUICK_ACTION_EVENT`) rather than wired
 *     through props, because the launcher lives in the ROOT layout and the
 *     listing is a separate client tree. The page owns the implementation.
 *   • `link`   — a real route, in this tab or a new one.
 *
 * **Photos only where there is a property.** The home page has no listing, so
 * its menu offers what is true without one — finding a place, how tours work,
 * what renting here costs — and never a gallery of nothing.
 *
 * No figures live in this copy. Prices reach the panel as *data* on the
 * `prices` attachment, read from the listing's own row; nothing here states a
 * rent, an average or a count. `npm run verify:honey` enforces it.
 */

/** The window event a `page` choice dispatches. One name, several listeners. */
export const QUICK_ACTION_EVENT = 'hh:honey-action'

/** What a `page` choice asks the current page to do. */
export type PageActionId = 'tour' | 'photos' | 'pricing'

/** Detail carried by the event. `index` opens the gallery on one photo. */
export type QuickActionDetail = { action: PageActionId; index?: number }

export type BranchId =
  | 'listing_photos'
  | 'listing_prices'
  | 'home_find'
  | 'home_tour'
  | 'home_cost'

type ChoiceBase = {
  id: string
  label: string
  glyph: string
}

export type Choice =
  | (ChoiceBase & { kind: 'text' })
  | (ChoiceBase & { kind: 'branch'; branch: BranchId })
  | (ChoiceBase & { kind: 'page'; action: PageActionId })
  | (ChoiceBase & { kind: 'link'; href: string; newTab?: boolean })

/** What Honey attaches under a reply. Both are the listing's own data. */
export type Attachment = 'photos' | 'prices'

export type Branch = {
  /** Honey's reply, one bubble per line. `{name}` is the listing's name. */
  say: readonly string[]
  show?: Attachment
  /** Where they can go from here. Never empty — see the module header. */
  choices: readonly Choice[]
}

/** Which menu a path gets. `null` means the journey prompts. */
export type QuickActionContext = 'home' | 'listing'

/**
 * The quick menu is offered on exactly two surfaces.
 *
 * A listing is `/homes/<slug>` and nothing deeper: `/homes/<slug>/faq` is its
 * own page without the gallery or the pricing table, so the page choices would
 * have nobody listening.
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

// ── THE CHOICES ──────────────────────────────────────────────────────────────

const TEXT_ME: Choice = { id: 'text', kind: 'text', label: 'Text me', glyph: '💬' }

const LISTING_TOUR: Choice = {
  id: 'tour', kind: 'page', action: 'tour', label: 'Schedule a tour', glyph: '📅',
}
const LISTING_PHOTOS: Choice = {
  id: 'photos', kind: 'branch', branch: 'listing_photos', label: 'View photos', glyph: '🖼',
}
const LISTING_PRICES: Choice = {
  id: 'prices', kind: 'branch', branch: 'listing_prices', label: 'Prices / availability', glyph: '🏷',
}
const BROWSE: Choice = {
  id: 'browse', kind: 'link', href: '/homes', label: 'Browse homes near ASU', glyph: '🔎',
}

/** The opening menu, per surface. The order is the order of the screens. */
const LISTING_MENU: readonly Choice[] = [TEXT_ME, LISTING_TOUR, LISTING_PHOTOS, LISTING_PRICES]

const HOME_MENU: readonly Choice[] = [
  TEXT_ME,
  { id: 'find', kind: 'branch', branch: 'home_find', label: 'Find me a place', glyph: '🔎' },
  { id: 'tour', kind: 'branch', branch: 'home_tour', label: 'Schedule a tour', glyph: '📅' },
  { id: 'cost', kind: 'branch', branch: 'home_cost', label: 'What it costs', glyph: '🏷' },
]

export function quickActionsFor(context: QuickActionContext): readonly Choice[] {
  return context === 'listing' ? LISTING_MENU : HOME_MENU
}

// ── THE BRANCHES ─────────────────────────────────────────────────────────────

export const BRANCHES: Record<BranchId, Branch> = {
  /**
   * The gallery, inside the thread. Tapping a photo hands off to the page's
   * own full-screen viewer rather than building a second one in a pop-up.
   */
  listing_photos: {
    say: ['Sure — here are photos of {name}. Tap one to open it full screen.'],
    show: 'photos',
    choices: [LISTING_PRICES, LISTING_TOUR, TEXT_ME],
  },

  /**
   * Money. The copy asks and frames; every number on screen comes from the
   * listing's row, and the deposit and utilities are named because they are
   * the two things a student finds out too late.
   */
  listing_prices: {
    say: [
      'Here is what {name} lists, straight from the host:',
      'Worth asking them: which utilities are included, the deposit, and whether the price holds for the whole term.',
    ],
    show: 'prices',
    choices: [
      { id: 'table', kind: 'page', action: 'pricing', label: 'Open the full pricing table', glyph: '📋' },
      LISTING_TOUR,
      TEXT_ME,
    ],
  },

  /** No listing yet: the honest options are the matcher and the browse page. */
  home_find: {
    say: [
      'Tell me your budget, your campus commute and when you need to move, and I will narrow it to the places that actually fit.',
      'Or go straight to the homes and filter them yourself.',
    ],
    choices: [
      { id: 'honey', kind: 'link', href: '/honey?start=room', newTab: true, label: 'Ask me a few questions', glyph: '🍯' },
      BROWSE,
      { id: 'looking', kind: 'link', href: '/looking', label: 'Post what I am looking for', glyph: '📝' },
      TEXT_ME,
    ],
  },

  /**
   * A tour needs a place. Saying so is better than a button that cannot keep
   * its promise — see the `/book-tour` flow, which needs a lead first.
   */
  home_tour: {
    say: [
      'Tours are arranged on a home’s own page — pick one and the request form is right there, and the host answers you directly.',
      'If you would rather not pick yet, leave me your number and a person will text you.',
    ],
    choices: [BROWSE, TEXT_ME],
  },

  /**
   * Costs, with nothing invented: what is true by construction about HomeHive,
   * and what to ask a host about. The figures live on a listing, so the last
   * line points at one.
   */
  home_cost: {
    say: [
      'HomeHive is free for students — no fee to use it, and no agent in the middle taking a cut.',
      'What you pay is the host’s rent, plus whatever they say about utilities and the deposit. Every listing shows its own price, and I can read one to you.',
    ],
    choices: [
      BROWSE,
      { id: 'honey', kind: 'link', href: '/honey?start=cost', newTab: true, label: 'Walk me through the costs', glyph: '🍯' },
      TEXT_ME,
    ],
  },
}

/** Honey's reply with the listing's name filled in, or a neutral fallback. */
export function sayLines(branch: Branch, name: string | null): string[] {
  return branch.say.map(line => line.replace(/\{name\}/g, name || 'this home'))
}

// ── THE PHONE NUMBER ─────────────────────────────────────────────────────────

/**
 * US numbers, kept deliberately narrow: ten digits, or eleven beginning with a
 * country code of 1. Anything else is rejected *in the panel* as well as in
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

// ── THE LISTING THE PANEL IS STANDING ON ─────────────────────────────────────

/** What `/api/honey/listing/<slug>` answers. Every field is a column. */
export type HoneyListing = {
  slug: string
  name: string
  price: number
  rentalMode: 'whole_home' | 'by_room'
  beds: number
  baths: number
  available: number
  totalRooms: number
  availableFrom: string | null
  utilitiesIncluded: boolean
  securityDeposit: number | null
  listingStatus: string
  acceptingInquiries: boolean
  photos: string[]
  rooms: { name: string; price: number; isAvailable: boolean }[]
}

/** `2027-08-01` → `August 1, 2027`, read in Phoenix like every other date. */
export function moveInLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

/**
 * The lines of the prices card, built from the row rather than written.
 *
 * A by-room listing is priced per room, so quoting its headline price as "the
 * rent" would understate what a whole house costs and overstate what one room
 * does — the same trap `monthlyCost` exists for on the matcher side.
 */
export function priceLines(l: HoneyListing): { label: string; value: string }[] {
  const money = (n: number) => `$${n.toLocaleString()}`
  const lines: { label: string; value: string }[] = []

  if (l.rentalMode === 'by_room' && l.rooms.length > 0) {
    for (const r of l.rooms) {
      lines.push({ label: r.name, value: `${money(r.price)}/mo${r.isAvailable ? '' : ' · filled'}` })
    }
  } else {
    lines.push({ label: 'Whole place', value: `${money(l.price)}/mo` })
    if (l.beds > 0 || l.baths > 0) {
      lines.push({
        label: 'Size',
        value: [l.beds > 0 ? `${l.beds} bd` : null, l.baths > 0 ? `${l.baths} ba` : null]
          .filter(Boolean).join(' · '),
      })
    }
  }

  // "Rented" is the landlord's own switch: rooms it still has are not an offer.
  if (l.listingStatus === 'rented') {
    lines.push({ label: 'Status', value: 'Rented — ask about the waitlist' })
  } else if (l.totalRooms > 0) {
    lines.push({
      label: 'Open now',
      value: l.available > 0
        ? `${l.available} of ${l.totalRooms} room${l.totalRooms === 1 ? '' : 's'}`
        : 'Nothing open — ask about the waitlist',
    })
  }

  const from = moveInLabel(l.availableFrom)
  if (from) lines.push({ label: 'Available from', value: from })

  lines.push({ label: 'Utilities', value: l.utilitiesIncluded ? 'Included, per the host' : 'Ask the host' })
  if (l.securityDeposit && l.securityDeposit > 0) {
    lines.push({ label: 'Deposit', value: money(l.securityDeposit) })
  }

  return lines
}
