/**
 * GET /api/roommates/directory — who is looking for a roommate, publicly.
 *
 * The one route in this feature that answers an unauthenticated request, which
 * is the entire reason it exists: `/roommates` used to be a form that showed a
 * student nothing until they had answered eighteen questions and created an
 * account. A board they can read first is what makes answering the questions
 * worth doing — you can see there are people here before you tell us anything.
 *
 * It returns `directoryCard`s, which are built by taking a `publicCard` apart
 * and keeping a subset (see src/lib/roommateProfile.ts). No surname, no last
 * initial, no email, no phone, no photo and no free-text intro leaves this
 * route, whoever is asking. There is no parameter that widens it.
 *
 * The pool is the same one the matcher works from — `status = 'active'` and
 * `visibility = 'matches'` — so a student who switched themselves to hidden is
 * absent here exactly as they are absent from everybody's board.
 */
import { NextRequest } from 'next/server'
import { roommateAdmin } from '@/lib/roommateServer'
import {
  PROFILE_COLUMNS, directoryCard, type RoommateProfileRow,
} from '@/lib/roommateProfile'

/** One screenful and then some. The board is browsable, not a data export. */
const PAGE_SIZE = 24
const MAX_PAGE_SIZE = 48

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '', 10) || PAGE_SIZE),
  )
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '', 10) || 0)
  const campus = (url.searchParams.get('campus') ?? '').trim()

  // `count: 'exact'` on the same filtered query, so "showing 24 of 61" is the
  // real 61 rather than the length of the page. A board that cannot say how
  // big it is reads as either enormous or empty, and it is neither.
  let query = roommateAdmin
    .from('roommate_profiles')
    .select(PROFILE_COLUMNS, { count: 'exact' })
    .eq('status', 'active')
    .eq('visibility', 'matches')
    .order('last_active_at', { ascending: false })
    .range(offset, offset + limit - 1)

  // The only filter offered, and it is the only one that changes the answer to
  // "could I actually live with this person" without us guessing: a Polytechnic
  // student and a Tempe student are a 40-minute commute apart. Everything else
  // — budget, lifestyle, move-in — is what the matcher is for, and a public
  // page that let you sort strangers by budget is a different product.
  if (campus) query = query.eq('campus', campus)

  const { data, count, error } = await query
  if (error) {
    console.error('[roommates/directory] query failed', error.message)
    return Response.json({ error: 'Could not load the board right now.' }, { status: 500 })
  }

  const rows = (data ?? []) as unknown as RoommateProfileRow[]

  return Response.json({
    students: rows.map(directoryCard),
    total: count ?? rows.length,
    offset,
    limit,
  })
}
