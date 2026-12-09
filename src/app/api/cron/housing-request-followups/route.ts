/**
 * GET /api/cron/housing-request-followups
 *
 * Emails a student two days after they told us what they're looking for at
 * `/looking`, once, about the one thing worth saying to them.
 *
 * ── What this route is and isn't responsible for ──────────────────────────
 *
 * Every rule about *whether* a given request should hear from us lives in
 * `chooseRequestFollowup` in `src/lib/housingRequestFollowups.ts`, which is
 * pure. This file gathers the facts that function needs, mails the ones it
 * approves, and claims each send. That split is the only reason the policy — a
 * two-day floor, a fortnight ceiling, never re-open a verdict an admin
 * reached, never send an email whose content is that nothing happened — can be
 * checked without a database (`npm run verify:request-followups`).
 *
 * ── Why the matcher re-runs here ──────────────────────────────────────────
 *
 * `housing_requests.matched_slugs` is what the student was shown on the day,
 * deliberately frozen so an admin can see what they saw. It is not what fits
 * today. So this route scores every request against the *live* public set
 * again, and the difference between the two is the entire point: a slug in
 * today's matches that is not in `matched_slugs` is a place that went live
 * since they asked, which is the email the confirmation promised them.
 *
 * `getHomeCardsServer()` is called once per run, not once per request —
 * matching is pure and cheap, the query is not.
 *
 * ── The four things that stop this becoming spam ──────────────────────────
 *
 *   1. `email_opt_outs` is checked before every send and every email carries a
 *      one-click unsubscribe plus the `List-Unsubscribe` headers. Same list the
 *      lead and landlord nudges use, so one click stops all of it.
 *   2. `housing_request_followup_sends` has a unique (request_id, kind). The
 *      claim is written *before* the send, so a crash between the two costs one
 *      email rather than sending it twice on the retry.
 *   3. A one-per-address-per-week cooldown on top of the per-request claim.
 *   4. `MAX_PER_RUN`, so a mistake in the segmentation cannot mail everybody at
 *      once. Anything over the cap is simply left for tomorrow's run.
 *
 * ── Read this before pointing it at production ────────────────────────────
 *
 * `?dry=1` reports exactly who would get what, with the reason for every skip,
 * and renders the mail without sending or claiming anything. Worth doing before
 * every copy change. `?full=1` alongside it returns whole email bodies instead
 * of a prefix.
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { NextRequest } from 'next/server'
import { getSiteUrl } from '@/lib/siteUrl'
import { getHomeCardsServer } from '@/lib/homeData'
import { findMatches, type HousingMatch } from '@/lib/housingMatch'
import type { HousingRequestCriteria, RequestStatus, RequestType } from '@/lib/housingRequests'
import {
  chooseRequestFollowup,
  renderRequestFollowupEmail,
  REQUEST_FOLLOWUP_CATEGORY,
  MIN_AGE_DAYS,
  MAX_AGE_DAYS,
  ADDRESS_COOLDOWN_DAYS,
  MAX_CARDS,
  type RequestFollowupKind,
} from '@/lib/housingRequestFollowups'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

const FROM = 'HomeHive <hello@homehive.live>'

/** A cap per run. The window is a fortnight wide, so anything held back gets another chance. */
const MAX_PER_RUN = 50

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

/**
 * Addresses that will hard-bounce, so we never send to them.
 *
 * The same list the other two follow-up crons keep, and for the same reason: a
 * single hard bounce in a small batch is a percentage point of bounce rate, and
 * providers throttle a sending domain long before they explain why. These are
 * the typo domains people actually produce on a form, not a validation attempt
 * — a syntax check passes every one of them.
 */
const DEAD_DOMAINS = new Set([
  'gmail.con', 'gmail.cm', 'gmail.co', 'gmail.comm', 'gmail.cmo',
  'hotmail.con', 'hotmail.cmo', 'yahoo.con', 'yahoo.cmo',
  'icloud.con', 'outlook.con', 'gmai.com', 'gmial.com', 'gmaill.com',
])

const isDeliverable = (email: string): boolean => {
  const at = email.lastIndexOf('@')
  if (at < 1 || at === email.length - 1) return false
  const domain = email.slice(at + 1)
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) return false
  return !DEAD_DOMAINS.has(domain)
}

/**
 * The columns this route reads.
 *
 * The criteria half is named out in full rather than selected with `*` because
 * it is spread straight into `HousingRequestCriteria` — if a column is renamed,
 * this should fail to compile rather than quietly hand the matcher an
 * `undefined` and score everybody against a blank request.
 */
const SELECT = [
  'id', 'created_at', 'status', 'first_name', 'email', 'matched_slugs',
  'request_type', 'space_type', 'budget_min', 'budget_max', 'budget_includes_utilities',
  'move_in_from', 'move_in_flexible', 'move_out_by', 'lease_length',
  'commute_mode', 'max_commute_minutes', 'areas', 'occupants', 'open_to_strangers',
  'has_pets', 'parking', 'furnished', 'laundry', 'gender_preference', 'must_haves',
].join(', ')

type RequestRow = HousingRequestCriteria & {
  id: string
  created_at: string | null
  status: RequestStatus
  first_name: string | null
  email: string | null
  matched_slugs: string[] | null
}

type Candidate = {
  row: RequestRow
  email: string
  kind: RequestFollowupKind
  matches: HousingMatch[]
  newMatches: HousingMatch[]
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const params = new URL(req.url).searchParams
  const cronSecret = process.env.CRON_SECRET
  // Vercel's cron config puts the secret in the query string for some routes in
  // this app, so accept either — but never accept neither.
  const authorised =
    !cronSecret || authHeader === `Bearer ${cronSecret}` || params.get('secret') === cronSecret
  if (!authorised) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const dryRun = params.get('dry') === '1'
  if (!dryRun && !process.env.RESEND_API_KEY) {
    return Response.json({ error: 'Email is not configured' }, { status: 500 })
  }

  const site = getSiteUrl()

  // ── The window ───────────────────────────────────────────────────────────
  //
  // Bounded at both ends in the query itself, so even a bug further down cannot
  // reach a request from last spring.
  const { data: reqRows, error: reqErr } = await supabaseAdmin
    .from('housing_requests')
    .select(SELECT)
    .lte('created_at', daysAgo(MIN_AGE_DAYS).toISOString())
    .gte('created_at', daysAgo(MAX_AGE_DAYS).toISOString())
    .order('created_at', { ascending: false })

  if (reqErr) {
    console.error('[request-followups] request lookup failed', reqErr.message)
    return Response.json({ error: 'Lookup failed' }, { status: 500 })
  }

  const requests = (reqRows ?? []) as unknown as RequestRow[]
  if (requests.length === 0) {
    return Response.json({
      ok: true,
      window: `${MIN_AGE_DAYS}-${MAX_AGE_DAYS} days`,
      considered: 0,
      sent: 0,
      note: 'no housing requests in the follow-up window',
    })
  }

  const requestIds = requests.map(r => r.id)
  const addresses = Array.from(
    new Set(requests.map(r => (r.email ?? '').trim().toLowerCase()).filter(Boolean))
  )

  const [
    { data: claims },
    { data: optOuts },
    { data: recentSends },
    { data: roommateProfiles },
    properties,
  ] = await Promise.all([
    supabaseAdmin
      .from('housing_request_followup_sends')
      .select('request_id, kind')
      .in('request_id', requestIds),
    supabaseAdmin.from('email_opt_outs').select('email').eq('category', REQUEST_FOLLOWUP_CATEGORY),
    addresses.length
      ? supabaseAdmin
          .from('housing_request_followup_sends')
          .select('email, sent_at')
          .in('email', addresses)
          .gte('sent_at', daysAgo(ADDRESS_COOLDOWN_DAYS).toISOString())
      : Promise.resolve({ data: [] as { email: string; sent_at: string }[] }),
    // Only needed for roommate requests, but it is one small query and asking
    // for it conditionally would mean a second round trip in the common case.
    addresses.length
      ? supabaseAdmin.from('roommate_profiles').select('email').in('email', addresses)
      : Promise.resolve({ data: [] as { email: string }[] }),
    // The public, bookable set — the same helper the submission route matches
    // against, so this route does no visibility filtering of its own.
    getHomeCardsServer(),
  ])

  const optedOut = new Set((optOuts ?? []).map(o => (o.email ?? '').toLowerCase()))
  const mailedRecently = new Set((recentSends ?? []).map(s => (s.email ?? '').toLowerCase()))
  const hasProfile = new Set(
    (roommateProfiles ?? []).map(p => (p.email ?? '').toLowerCase()).filter(Boolean)
  )

  const claimsByRequest = new Map<string, RequestFollowupKind[]>()
  for (const c of claims ?? []) {
    const list = claimsByRequest.get(c.request_id as string) ?? []
    list.push(c.kind as RequestFollowupKind)
    claimsByRequest.set(c.request_id as string, list)
  }

  const candidates: Candidate[] = []
  const skipped: Record<string, number> = {}
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1 }

  // Addresses already spoken for by this run, so one student with two requests
  // gets one email rather than two on the same morning.
  const claimedThisRun = new Set<string>()

  for (const row of requests) {
    const email = (row.email ?? '').trim().toLowerCase()

    // Score against live inventory. `matched_slugs` is the frozen record of
    // what they were shown; the difference is the news.
    const { matches } = findMatches(properties, row, MAX_CARDS)
    const shownBefore = new Set(row.matched_slugs ?? [])
    const newMatches = matches.filter(m => !shownBefore.has(m.property.slug))

    const ageDays = row.created_at
      ? (Date.now() - new Date(row.created_at).getTime()) / 86_400_000
      : null

    const decision = chooseRequestFollowup({
      ageDays,
      status: row.status,
      requestType: row.request_type as RequestType,
      email,
      deliverable: !!email && isDeliverable(email),
      optedOut: optedOut.has(email),
      newMatchCount: newMatches.length,
      currentMatchCount: matches.length,
      hasRoommateProfile: hasProfile.has(email),
      alreadySent: claimsByRequest.get(row.id) ?? [],
      addressMailedRecently: mailedRecently.has(email),
    })

    if (!decision.send) { skip(decision.reason); continue }

    if (claimedThisRun.has(email)) { skip('another request for this address this run'); continue }
    claimedThisRun.add(email)

    candidates.push({ row, email, kind: decision.kind, matches, newMatches })
  }

  const batch = candidates.slice(0, MAX_PER_RUN)

  const renderFor = (c: Candidate) =>
    renderRequestFollowupEmail({
      kind: c.kind,
      to: c.email,
      firstName: c.row.first_name ?? '',
      criteria: c.row,
      matches: c.matches,
      newMatches: c.newMatches,
      site,
    })

  if (dryRun) {
    return Response.json({
      ok: true,
      dryRun: true,
      window: `${MIN_AGE_DAYS}-${MAX_AGE_DAYS} days`,
      liveListings: properties.length,
      considered: requests.length,
      skipped,
      wouldSend: batch.length,
      heldBack: candidates.length - batch.length,
      preview: batch.map(c => {
        const { subject, html } = renderFor(c)
        return {
          requestId: c.row.id,
          email: c.email,
          kind: c.kind,
          ageDays: c.row.created_at
            ? Number(((Date.now() - new Date(c.row.created_at).getTime()) / 86_400_000).toFixed(1))
            : null,
          requestType: c.row.request_type,
          matches: c.matches.map(m => m.property.slug),
          newMatches: c.newMatches.map(m => m.property.slug),
          subject,
          // The body is what needs reviewing and it is several KB a head.
          html: params.get('full') === '1' ? html : `${html.slice(0, 400)}…`,
        }
      }),
    })
  }

  const resend = new Resend(process.env.RESEND_API_KEY!)
  let sent = 0
  const failures: string[] = []

  for (const c of batch) {
    const { subject, html } = renderFor(c)

    // Claim first, send second. The other order re-sends on any crash between
    // the two, and a duplicate nudge is worse than a missed one — the unique
    // constraint means a loser in a race simply skips.
    const { error: claimErr } = await supabaseAdmin
      .from('housing_request_followup_sends')
      .insert({
        request_id: c.row.id,
        kind: c.kind,
        email: c.email,
        subject,
        match_count: c.matches.length,
        new_match_count: c.newMatches.length,
      })

    if (claimErr) {
      // 23505 = unique violation: another run already has this one.
      if (claimErr.code !== '23505') {
        console.error('[request-followups] claim failed', c.row.id, claimErr.message)
        failures.push(c.email)
      }
      continue
    }

    try {
      const unsub = unsubscribeUrl(site, c.email, REQUEST_FOLLOWUP_CATEGORY)
      await resend.emails.send({
        from: FROM,
        to: c.email,
        subject,
        html,
        headers: {
          // Lets Gmail and Outlook show their own unsubscribe button, which is
          // what a recipient reaches for before the spam button.
          'List-Unsubscribe': `<${unsub}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      })
      sent++
      console.log('[request-followups] sent', c.kind, 'to', c.email, 'for request', c.row.id)
    } catch (err) {
      // The claim stays. A student who misses this because Resend was down does
      // not get it tomorrow instead — by then the email would be stale, and
      // "sent once, ever" is the promise that keeps this defensible.
      console.error('[request-followups] send failed', c.email, err)
      failures.push(c.email)
    }
  }

  return Response.json({
    ok: true,
    window: `${MIN_AGE_DAYS}-${MAX_AGE_DAYS} days`,
    liveListings: properties.length,
    considered: requests.length,
    skipped,
    sent,
    failed: failures.length,
    heldBack: candidates.length - batch.length,
  })
}
