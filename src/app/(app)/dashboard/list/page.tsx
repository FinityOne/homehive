'use client'

/**
 * "List your place" — where a student switches their own account on.
 *
 * This page used to be a form and a waiting room. You wrote a note, an admin
 * read it by hand, and four states fought over the screen: nothing sent yet,
 * under review, not approved, approved. Almost every one of them ended in a
 * yes, so the queue was never a filter — it was a delay sitting exactly where
 * intent is highest, between "I have a room to fill" and typing it in. A
 * student whose roommate moved out in September does not want to be told we
 * will email them.
 *
 * So there are two states now, and the first one is a button:
 *
 *   • **Not set up yet** — what you can list, then one tap. The tap *is* the
 *     approval; `/api/upgrade-requests` moves the role in the same request.
 *   • **Already set up** — straight to the work.
 *
 * Old `pending` and `rejected` rows still exist in the table from the review
 * era, and they are deliberately not read any more. Anybody who lands here
 * with one taps the same button and is in — treating a historical "no" as a
 * live state would be the one thing this change exists to delete.
 *
 * On success the page does a full reload rather than a client navigation. The
 * role, the plan and the nav are all cached at module scope for the life of
 * the document, and a role change is precisely the event those caches cannot
 * see. One reload at the single most important moment beats a portal that
 * still thinks you are a renter.
 */

import { useEffect, useState } from 'react'
import { getCurrentUser } from '@/lib/supabase'
import { loadCurrentProfile } from '@/lib/currentProfile'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Icon, { type IconName } from '@/components/NavIcons'
import { TenantStyles, PageHead, PageSkeleton } from '@/components/tenant/TenantFrame'

/**
 * The three situations, in the students' own words.
 *
 * Not "listing types" — nobody has a listing type, they have a roommate who
 * bailed or an internship in Seattle. The wizard's three types are these three
 * sentences, and the links carry the choice through so the first screen is
 * already answered.
 */
const SITUATIONS: { icon: IconName; title: string; body: string; type: string }[] = [
  {
    icon: 'home',
    title: 'Renting out a place or a room',
    body: 'A whole house or apartment, or one spare room in the one you live in.',
    type: 'standard_rental',
  },
  {
    icon: 'calendar',
    title: 'Subletting for a semester or the summer',
    body: 'Studying abroad, interning, or going home for the summer. You keep the lease and someone covers your spot.',
    type: 'sublease',
  },
  {
    icon: 'users',
    title: 'Need out of your lease',
    body: 'Someone takes it over completely — a clean handoff, and you walk away without breaking it.',
    type: 'lease_transfer',
  },
]

/** Why it is worth doing here. Facts about the product, never adjectives. */
const BENEFITS: { icon: IconName; text: string }[] = [
  { icon: 'target', text: 'ASU and Tempe students only — everyone browsing is actually looking near campus' },
  { icon: 'zap', text: 'No approval queue. Switch it on and start typing' },
  { icon: 'users', text: 'No per-lead fees and no cut of a signed lease, however many students ask' },
  { icon: 'shieldCheck', text: 'Screening, background and reference checks built in, if you want them' },
  { icon: 'creditCard', text: 'Tours, leases, rent and receipts handled in one place' },
]

export default function ListYourPlacePage() {
  const router = useRouter()

  const [isLandlord, setIsLandlord] = useState(false)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { document.title = 'List your place — Member Portal | HomeHive' }, [])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const user = await getCurrentUser()
      if (!user) { router.push('/login?next=/dashboard/list'); return }

      const profile = await loadCurrentProfile()
      if (cancelled) return
      setIsLandlord(profile?.role === 'landlord' || profile?.role === 'admin')
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [router])

  /**
   * One tap. The role moves server-side, then the document reloads onto the
   * start guide, which is where the situation above gets picked properly.
   */
  const switchOn = async () => {
    setWorking(true)
    setError('')
    try {
      // No body: there is nothing to tell it. The route reads the session for
      // who is asking and moves their role; it stores nothing else.
      const res = await fetch('/api/upgrade-requests', { method: 'POST' })
      if (res.ok) {
        window.location.assign('/landlord/dashboard')
        return
      }
      const data = await res.json().catch(() => ({}))
      setError(data.error || `That didn't go through (${res.status}). Try once more.`)
    } catch {
      setError('Network error — nothing was changed. Try once more.')
    }
    setWorking(false)
  }

  if (loading) return <><TenantStyles css={CSS} /><PageSkeleton panel={false} cards={3} /></>

  return (
    <>
      <TenantStyles css={CSS} />
      <div className="tp tp-wrap narrow">
        <PageHead
          back={{ href: '/dashboard', label: 'Home' }}
          title="List your place"
          lede="Got a room, a sublet, or a lease you need off your hands? Put it in front of students searching near ASU."
        />

        {isLandlord ? (
          /* ── ALREADY SET UP ───────────────────────────────────────────────
             Into the work, not into the price. Building a listing is free, so
             a checkout screen here would ask for a card before there is
             anything to publish. ── */
          <>
            <div className="lp-state paid">
              <span className="lp-state-ic"><Icon name="checkCircle" size={19} /></span>
              <div>
                <div className="lp-state-t">You&apos;re all set to list</div>
                <div className="lp-state-b">
                  Your listing tools are switched on. Building a listing is free and there is
                  nothing waiting on us — add your place whenever you&apos;re ready.
                </div>
              </div>
            </div>
            <div className="lp-actions">
              <Link href="/landlord/listings/new" className="tp-btn tp-btn-primary lg">
                Add my place — free
              </Link>
              <Link href="/landlord/dashboard" className="tp-btn tp-btn-secondary lg">
                Open my landlord portal
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="tp-card">
              <div className="tp-card-hd">
                <span className="tp-card-title">What students list here</span>
              </div>
              <div className="tp-card-bd">
                {SITUATIONS.map(s => (
                  <div key={s.type} className="lp-sit">
                    <span className="lp-sit-ic"><Icon name={s.icon} size={17} /></span>
                    <span className="lp-sit-bd">
                      <span className="lp-sit-t">{s.title}</span>
                      <span className="lp-sit-s">{s.body}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="tp-card">
              <div className="tp-card-hd">
                <span className="tp-card-title">What you get</span>
              </div>
              <div className="tp-card-bd">
                {BENEFITS.map(b => (
                  <div key={b.text} className="lp-benefit">
                    <span className="lp-benefit-ic"><Icon name={b.icon} size={16} /></span>
                    <span>{b.text}</span>
                  </div>
                ))}
              </div>
            </div>

            {error && <div className="tp-note bad" style={{ marginBottom: 12 }} role="alert">{error}</div>}

            <button
              className="tp-btn tp-btn-primary lg full"
              disabled={working}
              onClick={switchOn}
            >
              {working ? 'Setting you up…' : 'Switch on listing tools — free'}
            </button>
            <div className="tp-hint" style={{ marginTop: 10, textAlign: 'center' }}>
              Takes one tap. No application, no approval, no card — you keep your renter
              account and your saved homes exactly as they are.
            </div>
          </>
        )}
      </div>
    </>
  )
}

const CSS = `
  /* ── A state card: one icon, one sentence that says where you stand, one
     paragraph of detail. The tone lives on the icon and the left edge, not as
     a wash behind the text — the text has to stay fully legible. ── */
  .lp-state { display: flex; gap: 13px; align-items: flex-start; background: var(--surface);
    border: 1px solid var(--line); border-left: 3px solid var(--idle);
    border-radius: var(--r); box-shadow: var(--shadow); padding: 17px 19px;
    margin-bottom: 16px; }
  .lp-state.paid { border-left-color: var(--paid); }
  .lp-state-ic { flex-shrink: 0; width: 36px; height: 36px; border-radius: 11px;
    display: flex; align-items: center; justify-content: center; }
  .lp-state.paid .lp-state-ic { background: var(--paid-wash); color: var(--paid); }
  .lp-state-t { font-size: 15.5px; font-weight: 600; color: var(--ink);
    letter-spacing: -0.2px; }
  .lp-state-b { font-size: 13px; color: var(--ink-3); line-height: 1.6; margin-top: 5px; }
  .lp-state-b a { color: var(--primary); font-weight: 600; }

  .lp-actions { display: flex; gap: 10px; flex-wrap: wrap; }

  /* ── The three situations ─────────────────────────────────────────────────
     Titled, because "subletting for the summer" and "need out of your lease"
     are different problems and a student scanning this has to find their own
     in one pass. ── */
  .lp-sit { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0;
    border-bottom: 1px solid var(--line-2); }
  .lp-sit:last-child { border-bottom: none; padding-bottom: 0; }
  .lp-sit:first-child { padding-top: 0; }
  .lp-sit-ic { flex-shrink: 0; width: 32px; height: 32px; border-radius: 10px;
    background: var(--accent-wash, var(--primary-wash)); color: var(--primary);
    display: flex; align-items: center; justify-content: center; }
  .lp-sit-bd { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .lp-sit-t { font-size: 14px; font-weight: 600; color: var(--ink); letter-spacing: -0.15px; }
  .lp-sit-s { font-size: 12.5px; color: var(--ink-3); line-height: 1.55; }

  .lp-benefit { display: flex; gap: 12px; align-items: flex-start; font-size: 13.5px;
    color: var(--ink-2); line-height: 1.55; padding: 10px 0;
    border-bottom: 1px solid var(--line-2); }
  .lp-benefit:last-child { border-bottom: none; padding-bottom: 0; }
  .lp-benefit:first-child { padding-top: 0; }
  .lp-benefit-ic { flex-shrink: 0; width: 30px; height: 30px; border-radius: 9px;
    background: var(--primary-wash); color: var(--primary);
    display: flex; align-items: center; justify-content: center; }

  @media (max-width: 720px) {
    .lp-actions .tp-btn { width: 100%; }
  }
`
