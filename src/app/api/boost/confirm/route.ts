/**
 * Feature the listing the moment the landlord lands back from Stripe.
 *
 * The webhook does this too and is the source of truth for anything that
 * happens later, but a landlord who has just typed in a card number should not
 * watch a spinner until an async event arrives — so the redirect reads the
 * session itself and runs the same `fulfilBoost`. Whichever lands second is a
 * no-op: the claim is a conditional update on `status = 'pending'`.
 *
 * Same shape, and the same reasoning, as /api/stripe/checkout/confirm.
 */
import Stripe from 'stripe'
import { NextRequest } from 'next/server'
import { stripeSecretKey } from '@/lib/stripeEnv'
import { getSiteUrl } from '@/lib/siteUrl'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { boostAdmin, fulfilBoost } from '@/lib/featuredBoostServer'

export async function POST(req: NextRequest) {
  const { sessionId } = (await req.json().catch(() => ({}))) as { sessionId?: string }
  if (!sessionId) return Response.json({ error: 'Missing session' }, { status: 400 })

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const stripe = new Stripe(stripeSecretKey())

  let session: Stripe.Checkout.Session
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId)
  } catch {
    return Response.json({ error: 'That checkout session could not be found.' }, { status: 404 })
  }

  // A session id is a bearer-ish string that ends up in a URL. Refuse to act on
  // somebody else's.
  if (session.client_reference_id !== user.id && session.metadata?.landlordId !== user.id) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (session.metadata?.type !== 'featured_boost') {
    return Response.json({ error: 'That purchase is not a Featured Boost.' }, { status: 400 })
  }

  if (session.payment_status !== 'paid' && session.status !== 'complete') {
    return Response.json({ pending: true })
  }

  const result = await fulfilBoost(boostAdmin(), {
    sessionId: session.id,
    paymentIntentId: typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null,
    site: getSiteUrl(),
  })

  if (!result.ok) return Response.json({ error: result.error }, { status: 500 })

  return Response.json({
    ok: true,
    featuredUntil: result.featuredUntil,
    alreadyActive: result.alreadyActive,
  })
}
