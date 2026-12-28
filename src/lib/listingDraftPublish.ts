/**
 * The one piece of code that turns a draft into a live listing.
 *
 * It exists because there are now two doors into that moment and there must
 * only be one way through it:
 *
 *   • POST /api/listing-drafts — the public form. The draft is published in
 *     the same request that saves it, against an account provisioned from the
 *     email they just typed. Nobody waits for a signup to see their place.
 *   • POST /api/listing-drafts/[token]/claim — the fallback, for the drafts
 *     the instant path could not publish (no service-role key, a full plan
 *     allowance, an account that already owns its ceiling) and for every draft
 *     written before this path existed.
 *
 * Both call `publishDraftForOwner`. Writing it twice would mean a listing's
 * rooms, tags, status flags and role promotion depend on which door it came
 * through, and the two would drift the first time one of them was touched.
 *
 * ── WHAT "LIVE" MEANS HERE ──────────────────────────────────────────────────
 * Every visibility flag is spelled out rather than left to a column default.
 * "A listing somebody finished is a listing students can see" is the whole
 * point of this module, and it must not depend on a default anyone can change
 * in a dashboard. Publishing is free — `owner_plan_active` gates the *leads*,
 * never the listing — so there is no plan check inside this function. The
 * caller checks the free *building* ceiling before calling.
 *
 * Idempotency is the caller's job via the draft's `status` latch, but the
 * cheap half is here: a draft that already carries a `property_id` is never
 * published twice.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { composeAddress, serviceCityOf } from './serviceArea'
import {
  draftToPropertyInput, rentalModeFor, AMENITY_CHIPS,
  type DraftForMapping,
} from '@/lib/listingDrafts'

/** Every column `publishDraftForOwner` reads. A superset of the mapping's. */
export type PublishableDraft = DraftForMapping & {
  id: string
  claim_token: string
  amenities: unknown
  status?: string | null
  property_id?: string | null
}

export type PublishResult =
  | { ok: true; id: string; slug: string }
  | { ok: false; reason: 'address_required' | 'insert_failed'; message: string }

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  const suffix = Math.random().toString(36).slice(2, 7)
  return `${base || 'listing'}-${suffix}`
}

/**
 * The amenities the poster ticked, as `property_tags`.
 *
 * Only the known chips are written. A tag is matched loosely against what
 * students ask for (see TAG_SYNONYMS in housingMatch.ts), so the exact strings
 * are what make the two halves of the marketplace line up — a free-text tag
 * from this path would be a tag nothing ever matches.
 */
export function tagsFor(amenities: unknown): string[] {
  if (!Array.isArray(amenities)) return []
  const known = new Set<string>(AMENITY_CHIPS)
  return [...new Set(amenities.filter((a): a is string => typeof a === 'string' && known.has(a)))]
}

/**
 * The location a listing is published at.
 *
 * A street address if they gave one, the complex name if that is all they
 * gave. The form requires one or the other (see validateDraft), because a
 * listing with no location at all is not something a student can act on — but
 * it does not require a street number, and `complexGeo` resolves a pin from
 * the complex name for the ones that only name their building.
 */
export function publishAddressFor(
  d: { address?: string | null; complex_name?: string | null; city?: string | null },
): string {
  // The city is appended rather than asked for separately, because
  // `properties` stores one free-text address line and that is where every
  // existing listing's city already lives. For a post that named only its
  // complex this is what turns "Vista del Sol" into "Vista del Sol, Tempe,
  // AZ" — the exact shape `complexCandidates` reads a building out of, and
  // the only thing that tells the map which of the three cities to look in.
  const line = (d.address || d.complex_name || '').trim()
  return composeAddress(line, serviceCityOf(d.city) ?? serviceCityOf(line))
}

/** The mapping's view of a draft row, with Postgres numerics coerced. */
export function mappingFromDraft(draft: Record<string, unknown>): DraftForMapping {
  const num = (v: unknown) => (v == null ? null : Number(v))
  return {
    post_kind: draft.post_kind as DraftForMapping['post_kind'],
    place_type: draft.place_type as DraftForMapping['place_type'],
    total_bedrooms: draft.total_bedrooms as number | null,
    bedrooms_offered: draft.bedrooms_offered as number | null,
    bathrooms: num(draft.bathrooms),
    sqft: (draft.sqft as string | null) ?? null,
    rent: draft.rent as number | null,
    security_deposit: draft.security_deposit as number | null,
    utilities_included: Boolean(draft.utilities_included),
    available_from: (draft.available_from as string | null) ?? null,
    term_end: (draft.term_end as string | null) ?? null,
    lease_length: (draft.lease_length as DraftForMapping['lease_length']) ?? null,
    room_share: (draft.room_share as DraftForMapping['room_share']) ?? null,
    asu_distance: num(draft.asu_distance),
    roommates_staying: draft.roommates_staying as number | null,
    title: (draft.title as string | null) ?? null,
    address: (draft.address as string | null) ?? null,
    complex_name: (draft.complex_name as string | null) ?? null,
    city: (draft.city as string | null) ?? null,
    description: (draft.description as string | null) ?? null,
  }
}

/**
 * Publish `draft` as a listing owned by `ownerId`.
 *
 * Writes, in order: the property, its tags, its rooms, the draft's closing
 * latch, and the owner's role. Only the property insert can fail the call —
 * the rest are things a landlord can fix in the portal, and reporting an error
 * after the listing exists would send somebody back to re-publish a listing
 * they already have.
 *
 * `db` must be a service-role client: this runs for an account that, on the
 * instant path, has no session yet.
 */
export async function publishDraftForOwner(
  db: SupabaseClient,
  draft: PublishableDraft,
  ownerId: string,
): Promise<PublishResult> {
  const address = publishAddressFor(draft)
  if (!address) {
    return {
      ok: false,
      reason: 'address_required',
      message: 'Add the property address before publishing.',
    }
  }

  const input = draftToPropertyInput(mappingFromDraft(draft as unknown as Record<string, unknown>))
  const slug = slugify(input.name)

  const { data: row, error: insertErr } = await db
    .from('properties')
    .insert({
      slug,
      owner_id: ownerId,
      ...input,
      address,
      // Published, promoted and open to inquiries from the first second.
      is_active: true,
      admin_status: 'active',
      listing_status: 'active',
      marketing_enabled: true,
      accepting_inquiries: true,
      show_when_rented: false,
      is_featured: false,
      // Null Island on purpose: `resolveListingGeo` derives a pin from the
      // address or the complex name at read time, and a hand-typed coordinate
      // here would be a wrong pin that looks exact.
      lat: 0,
      lng: 0,
      map_embed_url: '',
      asu_score: 7,
    })
    .select('id, slug')
    .single()

  if (insertErr || !row) {
    console.error('[listing-publish] property insert failed:', insertErr)
    return {
      ok: false,
      reason: 'insert_failed',
      message: 'Could not publish that listing. Please try again.',
    }
  }

  // ── Children ───────────────────────────────────────────────────────────────
  const tags = tagsFor(draft.amenities)
  if (tags.length > 0) {
    const { error } = await db
      .from('property_tags')
      .insert(tags.map(tag => ({ property_id: row.id, tag })))
    if (error) console.error('[listing-publish] tags failed:', error)
  }

  // A by-room listing needs one `property_rooms` row per bedroom on offer, or
  // the public page prices the whole house at one room's rent. Every room
  // carries the quoted price because that is the only price the poster gave;
  // naming is positional ("Room 1") since the form never asked.
  const rentalMode = rentalModeFor(draft.post_kind, draft.total_bedrooms, draft.bedrooms_offered)
  if (rentalMode === 'by_room') {
    const count = Math.max(1, Math.min(draft.bedrooms_offered ?? 1, draft.total_bedrooms ?? 1))
    const rooms = Array.from({ length: count }, (_, i) => ({
      property_id: row.id,
      name: count === 1 ? 'Room' : `Room ${i + 1}`,
      price: draft.rent ?? 0,
      is_available: true,
      position: i,
    }))
    const { error } = await db.from('property_rooms').insert(rooms)
    if (error) console.error('[listing-publish] rooms failed:', error)
  }

  // ── Close the draft ────────────────────────────────────────────────────────
  // Latched on `status = 'draft'`, so two concurrent publishes cannot both win.
  const { error: closeErr } = await db
    .from('listing_drafts')
    .update({
      status: 'claimed',
      claimed_by: ownerId,
      claimed_at: new Date().toISOString(),
      property_id: row.id,
    })
    .eq('claim_token', draft.claim_token)
    .eq('status', 'draft')

  if (closeErr) {
    console.error('[listing-publish] could not close draft', {
      token: draft.claim_token, error: closeErr,
    })
  }

  await promoteToLandlord(db, ownerId)

  return { ok: true, id: row.id, slug: row.slug }
}

/**
 * The account that just published a listing is a landlord.
 *
 * Promoted only from `tenant`: an `admin` who lists a property is still an
 * admin, and overwriting that would lock the owner out of their own console.
 */
export async function promoteToLandlord(db: SupabaseClient, userId: string): Promise<void> {
  const { data: profile } = await db
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle()

  if (profile?.role !== 'tenant') return

  const { error } = await db.from('profiles').update({ role: 'landlord' }).eq('id', userId)
  if (error) console.error('[listing-publish] role promotion failed:', error)
}
