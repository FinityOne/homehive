/**
 * `/g/<code>` — what a printed QR code and a typed short link resolve through.
 *
 * This is the only public surface of the growth feature, and it does one thing:
 * look up a campaign by its short code and redirect to the destination with
 * that campaign's UTM parameters attached. The tags live in the row rather than
 * on the paper, which is what makes a printed artefact correctable — when a
 * flyered house rents out, an admin re-points the campaign and the codes
 * already on walls around Tempe start landing on the browse page instead of a
 * listing nobody can rent.
 *
 * ── Choices that matter here ──────────────────────────────────────────────────
 *
 *  • **Service role, not the caller's session.** The reader is a logged-out
 *    student with a phone camera. `growth_campaigns` is admin-only under RLS,
 *    and it stays that way: resolving one code must not mean being able to list
 *    every campaign we are running.
 *  • **An unknown code goes to the destination it was probably for, not a
 *    404.** Someone is standing in front of a noticeboard having just typed six
 *    characters off a piece of paper. A typo should land them on the browse
 *    page, which is where the flyer was sending them anyway; an error page
 *    loses a renter to a hyphen. The arrival is tagged as a miss so the
 *    dashboard does not count it as the campaign working.
 *  • **307, not 301.** The destination of a code is editable by design, and a
 *    permanent redirect would be cached by phones and proxies for months,
 *    making a re-pointed campaign impossible to actually re-point.
 *  • **Archived still resolves.** The tag is on paper forever. An archived
 *    campaign is one we have stopped *promoting*, not one whose existing
 *    artefacts should break.
 */
import { createClient } from '@supabase/supabase-js'
import { buildTrackedUrl } from '@/lib/growthLinks'
import { getSiteUrl } from '@/lib/siteUrl'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

/** Where a code we cannot resolve goes. Tagged so it is countable, not silent. */
function fallback(site: string, code: string): string {
  const url = new URL(`${site.replace(/\/+$/, '')}/homes`)
  url.searchParams.set('utm_source', 'shortlink')
  url.searchParams.set('utm_medium', 'print')
  url.searchParams.set('utm_campaign', 'shortlink-miss')
  url.searchParams.set('utm_content', code.slice(0, 24))
  return url.toString()
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params
  const site = getSiteUrl()
  const clean = (code ?? '').trim().toLowerCase()

  // Codes are six characters from a fixed alphabet. Anything else never
  // reached a printer, so it is not worth a database round trip.
  if (!/^[a-z0-9]{4,12}$/.test(clean)) {
    return Response.redirect(fallback(site, clean), 307)
  }

  const { data: campaign, error } = await supabaseAdmin
    .from('growth_campaigns')
    .select('path, channel, utm_campaign, utm_content')
    .eq('short_code', clean)
    .maybeSingle<{ path: string; channel: string; utm_campaign: string; utm_content: string | null }>()

  if (error) console.error('[g] lookup failed', clean, error)
  if (!campaign) return Response.redirect(fallback(site, clean), 307)

  let target: string
  try {
    target = buildTrackedUrl({
      siteUrl: site,
      path: campaign.path,
      channel: campaign.channel,
      campaign: campaign.utm_campaign,
      content: campaign.utm_content,
    })
  } catch (e) {
    // A channel that has since been renamed out of `CHANNELS` would throw here.
    // The person is still standing in front of the flyer, so they get the
    // destination without the tags rather than an error.
    console.error('[g] could not build the tracked url', clean, e)
    target = `${site.replace(/\/+$/, '')}${campaign.path}`
  }

  return Response.redirect(target, 307)
}
