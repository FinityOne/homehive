/**
 * Tracked campaigns: list with measured performance, create, retarget, archive.
 *
 * The GET does the attribution join in one place so no screen has to invent
 * it: campaigns, then the page views and leads carrying those `utm_campaign`
 * values, rolled up by `rollupPerformance`. `property_page_views` is
 * service-role-only (see src/lib/listingPerformance.ts), which is the other
 * reason this is a route rather than a client query.
 */
import { requireAdmin, growthAdmin, publicListings } from '../_guard'
import {
  CHANNELS, channelById, destinationById, destinationPath, campaignSlug,
  normaliseUtm, shortCodeOf, buildTrackedUrl, shortUrl, rollupPerformance,
} from '@/lib/growthLinks'
import { getSiteUrl } from '@/lib/siteUrl'

/** Listings a campaign may point at — the ones a student can actually open. */
const LISTING_SELECT = `
  id, slug, name, price, beds, baths, asu_distance, rental_mode,
  available, utilities_included, available_from, landlord_id
`

export async function GET(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 90), 1), 365)
  const since = new Date(Date.now() - days * 86_400_000).toISOString()

  const [campaignsRes, listingsRes] = await Promise.all([
    growthAdmin
      .from('growth_campaigns')
      .select('id, created_at, label, channel, destination, path, property_id, utm_source, utm_medium, utm_campaign, utm_content, short_code, notes, is_archived')
      // Platform campaigns only. `owner_id` is set on the links landlords mint
      // for themselves at /landlord/promote; those are theirs to manage and
      // mixing them in here would make this list unreadable and let an admin
      // re-point a link a landlord has already printed.
      .is('owner_id', null)
      .order('created_at', { ascending: false })
      .limit(500),
    publicListings(LISTING_SELECT).order('name'),
  ])

  if (campaignsRes.error) {
    console.error('[growth/campaigns] load failed', campaignsRes.error)
    return Response.json({ error: campaignsRes.error.message }, { status: 500 })
  }

  const campaigns = campaignsRes.data ?? []
  const tags = campaigns.map(c => c.utm_campaign)

  // Every tagged arrival in the window, not an `.in()` on the campaign tags.
  //
  // `.in()` would be an exact-match filter, and the matching this page does is
  // deliberately case-insensitive: a UTM value that has been through a QR app,
  // a link shortener or a mail client can come back upper-cased, and a campaign
  // reading zero for that reason is the failure the whole feature exists to
  // prevent. Filtering in `rollupPerformance` keeps one rule instead of two.
  //
  // Skipped entirely when there are no campaigns yet.
  const [viewsRes, leadsRes] = tags.length
    ? await Promise.all([
        growthAdmin
          .from('property_page_views')
          .select('utm_campaign, session_id, created_at')
          .not('utm_campaign', 'is', null)
          .gte('created_at', since)
          .limit(20_000),
        growthAdmin
          .from('leads')
          .select('utm_campaign, created_at')
          .not('utm_campaign', 'is', null)
          .gte('created_at', since)
          .limit(5_000),
      ])
    : [{ data: [] }, { data: [] }]

  const perf = rollupPerformance({
    campaigns: campaigns.map(c => ({ id: c.id, utm_campaign: c.utm_campaign })),
    views: (viewsRes.data ?? []) as Array<{ utm_campaign: string | null; session_id: string | null; created_at: string }>,
    leads: (leadsRes.data ?? []) as Array<{ utm_campaign: string | null; created_at: string }>,
  })
  const perfById = Object.fromEntries(perf.map(p => [p.id, p]))

  const site = getSiteUrl()
  return Response.json({
    site,
    days,
    channels: CHANNELS,
    listings: listingsRes.data ?? [],
    campaigns: campaigns.map(c => ({
      ...c,
      /** What the QR encodes and the paper prints. */
      shortUrl: shortUrl(site, c.short_code),
      /** Where that redirect lands, tags and all. */
      targetUrl: buildTrackedUrl({
        siteUrl: site, path: c.path, channel: c.channel,
        campaign: c.utm_campaign, content: c.utm_content,
      }),
      performance: perfById[c.id] ?? { views: 0, visitors: 0, leads: 0, lastTouch: null },
    })),
  })
}

export async function POST(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => null) as {
    label?: string; channel?: string; destination?: string
    propertyId?: string | null; content?: string | null; notes?: string | null
  } | null
  if (!body) return Response.json({ error: 'Body required' }, { status: 400 })

  const label = (body.label ?? '').trim()
  if (!label) return Response.json({ error: 'A label is required' }, { status: 400 })

  let channel, destination
  try {
    channel = channelById(body.channel ?? '')
    destination = destinationById(body.destination ?? '')
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }

  // A listing destination needs a listing, and it has to be one a student can
  // open: minting a tracked link to a rented or unpaid listing prints a dead
  // end. Checked against the public filter rather than the properties table.
  let slug: string | null = null
  if (destination.needsListing) {
    if (!body.propertyId) {
      return Response.json({ error: 'That destination needs a listing' }, { status: 400 })
    }
    const { data: listing } = await publicListings('id, slug')
      .eq('id', body.propertyId)
      .maybeSingle<{ id: string; slug: string }>()
    if (!listing) {
      return Response.json(
        { error: 'That listing is not publicly visible, so a tracked link to it would 404' },
        { status: 400 },
      )
    }
    slug = listing.slug
  }

  const utm_campaign = campaignSlug({ label, channel: channel.id })

  // The short code is derived from the campaign tag so it is stable across
  // previews, with the salt as the collision escape hatch: two campaigns with
  // the same label in the same month are a real thing an admin may want, and
  // the unique index — not this loop — is what guarantees the answer.
  let created = null
  let lastError: string | null = null
  for (let salt = 0; salt < 12 && !created; salt++) {
    const { data, error } = await growthAdmin
      .from('growth_campaigns')
      .insert({
        created_by: gate.userId,
        label,
        channel: channel.id,
        destination: destination.id,
        path: destinationPath(destination.id, slug),
        property_id: destination.needsListing ? body.propertyId : null,
        utm_source: channel.utm_source,
        utm_medium: channel.utm_medium,
        utm_campaign: salt === 0 ? utm_campaign : `${utm_campaign}-${salt + 1}`,
        utm_content: body.content ? normaliseUtm(body.content) : null,
        short_code: shortCodeOf(utm_campaign, salt),
        notes: body.notes?.trim() || null,
      })
      .select('id, short_code, utm_campaign')
      .single()
    if (data) created = data
    else if (error?.code === '23505') lastError = error.message   // unique violation: try the next salt
    else {
      console.error('[growth/campaigns] insert failed', error)
      return Response.json({ error: error?.message ?? 'Could not create the campaign' }, { status: 500 })
    }
  }
  if (!created) {
    return Response.json({ error: lastError ?? 'Could not allocate a short code' }, { status: 500 })
  }

  const site = getSiteUrl()
  return Response.json({
    campaign: created,
    shortUrl: shortUrl(site, created.short_code),
  })
}

/**
 * Archive a campaign, or re-point one that is already on paper.
 *
 * Re-pointing exists because the artefact outlives the listing: when a flyered
 * house rents out, the two hundred codes on walls around Tempe should land on
 * the browse page rather than a rented listing. The UTM tag never changes —
 * that is the whole point of keeping it in a column — so the history stays
 * attributable to the run that earned it.
 */
export async function PATCH(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => null) as {
    id?: string; archived?: boolean; destination?: string; propertyId?: string | null; notes?: string | null
  } | null
  if (!body?.id) return Response.json({ error: 'id required' }, { status: 400 })

  const patch: Record<string, unknown> = {}
  if (typeof body.archived === 'boolean') patch.is_archived = body.archived
  if (body.notes !== undefined) patch.notes = body.notes?.trim() || null

  if (body.destination) {
    let destination
    try { destination = destinationById(body.destination) } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 400 })
    }
    let slug: string | null = null
    if (destination.needsListing) {
      if (!body.propertyId) return Response.json({ error: 'That destination needs a listing' }, { status: 400 })
      const { data: listing } = await publicListings('id, slug')
        .eq('id', body.propertyId)
        .maybeSingle<{ id: string; slug: string }>()
      if (!listing) {
        return Response.json({ error: 'That listing is not publicly visible' }, { status: 400 })
      }
      slug = listing.slug
    }
    patch.destination = destination.id
    patch.path = destinationPath(destination.id, slug)
    patch.property_id = destination.needsListing ? body.propertyId : null
  }

  if (!Object.keys(patch).length) {
    return Response.json({ error: 'Nothing to change' }, { status: 400 })
  }

  // Scoped to platform campaigns: a landlord's own link is theirs, and
  // re-pointing one they have already printed is not an admin's call.
  const { error } = await growthAdmin
    .from('growth_campaigns').update(patch).eq('id', body.id).is('owner_id', null)
  if (error) {
    console.error('[growth/campaigns] update failed', error)
    return Response.json({ error: error.message }, { status: 500 })
  }
  return Response.json({ ok: true })
}
