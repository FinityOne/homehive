/**
 * Server-side plumbing shared by the four roommate routes.
 *
 * All of them run under the service role for the same reason `/api/tenant/lease`
 * does: the read they need is "every other student's row, projected down to the
 * safe fields", and RLS cannot choose columns. The column choosing happens in
 * `publicCard` (src/lib/roommateProfile.ts); this file is only about getting the
 * right rows and knowing who is asking.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { PROFILE_COLUMNS, type RoommateProfileRow } from './roommateProfile'

export const roommateAdmin: SupabaseClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

export type Caller = { userId: string; email: string }

/** The signed-in user behind a bearer token, or null. */
export async function callerFrom(req: NextRequest | Request): Promise<Caller | null> {
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return null
  const { data, error } = await roommateAdmin.auth.getUser(token)
  if (error || !data.user?.email) return null
  return { userId: data.user.id, email: data.user.email.toLowerCase() }
}

/**
 * The caller's own profile.
 *
 * Looked up by `user_id` first and by email second, because the email is how a
 * profile written while logged out reaches the account created after it. When
 * the email match turns one up, it is claimed on the spot — that is the whole
 * mechanism, and doing it on read rather than only at signup means a student
 * who filled the form in March and signed up in August still finds their
 * answers waiting.
 */
export async function loadOwnProfile(caller: Caller): Promise<RoommateProfileRow | null> {
  const { data: byUser } = await roommateAdmin
    .from('roommate_profiles')
    .select(PROFILE_COLUMNS)
    .eq('user_id', caller.userId)
    .maybeSingle()
  if (byUser) return byUser as unknown as RoommateProfileRow

  const { data: byEmail } = await roommateAdmin
    .from('roommate_profiles')
    .select(PROFILE_COLUMNS)
    .ilike('email', caller.email)
    .eq('status', 'active')
    .maybeSingle()
  if (!byEmail) return null

  const row = byEmail as unknown as RoommateProfileRow
  // Claim it. If some other account got there first, leave it alone and report
  // no profile rather than reassigning somebody else's answers.
  if (row.user_id && row.user_id !== caller.userId) return null
  if (!row.user_id) {
    const { data: claimed } = await roommateAdmin
      .from('roommate_profiles')
      .update({ user_id: caller.userId })
      .eq('id', row.id)
      .is('user_id', null)
      .select(PROFILE_COLUMNS)
      .maybeSingle()
    if (claimed) return claimed as unknown as RoommateProfileRow
  }
  return row
}

/** `last_active_at`, so a student who was here today outranks one who was not. */
export async function touchActive(profileId: string): Promise<void> {
  await roommateAdmin
    .from('roommate_profiles')
    .update({ last_active_at: new Date().toISOString() })
    .eq('id', profileId)
}

export type ConnectionRow = {
  id: string
  created_at: string
  responded_at: string | null
  from_profile_id: string
  to_profile_id: string
  status: 'pending' | 'accepted' | 'declined'
  message: string | null
  score: number | null
}

/** Every connection this profile is on either side of. */
export async function loadConnections(profileId: string): Promise<ConnectionRow[]> {
  const { data } = await roommateAdmin
    .from('roommate_connections')
    .select('id, created_at, responded_at, from_profile_id, to_profile_id, status, message, score')
    .or(`from_profile_id.eq.${profileId},to_profile_id.eq.${profileId}`)
    .order('created_at', { ascending: false })
  return (data ?? []) as ConnectionRow[]
}

/**
 * The other profile's id for each connection, with its state from *this*
 * profile's point of view.
 *
 * `incoming` matters to the UI in a way the raw status does not: a pending
 * request you sent is a thing you wait for, and a pending request you received
 * is a thing you answer. Same row, two different screens.
 */
export function connectionIndex(profileId: string, rows: ConnectionRow[]) {
  const byOther = new Map<string, { status: ConnectionRow['status']; incoming: boolean; id: string; message: string | null; created_at: string }>()
  for (const r of rows) {
    const incoming = r.to_profile_id === profileId
    const other = incoming ? r.from_profile_id : r.to_profile_id
    const existing = byOther.get(other)
    // A pair can hold two rows (each asked the other). An acceptance on either
    // row is an acceptance, so it wins over a pending one whichever way it
    // points — otherwise a mutual pair would read as "still waiting".
    if (!existing || (existing.status !== 'accepted' && r.status === 'accepted')) {
      byOther.set(other, { status: r.status, incoming, id: r.id, message: r.message, created_at: r.created_at })
    }
  }
  return byOther
}
