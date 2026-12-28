/**
 * GET /api/admin/featured-boost-offer
 *
 * The broadcast that sells Featured Boost to every landlord who put a listing
 * up in the last `OFFER_WINDOW_DAYS` days.
 *
 * ── Why that window, and not everybody ────────────────────────────────────
 *
 * A landlord who listed last week is in the one state this offer answers:
 * their place is live, nobody has found it yet, and they are still checking.
 * Somebody who listed in March has either let the place or stopped opening our
 * email, and mailing them an offer about a listing they have forgotten is how
 * a sending domain earns its first spam complaints. So the audience is the
 * recent, the live, and nobody else.
 *
 * ── Who is held back, and why ─────────────────────────────────────────────
 *
 *   • **Opted out.** `email_opt_outs` for `featured_boost_offer`, checked
 *     before every send. The footer's one-click unsubscribe is the only reason
 *     a broadcast like this is defensible at all.
 *   • **Already boosted.** Somebody with a live slot is being sold a thing
 *     they are currently using.
 *   • **Nothing boostable.** The pitch names a specific listing, so a landlord
 *     with no listing the home page would show has nothing to be pitched. The
 *     eligibility check is the home page's own filter — see `boostEligibility`.
 *   • **Undeliverable.** Known typo domains, via the shared list.
 *   • **Already sent this campaign.** `featured_boost_offer_sends`, which is
 *     what makes a re-run after a half-finished batch safe.
 *
 * `?dry=1` reports exactly who would get what and renders the mail, touching
 * neither Resend nor the claim table. `?full=1` includes the whole body.
 * `?only=<email>` sends to one address for a real-inbox proof. `?limit=<n>`
 * caps the batch.
 *
 * Modelled closely on /api/admin/landlord-welcome, deliberately: that route is
 * the one broadcast in this codebase that has been through a real send, and
 * the order of operations in it — claim first, send second — is the part worth
 * copying.
 */
import { NextRequest } from 'next/server'
import { Resend } from 'resend'
import { getSiteUrl } from '@/lib/siteUrl'
import { getPlatformStats } from '@/lib/platformStats'
import { looksUndeliverable, firstNameOf } from '@/lib/emailDeliverability'
import { logEmail } from '@/lib/emailLog'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'
import {
  BOOST_OFFER_CAMPAIGN,
  BOOST_OFFER_CATEGORY,
  OFFER_WINDOW_DAYS,
  boostEligibility,
  type BoostCandidate,
} from '@/lib/featuredBoost'
import {
  boostAdmin,
  BOOST_PROPERTY_SELECT,
  toBoostListing,
  type Row,
} from '@/lib/featuredBoostServer'
import { BOOST_SENDER, renderBoostOfferEmail, type BoostListing } from '@/lib/featuredBoostEmails'

const db = boostAdmin()

/** A ceiling per run, so a mistake in the segmentation cannot mail the world. */
const MAX_PER_RUN = 300

type Candidate = {
  landlordId: string
  propertyId: string
  email: string
  firstName: string
  listing: BoostListing
  otherListings: number
  /** Whole days since they put this listing up. Decides the opening line. */
  listedDaysAgo: number | null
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
  const windowDays = Math.max(1, Number(params.get('days')) || OFFER_WINDOW_DAYS)

  if (!dryRun && !process.env.RESEND_API_KEY) {
    return Response.json({ error: 'Email is not configured' }, { status: 500 })
  }

  const site = getSiteUrl()
  const now = new Date()
  const since = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000).toISOString()

  const [{ data: props, error: propErr }, { data: sends }, { data: optOuts }, { data: liveBoosts }, stats] =
    await Promise.all([
      db.from('properties').select(BOOST_PROPERTY_SELECT).gte('created_at', since),
      db.from('featured_boost_offer_sends').select('landlord_id').eq('campaign', BOOST_OFFER_CAMPAIGN),
      db.from('email_opt_outs').select('email').eq('category', BOOST_OFFER_CATEGORY),
      db.from('featured_boosts')
        .select('landlord_id, property_id')
        .eq('status', 'paid')
        .is('featured_expired_at', null)
        .gt('featured_until', now.toISOString()),
      getPlatformStats(db),
    ])

  if (propErr) {
    console.error('[boost offer] listing lookup failed', propErr.message)
    return Response.json({ error: 'Lookup failed' }, { status: 500 })
  }

  const optedOut = new Set((optOuts ?? []).map(o => (o.email ?? '').toLowerCase()))
  const alreadySent = new Set((sends ?? []).map(s => s.landlord_id as string))
  const boostedLandlords = new Set((liveBoosts ?? []).map(b => b.landlord_id as string))

  const skipped: Record<string, number> = {}
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1 }

  // Eligible listings per owner. The pitch is built around one of them — the
  // newest, since that is the one they are still thinking about — and the
  // count of the rest is mentioned so the email covers a portfolio without
  // pretending to be about all of it.
  const byOwner = new Map<string, Row[]>()
  for (const p of props ?? []) {
    const ownerId = p.owner_id as string | null
    if (!ownerId) continue
    const eligibility = boostEligibility(p as unknown as BoostCandidate)
    if (!eligibility.ok) { skip(`listing not boostable: ${eligibility.reason}`); continue }
    const list = byOwner.get(ownerId) ?? []
    list.push(p as Row)
    byOwner.set(ownerId, list)
  }

  // One profile read for the owners that survived, rather than the whole table.
  const ownerIds = [...byOwner.keys()]
  const { data: profiles } = ownerIds.length
    ? await db.from('profiles').select('id, email, full_name').in('id', ownerIds)
    : { data: [] as Row[] }
  const profileById = new Map((profiles ?? []).map(p => [p.id as string, p]))

  const candidates: Candidate[] = []

  for (const [landlordId, listings] of byOwner) {
    if (alreadySent.has(landlordId)) { skip('already received this campaign'); continue }
    if (boostedLandlords.has(landlordId)) { skip('already has a live boost'); continue }

    const profile = profileById.get(landlordId)
    const email = ((profile?.email as string | null) ?? '').trim().toLowerCase()
    if (!email) { skip('no address on file'); continue }
    if (optedOut.has(email)) { skip('opted out'); continue }
    if (looksUndeliverable(email)) {
      console.warn('[boost offer] skipping undeliverable address', email)
      skip('undeliverable address')
      continue
    }

    const newest = [...listings].sort((a, b) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0]

    const listedAt = newest.created_at ? new Date(String(newest.created_at)) : null
    const listedDaysAgo = listedAt && !Number.isNaN(listedAt.getTime())
      ? Math.floor((now.getTime() - listedAt.getTime()) / 86_400_000)
      : null

    candidates.push({
      landlordId,
      propertyId: newest.id as string,
      email,
      firstName: firstNameOf(profile?.full_name as string | null, email),
      listing: toBoostListing(newest),
      otherListings: listings.length - 1,
      listedDaysAgo,
    })
  }

  const targeted = only ? candidates.filter(c => c.email === only) : candidates
  if (only && targeted.length === 0) {
    return Response.json({
      error:
        `${only} is not in the audience — they may be opted out, already sent, already boosted, ` +
        `or have no listing the home page would show.`,
      audienceSize: candidates.length,
    }, { status: 404 })
  }

  const batch = targeted.slice(0, limit)

  // ── Dry run: touch nothing ───────────────────────────────────────────────
  if (dryRun) {
    return Response.json({
      ok: true,
      dryRun: true,
      campaign: BOOST_OFFER_CAMPAIGN,
      windowDays,
      stats,
      audienceSize: candidates.length,
      wouldSend: batch.length,
      heldBack: targeted.length - batch.length,
      skipped,
      preview: batch.map(c => {
        const { subject, html } = renderBoostOfferEmail({ ...c, to: c.email, site, stats })
        return {
          email: c.email,
          firstName: c.firstName,
          listing: c.listing.name,
          // Surfaced so a dry run shows which opener each recipient gets
          // without having to read every rendered body.
          listedDaysAgo: c.listedDaysAgo,
          otherListings: c.otherListings,
          subject,
          bytes: html.length,
          html: params.get('full') === '1' ? html : `${html.slice(0, 300)}…`,
        }
      }),
    })
  }

  const resend = new Resend(process.env.RESEND_API_KEY!)
  let sent = 0
  const failures: string[] = []

  for (const c of batch) {
    const { subject, html } = renderBoostOfferEmail({ ...c, to: c.email, site, stats })

    // Claim first, send second. The other order re-sends on any crash between
    // the two, and a duplicate pitch is worse than a missed one — a loser in a
    // race hits the unique constraint and skips.
    const { error: claimErr } = await db.from('featured_boost_offer_sends').insert({
      landlord_id: c.landlordId,
      campaign: BOOST_OFFER_CAMPAIGN,
      email: c.email,
      subject,
      property_id: c.propertyId,
    })

    if (claimErr) {
      if (claimErr.code !== '23505') {   // unique violation: another run has it
        console.error('[boost offer] claim failed', c.email, claimErr.message)
        failures.push(c.email)
      }
      continue
    }

    try {
      const unsub = unsubscribeUrl(site, c.email, BOOST_OFFER_CATEGORY)
      await resend.emails.send({
        from: BOOST_SENDER.from,
        to: c.email,
        subject,
        html,
        replyTo: BOOST_SENDER.replyTo,
        headers: {
          'List-Unsubscribe': `<${unsub}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      })
      await logEmail(null, 'featured_boost_offer', subject, c.email, {
        campaign: BOOST_OFFER_CAMPAIGN,
        propertyId: c.propertyId,
      })
      sent++
      console.log('[boost offer] sent to', c.email)
    } catch (err) {
      // The claim stays: a landlord who misses this because Resend was down is
      // not worth risking a duplicate over.
      console.error('[boost offer] send failed', c.email, err)
      failures.push(c.email)
    }
  }

  return Response.json({
    ok: true,
    campaign: BOOST_OFFER_CAMPAIGN,
    windowDays,
    audienceSize: candidates.length,
    sent,
    failed: failures.length,
    failures,
    skipped,
    heldBack: targeted.length - batch.length,
  })
}
