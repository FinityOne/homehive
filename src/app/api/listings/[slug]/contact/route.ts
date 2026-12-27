// The contact a listing shows, resolved from the slug.
//
// Keyed on the slug rather than on an owner id for one reason: a caller that
// hands over an id can hand over the wrong one. The join from listing to owner
// happens here, once, on the server, so every surface asking "who owns this
// home" gets the same answer out of `properties.owner_id`.

import { createClient } from '@supabase/supabase-js'
import { describeListingContact } from '@/lib/listingContact'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

/** What a listing with nobody behind it shows. Never a person. */
const UNOWNED = describeListingContact({})

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params

  const { data: property } = await supabaseAdmin
    .from('properties')
    .select('owner_id, owner_plan_active')
    .eq('slug', slug)
    .maybeSingle()

  if (!property?.owner_id) return Response.json(UNOWNED)

  // `profiles` has no `first_name` column — selecting one nulls the whole row
  // and the contact silently disappears. Take `full_name` and split it.
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('full_name, avatar_url')
    .eq('id', property.owner_id)
    .maybeSingle()

  return Response.json(describeListingContact({
    ownerId: property.owner_id,
    ownerFullName: profile?.full_name ?? null,
    ownerAvatarUrl: profile?.avatar_url ?? null,
    ownerPlanActive: property.owner_plan_active,
  }))
}
