/**
 * Turn a draft into a listing the account now owns.
 *
 * The one moment in this flow where something irreversible happens, and the
 * only one that needs a session. Everything before it — nine screens of form,
 * a saved row, a plan picked — produces nothing a student can see. This is
 * where a `properties` row comes into existence, and from here the listing
 * behaves exactly like one created in /landlord/listings/new: live in the
 * portal and published to students immediately, with the inquiries it earns
 * locked behind a plan rather than the listing itself.
 *
 * Deliberately NOT done by calling POST /api/properties: that route takes a
 * session cookie and a body, and this one also has to write tags and rooms and
 * close the draft, which has to be one unit of work or it is two bugs. The
 * duplicated insert is the price of that, and the mapping it uses —
 * draftToPropertyInput() — is shared with the verify script rather than
 * written out here.
 *
 * Idempotency matters more here than anywhere else in the flow, because the
 * path into it is a redirect that a browser may replay: signup → callback →
 * claim. A second claim of the same token must not produce a second copy of
 * somebody's bedroom, so the token is the key and `status` is the latch.
 */

import { createSupabaseServerClient } from '@/lib/supabase-server'
import { supabaseAdmin, loadPlanState } from '@/lib/landlordPlanServer'
import { formatPropertyLimit, smallestTierFor, PLANS } from '@/lib/landlordPlans'
import { sendListingLiveEmail } from '@/lib/listingEmails'
import { getPlatformStats } from '@/lib/platformStats'
import {
  draftToPropertyInput, rentalModeFor, AMENITY_CHIPS,
  type DraftForMapping,
} from '@/lib/listingDrafts'

const TOKEN_RE = /^[a-f0-9]{24,64}$/i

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
function tagsFor(amenities: unknown): string[] {
  if (!Array.isArray(amenities)) return []
  const known = new Set<string>(AMENITY_CHIPS)
  return [...new Set(amenities.filter((a): a is string => typeof a === 'string' && known.has(a)))]
}

export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  if (!TOKEN_RE.test(token)) {
    return Response.json({ error: 'That link is not valid.' }, { status: 400 })
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const db = supabaseAdmin()

  const { data: draft, error: loadErr } = await db
    .from('listing_drafts')
    .select('*')
    .eq('claim_token', token)
    .maybeSingle()

  if (loadErr) {
    console.error('[listing-drafts/claim] lookup failed:', loadErr)
    return Response.json({ error: 'Could not load that draft.' }, { status: 500 })
  }
  if (!draft) return Response.json({ error: 'We could not find that draft.' }, { status: 404 })

  // Already claimed: answer with where it went. This is the replayed-redirect
  // case and it is a success, not an error — the caller wants the slug either
  // way, and telling them "already claimed" would send them looking for a
  // listing they already have.
  if (draft.status === 'claimed') {
    const { data: existing } = await db
      .from('properties')
      .select('slug, owner_id')
      .eq('id', draft.property_id)
      .maybeSingle()

    // Claimed by somebody else. Vanishingly unlikely (it needs a forwarded
    // email), but the one case where handing back the slug would be handing a
    // stranger's listing to the wrong account.
    if (existing && existing.owner_id !== user.id) {
      return Response.json(
        { error: 'This draft has already been published by another account.' },
        { status: 409 },
      )
    }
    return Response.json({ slug: existing?.slug ?? null, alreadyClaimed: true })
  }

  if (draft.status === 'abandoned') {
    return Response.json({ error: 'That draft is no longer available.' }, { status: 410 })
  }

  // An address is optional while the draft is anonymous — "a cross street is
  // fine for now" — and mandatory the moment it becomes a listing, because a
  // property page without one is not something a student can act on. They have
  // an account by this point, so sending them one screen back is cheap.
  const address = (draft.address || draft.complex_name || '').trim()
  if (!address) {
    return Response.json(
      { error: 'Add the property address before publishing.', reason: 'address_required' },
      { status: 400 },
    )
  }

  // Building is free up to a ceiling; publishing is what costs. Same gate as
  // POST /api/properties, same wording, same named tier — a person arriving
  // here through the public form is the most qualified upgrade prospect on the
  // platform, and "limit reached" with nothing else wastes the moment.
  const state = await loadPlanState(db, user.id)
  if (!state.canAddProperty) {
    const suggested = smallestTierFor(state.propertyCount + 1)
    const n = state.propertyAllowance
    return Response.json({
      error: state.hasAccess
        ? `Your plan covers ${formatPropertyLimit(n)} propert${n === 1 ? 'y' : 'ies'} ` +
          `and all of them are in use. Upgrade to ${PLANS[suggested].name} to add this one.`
        : `You can build ${formatPropertyLimit(n)} propert${n === 1 ? 'y' : 'ies'} for free, ` +
          `and ${n === 1 ? 'it is' : 'they are'} all set up. ` +
          `Start a plan to publish ${n === 1 ? 'it' : 'them'} and add more.`,
      reason: state.hasAccess ? 'limit_reached' : 'free_limit_reached',
      suggestedPlan: suggested,
    }, { status: 402 })
  }

  const mapping: DraftForMapping = {
    post_kind: draft.post_kind,
    place_type: draft.place_type,
    total_bedrooms: draft.total_bedrooms,
    bedrooms_offered: draft.bedrooms_offered,
    bathrooms: draft.bathrooms == null ? null : Number(draft.bathrooms),
    sqft: draft.sqft,
    rent: draft.rent,
    security_deposit: draft.security_deposit,
    utilities_included: draft.utilities_included,
    available_from: draft.available_from,
    term_end: draft.term_end,
    asu_distance: draft.asu_distance == null ? null : Number(draft.asu_distance),
    roommates_staying: draft.roommates_staying,
    title: draft.title,
    address: draft.address,
    complex_name: draft.complex_name,
    description: draft.description,
  }
  const input = draftToPropertyInput(mapping)
  const slug = slugify(input.name)

  const { data: row, error: insertErr } = await db
    .from('properties')
    .insert({
      slug,
      owner_id: user.id,
      ...input,
      address,
      // Published, promoted and open to inquiries from the first second —
      // spelled out rather than left to column defaults, because "a listing a
      // landlord finished is a listing students can see" is the whole point of
      // this route and it should not depend on a default somebody can change
      // in a dashboard.
      is_active: true,
      admin_status: 'active',
      listing_status: 'active',
      marketing_enabled: true,
      accepting_inquiries: true,
      show_when_rented: false,
      is_featured: false,
      lat: 0,
      lng: 0,
      map_embed_url: '',
      asu_score: 7,
    })
    .select('id, slug')
    .single()

  if (insertErr || !row) {
    console.error('[listing-drafts/claim] property insert failed:', insertErr)
    return Response.json({ error: 'Could not publish that listing. Please try again.' }, { status: 500 })
  }

  // ── Children ───────────────────────────────────────────────────────────────
  // Neither of these is allowed to fail the claim. The listing exists; a
  // missing tag is a tag the landlord can re-tick, and reporting an error now
  // would send them back to re-claim a draft that is already claimed.

  const tags = tagsFor(draft.amenities)
  if (tags.length > 0) {
    const { error } = await db
      .from('property_tags')
      .insert(tags.map(tag => ({ property_id: row.id, tag })))
    if (error) console.error('[listing-drafts/claim] tags failed:', error)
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
    if (error) console.error('[listing-drafts/claim] rooms failed:', error)
  }

  // ── Close the draft ────────────────────────────────────────────────────────
  // Latched on `status = 'draft'`, so two concurrent claims cannot both win.
  // The listing is already written by this point; a failure here would leave an
  // open draft pointing at a real listing, which the next claim would duplicate
  // — so it is logged loudly rather than ignored.
  const { error: closeErr } = await db
    .from('listing_drafts')
    .update({
      status: 'claimed',
      claimed_by: user.id,
      claimed_at: new Date().toISOString(),
      property_id: row.id,
    })
    .eq('claim_token', token)
    .eq('status', 'draft')

  if (closeErr) {
    console.error('[listing-drafts/claim] could not close draft', { token, error: closeErr })
  }

  // The account that just claimed a listing is a landlord. Promoted only from
  // `tenant`: an `admin` who lists a property is still an admin, and
  // overwriting that would lock the owner out of their own console.
  const { data: profile } = await db
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()
  if (profile?.role === 'tenant') {
    const { error } = await db.from('profiles').update({ role: 'landlord' }).eq('id', user.id)
    if (error) console.error('[listing-drafts/claim] role promotion failed:', error)
  }

  // The receipt. Same email a listing built in the wizard gets, and the same
  // two versions of it — `needs_plan` says the listing is finished and one
  // payment away from students, which at this exact moment is both true and
  // the most persuasive thing we can say.
  try {
    if (user.email) {
      const stats = await getPlatformStats(db)
      await sendListingLiveEmail({
        to: user.email,
        propertyName: input.name,
        propertySlug: row.slug,
        state: state.canPublish ? 'live' : 'needs_plan',
        stats,
      })
    }
  } catch (err) {
    console.error('[listing-drafts/claim] confirmation email failed:', err)
  }

  return Response.json({
    slug: row.slug,
    id: row.id,
    // What the caller needs to decide where to send them next: a listing that
    // nobody can see yet is a trip to the plan picker, not to the listing.
    canPublish: state.canPublish,
    intendedPlan: draft.intended_plan ?? null,
  })
}
