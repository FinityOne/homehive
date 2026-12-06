/**
 * Read one draft back, by the token that was emailed to whoever wrote it.
 *
 * This is the resume path. Somebody fills the form on a phone at a bus stop,
 * closes the tab at the payment screen, and opens the link in their email two
 * days later on a laptop; without this route that listing is gone and they
 * start again, which in practice means they do not.
 *
 * The token is the authorisation. It is 128 bits from gen_random_bytes, the
 * same construction as `properties.claim_token` and the renewal tokens, and it
 * only ever travelled to the address on the draft. So the response does include
 * the email and the phone number on the row: whoever holds the token is the
 * person who typed them, and the signup step immediately after needs the email
 * to prefill. Nothing else about the platform is reachable with it.
 *
 * `claimed` is answered rather than hidden. A draft that has already become a
 * listing should say so and point at the listing — a second claim would create
 * a duplicate of somebody's own room.
 */

import { createClient } from '@supabase/supabase-js'
import { summarizeDraft, type RoomShare } from '@/lib/listingDrafts'

const admin = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

/** Shape of a token, checked before it reaches the database. */
const TOKEN_RE = /^[a-f0-9]{24,64}$/i

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  if (!TOKEN_RE.test(token)) {
    return Response.json({ error: 'That link is not valid.' }, { status: 400 })
  }

  const db = admin()
  const { data: draft, error } = await db
    .from('listing_drafts')
    .select('*')
    .eq('claim_token', token)
    .maybeSingle()

  if (error) {
    console.error('[listing-drafts] lookup failed:', error)
    return Response.json({ error: 'Could not load that draft.' }, { status: 500 })
  }
  if (!draft) {
    return Response.json({ error: 'We could not find that draft.' }, { status: 404 })
  }

  // A claimed draft is a listing now. Hand back where it went rather than the
  // draft, so the publish screen can say "this is already published" instead
  // of offering to publish it twice.
  if (draft.status === 'claimed') {
    let slug: string | null = null
    if (draft.property_id) {
      const { data: prop } = await db
        .from('properties')
        .select('slug')
        .eq('id', draft.property_id)
        .maybeSingle()
      slug = prop?.slug ?? null
    }
    return Response.json({
      status: 'claimed',
      title: draft.title,
      propertySlug: slug,
    })
  }

  return Response.json({
    status: draft.status as 'draft' | 'abandoned',
    token: draft.claim_token,
    title: draft.title,
    summary: summarizeDraft({
      post_kind: draft.post_kind,
      total_bedrooms: draft.total_bedrooms,
      bedrooms_offered: draft.bedrooms_offered,
      bathrooms: draft.bathrooms == null ? null : Number(draft.bathrooms),
      room_share: draft.room_share as RoomShare | null,
      rent: draft.rent,
      rent_negotiable: draft.rent_negotiable,
      utilities_included: draft.utilities_included,
      commute_mode: draft.commute_mode,
      commute_minutes: draft.commute_minutes,
    }),
    postKind: draft.post_kind,
    firstName: draft.first_name,
    lastName: draft.last_name,
    email: draft.email,
    phone: draft.phone,
    intendedPlan: draft.intended_plan,
    photoCount: draft.photo_count,
  })
}

/**
 * Record which plan they picked, before they have paid for it.
 *
 * A preference and never an entitlement: what a landlord actually has is a
 * `landlord_plans` row, and only Stripe's webhook writes that. This exists so
 * that somebody who picks Growth, bounces off the signup screen and comes back
 * through their email lands on Growth already selected — and so that a drop-off
 * between "picked a plan" and "paid" is a number we can see rather than infer.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  if (!TOKEN_RE.test(token)) {
    return Response.json({ error: 'That link is not valid.' }, { status: 400 })
  }

  const body = (await req.json().catch(() => ({}))) as { plan?: unknown }
  const plan = typeof body.plan === 'string' && ['starter', 'growth', 'unlimited'].includes(body.plan)
    ? body.plan
    : null
  if (!plan) return Response.json({ error: 'Pick a valid plan.' }, { status: 400 })

  const db = admin()
  // Only an unclaimed draft: once it is a listing, the plan that matters is the
  // one on the account, and writing a preference onto it would be noise.
  const { error } = await db
    .from('listing_drafts')
    .update({ intended_plan: plan })
    .eq('claim_token', token)
    .eq('status', 'draft')

  if (error) {
    console.error('[listing-drafts] plan preference failed:', error)
    return Response.json({ error: 'Could not save that choice.' }, { status: 500 })
  }
  return Response.json({ ok: true })
}
