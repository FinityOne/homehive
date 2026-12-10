/**
 * The landlord's promotion tools: their listings, their tracked links, and the
 * arrivals each link brought.
 *
 * A route rather than client queries, for the same two reasons the Performance
 * route is one:
 *
 *   • `property_page_views` grants SELECT to the service role only — view rows
 *     carry session ids and referrers — so the counting happens here and only
 *     aggregates cross the wire.
 *   • `growth_campaigns` is shared with the admin side of distribution. A
 *     landlord must never be able to enumerate what the platform is promoting,
 *     so every read here is filtered to `owner_id = user.id` on the server and
 *     the client supplies no identifier beyond its bearer token.
 *
 * ── The three things this endpoint refuses to do ──────────────────────────────
 *
 *  1. **No lead counts.** Leads are the paid product. This page is free, and a
 *     free page quoting the number of leads a channel produced is both a leak
 *     and a tease. Arrivals are the honest free answer.
 *  2. **No link to a listing a student cannot open.** Minting is checked
 *     against the public filter, not the owner's view of their own row: a
 *     tracked link printed onto two hundred flyers that resolves to a 404 is
 *     worse than no flyer.
 *  3. **No second campaign for the same push.** Re-opening the page and
 *     pressing the same channel again reuses the existing row for this month,
 *     or one run's results arrive split across two rows that each look half as
 *     effective as the thing they are.
 */
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import {
  channelById, destinationPath, buildTrackedUrl, shortUrl, shortCodeOf,
  rollupPerformance,
} from '@/lib/growthLinks'
import {
  isLandlordChannel, promoteLabel, promoteCampaignTag,
  LANDLORD_CHANNELS, LANDLORD_MATERIALS, CHANNEL_GUIDANCE,
  type PromoteLink,
} from '@/lib/landlordPromote'
import { PUBLIC_STATUS_FILTER } from '@/lib/properties'
import { getSiteUrl } from '@/lib/siteUrl'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

/** The listing columns a share pack may speak from — `KitListing`, plus keys. */
const LISTING_SELECT = `
  id, slug, name, price, beds, baths, asu_distance, rental_mode,
  available, utilities_included, available_from
`

const DAY_MS = 86_400_000

type Auth = { ok: true; userId: string } | { ok: false; res: Response }

async function requireLandlord(req: NextRequest): Promise<Auth> {
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return { ok: false, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token)
  if (error || !user) return { ok: false, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  return { ok: true, userId: user.id }
}

/**
 * This landlord's listings that a student can actually open.
 *
 * The same five filters the public feed uses, plus ownership. A landlord's
 * draft or archived property is deliberately absent: there is nothing to
 * promote yet, and offering to print paper for it would be offering to print a
 * dead end.
 */
function ownPublicListings(userId: string, select: string) {
  return supabaseAdmin
    .from('properties')
    .select(select)
    .eq('owner_id', userId)
    .eq('is_active', true)
    .eq('admin_status', 'active')
    .eq('is_test', false)
    .is('archived_at', null)
    .or(PUBLIC_STATUS_FILTER)
}

export async function GET(req: NextRequest) {
  const gate = await requireLandlord(req)
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 30), 1), 365)
  const since = new Date(Date.now() - days * DAY_MS).toISOString()

  const [listingsRes, campaignsRes] = await Promise.all([
    ownPublicListings(gate.userId, LISTING_SELECT).order('name'),
    supabaseAdmin
      .from('growth_campaigns')
      .select('id, created_at, label, channel, property_id, path, utm_campaign, utm_content, short_code, is_archived')
      .eq('owner_id', gate.userId)
      .order('created_at', { ascending: false })
      .limit(200),
  ])

  if (listingsRes.error) {
    console.error('[landlord/promote] listings failed', listingsRes.error)
    return Response.json({ error: 'Could not load your listings.' }, { status: 500 })
  }
  if (campaignsRes.error) {
    console.error('[landlord/promote] campaigns failed', campaignsRes.error)
    return Response.json({ error: 'Could not load your share links.' }, { status: 500 })
  }

  // Cast through `unknown`: the select is a template string, so the client
  // cannot infer the row shape and types it as a parse error union.
  const listings = (listingsRes.data ?? []) as unknown as Array<{ id: string; slug: string; name: string }>
  const campaigns = campaignsRes.data ?? []
  const slugs = listings.map(l => l.slug)

  // Tagged arrivals on this landlord's own listing pages inside the window.
  //
  // Narrowed by slug rather than by `.in()` on the campaign tags: tag matching
  // is case-insensitive by design (a UTM value that has been through a QR app
  // or a mail client can come back upper-cased, and a link reading zero for
  // that reason is the failure this whole feature exists to prevent), so the
  // filtering happens in `rollupPerformance` and the slug filter is what keeps
  // the scan small.
  const viewsRes = campaigns.length && slugs.length
    ? await supabaseAdmin
        .from('property_page_views')
        .select('utm_campaign, session_id, created_at')
        .in('property_slug', slugs)
        .not('utm_campaign', 'is', null)
        .gte('created_at', since)
        .limit(20_000)
    : { data: [], error: null }

  if (viewsRes.error) {
    // Counting failed, but the links themselves are still worth showing — a
    // landlord who came here to copy a link should not be stopped by the
    // analytics half. Zeroes with a logged error, never a blank page.
    console.error('[landlord/promote] views failed', viewsRes.error)
  }

  const perf = rollupPerformance({
    campaigns: campaigns.map(c => ({ id: c.id, utm_campaign: c.utm_campaign })),
    views: (viewsRes.data ?? []) as Array<{ utm_campaign: string | null; session_id: string | null; created_at: string }>,
    leads: [],   // never read here: see the header.
  })
  const perfById = new Map(perf.map(p => [p.id, p]))

  const site = getSiteUrl()
  const links: Array<PromoteLink & { propertyId: string | null }> = campaigns.map(c => {
    const p = perfById.get(c.id)
    let targetUrl: string
    try {
      targetUrl = buildTrackedUrl({
        siteUrl: site, path: c.path, channel: c.channel,
        campaign: c.utm_campaign, content: c.utm_content,
      })
    } catch {
      // A channel since renamed out of `CHANNELS`. The short link still
      // resolves (the redirect has the same fallback), so show the untagged
      // destination rather than dropping the row.
      targetUrl = `${site.replace(/\/+$/, '')}${c.path}`
    }
    return {
      id: c.id,
      channel: c.channel,
      label: c.label,
      shortUrl: shortUrl(site, c.short_code),
      targetUrl,
      createdAt: c.created_at,
      isArchived: !!c.is_archived,
      propertyId: c.property_id,
      views: p?.views ?? 0,
      visitors: p?.visitors ?? 0,
      lastTouch: p?.lastTouch ?? null,
    }
  })

  return Response.json({
    site,
    days,
    listings: listingsRes.data ?? [],
    links,
    channels: LANDLORD_CHANNELS.map(c => ({ ...c, guidance: CHANNEL_GUIDANCE[c.id as keyof typeof CHANNEL_GUIDANCE] })),
    materials: LANDLORD_MATERIALS,
    countsFailed: !!viewsRes.error,
  })
}

/**
 * Mint — or reuse — the tracked link for one listing on one channel.
 *
 * Reuse is the default and it is the important half. See the header.
 */
export async function POST(req: NextRequest) {
  const gate = await requireLandlord(req)
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => null) as
    { listingId?: string; channel?: string } | null
  if (!body?.listingId) return Response.json({ error: 'Pick a listing first.' }, { status: 400 })
  if (!isLandlordChannel(body.channel)) {
    return Response.json({ error: 'That is not a channel you can share to.' }, { status: 400 })
  }
  const channel = channelById(body.channel)

  const { data: listing } = await ownPublicListings(gate.userId, 'id, slug, name')
    .eq('id', body.listingId)
    .maybeSingle<{ id: string; slug: string; name: string }>()
  if (!listing) {
    return Response.json(
      { error: 'That listing is not live, so a share link to it would go nowhere. Publish it first.' },
      { status: 400 },
    )
  }

  const utm_campaign = promoteCampaignTag({ listingSlug: listing.slug, channel: body.channel })
  const site = getSiteUrl()

  // Reuse before insert, scoped to this owner: the tag is month-grained, so
  // pressing the same channel twice in October is one run.
  const { data: existing } = await supabaseAdmin
    .from('growth_campaigns')
    .select('id, short_code, utm_campaign, channel, label, path, created_at, is_archived')
    .eq('owner_id', gate.userId)
    .eq('utm_campaign', utm_campaign)
    .maybeSingle<{ id: string; short_code: string; utm_campaign: string }>()

  if (existing) {
    return Response.json({
      reused: true,
      campaign: existing,
      shortUrl: shortUrl(site, existing.short_code),
    })
  }

  // The short code is derived from the tag so it is stable across previews,
  // with the salt as the collision escape hatch. The unique index on
  // `short_code` — not this loop — is what guarantees the answer, and the
  // namespace is shared with admin campaigns, which is exactly why a retry
  // loop is needed rather than a single hash.
  let created: { id: string; short_code: string; utm_campaign: string } | null = null
  let lastError: string | null = null
  for (let salt = 0; salt < 12 && !created; salt++) {
    const { data, error } = await supabaseAdmin
      .from('growth_campaigns')
      .insert({
        created_by: gate.userId,
        owner_id: gate.userId,
        label: promoteLabel({ listingName: listing.name, channel }),
        channel: channel.id,
        destination: 'listing',
        path: destinationPath('listing', listing.slug),
        property_id: listing.id,
        utm_source: channel.utm_source,
        utm_medium: channel.utm_medium,
        utm_campaign,
        utm_content: null,
        short_code: shortCodeOf(utm_campaign, salt),
        notes: 'Minted by the landlord from /landlord/promote.',
      })
      .select('id, short_code, utm_campaign')
      .single()
    if (data) created = data
    else if (error?.code === '23505') lastError = error.message   // unique short_code: next salt
    else {
      console.error('[landlord/promote] mint failed', error)
      return Response.json({ error: 'Could not make that link.' }, { status: 500 })
    }
  }
  if (!created) {
    console.error('[landlord/promote] no short code after 12 salts', lastError)
    return Response.json({ error: 'Could not make that link. Try again.' }, { status: 500 })
  }

  return Response.json({
    reused: false,
    campaign: created,
    shortUrl: shortUrl(site, created.short_code),
  })
}

/**
 * Archive a link, or bring one back.
 *
 * Archived rather than deleted, and the short code keeps resolving: a tag that
 * has been printed is on paper forever, and traffic arriving next year against
 * a row we deleted would be unattributable all over again. Archiving says "I
 * have stopped posting this", not "break it".
 */
export async function PATCH(req: NextRequest) {
  const gate = await requireLandlord(req)
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => null) as
    { id?: string; archived?: boolean } | null
  if (!body?.id || typeof body.archived !== 'boolean') {
    return Response.json({ error: 'id and archived required' }, { status: 400 })
  }

  // `.eq('owner_id', …)` is the authorisation, not a convenience: without it
  // this would archive any campaign on the platform by id, including ours.
  const { error } = await supabaseAdmin
    .from('growth_campaigns')
    .update({ is_archived: body.archived })
    .eq('id', body.id)
    .eq('owner_id', gate.userId)

  if (error) {
    console.error('[landlord/promote] archive failed', error)
    return Response.json({ error: 'Could not update that link.' }, { status: 500 })
  }
  return Response.json({ ok: true })
}
