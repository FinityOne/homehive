/**
 * Every address that should hear about a platform event.
 *
 * `ADMIN_EMAIL` is one mailbox, which was fine when there was one operator.
 * Anything that needs to reach *all* admins resolves the list here instead:
 * the `profiles` rows with `role = 'admin'`, plus the configured address, so a
 * notice still lands if nobody has been promoted yet (and so a missing env var
 * on one deploy cannot silence the list).
 *
 * Note which direction `profiles.role` is trustworthy in. A paying landlord may
 * well be `role = 'admin'` — HomeHive's own operator is both — so the role is a
 * poor way to pick a *landlord* audience. It is the right way to pick an admin
 * one: every address it returns belongs to someone who can already open
 * /admin and read the same facts.
 *
 * Requires a service-role client: `profiles` is not readable in bulk by anyone
 * else, and these routes run server side with no session anyway.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export async function adminRecipients(db: SupabaseClient): Promise<string[]> {
  const configured = process.env.ADMIN_EMAIL?.trim()

  const { data, error } = await db
    .from('profiles').select('email').eq('role', 'admin')

  if (error) {
    // Falling back to the configured mailbox is the whole point of keeping it:
    // a broken query degrades to one recipient, never to none.
    console.error('[adminRecipients] could not read admin profiles:', error)
    return configured ? [configured] : []
  }

  const emails = (data ?? [])
    .map(r => (r as { email: string | null }).email?.trim())
    .filter((e): e is string => !!e)

  if (configured) emails.push(configured)

  // Case-insensitive dedup, keeping the first spelling seen.
  const seen = new Set<string>()
  return emails.filter(e => {
    const key = e.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
