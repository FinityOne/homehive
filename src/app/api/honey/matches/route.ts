/**
 * POST /api/honey/matches
 *
 * What Honey (`src/lib/honey.ts`) asks for when a conversation reaches its
 * `matches` node: the live listings that fit, scored.
 *
 * Public and unauthenticated, exactly like the `/looking` form's POST — the
 * whole point of the concierge is that a student gets real answers before being
 * asked for anything. So this endpoint:
 *   • writes nothing, and reads only through the anonymous, session-less client
 *     the public pages already use (`getHomeCardsServer`),
 *   • validates every incoming field against the same closed unions the form
 *     and the database agree on, because the body arrives from the internet,
 *   • and scores with `findMatches`, the one matching engine. A second scoring
 *     rule living in a chat endpoint is how two surfaces start disagreeing
 *     about what fits.
 *
 * The misses come back with the matches and the UI prints them. A concierge
 * that hides the $200 overshoot is found out on the next click.
 */
import { getHomeCardsServer } from '@/lib/homeData'
import { findMatches, monthlyCost, type HousingMatch } from '@/lib/housingMatch'
import { criteriaFrom, sanitizeAnswers, summaryChips } from '@/lib/honey'
import type { HousingRequestCriteria } from '@/lib/housingRequests'

/** Six is what the matcher defaults to and what a chat column can show. */
const LIMIT = 6

export type HoneyMatchCard = {
  slug: string
  name: string
  href: string
  image: string | null
  /** What *this* student would pay a month — per room where the listing is by-room. */
  monthly: number
  /** The same figure split across the group, when they told Honey there is one. */
  perPerson: number | null
  beds: number
  baths: number
  commuteMinutes: number
  tier: 'strong' | 'close'
  score: number
  reasons: string[]
  misses: string[]
  listingType: string
  availableRooms: number
}

function toCard(m: HousingMatch, r: HousingRequestCriteria): HoneyMatchCard {
  const p = m.property
  const monthly = monthlyCost(p, r)
  const wholePlace = r.request_type === 'whole_place' || r.space_type === 'entire_place'

  return {
    slug: p.slug,
    name: p.name,
    href: `/homes/${p.slug}`,
    image: p.images?.[0] ?? null,
    monthly,
    // Only for a group taking a whole place: dividing a per-room price by the
    // number of friends would invent a discount that does not exist.
    perPerson: wholePlace && r.occupants > 1 ? Math.round(monthly / r.occupants) : null,
    beds: p.beds ?? 0,
    baths: p.baths ?? 0,
    commuteMinutes: m.commuteMinutes,
    tier: m.tier,
    score: m.score,
    reasons: m.reasons.slice(0, 3),
    misses: m.misses.slice(0, 2),
    listingType: p.listing_type,
    availableRooms: p.available ?? 0,
  }
}

export async function POST(req: Request) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = {}
  }

  const answers = sanitizeAnswers((body as Record<string, unknown>)?.answers ?? body)
  const criteria = criteriaFrom(answers)

  const properties = await getHomeCardsServer()
  const { matches, emptyReason } = findMatches(properties, criteria, LIMIT)

  return Response.json({
    chips: summaryChips(answers),
    matches: matches.map(m => toCard(m, criteria)),
    emptyReason,
  })
}
