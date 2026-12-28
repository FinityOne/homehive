/**
 * Take expired Featured Boosts back off the home page.
 *
 * Daily, and early: a slot that ran out overnight should not be on the shelf
 * when students open the site in the morning. The whole offer rests on the
 * window being real — `BOOST_DAYS` is stated in the pitch, in the receipt and
 * on the landlord's own page, and nothing else in the product ends it.
 *
 * Safe to run twice: `featured_expired_at` is the watermark, so a second run
 * the same day finds nothing due. See `expireBoosts` for why it never touches
 * a listing an admin featured editorially.
 */
import { NextRequest } from 'next/server'
import { boostAdmin, expireBoosts } from '@/lib/featuredBoostServer'

export async function GET(req: NextRequest) {
  const params = new URL(req.url).searchParams
  const authHeader = req.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  // Same gate as every other cron here: an unset secret leaves the route open,
  // which is the state production is in today. Worth knowing, and deliberately
  // not changed in this feature — the route only ever *removes* a slot whose
  // window has already closed, so the worst an uninvited call can do is the
  // thing that was going to happen anyway.
  const authorised =
    !cronSecret || authHeader === `Bearer ${cronSecret}` || params.get('secret') === cronSecret
  if (!authorised) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const result = await expireBoosts(boostAdmin())

  if (result.failures.length) {
    console.error('[boost expiry] some rows could not be reaped', result.failures)
  }

  return Response.json({ ok: true, ...result })
}
