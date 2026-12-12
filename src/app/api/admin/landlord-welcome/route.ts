/**
 * GET /api/admin/landlord-welcome
 *
 * Sends the welcome letter, carrying the founding-landlord introductory rate,
 * to every landlord on the platform. A one-off broadcast, not a cron: there is
 * no schedule behind it and `landlord_welcome_sends` makes a second run a
 * no-op for anyone already reached.
 *
 * ── Who counts as a landlord ──────────────────────────────────────────────
 *
 * Not `profiles.role = 'landlord'` alone, which is the trap this codebase has
 * hit before: the person who actually pays us is frequently `role = 'admin'`,
 * and at least one owner of three properties is filed as `tenant`. Asking the
 * role question gets the wrong answer. So the audience is the union of three
 * facts, any one of which makes somebody a landlord in the only sense that
 * matters here:
 *
 *   • `profiles.role = 'landlord'`  — they said so at signup
 *   • they own a property           — they did it, whatever the role says
 *   • they have a `landlord_plans` row — they have been billed, or nearly
 *
 * ── Who is held back, and why ─────────────────────────────────────────────
 *
 *   • **Opted out.** `email_opt_outs` for this category, checked before every
 *     send. The footer's unsubscribe is the only reason a broadcast like this
 *     is defensible at all.
 *   • **Undeliverable.** Known typo domains, via the shared list. One hard
 *     bounce on a list this size is a 5% bounce rate.
 *   • **Already paying.** This letter is substantially an offer, and mailing
 *     "50% off" to somebody paying full price earns a refund request rather
 *     than a sale. They are the one group with nothing to gain from it.
 *   • **A duplicate human.** Several people hold two or three landlord
 *     accounts on different addresses — the same name appears three times in
 *     `profiles` right now. Three copies of a 2,000-word letter inside a minute
 *     reads as a broken system, so identical names collapse to one send: the
 *     account with properties wins, then the newest.
 *
 * ── The order of operations is the honesty guarantee ──────────────────────
 *
 * The Stripe promotion code is created and verified *before the first email
 * leaves*, and the route refuses to send if it cannot be. An email promising
 * FOUNDING50 must never exist while Stripe would reject FOUNDING50 — the gap
 * between those two events is populated entirely by landlords discovering the
 * discount is not real. For the same reason the route refuses to send after the
 * offer's own deadline has passed.
 *
 * `?dry=1` reports exactly who would get what and renders the mail, touching
 * neither Stripe nor Resend nor the claim table. `?full=1` includes the whole
 * body. `?only=<email>` sends to one address, for a real-inbox proof before the
 * broadcast. `?limit=<n>` caps the batch.
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import Stripe from 'stripe'
import { NextRequest } from 'next/server'
import { getSiteUrl } from '@/lib/siteUrl'
import { stripeSecretKey, stripeMode } from '@/lib/stripeEnv'
import { getPlatformStats } from '@/lib/platformStats'
import { planGrantsAccess } from '@/lib/landlordPlans'
import { looksUndeliverable, firstNameOf } from '@/lib/emailDeliverability'
import {
  INTRO_OFFER,
  offerIsOpen,
  offerDaysLeft,
  offerEndsLabel,
} from '@/lib/landlordIntroOffer'
import { ensureIntroPromotionCode } from '@/lib/landlordIntroOfferServer'
import { renderWelcomeEmail, WELCOME_CATEGORY } from '@/lib/landlordWelcomeEmail'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

const FROM = 'HomeHive <hello@homehive.live>'

/** Which offer this letter carries. A new offer is a new campaign, not a resend. */
const CAMPAIGN = 'founding50_v1'

/** A ceiling per run, so a mistake in the segmentation cannot mail the world. */
const MAX_PER_RUN = 200

type Candidate = {
  landlordId: string
  email: string
  firstName: string
  fullName: string | null
  propertyCount: number
  hiddenCount: number
  ownLeads: number
}

export async function GET(req: NextRequest) {
  const params = new URL(req.url).searchParams
  const authHeader = req.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  const authorised =
    !cronSecret || authHeader === `Bearer ${cronSecret}` || params.get('secret') === cronSecret
  if (!authorised) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const dryRun = params.get('dry') === '1'
  const only = (params.get('only') ?? '').trim().toLowerCase() || null
  const limit = Math.min(Number(params.get('limit')) || MAX_PER_RUN, MAX_PER_RUN)

  if (!dryRun && !process.env.RESEND_API_KEY) {
    return Response.json({ error: 'Email is not configured' }, { status: 500 })
  }

  // The deadline in the copy is the deadline in Stripe. Once it has passed the
  // letter cannot be sent at all, rather than going out with dead urgency.
  if (!offerIsOpen()) {
    return Response.json({
      error: `The ${INTRO_OFFER.name} closed on ${offerEndsLabel()}. Define a new offer and campaign before sending again.`,
    }, { status: 409 })
  }

  const site = getSiteUrl()

  // ── The audience ─────────────────────────────────────────────────────────
  const [{ data: profiles, error: profErr }, { data: plans }, { data: props }, { data: sends }, { data: optOuts }, stats] =
    await Promise.all([
      supabaseAdmin.from('profiles').select('id, email, full_name, role, created_at'),
      supabaseAdmin.from('landlord_plans').select('landlord_id, plan_type, status'),
      supabaseAdmin
        .from('properties')
        .select('id, name, slug, owner_id, owner_plan_active, archived_at')
        .is('archived_at', null),
      supabaseAdmin.from('landlord_welcome_sends').select('landlord_id, campaign').eq('campaign', CAMPAIGN),
      supabaseAdmin.from('email_opt_outs').select('email').eq('category', WELCOME_CATEGORY),
      getPlatformStats(supabaseAdmin),
    ])

  if (profErr) {
    console.error('[landlord-welcome] profile lookup failed', profErr.message)
    return Response.json({ error: 'Lookup failed' }, { status: 500 })
  }

  const planByLandlord = new Map((plans ?? []).map(p => [p.landlord_id, p]))
  const optedOut = new Set((optOuts ?? []).map(o => (o.email ?? '').toLowerCase()))
  const alreadySent = new Set((sends ?? []).map(s => s.landlord_id))

  const propsByOwner = new Map<string, { slug: string | null; visible: boolean }[]>()
  for (const p of props ?? []) {
    const list = propsByOwner.get(p.owner_id) ?? []
    list.push({ slug: p.slug, visible: !!p.owner_plan_active })
    propsByOwner.set(p.owner_id, list)
  }

  // Their own inquiries, so the letter can say what is already waiting. `leads`
  // holds the property *slug* as text — there is no property_id on that table.
  const slugs = (props ?? []).map(p => p.slug).filter((s): s is string => !!s)
  const leadsBySlug = new Map<string, number>()
  if (slugs.length > 0) {
    const { data: leads } = await supabaseAdmin.from('leads').select('property').in('property', slugs)
    for (const l of leads ?? []) {
      const key = (l.property ?? '').toLowerCase()
      if (key) leadsBySlug.set(key, (leadsBySlug.get(key) ?? 0) + 1)
    }
  }

  const skipped: Record<string, number> = {}
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1 }

  const candidates: Candidate[] = []

  for (const p of profiles ?? []) {
    const email = ((p.email as string | null) ?? '').trim().toLowerCase()
    if (!email) { continue }

    const owned = propsByOwner.get(p.id) ?? []
    const plan = planByLandlord.get(p.id)

    // Role is not the question — owning a property or holding a plan row makes
    // somebody a landlord regardless of what their profile says.
    const isLandlord = p.role === 'landlord' || owned.length > 0 || !!plan
    if (!isLandlord) continue

    if (alreadySent.has(p.id)) { skip('already received this campaign'); continue }
    if (optedOut.has(email)) { skip('opted out'); continue }
    if (looksUndeliverable(email)) {
      console.warn('[landlord-welcome] skipping undeliverable address', email)
      skip('undeliverable address')
      continue
    }
    if (planGrantsAccess(plan?.plan_type, plan?.status)) { skip('already on a paid plan'); continue }

    candidates.push({
      landlordId: p.id,
      email,
      firstName: firstNameOf(p.full_name as string | null, email),
      fullName: ((p.full_name as string | null) ?? '').trim() || null,
      propertyCount: owned.length,
      hiddenCount: owned.filter(o => !o.visible).length,
      ownLeads: owned.reduce((s, o) => s + (o.slug ? leadsBySlug.get(o.slug.toLowerCase()) ?? 0 : 0), 0),
    })
  }

  // ── One letter per human ─────────────────────────────────────────────────
  //
  // Same name, different addresses, three accounts. Collapsed to the account
  // that has properties — that is the one whose portal the letter describes —
  // and otherwise the one with the most inquiries waiting. Anyone without a
  // name on their profile is never collapsed: an empty name is not evidence of
  // being the same person as another empty name.
  const byPerson = new Map<string, Candidate>()
  const deduped: Candidate[] = []
  for (const c of candidates) {
    const key = c.fullName ? c.fullName.toLowerCase().replace(/\s+/g, ' ') : null
    if (!key) { deduped.push(c); continue }
    const held = byPerson.get(key)
    if (!held) { byPerson.set(key, c); continue }
    const better =
      c.propertyCount !== held.propertyCount
        ? c.propertyCount > held.propertyCount
        : c.ownLeads > held.ownLeads
    if (better) byPerson.set(key, c)
    skip('duplicate account for the same person')
  }
  const audience = [...deduped, ...byPerson.values()]

  const targeted = only ? audience.filter(c => c.email === only) : audience
  if (only && targeted.length === 0) {
    return Response.json({
      error: `${only} is not in the audience — it may be opted out, already sent, on a paid plan, or not a landlord.`,
      audienceSize: audience.length,
    }, { status: 404 })
  }

  const batch = targeted.slice(0, limit)
  // Fixed once, so every figure in one broadcast is judged against the same day.
  const now = new Date()

  const offerSummary = {
    name: INTRO_OFFER.name,
    code: INTRO_OFFER.code,
    percentOff: INTRO_OFFER.percentOff,
    months: INTRO_OFFER.months,
    endsOn: INTRO_OFFER.endsOn,
    daysLeft: offerDaysLeft(now),
    stripeMode: stripeMode(),
  }

  // ── Dry run: touch nothing ───────────────────────────────────────────────
  if (dryRun) {
    let codeState: unknown = 'not checked (no Stripe key in this environment)'
    try {
      const state = await ensureIntroPromotionCode(new Stripe(stripeSecretKey()), { createIfMissing: false })
      codeState = state.promotionCodeId
        ? { exists: true, promotionCodeId: state.promotionCodeId }
        : { exists: false, note: 'would be created in Stripe before the first send' }
    } catch (err) {
      codeState = { error: err instanceof Error ? err.message : String(err) }
    }

    return Response.json({
      ok: true,
      dryRun: true,
      campaign: CAMPAIGN,
      offer: offerSummary,
      stripePromotionCode: codeState,
      stats,
      audienceSize: audience.length,
      wouldSend: batch.length,
      heldBack: targeted.length - batch.length,
      skipped,
      preview: batch.map(c => {
        const { subject, html } = renderWelcomeEmail({ ...c, to: c.email, site, stats, now })
        return {
          email: c.email,
          firstName: c.firstName,
          propertyCount: c.propertyCount,
          hiddenCount: c.hiddenCount,
          ownLeads: c.ownLeads,
          subject,
          bytes: html.length,
          html: params.get('full') === '1' ? html : `${html.slice(0, 300)}…`,
        }
      }),
    })
  }

  // ── Make the offer real before a word of it is sent ──────────────────────
  let promotionCodeId: string
  let promotionCodeCreated = false
  try {
    const state = await ensureIntroPromotionCode(new Stripe(stripeSecretKey()))
    if (!state.promotionCodeId) throw new Error('No promotion code id came back from Stripe')
    promotionCodeId = state.promotionCodeId
    promotionCodeCreated = state.created
  } catch (err) {
    console.error('[landlord-welcome] refusing to send — the discount is not live in Stripe', err)
    return Response.json({
      error:
        'Refusing to send: the promotion code behind the offer could not be confirmed in Stripe, ' +
        'and the letter promises it. ' + (err instanceof Error ? err.message : String(err)),
      stripeMode: stripeMode(),
    }, { status: 502 })
  }

  const resend = new Resend(process.env.RESEND_API_KEY!)
  let sent = 0
  const failures: string[] = []

  for (const c of batch) {
    const { subject, html } = renderWelcomeEmail({ ...c, to: c.email, site, stats, now })

    // Claim first, send second. The other order re-sends on any crash between
    // the two, and a duplicate letter is worse than a missed one — a loser in a
    // race hits the unique constraint and skips.
    const { error: claimErr } = await supabaseAdmin
      .from('landlord_welcome_sends')
      .insert({
        landlord_id: c.landlordId,
        campaign: CAMPAIGN,
        email: c.email,
        subject,
        offer_code: INTRO_OFFER.code,
      })

    if (claimErr) {
      if (claimErr.code !== '23505') {   // unique violation: another run has it
        console.error('[landlord-welcome] claim failed', c.email, claimErr.message)
        failures.push(c.email)
      }
      continue
    }

    try {
      const unsub = unsubscribeUrl(site, c.email, WELCOME_CATEGORY)
      await resend.emails.send({
        from: FROM,
        to: c.email,
        subject,
        html,
        // Replies come to a person. The letter invites one, and inviting a
        // reply to a no-reply address is the fastest way to undo its tone.
        replyTo: 'landlord@homehive.live',
        headers: {
          'List-Unsubscribe': `<${unsub}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      })
      sent++
      console.log('[landlord-welcome] sent to', c.email)
    } catch (err) {
      // The claim stays: a landlord who misses this because Resend was down is
      // not worth risking a duplicate over.
      console.error('[landlord-welcome] send failed', c.email, err)
      failures.push(c.email)
    }
  }

  return Response.json({
    ok: true,
    campaign: CAMPAIGN,
    offer: offerSummary,
    promotionCodeId,
    promotionCodeCreated,
    audienceSize: audience.length,
    sent,
    failed: failures.length,
    failures,
    skipped,
    heldBack: targeted.length - batch.length,
  })
}
