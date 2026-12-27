// Who a renter is told to contact about a listing.
//
// A listing page names a person. That name is a promise — the renter reads it
// as "this is whose home it is, and who will answer me" — so there is exactly
// one question behind it: who owns this listing and pays for it?
//
// The answer is always `properties.owner_id`. Never the session user, never
// the draft's original submitter, never a name typed into a share link, and
// never a person hardcoded into a component. A listing page once fell back to
// a literal first name when a link arrived without one, which put one
// landlord's name on another landlord's home — the exact failure this file
// exists to make impossible.
//
// Every surface that names a contact for a listing reads `describeListingContact`
// so none of them can disagree: the immersive read, the conventional read, and
// the inquiry emails.

import { firstNameFrom } from './names'
import { hasActivePlan } from './listingStatus'

/**
 * Whose identity the renter is shown.
 *
 * `owner` means the paying owner of this listing. `homehive` means we have no
 * owner to name — a listing imported or posted before an account existed — and
 * saying so is the honest answer. There is no third source, and in particular
 * no "a person we know about".
 */
export type ListingContactSource = 'owner' | 'homehive'

export type ListingContact = {
  source: ListingContactSource
  /** The name to show. Null only when HomeHive answers for the listing. */
  firstName: string | null
  avatarUrl: string | null
  /**
   * Does an inquiry actually reach this person? Publishing is free, reading
   * the inquiries is not, so an owner without a plan is still the owner — and
   * still the name on the home — but the inquiry lands with us.
   */
  reachesOwner: boolean
  /** The headline on the contact card. */
  label: string
  /** The line under it. */
  note: string
}

export type ListingContactInput = {
  /** `properties.owner_id`. The only ownership fact in play. */
  ownerId?: string | null
  /** `profiles.full_name` for that owner. NOT `first_name` — no such column. */
  ownerFullName?: string | null
  ownerAvatarUrl?: string | null
  /** `properties.owner_plan_active`, the trigger-maintained plan flag. */
  ownerPlanActive?: boolean | null
}

/**
 * Resolve the contact a listing shows.
 *
 * An owner id with no readable name resolves to HomeHive rather than to an
 * initial-less avatar: "Posted by ?" tells a renter nothing and looks broken,
 * whereas naming ourselves is true and answerable.
 */
export function describeListingContact(input: ListingContactInput): ListingContact {
  const firstName = input.ownerId ? firstNameFrom(input.ownerFullName) : null

  if (!firstName) {
    return {
      source: 'homehive',
      firstName: null,
      avatarUrl: null,
      reachesOwner: false,
      label: 'Listed through HomeHive',
      note: 'The HomeHive team answers inquiries on this home',
    }
  }

  // Exactly how the leads route reads the same column, and deliberately so: if
  // this file called an unset flag "unpaid" while the lead route called it
  // "paid", the page would tell the renter we are passing their inquiry on
  // while the inquiry went straight to the landlord. `hasActivePlan` treats an
  // unknown flag as paid so an un-backfilled row is never locked out.
  const reachesOwner = hasActivePlan({
    owner_plan_active: input.ownerPlanActive ?? undefined,
  })

  return {
    source: 'owner',
    firstName,
    avatarUrl: input.ownerAvatarUrl ?? null,
    reachesOwner,
    label: `Posted by ${firstName}`,
    note: reachesOwner
      ? 'Owns this listing · HomeHive verified member'
      : 'Owns this listing · HomeHive passes your inquiry on',
  }
}

/**
 * The name to sign a personalised share of this listing with.
 *
 * Share links can carry a sender, but an absent sender is not a licence to
 * invent one: it falls back to the listing's own owner, and then to HomeHive.
 */
export function shareSenderName(
  contact: ListingContact,
  sentBy?: string | null,
): string {
  const typed = (sentBy ?? '').trim()
  if (typed) return typed
  return contact.firstName ?? 'HomeHive'
}
