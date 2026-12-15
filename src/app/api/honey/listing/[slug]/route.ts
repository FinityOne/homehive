/**
 * GET /api/honey/listing/<slug>
 *
 * The one listing the launcher's chat is standing on, trimmed to what a
 * 360px panel can show: the photos, and the figures behind "what does it cost
 * and is anything open".
 *
 * It exists because `HoneyBubble` mounts in the **root** layout: it knows the
 * slug from the path and nothing else, and reaching into the listing page's
 * client tree for its already-loaded row is exactly the coupling the window
 * event was introduced to avoid. One small read, fetched only when a student
 * actually asks — never on page load, so a listing that nobody chats on pays
 * nothing for this.
 *
 * Every figure here is a column. Honey states no price of her own anywhere
 * (see `src/lib/honey.ts`); this is how the panel can talk about money at all
 * — by quoting the listing's own row, the same row the page is rendering.
 *
 * Public and unauthenticated, through `getListingBySlug`, which is the
 * anonymous session-less client the public pages already use: it applies the
 * same visibility filters, so a listing the browse page will not show is a 404
 * here too.
 */
import { getListingBySlug } from '@/lib/homeData'

/** A chat bubble is not a gallery. Enough to swipe, not enough to scroll for. */
const MAX_PHOTOS = 10

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params
  const clean = (slug || '').replace(/[^a-z0-9-]/gi, '').slice(0, 120)
  if (!clean) return Response.json({ error: 'Not found' }, { status: 404 })

  const home = await getListingBySlug(clean)
  if (!home) return Response.json({ error: 'Not found' }, { status: 404 })

  // A rented listing's room counts still describe the building, not an offer,
  // so the status travels with them and the panel words itself accordingly.
  return Response.json({
    slug: home.slug,
    name: home.name,
    price: home.price,
    rentalMode: home.rental_mode,
    beds: home.beds,
    baths: home.baths,
    available: home.available,
    totalRooms: home.total_rooms,
    availableFrom: home.available_from,
    utilitiesIncluded: home.utilities_included,
    securityDeposit: home.security_deposit,
    listingStatus: home.listing_status,
    acceptingInquiries: home.accepting_inquiries,
    photos: home.images.filter(Boolean).slice(0, MAX_PHOTOS),
    rooms: home.rooms.map(r => ({
      name: r.name,
      price: r.price,
      isAvailable: r.is_available,
    })),
  })
}
