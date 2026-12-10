/**
 * Send a landlord their share kit — or preview it without sending.
 *
 * `GET  ?landlordId=…` renders the exact email and says whether it may be sent.
 * `POST { landlordId }` sends it and logs the send.
 *
 * A preview that is a different code path from the send is a preview that lies,
 * so both build the message through `buildKit` below and the POST differs only
 * in handing the result to Resend.
 *
 * ── The three things that stop this being spam ────────────────────────────────
 *
 *   1. `email_opt_outs` is checked here, before anything is built, under this
 *      feature's own category — a landlord stopping share kits keeps every
 *      transactional email about their tenancy.
 *   2. `growth_share_sends` is the cooldown. `landlordReach` will not offer a
 *      resend inside SHARE_KIT_COOLDOWN_DAYS, and this route re-checks rather
 *      than trusting the client that called it.
 *   3. Every send carries a signed one-click unsubscribe plus the
 *      `List-Unsubscribe` headers, so a recipient reaches for their mail
 *      client's own button instead of the spam button.
 */
import { Resend } from 'resend'
import { requireAdmin, growthAdmin, publicListings } from '../_guard'
import {
  shareKitHtml, shareKitText, shareKitSubject, SHARE_KIT_CATEGORY,
  type ShareKitListing,
} from '@/lib/landlordShareKitEmail'
import { buildCopyBlocks, factLine, type KitListing } from '@/lib/distributionKits'
import {
  channelById, campaignSlug, shortCodeOf, destinationPath, shortUrl, buildTrackedUrl,
} from '@/lib/growthLinks'
import { SHARE_KIT_COOLDOWN_DAYS } from '@/lib/landlordReach'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'
import { getSiteUrl } from '@/lib/siteUrl'
import { billingToday } from '@/lib/rentPayments'

const resend = new Resend(process.env.RESEND_API_KEY!)
const FROM = 'HomeHive <hello@homehive.live>'
/** The channel a landlord's own sharing is attributed to. */
const KIT_CHANNEL = 'partner'
const WINDOW_DAYS = 30

type Blocked = { blocked: string }

type Kit = {
  email: string
  subject: string
  html: string
  text: string
  unsub: string
  listings: ShareKitListing[]
}

/**
 * Build the kit, or say why it cannot be built.
 *
 * Minting a campaign per listing is a write, which is why the preview does it
 * too: a preview that showed a link the send would not use would be worthless,
 * and a campaign with no mail behind it costs nothing but a row.
 */
async function buildKit(landlordId: string, userId: string): Promise<Kit | Blocked> {
  const { data: profile } = await growthAdmin
    .from('profiles')
    .select('id, email, full_name')
    .eq('id', landlordId)
    .maybeSingle<{ id: string; email: string | null; full_name: string | null }>()

  if (!profile) return { blocked: 'No such landlord.' }
  if (!profile.email) return { blocked: 'That landlord has no email address on file.' }

  const { data: optOut } = await growthAdmin
    .from('email_opt_outs')
    .select('email')
    .eq('category', SHARE_KIT_CATEGORY)
    .ilike('email', profile.email)
    .maybeSingle()
  if (optOut) return { blocked: 'That landlord has unsubscribed from share kits.' }

  const { data: listings } = await publicListings(`
    id, slug, name, price, beds, baths, asu_distance, rental_mode,
    available, utilities_included, available_from
  `)
    .eq('landlord_id', landlordId)
    .order('name')
    .returns<Array<KitListing & { id: string }>>()

  if (!listings?.length) {
    return { blocked: 'That landlord has no publicly visible listing to share.' }
  }

  const site = getSiteUrl()
  const channel = channelById(KIT_CHANNEL)
  const today = billingToday()
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString()

  const [viewsRes, leadsRes] = await Promise.all([
    growthAdmin
      .from('property_page_views')
      .select('property_slug')
      .in('property_slug', listings.map(l => l.slug))
      .gte('created_at', since)
      .limit(20_000),
    growthAdmin
      .from('leads')
      .select('property')
      .in('property', listings.map(l => l.slug))
      .gte('created_at', since)
      .limit(5_000),
  ])

  const countBy = (rows: Array<Record<string, unknown>>, key: string) => {
    const map = new Map<string, number>()
    for (const row of rows) {
      const k = String(row[key] ?? '').toLowerCase()
      if (k) map.set(k, (map.get(k) ?? 0) + 1)
    }
    return map
  }
  const viewsBySlug = countBy(viewsRes.data ?? [], 'property_slug')
  const leadsBySlug = countBy(leadsRes.data ?? [], 'property')

  const kitListings: ShareKitListing[] = []
  for (const listing of listings) {
    const label = `Landlord share · ${listing.name}`
    const utm_campaign = campaignSlug({ label, channel: channel.id, today })

    // Reused when it already exists: a landlord sent a kit in October and again
    // in December should have one campaign per listing, not two rows splitting
    // the credit for the same link they have been posting all along.
    const { data: existing } = await growthAdmin
      .from('growth_campaigns')
      .select('short_code')
      .eq('utm_campaign', utm_campaign)
      // Ours, not the landlord's own. Their self-minted links carry `owner_id`.
      .is('owner_id', null)
      .maybeSingle<{ short_code: string }>()

    let code = existing?.short_code
    if (!code) {
      const { data: created, error } = await growthAdmin
        .from('growth_campaigns')
        .insert({
          created_by: userId,
          label,
          channel: channel.id,
          destination: 'listing',
          path: destinationPath('listing', listing.slug),
          property_id: listing.id,
          utm_source: channel.utm_source,
          utm_medium: channel.utm_medium,
          utm_campaign,
          utm_content: 'share-kit',
          short_code: shortCodeOf(utm_campaign),
          notes: 'Minted for a landlord share kit.',
        })
        .select('short_code')
        .single()
      if (error || !created) {
        console.error('[share-kit] could not mint a campaign', listing.slug, error)
        continue
      }
      code = created.short_code
    }
    // Belt and braces: a listing with no code would otherwise reach the email
    // as a broken link, and a broken link in the one email whose entire point
    // is the link is worse than leaving that listing out of the kit.
    if (!code) continue

    kitListings.push({
      name: listing.name,
      shortUrl: shortUrl(site, code),
      facts: factLine(listing, today),
      views: viewsBySlug.get(listing.slug.toLowerCase()) ?? 0,
      leads: leadsBySlug.get(listing.slug.toLowerCase()) ?? 0,
    })
  }

  if (!kitListings.length) return { blocked: 'Could not build a tracked link for any listing.' }

  // The paste-ready block quotes the first listing, with the full tagged URL
  // rather than the short code: text pasted into a group is read by people who
  // want to see where a link goes before they tap it.
  const first = listings[0]
  const copy = buildCopyBlocks({
    listing: first,
    url: buildTrackedUrl({
      siteUrl: site, path: destinationPath('listing', first.slug),
      channel: KIT_CHANNEL, campaign: campaignSlug({ label: `Landlord share · ${first.name}`, channel: KIT_CHANNEL, today }),
      content: 'share-kit',
    }),
    today,
  })
  const groupPost = copy.find(c => c.id === 'group-post') ?? copy[0]

  const args = {
    landlordName: profile.full_name,
    landlordEmail: profile.email,
    listings: kitListings,
    copyBlock: groupPost.text,
    siteUrl: site,
    windowDays: WINDOW_DAYS,
  }

  return {
    email: profile.email,
    subject: shareKitSubject(args),
    html: shareKitHtml(args),
    text: shareKitText(args),
    unsub: unsubscribeUrl(site, profile.email, SHARE_KIT_CATEGORY),
    listings: kitListings,
  }
}

/** The newest successful send, for the cooldown. */
async function daysSinceLastSend(landlordId: string): Promise<number | null> {
  const { data } = await growthAdmin
    .from('growth_share_sends')
    .select('sent_at')
    .eq('landlord_id', landlordId)
    .eq('status', 'sent')
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ sent_at: string }>()
  if (!data) return null
  return Math.max(0, Math.floor((Date.now() - Date.parse(data.sent_at)) / 86_400_000))
}

export async function GET(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const landlordId = new URL(req.url).searchParams.get('landlordId')
  if (!landlordId) return Response.json({ error: 'landlordId required' }, { status: 400 })

  const kit = await buildKit(landlordId, gate.userId)
  if ('blocked' in kit) return Response.json({ canSend: false, reason: kit.blocked })

  const since = await daysSinceLastSend(landlordId)
  const cooling = since !== null && since < SHARE_KIT_COOLDOWN_DAYS

  return Response.json({
    canSend: !cooling,
    reason: cooling
      ? `A kit went to this landlord ${since} day${since === 1 ? '' : 's'} ago. The cooldown is ${SHARE_KIT_COOLDOWN_DAYS} days.`
      : null,
    email: kit.email,
    subject: kit.subject,
    html: kit.html,
    text: kit.text,
    listings: kit.listings,
    daysSinceLastSend: since,
  })
}

export async function POST(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => null) as { landlordId?: string } | null
  if (!body?.landlordId) return Response.json({ error: 'landlordId required' }, { status: 400 })

  // Re-checked here rather than trusted from the page that called it: the
  // button was rendered from a snapshot, and two admins on the same board must
  // not be able to send the same landlord two kits.
  const since = await daysSinceLastSend(body.landlordId)
  if (since !== null && since < SHARE_KIT_COOLDOWN_DAYS) {
    return Response.json(
      { error: `A kit already went out ${since} day${since === 1 ? '' : 's'} ago (cooldown ${SHARE_KIT_COOLDOWN_DAYS} days).` },
      { status: 409 },
    )
  }

  const kit = await buildKit(body.landlordId, gate.userId)
  if ('blocked' in kit) return Response.json({ error: kit.blocked }, { status: 400 })

  try {
    const sent = await resend.emails.send({
      from: FROM,
      to: kit.email,
      subject: kit.subject,
      html: kit.html,
      text: kit.text,
      headers: {
        'List-Unsubscribe': `<${kit.unsub}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    })

    await growthAdmin.from('growth_share_sends').insert({
      landlord_id: body.landlordId,
      sent_by: gate.userId,
      email: kit.email,
      listing_count: kit.listings.length,
      provider_id: sent.data?.id ?? null,
      status: 'sent',
    })

    return Response.json({ ok: true, to: kit.email, listings: kit.listings.length })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Send failed'
    // Logged as a failure rather than not logged: an admin pressing the button
    // again needs to see that the last attempt was tried and did not land, and
    // a failed row does not start the cooldown.
    await growthAdmin.from('growth_share_sends').insert({
      landlord_id: body.landlordId,
      sent_by: gate.userId,
      email: kit.email,
      listing_count: kit.listings.length,
      status: 'failed',
      error: message.slice(0, 500),
    })
    console.error('[share-kit] send failed', kit.email, e)
    return Response.json({ error: message }, { status: 502 })
  }
}
