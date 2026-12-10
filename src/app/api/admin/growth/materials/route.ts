/**
 * What the materials page needs to lay out a printable sheet.
 *
 * Listings a student can actually open, each with the campaign already minted
 * for it where one exists, so the QR on the flyer resolves through `/g/<code>`
 * rather than carrying a long tagged URL that makes the symbol dense and
 * unscannable from a corridor away.
 *
 * `ensure=1` with a listing id and a material mints the campaign for that
 * print run on the spot — pressing "print" should not be a two-step dance
 * through another screen, and a flyer printed without a campaign is a flyer
 * whose results we will never see.
 */
import { requireAdmin, growthAdmin, publicListings } from '../_guard'
import {
  channelById, campaignSlug, shortCodeOf, destinationPath, shortUrl,
} from '@/lib/growthLinks'
import { materialById } from '@/lib/distributionKits'
import { getSiteUrl } from '@/lib/siteUrl'

const LISTING_SELECT = `
  id, slug, name, price, beds, baths, asu_distance, rental_mode,
  available, utilities_included, available_from
`

export async function GET() {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const [listingsRes, campaignsRes] = await Promise.all([
    publicListings(LISTING_SELECT).order('name'),
    growthAdmin
      .from('growth_campaigns')
      .select('id, label, channel, property_id, short_code, utm_campaign, path, created_at')
      .eq('is_archived', false)
      // Platform campaigns only — a landlord's own links (`owner_id` set) are
      // managed from /landlord/promote and are not ours to print against.
      .is('owner_id', null)
      .order('created_at', { ascending: false })
      .limit(500),
  ])

  if (listingsRes.error) {
    console.error('[growth/materials] listings failed', listingsRes.error)
    return Response.json({ error: listingsRes.error.message }, { status: 500 })
  }

  const site = getSiteUrl()
  return Response.json({
    site,
    listings: listingsRes.data ?? [],
    campaigns: (campaignsRes.data ?? []).map(c => ({ ...c, shortUrl: shortUrl(site, c.short_code) })),
  })
}

/**
 * Mint — or reuse — the campaign a print run will be measured by.
 *
 * Reuse is the default and it is the important half: printing a second batch of
 * the same flyer for the same listing this month must not create a second
 * campaign, or one print run's results arrive split across two rows that each
 * look half as effective as the thing they are.
 */
export async function POST(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => null) as
    { material?: string; propertyId?: string | null } | null
  if (!body?.material) return Response.json({ error: 'material required' }, { status: 400 })

  let material
  try { material = materialById(body.material) } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }
  const channel = channelById(material.channel)

  let slug: string | null = null
  let label = `${material.label} · HomeHive`
  if (material.needsListing) {
    if (!body.propertyId) return Response.json({ error: 'That material needs a listing' }, { status: 400 })
    const { data: listing } = await publicListings('id, slug, name')
      .eq('id', body.propertyId)
      .maybeSingle<{ id: string; slug: string; name: string }>()
    if (!listing) {
      return Response.json(
        { error: 'That listing is not publicly visible, so a printed code would lead to a 404' },
        { status: 400 },
      )
    }
    slug = listing.slug
    label = `${material.label} · ${listing.name}`
  }

  const destination = material.needsListing ? 'listing' : 'browse'
  const utm_campaign = campaignSlug({ label, channel: channel.id })

  const { data: existing } = await growthAdmin
    .from('growth_campaigns')
    .select('id, short_code, utm_campaign, path')
    .eq('utm_campaign', utm_campaign)
    .is('owner_id', null)
    .maybeSingle<{ id: string; short_code: string; utm_campaign: string; path: string }>()

  const site = getSiteUrl()
  if (existing) {
    return Response.json({ campaign: existing, shortUrl: shortUrl(site, existing.short_code), reused: true })
  }

  const { data: created, error } = await growthAdmin
    .from('growth_campaigns')
    .insert({
      created_by: gate.userId,
      label,
      channel: channel.id,
      destination,
      path: destinationPath(destination, slug),
      property_id: material.needsListing ? body.propertyId : null,
      utm_source: channel.utm_source,
      utm_medium: channel.utm_medium,
      utm_campaign,
      utm_content: material.id,
      short_code: shortCodeOf(utm_campaign),
      notes: `Minted by the ${material.label} print run.`,
    })
    .select('id, short_code, utm_campaign, path')
    .single()

  if (error || !created) {
    console.error('[growth/materials] mint failed', error)
    return Response.json({ error: error?.message ?? 'Could not mint a campaign' }, { status: 500 })
  }

  return Response.json({ campaign: created, shortUrl: shortUrl(site, created.short_code), reused: false })
}
