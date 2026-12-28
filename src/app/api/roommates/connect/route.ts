/**
 * POST  /api/roommates/connect — ask another student to be your roommate.
 * PATCH /api/roommates/connect — accept or decline a request you received.
 *
 * The one rule this route exists to enforce: contact details are released on
 * `accepted` and at no other moment. A pending request tells the recipient a
 * first name and an initial; the acceptance email is the first thing in the
 * system that carries an address or a phone number, and it goes to both sides
 * at once because by then both have agreed.
 */
import { NextRequest } from 'next/server'
import {
  callerFrom, loadOwnProfile, roommateAdmin, type ConnectionRow,
} from '@/lib/roommateServer'
import { PROFILE_COLUMNS, publicCard, matchable, type RoommateProfileRow } from '@/lib/roommateProfile'
import { scoreRoommate } from '@/lib/roommateMatch'
import { sendConnectionRequest, sendConnectionAccepted } from '@/lib/roommateEmails'

const MAX_MESSAGE = 500

/** How many requests one student may send in a day. A roommate search is a
 *  handful of conversations; 20 a day is somebody spraying the board. */
const DAILY_REQUEST_CAP = 20

export async function POST(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const me = await loadOwnProfile(caller)
  if (!me) return Response.json({ error: 'Create your roommate profile first.' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const toProfileId = typeof body.profileId === 'string' ? body.profileId : ''
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, MAX_MESSAGE) : ''

  if (!toProfileId) return Response.json({ error: 'Which student?' }, { status: 400 })
  if (toProfileId === me.id) return Response.json({ error: 'That is you.' }, { status: 400 })

  const { data: targetRow } = await roommateAdmin
    .from('roommate_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', toProfileId)
    .maybeSingle()
  const target = targetRow as unknown as RoommateProfileRow | null
  if (!target || target.status !== 'active') {
    return Response.json({ error: 'That profile is no longer available.' }, { status: 404 })
  }
  // A hidden student is not reachable. They kept their profile; they withdrew
  // from the board, and a request is exactly what they turned off.
  if (target.visibility !== 'matches') {
    return Response.json({ error: 'That student is not accepting requests right now.' }, { status: 409 })
  }

  // The match has to actually be a match — the same hard filters the board
  // applies. Otherwise a crafted request id walks straight past the gender,
  // smoking and pet answers both students gave.
  const match = scoreRoommate(matchable(me), matchable(target))
  if (!match) {
    return Response.json({ error: 'You two are not a match on something one of you said was non-negotiable.' }, { status: 409 })
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count } = await roommateAdmin
    .from('roommate_connections')
    .select('id', { count: 'exact', head: true })
    .eq('from_profile_id', me.id)
    .gte('created_at', dayAgo)
  if ((count ?? 0) >= DAILY_REQUEST_CAP) {
    return Response.json({ error: 'You have sent a lot of requests today. Try again tomorrow.' }, { status: 429 })
  }

  // Already asked, or already been asked? Both are answered here rather than
  // by a unique-violation, because the second case is the interesting one: if
  // they asked us first, this press is an acceptance.
  const { data: existing } = await roommateAdmin
    .from('roommate_connections')
    .select('id, created_at, responded_at, from_profile_id, to_profile_id, status, message, score')
    .or(
      `and(from_profile_id.eq.${me.id},to_profile_id.eq.${toProfileId}),` +
      `and(from_profile_id.eq.${toProfileId},to_profile_id.eq.${me.id})`
    )
  const rows = (existing ?? []) as ConnectionRow[]

  const mineAlready = rows.find(r => r.from_profile_id === me.id)
  if (mineAlready) {
    if (mineAlready.status === 'declined') {
      return Response.json({ error: 'They have already answered this one.' }, { status: 409 })
    }
    return Response.json({ ok: true, status: mineAlready.status, alreadySent: true })
  }

  const theirsPending = rows.find(r => r.to_profile_id === me.id && r.status === 'pending')
  if (theirsPending) {
    return acceptConnection(theirsPending, me, target)
  }

  const { error } = await roommateAdmin
    .from('roommate_connections')
    .insert({
      from_profile_id: me.id,
      to_profile_id: toProfileId,
      message: message || null,
      score: match.score,
    })
  if (error) {
    console.error('[roommates/connect] insert failed', error.message)
    return Response.json({ error: 'Could not send that request. Please try again.' }, { status: 500 })
  }

  // The request email is what actually reaches the other student — most of
  // this audience is not sitting in the portal — but a failed send must not
  // undo a request that is already recorded. It is reported, not thrown.
  const email = await sendConnectionRequest({
    toEmail: target.email,
    toFirstName: target.first_name,
    fromCard: publicCard(me, false),
    message: message || null,
    agreements: match.agreements,
  })

  return Response.json({ ok: true, status: 'pending', emailed: email.sent })
}

export async function PATCH(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const me = await loadOwnProfile(caller)
  if (!me) return Response.json({ error: 'No roommate profile.' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const connectionId = typeof body.connectionId === 'string' ? body.connectionId : ''
  const decision = body.decision === 'accept' ? 'accept' : body.decision === 'decline' ? 'decline' : null
  if (!connectionId || !decision) {
    return Response.json({ error: 'Say which request and whether you accept it.' }, { status: 400 })
  }

  const { data: row } = await roommateAdmin
    .from('roommate_connections')
    .select('id, created_at, responded_at, from_profile_id, to_profile_id, status, message, score')
    .eq('id', connectionId)
    .maybeSingle()
  const connection = row as ConnectionRow | null

  // Only the recipient answers. The sender pressing accept on their own request
  // would be a one-tap way to publish somebody else's phone number.
  if (!connection || connection.to_profile_id !== me.id) {
    return Response.json({ error: 'Request not found.' }, { status: 404 })
  }
  if (connection.status !== 'pending') {
    return Response.json({ error: 'You have already answered this one.' }, { status: 409 })
  }

  if (decision === 'decline') {
    await roommateAdmin
      .from('roommate_connections')
      .update({ status: 'declined', responded_at: new Date().toISOString() })
      .eq('id', connection.id)
      .eq('status', 'pending')
    // Nothing is emailed on a decline. The sender learns it from their own
    // board, and a "you were turned down" email is a notification nobody has
    // ever wanted.
    return Response.json({ ok: true, status: 'declined' })
  }

  const { data: senderRow } = await roommateAdmin
    .from('roommate_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', connection.from_profile_id)
    .maybeSingle()
  const sender = senderRow as unknown as RoommateProfileRow | null
  if (!sender) return Response.json({ error: 'That student is no longer here.' }, { status: 404 })

  return acceptConnection(connection, me, sender)
}

/**
 * Mark a connection accepted and tell both sides, with contact details.
 *
 * Shared by PATCH (the recipient pressing Accept) and POST (pressing Connect on
 * somebody who already asked you, which is the same consent expressed the other
 * way round). The status write is guarded on `status = 'pending'` so two taps
 * cannot send the pair of emails twice.
 */
async function acceptConnection(
  connection: ConnectionRow,
  me: RoommateProfileRow,
  other: RoommateProfileRow,
): Promise<Response> {
  const { data: updated } = await roommateAdmin
    .from('roommate_connections')
    .update({ status: 'accepted', responded_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()

  if (!updated) {
    return Response.json({ ok: true, status: 'accepted', alreadyAccepted: true })
  }

  const results = await Promise.all([
    sendConnectionAccepted({
      toEmail: me.email,
      toFirstName: me.first_name,
      otherCard: publicCard(other, true),
    }),
    sendConnectionAccepted({
      toEmail: other.email,
      toFirstName: other.first_name,
      otherCard: publicCard(me, true),
    }),
  ])

  return Response.json({
    ok: true,
    status: 'accepted',
    emailed: results.every(r => r.sent),
    contact: publicCard(other, true).contact,
  })
}
