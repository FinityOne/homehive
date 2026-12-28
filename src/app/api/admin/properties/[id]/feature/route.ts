/**
 * Feature / unfeature a listing, and tell the landlord when we feature it.
 *
 * The admin table used to flip `is_featured` straight from the browser with
 * the caller's own session. That was fine while featuring was decoration; it
 * is not fine now that featuring is what puts a listing on the home page and
 * sends the owner an email. So the write moved here, behind the admin gate,
 * with service role doing the update.
 *
 * Only turning it ON mails anybody. Unfeaturing is silent — nobody wants "your
 * listing is no longer featured" in their inbox, and we rotate the shelf.
 *
 * The email never blocks the toggle: if the send fails the listing is still
 * featured and the response says the mail did not go, rather than rolling back
 * a placement decision because a mailbox bounced.
 */
import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { announceFeatured } from '@/lib/featuredAnnounce'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

async function requireAdmin(): Promise<{ ok: true } | { ok: false; res: Response }> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, res: Response.json({ error: 'Unauthorized' }, { status: 401 }) }

  const { data: profile } = await admin
    .from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin')
    return { ok: false, res: Response.json({ error: 'Forbidden' }, { status: 403 }) }

  return { ok: true }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.res

  const { id } = await params
  const body = await req.json().catch(() => ({})) as { featured?: boolean; resend?: boolean }
  const featured = body.featured === true

  const { data: existing } = await admin
    .from('properties').select('id').eq('id', id).maybeSingle()
  if (!existing) return Response.json({ error: 'Listing not found' }, { status: 404 })

  const { error: updateErr } = await admin
    .from('properties').update({ is_featured: featured }).eq('id', id)

  if (updateErr) {
    console.error('[feature] update failed:', updateErr)
    return Response.json({ error: 'Failed to update listing' }, { status: 500 })
  }

  if (!featured) return Response.json({ ok: true, featured: false, emailed: false })

  const result = await announceFeatured(admin, id, { force: body.resend === true })
  return Response.json({ ok: true, featured: true, ...result })
}
