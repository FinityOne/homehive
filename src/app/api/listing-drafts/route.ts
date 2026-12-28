/**
 * Listing drafts — the supply side of the logged-out marketplace.
 *
 *   POST — public. Somebody with no account writes a listing, and it GOES
 *          LIVE in that same request: an account is provisioned from the email
 *          they typed, the draft is published against it, and they are handed
 *          the listing's URL plus a 6-digit code to finish the account with.
 *   GET  — admin only. The console's list of drafts, which is the single most
 *          interesting table on the platform: every row is supply that walked
 *          up to the door and either came in or did not.
 *
 * Why the POST is unauthenticated, when creating a listing is the paid product:
 * because the wall was in the wrong place. /landlord/listings/new sits behind a
 * login behind a signup behind a role picker, and the person on the other side
 * is usually not a landlord — she is a student with one room to sublease for a
 * semester, and she has a Facebook group that costs her nothing. So nothing is
 * charged for being seen: the listing publishes immediately. The paywall sits
 * one step further on, at the inquiry — she is told somebody wants the room and
 * pays to find out who.
 *
 * ── WHY IT PUBLISHES BEFORE THE ACCOUNT IS VERIFIED ─────────────────────────
 * Until Dec 2026 this route saved a draft and stopped, and the listing only
 * existed after signup → callback → claim. Three redirects, each with its own
 * drop-off, standing between a finished listing and the students it was
 * written for — and an inbox full of "saved, not live yet" emails that people
 * read as "posted". A listing nobody can see is worth nothing to either side
 * of this marketplace, so the order is inverted: publish first, finish the
 * account second.
 *
 * The account provisioned here is passwordless and unconfirmed (see
 * ensureAccountForEmail): it owns the listing but nobody can sign into it
 * without a code delivered to the address itself. If the address belongs to
 * somebody who already has an account, the listing lands in THAT account's
 * portal and the owner is told about it by email — which is the correct
 * outcome, because the form asks for the address renters will be answered on.
 *
 * What this trades away is the email-verified gate on publishing: a made-up
 * address now publishes one listing before anyone confirms anything. That is
 * the same bargain `/looking` and the rest of the self-serve product already
 * make (asking is the approval), the blast radius is one listing on an account
 * nobody can enter, and every one of them lands in the admin feed below.
 *
 * Validation here is not belt-and-braces over the form's own — it is the only
 * validation that counts. The endpoint is public, so every closed set is
 * checked against the same option lists the form renders from
 * (`src/lib/listingDrafts.ts`), and a value outside them is rejected here
 * rather than handed to Postgres to reject with a constraint error nobody can
 * read.
 */

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { notifyAdmin } from '@/lib/notifyAdmin'
import { sendDraftSavedEmail, sendListingPublishedEmail } from '@/lib/listingDraftEmails'
import { ensureAccountForEmail } from '@/lib/authAccounts'
import { publishDraftForOwner, publishAddressFor, type PublishableDraft } from '@/lib/listingDraftPublish'
import { loadPlanState } from '@/lib/landlordPlanServer'
import { getSiteUrl } from '@/lib/siteUrl'
import {
  POST_KINDS, PLACE_TYPES, ROOM_SHARES, FURNISHED_OPTIONS, GENDER_PREFERENCES,
  COMMUTE_MODES, LEASE_LENGTHS, PETS_OPTIONS, LANDLORD_APPROVALS, CONTACT_PREFS,
  AMENITY_CHIPS, EMAIL_RE,
  isPartialPost, isTenantPost, hasFixedTerm, milesFromCommute, locationOf,
  summarizeDraft, suggestTitle,
  type PostKind, type PlaceType, type RoomShare, type Furnished,
  type GenderPreference, type CommuteMode, type LeaseLength, type PetsAllowed,
  type LandlordApproval, type PreferredContact, type PostedAs,
} from '@/lib/listingDrafts'
import { smallestTierFor, type PlanTier } from '@/lib/landlordPlans'
import {
  SERVICE_CITIES, SERVICE_AREA_LABEL, serviceAreaError, serviceCityOf, type ServiceCity,
} from '@/lib/serviceArea'

const admin = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

// ── VALIDATION HELPERS ───────────────────────────────────────────────────────
// Same shapes as api/housing-requests, deliberately: the two public intake
// routes should coerce a hostile body the same way, and a reader who has
// understood one has understood both.

const valuesOf = <T extends string>(opts: readonly { value: T }[]) =>
  new Set<string>(opts.map(o => o.value))

const POST_KIND_VALUES  = valuesOf(POST_KINDS)
const PLACE_VALUES      = valuesOf(PLACE_TYPES)
const SHARE_VALUES      = valuesOf(ROOM_SHARES)
const FURNISHED_VALUES  = valuesOf(FURNISHED_OPTIONS)
const GENDER_VALUES     = valuesOf(GENDER_PREFERENCES)
const COMMUTE_VALUES    = valuesOf(COMMUTE_MODES)
const LEASE_VALUES      = valuesOf(LEASE_LENGTHS)
const PETS_VALUES       = valuesOf(PETS_OPTIONS)
const APPROVAL_VALUES   = valuesOf(LANDLORD_APPROVALS)
const CONTACT_VALUES    = valuesOf(CONTACT_PREFS)
const POSTED_AS_VALUES  = new Set(['student', 'owner', 'manager'])

/** A value from a closed set, or null. Anything unrecognised becomes null. */
function oneOf<T extends string>(raw: unknown, allowed: Set<string>): T | null {
  return typeof raw === 'string' && allowed.has(raw) ? (raw as T) : null
}

/** A bounded string, trimmed. Empty becomes null so the column stays clean. */
function str(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim().slice(0, maxLength)
  return v || null
}

function bool(raw: unknown): boolean | null {
  return typeof raw === 'boolean' ? raw : null
}

function int(raw: unknown, min: number, max: number): number | null {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** Half-steps allowed: 1.5 bathrooms is a real answer and the common one. */
function half(raw: unknown, min: number, max: number): number | null {
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''))
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, Math.round(n * 2) / 2))
}

/**
 * A `YYYY-MM-DD`, or null.
 *
 * Checked as a string rather than parsed and re-serialised: `new Date(iso)`
 * then `toISOString()` is how a date column loses a day for anyone west of
 * UTC, and the column is a `date` — the string is already the right shape.
 */
function isoDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  return Number.isFinite(Date.parse(`${raw}T12:00:00Z`)) ? raw : null
}

/** Chips from a known list. Unknown entries are dropped, not stored. */
function chips(raw: unknown, allowed: readonly string[], limit: number): string[] {
  if (!Array.isArray(raw)) return []
  const set = new Set(allowed)
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && set.has(x)))].slice(0, limit)
}

// ── POST: save a draft ───────────────────────────────────────────────────────

export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  // The four answers without which there is nothing to save: what they are
  // posting, how big the place is, what it costs, and how to hand it back.
  const post_kind = oneOf<PostKind>(body.post_kind, POST_KIND_VALUES)
  if (!post_kind) {
    return Response.json({ error: 'Tell us what you are putting up for rent.' }, { status: 400 })
  }

  const total_bedrooms = int(body.total_bedrooms, 0, 20)
  if (!total_bedrooms) {
    return Response.json(
      { error: 'How many bedrooms does the whole place have?' },
      { status: 400 },
    )
  }

  // The number that makes a part-of-a-place listing honest. Capped at the size
  // of the place rather than rejected: 5 of 4 is a typo, and sending somebody
  // back through the form over a typo loses the listing.
  let bedrooms_offered = int(body.bedrooms_offered, 0, 20)
  if (isPartialPost(post_kind)) {
    if (!bedrooms_offered) {
      return Response.json(
        { error: 'How many of those bedrooms are you renting out?' },
        { status: 400 },
      )
    }
    bedrooms_offered = Math.min(bedrooms_offered, total_bedrooms)
  } else {
    // A whole-place post offers all of it, whatever the body claimed.
    bedrooms_offered = total_bedrooms
  }

  const rent = int(body.rent, 0, 100_000)
  if (!rent) {
    return Response.json({ error: 'Add the monthly rent you are asking.' }, { status: 400 })
  }

  const term_end = isoDate(body.term_end)
  if (hasFixedTerm(post_kind) && !term_end) {
    return Response.json(
      { error: 'A sublease or lease handoff needs the date the term ends.' },
      { status: 400 },
    )
  }

  // Where it is. Optional while a draft was only ever a draft; required now
  // that the form publishes, because a live listing with no location is not
  // something a student can act on — and the one field that would otherwise
  // hold a listing back from going live in this request. A complex name is
  // enough: `resolveListingGeo` puts a pin on the building.
  if (!locationOf({ address: str(body.address, 300), complex_name: str(body.complex_name, 120) })) {
    return Response.json(
      { error: 'Add the address, or the name of the complex.' },
      { status: 400 },
    )
  }

  // ── THE SERVICE AREA ───────────────────────────────────────────────────────
  // This route publishes on submit, with no account and no review behind it,
  // which makes it the one door a listing anywhere in Arizona could walk
  // through. HomeHive sells one market, so the city is a closed set here the
  // same way every other option list on this route is: the picker's answer if
  // the form sent one, otherwise read out of whatever location they typed.
  const cityPicked = oneOf<ServiceCity>(body.city, new Set<string>(SERVICE_CITIES))
  const addressLine = str(body.address, 300)
  const city = cityPicked
    ?? serviceCityOf(addressLine)
    ?? serviceCityOf(str(body.complex_name, 120))

  if (!city) {
    // Name the city they typed when we can, so a refusal is an explanation
    // rather than a loop — see serviceArea.ts.
    const why = serviceAreaError(addressLine) ?? serviceAreaError(str(body.complex_name, 120))
    return Response.json(
      { error: why ?? `HomeHive only lists homes in ${SERVICE_AREA_LABEL}.` },
      { status: 400 },
    )
  }

  const first_name = str(body.first_name, 80)
  if (!first_name) return Response.json({ error: 'Your first name is required.' }, { status: 400 })

  const emailRaw = str(body.email, 200)
  if (!emailRaw || !EMAIL_RE.test(emailRaw)) {
    return Response.json({ error: 'A valid email address is required.' }, { status: 400 })
  }
  const email = emailRaw.toLowerCase()

  // ── Derived ────────────────────────────────────────────────────────────────
  const commute_mode = oneOf<CommuteMode>(body.commute_mode, COMMUTE_VALUES)
  const commute_minutes = int(body.commute_minutes, 1, 240)
  // Distance in miles is what every public surface sorts and filters on, and
  // nobody writing a listing knows theirs. It is derived from the commute they
  // did answer, using the same constants the matcher uses in reverse — see
  // milesFromCommute(). An explicit miles figure, if the form ever collects
  // one, wins over the derivation.
  const asu_distance = half(body.asu_distance, 0, 99)
    ?? (commute_mode && commute_minutes ? milesFromCommute(commute_mode, commute_minutes) : null)

  const place_type = oneOf<PlaceType>(body.place_type, PLACE_VALUES)
  const complex_name = str(body.complex_name, 120)

  const title = str(body.title, 140) ?? suggestTitle({
    post_kind, place_type, total_bedrooms, bedrooms_offered, complex_name,
  })

  const utilities_included = bool(body.utilities_included) ?? false
  const room_share = oneOf<RoomShare>(body.room_share, SHARE_VALUES)
  const rent_negotiable = bool(body.rent_negotiable) ?? false

  const row = {
    post_kind,
    posted_as: oneOf<PostedAs>(body.posted_as, POSTED_AS_VALUES)
      // A tenant post defaults to "student" and an owner post to "owner": the
      // kind they picked already answered this, so the question is only asked
      // when the answer is not implied.
      ?? (isTenantPost(post_kind) ? 'student' : 'owner'),

    place_type,
    total_bedrooms,
    bedrooms_offered,
    bathrooms: half(body.bathrooms, 0, 20),
    sqft: str(body.sqft, 20),
    // Meaningless on a whole-place post, and a stored "private_room" there
    // would print "private room" on a card for an entire house.
    room_share: isPartialPost(post_kind) ? room_share : (room_share === 'entire_place' ? room_share : null),
    private_bathroom: bool(body.private_bathroom),
    furnished: oneOf<Furnished>(body.furnished, FURNISHED_VALUES),
    roommates_staying: int(body.roommates_staying, 0, 20),
    roommate_blurb: str(body.roommate_blurb, 600),
    gender_preference: oneOf<GenderPreference>(body.gender_preference, GENDER_VALUES),

    address: addressLine,
    complex_name,
    city,
    asu_distance,
    commute_mode,
    commute_minutes,

    rent,
    rent_negotiable,
    utilities_included,
    // An estimate only means something when utilities are NOT included; stored
    // alongside "included" it reads as a second bill.
    utilities_estimate: utilities_included ? null : int(body.utilities_estimate, 0, 10_000),
    security_deposit: int(body.security_deposit, 0, 100_000),
    concession: str(body.concession, 300),

    available_from: isoDate(body.available_from),
    term_end,
    date_flexible: bool(body.date_flexible) ?? false,
    lease_length: oneOf<LeaseLength>(body.lease_length, LEASE_VALUES),

    title,
    description: str(body.description, 4000),
    reason: str(body.reason, 300),
    amenities: chips(body.amenities, AMENITY_CHIPS, 16),
    pets_allowed: oneOf<PetsAllowed>(body.pets_allowed, PETS_VALUES),
    // Only a tenant needs their landlord's blessing. An owner answering this
    // would be answering about themselves.
    landlord_approval: isTenantPost(post_kind)
      ? oneOf<LandlordApproval>(body.landlord_approval, APPROVAL_VALUES)
      : null,
    photo_count: int(body.photo_count, 0, 50) ?? 0,

    first_name,
    last_name: str(body.last_name, 80),
    email,
    phone: str(body.phone, 40),
    preferred_contact: oneOf<PreferredContact>(body.preferred_contact, CONTACT_VALUES),
    school: str(body.school, 120),

    anonymous_id: str(body.anonymous_id, 100),
    session_id: str(body.session_id, 100),
    utm_source: str(body.utm_source, 120),
    referrer: str(body.referrer, 500),
  }

  const db = admin()
  const { data: saved, error } = await db
    .from('listing_drafts')
    .insert(row)
    .select('*')
    .single()

  if (error || !saved) {
    console.error('[listing-drafts] insert failed:', error)
    return Response.json(
      { error: 'We could not save your listing. Please try again.' },
      { status: 500 },
    )
  }

  // ── PUBLISH IT ─────────────────────────────────────────────────────────────
  // The point of this route. Everything below is best-effort: the draft is
  // already safe, and a failure anywhere in here leaves a claimable draft and
  // the old signup → claim path, which still works.

  const published = await publishNow({
    db, draft: saved as PublishableDraft,
    email, firstName: first_name, lastName: row.last_name, phone: row.phone,
  })

  const summary = summarizeDraft({
    post_kind, total_bedrooms, bedrooms_offered,
    bathrooms: row.bathrooms, room_share: row.room_share as RoomShare | null,
    rent, rent_negotiable, utilities_included, commute_mode, commute_minutes,
  })

  // Emails: awaited so a serverless invocation is not frozen mid-send, and
  // never allowed to fail the request. The listing is already live (or the
  // draft already safe), and the screen in front of them says the same thing
  // this email does.
  let emailSent = false
  try {
    emailSent = published.slug
      ? await sendListingPublishedEmail({
          to: email,
          firstName: first_name,
          title: saved.title ?? title,
          summary,
          slug: published.slug,
          claimToken: saved.claim_token,
          accountExisted: published.accountExisted,
        })
      : await sendDraftSavedEmail({
          to: email,
          firstName: first_name,
          title: saved.title ?? title,
          summary,
          claimToken: saved.claim_token,
          isTenantPost: isTenantPost(post_kind),
        })
    if (emailSent) {
      await db.from('listing_drafts')
        .update({ confirmation_sent_at: new Date().toISOString() })
        .eq('id', saved.id)
    }
  } catch (err) {
    console.error('[listing-drafts] confirmation email failed:', err)
  }

  try {
    await notifyAdmin({
      event: 'Listing draft',
      subject: published.slug ? `New listing live: ${title}` : `Draft listing: ${title}`,
      headline: published.slug
        ? `${first_name} listed a place from the public form — it is LIVE at /homes/${published.slug}.`
        : `${first_name} wrote a listing without an account — it is not live.`,
      rows: [
        { label: 'What', value: post_kind },
        { label: 'Summary', value: summary || '—' },
        { label: 'Where', value: row.address || complex_name || '—' },
        { label: 'Contact', value: `${email}${row.phone ? ` · ${row.phone}` : ''}` },
        {
          label: 'Account',
          value: published.slug
            ? (published.accountExisted ? 'Existing account — email unconfirmed until they sign in'
                                        : 'Provisioned from this form, not yet confirmed')
            : `Not published — ${published.reason ?? 'unknown'}`,
        },
      ],
      ctaLabel: published.slug ? 'Open the listing' : 'Open drafts',
      ctaPath: published.slug ? `/homes/${published.slug}` : '/admin',
      accent: published.slug ? '#1f7a4d' : '#b4792b',
    })
  } catch (err) {
    console.error('[listing-drafts] admin notify failed:', err)
  }

  return Response.json({
    success: true,
    token: saved.claim_token,
    title: saved.title ?? title,
    summary,
    emailSent,
    // ── The live listing ─────────────────────────────────────────────────────
    // `published` is what the screen after this renders: a slug means the
    // listing exists and the only thing left is the code. No slug means the
    // old route — make the account, then claim — and `reason` says why.
    published: Boolean(published.slug),
    slug: published.slug,
    listingUrl: published.slug ? `${getSiteUrl()}/homes/${published.slug}` : null,
    // Whether the address already had an account, which changes what the
    // screen calls the code: confirming a new account or signing into theirs.
    accountExisted: published.accountExisted,
    publishBlockedBy: published.slug ? null : published.reason,
    // The cheapest tier that would publish this one listing. Shown selected on
    // the plan strip, because the overwhelming majority of people arriving
    // through this form have exactly one place.
    suggestedPlan: published.suggestedPlan ?? smallestTierFor(1),
  })
}

// ── THE INSTANT PUBLISH ──────────────────────────────────────────────────────

type PublishNowResult = {
  slug: string | null
  /** True when the email already had an account — somebody coming back. */
  accountExisted: boolean
  /** Why it is still a draft. Null once it is live. */
  reason: 'no_account' | 'limit_reached' | 'address_required' | 'insert_failed' | null
  suggestedPlan?: PlanTier
}

/**
 * Account, ceiling, listing — in that order, and never throwing.
 *
 * A failure at any step is answered with `slug: null` and a reason rather than
 * an error, because the draft behind it is already saved: the worst case is
 * the flow this route had before, which still works end to end.
 */
async function publishNow(args: {
  db: ReturnType<typeof admin>
  draft: PublishableDraft
  email: string
  firstName: string
  lastName: string | null
  phone: string | null
}): Promise<PublishNowResult> {
  const { db, draft, email, firstName, lastName, phone } = args

  if (!publishAddressFor(draft)) {
    return { slug: null, accountExisted: false, reason: 'address_required' }
  }

  try {
    const account = await ensureAccountForEmail({
      email,
      fullName: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName,
      phone,
      role: 'landlord',
    })
    if (!account) return { slug: null, accountExisted: false, reason: 'no_account' }

    // Building is free up to a ceiling (3 properties), and this is the one
    // check that can legitimately stop an instant publish: an existing
    // landlord with a full allowance. They keep the draft and the claim link,
    // which lands them on the upgrade with the listing in view.
    const state = await loadPlanState(db, account.id)
    if (!state.canAddProperty) {
      return {
        slug: null,
        accountExisted: !account.created,
        reason: 'limit_reached',
        suggestedPlan: smallestTierFor(state.propertyCount + 1),
      }
    }

    const result = await publishDraftForOwner(db, draft, account.id)
    return {
      slug: result.ok ? result.slug : null,
      accountExisted: !account.created,
      reason: result.ok ? null : result.reason,
    }
  } catch (err) {
    console.error('[listing-drafts] instant publish threw:', err)
    return { slug: null, accountExisted: false, reason: 'insert_failed' }
  }
}

// ── GET: the admin list ──────────────────────────────────────────────────────

export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const db = admin()
  const { data: profile } = await db
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const url = new URL(req.url)
  const status = url.searchParams.get('status')

  let query = db
    .from('listing_drafts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200)

  if (status && ['draft', 'claimed', 'abandoned'].includes(status)) {
    query = query.eq('status', status)
  }

  const { data, error } = await query
  if (error) {
    console.error('[listing-drafts] admin list failed:', error)
    return Response.json({ error: 'Could not load drafts.' }, { status: 500 })
  }

  return Response.json({ drafts: data ?? [] })
}
