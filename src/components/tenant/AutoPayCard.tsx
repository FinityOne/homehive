'use client'

/**
 * Auto-pay, on the tenant's payments page.
 *
 * Three states, and the card is mostly about making the middle one honest:
 *
 *   off       — an offer, with the rate and the end date stated before the
 *               tenant commits to anything.
 *   setting up— Stripe's own element, collecting a card or bank account into a
 *               SetupIntent. No money moves here.
 *   on        — what will be charged, when, with what, and one button to stop.
 *
 * ── Two rules this component keeps ──────────────────────────────────────────
 *
 *   1. **The off switch is never more than one click away, and never hidden
 *      behind a menu.** It is a primary-weight control in the card header while
 *      auto-pay is on. A standing charge on someone's bank account that takes
 *      three clicks to stop is a dark pattern, and this one moves rent.
 *   2. **The bank promise is always spelled out.** "We'll take it on the 27th
 *      and it reaches your landlord by the 1st" is the sentence that stops a
 *      tenant thinking they were charged early. It comes from the server
 *      (`autopayPromise`), so the page and the email say the same thing.
 *
 * The figures and dates are all server-computed. This component formats; it
 * does not decide when anything is charged.
 */
import { useCallback, useEffect, useState } from 'react'
import { loadStripe } from '@stripe/stripe-js'
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js'
import { fmtMoney, FEE_RATES, ACH_LEAD_DAYS, ACH_CLEARING_WINDOW, fmtPolicyDate } from '@/lib/rentPayments'
import { stripePublishableKey } from '@/lib/stripeEnv'
import Icon from '@/components/NavIcons'

const PUBLISHABLE = stripePublishableKey()
const stripePromise = PUBLISHABLE ? loadStripe(PUBLISHABLE) : null

const APPEARANCE = {
  theme: 'stripe' as const,
  variables: {
    colorPrimary: '#8C1D40',
    colorText: '#1F1517',
    colorTextSecondary: '#6E5B59',
    colorDanger: '#B3261E',
    borderRadius: '8px',
    fontFamily: "'DM Sans', sans-serif",
    fontSizeBase: '14px',
  },
}

type AutopayState = {
  method: 'card' | 'ach'
  describe: string
  endsOn: string
  summary: string
  nextDueDate: string | null
  nextChargeDate: string | null
  promise: string | null
  consecutiveFailures: number
}

type HistoryRow = {
  due_date: string
  charge_date: string
  method: string
  amount: number
  surcharge: number
  total: number
  status: string
  error: string | null
  notified_at: string | null
}

type Payload = {
  eligible: boolean
  reason?: string
  planTenantId?: string
  propertyName?: string
  endsOn?: string
  autopay: AutopayState | null
  history?: HistoryRow[]
}

export default function AutoPayCard({
  authToken,
  /** Re-run the page's own loader after auto-pay changes the rent rows' future. */
  onChanged,
}: {
  authToken: string | null
  onChanged?: () => void
}) {
  const [state, setState] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** Which method the tenant picked before the Stripe element opens. */
  const [picking, setPicking] = useState<'card' | 'ach' | null>(null)
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [confirmOff, setConfirmOff] = useState(false)

  const load = useCallback(async () => {
    if (!authToken) { setLoading(false); return }
    try {
      const res = await fetch('/api/tenant/autopay', {
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const json = await res.json()
      setState(json)
    } catch {
      setError('Couldn\'t load your auto-pay settings.')
    } finally {
      setLoading(false)
    }
  }, [authToken])

  useEffect(() => { load() }, [load])

  async function startSetup(method: 'card' | 'ach') {
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/tenant/autopay/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ method }),
      })
      const json = await res.json()
      if (!res.ok) { setError(json.error ?? 'Couldn\'t start setting up auto-pay.'); return }
      setPicking(method)
      setClientSecret(json.clientSecret)
    } catch {
      setError('We couldn\'t reach HomeHive. Nothing has been saved.')
    } finally {
      setBusy(false)
    }
  }

  async function turnOff() {
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/tenant/autopay', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      })
      const json = await res.json()
      if (!res.ok) { setError(json.error ?? 'Couldn\'t switch auto-pay off.'); return }
      setConfirmOff(false)
      setFlash(
        'Auto-pay is off. Your rent is yours to pay each month from now on' +
        (json.nextDueDate ? `, starting ${fmtPolicyDate(json.nextDueDate)}.` : '.') +
        ' Any payment already on its way has not been stopped.',
      )
      await load()
      onChanged?.()
    } catch {
      setError('We couldn\'t reach HomeHive. Auto-pay has not been changed.')
    } finally {
      setBusy(false)
    }
  }

  if (!authToken || loading) return null
  if (!PUBLISHABLE) return null

  // Not something this tenant can use — say why rather than showing a control
  // that will fail, and stay quiet when there is simply no rent account.
  if (state && !state.eligible) {
    if (!state.reason) return null
    return (
      <div className="tp-card" id="autopay">
        <div className="tp-card-hd"><span className="tp-card-title">Auto-pay</span></div>
        <div className="tp-card-bd">
          <div className="tp-hint">{state.reason}</div>
        </div>
      </div>
    )
  }

  const on = state?.autopay ?? null

  return (
    <div className="tp-card" id="autopay">
      <div className="tp-card-hd">
        <span className="tp-card-title">
          Auto-pay{on ? <span className="ap-on">On</span> : null}
        </span>
        {/* The off switch lives in the header, at primary weight, whenever
            auto-pay is on. One click to ask, one to confirm — and the confirm
            exists only because stopping by accident is also bad. */}
        {on && !confirmOff && (
          <button className="tp-btn tp-btn-secondary sm" onClick={() => setConfirmOff(true)} disabled={busy}>
            Turn off auto-pay
          </button>
        )}
      </div>

      <div className="tp-card-bd">
        {flash && <div className="ap-flash">{flash}</div>}
        {error && <div className="ap-err">{error}</div>}

        {/* ── ON ──────────────────────────────────────────────────────────── */}
        {on && (
          <>
            <div className="ap-summary">{on.summary}</div>
            {on.promise && <div className="tp-hint ap-promise">{on.promise}</div>}

            <dl className="ap-facts">
              <div><dt>Paying with</dt><dd>{on.describe}</dd></div>
              {on.nextDueDate && (
                <div>
                  <dt>Next rent due</dt>
                  <dd>{fmtPolicyDate(on.nextDueDate)}</dd>
                </div>
              )}
              {on.nextChargeDate && on.method === 'ach' && (
                <div>
                  <dt>We start it</dt>
                  <dd>{fmtPolicyDate(on.nextChargeDate)}</dd>
                </div>
              )}
              <div><dt>Auto-pay ends</dt><dd>{fmtPolicyDate(on.endsOn)}</dd></div>
            </dl>

            <div className="tp-hint">
              Auto-pay only ever pays <strong>rent</strong>. A late fee or a one-off charge is
              never collected automatically — you&apos;ll always be asked about those.
            </div>

            {confirmOff && (
              <div className="ap-confirm">
                <div className="ap-confirm-t">Turn auto-pay off?</div>
                <p>
                  Your rent will stop being collected automatically and your saved{' '}
                  {on.method === 'ach' ? 'bank details' : 'card'} will be removed.
                  {on.nextDueDate && <> You&apos;ll need to pay {fmtPolicyDate(on.nextDueDate)}&apos;s rent yourself.</>}
                  {' '}A payment already on its way won&apos;t be stopped.
                </p>
                <div className="ap-confirm-a">
                  <button className="tp-btn tp-btn-primary sm" onClick={turnOff} disabled={busy}>
                    {busy ? 'Turning off…' : 'Yes, turn it off'}
                  </button>
                  <button className="tp-btn tp-btn-ghost sm" onClick={() => setConfirmOff(false)} disabled={busy}>
                    Keep it on
                  </button>
                </div>
              </div>
            )}

            {(state?.history ?? []).length > 0 && (
              <details className="ap-hist">
                <summary>Auto-pay history</summary>
                <ul>
                  {(state?.history ?? []).map(h => (
                    <li key={h.due_date + h.charge_date}>
                      <span className={`ap-pill ap-${h.status}`}>{h.status}</span>
                      {' '}{fmtMoney(Number(h.total))} for rent due {fmtPolicyDate(h.due_date)}
                      {h.method === 'ach' && h.charge_date !== h.due_date &&
                        <> — started {fmtPolicyDate(h.charge_date)}</>}
                      {h.error && <div className="ap-hist-err">{h.error}</div>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}

        {/* ── SETTING UP ──────────────────────────────────────────────────── */}
        {!on && clientSecret && picking && stripePromise && (
          <Elements stripe={stripePromise} options={{ clientSecret, appearance: APPEARANCE }}>
            <SetupForm
              method={picking}
              authToken={authToken}
              endsOn={state?.endsOn ?? null}
              onCancel={() => { setClientSecret(null); setPicking(null) }}
              onDone={async (summary) => {
                setClientSecret(null); setPicking(null)
                setFlash(summary)
                await load()
                onChanged?.()
              }}
            />
          </Elements>
        )}

        {/* ── OFF ─────────────────────────────────────────────────────────── */}
        {!on && !clientSecret && (
          <>
            <p className="ap-pitch">
              Have your rent paid automatically each month, so you never have to remember it
              — and never pay a late fee for forgetting.
            </p>

            <div className="ap-choices">
              <button
                className="tp-option ap-choice"
                onClick={() => startSetup('ach')}
                disabled={busy}
              >
                <span className="ap-choice-ic"><Icon name="bank" size={18} /></span>
                <span className="ap-choice-bd">
                  <span className="ap-choice-top">
                    <span className="ap-choice-name">Bank account</span>
                    <span className="ap-choice-rate">{Math.round(FEE_RATES.ach * 100)}% fee</span>
                  </span>
                  <span className="ap-choice-sub">
                    We start the transfer {ACH_LEAD_DAYS} days before rent is due, so it arrives
                    by the due date. Cheaper — most people pick this.
                  </span>
                </span>
              </button>

              <button
                className="tp-option ap-choice"
                onClick={() => startSetup('card')}
                disabled={busy}
              >
                <span className="ap-choice-ic"><Icon name="creditCard" size={18} /></span>
                <span className="ap-choice-bd">
                  <span className="ap-choice-top">
                    <span className="ap-choice-name">Card</span>
                    <span className="ap-choice-rate">{Math.round(FEE_RATES.card * 100)}% fee</span>
                  </span>
                  <span className="ap-choice-sub">
                    Charged on the due date itself. Instant, but the processing fee is higher.
                  </span>
                </span>
              </button>
            </div>

            <div className="tp-hint">
              {state?.endsOn && <>Auto-pay would stop by itself on <strong>{fmtPolicyDate(state.endsOn)}</strong>, the end of your payment plan. </>}
              You can turn it off at any time, in one click. Auto-pay only pays rent — never a
              late fee or a one-off charge.
            </div>
          </>
        )}
      </div>

      <style jsx global>{`
        .ap-on { margin-left: 8px; font-size: 11px; font-weight: 700; text-transform: uppercase;
          letter-spacing: .6px; background: #dcfce7; color: #166534; padding: 2px 7px; border-radius: 999px; }
        .ap-summary { font-size: 15px; font-weight: 600; color: var(--tp-ink, #1F1517); margin-bottom: 8px; }
        .ap-promise { margin-bottom: 14px; }
        .ap-pitch { margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: var(--tp-ink-2, #6E5B59); }
        .ap-facts { display: grid; gap: 8px; margin: 0 0 14px; }
        .ap-facts > div { display: flex; justify-content: space-between; gap: 12px;
          border-bottom: 1px dashed rgba(0,0,0,.08); padding-bottom: 6px; }
        .ap-facts dt { font-size: 13px; color: var(--tp-ink-2, #6E5B59); margin: 0; }
        .ap-facts dd { font-size: 13.5px; font-weight: 600; margin: 0; text-align: right; }
        .ap-choices { display: grid; gap: 10px; margin-bottom: 14px; }
        .ap-choice { display: flex; gap: 12px; align-items: flex-start; text-align: left; width: 100%; }
        .ap-choice-ic { flex: 0 0 auto; margin-top: 2px; }
        .ap-choice-bd { display: block; flex: 1 1 auto; }
        .ap-choice-top { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
        .ap-choice-name { font-weight: 700; font-size: 14.5px; }
        .ap-choice-rate { font-size: 12px; color: var(--tp-ink-2, #6E5B59); }
        .ap-choice-sub { display: block; font-size: 12.5px; line-height: 1.55;
          color: var(--tp-ink-2, #6E5B59); margin-top: 3px; }
        .ap-confirm { margin: 14px 0; padding: 14px; border: 1px solid #f5c2c7; background: #fff5f5;
          border-radius: 10px; }
        .ap-confirm-t { font-weight: 700; font-size: 14.5px; margin-bottom: 6px; color: #9f1239; }
        .ap-confirm p { margin: 0 0 12px; font-size: 13.5px; line-height: 1.6; color: #6E5B59; }
        .ap-confirm-a { display: flex; gap: 8px; flex-wrap: wrap; }
        .ap-flash { background: #f0fdf4; border-left: 3px solid #16a34a; color: #166534;
          padding: 10px 12px; border-radius: 8px; font-size: 13.5px; line-height: 1.55; margin-bottom: 12px; }
        .ap-err { background: #fff1f2; border-left: 3px solid #9f1239; color: #9f1239;
          padding: 10px 12px; border-radius: 8px; font-size: 13.5px; line-height: 1.55; margin-bottom: 12px; }
        .ap-hist { margin-top: 14px; font-size: 13px; }
        .ap-hist summary { cursor: pointer; color: var(--tp-ink-2, #6E5B59); font-weight: 600; }
        .ap-hist ul { list-style: none; padding: 10px 0 0; margin: 0; display: grid; gap: 8px; }
        .ap-hist li { font-size: 13px; line-height: 1.5; }
        .ap-hist-err { color: #9f1239; font-size: 12.5px; margin-top: 2px; }
        .ap-pill { display: inline-block; font-size: 10.5px; font-weight: 700; text-transform: uppercase;
          letter-spacing: .5px; padding: 2px 6px; border-radius: 999px; background: #eee; color: #444; }
        .ap-pill.ap-paid { background: #dcfce7; color: #166534; }
        .ap-pill.ap-processing { background: #e0f2fe; color: #075985; }
        .ap-pill.ap-failed { background: #fff1f2; color: #9f1239; }
        .ap-setup-a { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
      `}</style>
    </div>
  )
}

/**
 * The Stripe element, and the confirm that saves the method.
 *
 * `confirmSetup` with `redirect: 'if_required'` keeps the tenant on the page
 * for the common case and still handles a bank that insists on a redirect.
 * Nothing is enrolled until the server has re-read the SetupIntent from Stripe
 * and seen it succeeded — this component reports an id, it does not assert a
 * result.
 */
function SetupForm({
  method, authToken, endsOn, onDone, onCancel,
}: {
  method: 'card' | 'ach'
  authToken: string | null
  endsOn: string | null
  onDone: (summary: string) => void
  onCancel: () => void
}) {
  const stripe = useStripe()
  const elements = useElements()
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!stripe || !elements) return
    setSaving(true); setErr(null)

    const { error, setupIntent } = await stripe.confirmSetup({
      elements,
      confirmParams: { return_url: `${window.location.origin}/dashboard/lease?tab=payments#autopay` },
      redirect: 'if_required',
    })

    if (error) {
      setErr(error.message ?? 'Those details couldn\'t be saved.')
      setSaving(false)
      return
    }

    try {
      const res = await fetch('/api/tenant/autopay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ setupIntentId: setupIntent?.id }),
      })
      const json = await res.json()
      if (!res.ok) { setErr(json.error ?? 'Couldn\'t switch auto-pay on.'); setSaving(false); return }
      onDone(
        json.autopay?.promise
          ? `Auto-pay is on. ${json.autopay.promise}`
          : 'Auto-pay is on. We\'ve emailed you the details.',
      )
    } catch {
      setErr('We couldn\'t reach HomeHive. Auto-pay has not been switched on.')
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <p className="ap-pitch">
        {method === 'ach'
          ? `Your bank details are saved by Stripe, not by HomeHive. We'll start each transfer ` +
            `${ACH_LEAD_DAYS} days before your rent is due — transfers take ${ACH_CLEARING_WINDOW}, ` +
            `so the money reaches your landlord by the due date.`
          : `Your card is saved by Stripe, not by HomeHive. We'll charge it on each rent due date.`}
      </p>

      <PaymentElement />

      {err && <div className="ap-err" style={{ marginTop: 12 }}>{err}</div>}

      <div className="tp-hint" style={{ marginTop: 12 }}>
        By switching auto-pay on you authorise HomeHive to collect your rent using these details
        until{endsOn ? <> <strong>{fmtPolicyDate(endsOn)}</strong>,</> : null} you turn auto-pay off.
        Only rent is ever collected this way.
      </div>

      <div className="ap-setup-a">
        <button type="submit" className="tp-btn tp-btn-primary sm" disabled={!stripe || saving}>
          {saving ? 'Switching on…' : 'Switch auto-pay on'}
        </button>
        <button type="button" className="tp-btn tp-btn-ghost sm" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  )
}
