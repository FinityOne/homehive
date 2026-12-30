/**
 * POST /api/listings/messages — message a landlord from a listing page.
 *
 * The low-barrier door. The inquiry form next to it asks for a name, an email,
 * a phone number and a move-in date, and it should: it is a tour request, and a
 * landlord answering one needs to know who is coming and when. But a reader
 * with one question — is it furnished, can I move in a week early, is that
 * price per room — either fills in a tour request they did not want or, far
 * more often, leaves. This route takes a message and an email address.
 *
 * ── NO ACCOUNT REQUIRED, AND WHY THAT IS SAFE ────────────────────────────────
 * An unauthenticated POST can open a thread. What it cannot do:
 *
 *   • Read anything. The response carries no landlord email, no phone, no
 *     thread contents — only that it sent. Replies are read in the member
 *     portal, behind a sign-in on the address the thread is keyed to.
 *   • Reach a listing that is not taking inquiries. `canReceiveLeads` is
 *     checked here exactly as `/api/leads` checks it, so a paused or rented
 *     listing is as closed to a message as it is to a tour request.
 *   • Flood an inbox. One thread per renter per listing is a unique index, and
 *     a per-address daily cap sits over the whole route.
 *
 * ── A MESSAGE IS A LEAD ──────────────────────────────────────────────────────
 * The `leads` row is created here, not as an afterthought. Every landlord
 * surface that counts demand — the leads board, the funnel, next-best-action,
 * the weekly roundup, the follow-up cron — keys on `leads`, and an inquiry that
 * produced no row would be invisible to all of them.
 *
 * No column marks the lead as having arrived as a message, because none is
 * needed: `listing_conversations.lead_id` points at it, so "arrived as a
 * message" is exactly "a conversation names this lead". A flag on `leads`
 * would be a second, denormalised answer to a question the join already
 * answers, and the two would eventually disagree.
 */
import { NextRequest } from 'next/server'
import { canReceiveLeads, type ListingStatus } from '@/lib/listingStatus'
import { describeListingContact } from '@/lib/listingContact'
import {
  messageAdmin, CONVERSATION_COLUMNS, type ConversationRow,
} from '@/lib/listingMessageServer'
import {
  sendLandlordMessageNotice, sendRenterMessageReceipt,
} from '@/lib/listingMessageEmails'

const MAX_BODY = 4000
const MAX_NAME = 80

/** Messages one address may send in a day, across every listing. */
const DAILY_CAP = 25

function cleanEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : ''
}

/** Good enough to be worth a round trip; the real check is the reply landing. */
function looksLikeEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
}

export async function POST(req: NextRequest) {
  const payload = await req.json().catch(() => ({}))
  const slug = typeof payload.slug === 'string' ? payload.slug.trim() : ''
  const email = cleanEmail(payload.email)
  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, MAX_NAME) : ''
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, MAX_BODY) : ''

  if (!slug) return Response.json({ error: 'Which listing?' }, { status: 400 })
  if (!body) return Response.json({ error: 'Write your message first.' }, { status: 400 })
  if (!looksLikeEmail(email)) {
    return Response.json({ error: 'We need an email address to send the reply to.' }, { status: 400 })
  }

  const { data: propRow } = await messageAdmin
    .from('properties')
    .select('id, slug, name, owner_id, owner_plan_active, listing_status, accepting_inquiries, show_when_rented')
    .eq('slug', slug)
    .maybeSingle()

  if (!propRow) return Response.json({ error: 'That listing no longer exists.' }, { status: 404 })

  if (!canReceiveLeads({
    listing_status: (propRow.listing_status ?? 'active') as ListingStatus,
    accepting_inquiries: propRow.accepting_inquiries ?? true,
    show_when_rented: propRow.show_when_rented ?? false,
  })) {
    return Response.json(
      { error: 'This listing is not accepting messages right now.', code: 'not_accepting' },
      { status: 409 },
    )
  }

  // The cap counts messages written by this address, not threads, because the
  // unique index already holds threads to one per listing. Twenty-five in a day
  // is somebody scripting it; a student messaging every place they like is well
  // under it.
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  // `eq`, never `ilike`: the address is lower-cased above, and `ilike` would
  // read an underscore in it as a single-character wildcard — which is how one
  // student's address comes to match another's. See `claimConversations`.
  const { data: mine } = await messageAdmin
    .from('listing_conversations')
    .select('id')
    .eq('renter_email', email)
  const myIds = (mine ?? []).map(c => c.id)
  if (myIds.length > 0) {
    const { count } = await messageAdmin
      .from('listing_messages')
      .select('id', { count: 'exact', head: true })
      .in('conversation_id', myIds)
      .eq('sender_role', 'renter')
      .gte('created_at', dayAgo)
    if ((count ?? 0) >= DAILY_CAP) {
      return Response.json(
        { error: 'You have sent a lot of messages today. Try again tomorrow.' },
        { status: 429 },
      )
    }
  }

  // Is this a brand-new conversation? Decided before the insert, because the
  // landlord's email says "a student has messaged you" for a first one and "you
  // have a new reply" for the rest, and calling the fifth message a new inquiry
  // would overcount the thing the landlord is counting.
  const { data: existingRow } = await messageAdmin
    .from('listing_conversations')
    .select(CONVERSATION_COLUMNS)
    .eq('property_id', propRow.id)
    .eq('renter_email', email)
    .maybeSingle()
  const existing = existingRow as ConversationRow | null
  const isFirst = !existing

  let conversationId = existing?.id ?? ''
  let leadId = existing?.lead_id ?? null

  if (!existing) {
    // The lead first, so the conversation can point at it. A failure here is
    // not fatal to the message — the renter's question is more important than
    // our bookkeeping — but it is reported, because a lead that silently never
    // appeared is a landlord wondering where their inquiries went.
    const { data: lead, error: leadError } = await messageAdmin
      .from('leads')
      .insert([{
        first_name: name || 'Student',
        email,
        property: propRow.slug,
        status: 'new',
      }])
      .select('id')
      .maybeSingle()
    if (leadError) console.error('[listings/messages] lead insert failed', leadError.message)
    leadId = lead?.id ?? null

    const { data: created, error } = await messageAdmin
      .from('listing_conversations')
      .insert({
        property_id: propRow.id,
        owner_id: propRow.owner_id || null,
        renter_email: email,
        renter_name: name || null,
        lead_id: leadId,
      })
      .select('id')
      .maybeSingle()

    if (error || !created) {
      console.error('[listings/messages] conversation insert failed', error?.message)
      return Response.json({ error: 'Could not send that. Please try again.' }, { status: 500 })
    }
    conversationId = created.id
  } else if (name && !existing.renter_name) {
    // They gave a name this time and had not before. Worth keeping — it is what
    // the landlord's inbox shows instead of "A student".
    await messageAdmin
      .from('listing_conversations')
      .update({ renter_name: name })
      .eq('id', existing.id)
  }

  const { error: msgError } = await messageAdmin
    .from('listing_messages')
    .insert({ conversation_id: conversationId, sender_role: 'renter', body })

  if (msgError) {
    console.error('[listings/messages] message insert failed', msgError.message)
    return Response.json({ error: 'Could not send that. Please try again.' }, { status: 500 })
  }

  await messageAdmin
    .from('listing_conversations')
    .update({ last_message_at: new Date().toISOString() })
    .eq('id', conversationId)

  // ── Notifications ──────────────────────────────────────────────────────────
  // Both are reported rather than thrown: a failed send must not undo a message
  // that is already saved and already in the landlord's inbox.
  let landlordName = 'The landlord'
  let landlordEmail = ''
  let landlordFirstName = ''

  if (propRow.owner_id) {
    try {
      const { data: { user } } = await messageAdmin.auth.admin.getUserById(propRow.owner_id)
      if (user?.email) landlordEmail = user.email
    } catch { /* resolved below as best we can */ }
    const { data: profile } = await messageAdmin
      .from('profiles')
      .select('full_name')
      .eq('id', propRow.owner_id)
      .maybeSingle()
    // The same resolver the listing page uses, so the name in the renter's
    // inbox is the name they just read on the listing.
    const contact = describeListingContact({
      ownerId: propRow.owner_id,
      ownerFullName: profile?.full_name ?? null,
      ownerPlanActive: propRow.owner_plan_active,
    })
    landlordFirstName = contact.firstName ?? ''
    landlordName = contact.firstName || 'The landlord'
  }

  const [landlordSend] = await Promise.all([
    landlordEmail
      ? sendLandlordMessageNotice({
          toEmail: landlordEmail,
          toFirstName: landlordFirstName,
          propertyName: propRow.name,
          isFirst,
        })
      : Promise.resolve({ sent: false }),
    // The receipt goes out on the first message only. A second one, five
    // minutes later, telling somebody what they already know is noise.
    isFirst
      ? sendRenterMessageReceipt({
          toEmail: email,
          toFirstName: name || null,
          propertyName: propRow.name,
          propertySlug: propRow.slug,
        })
      : Promise.resolve({ sent: false }),
  ])

  return Response.json({
    ok: true,
    isFirst,
    notified: landlordSend.sent,
    landlordName,
    // No conversation id and no contents. An unauthenticated caller gets told
    // that it sent and nothing it could read a thread with.
    leadId,
  })
}
