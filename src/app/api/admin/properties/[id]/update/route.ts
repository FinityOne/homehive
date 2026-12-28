import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { announceFeatured } from '@/lib/featuredAnnounce'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  // Verify admin auth
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json() as {
    name: string
    address: string
    description?: string
    price: number
    security_deposit?: number | null
    listing_type: string
    unit_type?: string | null
    beds?: number
    baths?: number
    sqft?: string
    total_rooms?: number
    available?: number
    asu_distance?: number
    available_from?: string | null
    lease_term?: string | null
    room_share?: string | null
    lease_end_date?: string | null
    map_embed_url?: string
    lat?: number
    lng?: number
    owner_id?: string | null
    is_claimable?: boolean
    is_featured?: boolean
    offer_amount?: number | null
    offer_deadline?: string | null
    offer_description?: string | null
    tags?: string[]
    asu_reasons?: string[]
    nearby?: { place: string; travel_time: string }[]
    images?: string[]
  }

  // What `is_featured` was before this save. Featuring a listing from the edit
  // form is the same decision as starring it in the table, so it has to send
  // the same email — an announcement that only one of two paths sends is a
  // feature that works by luck. Read first, because the update below
  // overwrites the answer.
  const { data: before } = await supabaseAdmin
    .from('properties').select('is_featured').eq('id', id).maybeSingle()
  const wasFeatured = (before?.is_featured as boolean | null) ?? false

  // Update the properties row
  const { error: updateErr } = await supabaseAdmin
    .from('properties')
    .update({
      name: body.name,
      address: body.address,
      description: body.description || '',
      price: body.price,
      security_deposit: body.security_deposit ?? null,
      listing_type: body.listing_type || 'standard_rental',
      unit_type: body.unit_type ?? null,
      beds: body.beds ?? 1,
      baths: body.baths ?? 1,
      sqft: body.sqft ?? '',
      total_rooms: body.total_rooms ?? 1,
      available: body.available ?? 1,
      asu_distance: body.asu_distance ?? 0,
      available_from: body.available_from ?? null,
      lease_term: body.lease_term ?? null,
      room_share: body.room_share ?? null,
      lease_end_date: body.lease_end_date ?? null,
      map_embed_url: body.map_embed_url ?? '',
      lat: body.lat ?? 0,
      lng: body.lng ?? 0,
      owner_id: body.owner_id ?? null,
      is_claimable: body.is_claimable ?? false,
      is_featured: body.is_featured ?? false,
      offer_amount: body.offer_amount ?? null,
      offer_deadline: body.offer_deadline ?? null,
      offer_description: body.offer_description ?? null,
    })
    .eq('id', id)

  if (updateErr) {
    return Response.json({ error: 'Failed to update property' }, { status: 500 })
  }

  // Replace tags
  await supabaseAdmin.from('property_tags').delete().eq('property_id', id)
  if (body.tags && body.tags.length > 0) {
    await supabaseAdmin.from('property_tags')
      .insert(body.tags.map(tag => ({ property_id: id, tag })))
  }

  // Replace nearby places
  await supabaseAdmin.from('property_nearby').delete().eq('property_id', id)
  const nearby = (body.nearby || []).filter(r => r.place.trim() && r.travel_time.trim())
  if (nearby.length > 0) {
    await supabaseAdmin.from('property_nearby')
      .insert(nearby.map(n => ({ property_id: id, place: n.place, travel_time: n.travel_time })))
  }

  // Replace ASU reasons
  await supabaseAdmin.from('property_asu_reasons').delete().eq('property_id', id)
  if (body.asu_reasons && body.asu_reasons.length > 0) {
    await supabaseAdmin.from('property_asu_reasons')
      .insert(body.asu_reasons.map((reason, i) => ({ property_id: id, reason, position: i })))
  }

  // Replace images
  await supabaseAdmin.from('property_images').delete().eq('property_id', id)
  if (body.images && body.images.length > 0) {
    await supabaseAdmin.from('property_images')
      .insert(body.images.map((url, i) => ({ property_id: id, url, position: i })))
  }

  // Newly featured by this save → announce it. After the child-table writes,
  // so the email's cover photo is the one the admin just set rather than the
  // one they replaced. Never fails the save.
  let featuredEmail: Awaited<ReturnType<typeof announceFeatured>> | null = null
  if (!wasFeatured && body.is_featured === true) {
    featuredEmail = await announceFeatured(supabaseAdmin, id)
  }

  return Response.json({ ok: true, ...(featuredEmail ? { featuredEmail } : {}) })
}
