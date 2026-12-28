/**
 * The server half of Featured Boost: Stripe, Supabase, and the one function
 * that turns a cleared payment into a featured listing.
 *
 * Server-only. Imported by API routes and the expiry cron, never by a page.
 */
import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@supabase/supabase-js'
import {
  BOOST_LOOKUP_KEY,
  BOOST_PRICE_CENTS,
  BOOST_DAYS,
  BOOST_SPOTLIGHT_CATEGORY,
  boostWindow,
} from '@/lib/featuredBoost'
import {
  BOOST_SENDER,
  renderBoostReceiptEmail,
  type BoostListing,
} from '@/lib/featuredBoostEmails'
import { buildCommunityAudience } from '@/lib/communityAudience'
import { notifyAdminPurchase } from '@/lib/purchaseNotify'
import { firstNameOf } from '@/lib/emailDeliverability'

/** The service-role client every boost write goes through. */
export function boostAdmin(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  )
}

/**
 * An untyped Supabase row.
 *
 * PostgREST hands back a different shape per select and this codebase has no
 * generated types, so the rows these helpers take are structurally unknown.
 * Named once with the lint exemption attached rather than spelled as `any` at
 * a dozen call sites — the honesty is the same and there is one place to
 * replace when generated types arrive.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

/** The columns `boostEligibility` and the emails need, in one select. */
export const BOOST_PROPERTY_SELECT = `
  id, slug, name, address, price, beds, baths, available, asu_distance,
  available_from, is_active, admin_status, is_test, archived_at, is_featured,
  listing_status, marketing_enabled, show_when_rented, owner_id, created_at,
  property_images ( url, position, room_id )
`

/**
 * The listing, in the shape the email templates accept.
 *
 * The hero image follows the same rule as the public cards: a general photo
 * first, any photo second, and null rather than a placeholder — `emailShell`
 * drops the hero block entirely when there is no image, which is better in an
 * inbox than a broken one.
 */
export function toBoostListing(row: Row): BoostListing {
  const images = [...(row.property_images ?? [])]
  const general = images.filter(i => i.room_id == null).sort((a, b) => a.position - b.position)
  const any = images.sort((a, b) => a.position - b.position)
  return {
    name: (row.name as string | null) ?? 'This listing',
    slug: (row.slug as string | null) ?? '',
    address: (row.address as string | null) ?? null,
    price: (row.price as number | null) ?? null,
    beds: (row.beds as number | null) ?? null,
    baths: (row.baths as number | null) ?? null,
    available: (row.available as number | null) ?? null,
    asuDistance: (row.asu_distance as number | null) ?? null,
    availableFrom: (row.available_from as string | null) ?? null,
    imageUrl: general[0]?.url ?? any[0]?.url ?? null,
  }
}

/**
 * The Stripe price for a boost, created on first use.
 *
 * One-time, not recurring — the difference that matters downstream, because a
 * `mode: 'payment'` Checkout Session produces no subscription and so never
 * touches `landlord_plans`. A boost must never look like a plan: an owner on
 * the free tier who buys one still has no plan, and their leads stay gated
 * exactly as before.
 */
export async function ensureBoostPrice(stripe: Stripe): Promise<string> {
  const existing = await stripe.prices.list({
    lookup_keys: [BOOST_LOOKUP_KEY],
    active: true,
    limit: 1,
  })
  if (existing.data[0]) return existing.data[0].id

  const products = await stripe.products.search({
    query: `metadata['homehive_product']:'featured_boost'`,
    limit: 1,
  })
  const product =
    products.data[0] ??
    (await stripe.products.create({
      name: 'HomeHive Featured Boost',
      description: `${BOOST_DAYS} days on the HomeHive home page, one email to students looking near ASU, and a pinned post in the ASU housing groups.`,
      metadata: { homehive_product: 'featured_boost' },
    }))

  const price = await stripe.prices.create({
    product: product.id,
    currency: 'usd',
    unit_amount: BOOST_PRICE_CENTS,
    lookup_key: BOOST_LOOKUP_KEY,
    metadata: { homehive_product: 'featured_boost' },
  })
  return price.id
}

/** The end of a boost window, in the timezone the platform bills in. */
function boostUntilLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', {
    timeZone: 'America/Phoenix', month: 'short', day: 'numeric', year: 'numeric',
  })
}

export type ActivationResult =
  | { ok: true; boostId: string; propertyId: string; featuredUntil: string; alreadyActive: boolean }
  | { ok: false; error: string }

/**
 * Turn a cleared payment into a featured listing. Idempotent.
 *
 * ── Why idempotency is the whole design here ──────────────────────────────
 *
 * Three different things call this with the same session: the success redirect
 * (so the landlord sees their listing featured before the spinner stops), the
 * `checkout.session.completed` webhook (the backstop for the landlord who
 * closes the tab), and a retried webhook (Stripe retries on any non-2xx). Two
 * of those will usually arrive within a second of each other.
 *
 * So the write is a conditional update — `status = 'pending'` in the WHERE — and
 * the loser gets zero rows back and reports the row as already active rather
 * than featuring it twice, stamping a second `paid_at`, or queueing a second
 * student email. The `featured_boosts_one_active` index is the floor under
 * that, not the mechanism.
 *
 * The order is deliberate: settle the boost row first, feature the listing
 * second. The other order can leave a listing featured with no paid row behind
 * it, which is a free home-page slot that nothing will ever expire.
 */
export async function activateBoost(
  db: SupabaseClient,
  opts: {
    sessionId: string
    paymentIntentId?: string | null
    /** When Stripe says the money cleared. Defaults to now. */
    paidAt?: Date
  },
): Promise<ActivationResult> {
  const { data: existing, error: readErr } = await db
    .from('featured_boosts')
    .select('id, property_id, status, featured_until, amount_cents')
    .eq('stripe_session_id', opts.sessionId)
    .maybeSingle()

  if (readErr) {
    console.error('[boost] could not read the boost for session', opts.sessionId, readErr.message)
    return { ok: false, error: 'Could not read the purchase.' }
  }
  if (!existing) {
    // A session with no row is a payment we cannot attribute to a listing.
    // Loud, because it means money arrived and nobody got anything for it.
    console.error('[boost] no boost row for Stripe session', opts.sessionId)
    return { ok: false, error: 'That purchase could not be matched to a listing.' }
  }

  if (existing.status === 'refunded') {
    return { ok: false, error: 'That purchase was refunded.' }
  }

  const paidAt = opts.paidAt ?? new Date()
  const window = boostWindow(paidAt)

  // The claim. Only a row still `pending` becomes `paid`, and only once.
  const { data: claimed, error: claimErr } = await db
    .from('featured_boosts')
    .update({
      status: 'paid',
      paid_at: paidAt.toISOString(),
      stripe_payment_intent_id: opts.paymentIntentId ?? null,
      featured_from: window.from,
      featured_until: window.until,
      email_status: 'queued',
      social_status: 'todo',
    })
    .eq('id', existing.id)
    .eq('status', 'pending')
    .select('id, property_id, featured_until')
    .maybeSingle()

  if (claimErr) {
    console.error('[boost] claim failed', existing.id, claimErr.message)
    return { ok: false, error: 'Could not record the purchase.' }
  }

  if (!claimed) {
    // Somebody else settled it. Report the live window rather than redoing it.
    return {
      ok: true,
      boostId: existing.id,
      propertyId: existing.property_id,
      featuredUntil: existing.featured_until ?? window.until,
      alreadyActive: true,
    }
  }

  // Now the thing they actually bought. Written through the service role, which
  // is the only role the `guard_is_featured` trigger lets near this column.
  const { error: featureErr } = await db
    .from('properties')
    .update({ is_featured: true })
    .eq('id', claimed.property_id)

  if (featureErr) {
    // The money is recorded and the slot is not. Loud: this is the one failure
    // that needs a human, and the receipt email must not claim otherwise.
    console.error('[boost] PAID BUT NOT FEATURED', claimed.id, claimed.property_id, featureErr.message)
    // "We have been alerted" is a promise, so keep it. The landlord's own
    // receipt is never sent down this path, which makes this email the only
    // thing standing between a paid boost and nobody noticing.
    await notifyAdminPurchase({
      kind: 'Featured Boost',
      flavour: 'failed',
      what: 'a Featured Boost that was paid for but could not be featured',
      amountCents: Number(existing.amount_cents ?? BOOST_PRICE_CENTS),
      buyer: { role: 'Landlord' },
      rows: [
        { label: 'Property', value: claimed.property_id },
        { label: 'Boost', value: claimed.id },
        { label: 'Needs', value: `is_featured could not be set — ${featureErr.message}` },
      ],
      reference: opts.paymentIntentId ?? opts.sessionId,
      ctaLabel: 'Open the boost queue',
      ctaPath: '/admin/featured',
    })
    return { ok: false, error: 'The payment went through but the listing could not be featured. We have been alerted.' }
  }

  return {
    ok: true,
    boostId: claimed.id,
    propertyId: claimed.property_id,
    featuredUntil: claimed.featured_until ?? window.until,
    alreadyActive: false,
  }
}

/**
 * Activate, then tell the landlord — the whole post-payment path, in one call.
 *
 * Both callers (the success redirect and the webhook) want exactly this, and
 * the receipt must be sent by whichever of them won the claim, never by both.
 * `alreadyActive` is what decides: the loser activated nothing and so sends
 * nothing.
 *
 * A failed receipt never fails the activation. The landlord's listing is on the
 * home page either way, and the queue row an admin is about to read is the
 * durable record — an email that did not send is recoverable from there, a slot
 * that was never granted is not.
 */
export async function fulfilBoost(
  db: SupabaseClient,
  opts: { sessionId: string; paymentIntentId?: string | null; paidAt?: Date; site: string },
): Promise<ActivationResult & { receiptSent?: boolean }> {
  const activation = await activateBoost(db, opts)
  if (!activation.ok || activation.alreadyActive) return activation

  let receiptSent = false
  // Hoisted so the admin notice below can name the landlord and the listing
  // even when the landlord's own receipt could not be sent — "paid but we could
  // not write to them" is exactly the case an admin needs told about.
  let landlord: { email: string | null; full_name: string | null } | null = null
  let listing: BoostListing | null = null
  let paidCents: number | null = null

  try {
    const [{ data: boost }, audience] = await Promise.all([
      db.from('featured_boosts')
        .select('id, landlord_id, featured_until, property_id, amount_cents')
        .eq('id', activation.boostId).single(),
      buildCommunityAudience(db, BOOST_SPOTLIGHT_CATEGORY),
    ])
    if (!boost) throw new Error('boost row vanished between activation and receipt')
    paidCents = Number(boost.amount_cents ?? BOOST_PRICE_CENTS)

    const [{ data: property }, { data: profile }] = await Promise.all([
      db.from('properties').select(BOOST_PROPERTY_SELECT).eq('id', boost.property_id).single(),
      db.from('profiles').select('email, full_name').eq('id', boost.landlord_id).maybeSingle(),
    ])
    landlord = {
      email: (profile?.email as string | null) ?? null,
      full_name: (profile?.full_name as string | null) ?? null,
    }
    listing = toBoostListing(property ?? {})

    const to = ((profile?.email as string | null) ?? '').trim().toLowerCase()
    if (!to) throw new Error('no address on the landlord profile')
    if (!process.env.RESEND_API_KEY) throw new Error('email is not configured')

    const { subject, html } = renderBoostReceiptEmail({
      to,
      firstName: firstNameOf(profile?.full_name as string | null, to),
      listing,
      site: opts.site,
      featuredUntil: activation.featuredUntil,
      audienceSize: audience.members.length,
    })

    const { Resend } = await import('resend')
    await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: BOOST_SENDER.from,
      to,
      subject,
      html,
      replyTo: BOOST_SENDER.replyTo,
    })
    receiptSent = true
  } catch (err) {
    console.error('[boost] receipt email failed for', activation.boostId, err)
  }

  // The admin's copy of the sale. Sent from here rather than from either route
  // because this is the one place that runs exactly once per boost — the claim
  // in `activateBoost` already decided which caller got this far.
  await notifyAdminPurchase({
    kind: 'Featured Boost',
    what: `${BOOST_DAYS} days on the home page for ${listing?.name ?? 'a listing'}`,
    amountCents: paidCents ?? BOOST_PRICE_CENTS,
    buyer: { role: 'Landlord', name: landlord?.full_name ?? null, email: landlord?.email ?? null },
    rows: [
      { label: 'Listing', value: listing?.slug ? `/homes/${listing.slug}` : activation.propertyId },
      { label: 'Featured until', value: boostUntilLabel(activation.featuredUntil) },
      // The admin queue has a post to write and an email to approve, so say
      // whether the landlord has already been told what they bought.
      { label: 'Receipt', value: receiptSent ? 'Sent to the landlord' : 'NOT sent — see the log' },
    ],
    reference: opts.paymentIntentId ?? opts.sessionId,
    ctaLabel: 'Open the boost queue',
    ctaPath: '/admin/featured',
  })

  return { ...activation, receiptSent }
}

export type ExpiryResult = {
  expired: number
  unfeatured: number
  kept: number
  failures: string[]
}

/**
 * Take expired boosts back off the shelf.
 *
 * Two things stop this from undoing somebody else's work:
 *
 *   • A listing is only unfeatured when it has **no other live paid boost**.
 *     A landlord who buys a second boost while the first is running keeps their
 *     slot when the first window closes.
 *   • `featured_expired_at` is stamped whether or not the flag was cleared, so
 *     an admin who re-features the listing editorially afterwards is not
 *     fighting this cron on its next run.
 *
 * It never writes `is_featured = false` on a listing that was never boosted —
 * the query starts from boosts, not from properties, so the editorial stars on
 * `/admin/properties` are untouched.
 */
export async function expireBoosts(db: SupabaseClient, now: Date = new Date()): Promise<ExpiryResult> {
  const { data: due, error } = await db
    .from('featured_boosts')
    .select('id, property_id, featured_until')
    .eq('status', 'paid')
    .is('featured_expired_at', null)
    .lt('featured_until', now.toISOString())

  if (error) {
    console.error('[boost] expiry read failed', error.message)
    return { expired: 0, unfeatured: 0, kept: 0, failures: ['read failed'] }
  }

  const result: ExpiryResult = { expired: 0, unfeatured: 0, kept: 0, failures: [] }

  for (const b of due ?? []) {
    // Is anything else still paying for this slot?
    const { count } = await db
      .from('featured_boosts')
      .select('id', { count: 'exact', head: true })
      .eq('property_id', b.property_id)
      .eq('status', 'paid')
      .is('featured_expired_at', null)
      .neq('id', b.id)
      .gt('featured_until', now.toISOString())

    if (!count) {
      const { error: offErr } = await db
        .from('properties')
        .update({ is_featured: false })
        .eq('id', b.property_id)
      if (offErr) {
        console.error('[boost] could not unfeature', b.property_id, offErr.message)
        result.failures.push(b.property_id)
        continue   // leave the stamp off, so the next run retries
      }
      result.unfeatured++
    } else {
      result.kept++
    }

    const { error: stampErr } = await db
      .from('featured_boosts')
      .update({ featured_expired_at: now.toISOString() })
      .eq('id', b.id)
    if (stampErr) {
      console.error('[boost] could not stamp expiry', b.id, stampErr.message)
      result.failures.push(b.id)
      continue
    }
    result.expired++
  }

  return result
}
