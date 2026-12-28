// Server-only email logging helper — only import from API routes
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export type EmailType =
  | 'lead_welcome'
  | 'prescreen_reminder'
  | 'lead_qualified_landlord'
  | 'new_lead_landlord'
  // The same notification with the student's details masked: what a landlord
  // with no plan gets. A separate type because the two are not interchangeable
  // in a history — one of them told them who inquired and one deliberately
  // did not. See src/lib/leadInterestEmails.ts.
  | 'new_lead_landlord_locked'
  | 'admin_new_lead'
  | 'listing_submitted'
  | 'listing_approved'
  | 'listing_awaiting_plan'
  | 'listing_rejected'
  | 'admin_new_signup'
  | 'admin_claim_notify'
  | 'admin_daily_digest'
  | 'tour_invitation'
  | 'tour_confirmation_tenant'
  | 'tour_confirmation_landlord'
  | 'tour_reminder'
  | 'tour_cancellation_tenant'
  | 'tour_cancellation_landlord'
  | 'prescreen_done_followup'
  | 'reservation_sent'
  // The automatic two-day follow-ups (FIN-17). Non-transactional, so both are
  // suppressed by the `lead_followup` opt-out category.
  | 'lead_followup_prescreen'
  | 'lead_followup_tour'
  // Renewals. All three are transactional: two are caused by somebody acting,
  // and the window nudge is about a term the landlord signed themselves.
  | 'renewal_offer_tenant'
  | 'renewal_response_landlord'
  | 'renewal_window_landlord'
  // Lease amendments. All transactional: each is caused by somebody acting on a
  // contract they are a party to, and a tenant cannot opt out of being sent the
  // document they are being asked to sign.
  | 'amendment_request_tenant'
  | 'amendment_reminder_tenant'
  | 'amendment_signed_tenant'
  | 'amendment_signed_landlord'
  | 'amendment_declined_landlord'
  // Maintenance. Transactional: it is a factual close-out of work done to the
  // home this person lives in, caused by the landlord finishing a job they had
  // already shared with them. Not suppressed by `email_opt_outs`, which covers
  // marketing.
  | 'maintenance_completed_tenant'
  // The public listing form (/list-your-place), which publishes on submit.
  // Transactional both ways: somebody anonymous just posted a place.
  //   `listing_published` is the normal one — it carries the live listing's
  //      link and tells them the code finishes their account.
  //   `listing_draft_saved` is the fallback, for a submission that could not
  //      be published; it is the one place that says, in a subject line, that
  //      the listing is not live yet, and the only copy of the claim token.
  | 'listing_published'
  | 'listing_draft_saved'
  // Featured Boost. `listing_spotlight` is the student-facing blast, logged
  // once per send rather than once per recipient — the row records the
  // broadcast, and `featured_boosts.email_recipients` holds how many it
  // actually reached. Non-transactional, so it is suppressed by the
  // `listing_spotlight` opt-out category.
  | 'listing_spotlight'
  // The receipt for a boost. Transactional: it is the only statement of what
  // somebody just paid for, and nobody may opt out of being told that.
  | 'featured_boost_receipt'
  // The offer that sells a boost to a landlord who listed recently.
  // Non-transactional, suppressed by `featured_boost_offer`.
  | 'featured_boost_offer'
  // An admin featured this listing — it is now on the home page. About the
  // reader's own property and caused by somebody acting on it, so it is sent
  // on the toggle; the one-off backfill announcement still checks
  // `email_opt_outs` before quietly mailing a whole audience at once.
  | 'listing_featured'

/**
 * Record an email we sent.
 *
 * `leadId` is empty for everything that is not about a specific lead — admin
 * digests, signup notices, listing approvals. `email_logs.lead_id` is a uuid,
 * and Postgres rejects `''` for a uuid outright, so every one of those callers
 * was failing its insert with `22P02 invalid input syntax for type uuid` and
 * logging nothing. The error was caught and printed, so sends kept working and
 * the log quietly stayed empty for all non-lead mail.
 *
 * Normalising here rather than at seven call sites: "no lead" is a property of
 * the data, not something each caller should have to spell as null correctly.
 */
export async function logEmail(
  leadId: string | null | undefined,
  type: EmailType,
  subject: string,
  recipient: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const { error } = await supabase.from('email_logs').insert([{
    lead_id: leadId?.trim() ? leadId.trim() : null,
    type,
    subject,
    recipient,
    metadata: metadata || {},
  }])
  if (error) console.error('Email log error:', error)
}
