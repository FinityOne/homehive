// Candidates for a Facebook-group poster.
//
// The only interesting thing about this route is what it refuses to return: a
// listing a student cannot actually open. The filters below are the same five
// the public feed uses (`getProperties` in src/lib/properties.ts) — approved,
// live, non-test, owner's plan paid, not archived — because a poster that
// drives a group to a 404 costs more trust than it buys traffic. Promoting a
// listing is a public surface, so it answers to the public filter.
//
// Service role rather than the caller's session, so an admin sees the same
// inventory regardless of RLS, behind the admin gate.

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { PUBLIC_STATUS_FILTER } from '@/lib/properties'
import { rankPromoListings, type PromoListing } from '@/lib/promoPoster'
import type { SpotlightListing } from '@/lib/promoSpotlight'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

async function requireAdmin(): Promise<{ ok: true } | { ok: false; res: Response }> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }

  const { data: profile } = await admin
    .from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin')
    return { ok: false, res: Response.json({ error: 'Forbidden' }, { status: 403 }) }

  return { ok: true }
}

// Named columns, not `select *`: this is the poster's whole vocabulary, and
// anything absent here cannot be printed on an image.
//
// The second group — `unit_type` through `archived_at` — is not printed. It
// is what `verifyListing` reads to decide whether the spotlight may carry a
// verified badge at all, which is why those columns are selected even though
// nothing draws them. See src/lib/promoSpotlight.ts.
const PROMO_SELECT = `
  id, slug, name, address, price, beds, baths, sqft, asu_distance,
  rental_mode, listing_type, utilities_included, available_from, available,
  lease_end_date, lease_term, room_share, roommates_count,
  is_featured, created_at,
  unit_type, owner_id, admin_status, is_test, owner_plan_active,
  is_active, archived_at,
  property_images ( url, position, room_id ),
  property_nearby ( place, travel_time ),
  property_tags ( tag )
`

type Row = Record<string, unknown> & {
  property_images?: { url: string; position: number; room_id: string | null }[]
  property_nearby?: { place: string; travel_time: string }[]
  property_tags?: { tag: string }[]
}

/** First general (non-room) photo, falling back to any photo. */
function coverOf(row: Row): string | null {
  const imgs = [...(row.property_images ?? [])].sort((a, b) => a.position - b.position)
  const general = imgs.filter(i => i.room_id == null)
  return (general[0] ?? imgs[0])?.url ?? null
}

function toPromoListing(row: Row, landlords: Map<string, string | null>): SpotlightListing {
  const ownerId = (row.owner_id as string | null) ?? null
  return {
    unit_type: (row.unit_type as SpotlightListing['unit_type']) ?? null,
    owner_id: ownerId,
    landlord_name: ownerId ? landlords.get(ownerId) ?? null : null,
    admin_status: (row.admin_status as SpotlightListing['admin_status']) ?? null,
    is_test: (row.is_test as boolean | null) ?? null,
    owner_plan_active: (row.owner_plan_active as boolean | null) ?? null,
    is_active: (row.is_active as boolean | null) ?? null,
    archived_at: (row.archived_at as string | null) ?? null,
    photo_count: (row.property_images ?? []).length,
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name ?? ''),
    address: (row.address as string | null) ?? null,
    price: (row.price as number | null) ?? null,
    beds: (row.beds as number | null) ?? null,
    baths: (row.baths as number | null) ?? null,
    sqft: (row.sqft as string | null) ?? null,
    asu_distance: (row.asu_distance as number | null) ?? null,
    rental_mode: (row.rental_mode as PromoListing['rental_mode']) ?? null,
    listing_type: (row.listing_type as PromoListing['listing_type']) ?? null,
    utilities_included: (row.utilities_included as boolean | null) ?? null,
    available_from: (row.available_from as string | null) ?? null,
    lease_end_date: (row.lease_end_date as string | null) ?? null,
    lease_term: (row.lease_term as string | null) ?? null,
    room_share: (row.room_share as string | null) ?? null,
    roommates_count: (row.roommates_count as number | null) ?? null,
    available: (row.available as number | null) ?? null,
    is_featured: (row.is_featured as boolean | null) ?? null,
    created_at: String(row.created_at),
    image: coverOf(row),
    nearby: (row.property_nearby ?? []).map(n => ({ place: n.place, travel_time: n.travel_time })),
    tags: (row.property_tags ?? []).map(t => t.tag),
  }
}

export async function GET() {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const { data, error } = await admin
    .from('properties')
    .select(PROMO_SELECT)
    .eq('is_active', true)
    .eq('admin_status', 'active')
    .eq('is_test', false)
    .is('archived_at', null)
    .or(PUBLIC_STATUS_FILTER)
    .order('created_at', { ascending: false })

  if (error) return Response.json({ error: error.message }, { status: 500 })

  const rows = (data ?? []) as Row[]

  // The landlord's name, for the "Listed by …" line on a spotlight and for
  // the badge check that refuses to vouch for an unowned listing.
  //
  // A second query rather than an embedded join: `properties.owner_id` has no
  // declared FK to `profiles` that PostgREST can traverse, so embedding it
  // returns nothing. Columns are named explicitly — `profiles` has no
  // `first_name`, and selecting a column that does not exist nulls the WHOLE
  // row rather than erroring, which once silently emptied every landlord
  // email in production.
  const ownerIds = [...new Set(rows.map(r => r.owner_id as string | null).filter((id): id is string => !!id))]
  const landlords = new Map<string, string | null>()
  if (ownerIds.length) {
    const { data: profiles } = await admin
      .from('profiles').select('id, full_name').in('id', ownerIds)
    for (const p of profiles ?? []) {
      landlords.set(String(p.id), (p.full_name as string | null) ?? null)
    }
  }

  const ranked = rankPromoListings(rows.map(r => toPromoListing(r, landlords)))
  return Response.json({ listings: ranked })
}
