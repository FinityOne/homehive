/**
 * The landlord's side of Featured Boost.
 *
 *   GET  → their listings, which of them can be boosted, and what they already
 *          have running. Everything `/landlord/boost` needs in one round trip.
 *   POST → start a Stripe Checkout Session for one of them.
 *
 * Service-role reads behind a session check, the same shape as the admin
 * routes: the caller's cookie proves who they are and the service role does the
 * reading, because `featured_boosts` is SELECT-only to a landlord and the
 * eligibility answer depends on columns a browser should not be trusted to
 * report back to us.
 */
import Stripe from 'stripe'
import { NextRequest } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { stripeSecretKey } from '@/lib/stripeEnv'
import { getSiteUrl } from '@/lib/siteUrl'
import {
  BOOST_PRICE_CENTS,
  BOOST_DAYS,
  boostEligibility,
  boostDaysLeft,
  type BoostCandidate,
} from '@/lib/featuredBoost'
import {
  boostAdmin,
  ensureBoostPrice,
  BOOST_PROPERTY_SELECT,
  toBoostListing,
  type Row,
} from '@/lib/featuredBoostServer'
import { listingFactLine } from '@/lib/featuredBoostEmails'

async function requireLandlord() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false as const, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  return { ok: true as const, user }
}

export async function GET() {
  const gate = await requireLandlord()
  if (!gate.ok) return gate.res

  const db = boostAdmin()

  const [{ data: props, error }, { data: boosts }] = await Promise.all([
    db.from('properties').select(BOOST_PROPERTY_SELECT).eq('owner_id', gate.user.id),
    db.from('featured_boosts')
      .select('id, property_id, status, paid_at, featured_until, featured_expired_at, email_status, social_status, amount_cents')
      .eq('landlord_id', gate.user.id)
      .order('created_at', { ascending: false }),
  ])

  if (error) {
    console.error('[boost] listing read failed', error.message)
    return Response.json({ error: 'Could not load your listings.' }, { status: 500 })
  }

  const now = new Date()
  // A listing's *live* boost: paid, not yet reaped, window still open. Any
  // other row is history and must not stop them buying again.
  const liveByProperty = new Map<string, Row>()
  for (const b of boosts ?? []) {
    if (b.status !== 'paid' || b.featured_expired_at) continue
    if (!b.featured_until || new Date(b.featured_until) <= now) continue
    liveByProperty.set(b.property_id as string, b)
  }

  const listings = (props ?? []).map(p => {
    const eligibility = boostEligibility(p as unknown as BoostCandidate)
    const live = liveByProperty.get(p.id as string)
    const listing = toBoostListing(p as Row)
    return {
      id: p.id,
      slug: p.slug,
      name: listing.name,
      facts: listingFactLine(listing),
      imageUrl: listing.imageUrl,
      eligible: eligibility.ok,
      reason: eligibility.ok ? null : eligibility.reason,
      fixable: eligibility.ok ? null : eligibility.fixable,
      boost: live
        ? {
            id: live.id,
            featuredUntil: live.featured_until,
            daysLeft: boostDaysLeft({ featured_until: live.featured_until }, now),
            emailStatus: live.email_status,
            socialStatus: live.social_status,
          }
        : null,
    }
  })

  return Response.json({
    priceCents: BOOST_PRICE_CENTS,
    days: BOOST_DAYS,
    listings,
    // Past purchases, so the page can show a landlord what they already bought.
    history: (boosts ?? [])
      .filter(b => b.status === 'paid')
      .map(b => ({
        id: b.id,
        propertyId: b.property_id,
        paidAt: b.paid_at,
        featuredUntil: b.featured_until,
        emailStatus: b.email_status,
        socialStatus: b.social_status,
        amountCents: b.amount_cents,
      })),
  })
}

export async function POST(req: NextRequest) {
  const gate = await requireLandlord()
  if (!gate.ok) return gate.res

  const { propertyId } = (await req.json().catch(() => ({}))) as { propertyId?: string }
  if (!propertyId) return Response.json({ error: 'Pick a listing to feature.' }, { status: 400 })

  const db = boostAdmin()

  const { data: property } = await db
    .from('properties')
    .select(BOOST_PROPERTY_SELECT)
    .eq('id', propertyId)
    .maybeSingle()

  if (!property) return Response.json({ error: 'That listing could not be found.' }, { status: 404 })
  // Ownership is checked here rather than in the query so the refusal is
  // "not yours" rather than "not found" in the logs.
  if (property.owner_id !== gate.user.id) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  // The home page's own filter. Selling a slot to a listing the home page would
  // drop is selling nothing — see `boostEligibility`.
  const eligibility = boostEligibility(property as unknown as BoostCandidate)
  if (!eligibility.ok) {
    return Response.json({ error: eligibility.reason, fixable: eligibility.fixable }, { status: 409 })
  }

  // Already featured and paid for? Say what they have rather than selling it
  // again. The partial unique index would refuse the insert anyway; this is the
  // version of that refusal a landlord can read.
  const now = new Date()
  const { data: live } = await db
    .from('featured_boosts')
    .select('id, featured_until')
    .eq('property_id', propertyId)
    .eq('status', 'paid')
    .is('featured_expired_at', null)
    .gt('featured_until', now.toISOString())
    .maybeSingle()

  if (live) {
    const days = boostDaysLeft({ featured_until: live.featured_until }, now)
    return Response.json({
      error: `${property.name} is already featured — ${days} day${days === 1 ? '' : 's'} left on it. You can boost it again once that ends.`,
      alreadyActive: true,
    }, { status: 409 })
  }

  const stripe = new Stripe(stripeSecretKey())
  const site = getSiteUrl()

  let priceId: string
  try {
    priceId = await ensureBoostPrice(stripe)
  } catch (err) {
    console.error('[boost] could not resolve the boost price', err)
    return Response.json({ error: 'Payments are temporarily unavailable. Try again shortly.' }, { status: 502 })
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: gate.user.id,
    customer_email: gate.user.email ?? undefined,
    // On the payment intent too, so the webhook can read it without the session.
    payment_intent_data: {
      metadata: { type: 'featured_boost', propertyId, landlordId: gate.user.id },
    },
    metadata: { type: 'featured_boost', propertyId, landlordId: gate.user.id },
    success_url: `${site}/landlord/boost?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${site}/landlord/boost?canceled=1`,
  })

  if (!session.url) {
    return Response.json({ error: 'Could not start checkout. Try again.' }, { status: 502 })
  }

  // The row is written now, before a cent has moved, because the session id is
  // the only thing that ties the money arriving later back to this listing.
  // An abandoned checkout leaves a `pending` row behind for ever; that is
  // intended, and the partial unique index is written so it never blocks a
  // retry.
  const { error: insertErr } = await db.from('featured_boosts').insert({
    property_id: propertyId,
    landlord_id: gate.user.id,
    amount_cents: BOOST_PRICE_CENTS,
    status: 'pending',
    stripe_session_id: session.id,
  })

  if (insertErr) {
    console.error('[boost] could not park the pending boost', insertErr.message)
    return Response.json({
      error: 'Could not start the purchase. Nothing has been charged — try again.',
    }, { status: 500 })
  }

  return Response.json({ url: session.url })
}
