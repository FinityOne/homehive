import { getSiteUrl } from '@/lib/siteUrl'
import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { loadPlanState } from '@/lib/landlordPlanServer'
import { sendUpgradeApprovedEmail } from '@/lib/landlordAccessEmails'
import { getPlatformStats } from '@/lib/platformStats'
import { Resend } from 'resend'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)
const resend = new Resend(process.env.RESEND_API_KEY!)

// ── POST — Switch on a landlord account, immediately ─────────────────────────
//
// This used to open a review queue: a student with a room to fill asked, an
// admin read it by hand, and somewhere between a few hours and a few days
// later an email said yes. Almost every one of them was a yes, which means the
// queue was not a filter — it was a delay sitting exactly where intent is
// highest, between "I have a place" and typing it in.
//
// So there is no queue, and there is no longer a record of the asking either.
// It wrote an `upgrade_requests` row for a while after the queue went; that
// table has been dropped, because `profiles.role` already answers the only
// question anybody asked of it — who is a landlord — and a second table
// saying the same thing is a second thing to keep right.
//
// What is left is one role write and two emails.
//
// Three things this must get right:
//   • **Idempotent.** A double-tap, a retried fetch or an already-landlord
//     caller all answer yes without a second role write and without a second
//     welcome email. This is the kind of button people press twice. The role
//     itself is now what makes that true, which is why it is read first.
//   • **It never demotes.** An admin calling this stays an admin — `role` only
//     moves when it is not already `landlord` or `admin`, since admins manage
//     landlord accounts and are not themselves customers of the plan.
//   • **The role is the thing that matters.** The emails are best-effort and
//     wrapped; a mail outage must not cost somebody their landlord account.
export async function POST() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role, full_name')
    .eq('id', user.id)
    .single()

  // Already one. Say yes and stop — no repeat email, nothing written twice.
  if (profile?.role === 'landlord' || profile?.role === 'admin') {
    return Response.json({ ok: true, status: 'approved', fresh: false })
  }

  // The role. This is the whole feature, and the only part of this handler
  // allowed to fail the request.
  const { error: roleErr } = await supabaseAdmin
    .from('profiles')
    .update({ role: 'landlord' })
    .eq('id', user.id)

  if (roleErr) {
    return Response.json(
      { error: 'Could not switch on landlord access', detail: roleErr.message },
      { status: 500 },
    )
  }

  const fullName = profile?.full_name || user.user_metadata?.full_name || user.email || ''
  const firstName = (fullName || '').trim().split(' ')[0] || 'there'

  // Best-effort from here down.
  try {
    const [planState, stats] = await Promise.all([
      loadPlanState(supabaseAdmin, user.id),
      getPlatformStats(supabaseAdmin),
    ])
    await sendUpgradeApprovedEmail({
      to: user.email!,
      firstName,
      hasPlan: planState.hasAccess,
      stats,
    })
  } catch (_) {}

  // Admins are told after the fact rather than asked beforehand. Still worth
  // sending: a new landlord is the signal worth watching, and somebody who
  // switches this on and never lists is somebody worth emailing. With the
  // request table gone this email is the only trace of the moment, which is
  // the right amount of trace for something `profiles.role` already records.
  const adminEmail = process.env.ADMIN_EMAIL
  const siteUrl = getSiteUrl()

  if (adminEmail) {
    try {
      const when = new Date().toLocaleString('en-US', {
        timeZone: 'America/Phoenix', month: 'short', day: 'numeric',
        year: 'numeric', hour: 'numeric', minute: '2-digit',
      })
      await resend.emails.send({
        from: 'HomeHive <hello@homehive.live>',
        to: adminEmail,
        subject: `New landlord account: ${fullName}`,
        html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background:#f8f9fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<div style="max-width:480px;margin:0 auto;padding:32px 16px;">
  <div style="background:#1a1a1a;border-radius:12px 12px 0 0;padding:18px 24px;">
    <span style="font-size:18px;font-weight:700;color:#fff;">Home<em style="color:#FFC627;font-style:italic;">Hive</em></span>
  </div>
  <div style="background:#fff;border:1px solid #e8e4db;border-top:none;border-radius:0 0 12px 12px;padding:28px 24px;">
    <div style="display:inline-block;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:4px 12px;font-size:11px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:16px;">Landlord account switched on</div>
    <p style="margin:0 0 20px;font-size:15px;font-weight:600;color:#1a1a1a;">Someone just turned on landlord access. Nothing to action — it is already live.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px;">
      <tr><td style="padding:8px 0;color:#6b6b6b;border-bottom:1px solid #f5f4f0;width:100px;">Name</td><td style="padding:8px 0;color:#1a1a1a;font-weight:500;border-bottom:1px solid #f5f4f0;">${fullName}</td></tr>
      <tr><td style="padding:8px 0;color:#6b6b6b;border-bottom:1px solid #f5f4f0;">Email</td><td style="padding:8px 0;color:#1a1a1a;font-weight:500;border-bottom:1px solid #f5f4f0;">${user.email}</td></tr>
      <tr><td style="padding:8px 0;color:#6b6b6b;">When</td><td style="padding:8px 0;color:#1a1a1a;">${when} MST</td></tr>
    </table>
    <div style="margin-top:24px;">
      <a href="${siteUrl}/admin/users/landlords" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;">See all landlords →</a>
    </div>
  </div>
</div>
</body>
</html>`,
      })
    } catch (_) {}
  }

  return Response.json({ ok: true, status: 'approved', fresh: true })
}
