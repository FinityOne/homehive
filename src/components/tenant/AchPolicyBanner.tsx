'use client'

import { achPolicyNotice } from '@/lib/rentPayments'

/**
 * The bank-transfer deadline, stated where rent is paid.
 *
 * Bold and centred, and deliberately not a `.tp-note`: the tenant notes on the
 * lease page are left-aligned advisories about one charge, and this is a change
 * to how payment itself works for every charge from
 * `ACH_POLICY_EFFECTIVE_FROM` onwards. A tenant who has paid from their bank
 * on the 1st for a year has to read this *before* they pick a method, not
 * discover the rule in a refusal.
 *
 * Every word comes from `achPolicyNotice`, which derives from the same
 * `ACH_LEAD_DAYS` the payment API refuses with — so the banner and the
 * enforcement cannot disagree, and the sentence changes by itself when the
 * one-time allowance expires.
 *
 * Styled inline, like `StripeModeBanner`, so it can be dropped onto any payment
 * surface without needing that surface's stylesheet.
 */
export default function AchPolicyBanner({
  /**
   * Drop the supporting paragraph and show the rule alone. Used inside the
   * payment sheet, where the method cards explain the rest and vertical space
   * is the scarce thing.
   */
  compact = false,
  style,
}: {
  compact?: boolean
  style?: React.CSSProperties
}) {
  const notice = achPolicyNotice()

  return (
    <div
      role="status"
      style={{
        textAlign: 'center',
        background: notice.grace ? '#fffbeb' : '#f8fafc',
        border: `1px solid ${notice.grace ? '#fcd34d' : '#e2e8f0'}`,
        borderRadius: 10,
        padding: compact ? '11px 14px' : '14px 18px',
        color: notice.grace ? '#78350f' : '#334155',
        fontFamily: "'DM Sans', system-ui, sans-serif",
        ...style,
      }}
    >
      <div
        style={{
          fontWeight: 700,
          fontSize: compact ? 13.5 : 15,
          lineHeight: 1.45,
          letterSpacing: '-0.01em',
        }}
      >
        {notice.grace && (
          <span
            style={{
              display: 'block',
              fontSize: 10.5,
              fontWeight: 800,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              opacity: 0.75,
              marginBottom: 5,
            }}
          >
            Important — bank payments
          </span>
        )}
        {/* What is *not* changing, first. A tenant who reads the rule below in
            isolation concludes their rent is now due five days earlier; this
            line is here so they never get that far. */}
        <span style={{ display: 'block' }}>{notice.assurance}</span>
        <span
          style={{
            display: 'block',
            marginTop: 4,
            fontWeight: 600,
            opacity: 0.95,
          }}
        >
          {notice.headline}
        </span>
      </div>
      {!compact && (
        <p style={{ margin: '7px auto 0', maxWidth: 560, fontSize: 12.5, lineHeight: 1.6, opacity: 0.92 }}>
          {notice.detail}
        </p>
      )}
    </div>
  )
}
