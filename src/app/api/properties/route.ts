import { createSupabaseServerClient } from '@/lib/supabase-server'
import { supabaseAdmin, loadPlanState } from '@/lib/landlordPlanServer'
import { formatPropertyLimit, smallestTierFor, PLANS } from '@/lib/landlordPlans'
import { sendListingLiveEmail } from '@/lib/listingEmails'
import { getPlatformStats } from '@/lib/platformStats'
import { serviceAreaError } from '@/lib/serviceArea'

/**
 * Create a property. Free, up to a ceiling.
 *
 * Listing creation used to require a plan. It no longer does: building is the
 * work, publishing is the product, and asking for a card before any work is
 * done is asking at the one moment the landlord has nothing invested. They can
 * now build up to `FREE_PROPERTY_LIMIT` properties, finish them completely,
 * and publish by paying — the listing goes live on its own when the plan
 * starts, because `owner_plan_active` is trigger-maintained.
 *
 * Listing creation used to be a direct insert from the browser. The ceiling is
 * the whole business model, so the count and the insert have to happen in one
 * place the landlord cannot reach around — here, where the count is read and
 * the row is written under the service key in the same request.
 *
 * Listings are created `active`, not `pending`, and they are *published*: live,
 * promoted and taking inquiries the moment they are saved, paid or not. Two
 * gates used to stand here and both are gone — the review queue, which put the
 * platform's longest wait immediately after the landlord's biggest effort, and
 * the paywall, which hid finished work until a card cleared.
 *
 * What is still paid is the lead. Students see the home and inquire on it; the
 * landlord is emailed every time, with the student's name, email and phone
 * masked until they start a plan (src/lib/leadInterestEmails.ts). That way the
 * free tier produces the one thing that actually sells a plan: a real person
 * asking about their house, with a lock on the contact details.
 *
 * Moderation still exists — an admin can flag or reject any listing afterwards
 * — it just no longer makes everyone queue.
 */

type Body = {
  name?: string
  address?: string
  description?: string
  price?: number
  listing_type?: 'standard_rental' | 'sublease' | 'lease_transfer'
  unit_type?: string | null
  roommates_count?: number | null
  lease_end_date?: string | null
  lease_term?: string | null
  room_share?: string | null
  beds?: number
  baths?: number
  sqft?: string
  total_rooms?: number
  available?: number
  asu_distance?: number
  security_deposit?: number | null
  utilities_included?: boolean
  rental_mode?: 'whole_home' | 'by_room'
  available_from?: string | null
  school_year_start?: number | null
}

/**
 * A school year we are willing to store, or NULL.
 *
 * Mirrors `properties_school_year_start_range`. Anything else — a label like
 * "2027-2028", a float, a year in the 1800s — reads as "not said" instead of
 * failing the insert.
 */
function saneSchoolYear(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 2000 || n > 2100) return null
  return n
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  const suffix = Math.random().toString(36).slice(2, 7)
  return `${base || 'listing'}-${suffix}`
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Body

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  if (!body.name?.trim() || !body.address?.trim() || !body.listing_type) {
    return Response.json({ error: 'Name, address and listing type are required.' }, { status: 400 })
  }

  // The service area, enforced where it cannot be reached around. The wizard
  // checks the same thing with the same function, but the wizard is a browser
  // and this route is the only place a row is written — a listing outside
  // Tempe, Mesa or Scottsdale is refused here whatever the client believed.
  const outOfArea = serviceAreaError(body.address)
  if (outOfArea) return Response.json({ error: outOfArea, reason: 'out_of_service_area' }, { status: 400 })

  const db = supabaseAdmin()
  const state = await loadPlanState(db, user.id)

  // Building is free — no plan check here. The gate is the ceiling, and which
  // ceiling applies depends on whether they are paying (see landlordAccess.ts).
  if (!state.canAddProperty) {
    // Name the tier that would fix it. A landlord at their ceiling is the most
    // qualified upgrade prospect on the platform; telling them "limit reached"
    // and nothing else wastes the moment.
    const suggested = smallestTierFor(state.propertyCount + 1)
    const n = state.propertyAllowance
    return Response.json({
      error: state.hasAccess
        ? `Your plan covers ${formatPropertyLimit(n)} propert${n === 1 ? 'y' : 'ies'} ` +
          `and all of them are in use. Upgrade to ${PLANS[suggested].name} to add another.`
        : `You can build ${formatPropertyLimit(n)} propert${n === 1 ? 'y' : 'ies'} for free, ` +
          `and ${n === 1 ? 'it is' : 'they are'} all set up. ` +
          `Start a plan to publish ${n === 1 ? 'it' : 'them'} and add more.`,
      reason: state.hasAccess ? 'limit_reached' : 'free_limit_reached',
      propertyCount: state.propertyCount,
      propertyLimit: state.propertyAllowance,
      suggestedPlan: suggested,
    }, { status: 402 })
  }

  const slug = slugify(body.name.trim())

  const { data: row, error } = await db
    .from('properties')
    .insert({
      slug,
      owner_id: user.id,
      name: body.name.trim(),
      address: body.address.trim(),
      description: body.description?.trim() || '',
      price: body.price ?? 0,
      listing_type: body.listing_type,
      unit_type: body.unit_type ?? null,
      roommates_count: body.roommates_count ?? null,
      lease_end_date: body.lease_end_date ?? null,
      // The term and the share. Both are constrained in the database, so an
      // unknown value fails the insert rather than being stored and printed
      // back as a label nothing recognises.
      lease_term: body.lease_term ?? null,
      room_share: body.room_share ?? null,
      beds: body.beds ?? 1,
      baths: body.baths ?? 1,
      sqft: body.sqft ?? '',
      total_rooms: body.total_rooms ?? 1,
      available: body.available ?? 1,
      asu_distance: body.asu_distance ?? 0,
      security_deposit: body.security_deposit ?? null,
      utilities_included: body.utilities_included ?? false,
      rental_mode: body.rental_mode ?? 'whole_home',
      available_from: body.available_from ?? null,
      // Clamped to the column's own check constraint rather than trusted: this
      // arrives from the browser, and a year outside the range would fail the
      // insert and lose the whole listing the landlord just filled in.
      school_year_start: saneSchoolYear(body.school_year_start),
      // Published, promoted and open to inquiries from the first second —
      // spelled out rather than left to column defaults, because "a listing a
      // landlord finished is a listing students can see" is the whole point of
      // this route and it should not depend on a default somebody can change
      // in a dashboard.
      is_active: true,
      admin_status: 'active',
      listing_status: 'active',
      marketing_enabled: true,
      accepting_inquiries: true,
      show_when_rented: false,
      is_featured: false,
      lat: 0,
      lng: 0,
      map_embed_url: '',
      asu_score: 7,
    })
    .select('id')
    .single()

  if (error || !row) {
    console.error('[properties] insert failed:', error)
    return Response.json({ error: 'Could not create the listing. Please try again.' }, { status: 500 })
  }

  // Confirm it in writing. The landlord has just done real work and the email
  // is the receipt — it says where the listing is, whether students can see it
  // yet, and what to do next. Awaited so a serverless invocation does not get
  // frozen mid-send, but never allowed to fail the creation: the listing
  // exists, and reporting an error now would send them back to re-create it.
  try {
    const email = user.email ?? ''
    if (email) {
      const stats = await getPlatformStats(db)
      await sendListingLiveEmail({
        to: email,
        propertyName: body.name.trim(),
        propertySlug: slug,
        // The listing is live either way now. The `needs_plan` version says
        // the true remaining thing: students can see this, and you will not be
        // able to read who inquires until you have a plan.
        state: state.canPublish ? 'live' : 'needs_plan',
        stats,
      })
    }
  } catch (err) {
    console.error('[properties] confirmation email failed:', err)
  }

  return Response.json({ slug, id: row.id })
}
