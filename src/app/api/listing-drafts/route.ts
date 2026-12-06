/**
 * Listing drafts — the supply side of the logged-out marketplace.
 *
 *   POST — public. Somebody with no account writes a listing and gets back a
 *          claim token. Nothing is published. No plan is consumed. No
 *          `properties` row exists yet.
 *   GET  — admin only. The console's list of drafts, which is the single most
 *          interesting table on the platform: every row is supply that walked
 *          up to the door and either came in or did not.
 *
 * Why the POST is unauthenticated, when creating a listing is the paid product:
 * because the wall was in the wrong place. /landlord/listings/new sits behind a
 * login behind a signup behind a role picker, and the person on the other side
 * is usually not a landlord — she is a student with one room to sublease for a
 * semester, and she has a Facebook group that costs her nothing. The paywall
 * still exists, exactly where it always was: at publication, enforced in the
 * database by `owner_plan_active`. What changed is that she can write the thing
 * first and find out what it costs second.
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
import { sendDraftSavedEmail } from '@/lib/listingDraftEmails'
import {
  POST_KINDS, PLACE_TYPES, ROOM_SHARES, FURNISHED_OPTIONS, GENDER_PREFERENCES,
  COMMUTE_MODES, LEASE_LENGTHS, PETS_OPTIONS, LANDLORD_APPROVALS, CONTACT_PREFS,
  AMENITY_CHIPS, EMAIL_RE,
  isPartialPost, isTenantPost, hasFixedTerm, milesFromCommute,
  summarizeDraft, suggestTitle,
  type PostKind, type PlaceType, type RoomShare, type Furnished,
  type GenderPreference, type CommuteMode, type LeaseLength, type PetsAllowed,
  type LandlordApproval, type PreferredContact, type PostedAs,
} from '@/lib/listingDrafts'
import { smallestTierFor } from '@/lib/landlordPlans'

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

    address: str(body.address, 300),
    complex_name,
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
    .select('id, claim_token, title')
    .single()

  if (error || !saved) {
    console.error('[listing-drafts] insert failed:', error)
    return Response.json(
      { error: 'We could not save your listing. Please try again.' },
      { status: 500 },
    )
  }

  const summary = summarizeDraft({
    post_kind, total_bedrooms, bedrooms_offered,
    bathrooms: row.bathrooms, room_share: row.room_share as RoomShare | null,
    rent, rent_negotiable, utilities_included, commute_mode, commute_minutes,
  })

  // Emails: awaited so a serverless invocation is not frozen mid-send, and
  // never allowed to fail the request. The draft is already safe, and the
  // publish screen in front of them carries the same link this email does.
  let emailSent = false
  try {
    emailSent = await sendDraftSavedEmail({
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
      subject: `Draft listing: ${title}`,
      headline: `${first_name} wrote a listing without an account — it is not live.`,
      rows: [
        { label: 'What', value: post_kind },
        { label: 'Summary', value: summary || '—' },
        { label: 'Where', value: row.address || complex_name || '—' },
        { label: 'Contact', value: `${email}${row.phone ? ` · ${row.phone}` : ''}` },
      ],
      ctaLabel: 'Open drafts',
      ctaPath: '/admin',
      accent: '#b4792b',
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
    // The cheapest tier that would publish this one listing. Shown selected on
    // the payment screen, because the overwhelming majority of people arriving
    // through this form have exactly one place.
    suggestedPlan: smallestTierFor(1),
  })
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
