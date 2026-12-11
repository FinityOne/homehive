import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/** Route prefixes that require a signed-in user, and the roles allowed on them. */
const GUARDED: { prefix: string; roles?: string[] }[] = [
  { prefix: '/admin',        roles: ['admin'] },
  { prefix: '/landlord',     roles: ['landlord', 'admin'] },
  { prefix: '/dashboard' },
  { prefix: '/profile' },
  { prefix: '/applications' },
]

/**
 * Does this request carry a Supabase session at all?
 *
 * Supabase stores the session as `sb-<project-ref>-auth-token`, chunked across
 * `.0`, `.1`, … when it is large. A visitor who has never signed in sends none
 * of them — and that is most of the traffic on a public listings site.
 *
 * This matters because the proxy runs ahead of *every* page, prerendered ones
 * included, and `auth.getUser()` is a network round trip to the Supabase auth
 * server. Paying for it on an anonymous request bought nothing: there is no
 * token to refresh and no user to find, but every visitor waited for the answer
 * before Next was allowed to start serving the page. Next's own guidance is
 * that the proxy is "not intended for slow data fetching".
 */
function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some(c => c.name.startsWith('sb-') && c.name.includes('auth-token'))
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // One response, created once and mutated. The previous version rebuilt it
  // inside every cookie `set` call, which threw away the cookies written by the
  // earlier calls — and Supabase writes the session as several chunked cookies.
  // Only the last chunk survived, so the very refresh that was meant to keep the
  // user signed in left a truncated cookie behind and signed them out instead.
  const response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            // Update the request too, so anything later in this same pass reads
            // the refreshed token rather than the expired one it arrived with.
            request.cookies.set(name, value)
            response.cookies.set(name, value, options)
          }
        },
      },
    }
  )

  const guard = GUARDED.find(g => pathname === g.prefix || pathname.startsWith(`${g.prefix}/`))

  // Nothing to refresh and nobody to identify. A guarded route still has its
  // answer — no session means not signed in — and it needs no round trip to
  // reach it. Public routes are served with the proxy adding nothing at all.
  if (!hasSessionCookie(request)) {
    if (!guard) return response
    const login = new URL('/login', request.url)
    login.searchParams.set('next', pathname + request.nextUrl.search)
    return NextResponse.redirect(login)
  }

  // From here there *is* a session cookie. This is still the only place an
  // expired access token gets exchanged for a fresh one when the user returns
  // to a cold tab, so it must keep happening on public routes too — skipping it
  // there is what used to make a returning visitor land on the site logged out.
  const { data: { user } } = await supabase.auth.getUser()

  if (!guard) return response

  if (!user) {
    const login = new URL('/login', request.url)
    login.searchParams.set('next', pathname + request.nextUrl.search)
    return redirectKeepingCookies(login, response)
  }

  if (guard.roles) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    const role = profile?.role || 'tenant'
    if (!guard.roles.includes(role)) {
      return redirectKeepingCookies(new URL('/dashboard', request.url), response)
    }
  }

  return response
}

/**
 * Redirect without dropping a refreshed session. A bare NextResponse.redirect
 * carries none of the Set-Cookie headers we just wrote, so the browser would
 * keep replaying the stale token and bounce through /login again next time.
 */
function redirectKeepingCookies(url: URL, carrying: NextResponse) {
  const redirect = NextResponse.redirect(url)
  for (const cookie of carrying.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

export const config = {
  // Every page the user can land on, so a returning visitor's expired access
  // token is refreshed wherever they re-enter the site — not just on the five
  // guarded prefixes the old matcher listed.
  //
  // Excluded: static assets, /api (route handlers hold their own Supabase client
  // and would otherwise fire a second, concurrent refresh of the same rotating
  // token alongside the page request) and /auth (the sign-in callback is mid-way
  // through establishing the session and must not be inspected here).
  matcher: [
    '/((?!api/|auth/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|woff2?|ttf|map)$).*)',
  ],
}
