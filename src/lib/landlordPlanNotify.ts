/**
 * Tell every admin when a landlord pays for a plan.
 *
 * The notice answers three questions and no more: who paid, what they bought,
 * and what they have listed. The last one is the reason this is worth an email
 * at all — a new Starter subscriber with one unpublished draft needs a hand,
 * and an Unlimited subscriber with nine live houses is the week's news.
 *
 * Nothing here is derived from the plan row: the properties are counted from
 * `properties` at send time and the amount comes from the Stripe object that
 * triggered the send, so a discounted first month reports what was actually
 * charged rather than the list price.
 *
 * Sending is claimed through `landlord_plan_admin_notices` because two paths
 * activate a plan — the webhook and the checkout confirm — and only one of them
 * may mail. Everything is best-effort: a failure here is logged and swallowed,
 * never allowed to fail the payment flow that called it.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { PLANS, isPlanTier, type PlanType } from '@/lib/landlordPlans'
import { isPublicStatus } from '@/lib/listingStatus'
import { adminRecipients } from '@/lib/adminRecipients'
import { notifyAdmin } from '@/lib/notifyAdmin'

export type PlanPaymentNotice = {
  landlordId: string
  /** The tier written to the plan row — may be a legacy type. */
  planType: PlanType | string
  stripeSubscriptionId: string
  /** What Stripe actually charged, in cents. Omitted when the caller cannot say. */
  amountCents?: number | null
  /** Which activation path is sending. Recorded so a lost notice is traceable. */
  source: 'webhook' | 'confirm'
}

type PropertyRow = {
  name: string | null
  slug: string | null
  address: string | null
  listing_status: string | null
  show_when_rented: boolean | null
  admin_status: string | null
  archived_at: string | null
}

/** Landlord-supplied text lands in an HTML email; keep it text. */
function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function money(cents: number): string {
  return (cents / 100).toLocaleString('en-US', {
    style: 'currency', currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })
}

function planLabel(planType: string): string {
  return isPlanTier(planType)
    ? `${PLANS[planType].name} — ${money(PLANS[planType].priceCents)}/mo, up to ${PLANS[planType].propertyLimit === 1 ? '1 property' : `${PLANS[planType].propertyLimit} properties`}`
    : planType // a legacy plan nobody can buy any more; name it plainly
}

/** One line per property: its name, where it is, and whether students can see it. */
function describeProperties(rows: PropertyRow[]): string {
  if (rows.length === 0) {
    return '<em style="color:#9a9a9a;">No properties on the account yet — nothing to publish.</em>'
  }
  return rows.map(p => {
    const live = p.archived_at === null
      && p.admin_status === 'active'
      && isPublicStatus({
        listing_status: (p.listing_status ?? 'inactive') as 'active' | 'rented' | 'inactive',
        show_when_rented: p.show_when_rented ?? false,
      })
    const state = p.archived_at
      ? 'archived'
      : live ? 'live' : (p.listing_status ?? 'inactive')
    const color = live ? '#065f46' : '#8a6d3b'
    return `<div style="padding:4px 0;">
      <span style="font-weight:600;">${esc(p.name ?? p.slug ?? 'Untitled property')}</span>
      <span style="color:${color};font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.4px;"> · ${state}</span>
      ${p.address ? `<div style="color:#6b6b6b;font-size:12px;">${esc(p.address)}</div>` : ''}
    </div>`
  }).join('')
}

export async function notifyAdminsOfPlanPayment(
  db: SupabaseClient,
  notice: PlanPaymentNotice,
): Promise<void> {
  const { landlordId, planType, stripeSubscriptionId, amountCents, source } = notice
  try {
    // The claim. A unique index on (subscription, plan) means the loser of a
    // race gets a conflict here and returns without mailing.
    const { data: claim, error: claimErr } = await db
      .from('landlord_plan_admin_notices')
      .insert({
        landlord_id: landlordId,
        stripe_subscription_id: stripeSubscriptionId,
        plan_type: planType,
        source,
      })
      .select('id')
      .maybeSingle()

    if (claimErr || !claim) {
      // 23505 is the expected outcome whenever the other path got there first.
      if (claimErr && claimErr.code !== '23505') {
        console.error('[planNotice] could not claim the send:', claimErr)
      }
      return
    }

    const [{ data: profile }, { data: props }, recipients] = await Promise.all([
      db.from('profiles').select('full_name, email').eq('id', landlordId).maybeSingle(),
      db.from('properties')
        .select('name, slug, address, listing_status, show_when_rented, admin_status, archived_at')
        .eq('owner_id', landlordId)
        .order('created_at', { ascending: true }),
      adminRecipients(db),
    ])

    const rows = (props ?? []) as PropertyRow[]
    const liveCount = rows.filter(p =>
      p.archived_at === null
      && p.admin_status === 'active'
      && isPublicStatus({
        listing_status: (p.listing_status ?? 'inactive') as 'active' | 'rented' | 'inactive',
        show_when_rented: p.show_when_rented ?? false,
      })
    ).length

    const who = (profile as { full_name?: string | null; email?: string | null } | null)
    // The subject line is plain text; the body is HTML. Escaping only the one
    // that needs it keeps an ampersand in a name out of the subject.
    const rawName = who?.full_name?.trim() || who?.email || 'A landlord'
    const name = esc(rawName)
    const planName = isPlanTier(planType) ? PLANS[planType].name : String(planType)

    await notifyAdmin({
      to: recipients,
      event: 'Plan Payment',
      subject: `${rawName} subscribed — ${planName}`,
      headline: `${name} completed payment for the ${esc(planName)} plan.`,
      accent: '#065f46',
      rows: [
        { label: 'Landlord', value: esc(who?.full_name?.trim() || '—') },
        { label: 'Email', value: esc(who?.email ?? '—') },
        { label: 'Plan', value: planLabel(String(planType)) },
        // Only ever the real charge — no list price dressed up as one.
        ...(typeof amountCents === 'number'
          ? [{ label: 'Charged', value: money(amountCents) }]
          : []),
        { label: 'Properties', value: `${rows.length} on the account · ${liveCount} live` },
        { label: 'Listed', value: describeProperties(rows) },
      ],
      ctaLabel: 'Open this landlord',
      ctaPath: `/admin/users/${landlordId}`,
    })

    await db.from('landlord_plan_admin_notices')
      .update({
        sent_at: new Date().toISOString(),
        recipients,
        property_count: rows.length,
      })
      .eq('id', (claim as { id: string }).id)
  } catch (e) {
    console.error('[planNotice] failed for', landlordId, e)
  }
}
