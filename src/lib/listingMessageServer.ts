/**
 * Server plumbing for listing conversations, shared by the two routes that use
 * them: the public one that opens a thread from a listing page, and the one
 * both portals read and reply through.
 *
 * It runs under the service role for the same reason `roommateServer.ts` does —
 * the reads cross between two people's rows and the writes have to check things
 * RLS cannot (the listing is accepting inquiries, the owner, the plan). The
 * column-choosing happens in `listingMessages.ts`; this file is about getting
 * the right rows and knowing which side is asking.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { hasActivePlan } from './listingStatus'
import {
  maskThread, type ListingMessage, type ListingThread, type ThreadSide,
} from './listingMessages'

export const messageAdmin: SupabaseClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

export type Caller = { userId: string; email: string }

/** The signed-in user behind a bearer token, or null. */
export async function callerFrom(req: NextRequest | Request): Promise<Caller | null> {
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return null
  const { data, error } = await messageAdmin.auth.getUser(token)
  if (error || !data.user?.email) return null
  return { userId: data.user.id, email: data.user.email.toLowerCase() }
}

export type ConversationRow = {
  id: string
  created_at: string
  last_message_at: string
  property_id: string
  owner_id: string | null
  renter_user_id: string | null
  renter_email: string
  renter_name: string | null
  lead_id: string | null
}

export type MessageRow = {
  id: string
  created_at: string
  conversation_id: string
  sender_role: ThreadSide
  sender_user_id: string | null
  body: string
  read_at: string | null
}

export const CONVERSATION_COLUMNS =
  'id, created_at, last_message_at, property_id, owner_id, renter_user_id, renter_email, renter_name, lead_id'
export const MESSAGE_COLUMNS =
  'id, created_at, conversation_id, sender_role, sender_user_id, body, read_at'

/**
 * Claim the conversations a newly signed-up renter started while logged out.
 *
 * The first message does not require an account — that is the entire point of
 * the low-barrier box on the listing page — so the thread is keyed on an email
 * address until there is a user id to attach. This runs on every read, not only
 * at signup, so somebody who messaged in March and signed in in August still
 * finds the conversation waiting, which is the same thing `loadOwnProfile` does
 * for roommate profiles.
 *
 * Guarded on `renter_user_id is null`, so it can never reassign a thread that
 * already belongs to a different account.
 *
 * `eq`, never `ilike`. An address is stored lower-cased by the route that
 * writes it and `callerFrom` lower-cases the caller's, so an exact match is
 * already case-correct — and `ilike` would read `_` and `%` in the address as
 * wildcards. Underscores are ordinary in a student address, so
 * `jordan_lee@asu.edu` signing in would have matched, and then claimed,
 * `jordanxlee@asu.edu`'s unclaimed conversation. After the claim `sideOf`
 * returns `renter` on the user id, so that is a stranger's thread handed over
 * in full.
 */
export async function claimConversations(caller: Caller): Promise<void> {
  const { error } = await messageAdmin
    .from('listing_conversations')
    .update({ renter_user_id: caller.userId })
    .eq('renter_email', caller.email)
    .is('renter_user_id', null)
  if (error) console.error('[listingMessages] claim failed', error.message)
}

/**
 * Whether this landlord may read their threads in full.
 *
 * The plan lives on the properties, so "does this landlord have a plan" is "is
 * any listing of theirs plan-active", and a landlord who pays for one listing
 * is a paying landlord.
 *
 * Asked as a one-row existence check rather than by fetching their properties
 * and reducing: a landlord with sixty listings whose only plan-active one came
 * back on page two would have read as locked, which is the paywall firing at
 * somebody who paid.
 *
 * `is null` is in the filter because `hasActivePlan` treats an unknown plan as
 * paid — the same judgement `/api/leads` makes, deliberately, so that a column
 * nobody has written yet fails open rather than locking a landlord out of
 * inquiries they are entitled to. The filter string contains no caller input.
 */
export async function ownerCanRead(ownerId: string): Promise<boolean> {
  const { data } = await messageAdmin
    .from('properties')
    .select('owner_plan_active')
    .eq('owner_id', ownerId)
    .or('owner_plan_active.is.null,owner_plan_active.eq.true')
    .limit(1)
  return (data ?? []).some(p => hasActivePlan({ owner_plan_active: p.owner_plan_active ?? undefined }))
}

type PropertyBits = { id: string; slug: string; name: string; image: string | null }

/** Slug, name and hero image for a set of properties, for the inbox rows. */
export async function propertyBits(ids: string[]): Promise<Map<string, PropertyBits>> {
  if (ids.length === 0) return new Map()
  const { data } = await messageAdmin
    .from('properties')
    .select('id, slug, name, property_images(url, position)')
    .in('id', Array.from(new Set(ids)))
  const out = new Map<string, PropertyBits>()
  for (const p of (data ?? []) as Array<{
    id: string; slug: string; name: string
    property_images: { url: string; position: number }[] | null
  }>) {
    const imgs = [...(p.property_images ?? [])].sort((a, b) => a.position - b.position)
    out.set(p.id, { id: p.id, slug: p.slug, name: p.name, image: imgs[0]?.url ?? null })
  }
  return out
}

/**
 * Which side of a conversation this caller is on, or null if neither.
 *
 * Email is checked as well as user id because a renter can reach their own
 * thread from an account created after they sent the message, in the window
 * before `claimConversations` has attached it. Matching on the address is what
 * makes that window invisible rather than a 404.
 */
export function sideOf(conversation: ConversationRow, caller: Caller): ThreadSide | null {
  if (conversation.owner_id && conversation.owner_id === caller.userId) return 'landlord'
  if (conversation.renter_user_id === caller.userId) return 'renter'
  if (conversation.renter_email.toLowerCase() === caller.email) return 'renter'
  return null
}

/**
 * Build the inbox row for one conversation.
 *
 * `locked` is applied last, through `maskThread`, so the unmasked thread is
 * assembled once and the mask is a single visible step rather than a set of
 * conditionals threaded through the shaping.
 */
export function buildThread(opts: {
  conversation: ConversationRow
  messages: MessageRow[]
  property: PropertyBits | undefined
  side: ThreadSide
  /** Landlord with no plan. Always false for a renter — they are not gated. */
  locked: boolean
  /** The landlord's display name, for the renter's side of the thread. */
  landlordName: string
}): ListingThread | null {
  const { conversation, messages, property, side, locked, landlordName } = opts
  if (!property) return null

  const mine = messages.filter(m => m.conversation_id === conversation.id)
  const last = mine[mine.length - 1] ?? null
  const unread = mine.filter(m => m.sender_role !== side && !m.read_at).length

  const thread: ListingThread = {
    conversationId: conversation.id,
    propertySlug: property.slug,
    propertyName: property.name,
    propertyImage: property.image,
    withName: side === 'landlord'
      ? (conversation.renter_name?.trim() || 'A student')
      : landlordName,
    withEmail: side === 'landlord' ? conversation.renter_email : null,
    unread,
    messageCount: mine.length,
    lastMessage: last
      ? { body: last.body, at: last.created_at, fromMe: last.sender_role === side }
      : null,
    lastAt: last?.created_at ?? conversation.last_message_at,
    locked: false,
  }

  return maskThread(thread, locked)
}

/** One bubble, from this caller's point of view. */
export function toMessage(row: MessageRow, side: ThreadSide): ListingMessage {
  return {
    id: row.id,
    body: row.body,
    at: row.created_at,
    fromMe: row.sender_role === side,
    senderRole: row.sender_role,
  }
}

/**
 * Mark the other side's messages read, and keep it off the response path.
 *
 * Guarded on `read_at is null` so re-opening a thread does not keep rewriting
 * the timestamp, and fire-and-forget because a failed write must not stop
 * somebody reading their own messages.
 */
export function markRead(conversationId: string, side: ThreadSide): void {
  messageAdmin
    .from('listing_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('conversation_id', conversationId)
    .neq('sender_role', side)
    .is('read_at', null)
    .then(({ error }) => {
      if (error) console.error('[listingMessages] mark-read failed', error.message)
    })
}
