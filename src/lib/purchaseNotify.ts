/**
 * Tell the admin when money moves.
 *
 * Every paid thing on the platform — a landlord plan, a Featured Boost, a
 * tenant's rent — lands in the admin's inbox through this one function, so the
 * emails read alike and a new paid product has one obvious place to announce
 * itself from.
 *
 * Two rules every caller inherits:
 *
 *   • It never throws. A purchase is already recorded by the time this runs;
 *     a failed courtesy email must not unwind it. Callers still wrap their own
 *     call, because the *lookup* they do to fill `buyer` can throw.
 *   • It is called from a path that runs **once** per payment. There is no
 *     dedupe here: the webhook and the browser's confirm call arrive together
 *     on every purchase, so each caller sends from behind its own claim.
 *
 * Server-only, and `notifyAdmin` is imported lazily: that module builds its
 * Resend client at import time and throws without RESEND_API_KEY, which must
 * never be the reason a subscription or a boost fails to record.
 */
import { fmtMoney } from '@/lib/rentPayments'

/**
 * What the money actually did. Borrowed from the money design system
 * (`financeTheme.ts`), so a badge in the inbox means what the same colour means
 * on the Financials page: green is received, teal is still clearing, red is a
 * payment that failed.
 */
export type PurchaseFlavour = 'received' | 'in_flight' | 'failed'

const ACCENT: Record<PurchaseFlavour, string> = {
  received: '#0f7a43',
  in_flight: '#0d7f82',
  failed: '#d13b30',
}

export type AdminPurchaseNotice = {
  /** Badge and subject noun: 'Featured Boost', 'Landlord plan', 'Rent'. */
  kind: string
  /** One line naming what was bought, e.g. 'Growth — $49.99/mo'. */
  what: string
  flavour?: PurchaseFlavour
  /** From Stripe, in cents. Null when the figure is not ours to state. */
  amountCents?: number | null
  buyer: {
    name?: string | null
    email?: string | null
    /** Who they are to us, since a landlord and a tenant pay for different things. */
    role?: 'Landlord' | 'Tenant'
    id?: string | null
  }
  /** Anything else worth a row: the property, the lease, the method. */
  rows?: { label: string; value: string }[]
  /** The Stripe object this came from — `pi_…`, `sub_…`, `cs_…`. */
  reference?: string | null
  ctaLabel?: string
  ctaPath?: string
}

/** `$49.99`, or null when there is no figure to show. */
export function moneyFromCents(cents: number | null | undefined): string | null {
  if (cents == null || !Number.isFinite(cents)) return null
  return fmtMoney(cents / 100)
}

/** Who paid, as one readable line: `Jane Doe · jane@example.com`. */
function buyerLine(buyer: AdminPurchaseNotice['buyer']): string {
  const name = (buyer.name ?? '').trim()
  const email = (buyer.email ?? '').trim()
  if (name && email) return `${name} · ${email}`
  return name || email || buyer.id || 'unknown'
}

export async function notifyAdminPurchase(notice: AdminPurchaseNotice): Promise<void> {
  const flavour = notice.flavour ?? 'received'
  const money = moneyFromCents(notice.amountCents)
  const who = (notice.buyer.name ?? '').trim() || (notice.buyer.email ?? '').trim() || 'someone'

  // The subject carries the three things worth knowing from a notification
  // shade: how much, for what, and who. A failed payment says so first, because
  // it is the only one of these that needs doing something about.
  const subject =
    flavour === 'failed'
      ? `Payment failed — ${money ? `${money} ` : ''}${notice.kind} · ${who}`
      : `${money ? `${money} — ` : ''}${notice.kind}${flavour === 'in_flight' ? ' (clearing)' : ''} · ${who}`

  const headline =
    flavour === 'failed'
      ? `${who} tried to pay for ${notice.what} and it failed.`
      : flavour === 'in_flight'
        ? `${who} paid for ${notice.what}. The money is still clearing.`
        : `${who} paid for ${notice.what}.`

  try {
    if (!process.env.ADMIN_EMAIL || !process.env.RESEND_API_KEY) return
    const { notifyAdmin } = await import('@/lib/notifyAdmin')
    await notifyAdmin({
      event: notice.kind,
      accent: ACCENT[flavour],
      subject,
      headline,
      rows: [
        { label: 'Amount', value: money ?? '—' },
        { label: notice.buyer.role ?? 'Paid by', value: buyerLine(notice.buyer) },
        ...(notice.rows ?? []),
        ...(notice.reference ? [{ label: 'Stripe', value: notice.reference }] : []),
      ],
      ctaLabel: notice.ctaLabel ?? 'Open the books',
      ctaPath: notice.ctaPath ?? '/admin/payments?tab=financials',
    })
  } catch (err) {
    // `notifyAdmin` swallows send failures itself; this is the belt for anything
    // that throws before the send, so a purchase is never undone by its email.
    console.error('[purchase] admin notice failed for', notice.kind, err)
  }
}
