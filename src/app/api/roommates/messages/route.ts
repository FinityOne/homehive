/**
 * GET  /api/roommates/messages              — my conversations
 * GET  /api/roommates/messages?connectionId= — one thread, and mark it read
 * POST /api/roommates/messages              — say something
 *
 * A conversation exists only on an **accepted** connection, and that is checked
 * here on every single call rather than once when the thread is opened. The UI
 * never shows a message box on a pending request, but the UI is not a security
 * boundary and a connection id is guessable-adjacent — it appears in the
 * caller's own payloads. So: load the connection, prove the caller is on it,
 * prove it is accepted, and only then read or write.
 *
 * ── THE FIRST BUBBLE ─────────────────────────────────────────────────────────
 * `roommate_connections.message` is what the sender wrote when they asked. It
 * is not a row in `roommate_messages` — it predates the thread and it is capped
 * differently — but it is unmistakably the first thing said, so the thread read
 * prepends it as a synthetic message with the connection's `created_at` and the
 * requester as its sender. It carries `id: 'request'` so the client can key it
 * without pretending it is a real row, and nothing writes to it.
 *
 * ── WHAT IS IN A THREAD PAYLOAD ──────────────────────────────────────────────
 * The other student's card, built with `publicCard(row, true)`. The `true` is
 * correct and deliberate: a thread only exists on an accepted connection, which
 * is precisely the state in which contact details are released. It is the same
 * card the acceptance email already sent to both sides.
 */
import { NextRequest } from 'next/server'
import {
  callerFrom, loadOwnProfile, roommateAdmin, touchActive, type ConnectionRow,
} from '@/lib/roommateServer'
import { PROFILE_COLUMNS, publicCard, type RoommateProfileRow } from '@/lib/roommateProfile'
import { sendRoommateMessage } from '@/lib/roommateEmails'

const MAX_BODY = 2000

/** Matches the table's own `roommate_messages_body_len` check constraint. */
type MessageRow = {
  id: string
  created_at: string
  connection_id: string
  sender_profile_id: string
  body: string
  read_at: string | null
}

const CONNECTION_COLUMNS =
  'id, created_at, responded_at, from_profile_id, to_profile_id, status, message, score'

/**
 * The connection this request is about, if the caller is on it and it is
 * accepted. Returns a `Response` on every refusal so callers can simply
 * forward it — there is no way to use this helper and forget a check.
 */
async function openThread(connectionId: string, myProfileId: string): Promise<
  { connection: ConnectionRow; otherId: string } | Response
> {
  if (!connectionId) {
    return Response.json({ error: 'Which conversation?' }, { status: 400 })
  }

  const { data } = await roommateAdmin
    .from('roommate_connections')
    .select(CONNECTION_COLUMNS)
    .eq('id', connectionId)
    .maybeSingle()
  const connection = data as ConnectionRow | null

  // A connection the caller is not on is reported as missing rather than as
  // forbidden: "that is not yours" confirms it exists.
  if (
    !connection ||
    (connection.from_profile_id !== myProfileId && connection.to_profile_id !== myProfileId)
  ) {
    return Response.json({ error: 'Conversation not found.' }, { status: 404 })
  }

  if (connection.status !== 'accepted') {
    return Response.json(
      { error: 'You can message each other once you have both accepted.' },
      { status: 409 },
    )
  }

  const otherId =
    connection.from_profile_id === myProfileId
      ? connection.to_profile_id
      : connection.from_profile_id

  return { connection, otherId }
}

/** The request's own message, as the thread's opening line. */
function requestBubble(connection: ConnectionRow): MessageRow[] {
  if (!connection.message) return []
  return [{
    id: 'request',
    created_at: connection.created_at,
    connection_id: connection.id,
    sender_profile_id: connection.from_profile_id,
    body: connection.message,
    read_at: connection.responded_at,
  }]
}

export async function GET(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const me = await loadOwnProfile(caller)
  if (!me) return Response.json({ threads: [], unread: 0 })

  const connectionId = new URL(req.url).searchParams.get('connectionId') ?? ''
  return connectionId ? oneThread(connectionId, me) : allThreads(me)
}

/**
 * Every conversation, newest activity first, for the list view.
 *
 * Two queries rather than a join: the connections, then every message on them
 * in one `in (...)`. A student has a handful of accepted connections, so the
 * message set is small, and reducing it in JS keeps the last-message and
 * unread-count rules in the same place as the thread read's rules.
 */
async function allThreads(me: RoommateProfileRow): Promise<Response> {
  const { data: connData } = await roommateAdmin
    .from('roommate_connections')
    .select(CONNECTION_COLUMNS)
    .eq('status', 'accepted')
    .or(`from_profile_id.eq.${me.id},to_profile_id.eq.${me.id}`)
  const connections = (connData ?? []) as ConnectionRow[]

  if (connections.length === 0) return Response.json({ threads: [], unread: 0 })

  const otherIds = connections.map(c =>
    c.from_profile_id === me.id ? c.to_profile_id : c.from_profile_id)

  const [{ data: msgData }, { data: peopleData }] = await Promise.all([
    roommateAdmin
      .from('roommate_messages')
      .select('id, created_at, connection_id, sender_profile_id, body, read_at')
      .in('connection_id', connections.map(c => c.id))
      .order('created_at', { ascending: true }),
    roommateAdmin
      .from('roommate_profiles')
      .select(PROFILE_COLUMNS)
      .in('id', otherIds),
  ])

  const messages = (msgData ?? []) as MessageRow[]
  const people = new Map(
    ((peopleData ?? []) as unknown as RoommateProfileRow[]).map(r => [r.id, r]),
  )

  let unread = 0
  const threads = connections.map(connection => {
    const otherId = connection.from_profile_id === me.id
      ? connection.to_profile_id
      : connection.from_profile_id
    const row = people.get(otherId)
    if (!row) return null

    const mine = [...requestBubble(connection), ...messages.filter(m => m.connection_id === connection.id)]
    const last = mine[mine.length - 1] ?? null
    // Unread is "they wrote it and I have not opened the thread". The request
    // bubble is excluded — accepting it *was* reading it.
    const mineUnread = messages.filter(
      m => m.connection_id === connection.id && m.sender_profile_id !== me.id && !m.read_at,
    ).length
    unread += mineUnread

    return {
      connectionId: connection.id,
      card: publicCard(row, true),
      unread: mineUnread,
      messageCount: mine.length,
      lastMessage: last
        ? { body: last.body, at: last.created_at, fromMe: last.sender_profile_id === me.id }
        : null,
      // Falls back to the acceptance, so a thread nobody has written in yet
      // still sorts by when it opened rather than to the bottom.
      lastAt: last?.created_at ?? connection.responded_at ?? connection.created_at,
    }
  }).filter((t): t is NonNullable<typeof t> => t !== null)

  threads.sort((a, b) => b.lastAt.localeCompare(a.lastAt))

  return Response.json({ threads, unread })
}

/** One conversation, and the side effect of opening it: it is now read. */
async function oneThread(connectionId: string, me: RoommateProfileRow): Promise<Response> {
  const opened = await openThread(connectionId, me.id)
  if (opened instanceof Response) return opened
  const { connection, otherId } = opened

  const [{ data: msgData }, { data: otherData }] = await Promise.all([
    roommateAdmin
      .from('roommate_messages')
      .select('id, created_at, connection_id, sender_profile_id, body, read_at')
      .eq('connection_id', connection.id)
      .order('created_at', { ascending: true }),
    roommateAdmin
      .from('roommate_profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', otherId)
      .maybeSingle(),
  ])

  const other = otherData as unknown as RoommateProfileRow | null
  if (!other) return Response.json({ error: 'That student is no longer here.' }, { status: 404 })

  const messages = (msgData ?? []) as MessageRow[]

  // Opening the thread marks the other side's messages read. Guarded on
  // `read_at is null` so re-opening does not keep rewriting the timestamp, and
  // not awaited into the response path — a failed write must not stop a
  // student reading their messages.
  if (messages.some(m => m.sender_profile_id !== me.id && !m.read_at)) {
    roommateAdmin
      .from('roommate_messages')
      .update({ read_at: new Date().toISOString() })
      .eq('connection_id', connection.id)
      .neq('sender_profile_id', me.id)
      .is('read_at', null)
      .then(({ error }) => {
        if (error) console.error('[roommates/messages] mark-read failed', error.message)
      })
  }

  touchActive(me.id).catch(() => {})

  return Response.json({
    connectionId: connection.id,
    card: publicCard(other, true),
    myProfileId: me.id,
    messages: [...requestBubble(connection), ...messages].map(m => ({
      id: m.id,
      body: m.body,
      at: m.created_at,
      fromMe: m.sender_profile_id === me.id,
      isRequest: m.id === 'request',
    })),
  })
}

export async function POST(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const me = await loadOwnProfile(caller)
  if (!me) return Response.json({ error: 'Create your roommate profile first.' }, { status: 404 })

  const payload = await req.json().catch(() => ({}))
  const connectionId = typeof payload.connectionId === 'string' ? payload.connectionId : ''
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, MAX_BODY) : ''

  if (!body) return Response.json({ error: 'Write something first.' }, { status: 400 })

  const opened = await openThread(connectionId, me.id)
  if (opened instanceof Response) return opened
  const { connection, otherId } = opened

  const { data: inserted, error } = await roommateAdmin
    .from('roommate_messages')
    .insert({ connection_id: connection.id, sender_profile_id: me.id, body })
    .select('id, created_at, connection_id, sender_profile_id, body, read_at')
    .maybeSingle()

  if (error || !inserted) {
    console.error('[roommates/messages] insert failed', error?.message)
    return Response.json({ error: 'Could not send that. Please try again.' }, { status: 500 })
  }

  const message = inserted as MessageRow

  // Most of this audience is not sitting in the portal, so the email is what
  // actually reaches them — but it carries no part of the message body and the
  // send is reported rather than thrown. A failed notification must not undo a
  // message that is already saved and already visible to its sender.
  const { data: otherData } = await roommateAdmin
    .from('roommate_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', otherId)
    .maybeSingle()
  const other = otherData as unknown as RoommateProfileRow | null

  let emailed = false
  if (other) {
    const sent = await sendRoommateMessage({
      toEmail: other.email,
      toFirstName: other.first_name,
      fromFirstName: me.first_name,
    })
    emailed = sent.sent
  }

  return Response.json({
    ok: true,
    emailed,
    message: { id: message.id, body: message.body, at: message.created_at, fromMe: true, isRequest: false },
  })
}
