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
// fetch anything it can reach, including internal addresses. Only the two
// hosts the image pipeline actually writes are permitted, and only https.

import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import type { NextRequest } from 'next/server'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

/** Hosts listing photos are actually served from — see next.config.ts. */
function allowedHost(host: string): boolean {
  if (host === 'images.unsplash.com') return true
  // Any Supabase storage host for this project (and only this project).
  try {
    const own = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host
    return host === own
  } catch {
    return false
  }
}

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

  let target: URL
  try {
    target = new URL(raw)
  } catch {
    return new Response('Bad url', { status: 400 })
  }
  if (target.protocol !== 'https:' || !allowedHost(target.host))
    return new Response('Host not allowed', { status: 400 })

  const upstream = await fetch(target.toString(), { cache: 'no-store' })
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
