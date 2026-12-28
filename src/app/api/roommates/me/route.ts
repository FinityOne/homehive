/**
 * GET  /api/roommates/me — the signed-in student's own roommate profile.
 * PATCH /api/roommates/me — edit it.
 *
 * This is the only route that returns a student their *whole* row, and the only
 * one that writes it. Everything another student sees goes through
 * `/api/roommates/matches`, which projects.
 */
import { NextRequest } from 'next/server'
import { callerFrom, loadOwnProfile, roommateAdmin } from '@/lib/roommateServer'
import { PROFILE_COLUMNS, parseBudgetBand, type RoommateProfileRow } from '@/lib/roommateProfile'
import { profileStrength, INTEREST_OPTIONS, CAMPUS_OPTIONS } from '@/lib/roommateMatch'

export async function GET(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const profile = await loadOwnProfile(caller)
  if (!profile) return Response.json({ profile: null, strength: null })

  return Response.json({ profile, strength: profileStrength(profile) })
}

/**
 * The fields a student may change about themselves.
 *
 * An allow-list rather than a spread of the body, because the body also reaches
 * `status`, `user_id` and `created_at`, and a mass-assignment here would let a
 * student hand their profile to another account by posting a uuid.
 */
const TEXT_FIELDS = [
  'first_name', 'last_name', 'phone',
  'grad_semester', 'major', 'campus',
  'housing_type', 'move_in_month',
  'sleep_schedule', 'cleanliness', 'noise_preference', 'guests_frequency',
  'pets', 'smoking', 'gender', 'gender_preference',
  'headline', 'about_me', 'photo_url', 'visibility',
] as const

export async function PATCH(req: NextRequest) {
  const caller = await callerFrom(req)
  if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const profile = await loadOwnProfile(caller)
  if (!profile) return Response.json({ error: 'No roommate profile yet' }, { status: 404 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const patch: Record<string, unknown> = {}

  for (const field of TEXT_FIELDS) {
    if (!(field in body)) continue
    const raw = (body as Record<string, unknown>)[field]
    if (raw === null) { patch[field] = null; continue }
    if (typeof raw !== 'string') continue
    const value = raw.trim()
    patch[field] = value === '' ? null : value
  }

  // Name is the one thing that cannot be blanked: it is what every other
  // student sees them as.
  if ('first_name' in patch && !patch.first_name) delete patch.first_name
  if ('last_name' in patch && !patch.last_name) delete patch.last_name

  // Caps mirrored from the DB's own check constraints, so the student gets a
  // sentence back instead of a 400 from Postgres.
  if (typeof patch.headline === 'string' && patch.headline.length > 90) {
    return Response.json({ error: 'Keep your headline under 90 characters.' }, { status: 400 })
  }
  if (typeof patch.about_me === 'string' && patch.about_me.length > 600) {
    return Response.json({ error: 'Keep your intro under 600 characters.' }, { status: 400 })
  }
  if (typeof patch.campus === 'string' && !(CAMPUS_OPTIONS as readonly string[]).includes(patch.campus)) {
    return Response.json({ error: 'That is not an ASU campus we know.' }, { status: 400 })
  }
  if (typeof patch.visibility === 'string' && !['matches', 'hidden'].includes(patch.visibility)) {
    return Response.json({ error: 'Unknown visibility.' }, { status: 400 })
  }
  if (typeof patch.gender === 'string' && !['female', 'male', 'nonbinary', 'prefer_not_to_say'].includes(patch.gender)) {
    return Response.json({ error: 'Unknown gender value.' }, { status: 400 })
  }

  if ('photo_url' in patch) {
    // Only ever a URL in our own bucket. A profile photo is rendered in other
    // students' browsers, so an arbitrary URL here is an open redirect for
    // image requests and a way to log who looked at you.
    const url = patch.photo_url
    if (url !== null) {
      if (typeof url !== 'string' || !isOwnStorageUrl(url)) {
        return Response.json({ error: 'Photos must be uploaded, not linked.' }, { status: 400 })
      }
    }
    patch.photo_updated_at = url === null ? null : new Date().toISOString()
  }

  if (Array.isArray((body as Record<string, unknown>).interests)) {
    const picked = ((body as Record<string, unknown>).interests as unknown[])
      .filter((x): x is string => typeof x === 'string')
      .filter(x => (INTEREST_OPTIONS as readonly string[]).includes(x))
    // Capped at eight: past that it is a personality quiz, and the match card
    // only ever prints three.
    patch.interests = Array.from(new Set(picked)).slice(0, 8)
  }

  if (typeof (body as Record<string, unknown>).budget === 'string') {
    Object.assign(patch, parseBudgetBand((body as Record<string, unknown>).budget as string))
  }

  const wanted = (body as Record<string, unknown>).roommates_wanted
  if (wanted != null) {
    const n = typeof wanted === 'number' ? wanted : parseInt(String(wanted).replace(/\D/g, ''), 10)
    if (Number.isFinite(n) && n >= 0 && n <= 6) patch.roommates_wanted = n
  }

  if (Object.keys(patch).length === 0) {
    return Response.json({ profile, strength: profileStrength(profile) })
  }

  const { data, error } = await roommateAdmin
    .from('roommate_profiles')
    .update(patch)
    .eq('id', profile.id)
    .select(PROFILE_COLUMNS)
    .single()

  if (error) {
    console.error('[roommates/me] update failed', error.message)
    return Response.json({ error: 'Could not save your profile. Please try again.' }, { status: 500 })
  }

  const row = data as unknown as RoommateProfileRow
  return Response.json({ profile: row, strength: profileStrength(row) })
}

/** True only for a public object URL in this project's own storage. */
function isOwnStorageUrl(url: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return false
  return url.startsWith(`${base.replace(/\/$/, '')}/storage/v1/object/public/roommate-photos/`)
}
