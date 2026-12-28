/**
 * /api/admin/featured-boosts — the approval queue behind Featured Boost.
 *
 * ── Why a queue exists at all ─────────────────────────────────────────────
 *
 * A boost buys three things and the payment only fulfils one of them. The home
 * page slot is a database flag and goes live instantly, because there is
 * nothing in it that can be wrong. The other two — an email to several hundred
 * students, and a pinned post in groups where HomeHive's name is on the post —
 * carry somebody's address and photos into other people's inboxes. Those do not
 * fire on a card clearing. A person reads them first.
 *
 * That is not caution for its own sake: it is the product. Students open mail
 * from HomeHive because what we send has been read, and the one thing that
 * would end that is a blast about a house that let three weeks ago with the
 * photos upside down.
 *
 *   GET                      → the queue, newest paid first, with the exact
 *                              email rendered and the audience counted.
 *   POST { action: 'save' }  → edit the subject and the opening paragraph.
 *   POST { action: 'send' }  → send it to the students. One way.
 *   POST { action: 'decline'}→ refuse it, with a reason. Owes a refund.
 *   POST { action: 'posted' }→ mark the group post done (or skipped).
 *
 * Admin gate + service-role reads, the same shape as /api/admin/growth.
 */
import { NextRequest } from 'next/server'
import { Resend } from 'resend'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSiteUrl } from '@/lib/siteUrl'
import { logEmail } from '@/lib/emailLog'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'
import {
  BOOST_SPOTLIGHT_CATEGORY,
  boostDaysLeft,
  formatBoostPrice,
} from '@/lib/featuredBoost'
import {
  boostAdmin,
  BOOST_PROPERTY_SELECT,
  toBoostListing,
  type Row,
} from '@/lib/featuredBoostServer'
import {
  BOOST_SENDER,
  listingFactLine,
  renderSpotlightEmail,
  spotlightIntro,
  spotlightSubject,
} from '@/lib/featuredBoostEmails'
import { buildCommunityAudience } from '@/lib/communityAudience'
import { groupPostCaption } from '@/lib/featuredBoostSocial'

const db = boostAdmin()

/** A ceiling per send, so a mistake in the audience cannot mail the world. */
const MAX_PER_SEND = 2000

async function requireAdmin() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false as const, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') {
    return { ok: false as const, res: Response.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { ok: true as const, userId: user.id }
}

/** Everything the queue page shows for one boost. */
async function describe(boost: Row, site: string, now: Date) {
  const [{ data: property }, { data: profile }] = await Promise.all([
    db.from('properties').select(BOOST_PROPERTY_SELECT).eq('id', boost.property_id).maybeSingle(),
    db.from('profiles').select('full_name, email').eq('id', boost.landlord_id).maybeSingle(),
  ])

  const listing = toBoostListing(property ?? {})
  // Rendered against a stand-in recipient so the admin reads the real template
  // — including the unsubscribe footer — rather than an approximation of it.
  const { subject, html } = renderSpotlightEmail({
    to: 'student@asu.edu',
    firstName: 'Jordan',
    listing,
    site,
    intro: boost.email_intro ?? null,
    subjectOverride: boost.email_subject ?? null,
  })

  return {
    id: boost.id,
    paidAt: boost.paid_at,
    amountCents: boost.amount_cents,
    emailStatus: boost.email_status,
    socialStatus: boost.social_status,
    socialNote: boost.social_note,
    emailSentAt: boost.email_sent_at,
    emailRecipients: boost.email_recipients,
    declinedReason: boost.email_declined_reason,
    featuredUntil: boost.featured_until,
    daysLeft: boostDaysLeft({ featured_until: boost.featured_until }, now),
    // Is the listing still showing what the email is about to claim? The one
    // check an admin must not have to remember.
    stillLive: property
      ? property.listing_status === 'active' && !!property.is_active && !property.archived_at
      : false,
    isFeatured: !!property?.is_featured,
    landlord: {
      name: (profile?.full_name as string | null) ?? null,
      email: (profile?.email as string | null) ?? null,
    },
    listing: {
      slug: listing.slug,
      name: listing.name,
      address: listing.address,
      facts: listingFactLine(listing),
      imageUrl: listing.imageUrl,
      url: `${site}/homes/${listing.slug}`,
      availableFrom: listing.availableFrom,
      available: listing.available,
    },
    email: {
      subject,
      // What the generated versions are, so the editor can show the admin what
      // they are overriding and offer a way back to it.
      defaultSubject: spotlightSubject(listing),
      defaultIntro: spotlightIntro(listing),
      intro: boost.email_intro ?? null,
      html,
    },
    social: groupPostCaption(listing, site),
  }
}

export async function GET(req: NextRequest) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const status = new URL(req.url).searchParams.get('status') ?? 'queued'
  const now = new Date()
  const site = getSiteUrl()

  let query = db
    .from('featured_boosts')
    .select('*')
    .eq('status', 'paid')
    .order('paid_at', { ascending: false })

  if (status !== 'all') query = query.eq('email_status', status)

  const [{ data: boosts, error }, audience] = await Promise.all([
    query,
    buildCommunityAudience(db, BOOST_SPOTLIGHT_CATEGORY),
  ])

  if (error) {
    console.error('[boost queue] read failed', error.message)
    return Response.json({ error: 'Could not load the queue.' }, { status: 500 })
  }

  const items = await Promise.all((boosts ?? []).map(b => describe(b as Row, site, now)))

  // Counts across every state, so the tabs carry numbers without a second call.
  const { data: all } = await db
    .from('featured_boosts')
    .select('email_status, social_status, amount_cents')
    .eq('status', 'paid')

  return Response.json({
    items,
    audience: {
      size: audience.members.length,
      bySource: audience.bySource,
      skipped: audience.skipped,
    },
    counts: {
      queued: (all ?? []).filter(b => b.email_status === 'queued').length,
      sent: (all ?? []).filter(b => b.email_status === 'sent').length,
      declined: (all ?? []).filter(b => b.email_status === 'declined').length,
      socialTodo: (all ?? []).filter(b => b.social_status === 'todo').length,
      grossCents: (all ?? []).reduce((s, b) => s + (b.amount_cents ?? 0), 0),
    },
  })
}

export async function POST(req: NextRequest) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const body = (await req.json().catch(() => ({}))) as {
    action?: 'save' | 'send' | 'decline' | 'posted'
    id?: string
    subject?: string
    intro?: string
    reason?: string
    socialStatus?: 'posted' | 'skipped' | 'todo'
    note?: string
  }

  if (!body.id) return Response.json({ error: 'Which boost?' }, { status: 400 })

  const { data: boost } = await db
    .from('featured_boosts').select('*').eq('id', body.id).maybeSingle()
  if (!boost) return Response.json({ error: 'That boost could not be found.' }, { status: 404 })
  if (boost.status !== 'paid') {
    return Response.json({ error: 'That boost has not been paid for.' }, { status: 409 })
  }

  const site = getSiteUrl()
  const now = new Date()

  // ── Edit the copy ────────────────────────────────────────────────────────
  if (body.action === 'save') {
    if (boost.email_status !== 'queued') {
      return Response.json({ error: 'That email has already been sent or declined.' }, { status: 409 })
    }
    // Empty means "use the generated one", which is how an admin undoes an
    // override — so it is stored as null, never as an empty string the
    // template would have to special-case.
    const { error } = await db.from('featured_boosts').update({
      email_subject: (body.subject ?? '').trim() || null,
      email_intro: (body.intro ?? '').trim() || null,
    }).eq('id', boost.id)
    if (error) return Response.json({ error: 'Could not save.' }, { status: 500 })

    const { data: fresh } = await db.from('featured_boosts').select('*').eq('id', boost.id).single()
    return Response.json({ ok: true, item: await describe(fresh as Row, site, now) })
  }

  // ── Mark the group post ──────────────────────────────────────────────────
  if (body.action === 'posted') {
    const next = body.socialStatus ?? 'posted'
    const { error } = await db.from('featured_boosts').update({
      social_status: next,
      social_posted_at: next === 'posted' ? now.toISOString() : null,
      social_note: (body.note ?? '').trim() || null,
    }).eq('id', boost.id)
    if (error) return Response.json({ error: 'Could not update.' }, { status: 500 })
    return Response.json({ ok: true })
  }

  // ── Decline ──────────────────────────────────────────────────────────────
  if (body.action === 'decline') {
    const reason = (body.reason ?? '').trim()
    // Mandatory. A declined boost owes its buyer an explanation, and a reason
    // recorded after the fact is a reason nobody wrote down.
    if (reason.length < 5) {
      return Response.json({ error: 'Say why, so the landlord can be told.' }, { status: 400 })
    }
    if (boost.email_status !== 'queued') {
      return Response.json({ error: 'That email has already been sent or declined.' }, { status: 409 })
    }
    const { error } = await db.from('featured_boosts').update({
      email_status: 'declined',
      email_declined_reason: reason,
      approved_by: gate.userId,
      approved_at: now.toISOString(),
    }).eq('id', boost.id).eq('email_status', 'queued')
    if (error) return Response.json({ error: 'Could not decline.' }, { status: 500 })

    // Deliberately not automated: the refund and the apology. The home page
    // slot stays — the receipt email promises exactly that — and the money is
    // refunded by a person in Stripe, who is also the person who should be
    // writing to the landlord about it. Automating a refund here would make it
    // possible to decline a boost and never speak to the buyer.
    return Response.json({
      ok: true,
      reminder:
        `Declined. ${formatBoostPrice(boost.amount_cents)} still needs refunding in Stripe, and ` +
        `the landlord needs to hear why from a person — their home-page slot stays either way.`,
    })
  }

  // ── Send it ──────────────────────────────────────────────────────────────
  if (body.action === 'send') {
    if (boost.email_status !== 'queued') {
      return Response.json({ error: 'That email has already been sent or declined.' }, { status: 409 })
    }
    if (!process.env.RESEND_API_KEY) {
      return Response.json({ error: 'Email is not configured in this environment.' }, { status: 500 })
    }

    const { data: property } = await db
      .from('properties').select(BOOST_PROPERTY_SELECT).eq('id', boost.property_id).maybeSingle()
    if (!property) return Response.json({ error: 'That listing no longer exists.' }, { status: 409 })

    // The listing must still be the thing the email is about to describe. A
    // blast about a house that was marked rented while it sat in the queue is
    // the single worst thing this feature could do — to the students reading
    // it and to the next email we send them.
    if (property.listing_status !== 'active' || !property.is_active || property.archived_at) {
      return Response.json({
        error:
          'This listing is no longer open to students, so the email would send them to a dead end. ' +
          'Decline it and tell the landlord, or wait until they re-open it.',
      }, { status: 409 })
    }

    const listing = toBoostListing(property as Row)
    const audience = await buildCommunityAudience(db, BOOST_SPOTLIGHT_CATEGORY)
    const batch = audience.members.slice(0, MAX_PER_SEND)

    if (batch.length === 0) {
      return Response.json({ error: 'There is nobody to send to right now.' }, { status: 409 })
    }

    // Claim before sending. The other order re-sends the whole list on any
    // crash between the two, and a second copy of the same listing is how an
    // audience is lost. A double-click loses the race and changes nothing.
    const { data: claimed, error: claimErr } = await db
      .from('featured_boosts')
      .update({
        email_status: 'sent',
        email_sent_at: now.toISOString(),
        approved_by: gate.userId,
        approved_at: now.toISOString(),
      })
      .eq('id', boost.id)
      .eq('email_status', 'queued')
      .select('id')
      .maybeSingle()

    if (claimErr) {
      console.error('[boost queue] claim failed', boost.id, claimErr.message)
      return Response.json({ error: 'Could not start the send.' }, { status: 500 })
    }
    if (!claimed) {
      return Response.json({ error: 'Somebody else just sent this one.' }, { status: 409 })
    }

    const resend = new Resend(process.env.RESEND_API_KEY)
    let sent = 0
    const failures: string[] = []

    for (const member of batch) {
      const { subject, html } = renderSpotlightEmail({
        to: member.email,
        firstName: member.firstName,
        listing,
        site,
        intro: boost.email_intro ?? null,
        subjectOverride: boost.email_subject ?? null,
      })
      try {
        const unsub = unsubscribeUrl(site, member.email, BOOST_SPOTLIGHT_CATEGORY)
        await resend.emails.send({
          from: BOOST_SENDER.from,
          to: member.email,
          subject,
          html,
          replyTo: BOOST_SENDER.replyTo,
          headers: {
            'List-Unsubscribe': `<${unsub}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        })
        sent++
      } catch (err) {
        console.error('[boost queue] send failed', member.email, err)
        failures.push(member.email)
      }
    }

    // The count is what actually landed, not what was attempted — it is quoted
    // back to the landlord, so it has to be the true number.
    await db.from('featured_boosts').update({ email_recipients: sent }).eq('id', boost.id)

    await logEmail(null, 'listing_spotlight', `Featured: ${listing.name}`, `${sent} students`, {
      boostId: boost.id,
      propertySlug: listing.slug,
      attempted: batch.length,
      failed: failures.length,
      heldBack: audience.members.length - batch.length,
    })

    return Response.json({
      ok: true,
      sent,
      failed: failures.length,
      heldBack: audience.members.length - batch.length,
      skipped: audience.skipped,
    })
  }

  return Response.json({ error: 'Unknown action.' }, { status: 400 })
}
