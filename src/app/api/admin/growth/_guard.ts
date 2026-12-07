/**
 * The admin gate and the service-role client the three growth routes share.
 *
 * Same shape as /api/admin/promo: the caller's session proves who they are,
 * and the service role does the reading, so an admin sees the same inventory
 * and the same campaign log regardless of RLS. Collected here because the
 * growth routes are the first group of admin routes with more than one file in
 * it, and a copied gate is a gate that gets fixed in one place and not the
 * other.
 *
 * Underscore-prefixed so Next does not route it: anything inside `app/` that
 * is not a `route.ts` or `page.tsx` is private, but the prefix also says it to
 * a reader.
 */
import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { PUBLIC_STATUS_FILTER } from '@/lib/properties'

export const growthAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

export type Gate =
  | { ok: true; userId: string }
  | { ok: false; res: Response }

export async function requireAdmin(): Promise<Gate> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }

  const { data: profile } = await growthAdmin
    .from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') {
    return { ok: false, res: Response.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { ok: true, userId: user.id }
}

/**
 * The five filters that decide whether a student can open a listing, applied
 * to a `properties` query.
 *
 * Every growth surface answers to this. A flyer that drives a campus board to
 * a 404, or a reach board that reports a rented house as an un-promoted gap,
 * costs more than the traffic it was chasing — so promotion uses the public
 * filter, not the admin's wider view of the table.
 */
export function publicListings(select: string) {
  return growthAdmin
    .from('properties')
    .select(select)
    .eq('is_active', true)
    .eq('admin_status', 'active')
    .eq('is_test', false)
    .eq('owner_plan_active', true)
    .is('archived_at', null)
    .or(PUBLIC_STATUS_FILTER)
}
