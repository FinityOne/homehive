/**
 * The reach board: what has been distributed for each landlord, and when.
 *
 * ── Who counts as a landlord here ────────────────────────────────────────────
 *
 * Whoever owns a row in `properties`, not whoever has `profiles.role =
 * 'landlord'`. That column is unreliable for this purpose in a way that has
 * already broken an audience once on this platform — the paying owner of the
 * largest portfolio has `role = 'admin'` — so a board keyed on the role would
 * silently omit the accounts that matter most. Ownership of a listing is the
 * only fact that makes reach work possible, so it is the fact used.
 *
 * ── What is public ───────────────────────────────────────────────────────────
 *
 * Every listing is fetched, and whether a student can open it is decided here
 * with the same five filters the public feed uses, then handed to
 * `landlordReach` as a boolean. Two reasons it is not a second filtered query:
 * a landlord whose only listing is rented still needs a row (their headline is
 * "nothing live to promote"), and the arithmetic of "2 of 5 live" needs both
 * numbers in one place.
 */
import { requireAdmin, growthAdmin } from '../_guard'
import { reachBoard } from '@/lib/landlordReach'
import { isPublicStatus, type ListingStatus } from '@/lib/listingStatus'
import { planGrantsAccess } from '@/lib/landlordPlans'
import { billingToday } from '@/lib/rentPayments'

type PropertyRow = {
  id: string
  slug: string
  name: string
  /** The owning landlord. `properties` names this column `owner_id`, not
   *  `landlord_id` — the rest of the platform owns a listing through
   *  `owner_id`, and only the reach engine speaks of a `landlord_id`. */
  owner_id: string | null
  listing_status: string | null
  show_when_rented: boolean | null
  admin_status: string | null
  is_active: boolean | null
  is_test: boolean | null
  archived_at: string | null
}

export async function GET(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 90), 1), 365)
  const since = new Date(Date.now() - days * 86_400_000).toISOString()

  const { data: properties, error } = await growthAdmin
    .from('properties')
    .select(`
      id, slug, name, owner_id, listing_status, show_when_rented,
      admin_status, is_active, is_test, archived_at
    `)
    .limit(2_000)
    .returns<PropertyRow[]>()

  if (error) {
    console.error('[growth/landlords] properties failed', error)
    return Response.json({ error: error.message }, { status: 500 })
  }

  const rows = (properties ?? []).filter(p => p.owner_id)
  const landlordIds = [...new Set(rows.map(p => p.owner_id!))]
  if (!landlordIds.length) return Response.json({ board: [], days, today: billingToday() })

  const slugs = rows.map(p => p.slug)

  const [profilesRes, plansRes, campaignsRes, viewsRes, leadsRes, sendsRes] = await Promise.all([
    // `profiles` is selected by named column on purpose. It has no
    // `first_name`, and asking for one nulls the whole row rather than erroring
    // — which is how every landlord rent email silently stopped once before.
    growthAdmin.from('profiles').select('id, email, full_name').in('id', landlordIds),
    growthAdmin.from('landlord_plans').select('landlord_id, plan_type, status').in('landlord_id', landlordIds),
    growthAdmin
      .from('growth_campaigns')
      .select('property_id, channel, created_at')
      .eq('is_archived', false)
      // Only campaigns WE minted. This board answers "what has been done for
      // this account, and when", and ranks the landlords nobody has promoted.
      // A landlord who flyers their own house from /landlord/promote owns their
      // campaign rows (`owner_id` is set), and counting those here would mark
      // the one building that is asking for help as already handled.
      .is('owner_id', null)
      .limit(5_000),
    growthAdmin
      .from('property_page_views')
      .select('property_slug, session_id, created_at')
      .in('property_slug', slugs.slice(0, 500))
      .gte('created_at', since)
      .limit(20_000),
    growthAdmin
      .from('leads')
      .select('property, created_at')
      .gte('created_at', since)
      .limit(5_000),
    growthAdmin.from('growth_share_sends').select('landlord_id, sent_at').eq('status', 'sent').limit(5_000),
  ])

  const profileById = new Map((profilesRes.data ?? []).map(p => [p.id, p]))
  const planById = new Map((plansRes.data ?? []).map(p => [p.landlord_id, p]))

  // A campaign carries no landlord of its own — it points at a property — so
  // ownership is resolved through the listing it names. A portfolio-wide
  // campaign (no property) belongs to nobody in particular and is dropped here,
  // which is the same rule `landlordReach` applies to the gap count.
  const ownerByProperty = new Map(rows.map(p => [p.id, p.owner_id!]))

  const board = reachBoard({
    landlords: landlordIds.map(id => {
      const profile = profileById.get(id)
      const plan = planById.get(id)
      return {
        id,
        email: profile?.email ?? null,
        full_name: profile?.full_name ?? null,
        plan_active: planGrantsAccess(plan?.plan_type, plan?.status),
      }
    }),
    listings: rows.map(p => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      landlord_id: p.owner_id!,
      public:
        p.is_active === true &&
        p.admin_status === 'active' &&
        p.is_test === false &&
        !p.archived_at &&
        // A null status is not a public one. Defaulting it to 'inactive'
        // rather than trusting the cast keeps a half-written row out of the
        // promotable set instead of accidentally into it.
        isPublicStatus({
          listing_status: (p.listing_status ?? 'inactive') as ListingStatus,
          show_when_rented: !!p.show_when_rented,
        }),
    })),
    campaigns: (campaignsRes.data ?? [])
      .filter(c => c.property_id && ownerByProperty.has(c.property_id))
      .map(c => ({
        property_id: c.property_id,
        channel: c.channel,
        created_at: c.created_at,
        landlord_id: ownerByProperty.get(c.property_id!) ?? null,
      })),
    views: (viewsRes.data ?? []) as Array<{ property_slug: string | null; session_id: string | null; created_at: string }>,
    leads: (leadsRes.data ?? []) as Array<{ property: string | null; created_at: string }>,
    shareSends: (sendsRes.data ?? []) as Array<{ landlord_id: string; sent_at: string }>,
    today: billingToday(),
  })

  return Response.json({ board, days, today: billingToday() })
}
