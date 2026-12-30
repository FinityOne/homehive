'use client'

/**
 * `/dashboard/messages` — the member portal's inbox.
 *
 * The renter's end of the same conversations the landlord reads at
 * `/landlord/messages`, through the same `Inbox` component and the same API.
 *
 * It is the reason the listing page can offer a one-box "message the landlord"
 * with no account: the first message is keyed on an email address, and signing
 * in with that address is what attaches the thread to an account and brings the
 * reply here. `claimConversations` does the attaching, on every read rather
 * than only at signup, so somebody who messaged in March and signed in in
 * August still finds the conversation waiting.
 *
 * Roommate conversations are not here. They live on the roommate page, where
 * the match, the request and the thread are one flow — a student reading a
 * reply from a prospective housemate wants their profile next to it, and a
 * student reading a reply from a landlord wants the listing.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { getCurrentUser } from '@/lib/supabase'
import Inbox from '@/components/messages/Inbox'
import { TenantStyles, PageHead } from '@/components/tenant/TenantFrame'

export default function MemberMessagesPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)

  useEffect(() => { document.title = 'Messages — Member Portal | HomeHive' }, [])

  useEffect(() => {
    let cancelled = false
    getCurrentUser().then(user => {
      if (cancelled) return
      if (!user) { router.push('/login?next=/dashboard/messages'); return }
      setReady(true)
    })
    return () => { cancelled = true }
  }, [router])

  if (!ready) return null

  return (
    <>
      <TenantStyles />
      <div className="tp-wrap">
        <PageHead
          title="Messages"
          lede="Your conversations with landlords about places you asked about."
        />

        <Inbox flavor="member" />

        <p style={{ marginTop: 14, fontSize: 13, color: '#8E7B79', lineHeight: 1.6 }}>
          Looking for a roommate conversation? Those live on{' '}
          <Link href="/dashboard/roommates?tab=messages" style={{ color: '#8C1D40', fontWeight: 600 }}>
            your roommate matches
          </Link>.
        </p>
      </div>
    </>
  )
}
