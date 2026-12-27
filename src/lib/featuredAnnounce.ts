/**
 * Announcing a newly featured listing to its landlord.
 *
 * There is more than one way to feature a listing — the star in the admin
 * table and the checkbox on the admin edit form — and an announcement that
 * only one of them sends is a feature that works by luck. Both call this.
 *
 * Server-only: it uses the service role, reads `profiles`, and sends mail.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendFeaturedEmail } from '@/lib/featuredEmails'
import { moveInLabel } from '@/lib/featuredHomes'
import { phoenixDay } from '@/lib/listingPulse'
import { getPlatformStats } from '@/lib/platformStats'

export type AnnounceResult = {
  emailed: boolean
  /** Why it did not go, when it did not. */
  reason?: 'already_announced' | 'no_owner' | 'no_email' | 'send_failed' | 'not_found'
}

// Named columns: everything the email can say about the home, and nothing it
// cannot.
const LISTING_SELECT = `
  id, slug, name, price, beds, owner_id,
  listing_type, available_from, sublease_start_date,
  property_images ( url, position, room_id )
`

type ImageRow = { url: string; position: number; room_id: string | null }

/** First general (non-room) photo, falling back to any photo. */
function coverOf(images: ImageRow[] | null | undefined): string | null {
  const imgs = [...(images ?? [])].sort((a, b) => a.position - b.position)
  return (imgs.filter(i => i.room_id == null)[0] ?? imgs[0])?.url ?? null
}

/**
 * Has this listing already been announced?
 *
 * An admin toggling a row off and on again while curating the shelf must not
 * re-announce the same news, so the email log is the dedup key. Keyed on slug
 * rather than id because that is what the log carries.
 */
export async function alreadyAnnounced(db: SupabaseClient, slug: string): Promise<boolean> {
  const { data } = await db
    .from('email_logs')
    .select('id')
    .eq('type', 'listing_featured')
    .contains('metadata', { propertySlug: slug })
    .limit(1)
  return !!data && data.length > 0
}

/**
 * Tell the owner of `propertyId` that we featured it.
 *
 * Never throws: featuring a listing is the product, the email is the courtesy,
 * and a bounced mailbox must not roll back a placement decision. The caller
 * gets back whether it actually went, so it can report a real count rather
 * than assuming its own success.
 */
export async function announceFeatured(
  db: SupabaseClient,
  propertyId: string,
  opts: { force?: boolean } = {}
): Promise<AnnounceResult> {
  const { data: listing } = await db
    .from('properties').select(LISTING_SELECT).eq('id', propertyId).maybeSingle()

  if (!listing) return { emailed: false, reason: 'not_found' }

  const row = listing as unknown as {
    slug: string; name: string; price: number | null; beds: number | null
    owner_id: string | null
    listing_type: 'standard_rental' | 'sublease' | 'lease_transfer'
    available_from: string | null; sublease_start_date: string | null
    property_images?: ImageRow[]
  }

  if (!opts.force && await alreadyAnnounced(db, row.slug)) {
    return { emailed: false, reason: 'already_announced' }
  }
  if (!row.owner_id) return { emailed: false, reason: 'no_owner' }

  // `profiles` has NO `first_name` column — selecting one nulls the whole row
  // and would take the recipient's address down with it. Only ask for columns
  // that exist.
  const { data: owner } = await db
    .from('profiles').select('email, full_name').eq('id', row.owner_id).maybeSingle()

  const to = ((owner?.email as string | null) ?? '').trim()
  if (!to) return { emailed: false, reason: 'no_email' }

  // A failed stats read degrades to zeros, and an empty stat row renders
  // nothing — so an outage drops the demand block rather than printing
  // "0 renters have inquired" under a listing we just promoted.
  const stats = await getPlatformStats(db).catch(() => undefined)

  const emailed = await sendFeaturedEmail({
    to,
    landlordName: ((owner?.full_name as string | null) ?? '').trim().split(/\s+/)[0] || null,
    properties: [{
      name: row.name,
      slug: row.slug,
      heroImage: coverOf(row.property_images),
      moveInLabel: moveInLabel(row, phoenixDay(new Date())),
      price: row.price,
      beds: row.beds,
    }],
    ...(stats ? { stats } : {}),
  })

  return emailed ? { emailed: true } : { emailed: false, reason: 'send_failed' }
}
