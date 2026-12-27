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
// So there is no queue. Asking *is* the approval. The row is still written,
// because the log of who switched this on and when is worth keeping, but it is
// written `approved` and the role moves in the same request. Building the
// listing that follows is free; nothing here takes a card.
//
// Three things this must get right:
//   • **Idempotent.** A double-tap, a retried fetch or an already-landlord
//     caller all answer `approved` without writing a second row or sending a
//     second email. This is the kind of button people press twice.
//   • **It never demotes.** An admin calling this stays an admin — `role` only
//     moves when it is not already `landlord` or `admin`, since admins manage
//     landlord accounts and are not themselves customers of the plan.
//   • **The role is the thing that matters.** The email and the admin ping are
//     best-effort and wrapped; a mail outage must not cost somebody their
//     landlord account.
export async function POST(req: Request) {
  // Optional and no longer asked for in the UI — kept because a stored first
  // message is useful context and costs nothing to accept.
  const body = await req.json().catch(() => ({} as { message?: string }))
  const message = typeof body?.message === 'string' ? body.message.trim() : ''

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role, full_name')
    .eq('id', user.id)
    .single()

  const fullName = profile?.full_name || user.user_metadata?.full_name || user.email || ''
  const alreadyLandlord = profile?.role === 'landlord' || profile?.role === 'admin'

  // An existing approved row means they have been here before. Answer yes and
  // stop: no duplicate row, no duplicate welcome email.
  const { data: existing } = await supabaseAdmin
    .from('upgrade_requests')
    .select('id, status')
    .eq('user_id', user.id)
    .eq('status', 'approved')
    .limit(1)
    .maybeSingle()

  if (existing && alreadyLandlord) {
    return Response.json({ ok: true, id: existing.id, status: 'approved', fresh: false })
  }

  const now = new Date().toISOString()

  // Log it as settled. Any older pending or rejected row from the days of the
  // review queue is left alone — this new approved row is the current truth,
  // and every reader takes the newest row first.
  const { data: request, error } = await supabaseAdmin
    .from('upgrade_requests')
    .insert({
      user_id: user.id,
      email: user.email,
      full_name: fullName,
      message: message || null,
      status: 'approved',
      admin_note: null,
      reviewed_at: now,
    })
    .select('id')
    .single()

  if (error) {
    return Response.json(
      { error: 'Could not switch on landlord access', detail: error.message },
      { status: 500 },
    )
  }

  // The role. Everything the portal unlocks hangs off this one write, so it is
  // the only part of this handler allowed to fail the request.
  if (!alreadyLandlord) {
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
  }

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
  // switches this on and never lists is somebody worth emailing.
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
    ${message ? `<div style="margin-top:16px;background:#faf9f6;border:1px solid #e8e4db;border-radius:8px;padding:12px 16px;font-size:14px;color:#3a3a3a;line-height:1.6;"><div style="font-size:11px;font-weight:700;color:#9b9b9b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">They said</div>${message}</div>` : ''}
    <div style="margin-top:24px;">
      <a href="${siteUrl}/admin/upgrade-requests" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;">See the log →</a>
    </div>
  </div>
</div>
</body>
</html>`,
      })
    } catch (_) {}
  }

  return Response.json({ ok: true, id: request.id, status: 'approved', fresh: true })
}

// ── GET — Admin reads the log ─────────────────────────────────────────────────
//
// Every row carries a requester's name and email, read over a service-role
// client that ignores RLS, so this stays admin-only even though there is
// nothing left to decide.
export async function GET() {
  const gate = await createSupabaseServerClient()
  const { data: { user } } = await gate.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: me } = await supabaseAdmin
    .from('profiles').select('role').eq('id', user.id).single()
  if (me?.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { data, error } = await supabaseAdmin
    .from('upgrade_requests')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) return Response.json({ error: 'Failed to fetch' }, { status: 500 })
  return Response.json(data ?? [])
}
