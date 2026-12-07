// Same-origin photo fetch, so the poster canvas can be exported.
//
// Drawing a cross-origin image onto a <canvas> taints it, and a tainted canvas
// throws SecurityError on `toBlob`/`toDataURL` — which is the one thing this
// whole feature does. `crossOrigin="anonymous"` would work only while every
// photo host keeps serving a permissive CORS header, and listing photos come
// from two different hosts (Supabase storage and Unsplash) with nothing in
// this repo guaranteeing either. Proxying makes every photo first-party, so
// the export cannot break because someone else changed a header.
//
// The host allowlist is the point: an open fetch proxy behind an admin cookie
// is still an open fetch proxy — it would let a crafted URL make the server
// fetch anything it can reach, including internal addresses. Only the hosts
// the image pipeline actually writes are permitted, and only https. That list
// lives in src/lib/promoPoster.ts, where `verify:promo` can assert it covers
// the hosts real listings use — photos are split across Supabase storage and
// a Cloudflare R2 bucket, and a host missing from it fails silently as a
// "no photo" card rather than as an error.

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { isAllowedPhotoUrl, photoHostAllowlist } from '@/lib/promoPoster'
import type { NextRequest } from 'next/server'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']

export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { data: profile } = await admin
    .from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

  const raw = req.nextUrl.searchParams.get('url')
  if (!raw) return new Response('Missing url', { status: 400 })

  const allowlist = photoHostAllowlist({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    extraHosts: process.env.PROMO_PHOTO_HOSTS,
  })
  if (!isAllowedPhotoUrl(raw, allowlist))
    return new Response('Host not allowed', { status: 400 })

  // `redirect: 'error'` closes the hole the allowlist would otherwise leave
  // open: checking the host of the URL we were handed means nothing if the
  // fetch then follows a 302 from that host to somewhere else, which is the
  // standard way past an allowlisted server-side fetcher. Both hosts listing
  // photos live on serve them directly (verified: 200, no redirects), so
  // refusing redirects outright costs nothing real.
  //
  // `raw` rather than a re-serialized URL on purpose: the string validated
  // above is the exact string fetched, so no parser disagreement can open a
  // gap between the two.
  let upstream: Response
  try {
    upstream = await fetch(raw, { cache: 'no-store', redirect: 'error' })
  } catch {
    return new Response('Upstream error', { status: 502 })
  }
  if (!upstream.ok || !upstream.body)
    return new Response('Upstream error', { status: 502 })

  const type = upstream.headers.get('content-type') ?? ''
  if (!IMAGE_TYPES.some(t => type.startsWith(t)))
    return new Response('Not an image', { status: 415 })

  return new Response(upstream.body, {
    headers: {
      'Content-Type': type,
      // Private: these are the same photos the public site serves, but this
      // response passed through an admin session and should not sit in a
      // shared cache keyed only by URL.
      'Cache-Control': 'private, max-age=300',
    },
  })
}
