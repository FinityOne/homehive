/**
 * The students HomeHive is allowed to email about a listing.
 *
 * ── Why this is a module and not a query ──────────────────────────────────
 *
 * "Everyone in our community" is not a table. A student reaches us by one of
 * four doors, and each door means something different about what we may send
 * them:
 *
 *   • `housing_requests` — they filled in a form that says, in their own
 *     words, what they are looking for and when. This is the strongest
 *     permission on the platform: a listing that matches is the thing they
 *     asked for.
 *   • `leads` — they inquired about a specific place. They were looking, and
 *     recently enough that we have their address.
 *   • `profiles` with role `tenant` — they made an account.
 *   • `site_visits.email` — they gave an address to a capture prompt while
 *     browsing. The weakest of the four and the one most likely to have been
 *     typed to make a box go away, so it is included but ranked last.
 *
 * Collected here rather than inside the one route that needs it today because
 * the next broadcast will need the same union, and a second copy of this is a
 * second place for the opt-out check to be forgotten.
 *
 * ── The rules this enforces, in order ─────────────────────────────────────
 *
 *   1. **Opt-outs win.** Checked against `email_opt_outs` for the category
 *      before an address is ever returned. Everything built on this module is
 *      marketing, so an unsubscribe is the whole reason it is defensible.
 *   2. **One address, one copy.** The same student is in three of these tables
 *      at once. Deduplicated on the lowercased address, keeping the strongest
 *      source so the greeting can use the name they actually gave us.
 *   3. **Nothing undeliverable.** Typo domains are dropped rather than
 *      attempted — see `emailDeliverability.ts` for why one hard bounce on a
 *      list this size matters.
 *   4. **Landlords are not students.** A landlord who also inquired about a
 *      place must not receive the student blast about a competitor's listing,
 *      so anyone who owns a property or holds a plan row is excluded.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { looksUndeliverable, firstNameOf } from '@/lib/emailDeliverability'

/** Which door they came through. Ordered strongest permission first. */
export type AudienceSource = 'housing_request' | 'lead' | 'account' | 'site_capture'

const SOURCE_RANK: Record<AudienceSource, number> = {
  housing_request: 0,
  lead: 1,
  account: 2,
  site_capture: 3,
}

export type AudienceMember = {
  email: string
  firstName: string
  source: AudienceSource
}

export type AudienceResult = {
  members: AudienceMember[]
  /** Counts by source, before dedup — what the admin queue shows. */
  bySource: Record<AudienceSource, number>
  /** Why addresses were dropped, for the preview. */
  skipped: Record<string, number>
}

const EMPTY_BY_SOURCE: Record<AudienceSource, number> = {
  housing_request: 0, lead: 0, account: 0, site_capture: 0,
}

/**
 * Build the student audience for one opt-out category.
 *
 * Takes a service-role client: `site_visits` and `leads` are both unreadable to
 * anon and authenticated by design (see 20261103011000_leads_rls.sql), so there
 * is no session-shaped way to ask this question.
 */
export async function buildCommunityAudience(
  db: SupabaseClient,
  category: string,
): Promise<AudienceResult> {
  const [requests, leads, profiles, visits, optOuts, plans, props] = await Promise.all([
    db.from('housing_requests').select('email, first_name'),
    db.from('leads').select('email, first_name'),
    db.from('profiles').select('id, email, full_name, role'),
    db.from('site_visits').select('email').not('email', 'is', null),
    db.from('email_opt_outs').select('email').eq('category', category),
    db.from('landlord_plans').select('landlord_id'),
    db.from('properties').select('owner_id'),
  ])

  const optedOut = new Set((optOuts.data ?? []).map(o => (o.email ?? '').toLowerCase()))

  // Landlord addresses, so the student blast never lands in a landlord's inbox.
  // Resolved through `profiles` because `landlord_plans` and `properties` both
  // key on the user id, not the address.
  const landlordIds = new Set<string>([
    ...(plans.data ?? []).map(p => p.landlord_id as string),
    ...(props.data ?? []).map(p => p.owner_id as string),
  ].filter(Boolean))
  const landlordEmails = new Set(
    (profiles.data ?? [])
      .filter(p => landlordIds.has(p.id as unknown as string) || p.role === 'landlord')
      .map(p => ((p.email as string | null) ?? '').toLowerCase())
      .filter(Boolean),
  )

  const bySource = { ...EMPTY_BY_SOURCE }
  const skipped: Record<string, number> = {}
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1 }

  // Strongest source wins a tie, so the name on the greeting is the one they
  // typed into the fullest form.
  const byEmail = new Map<string, AudienceMember>()

  const consider = (
    rawEmail: string | null | undefined,
    name: string | null | undefined,
    source: AudienceSource,
  ) => {
    const email = (rawEmail ?? '').trim().toLowerCase()
    if (!email) return
    bySource[source]++
    if (optedOut.has(email)) { skip('unsubscribed'); return }
    if (landlordEmails.has(email)) { skip('landlord, not a student'); return }
    if (looksUndeliverable(email)) { skip('undeliverable address'); return }

    const held = byEmail.get(email)
    if (held && SOURCE_RANK[held.source] <= SOURCE_RANK[source]) { skip('duplicate address'); return }
    if (held) skip('duplicate address')

    byEmail.set(email, { email, firstName: firstNameOf(name ?? null, email), source })
  }

  for (const r of requests.data ?? []) consider(r.email as string, r.first_name as string, 'housing_request')
  for (const l of leads.data ?? []) consider(l.email as string, l.first_name as string, 'lead')
  for (const p of profiles.data ?? []) {
    if (p.role !== 'tenant') continue
    consider(p.email as string, p.full_name as string, 'account')
  }
  for (const v of visits.data ?? []) consider(v.email as string, null, 'site_capture')

  // Strongest permission first, so a capped send reaches the students who
  // actually asked us for housing before the ones who typed into a prompt.
  const members = [...byEmail.values()].sort(
    (a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || a.email.localeCompare(b.email),
  )

  return { members, bySource, skipped }
}
