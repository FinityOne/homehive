'use client'

/**
 * `/landlord/messages` — the landlord's inbox.
 *
 * Everything on this screen is in `Inbox`, which the member portal renders too;
 * this page is the landlord's shell around it. The split is deliberate — the
 * two inboxes are the same object seen from opposite ends, and the server has
 * already decided which end the caller is on.
 *
 * A landlord with no active plan sees their threads masked rather than hidden,
 * and the component draws the lock. That decision is the API's, not this
 * page's: see `maskThread` in src/lib/listingMessages.ts.
 */

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getCurrentUser } from '@/lib/supabase'
import Inbox from '@/components/messages/Inbox'

export default function LandlordMessagesPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)

  useEffect(() => { document.title = 'Messages — HomeHive' }, [])

  useEffect(() => {
    let cancelled = false
    getCurrentUser().then(user => {
      if (cancelled) return
      if (!user) { router.push('/login?next=/landlord/messages'); return }
      setReady(true)
    })
    return () => { cancelled = true }
  }, [router])

  if (!ready) return null

  return (
    <div style={{ padding: '24px 28px 28px', maxWidth: 1240, margin: '0 auto' }}>
      <header style={{ marginBottom: 18 }}>
        <h1 style={{
          fontFamily: "'Fraunces', Georgia, serif", fontSize: 26, fontWeight: 600,
          color: '#1F1517', fontStyle: 'italic', marginBottom: 6,
        }}>
          Messages
        </h1>
        <p style={{ fontSize: 14, color: '#6E5B59', lineHeight: 1.6, maxWidth: 680 }}>
          Students who asked a question about one of your listings. Answering the
          same day is what turns a question into a viewing.
        </p>
      </header>

      <Inbox flavor="landlord" />
    </div>
  )
}
