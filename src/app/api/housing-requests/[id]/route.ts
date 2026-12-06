/**
 * Working one housing request — admin only.
 *
 * Separate from the collection route because this is the opposite audience:
 * the POST next door is public and unauthenticated, and nothing here should
 * ever be reachable by the same path. Only the two columns an admin owns
 * (`status`, `admin_note`) can be written — a route that accepted arbitrary
 * columns would let the console rewrite the student's own answers, which are
 * the record of what they asked for and not ours to edit.
 */

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/housingRequests'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

async function requireAdmin(): Promise<boolean> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { data } = await admin.from('profiles').select('role').eq('id', user.id).single()
  return data?.role === 'admin'
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { id } = await ctx.params

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {}

  if (body.status !== undefined) {
    const status = String(body.status)
    if (!REQUEST_STATUSES.includes(status as RequestStatus)) {
      return Response.json({ error: `Unknown status: ${status}` }, { status: 400 })
    }
    updates.status = status
  }

  if (body.admin_note !== undefined) {
    const note = typeof body.admin_note === 'string' ? body.admin_note.trim().slice(0, 4000) : ''
    updates.admin_note = note || null
  }

  if (!Object.keys(updates).length) {
    return Response.json({ error: 'Nothing to update' }, { status: 400 })
  }

  // `updated_at` is maintained by the housing_requests_touch trigger, so it is
  // deliberately not set here — one writer, and it cannot be forgotten.
  const { data, error } = await admin
    .from('housing_requests')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single()

  if (error) {
    console.error('housing-requests PATCH failed:', id, error)
    return Response.json({ error: error.message }, { status: 500 })
  }

  return Response.json({ request: data })
}
