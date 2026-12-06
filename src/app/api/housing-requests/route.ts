/**
 * Housing requests — the demand side of the marketplace.
 *
 *   POST  — public. A logged-out student files what they are looking for, and
 *           gets matches back in the response. No auth, by design: asking a
 *           student to make an account before telling us what they need is how
 *           you collect nothing.
 *   GET   — admin only. The console's list.
 *
 * The POST does its writing and its matching before it does any emailing, and
 * the emails are awaited but never allowed to fail the request: the row is
 * already safe by then, and a student who filled in a five-step form should
 * not see an error because Resend was slow.
 *
 * Validation here is not belt-and-braces over the form's own — it is the only
 * validation that counts. The endpoint is public and unauthenticated, so
 * anything the database constrains is checked here against the same union
 * values the form renders from (`src/lib/housingRequests.ts`), and a value
 * outside them is rejected rather than handed to Postgres to reject with a
 * constraint error nobody can read.
 */

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getHomeCardsServer } from '@/lib/homeData'
import { findMatches, monthlyCost } from '@/lib/housingMatch'
import {
  sendHousingRequestConfirmation,
  notifyAdminOfHousingRequest,
} from '@/lib/housingRequestEmails'
import {
  type PreferredContact,
  REQUEST_TYPES,
  SPACE_TYPES,
  LEASE_LENGTHS,
  COMMUTE_MODES,
  PARKING_NEEDS,
  FURNISHED_PREFS,
  LAUNDRY_PREFS,
  CONTACT_PREFS,
  MUST_HAVE_CHIPS,
  AREA_CHIPS,
  type HousingRequestCriteria,
  type RequestType,
} from '@/lib/housingRequests'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

// ── VALIDATION HELPERS ───────────────────────────────────────────────────────

const valuesOf = <T extends string>(opts: readonly { value: T }[]) =>
  new Set<string>(opts.map(o => o.value))

const REQUEST_TYPE_VALUES = valuesOf(REQUEST_TYPES)
const SPACE_TYPE_VALUES   = valuesOf(SPACE_TYPES)
const LEASE_LENGTH_VALUES = valuesOf(LEASE_LENGTHS)
const COMMUTE_MODE_VALUES = valuesOf(COMMUTE_MODES)
const PARKING_VALUES      = valuesOf(PARKING_NEEDS)
const FURNISHED_VALUES    = valuesOf(FURNISHED_PREFS)
const LAUNDRY_VALUES      = valuesOf(LAUNDRY_PREFS)
const CONTACT_VALUES      = valuesOf(CONTACT_PREFS)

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

/**
 * A `YYYY-MM-DD`, or null.
 *
 * Checked as a string rather than parsed and re-serialised: `new Date(iso)`
 * then `toISOString()` is how a date column loses a day for anyone west of
 * UTC, and the column is a `date` — the string is already the right shape.
 */
function isoDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  const t = Date.parse(`${raw}T12:00:00Z`)
  return Number.isFinite(t) ? raw : null
}

/** Chips from a known list. Unknown entries are dropped, not stored. */
function chips(raw: unknown, allowed: readonly string[], limit: number): string[] {
  if (!Array.isArray(raw)) return []
  const set = new Set(allowed)
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && set.has(x)))].slice(0, limit)
}

/** Loose enough to catch typos, strict enough not to reject a real address. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

// ── POST: file a request ─────────────────────────────────────────────────────

export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  // The three answers without which the request is not actionable: what they
  // want, who they are, and how to reach them. Everything else is optional,
  // and the form is built so that it can be.
  const request_type = oneOf<RequestType>(body.request_type, REQUEST_TYPE_VALUES)
  if (!request_type) {
    return Response.json({ error: 'Tell us what you are looking for.' }, { status: 400 })
  }

  const first_name = str(body.first_name, 80)
  if (!first_name) return Response.json({ error: 'Your first name is required.' }, { status: 400 })

  const emailRaw = str(body.email, 200)
  if (!emailRaw || !EMAIL_RE.test(emailRaw)) {
    return Response.json({ error: 'A valid email address is required.' }, { status: 400 })
  }
  const email = emailRaw.toLowerCase()

  // Budget: a min above a max is a form bug or a probe either way, so the two
  // are swapped rather than stored inverted (which would match nothing and
  // look like a matcher fault).
  let budget_min = int(body.budget_min, 0, 100_000)
  let budget_max = int(body.budget_max, 0, 100_000)
  if (budget_min != null && budget_max != null && budget_min > budget_max) {
    ;[budget_min, budget_max] = [budget_max, budget_min]
  }

  const criteria: HousingRequestCriteria = {
    request_type,
    space_type: oneOf(body.space_type, SPACE_TYPE_VALUES),
    budget_min,
    budget_max,
    budget_includes_utilities: bool(body.budget_includes_utilities),
    move_in_from: isoDate(body.move_in_from),
    move_in_flexible: bool(body.move_in_flexible) ?? false,
    move_out_by: isoDate(body.move_out_by),
    lease_length: oneOf(body.lease_length, LEASE_LENGTH_VALUES),
    commute_mode: oneOf(body.commute_mode, COMMUTE_MODE_VALUES),
    max_commute_minutes: int(body.max_commute_minutes, 1, 240),
    areas: chips(body.areas, AREA_CHIPS, 10),
    occupants: int(body.occupants, 1, 12) ?? 1,
    open_to_strangers: bool(body.open_to_strangers),
    has_pets: bool(body.has_pets) ?? false,
    parking: oneOf(body.parking, PARKING_VALUES),
    furnished: oneOf(body.furnished, FURNISHED_VALUES),
    laundry: oneOf(body.laundry, LAUNDRY_VALUES),
    gender_preference: str(body.gender_preference, 60),
    must_haves: chips(body.must_haves, MUST_HAVE_CHIPS, 14),
  }

  const contact = {
    first_name,
    last_name: str(body.last_name, 80),
    email,
    phone: str(body.phone, 40),
    preferred_contact: oneOf<PreferredContact>(body.preferred_contact, CONTACT_VALUES),
    school: str(body.school, 120),
    student_year: str(body.student_year, 60),
    notes: str(body.notes, 2000),
  }

  // ── Match before storing, so `match_count` and `matched_slugs` go in with
  // the row rather than needing a second write. A failure here must not lose
  // the request: the student's answers are the valuable part, and an empty
  // match list is a legitimate outcome anyway.
  let matches: ReturnType<typeof findMatches>['matches'] = []
  let emptyReason: ReturnType<typeof findMatches>['emptyReason'] = null
  try {
    const properties = await getHomeCardsServer()
    const result = findMatches(properties, criteria)
    matches = result.matches
    emptyReason = result.emptyReason
  } catch (e) {
    console.error('housing-requests: matching failed, storing request anyway', e)
    emptyReason = 'nothing_close'
  }

  const { data, error } = await admin
    .from('housing_requests')
    .insert([{
      ...criteria,
      ...contact,
      pet_details: str(body.pet_details, 300),
      match_count: matches.length,
      matched_slugs: matches.map(m => m.property.slug),
      anonymous_id: str(body.anonymous_id, 80),
      session_id: str(body.session_id, 80),
      utm_source: str(body.utm_source, 120),
      referrer: str(body.referrer, 500),
    }])
    .select('id')
    .single()

  if (error || !data) {
    console.error('housing-requests insert failed:', error)
    return Response.json({ error: 'We could not save that. Please try again.' }, { status: 500 })
  }

  // ── Emails. Both best-effort: the row is stored, and nothing below is worth
  // showing the student an error over.
  const [confirmed] = await Promise.all([
    sendHousingRequestConfirmation({
      requestId: data.id,
      contact,
      criteria,
      matches,
      emptyReason,
    }).catch(e => {
      console.error('housing-requests confirmation email failed:', e)
      return false
    }),
    notifyAdminOfHousingRequest({
      requestId: data.id,
      contact,
      criteria,
      matchCount: matches.length,
      strongCount: matches.filter(m => m.tier === 'strong').length,
    }).catch(e => {
      console.error('housing-requests admin email failed:', e)
    }),
  ])

  if (confirmed) {
    // Recorded rather than assumed: the manual-resend flows elsewhere in this
    // app exist because a send that was never stamped cannot be chased.
    await admin
      .from('housing_requests')
      .update({ confirmation_sent_at: new Date().toISOString() })
      .eq('id', data.id)
  }

  // Only what the results screen renders. The full `Property` rows carry owner
  // ids and internal status columns that a public response has no business in.
  return Response.json({
    success: true,
    id: data.id,
    emailSent: confirmed,
    emptyReason,
    matches: matches.map(m => ({
      slug: m.property.slug,
      name: m.property.name,
      image: m.property.images?.[0] ?? null,
      price: monthlyCost(m.property, criteria),
      beds: m.property.beds,
      baths: m.property.baths,
      listingType: m.property.listing_type,
      score: m.score,
      tier: m.tier,
      reasons: m.reasons,
      misses: m.misses,
      commuteMinutes: m.commuteMinutes,
    })),
  })
}

// ── GET: the admin console's list ────────────────────────────────────────────

export async function GET(req: Request) {
  // These rows hold a name, an email, a phone number and a budget for every
  // student who has ever filled the form in. Admin only, checked against
  // `profiles.role` rather than anything the caller can assert.
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: caller } = await admin
    .from('profiles').select('role').eq('id', user.id).single()
  if (caller?.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 })

  const url = new URL(req.url)
  const status = url.searchParams.get('status')

  let query = admin
    .from('housing_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500)

  if (status && status !== 'all') query = query.eq('status', status)

  const { data, error } = await query
  if (error) {
    console.error('housing-requests GET failed:', error)
    return Response.json({ error: error.message }, { status: 500 })
  }

  return Response.json({ requests: data ?? [] })
}
