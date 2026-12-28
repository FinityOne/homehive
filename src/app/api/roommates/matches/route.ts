/**
 * GET /api/roommates/matches — the other ASU students this one should live with.
 *
 * Runs under the service role because the read is "everybody else's row", and
 * returns **cards**, never rows: `publicCard` strips the surname, email and
 * phone unless the pair has an accepted connection. See src/lib/roommateProfile.ts.
 *
 * The pool is deliberately small and explicit:
 *   • `status = 'active'` — not a superseded duplicate, not retired
 *   • `visibility = 'matches'` — they asked to be listed
 *   • scored above CLOSE_SCORE, with no hard incompatibility either way
 *
 * And it is honest when the pool is thin. Five profiles in a brand-new market
 * is five profiles; a page that dresses that up as "your top matches" is
 * lying, so the response carries `poolSize` and the UI says what it is working
 * from.
 */
import { NextRequest } from 'next/server'
import {
  callerFrom, loadOwnProfile, roommateAdmin, loadConnections, connectionIndex, touchActive,
} from '@/lib/roommateServer'
import { PROFILE_COLUMNS, publicCard, matchable, type RoommateProfileRow } from '@/lib/roommateProfile'
import { rankRoommates, profileStrength } from '@/lib/roommateMatch'

export async function GET(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const me = await loadOwnProfile(caller)
  if (!me) return Response.json({ profile: null, matches: [], requests: [], poolSize: 0 })

  // Opening the board is the strongest signal a student is still looking.
  touchActive(me.id).catch(() => {})

  const [{ data: others }, connections] = await Promise.all([
    roommateAdmin
      .from('roommate_profiles')
      .select(PROFILE_COLUMNS)
      .eq('status', 'active')
      .eq('visibility', 'matches')
      .neq('id', me.id)
      .order('last_active_at', { ascending: false })
      .limit(400),
    loadConnections(me.id),
  ])

  const rows = ((others ?? []) as unknown as RoommateProfileRow[])
  const byId = new Map(rows.map(r => [r.id, r]))
  const links = connectionIndex(me.id, connections)

  // Somebody you are already talking to may since have gone hidden, which keeps
  // them out of the pool query above. A conversation must not vanish because
  // the other person stopped looking — fetch anyone we have a live connection
  // with but no row for, so accepted contacts and pending requests survive it.
  const missing = connections
    .filter(c => c.status !== 'declined')
    .map(c => (c.from_profile_id === me.id ? c.to_profile_id : c.from_profile_id))
    .filter(id => !byId.has(id))
  if (missing.length > 0) {
    const { data: extra } = await roommateAdmin
      .from('roommate_profiles')
      .select(PROFILE_COLUMNS)
      .in('id', Array.from(new Set(missing)))
    for (const row of ((extra ?? []) as unknown as RoommateProfileRow[])) byId.set(row.id, row)
  }

  const ranked = rankRoommates(matchable(me), rows.map(matchable))

  const matches = ranked.map(m => {
    const row = byId.get(m.profileId)!
    const link = links.get(m.profileId)
    return {
      ...m,
      card: publicCard(row, link?.status === 'accepted'),
      connection: link ? { status: link.status, incoming: link.incoming } : null,
    }
  })
  // A declined request means "do not show me this person again", from whichever
  // side declined it. Dropped here rather than in the engine: it is a fact
  // about this pair's history, not about their compatibility.
  .filter(m => m.connection?.status !== 'declined')

  // Incoming requests are answered on their own screen, and they include people
  // the matcher never ranked — somebody can ask you from a profile you scored
  // below the floor, and a request is still a request.
  const requests = connections
    .filter(c => c.to_profile_id === me.id && c.status === 'pending')
    .map(c => {
      const row = byId.get(c.from_profile_id)
      return row
        ? {
            connectionId: c.id,
            sentAt: c.created_at,
            message: c.message,
            score: c.score,
            card: publicCard(row, false),
          }
        : null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  // Who has already said yes to them. Contact details live here and nowhere
  // else, and only because both students pressed Accept.
  const accepted = connections
    .filter(c => c.status === 'accepted')
    .map(c => {
      const otherId = c.from_profile_id === me.id ? c.to_profile_id : c.from_profile_id
      const row = byId.get(otherId)
      return row ? { connectionId: c.id, card: publicCard(row, true) } : null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  return Response.json({
    profile: me,
    strength: profileStrength(me),
    matches,
    requests,
    accepted,
    poolSize: rows.length,
  })
}
