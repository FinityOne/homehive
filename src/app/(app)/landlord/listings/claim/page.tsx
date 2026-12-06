'use client'

import { useEffect, useRef, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { PLANS, isPlanTier } from '@/lib/landlordPlans'

/**
 * Where a brand-new account lands after writing a listing while logged out.
 *
 * The signup flow sends them here as its `next=`, with the draft token in the
 * query. The page's only job is to turn that draft into a listing they own and
 * get out of the way — so it shows one line of reassurance, claims, and
 * forwards:
 *
 *   no plan yet → /landlord/subscribe, with the tier they picked preselected.
 *                 The listing exists by then, which changes the ask from "buy
 *                 something" to "publish what you already wrote".
 *   paying      → straight to the listing, which is already live.
 *
 * Claiming is idempotent server-side (the token is the key, `status` is the
 * latch), which matters because this page is reached by a redirect a browser
 * may replay. The ref guard below stops React's development double-effect from
 * firing two requests, but it is not what makes it safe — the route is.
 */

function ClaimInner() {
  const router = useRouter()
  const params = useSearchParams()
  const token = params.get('draft')
  const planParam = params.get('plan')

  const [error, setError] = useState<string | null>(null)
  const [needsPlan, setNeedsPlan] = useState(false)
  const started = useRef(false)

  useEffect(() => { document.title = 'Publishing your listing — HomeHive' }, [])

  useEffect(() => {
    if (!token) { router.replace('/landlord/listings'); return }
    if (started.current) return
    started.current = true

    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/listing-drafts/${encodeURIComponent(token)}/claim`, {
          method: 'POST',
        })
        const data = await res.json().catch(() => ({}))
        if (cancelled) return

        if (!res.ok) {
          // A plan ceiling is not an error to read, it is a place to go. Every
          // other failure stays on this page with its own words.
          if (res.status === 402) {
            const tier = isPlanTier(data.suggestedPlan) ? data.suggestedPlan : planParam
            router.replace(`/landlord/subscribe${tier ? `?plan=${tier}` : ''}`)
            return
          }
          setError(data.error || 'We could not publish that draft.')
          return
        }

        // The listing exists. Where they go now depends on whether anyone can
        // see it: sending a landlord without a plan to their own listing page
        // would show them a finished listing and never mention that students
        // cannot find it.
        if (data.canPublish) {
          router.replace(`/landlord/listings/${data.slug}?claimed=1`)
        } else {
          setNeedsPlan(true)
          const tier = isPlanTier(data.intendedPlan) ? data.intendedPlan
            : isPlanTier(planParam) ? planParam : null
          router.replace(`/landlord/subscribe${tier ? `?plan=${tier}` : ''}`)
        }
      } catch {
        if (!cancelled) setError('We could not reach the server. Try reloading this page.')
      }
    })()

    return () => { cancelled = true }
  }, [token, planParam, router])

  const planName = isPlanTier(planParam) ? PLANS[planParam].name : null

  return (
    <div style={{
      maxWidth: 480, margin: '0 auto', padding: '96px 24px',
      textAlign: 'center', fontFamily: "'DM Sans', sans-serif",
    }}>
      {error ? (
        <>
          <div style={{ fontSize: 40, marginBottom: 14 }}>🗂️</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: '#1a1a1a', margin: 0 }}>
            We could not publish that draft
          </h1>
          <p style={{ fontSize: 14, color: '#6b6b6b', lineHeight: 1.65, margin: '10px 0 24px' }}>
            {error} Nothing was lost — you can build the listing in the portal, or email{' '}
            <a href="mailto:hello@homehive.live" style={{ color: '#8C1D40' }}>hello@homehive.live</a>{' '}
            with this link and we will move it over for you.
          </p>
          <Link href="/landlord/listings/new" style={{
            display: 'inline-block', background: '#1a1a1a', color: '#fff',
            padding: '11px 24px', borderRadius: 8, fontSize: 14, fontWeight: 700, textDecoration: 'none',
          }}>
            Build it in the portal →
          </Link>
        </>
      ) : needsPlan ? (
        <>
          <div style={{ fontSize: 40, marginBottom: 14 }}>✅</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: '#1a1a1a', margin: 0 }}>
            Your listing is saved to your account
          </h1>
          <p style={{ fontSize: 14, color: '#6b6b6b', lineHeight: 1.65, margin: '10px 0 0' }}>
            One step left — starting {planName ? `${planName} ` : 'a plan '}puts it in front of students.
            Taking you there now…
          </p>
        </>
      ) : (
        <>
          <div style={{ fontSize: 40, marginBottom: 14 }}>🏠</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: '#1a1a1a', margin: 0 }}>
            Moving your draft over
          </h1>
          <p style={{ fontSize: 14, color: '#6b6b6b', lineHeight: 1.65, margin: '10px 0 0' }}>
            One moment — we are attaching the listing you wrote to your new account.
          </p>
        </>
      )}
    </div>
  )
}

export default function ClaimDraftPage() {
  return (
    <Suspense fallback={null}>
      <ClaimInner />
    </Suspense>
  )
}
