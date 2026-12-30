/**
 * GET  /api/messages                   — my listing conversations
 * GET  /api/messages?conversationId=   — one thread, and mark it read
 * POST /api/messages                   — reply
 *
 * One route for both sides. Which side the caller is on is **derived** from the
 * conversation — `sideOf` compares the caller's user id and email against the
 * row's `owner_id` and `renter_email` — and is never taken from the request. A
 * client that could name its own role could read the unmasked half of a thread
 * it is gated out of, so it does not get to.
 *
 * That is also why there is one route rather than a landlord one and a renter
 * one: the two would differ only in which id they compare, and keeping them
 * together means the masking, the read receipts and the reply rules cannot
 * drift apart between the two portals.
 *
 * ── THE MASK ─────────────────────────────────────────────────────────────────
 * A landlord with no active plan reads a thread masked: the renter's name, the
 * address and every message body the renter wrote are replaced. Their own
 * replies are not. See `maskThread`/`maskMessages` in src/lib/listingMessages.ts
 * for why a locked thread is shown at all rather than hidden.
 *
 * A renter is never masked. They are not the one being sold anything.
 */
import { NextRequest } from 'next/server'
import { describeListingContact } from '@/lib/listingContact'
import { maskMessages } from '@/lib/listingMessages'
import {
  messageAdmin, callerFrom, claimConversations, ownerCanRead, propertyBits,
  sideOf, buildThread, toMessage, markRead,
  CONVERSATION_COLUMNS, MESSAGE_COLUMNS,
  type Caller, type ConversationRow, type MessageRow,
} from '@/lib/listingMessageServer'
import {
  sendLandlordMessageNotice, sendRenterReplyNotice,
} from '@/lib/listingMessageEmails'

const MAX_BODY = 4000

/** The landlord's display name for a property, as the listing page shows it. */
async function landlordNameFor(ownerId: string | null, ownerPlanActive: boolean | null): Promise<string> {
  if (!ownerId) return 'The landlord'
  const { data: profile } = await messageAdmin
    .from('profiles')
    .select('full_name')
    .eq('id', ownerId)
    .maybeSingle()
  const contact = describeListingContact({
    ownerId,
    ownerFullName: profile?.full_name ?? null,
    ownerPlanActive,
  })
  return contact.firstName || 'The landlord'
}

/**
 * Every conversation this caller is on either side of.
 *
 * Matched on ids alone, not on the email address, for two reasons. The caller's
 * threads have all had `renter_user_id` written by `claimConversations`, which
 * every entry point awaits before calling this — so an email clause would match
 * nothing an id clause does not. And `or()` takes a filter *string*: an address
 * interpolated into it is caller-controlled input inside PostgREST's own
 * comma-and-parenthesis grammar, where `ilike` additionally reads `*` as a
 * wildcard. There is no reason to put a user's text in there at all.
 *
 * `sideOf` still compares the address, in memory, where it is just a string
 * comparison — that is what closes the gap for a thread claimed a moment ago.
 */
async function myConversations(caller: Caller): Promise<ConversationRow[]> {
  const { data } = await messageAdmin
    .from('listing_conversations')
    .select(CONVERSATION_COLUMNS)
    .or(`owner_id.eq.${caller.userId},renter_user_id.eq.${caller.userId}`)
    .order('last_message_at', { ascending: false })
    .limit(300)
  return (data ?? []) as ConversationRow[]
}

export async function GET(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  // Attach anything they started while logged out, before reading. Awaited
  // rather than fired off, because the read immediately after it is the whole
  // reason it runs.
  await claimConversations(caller)

  const conversationId = new URL(req.url).searchParams.get('conversationId') ?? ''
  return conversationId ? oneThread(conversationId, caller) : allThreads(caller)
}

async function allThreads(caller: Caller): Promise<Response> {
  const conversations = await myConversations(caller)
  if (conversations.length === 0) {
    return Response.json({ threads: [], unread: 0, locked: false })
  }

  const [{ data: msgData }, properties, canRead] = await Promise.all([
    messageAdmin
      .from('listing_messages')
      .select(MESSAGE_COLUMNS)
      .in('conversation_id', conversations.map(c => c.id))
      .order('created_at', { ascending: true }),
    propertyBits(conversations.map(c => c.property_id)),
    ownerCanRead(caller.userId),
  ])
  const messages = (msgData ?? []) as MessageRow[]

  // One lookup per distinct owner, not per thread: a renter talking to the same
  // landlord about three places should not cost three profile reads.
  const ownerIds = Array.from(new Set(conversations.map(c => c.owner_id).filter((id): id is string => !!id)))
  const names = new Map<string, string>()
  await Promise.all(ownerIds.map(async id => {
    names.set(id, await landlordNameFor(id, null))
  }))

  let unread = 0
  const threads = conversations.map(conversation => {
    const side = sideOf(conversation, caller)
    if (!side) return null
    // A landlord with no plan reads masked; a renter is never gated.
    const locked = side === 'landlord' && !canRead
    const thread = buildThread({
      conversation,
      messages,
      property: properties.get(conversation.property_id),
      side,
      locked,
      landlordName: (conversation.owner_id && names.get(conversation.owner_id)) || 'The landlord',
    })
    if (thread) unread += thread.unread
    return thread
  }).filter((t): t is NonNullable<typeof t> => t !== null)

  return Response.json({
    threads,
    unread,
    // True when this caller is a landlord whose threads are masked. The inbox
    // reads it to draw the upgrade prompt once, above the list, rather than
    // once per locked row.
    locked: threads.some(t => t.locked),
  })
}

async function oneThread(conversationId: string, caller: Caller): Promise<Response> {
  const { data } = await messageAdmin
    .from('listing_conversations')
    .select(CONVERSATION_COLUMNS)
    .eq('id', conversationId)
    .maybeSingle()
  const conversation = data as ConversationRow | null

  const side = conversation ? sideOf(conversation, caller) : null
  // Not-yours is reported as missing rather than forbidden: "that is not yours"
  // confirms it exists.
  if (!conversation || !side) {
    return Response.json({ error: 'Conversation not found.' }, { status: 404 })
  }

  const [{ data: msgData }, properties, canRead] = await Promise.all([
    messageAdmin
      .from('listing_messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: true }),
    propertyBits([conversation.property_id]),
    ownerCanRead(caller.userId),
  ])

  const property = properties.get(conversation.property_id)
  if (!property) return Response.json({ error: 'That listing no longer exists.' }, { status: 404 })

  const locked = side === 'landlord' && !canRead
  const rows = (msgData ?? []) as MessageRow[]

  // A locked landlord has not read anything, so nothing is marked read. Marking
  // it would hide the unread badge that is the only honest signal they have
  // that somebody is waiting on them.
  if (!locked) markRead(conversation.id, side)

  return Response.json({
    conversationId: conversation.id,
    side,
    locked,
    propertySlug: property.slug,
    propertyName: property.name,
    propertyImage: property.image,
    withName: locked
      ? 'A student'
      : side === 'landlord'
        ? (conversation.renter_name?.trim() || 'A student')
        : await landlordNameFor(conversation.owner_id, null),
    withEmail: locked ? null : side === 'landlord' ? conversation.renter_email : null,
    messages: maskMessages(rows.map(r => toMessage(r, side)), locked),
  })
}

export async function POST(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  await claimConversations(caller)

  const payload = await req.json().catch(() => ({}))
  const conversationId = typeof payload.conversationId === 'string' ? payload.conversationId : ''
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, MAX_BODY) : ''

  if (!conversationId) return Response.json({ error: 'Which conversation?' }, { status: 400 })
  if (!body) return Response.json({ error: 'Write something first.' }, { status: 400 })

  const { data } = await messageAdmin
    .from('listing_conversations')
    .select(CONVERSATION_COLUMNS)
    .eq('id', conversationId)
    .maybeSingle()
  const conversation = data as ConversationRow | null

  const side = conversation ? sideOf(conversation, caller) : null
  if (!conversation || !side) {
    return Response.json({ error: 'Conversation not found.' }, { status: 404 })
  }

  // A locked landlord cannot reply. Not a UI nicety — replying is answering a
  // message they have not been able to read, and letting it through would make
  // the mask a cosmetic overlay on a conversation they are having anyway.
  if (side === 'landlord' && !(await ownerCanRead(caller.userId))) {
    return Response.json(
      { error: 'Start a plan to read and reply to your messages.', code: 'plan_required' },
      { status: 402 },
    )
  }

  const { data: inserted, error } = await messageAdmin
    .from('listing_messages')
    .insert({
      conversation_id: conversation.id,
      sender_role: side,
      sender_user_id: caller.userId,
      body,
    })
    .select(MESSAGE_COLUMNS)
    .maybeSingle()

  if (error || !inserted) {
    console.error('[messages] insert failed', error?.message)
    return Response.json({ error: 'Could not send that. Please try again.' }, { status: 500 })
  }

  await messageAdmin
    .from('listing_conversations')
    .update({ last_message_at: new Date().toISOString() })
    .eq('id', conversation.id)

  // ── Tell the other side ────────────────────────────────────────────────────
  // Reported, never thrown. A failed notification must not undo a message that
  // is already saved and already visible to its sender.
  const properties = await propertyBits([conversation.property_id])
  const propertyName = properties.get(conversation.property_id)?.name ?? 'your listing'
  let emailed = false

  if (side === 'renter') {
    // The renter wrote; tell the landlord. Never "first" — a thread being
    // replied to exists already.
    if (conversation.owner_id) {
      try {
        const { data: { user } } = await messageAdmin.auth.admin.getUserById(conversation.owner_id)
        if (user?.email) {
          const sent = await sendLandlordMessageNotice({
            toEmail: user.email,
            toFirstName: await landlordNameFor(conversation.owner_id, null),
            propertyName,
            isFirst: false,
          })
          emailed = sent.sent
        }
      } catch (err) {
        console.error('[messages] could not resolve the landlord to notify', err)
      }
    }
  } else {
    const sent = await sendRenterReplyNotice({
      toEmail: conversation.renter_email,
      toFirstName: conversation.renter_name,
      fromName: await landlordNameFor(conversation.owner_id, null),
      propertyName,
    })
    emailed = sent.sent
  }

  return Response.json({
    ok: true,
    emailed,
    message: toMessage(inserted as MessageRow, side),
  })
}
