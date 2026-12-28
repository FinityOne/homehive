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
 * Since Dec 2026 this is the FALLBACK door, not the main one: POST
 * /api/listing-drafts publishes in the same request that saves the draft,
 * against an account provisioned from the email on the form. What still
 * arrives here is everything that path could not finish — a draft written
 * before it existed, an account already at its property ceiling, a deployment
 * with no service-role key — plus any email link replayed afterwards.
 *
 * The writing itself is not done here and not by calling POST /api/properties
 * either: `publishDraftForOwner` in src/lib/listingDraftPublish.ts is the one
 * place a draft becomes a listing, so a listing's rooms, tags and visibility
 * flags cannot depend on which door it came through.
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
  publishDraftForOwner, publishAddressFor, type PublishableDraft,
} from '@/lib/listingDraftPublish'

const TOKEN_RE = /^[a-f0-9]{24,64}$/i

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
  const address = publishAddressFor(draft)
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

  // One place writes a listing. Property, tags, rooms, the draft's latch and
  // the role promotion all happen in there.
  const published = await publishDraftForOwner(db, draft as PublishableDraft, user.id)
  if (!published.ok) {
    return Response.json(
      { error: published.message, reason: published.reason },
      { status: published.reason === 'address_required' ? 400 : 500 },
    )
  }
  const row = { id: published.id, slug: published.slug }
  const propertyName = (draft.title || draft.complex_name || 'Your listing') as string

  // The receipt. Same email a listing built in the wizard gets, and the same
  // two versions of it — `needs_plan` says the listing is finished and one
  // payment away from students, which at this exact moment is both true and
  // the most persuasive thing we can say.
  try {
    if (user.email) {
      const stats = await getPlatformStats(db)
      await sendListingLiveEmail({
        to: user.email,
        propertyName,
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
