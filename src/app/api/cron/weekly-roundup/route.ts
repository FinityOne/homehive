/**
 * GET /api/cron/weekly-roundup
 *
 * One email a week to the two groups of people who are *not* in a tenancy: the
 * students still looking, and the landlords who have not subscribed.
 *
 * ── What this route is and isn't responsible for ──────────────────────────
 *
 * Every rule about *whether* a given person should hear from us lives in
 * `chooseWeeklyRoundup` in `src/lib/weeklyRoundup.ts`, which is pure. This file
 * gathers the facts that function needs, mails the ones it approves, and claims
 * each send. That split is the only reason the policy — a signed lease is a
 * hard stop, a paying landlord is not a prospect, never two in a week, never an
 * email whose content is that nothing happened — can be proved without a
 * database (`npm run verify:roundup`).
 *
 * ── Who the audiences are, in query terms ────────────────────────────────
 *
 *   renter:
 *     • `housing_requests` — everyone who filed one at `/looking` and is not
 *       marked housed or closed. These are the good ones: we have their
 *       criteria, so the matcher can score live inventory against it and the
 *       email becomes personal rather than a feed.
 *     • `leads` — everyone who inquired on a listing, minus the ones closed as
 *       leased or found-elsewhere. No criteria, so they get the plain
 *       "new this week" cards.
 *   A person in both is one recipient, and the housing request wins because it
 *   carries the criteria.
 *
 *   landlord:
 *     • `profiles` with `role = 'landlord'`, union the owners of any
 *       unarchived property — because a paying owner's role is sometimes
 *       `admin`, so role alone is not the audience (see the maintenance digest
 *       for the same trap). Then `planGrantsAccess` removes everyone who is
 *       actually paying.
 *
 * ── The exclusion that is the whole point ────────────────────────────────
 *
 * Anyone on a lease that covers today is dropped, in both audiences. That is
 * derived from `leases.start_date`/`end_date` against today *in Phoenix*, never
 * from a status column — `leases.status` does not store "expired" (there is a
 * check constraint stopping it) so a status read would call a tenant from 2024
 * active. Demo leases do not count as housing anybody.
 *
 * The match is by address, lowercased, because `lease_tenants.email` is the
 * only thing tying a lease to the stranger who filed a housing request.
 *
 * ── The five things that stop this becoming spam ──────────────────────────
 *
 *   1. `email_opt_outs` is checked before every send and every email carries a
 *      one-click unsubscribe plus the `List-Unsubscribe` headers. The same list
 *      every other campaign uses, so one click stops all of it.
 *   2. `weekly_roundup_sends` has a unique (email, week_start). The claim is
 *      written *before* the send, so a crash between the two costs one email
 *      rather than sending it twice on the retry — and a manual re-run on
 *      Thursday after Wednesday's cron does nothing at all.
 *   3. A per-audience lifetime ceiling (`MAX_SENDS`), so a non-converting
 *      address is eventually left alone for good.
 *   4. A quiet period around `landlord-activation`, which mails the same
 *      landlords a finite three-step pitch. Two of ours in one week reads as a
 *      list that has lost track of itself.
 *   5. `MAX_PER_RUN`, so a mistake in the segmentation cannot mail everybody at
 *      once. Anything over the cap is left for next week.
 *
 * ── Read this before pointing it at production ────────────────────────────
 *
 * `?dry=1` reports exactly who would get what, with the reason for every skip,
 * and renders the mail without sending or claiming anything. Worth doing before
 * every copy change. `?full=1` alongside it returns whole email bodies instead
 * of a prefix, and `?audience=renter|landlord` narrows the run to one half.
 */
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { NextRequest } from 'next/server'
import { getSiteUrl } from '@/lib/siteUrl'
import { getHomeCardsServer } from '@/lib/homeData'
import { findMatches, type HousingMatch } from '@/lib/housingMatch'
import { planGrantsAccess } from '@/lib/landlordPlans'
import { billingToday } from '@/lib/rentPayments'
import type { Property } from '@/lib/properties'
import type { HousingRequestCriteria, RequestStatus } from '@/lib/housingRequests'
import {
  chooseWeeklyRoundup,
  renderWeeklyRoundup,
  weekStartOf,
  ROUNDUP_CATEGORY,
  WINDOW_DAYS,
  MIN_AGE_DAYS,
  MAX_RENTER_AGE_DAYS,
  OWN_LEADS_WINDOW_DAYS,
  MAX_CARDS,
  EMPTY_FACTS,
  type RoundupAudience,
  type RoundupFacts,
} from '@/lib/weeklyRoundup'
import { unsubscribeUrl } from '@/lib/unsubscribeToken'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } }
)

const FROM = 'HomeHive <hello@homehive.live>'

/**
 * A cap per run.
 *
 * Higher than the other campaigns' 50 because this one is weekly rather than
 * windowed: anything held back waits a full seven days, not a day. Still a cap,
 * because the cost of a segmentation bug here is mail to everybody we have an
 * address for.
 */
const MAX_PER_RUN = 150

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

/**
 * Addresses that will hard-bounce, so we never send to them.
 *
 * The same list the other campaigns keep, and for the same reason: a single
 * hard bounce in a small batch is a percentage point of bounce rate, and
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

const firstNameOf = (fullName: string | null, email: string): string => {
  const n = (fullName ?? '').trim()
  if (n) return n.split(/\s+/)[0]
  // Better than "there" when we have nothing: the local part is usually a name.
  const local = email.split('@')[0].replace(/[._\-+].*$/, '')
  return /^[a-z]+$/i.test(local) && local.length > 1
    ? local[0].toUpperCase() + local.slice(1).toLowerCase()
    : 'there'
}

/**
 * The criteria columns, named out in full rather than selected with `*`.
 *
 * They are spread straight into `HousingRequestCriteria` — if a column is
 * renamed, this should fail to compile rather than quietly hand the matcher an
 * `undefined` and score everybody against a blank request.
 */
const REQUEST_SELECT = [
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
}

type Candidate = {
  audience: RoundupAudience
  email: string
  firstName: string
  accountAgeDays: number | null
  /** renter only */
  criteria: HousingRequestCriteria | null
  matches: HousingMatch[]
  /** landlord only */
  hiddenPropertyCount: number
  propertyName: string | null
  ownWaitingLeads: number
}

/** `null` when the timestamp is missing, which the policy treats as old enough. */
const ageInDays = (ts: string | null): number | null => {
  if (!ts) return null
  const t = new Date(ts).getTime()
  return Number.isNaN(t) ? null : (Date.now() - t) / 86_400_000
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

  const onlyAudience = params.get('audience') as RoundupAudience | null
  const site = getSiteUrl()
  const weekStart = weekStartOf()
  const windowStart = daysAgo(WINDOW_DAYS).toISOString()
  const today = billingToday()

  // ── The live public set, and what of it is new ──────────────────────────
  //
  // `getHomeCardsServer()` is the same helper the browse page and the housing
  // matcher use, so this route does no visibility filtering of its own — there
  // are five filters involved and a sixth column that gates on the owner's
  // plan, and a private copy of that logic here would eventually leak a hidden
  // listing into a public email.
  //
  // "New" is `created_at` inside the window. Not a perfect proxy for "went live
  // this week" — a listing built in March and published today reads as old —
  // but it is the only date on the row that cannot be moved by an edit, and a
  // digest that re-announced a listing every time its status changed would be
  // worse than one that occasionally misses a late publisher.
  const properties = await getHomeCardsServer()
  const newListings = properties
    .filter(p => p.created_at && p.created_at >= windowStart)
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))

  // The week's demand, counted with `head: true` so none of the rows cross the
  // wire — the figure is all the email uses, and these are among the largest
  // tables in the schema.
  //
  // A failed count comes back as 0, which drops the line it would have filled
  // rather than printing a zero. That is the right failure for a figure that is
  // being used to persuade: a quiet-looking email is recoverable, and
  // "0 students started looking" is not.
  const countSince = async (table: string): Promise<number> => {
    const { count, error } = await supabaseAdmin
      .from(table)
      .select('id', { count: 'exact', head: true })
      .gte('created_at', windowStart)
    if (error) {
      console.error('[weekly-roundup] count failed for', table, error.message)
      return 0
    }
    return count ?? 0
  }

  /** The same count with no window — all-time. */
  const countAll = async (table: string): Promise<number> => {
    const { count, error } = await supabaseAdmin
      .from(table)
      .select('id', { count: 'exact', head: true })
    if (error) {
      console.error('[weekly-roundup] total count failed for', table, error.message)
      return 0
    }
    return count ?? 0
  }

  /**
   * Distinct students who have ever inquired.
   *
   * Counted over addresses rather than rows, because this one is reported as
   * *people* ("167 students have inquired") and `leads` holds more than one row
   * per student — the auto-grouping in /api/leads exists precisely because the
   * same address inquires about several places. Counting rows here and calling
   * them students would be a real overstatement, which is the thing this whole
   * change is about not doing.
   */
  const countDistinctRenters = async (): Promise<number> => {
    const { data, error } = await supabaseAdmin
      .from('leads')
      .select('email')
      .not('email', 'is', null)
      .limit(50000)
    if (error) {
      console.error('[weekly-roundup] distinct renter count failed', error.message)
      return 0
    }
    return new Set(
      (data ?? [])
        .map(r => (r.email as string | null)?.trim().toLowerCase())
        .filter((e): e is string => !!e),
    ).size
  }

  const [
    newRequests, newInquiries, newTours, newListingViews,
    totalInquiries, totalListingViews, totalRenters,
  ] = await Promise.all([
    countSince('housing_requests'),
    countSince('leads'),
    countSince('tours'),
    countSince('property_page_views'),
    countAll('leads'),
    countAll('property_page_views'),
    countDistinctRenters(),
  ])

  const facts: RoundupFacts = {
    ...EMPTY_FACTS,
    newListings: newListings.length,
    liveListings: properties.length,
    newRequests,
    newInquiries,
    newTours,
    newListingViews,
    totalInquiries,
    totalListingViews,
    totalRenters,
  }

  // ── The two audiences ───────────────────────────────────────────────────
  const [
    { data: requestRows, error: reqErr },
    { data: leadRows },
    { data: profileRows, error: profErr },
    { data: propertyRows },
    { data: optOutRows },
  ] = await Promise.all([
    supabaseAdmin
      .from('housing_requests')
      .select(REQUEST_SELECT)
      .not('status', 'in', '("housed","closed")')
      // Bounded at both ends in the query itself, so even a bug further down
      // cannot reach a request from last spring. The policy checks the same
      // ceiling again — this is belt and braces on the row count, not the rule.
      .lte('created_at', daysAgo(MIN_AGE_DAYS).toISOString())
      .gte('created_at', daysAgo(MAX_RENTER_AGE_DAYS).toISOString())
      .order('created_at', { ascending: false }),
    supabaseAdmin
      .from('leads')
      .select('id, created_at, email, first_name, status, closed_reason, property')
      .lte('created_at', daysAgo(MIN_AGE_DAYS).toISOString())
      .gte('created_at', daysAgo(MAX_RENTER_AGE_DAYS).toISOString()),
    supabaseAdmin.from('profiles').select('id, email, full_name, created_at, role'),
    supabaseAdmin
      .from('properties')
      .select('id, name, slug, owner_id, archived_at')
      .is('archived_at', null),
    supabaseAdmin.from('email_opt_outs').select('email').eq('category', ROUNDUP_CATEGORY),
  ])

  if (reqErr || profErr) {
    console.error('[weekly-roundup] audience lookup failed', reqErr?.message, profErr?.message)
    return Response.json({ error: 'Lookup failed' }, { status: 500 })
  }

  const requests = (requestRows ?? []) as unknown as RequestRow[]
  const leads = (leadRows ?? []) as {
    id: string; created_at: string | null; email: string | null
    first_name: string | null; status: string; closed_reason: string | null; property: string | null
  }[]
  const profiles = (profileRows ?? []) as {
    id: string; email: string | null; full_name: string | null
    created_at: string | null; role: string | null
  }[]
  const props = (propertyRows ?? []) as {
    id: string; name: string | null; slug: string | null; owner_id: string
  }[]

  const optedOut = new Set((optOutRows ?? []).map(o => (o.email ?? '').toLowerCase()))

  // ── Who is housed? ──────────────────────────────────────────────────────
  //
  // Derived from the dates, in Phoenix, exactly as the occupancy engine does.
  // `leases.status` is not consulted on purpose: it never stores "expired", so
  // a status read would count a tenant from two years ago as currently housed
  // and silently drop them from this mail forever.
  const housed = new Set<string>()
  {
    const { data: activeLeases, error } = await supabaseAdmin
      .from('leases')
      .select('id, start_date, end_date, is_demo, lease_tenants ( email )')
      .lte('start_date', today)
      .gte('end_date', today)
      .eq('is_demo', false)
    if (error) {
      // A failure here would mean mailing listings to people who have signed,
      // which is the one mistake this feature must not make. Stop instead.
      console.error('[weekly-roundup] active lease lookup failed', error.message)
      return Response.json({ error: 'Could not determine who is housed' }, { status: 500 })
    }
    for (const l of (activeLeases ?? []) as { lease_tenants: { email: string | null }[] | null }[]) {
      for (const t of l.lease_tenants ?? []) {
        const e = (t.email ?? '').trim().toLowerCase()
        if (e) housed.add(e)
      }
    }
  }

  // ── Landlord state ──────────────────────────────────────────────────────
  const landlordIds = new Set<string>()
  for (const p of profiles) if (p.role === 'landlord') landlordIds.add(p.id)
  // Plus anyone who owns a property, whatever their role says. A paying owner's
  // role is sometimes `admin`; they are filtered out by the plan check below,
  // but they have to be *considered* to be filtered.
  for (const p of props) landlordIds.add(p.owner_id)

  const { data: planRows } = landlordIds.size
    ? await supabaseAdmin
        .from('landlord_plans')
        .select('landlord_id, plan_type, status')
        .in('landlord_id', [...landlordIds])
    : { data: [] as { landlord_id: string; plan_type: string; status: string }[] }

  const planByLandlord = new Map(
    (planRows ?? []).map(p => [p.landlord_id as string, p as { plan_type: string; status: string }]),
  )

  const propsByOwner = new Map<string, typeof props>()
  for (const p of props) {
    const list = propsByOwner.get(p.owner_id) ?? []
    list.push(p)
    propsByOwner.set(p.owner_id, list)
  }

  // Their own inquiry counts, so a landlord can be told what is already
  // waiting.
  //
  // Its own query, deliberately, rather than a tally of the `leads` rows read
  // above for the renter audience. Those are bounded by
  // `MAX_RENTER_AGE_DAYS`, and deriving this from them meant the renter
  // window silently decided what a landlord was told about their own
  // portfolio — one account's figure moved from 175 to 2 when that ceiling was
  // added, with nothing in the code saying the two were connected.
  //
  // `leads.property` holds the property *slug* as text — there is no
  // `property_id` on that table — so the join is by slug, lowercased, which is
  // the same match the dashboard makes.
  const leadsBySlug = new Map<string, number>()
  {
    const slugs = props.map(p => p.slug).filter((s): s is string => !!s)
    if (slugs.length) {
      const { data: ownLeads, error } = await supabaseAdmin
        .from('leads')
        .select('property')
        .in('property', slugs)
        .gte('created_at', daysAgo(OWN_LEADS_WINDOW_DAYS).toISOString())
      if (error) {
        // A missing figure drops the line it would have filled. Better than a
        // wrong one in the email's strongest claim.
        console.error('[weekly-roundup] own-lead count failed', error.message)
      }
      for (const l of (ownLeads ?? []) as { property: string | null }[]) {
        const key = (l.property ?? '').toLowerCase()
        if (!key) continue
        leadsBySlug.set(key, (leadsBySlug.get(key) ?? 0) + 1)
      }
    }
  }

  // ── Send history ────────────────────────────────────────────────────────
  const [{ data: sendRows }, { data: activationRows }] = await Promise.all([
    supabaseAdmin.from('weekly_roundup_sends').select('email, week_start'),
    supabaseAdmin.from('landlord_activation_sends').select('email, sent_at'),
  ])

  const priorSends = new Map<string, number>()
  const mailedThisWeek = new Set<string>()
  for (const s of (sendRows ?? []) as { email: string | null; week_start: string }[]) {
    const e = (s.email ?? '').toLowerCase()
    if (!e) continue
    priorSends.set(e, (priorSends.get(e) ?? 0) + 1)
    if (s.week_start === weekStart) mailedThisWeek.add(e)
  }

  const lastActivation = new Map<string, string>()
  for (const a of (activationRows ?? []) as { email: string | null; sent_at: string }[]) {
    const e = (a.email ?? '').toLowerCase()
    if (!e) continue
    const prev = lastActivation.get(e)
    if (!prev || a.sent_at > prev) lastActivation.set(e, a.sent_at)
  }

  // ── Build the candidate list ────────────────────────────────────────────
  const skipped: Record<string, number> = {}
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1 }

  const byEmail = new Map<string, Candidate>()
  let considered = 0

  /**
   * Landlords first, deliberately.
   *
   * One address can be both — a landlord who is also looking for a place to
   * rent is unusual but not impossible, and a student who listed a sublease is
   * not. They get one email, and the landlord one wins: it is the half with a
   * commercial decision in it, and a renter who misses a week of listings
   * loses less than we do by never making the ask.
   */
  if (onlyAudience !== 'renter') {
    for (const id of landlordIds) {
      const profile = profiles.find(p => p.id === id)
      const email = (profile?.email ?? '').trim().toLowerCase()
      considered++
      if (!email) { skip('landlord with no address'); continue }

      const plan = planByLandlord.get(id)
      const owned = propsByOwner.get(id) ?? []
      const ownWaitingLeads = owned.reduce(
        (sum, o) => sum + (o.slug ? leadsBySlug.get(o.slug.toLowerCase()) ?? 0 : 0),
        0,
      )
      const lastAct = lastActivation.get(email)

      const decision = chooseWeeklyRoundup({
        audience: 'landlord',
        email,
        deliverable: isDeliverable(email),
        optedOut: optedOut.has(email),
        inActiveLease: housed.has(email),
        hasActivePlan: planGrantsAccess(plan?.plan_type, plan?.status),
        accountAgeDays: ageInDays(profile?.created_at ?? null),
        mailedThisWeek: mailedThisWeek.has(email),
        priorSends: priorSends.get(email) ?? 0,
        daysSinceActivationEmail: lastAct ? ageInDays(lastAct) : null,
        newListingCount: newListings.length,
        matchCount: 0,
        facts,
        ownWaitingLeads,
      })

      if (!decision.send) { skip(decision.reason); continue }

      byEmail.set(email, {
        audience: 'landlord',
        email,
        firstName: firstNameOf(profile?.full_name ?? null, email),
        accountAgeDays: ageInDays(profile?.created_at ?? null),
        criteria: null,
        matches: [],
        hiddenPropertyCount: owned.length,
        propertyName: owned[0]?.name ?? null,
        ownWaitingLeads,
      })
    }
  }

  if (onlyAudience !== 'landlord') {
    /** One renter, from whichever source we found them in. */
    const considerRenter = (
      email: string,
      firstName: string,
      accountAgeDays: number | null,
      criteria: HousingRequestCriteria | null,
    ) => {
      considered++
      if (!email) { skip('renter with no address'); return }
      if (byEmail.has(email)) { skip('already in this run'); return }

      // Score against live inventory where we know what they asked for. The
      // matcher returns nothing for a roommate request at any score, which is
      // correct — those people get the plain new-listings feed instead of six
      // listings that cannot answer their question.
      const matches = criteria ? findMatches(properties, criteria, MAX_CARDS).matches : []

      const decision = chooseWeeklyRoundup({
        audience: 'renter',
        email,
        deliverable: isDeliverable(email),
        optedOut: optedOut.has(email),
        inActiveLease: housed.has(email),
        hasActivePlan: false,
        accountAgeDays,
        mailedThisWeek: mailedThisWeek.has(email),
        priorSends: priorSends.get(email) ?? 0,
        daysSinceActivationEmail: null,
        newListingCount: newListings.length,
        matchCount: matches.length,
        facts,
        ownWaitingLeads: 0,
      })

      if (!decision.send) { skip(decision.reason); return }

      byEmail.set(email, {
        audience: 'renter',
        email,
        firstName,
        accountAgeDays,
        criteria,
        matches,
        hiddenPropertyCount: 0,
        propertyName: null,
        ownWaitingLeads: 0,
      })
    }

    // Housing requests first: they carry criteria, so their email is the good
    // one, and `considerRenter` refuses to overwrite an address already placed.
    for (const r of requests) {
      considerRenter(
        (r.email ?? '').trim().toLowerCase(),
        r.first_name ?? '',
        ageInDays(r.created_at),
        r,
      )
    }

    for (const l of leads) {
      // A lead who signed somewhere, with us or elsewhere, is not looking.
      if (l.closed_reason === 'leased' || l.closed_reason === 'found_another_place') {
        considered++
        skip('lead closed as housed')
        continue
      }
      considerRenter(
        (l.email ?? '').trim().toLowerCase(),
        l.first_name ?? '',
        ageInDays(l.created_at),
        null,
      )
    }
  }

  const candidates = [...byEmail.values()]
  const batch = candidates.slice(0, MAX_PER_RUN)

  const renderFor = (c: Candidate) =>
    renderWeeklyRoundup({
      audience: c.audience,
      to: c.email,
      firstName: c.firstName,
      site,
      facts,
      newListings: newListings.slice(0, MAX_CARDS) as Property[],
      matches: c.matches,
      criteria: c.criteria,
      hiddenPropertyCount: c.hiddenPropertyCount,
      propertyName: c.propertyName,
      ownWaitingLeads: c.ownWaitingLeads,
    })

  if (dryRun) {
    return Response.json({
      ok: true,
      dryRun: true,
      weekStart,
      window: `${WINDOW_DAYS} days`,
      facts,
      considered,
      skipped,
      wouldSend: batch.length,
      byAudience: {
        renter: batch.filter(c => c.audience === 'renter').length,
        landlord: batch.filter(c => c.audience === 'landlord').length,
      },
      heldBack: candidates.length - batch.length,
      preview: batch.map(c => {
        const { subject, html } = renderFor(c)
        return {
          email: c.email,
          audience: c.audience,
          firstName: c.firstName,
          priorSends: priorSends.get(c.email) ?? 0,
          // Which renter email they are getting: scored against a filed
          // request, or the plain new-listings feed. The first dry run could
          // not tell these apart, which is the one thing worth knowing about
          // the renter half.
          hasCriteria: !!c.criteria,
          matches: c.matches.map(m => m.property.slug),
          hiddenPropertyCount: c.hiddenPropertyCount,
          ownWaitingLeads: c.ownWaitingLeads,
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
    // the two, and a duplicate is worse than a missed one — the unique
    // constraint means a loser in a race simply skips.
    const { error: claimErr } = await supabaseAdmin
      .from('weekly_roundup_sends')
      .insert({
        audience: c.audience,
        email: c.email,
        week_start: weekStart,
        subject,
        listing_count: Math.min(newListings.length, MAX_CARDS),
        match_count: c.matches.length,
      })

    if (claimErr) {
      // 23505 = unique violation: another run already has this one this week.
      if (claimErr.code !== '23505') {
        console.error('[weekly-roundup] claim failed', c.email, claimErr.message)
        failures.push(c.email)
      }
      continue
    }

    try {
      const unsub = unsubscribeUrl(site, c.email, ROUNDUP_CATEGORY)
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
      console.log('[weekly-roundup] sent', c.audience, 'to', c.email)
    } catch (err) {
      // The claim stays. Somebody who misses this week because Resend was down
      // gets next week's rather than two copies of this one — by tomorrow
      // "this week" would be a different week anyway.
      console.error('[weekly-roundup] send failed', c.email, err)
      failures.push(c.email)
    }
  }

  return Response.json({
    ok: true,
    weekStart,
    window: `${WINDOW_DAYS} days`,
    facts,
    considered,
    skipped,
    sent,
    failed: failures.length,
    heldBack: candidates.length - batch.length,
  })
}
