/**
 * POST /api/roommate-profiles — the public `/roommates` form.
 * GET  /api/roommate-profiles — the landlord/admin roster.
 *
 * Two things changed when the form grew an account step and a photo step:
 *
 *   1. **It upserts on email instead of inserting.** The form used to mint a
 *      row per submission, which is how production ended up with the same
 *      student twice a day apart — and which would now collide with the unique
 *      index on `lower(email)`. A second submission from the same address is
 *      the same student correcting themselves, so it updates their profile.
 *
 *   2. **It attaches the account when there is one.** The flow creates the
 *      account mid-form and sends the bearer token with the final submit, so
 *      the row lands already owned. When there is no token the row is still
 *      written, unowned, exactly as before — the form must never make an
 *      account a condition of answering, and `loadOwnProfile` claims the row
 *      by email whenever the student does sign up later.
 */
import { createClient } from '@supabase/supabase-js'
import { parseBudgetBand, PROFILE_COLUMNS } from '@/lib/roommateProfile'
import { INTEREST_OPTIONS, CAMPUS_OPTIONS } from '@/lib/roommateMatch'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

async function getUserId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization')
  if (!auth) return null
  const token = auth.replace('Bearer ', '')
  const { data: { user } } = await supabaseAdmin.auth.getUser(token)
  return user?.id ?? null
}

function parseRoommates(val: string | number): number {
  if (val === '3+') return 3
  const n = parseInt(String(val).replace(/\D/g, ''), 10)
  return isNaN(n) ? 1 : n
}

const GENDERS = ['female', 'male', 'nonbinary', 'prefer_not_to_say']

export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { first_name, last_name, email, grad_semester } = body as Record<string, string>

  if (!first_name?.trim()) return Response.json({ error: 'first_name is required' }, { status: 400 })
  if (!last_name?.trim()) return Response.json({ error: 'last_name is required' }, { status: 400 })
  if (!email?.trim()) return Response.json({ error: 'email is required' }, { status: 400 })
  if (!grad_semester?.trim()) return Response.json({ error: 'grad_semester is required' }, { status: 400 })

  const cleanEmail = email.trim().toLowerCase()
  const { budget_min, budget_max } = parseBudgetBand((body.budget as string) || '')

  const str = (key: string): string | null => {
    const v = body[key]
    return typeof v === 'string' && v.trim() ? v.trim() : null
  }

  const campus = str('campus')
  if (campus && !(CAMPUS_OPTIONS as readonly string[]).includes(campus)) {
    return Response.json({ error: 'Unknown campus' }, { status: 400 })
  }
  const gender = str('gender')
  if (gender && !GENDERS.includes(gender)) {
    return Response.json({ error: 'Unknown gender value' }, { status: 400 })
  }

  const interests = Array.isArray(body.interests)
    ? Array.from(new Set(
        (body.interests as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .filter(x => (INTEREST_OPTIONS as readonly string[]).includes(x))
      )).slice(0, 8)
    : []

  // The account, when the flow made one. Only ever read from the token — never
  // from the body, which would let a request claim somebody else's profile.
  const userId = await getUserId(req)

  const fields = {
    first_name: first_name.trim(),
    last_name: last_name.trim(),
    email: cleanEmail,
    phone: str('phone'),
    grad_semester: grad_semester.trim(),
    major: str('major'),
    campus,
    housing_type: str('housing_type'),
    move_in_month: str('move_in_month'),
    budget_min,
    budget_max,
    roommates_wanted: body.roommates_wanted != null ? parseRoommates(body.roommates_wanted as string) : 1,
    sleep_schedule: str('sleep_schedule'),
    cleanliness: str('cleanliness'),
    noise_preference: str('noise_preference'),
    guests_frequency: str('guests_frequency'),
    pets: str('pets'),
    smoking: str('smoking'),
    work_from_home: str('work_from_home'),
    gender,
    gender_preference: str('gender_preference') || 'any',
    headline: str('headline')?.slice(0, 90) ?? null,
    about_me: str('about_me')?.slice(0, 600) ?? null,
    interests,
    status: 'active',
  }

  // An existing live profile for this address is the same student, so the
  // submission edits it. Matched case-insensitively, because the index is on
  // `lower(email)` and a student who typed `Jordan@asu.edu` in March is the
  // same person as `jordan@asu.edu` in August.
  const { data: existing } = await supabaseAdmin
    .from('roommate_profiles')
    .select('id, user_id')
    .ilike('email', cleanEmail)
    .eq('status', 'active')
    .maybeSingle()

  if (existing) {
    // Never move a profile from one account to another: if the row is already
    // owned by somebody else, the address is in dispute and the right answer is
    // to say so rather than to overwrite an account's data.
    if (existing.user_id && userId && existing.user_id !== userId) {
      return Response.json({ error: 'That email already belongs to another account.' }, { status: 409 })
    }
    const { data, error } = await supabaseAdmin
      .from('roommate_profiles')
      .update({ ...fields, ...(userId && !existing.user_id ? { user_id: userId } : {}) })
      .eq('id', existing.id)
      .select('id')
      .single()
    if (error) return Response.json({ error: error.message }, { status: 500 })
    return Response.json({ success: true, id: data.id, updated: true })
  }

  const { data, error } = await supabaseAdmin
    .from('roommate_profiles')
    .insert([{ ...fields, ...(userId ? { user_id: userId } : {}) }])
    .select('id')
    .single()

  if (error) return Response.json({ error: error.message }, { status: 500 })

  return Response.json({ success: true, id: data.id })
}

export async function GET(req: Request) {
  const userId = await getUserId(req)
  if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  // The landlord roster. Unchanged in what it returns — landlords have always
  // seen these in full, and a landlord matching housemates into their own rooms
  // is the reason the table exists — but now scoped to live profiles so a
  // superseded duplicate does not show up as a second student.
  const { data, error } = await supabaseAdmin
    .from('roommate_profiles')
    // `work_from_home` and `admin_notes` are not on a student's own card, but
    // the landlord screen prints both — so they are named here rather than
    // taken from PROFILE_COLUMNS.
    .select(`${PROFILE_COLUMNS}, work_from_home, admin_notes`)
    .eq('status', 'active')
    .order('created_at', { ascending: false })

  if (error) return Response.json({ error: error.message }, { status: 500 })

  return Response.json({ profiles: data || [] })
}
