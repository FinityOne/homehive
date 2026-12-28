'use client'

/**
 * /landlord/boost — buy a Featured Boost.
 *
 * The page the offer email lands on, so it has one job above all others: a
 * landlord who clicked "feature my place for $4.99" in an inbox must arrive
 * here, see that exact listing already selected, and be one button from
 * Stripe. `?listing=<slug>` is what makes that true — every other affordance
 * on the page is secondary to it.
 *
 * ── What it is careful about ──────────────────────────────────────────────
 *
 *   • **Never sells a slot that would not appear.** A listing the home page
 *     filters out shows its reason instead of a button, and says whether the
 *     landlord can fix it themselves. The server re-checks this; the page
 *     explaining it first is what stops the refund conversation.
 *   • **Says what the money does not buy.** No promise of a number of views,
 *     no "thousands of students". What is listed is what is delivered.
 *   • **Tells them the email waits for a person.** The one thing a buyer could
 *     otherwise read as nothing having happened.
 *
 * Free of the paywall on purpose — see `FREE_LANDLORD_PATHS`. A landlord on no
 * plan must be able to buy this; putting a paid product behind a different
 * paid product is how both go unsold.
 */

import { useEffect, useMemo, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import PageSkeleton from '@/components/loading/PageSkeleton'
import {
  BOOST_DAYS,
  BOOST_FEE_CENTS,
  formatBoostPrice,
  groupReachLine,
} from '@/lib/featuredBoost'

type Listing = {
  id: string
  slug: string | null
  name: string
  facts: string
  imageUrl: string | null
  eligible: boolean
  reason: string | null
  fixable: boolean | null
  boost: {
    id: string
    featuredUntil: string
    daysLeft: number
    emailStatus: 'queued' | 'sent' | 'declined'
    socialStatus: 'todo' | 'posted' | 'skipped'
  } | null
}

type Payload = { priceCents: number; days: number; listings: Listing[] }

/**
 * `useSearchParams` needs a Suspense boundary above it — the offer email's
 * `?listing=` and Stripe's `?session_id=` are both read from the query, so
 * this page cannot render without one.
 */
export default function BoostPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="form" label="your listings" rows={3} />}>
      <BoostPageInner />
    </Suspense>
  )
}

function BoostPageInner() {
  const router = useRouter()
  const params = useSearchParams()
  const sessionId = params.get('session_id')
  const canceled = params.get('canceled') === '1'
  const wanted = params.get('listing')

  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string>('')
  const [buying, setBuying] = useState(false)
  /** Set once the redirect-confirm has featured the listing. */
  const [confirmed, setConfirmed] = useState<{ featuredUntil: string } | null>(null)

  useEffect(() => { document.title = 'Feature your listing — Landlord | HomeHive' }, [])

  const load = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login?next=/landlord/boost'); return }
    try {
      const res = await fetch('/api/boost')
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
      setData(body)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your listings.')
    }
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Coming back from Stripe. Confirming here rather than waiting for the
  // webhook means the landlord sees their listing featured before the spinner
  // stops — the webhook is the backstop, and whichever lands second does
  // nothing.
  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/boost/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId }),
        })
        const body = await res.json()
        if (cancelled) return
        if (!res.ok) throw new Error(body.error ?? 'Could not confirm the payment.')
        if (body.pending) {
          setError('Your payment is still clearing. Refresh in a moment.')
          return
        }
        setConfirmed({ featuredUntil: body.featuredUntil })
        await load()
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not confirm the payment.')
      }
    })()
    return () => { cancelled = true }
  }, [sessionId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The listing the email asked for, if it is still boostable; otherwise the
  // first one that is.
  useEffect(() => {
    if (!data || selected) return
    const fromLink = wanted ? data.listings.find(l => l.slug === wanted) : null
    const firstEligible = data.listings.find(l => l.eligible && !l.boost)
    setSelected(fromLink?.id ?? firstEligible?.id ?? data.listings[0]?.id ?? '')
  }, [data, wanted, selected])

  const current = useMemo(
    () => data?.listings.find(l => l.id === selected) ?? null,
    [data, selected],
  )

  const buy = async () => {
    if (!current) return
    setBuying(true)
    setError(null)
    try {
      const res = await fetch('/api/boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: current.id }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'Could not start checkout.')
      window.location.href = body.url
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start checkout.')
      setBuying(false)
    }
  }

  if (!data && !error) return <PageSkeleton variant="form" label="your listings" rows={3} />

  const live = data?.listings.filter(l => l.boost) ?? []

  return (
    <>
      <style>{`
        .bo-body { padding: 28px 28px 70px; max-width: 900px; }
        .bo-card { background: #fff; border: 1.5px solid #e8e4db; border-radius: 13px; padding: 20px; margin-bottom: 16px; }
        .bo-h1 { font-family: 'Fraunces', serif; font-size: 28px; font-weight: 300; color: #1a1a1a; letter-spacing: -0.5px; margin-bottom: 6px; }
        .bo-lede { font-size: 13.5px; color: #6b6b6b; line-height: 1.7; max-width: 640px; }
        .bo-h2 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: #9b9b9b; margin-bottom: 10px; }
        .bo-pick { display: flex; gap: 12px; align-items: center; border: 1.5px solid #e8e4db; border-radius: 11px; padding: 12px; margin-bottom: 9px; cursor: pointer; background: #fff; text-align: left; width: 100%; font-family: inherit; }
        .bo-pick:hover { border-color: #cbbfae; }
        .bo-pick.on { border-color: #8C1D40; background: #fffafb; }
        .bo-pick.off { opacity: 0.62; cursor: default; }
        .bo-thumb { width: 64px; height: 48px; border-radius: 8px; object-fit: cover; background: #f1ede6; flex-shrink: 0; }
        .bo-name { font-size: 14px; font-weight: 700; color: #1a1a1a; }
        .bo-facts { font-size: 11.5px; color: #9b9b9b; margin-top: 2px; line-height: 1.5; }
        .bo-why { font-size: 11.5px; color: #92400e; margin-top: 4px; line-height: 1.5; }
        .bo-pill { display: inline-block; font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.4px; margin-left: 6px; vertical-align: middle; }
        .bo-pill.on { background: #f0fdf4; color: #166534; }
        .bo-pill.wait { background: #fffbeb; color: #92400e; }
        .bo-inc { font-size: 13px; color: #3a3a3a; line-height: 1.6; margin-bottom: 11px; display: flex; gap: 10px; }
        .bo-num { width: 20px; height: 20px; border-radius: 50%; background: #8C1D40; color: #fff; font-size: 11px; font-weight: 700; text-align: center; line-height: 20px; flex-shrink: 0; }
        .bo-btn { border: none; border-radius: 10px; padding: 13px 26px; font-size: 14px; font-weight: 700; color: #fff; background: linear-gradient(135deg, #6c002a, #8c1d40); cursor: pointer; font-family: inherit; }
        .bo-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .bo-ghost { border: 1.5px solid #e8e4db; background: #fff; border-radius: 10px; padding: 11px 18px; font-size: 13px; font-weight: 700; color: #1a1a1a; cursor: pointer; font-family: inherit; text-decoration: none; display: inline-block; }
        .bo-note { background: #faf9f6; border: 1px solid #e8e4db; border-radius: 10px; padding: 13px 15px; font-size: 12.5px; color: #4a4a4a; line-height: 1.7; }
        .bo-err { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 10px; padding: 11px 14px; font-size: 13px; margin-bottom: 14px; line-height: 1.6; }
        .bo-ok { background: #f0fdf4; border: 1.5px solid #bbf7d0; color: #166534; border-radius: 10px; padding: 13px 15px; font-size: 13px; margin-bottom: 14px; line-height: 1.7; }
        @media (max-width: 600px) { .bo-body { padding: 20px 16px 60px; } }
      `}</style>

      <div className="bo-body">
        <div style={{ marginBottom: 20 }}>
          <h1 className="bo-h1">Feature your listing</h1>
          <p className="bo-lede">
            {formatBoostPrice()} once, for one place, for {BOOST_DAYS} days. It is not a plan and there is
            nothing to cancel — your listing stays free either way.
          </p>
        </div>

        {error && <div className="bo-err">{error}</div>}
        {canceled && !confirmed && (
          <div className="bo-note" style={{ marginBottom: 14 }}>
            Checkout was cancelled — nothing has been charged.
          </div>
        )}

        {confirmed && (
          <div className="bo-ok">
            <strong>Paid, and you are on the home page.</strong> Your listing is featured until{' '}
            {new Date(confirmed.featuredUntil).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.{' '}
            <Link href="/" style={{ color: '#166534', fontWeight: 700 }}>Go and look</Link> — it is there now.
            The student email and the group post go out once somebody here has read them, usually the same day.
            A receipt is in your inbox.
          </div>
        )}

        {/* ── WHAT IT DOES ──────────────────────────────────────────────── */}
        <div className="bo-card">
          <div className="bo-h2">What {formatBoostPrice()} does</div>
          <div className="bo-inc">
            <span className="bo-num">1</span>
            <span>
              <strong>Your place goes on the HomeHive home page</strong> for {BOOST_DAYS} days — the shelf
              students land on first. Live the moment the payment clears.
            </span>
          </div>
          <div className="bo-inc">
            <span className="bo-num">2</span>
            <span>
              <strong>We email the students looking near campus.</strong> Not a bought list: people who
              filled in a housing request or inquired about a place near ASU.
            </span>
          </div>
          <div className="bo-inc">
            <span className="bo-num">3</span>
            <span>
              <strong>We post it as an official HomeHive listing</strong> — pinned and featured — in{' '}
              {groupReachLine()}.
            </span>
          </div>

          <div className="bo-note" style={{ marginTop: 16 }}>
            <strong>Steps 2 and 3 wait for a person.</strong> Both of them put your name and your address in
            front of real students, so somebody here reads yours before it goes — that the photos are right,
            that the rent and the move-in date match your portal, that it reads like somewhere you would want
            to live. That is the reason students open our email at all. Usually the same day, never later than two.
          </div>
        </div>

        {/* ── WHY IT IS CHEAP ───────────────────────────────────────────── */}
        <div className="bo-card">
          <div className="bo-h2">Why it only costs five dollars</div>
          <p style={{ fontSize: 13, color: '#4a4a4a', lineHeight: 1.75, margin: 0 }}>
            Because of who lists here. A lot of our landlords own one house near campus, and a lot of our
            listings are students subleasing the room they are moving out of. A promotion priced at $29 is a
            promotion a student does not buy — so we set it at the floor instead. Of the {formatBoostPrice()},
            about <strong>{formatBoostPrice(BOOST_FEE_CENTS)}</strong> goes straight to the card processor.
            The rest keeps the shelf short enough to still be worth looking at. It is not where HomeHive makes
            its money, and we would rather your place got seen.
          </p>
        </div>

        {/* ── PICK A LISTING ────────────────────────────────────────────── */}
        <div className="bo-card">
          <div className="bo-h2">Which place</div>

          {(data?.listings.length ?? 0) === 0 ? (
            <div style={{ fontSize: 13, color: '#9b9b9b', lineHeight: 1.7 }}>
              You have no listings yet.{' '}
              <Link href="/landlord/listings/new" style={{ color: '#8C1D40', fontWeight: 700 }}>
                Add your first place
              </Link>{' '}
              — that part is free.
            </div>
          ) : (
            data?.listings.map(l => {
              const disabled = !l.eligible || !!l.boost
              return (
                <button
                  key={l.id}
                  type="button"
                  className={`bo-pick${selected === l.id ? ' on' : ''}${disabled ? ' off' : ''}`}
                  onClick={() => { if (!disabled) setSelected(l.id) }}
                  aria-pressed={selected === l.id}
                >
                  {l.imageUrl
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img className="bo-thumb" src={l.imageUrl} alt="" />
                    : <span className="bo-thumb" aria-hidden />}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="bo-name">
                      {l.name}
                      {l.boost && (
                        <span className={`bo-pill ${l.boost.emailStatus === 'sent' ? 'on' : 'wait'}`}>
                          Featured · {l.boost.daysLeft}d left
                        </span>
                      )}
                    </span>
                    {l.facts && <span className="bo-facts" style={{ display: 'block' }}>{l.facts}</span>}
                    {!l.eligible && l.reason && <span className="bo-why" style={{ display: 'block' }}>{l.reason}</span>}
                    {l.boost && (
                      <span className="bo-facts" style={{ display: 'block' }}>
                        {l.boost.emailStatus === 'queued'
                          ? 'Student email waiting to be read by our team.'
                          : l.boost.emailStatus === 'sent'
                            ? 'Student email sent.'
                            : 'Student email was not sent — check your inbox, we will have written.'}
                        {' '}
                        {l.boost.socialStatus === 'posted' ? 'Group post is up.' : 'Group post pending.'}
                      </span>
                    )}
                  </span>
                </button>
              )
            })
          )}

          {current && current.eligible && !current.boost && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 16 }}>
              <button className="bo-btn" disabled={buying} onClick={buy}>
                {buying ? 'Opening checkout…' : `Feature ${current.name} — ${formatBoostPrice()}`}
              </button>
              {current.slug && (
                <Link className="bo-ghost" href={`/homes/${current.slug}`}>
                  See it as a student sees it
                </Link>
              )}
            </div>
          )}

          {current && !current.eligible && current.fixable && (
            <div className="bo-note" style={{ marginTop: 14 }}>
              Fix that first and this listing can be featured.{' '}
              {current.slug && (
                <Link href={`/landlord/listings/${current.slug}`} style={{ color: '#8C1D40', fontWeight: 700 }}>
                  Open the listing
                </Link>
              )}
            </div>
          )}

          <p style={{ fontSize: 11.5, color: '#9b9b9b', lineHeight: 1.65, marginTop: 14, borderTop: '1px solid #f1ede6', paddingTop: 12 }}>
            One charge, through Stripe. We never see your card. If the email and the group post have not
            happened within two days, reply to your receipt and we will either fix it or refund you — your
            home-page slot stays either way.
          </p>
        </div>

        {live.length > 0 && (
          <div className="bo-card">
            <div className="bo-h2">Running now</div>
            {live.map(l => (
              <div key={l.id} style={{ fontSize: 13, color: '#3a3a3a', lineHeight: 1.7, marginBottom: 6 }}>
                <strong>{l.name}</strong> — featured for another {l.boost!.daysLeft} day
                {l.boost!.daysLeft === 1 ? '' : 's'}.{' '}
                <span style={{ color: '#9b9b9b' }}>
                  You can boost it again once that ends.
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
