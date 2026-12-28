/**
 * Finding and provisioning accounts by email address, from the server.
 *
 * Two callers, one shared piece of care:
 *
 *   • /api/auth/send-code looks an address up so that a login code can never
 *     mint an account from a typo, and can only ever be mailed to the address
 *     the account actually stores.
 *   • /api/listing-drafts provisions an account for the address somebody typed
 *     into the public listing form, so their listing can go live in the same
 *     request rather than waiting behind a signup. They finish the account
 *     with a 6-digit code on the very next screen.
 *
 * ── WHY PROVISIONING BEFORE VERIFICATION IS SAFE ────────────────────────────
 * The account created here is passwordless and unconfirmed. It cannot be
 * signed into without a code delivered to the address itself, so creating it
 * grants nobody anything — it exists only so the listing has an owner from the
 * first second. The same call, with the same arguments, is what the signup
 * form makes; the only difference is who triggers it.
 *
 * Every function needs the service-role key and returns null without it,
 * rather than falling back to the anon key: an anon client cannot read or
 * create auth users, and a silent "no account exists" from a keyless lookup is
 * how a login code gets mailed to a stranger.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type AuthAccount = { id: string; email: string }

function serviceKey(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || null
}

/** A service-role client, or null when the key is not configured. */
export function adminClient(): SupabaseClient | null {
  const key = serviceKey()
  if (!key) return null
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/**
 * The account for `email`, or null when there is none.
 *
 * Uses the admin users endpoint's `filter` directly: `listUsers` in supabase-js
 * only paginates, and this has to be an exact-match answer per request. The
 * filter is a substring search, so the result is re-checked for equality —
 * `may@asu.edu` must not match `amay@asu.edu`.
 */
export async function findAuthAccount(email: string): Promise<AuthAccount | null> {
  const key = serviceKey()
  if (!key) return null

  const wanted = email.trim().toLowerCase()
  const url =
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users` +
    `?filter=${encodeURIComponent(wanted)}&per_page=20`

  try {
    const res = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
    if (!res.ok) {
      console.error('[auth-accounts] admin user lookup failed', res.status)
      return null
    }
    const body = (await res.json()) as { users?: { id?: string; email?: string }[] }
    const match = (body.users || []).find(u => (u.email || '').toLowerCase() === wanted)
    return match?.id && match.email ? { id: match.id, email: match.email } : null
  } catch (err) {
    console.error('[auth-accounts] admin user lookup threw', err)
    return null
  }
}

export type EnsureAccountOpts = {
  email: string
  /** Goes on `profiles.full_name`. Whatever name they gave the form. */
  fullName: string
  phone?: string | null
  role?: 'tenant' | 'landlord'
}

export type EnsuredAccount = AuthAccount & {
  /** False when the address already had an account — someone coming back. */
  created: boolean
}

/**
 * The account for `email`, creating a passwordless unconfirmed one if needed.
 *
 * Returns null when no account could be had, which the caller must treat as
 * "carry on without one" rather than as a failure to report: on the listing
 * path the draft is already saved, and the claim link is still a way through.
 */
export async function ensureAccountForEmail(
  opts: EnsureAccountOpts,
): Promise<EnsuredAccount | null> {
  const email = opts.email.trim().toLowerCase()
  const db = adminClient()
  if (!db) {
    console.error('[auth-accounts] SUPABASE_SERVICE_ROLE_KEY is not set — cannot provision')
    return null
  }

  const existing = await findAuthAccount(email)
  if (existing) return { ...existing, created: false }

  const role = opts.role ?? 'landlord'
  const { data, error } = await db.auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: {
      full_name: opts.fullName,
      role,
      ...(opts.phone ? { phone: opts.phone } : {}),
    },
  })

  if (error || !data?.user) {
    // A duplicate here means the lookup raced another request for the same
    // address, which the listing form does produce (a double-tapped submit).
    // Read it back rather than reporting a failure.
    const msg = (error?.message || '').toLowerCase()
    if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
      const raced = await findAuthAccount(email)
      if (raced) return { ...raced, created: false }
    }
    console.error('[auth-accounts] createUser failed', { status: error?.status, message: error?.message })
    return null
  }

  // `handle_new_user` provisions the profile from the metadata above. This is
  // belt-and-braces for a database where that trigger is missing: an owner
  // with no profiles row owns a listing whose landlord nothing can resolve.
  // `ignoreDuplicates` so it can never overwrite what the trigger wrote.
  const { error: profileErr } = await db
    .from('profiles')
    .upsert(
      {
        id: data.user.id,
        role,
        full_name: opts.fullName,
        ...(opts.phone ? { phone: opts.phone } : {}),
      },
      { onConflict: 'id', ignoreDuplicates: true },
    )
  if (profileErr) console.error('[auth-accounts] profile backstop failed', profileErr)

  return { id: data.user.id, email: data.user.email ?? email, created: true }
}
