'use client'

import Link from 'next/link'
import { PLANS, PLAN_ORDER, formatMonthly } from '@/lib/landlordPlans'

/**
 * The landlord Overview when there is nothing to show yet.
 *
 * A dashboard with no properties behind it has nothing true to say. The old
 * empty state said so politely in one sentence and offered one link, which is
 * better than four zeroes in a row but still leaves the reader to work out
 * whether this product is even for them — a student with a summer sublet does
 * not read "create your first listing" and think *yes, that's me*.
 *
 * So the empty screen is the onboarding. It names the three situations in the
 * words a student would use, and each one is a link that carries the answer
 * into the wizard, so the first screen of the form is already filled in. Below
 * them sits exactly one primary button, because somebody who does not see
 * themselves in any of the three still needs a way forward.
 *
 * ── Where this renders ────────────────────────────────────────────────────
 *
 * Two places, deliberately the same component:
 *
 *   • `/landlord/dashboard` itself, when the overview model comes back empty.
 *   • The portal gate, for a landlord with no plan *and* no properties. The
 *     gate would otherwise bounce them to Listings, which is correct once
 *     there is work in there and plainly wrong on day one: it answers a
 *     question they have not asked yet. A paywall would be worse still —
 *     there is nothing to publish, so there is nothing to charge for.
 *
 * ── Honesty ───────────────────────────────────────────────────────────────
 *
 * There are no figures on this screen. Not one. Every number a dashboard shows
 * is derived from properties, leads and leases, and this is the one state
 * where all three are empty — any statistic here would have to be invented. It
 * states what is free, what a plan costs when they get there, and nothing else.
 *
 * And it states the free/paid line the way the code actually draws it: posting
 * and being seen are free, and the plan buys the student's contact details on
 * an inquiry. `listingStatus.ts` is the authority on that, not the plan flag
 * confusingly named `canPublish`.
 */

/** The three situations, in the students' own words. */
const SITUATIONS: { emoji: string; title: string; body: string; type: string; cta: string }[] = [
  {
    emoji: '🏠',
    title: 'Renting out a place or a room',
    body: 'A whole house or apartment, or the spare room in the one you live in.',
    type: 'standard_rental',
    cta: 'List it',
  },
  {
    emoji: '✈️',
    title: 'Subletting for a semester or the summer',
    body: 'Studying abroad, interning, or home for the summer. You keep the lease, somebody covers your spot.',
    type: 'sublease',
    cta: 'Find a subletter',
  },
  {
    emoji: '🔑',
    title: 'Need out of your lease',
    body: 'Someone takes it over completely — a clean handoff, and you walk away without breaking it.',
    type: 'lease_transfer',
    cta: 'Pass it on',
  },
]

export default function StartHere({
  firstName,
  canPublish = false,
}: {
  /** Used for the greeting. Falls back to no name rather than to "there". */
  firstName?: string
  /**
   * True on a plan. Posting is free either way — this only decides whether the
   * screen explains the lead gate, which a paying landlord does not have.
   */
  canPublish?: boolean
}) {
  const cheapest = PLANS[PLAN_ORDER[0]]
  const greet = firstName ? `You're in, ${firstName}.` : "You're in."

  return (
    <div style={{
      fontFamily: "'DM Sans', sans-serif",
      maxWidth: 760, margin: '0 auto', padding: '40px 20px 72px',
      width: '100%',
    }}>
      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        background: '#f0fdf4', color: '#166534', borderRadius: 20,
        padding: '4px 12px', fontSize: 11.5, fontWeight: 700,
        textTransform: 'uppercase', letterSpacing: 0.6,
      }}>
        <span aria-hidden="true">✓</span> Landlord tools are on
      </div>

      <h1 style={{
        fontFamily: "'Fraunces', serif", fontStyle: 'italic', fontWeight: 600,
        fontSize: 30, color: '#1a1a1a', letterSpacing: '-0.5px',
        marginTop: 14, lineHeight: 1.18,
      }}>
        {greet} Let&apos;s get your place in front of students.
      </h1>
      <p style={{ fontSize: 15, color: '#4b5563', lineHeight: 1.65, marginTop: 10, maxWidth: 560 }}>
        Nothing listed yet, so there&apos;s nothing to report on this screen. Add your place
        and it fills in on its own — who&apos;s viewing it, who messaged, who toured, who signed.
        Most listings take about five minutes.
      </p>

      {/* ── Which of these are you? ── */}
      <div style={{
        fontSize: 12, fontWeight: 700, color: '#9b9b9b', textTransform: 'uppercase',
        letterSpacing: 0.6, margin: '32px 0 12px',
      }}>
        Which one is you?
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        {SITUATIONS.map(s => (
          <Link
            key={s.type}
            href={`/landlord/listings/new?type=${s.type}`}
            style={{
              display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none',
              background: '#fff', border: '1px solid #e8e4db', borderRadius: 14,
              padding: '16px 18px', boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
            }}
          >
            <span aria-hidden="true" style={{
              flexShrink: 0, width: 42, height: 42, borderRadius: 12,
              background: '#faf9f6', border: '1px solid #e8e4db',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 19, lineHeight: 1,
            }}>{s.emoji}</span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <span style={{
                display: 'block', fontSize: 14.5, fontWeight: 700, color: '#1a1a1a',
                letterSpacing: '-0.2px',
              }}>{s.title}</span>
              <span style={{
                display: 'block', fontSize: 13, color: '#4b5563', lineHeight: 1.55, marginTop: 3,
              }}>{s.body}</span>
            </span>
            <span style={{
              flexShrink: 0, fontSize: 13, fontWeight: 700, color: '#8C1D40',
              whiteSpace: 'nowrap',
            }}>{s.cta} →</span>
          </Link>
        ))}
      </div>

      {/* ── The one button, for everyone else ── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 24 }}>
        <Link href="/landlord/listings/new" style={{
          background: '#8C1D40', color: '#fff', textDecoration: 'none',
          fontSize: 14.5, fontWeight: 700, padding: '14px 26px', borderRadius: 10,
        }}>
          Add my place — free
        </Link>
        <Link href="/homes" style={{
          background: '#fff', color: '#1a1a1a', textDecoration: 'none',
          border: '1px solid #e8e4db',
          fontSize: 14.5, fontWeight: 600, padding: '14px 26px', borderRadius: 10,
        }}>
          See how other listings look
        </Link>
      </div>

      {/* ── What it costs, said before they find out ──────────────────────
          Posting is free and the listing is publicly visible for free: the
          plan buys the *leads*, not the visibility (see `listingStatus.ts`,
          which is the only definition of what makes a listing public). Saying
          "going live costs $X" here would be the one untrue sentence on an
          otherwise figure-free screen. ── */}
      <div style={{
        marginTop: 26, padding: '16px 18px', background: '#faf9f6',
        border: '1px solid #e8e4db', borderRadius: 12,
        fontSize: 13, color: '#4b5563', lineHeight: 1.65,
      }}>
        <strong style={{ color: '#1a1a1a' }}>Posting is free, and it goes live straight away.</strong>{' '}
        Nobody has to approve you and there is no review queue — students can find your place,
        save it and message you about it from the moment you post.
        {!canPublish && (
          <> You will be emailed about every inquiry with the student&apos;s details masked;
            a plan from {formatMonthly(cheapest.priceCents)} a month unlocks their name, email
            and phone, however many ask. Cancel any time.</>
        )}
      </div>
    </div>
  )
}
