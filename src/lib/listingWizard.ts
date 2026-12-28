/**
 * The model behind the new-listing wizard.
 *
 * The wizard used to ask six screens of questions with no ranking: square
 * footage sat next to the address, the security deposit next to the rent, and
 * a landlord filling it in had no way to tell which answers a student actually
 * reads. Everything looked equally compulsory, so the slowest, least valuable
 * fields got the same deliberation as the title.
 *
 * So this file draws one line, and the UI only renders it:
 *
 *   ESSENTIAL — a student cannot judge the home without it. Asked up front,
 *               validated, and the wizard will not move past it.
 *   ADVANCED  — makes a listing better, never decides whether it can exist.
 *               Collected in one optional panel at the end, and every one of
 *               them has a working default, so skipping the whole panel is a
 *               supported way to publish.
 *
 * `verify:listing-wizard` holds that line: it fails if an advanced field ever
 * becomes required, or if an essential one quietly stops being checked.
 *
 * ── On "why this matters" copy ───────────────────────────────────────────────
 * Every `why` string here is a statement about *our own product* that can be
 * checked by opening the page it describes — a listing with no photo renders
 * the grey placeholder in `HomesPageClient`, a listing with no distance is
 * invisible to the distance sort, and so on. None of them is a conversion
 * statistic, because we do not measure one: the wizard previously claimed
 * "listings with photos get 3× more leads", a figure with no source anywhere
 * in this codebase. `verify:listing-wizard` fails on any multiplier or
 * percentage in this copy so that claim cannot come back.
 */

import {
  hasFixedTerm, leaseGaps, termOrderError,
  type LeaseLength, type RoomShare,
} from './leaseTerms'
import { serviceAreaError } from './serviceArea'

export type ListingType = 'sublease' | 'lease_transfer' | 'standard_rental'
export type UnitType = 'room_in_house' | 'apartment' | 'condo' | 'studio'
export type RentalMode = 'whole_home' | 'by_room'

export type RoomRow = { name: string; price: string; is_available: boolean }

/** Every answer the wizard can collect. Strings because they are inputs. */
export type WizardForm = {
  // Essential
  listing_type: ListingType | null
  unit_type: UnitType | null
  rental_mode: RentalMode
  name: string
  address: string
  asu_distance: string
  beds: string
  baths: string
  price: string
  /**
   * How many of the bedrooms are actually on offer. `beds` is the size of the
   * place; this is the part of it being rented, and the two together are what
   * lets a listing say "1 of 4 bedrooms" instead of pricing a room like a
   * house. Blank means "all of them".
   */
  bedrooms_offered: string
  /**
   * People ALREADY LIVING THERE. This used to be labelled "rooms you're
   * subleasing", which is not what the column means on any other surface —
   * and is how a one-room sublease of a four-bedroom house was stored as a
   * one-bedroom home.
   */
  roommates_count: string
  room_share: RoomShare | ''
  /** The move-in date — `properties.available_from`. Required on a sublease. */
  move_in_date: string
  lease_end_date: string
  lease_term: LeaseLength | ''
  // Advanced — all optional, all defaulted
  description: string
  sqft: string
  security_deposit: string
  utilities_included: boolean
  school_year_start: string
  available: string
}

export const INITIAL_FORM: WizardForm = {
  listing_type: null,
  unit_type: null,
  rental_mode: 'whole_home',
  name: '',
  address: '',
  asu_distance: '',
  beds: '',
  baths: '',
  price: '',
  bedrooms_offered: '',
  roommates_count: '',
  room_share: '',
  move_in_date: '',
  lease_end_date: '',
  lease_term: '',
  description: '',
  sqft: '',
  security_deposit: '',
  utilities_included: false,
  school_year_start: '',
  // A whole-home listing is one thing to rent, so one is the honest default and
  // the landlord never has to think about it. Only by-room listings count
  // rooms, and those are counted from the room builder instead.
  available: '1',
}

/** Fields the optional panel owns. Nothing here may ever be validated. */
export const ADVANCED_FIELDS = [
  'description',
  'sqft',
  'security_deposit',
  'utilities_included',
  'school_year_start',
  'available',
] as const

export type AdvancedField = (typeof ADVANCED_FIELDS)[number]

export const STEPS = [
  { id: 'situation', label: 'Situation' },
  { id: 'essentials', label: 'Essentials' },
  { id: 'photos', label: 'Photos' },
  { id: 'review', label: 'Review' },
] as const

export type StepId = (typeof STEPS)[number]['id']

export const STEP_IDS: StepId[] = STEPS.map(s => s.id)
export const REVIEW_STEP = STEP_IDS.indexOf('review')
export const PHOTO_STEP = STEP_IDS.indexOf('photos')

export function isByRoom(form: WizardForm): boolean {
  return form.rental_mode === 'by_room' && form.listing_type === 'standard_rental'
}

export function isSubleaseType(form: WizardForm): boolean {
  return form.listing_type === 'sublease' || form.listing_type === 'lease_transfer'
}

/* ── Photos ──────────────────────────────────────────────────────────────── */

/**
 * What a complete photo set looks like. Not a rule — a listing publishes with
 * none — but the thing the photo step counts towards, so "add more photos" is
 * an instruction with an end rather than an open demand.
 */
export const PHOTO_TARGET = 6

/** Below this the photo step says so out loud instead of just counting. */
export const PHOTO_MINIMUM = 3

export const SHOT_LIST: { shot: string; why: string }[] = [
  { shot: 'The front of the building', why: 'Students check it against the street view before they ask for a tour.' },
  { shot: 'Each bedroom being offered', why: 'This is the room they are renting — a listing that never shows it gets asked for it by email.' },
  { shot: 'Kitchen', why: 'The one shared room they all ask about.' },
  { shot: 'Bathroom', why: 'Shared or private is obvious in a photo and arguable in words.' },
  { shot: 'Living room or common space', why: 'Shows whether the place works for a group.' },
  { shot: 'Parking, laundry, or yard', why: 'The amenities students filter for are the ones they want to see proof of.' },
]

export type PhotoCoaching = {
  tone: 'empty' | 'thin' | 'good'
  headline: string
  detail: string
}

/**
 * What the photo step says at a given count. The empty case is deliberately
 * the bluntest text in the wizard: a listing with no images is not a plainer
 * listing, it is a grey rectangle in the search results, and a landlord who
 * skips this step cannot see that from in here.
 */
export function photoCoaching(count: number): PhotoCoaching {
  if (count === 0) {
    return {
      tone: 'empty',
      headline: 'Photos are what students see first',
      detail:
        'Search results are a grid of photos. With none uploaded your home is the one blank grey ' +
        'card on the page — students scroll past it without learning anything about the place, ' +
        'however good the rest of the listing is.',
    }
  }
  if (count < PHOTO_MINIMUM) {
    return {
      tone: 'thin',
      headline: `${count} photo${count === 1 ? '' : 's'} — your card will look fine, the page will look thin`,
      detail:
        'The first photo covers the search card. The listing page itself is built around a gallery, ' +
        `so aim for ${PHOTO_TARGET}: the outside, each bedroom you are renting, kitchen, bathroom.`,
    }
  }
  if (count < PHOTO_TARGET) {
    return {
      tone: 'good',
      headline: `${count} photos — enough to publish`,
      detail: `Every extra room you show is one fewer question in your inbox. ${PHOTO_TARGET} covers a home completely.`,
    }
  }
  return {
    tone: 'good',
    headline: `${count} photos — a complete set`,
    detail: 'Drag the one you want on the search card into first place.',
  }
}

/* ── Validation ──────────────────────────────────────────────────────────── */

export type Errors = Record<string, string>

/**
 * Errors for one step. An empty object means the landlord may continue.
 *
 * Only two steps can fail. The photo step never does — photos are urged, not
 * required — and the review step cannot, because everything it still collects
 * is optional by definition.
 */
export function validateStep(step: StepId, form: WizardForm, rooms: RoomRow[]): Errors {
  const e: Errors = {}

  if (step === 'situation') {
    if (!form.listing_type) e.listing_type = 'Pick the one that matches your situation.'
    if (!form.unit_type) e.unit_type = 'Pick what kind of place this is.'
  }

  if (step === 'essentials') {
    if (!form.name.trim()) e.name = 'Give your listing a title.'
    if (!form.address.trim()) {
      e.address = 'Enter the street address.'
    } else {
      // The service-area gate. HomeHive sells one market, so an address
      // outside it cannot be published at all — it is not a weak listing, it
      // is a listing on the wrong platform, and letting it through puts a pin
      // 40 miles from the campus the page is headed with. `serviceArea.ts` is
      // the only place that decides this, so the wizard, the public form and
      // the API route refuse exactly the same addresses.
      const outOfArea = serviceAreaError(form.address)
      if (outOfArea) e.address = outOfArea
    }
    if (!form.asu_distance.trim() || isNaN(Number(form.asu_distance)) || Number(form.asu_distance) < 0) {
      e.asu_distance = 'Roughly how far is it from campus, in miles?'
    }

    // Every listing type is asked how big the place is. The sublease branch
    // used to skip bedrooms and bathrooms entirely and ask "rooms you're
    // subleasing" into `roommates_count` instead — so a room in a 4-bedroom
    // house was published as a 1-bedroom home with no bathroom count, and the
    // search card had no way to tell it from the whole house at the same rent.
    if (!form.beds || Number(form.beds) < 1) e.beds = 'How many bedrooms does the whole place have?'
    if (!form.baths || Number(form.baths) < 1) e.baths = 'Enter the number of bathrooms.'

    const offered = Number(form.bedrooms_offered)
    if (form.bedrooms_offered && Number(form.beds) && offered > Number(form.beds)) {
      e.bedrooms_offered =
        `You can't offer ${offered} bedrooms of a ${form.beds}-bedroom place.`
    }

    // The term. Hard requirements only — `leaseGaps` is the one place that
    // decides what a listing of this type may not leave out, and it is the
    // same function the public form, the edit tabs and the admin console ask.
    for (const gap of leaseGaps({
      listing_type: form.listing_type,
      available_from: form.move_in_date || null,
      lease_end_date: form.lease_end_date || null,
      lease_term: form.lease_term || null,
    })) {
      e[gap.field === 'available_from' ? 'move_in_date' : gap.field] = gap.message
    }

    const order = termOrderError({
      available_from: form.move_in_date || null,
      lease_end_date: form.lease_end_date || null,
    })
    if (order) e.lease_end_date = order

    if (isByRoom(form)) {
      if (rooms.length === 0) e.rooms = 'Add at least one room.'
      rooms.forEach((r, i) => {
        if (!r.name.trim()) e[`room_name_${i}`] = 'Name this room.'
        if (!r.price || Number(r.price) <= 0) e[`room_price_${i}`] = 'Enter a price.'
      })
    } else if (!form.price || isNaN(Number(form.price)) || Number(form.price) <= 0) {
      e.price = 'Enter the monthly rent.'
    }
  }

  return e
}

/** True when every essential answer is in — i.e. this listing can be saved. */
export function canPublish(form: WizardForm, rooms: RoomRow[]): boolean {
  return STEP_IDS.every(id => Object.keys(validateStep(id, form, rooms)).length === 0)
}

/* ── Listing strength ────────────────────────────────────────────────────── */

export type StrengthItem = {
  label: string
  done: boolean
  weight: number
  /** Why a student notices this one. Shown when it is still missing. */
  why: string
  /** Which step fixes it, so the review screen can link straight there. */
  step: StepId
}

export type Strength = {
  items: StrengthItem[]
  pct: number
  headline: string
  /** Missing items worth naming, heaviest first. */
  gaps: StrengthItem[]
}

/**
 * How finished this listing is, weighted by what a student actually reads.
 *
 * Photos carry the most weight by a distance and that is the point of the
 * number: a landlord who filled in every text box and uploaded nothing should
 * not see a complete listing, because the search page will not show one.
 */
export function listingStrength(form: WizardForm, rooms: RoomRow[], photoCount: number): Strength {
  const byRoom = isByRoom(form)
  const hasPrice = byRoom
    ? rooms.length > 0 && rooms.every(r => Number(r.price) > 0)
    : Number(form.price) > 0

  const items: StrengthItem[] = [
    {
      label: `${PHOTO_MINIMUM}+ photos`,
      done: photoCount >= PHOTO_MINIMUM,
      weight: 4,
      why: 'Search results are photos. Without them your home is a blank card students scroll past.',
      step: 'photos',
    },
    {
      label: 'A photo of every room offered',
      done: photoCount >= PHOTO_TARGET,
      weight: 2,
      why: 'Rooms you never show get asked about by email instead of booked.',
      step: 'photos',
    },
    {
      label: 'Title',
      done: !!form.name.trim(),
      weight: 1,
      why: 'The title is the only text on your search card, and search matches on it.',
      step: 'essentials',
    },
    {
      label: 'Address',
      done: !!form.address.trim(),
      weight: 2,
      why: 'No address, no map pin — and the map is how students shortlist by commute.',
      step: 'essentials',
    },
    {
      label: 'Distance to campus',
      done: Number(form.asu_distance) > 0,
      weight: 2,
      why: 'Students sort and filter by distance. A listing without it is left out of those results.',
      step: 'essentials',
    },
    {
      label: 'Rent',
      done: hasPrice,
      weight: 2,
      why: 'Price is the first filter almost every student sets.',
      step: 'essentials',
    },
    {
      label: 'Description',
      done: form.description.trim().length >= 40,
      weight: 1,
      why: 'A few honest lines about the place answer the questions you would otherwise reply to one by one.',
      step: 'review',
    },
    {
      label: 'Move-in date',
      done: !!form.move_in_date,
      weight: 2,
      why: 'Students search around the date their current lease ends. A listing with no move-in date is left out of that search.',
      step: 'essentials',
    },
    {
      label: 'How long the lease runs',
      done: !!form.lease_end_date || !!form.lease_term,
      weight: 1,
      why: 'A term is the second thing a student checks after the rent, and a listing without one gets asked for it by email.',
      step: 'essentials',
    },
    {
      label: 'What the renter gets',
      done: !!form.room_share,
      weight: 1,
      why: 'A private bedroom and a shared one at the same rent are different listings, and a student cannot tell them apart without this.',
      step: 'essentials',
    },
  ]

  const total = items.reduce((s, i) => s + i.weight, 0)
  const earned = items.filter(i => i.done).reduce((s, i) => s + i.weight, 0)
  const pct = Math.round((earned / total) * 100)

  const gaps = items
    .filter(i => !i.done)
    .sort((a, b) => b.weight - a.weight)

  const headline =
    photoCount === 0
      ? 'Add photos and this listing is ready to compete'
      : pct >= 90
        ? 'This listing is as complete as they get'
        : pct >= 70
          ? 'Strong listing — a couple of gaps left'
          : 'Publishable, but students will have questions'

  return { items, pct, headline, gaps }
}

/* ── Copy the UI shares with the verifier ────────────────────────────────── */

export const LISTING_TYPE_LABELS: Record<ListingType, string> = {
  standard_rental: 'Standard Rental',
  sublease: 'Sublease',
  lease_transfer: 'Lease Transfer',
}

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  room_in_house: 'Room in a house',
  apartment: 'Apartment / unit',
  condo: 'Condo',
  studio: 'Studio',
}

export const LISTING_TYPES: { type: ListingType; title: string; desc: string; who: string }[] = [
  {
    type: 'standard_rental',
    title: 'Standard Rental',
    desc: 'You own or manage a property and want to rent a room or the whole unit to a student.',
    who: 'Owner / Manager',
  },
  {
    type: 'sublease',
    title: 'Sublease',
    desc: "You're a current tenant leaving for a semester or summer. Keep your lease — find someone to take your spot temporarily.",
    who: 'Current tenant',
  },
  {
    type: 'lease_transfer',
    title: 'Lease Transfer',
    desc: 'You want someone to fully take over your lease — clean handoff, you walk away with no penalties.',
    who: 'Current tenant',
  },
]

export const UNIT_TYPES: { type: UnitType; label: string }[] = [
  { type: 'room_in_house', label: 'Room in a house' },
  { type: 'apartment', label: 'Apartment / unit' },
  { type: 'condo', label: 'Condo' },
  { type: 'studio', label: 'Studio' },
]

/** Every string the wizard shows as a reason. The verifier reads this list. */
export function allWhyCopy(): string[] {
  const form = { ...INITIAL_FORM }
  return [
    ...SHOT_LIST.map(s => s.why),
    ...listingStrength(form, [], 0).items.map(i => i.why),
    ...[0, 1, PHOTO_MINIMUM, PHOTO_TARGET].flatMap(n => {
      const c = photoCoaching(n)
      return [c.headline, c.detail]
    }),
  ]
}
