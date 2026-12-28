'use client'

/**
 * "List your place" — the supply-side intake form.
 *
 * This replaces the thing students actually do today, which is post
 * "SUBLEASE — my room in a 4bd, $650/mo, utilities included, Feb–Aug, girls
 * only, DM me" into a Facebook group at 1am. That post works because it costs
 * nothing, asks for no account, and is written in the poster's own words. So
 * this form holds to the same bargain for as long as it possibly can, and
 * every decision below follows from it:
 *
 *   • No login to write it. The form does not know who you are and does not
 *     ask until the last screen, where it asks for a name and an email — which
 *     is also the address the listing is tied to and the account is made from.
 *   • It publishes on submit. Since Dec 2026 the last screen is not a
 *     to-do list, it is the live listing: the route provisions an account from
 *     that email, publishes the listing against it, and this screen hands back
 *     the URL plus a code box to finish the account with. The old order —
 *     draft, email, signup, callback, claim — put three redirects between a
 *     finished listing and the students it was written for, and every one of
 *     them leaked people.
 *   • It never claims more than happened. A screen that says "live" when the
 *     publish failed is the worst outcome this flow can produce, worse than
 *     not finishing at all, so the live screen renders only on a `slug` the
 *     server actually returned. Everything else falls back to the draft screen
 *     and says plainly that students cannot see it yet.
 *   • Tap, don't type. Phone-first: big targets, chips instead of dropdowns (a
 *     <select> on iOS is a modal wheel, the slowest control on the device),
 *     one idea per screen, numbers as chips because every answer is 1–5.
 *   • The progress bar is honest. It counts eight screens because there are
 *     eight, the last one included — hiding it until the end is how a form
 *     earns the "bait and switch" reply it will then get on Reddit.
 *   • It asks the two bedroom numbers separately. "How many bedrooms does the
 *     whole place have" and "how many are you renting out" are different
 *     questions, and the old landlord wizard asked only the second for a
 *     sublease — so every single-room sublease on the platform was stored as a
 *     one-bedroom home. See listingDrafts.ts.
 *
 * Validation is mirrored server-side in src/app/api/listing-drafts/route.ts,
 * which is the copy that counts — the shared `validateDraft()` only exists to
 * keep somebody from reaching the end and being told no.
 */

import { Suspense, useState, useMemo, useRef, useEffect } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { getAnonId, getSessionId } from '@/lib/visitorId'
import { DEFAULT_CODE_LENGTH, normalizeCodeLength, sanitizeCode } from '@/lib/authCode'
import { PLANS, PLAN_ORDER, formatMonthly, formatPropertyLimit, type PlanTier } from '@/lib/landlordPlans'
import {
  POST_KINDS, PLACE_TYPES, ROOM_SHARES, FURNISHED_OPTIONS, GENDER_PREFERENCES,
  COMMUTE_MODES, COMMUTE_MINUTE_CHIPS, LEASE_LENGTHS, PETS_OPTIONS,
  LANDLORD_APPROVALS, CONTACT_PREFS, AMENITY_CHIPS,
  EMPTY_DRAFT, validateDraft, summarizeDraft, suggestTitle,
  isPartialPost, isTenantPost, hasFixedTerm,
  stepsFor, STEP_TITLE, STEP_SUB,
  type DraftInput, type PostKind, type StepId, type Option,
} from '@/lib/listingDrafts'
import { SERVICE_CITIES, SERVICE_AREA_LABEL, serviceCityOf } from '@/lib/serviceArea'

// ── WHAT THE PUBLISH SCREEN RENDERS ──────────────────────────────────────────

type SaveResponse = {
  success: true
  token: string
  title: string
  summary: string
  emailSent: boolean
  suggestedPlan: PlanTier
  /** True only when a `properties` row exists and students can see it. */
  published: boolean
  /** The live listing. Null on the fallback path — never guessed from the title. */
  slug: string | null
  listingUrl: string | null
  /** Whether that email already had an account, which changes what the code does. */
  accountExisted: boolean
  /** Why it is still a draft: 'limit_reached', 'no_account', … */
  publishBlockedBy: string | null
}

/** A draft picked back up from an email link. */
type ResumedDraft = {
  status: 'draft' | 'abandoned' | 'claimed'
  token?: string
  title: string | null
  summary?: string
  email?: string | null
  intendedPlan?: PlanTier | null
  propertySlug?: string | null
}

// ── CONTROLS ─────────────────────────────────────────────────────────────────

function Chip({ label, selected, onClick, wide }: {
  label: string; selected: boolean; onClick: () => void; wide?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`lyp-chip${selected ? ' is-on' : ''}${wide ? ' is-wide' : ''}`}
    >
      {label}
    </button>
  )
}

/** A big tappable card — used for the one question that decides the rest. */
function BigCard({ glyph, label, hint, selected, onClick }: {
  glyph?: string; label: string; hint?: string; selected: boolean; onClick: () => void
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className={`lyp-card${selected ? ' is-on' : ''}`}>
      {glyph && <span className="lyp-card-glyph" aria-hidden="true">{glyph}</span>}
      <span className="lyp-card-text">
        <span className="lyp-card-label">{label}</span>
        {hint && <span className="lyp-card-hint">{hint}</span>}
      </span>
      <span className="lyp-card-tick" aria-hidden="true">✓</span>
    </button>
  )
}

function Field({ label, hint, error, children }: {
  label: string; hint?: string; error?: string; children: React.ReactNode
}) {
  return (
    <div className="lyp-field">
      <div className="lyp-label">{label}</div>
      {hint && <div className="lyp-hint">{hint}</div>}
      {children}
      {error && <div className="lyp-field-err">{error}</div>}
    </div>
  )
}

/** A yes/no, as two chips. Never a checkbox — too small a target on a phone. */
function YesNo({ value, onChange, yes = 'Yes', no = 'No' }: {
  value: boolean | null; onChange: (v: boolean) => void; yes?: string; no?: string
}) {
  return (
    <div className="lyp-chips">
      <Chip label={yes} selected={value === true} onClick={() => onChange(true)} />
      <Chip label={no} selected={value === false} onClick={() => onChange(false)} />
    </div>
  )
}

/** One of a closed set, as chips. */
function Chips<T extends string>({ options, value, onChange }: {
  options: readonly Option<T>[]; value: T | null; onChange: (v: T) => void
}) {
  return (
    <div className="lyp-chips">
      {options.map(o => (
        <Chip key={o.value} label={o.label} selected={value === o.value} onClick={() => onChange(o.value)} />
      ))}
    </div>
  )
}

/**
 * A count, as chips rather than a number input.
 *
 * Every count this form asks for is between zero and about six, and a numeric
 * keypad on a phone is a keyboard that covers the question. The last chip is a
 * "+" that reveals a real input, so an eight-bedroom house is still sayable.
 */
function CountChips({ value, onChange, min = 1, max = 6, suffix = '' }: {
  value: number | null; onChange: (v: number | null) => void
  min?: number; max?: number; suffix?: string
}) {
  const span = Array.from({ length: max - min + 1 }, (_, i) => min + i)
  const isOver = value != null && value > max
  const [typing, setTyping] = useState(isOver)

  return (
    <div className="lyp-chips">
      {span.map(n => (
        <Chip
          key={n}
          label={`${n}${suffix}`}
          selected={!typing && value === n}
          onClick={() => { setTyping(false); onChange(n) }}
        />
      ))}
      {typing ? (
        <input
          type="number"
          inputMode="numeric"
          min={max + 1}
          max={20}
          autoFocus
          className="lyp-input is-tiny"
          placeholder={`${max + 1}+`}
          value={value != null && value > max ? value : ''}
          onChange={e => {
            const n = Number.parseInt(e.target.value, 10)
            onChange(Number.isFinite(n) ? n : null)
          }}
        />
      ) : (
        <Chip label={`${max}+`} selected={false} onClick={() => { setTyping(true); onChange(null) }} />
      )}
    </div>
  )
}

// ── THE NEXT TWELVE MONTHS, AS CHIPS ─────────────────────────────────────────

/**
 * Move-in options as months rather than a date picker.
 *
 * Nobody writing a sublease thinks "2027-01-01"; they think "January". The
 * value is the first of the month, which is when almost every student lease
 * starts anyway, and the exact-date input beside it covers the minority who
 * have a real date. Same component logic as the /looking form, for the same
 * reason.
 */
function monthChips(count = 12): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = []
  const now = new Date()
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    const month = String(d.getMonth() + 1).padStart(2, '0')
    out.push({
      value: `${d.getFullYear()}-${month}-01`,
      label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
    })
  }
  return out
}

// ── THE LIVE SCREEN ──────────────────────────────────────────────────────────

/**
 * Where the form ends when the listing published: on the listing itself.
 *
 * Two things matter about the order here, and they are the whole screen:
 *
 *   1. The first thing they read is that it is live, with a link to it. They
 *      came to post a room; it is posted. Nothing is asked of them before they
 *      are told that.
 *   2. The account is finished in a code box ON THIS SCREEN, not behind a link
 *      to /signup. The listing is already theirs — the code is what lets them
 *      into the portal to edit it, add photos and read inquiries — so bouncing
 *      them to a signup form with a role picker would be asking them to prove
 *      something that has already happened.
 *
 * The code is requested once, on mount, with `mode: 'login'`: the account was
 * provisioned server-side in the same request that published the listing, so
 * there is nothing left to create, and a signup-mode request would come back
 * 409. Verification is the same `verifyOtp` the signup form uses — one auth
 * path for the whole product. supabase-js is imported lazily so a prerendered
 * public page does not carry an auth client in its first chunk.
 */
function LiveScreen({ saved, email, onRestart }: {
  saved: SaveResponse & { slug: string }; email: string; onRestart: () => void
}) {
  const [code, setCode] = useState('')
  const [codeLength, setCodeLength] = useState(DEFAULT_CODE_LENGTH)
  const [sending, setSending] = useState(true)
  const [sendError, setSendError] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const requested = useRef(false)
  const codeRef = useRef<HTMLInputElement | null>(null)

  const listingPath = `/homes/${saved.slug}`

  const requestCode = async (isResend = false) => {
    setSending(true)
    setSendError(null)
    try {
      const res = await fetch('/api/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, mode: 'login', purpose: 'finish_listing' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSendError(data.error || 'We could not send your code. Try again in a moment.')
        return
      }
      setCodeLength(normalizeCodeLength(data.codeLength))
      setCooldown(30)
      if (isResend) setVerifyError(null)
    } catch {
      setSendError('We could not reach the server. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  // Once, on mount. The ref — not the dependency array — is what stops React's
  // development double-effect mailing two codes and tripping the 30s throttle
  // on the first one.
  useEffect(() => {
    if (requested.current) return
    requested.current = true
    void requestCode()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setInterval(() => setCooldown(c => (c <= 1 ? 0 : c - 1)), 1000)
    return () => clearInterval(t)
  }, [cooldown])

  const verify = async () => {
    if (code.length < codeLength) {
      setVerifyError(`Enter the ${codeLength}-digit code from your email.`)
      return
    }
    setVerifying(true)
    setVerifyError(null)
    try {
      const { supabase } = await import('@/lib/supabase')
      const { data, error } = await supabase.auth.verifyOtp({
        email, token: code, type: 'email',
      })
      if (error || !data.user) {
        const msg = error?.message?.toLowerCase() || ''
        setVerifyError(
          msg.includes('expired') || msg.includes('invalid')
            ? 'That code is invalid or expired. Send a new one below.'
            : msg.includes('too many') || msg.includes('rate limit')
              ? 'Too many attempts. Wait a few minutes and try again.'
              : 'That code is not right. Double-check and try again.',
        )
        return
      }
      // Into the portal, at the listing they just published. A full navigation
      // rather than a router push: the session cookie was only just written,
      // and the portal shell reads it on the server.
      window.location.href = `/landlord/listings/${saved.slug}?claimed=1`
    } catch {
      setVerifyError('We could not reach the server. Try that code again.')
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div className="lyp-done">
      <div className="lyp-done-head">
        <div className="lyp-done-tick is-live" aria-hidden="true">✓</div>
        <h1 className="lyp-done-h1">It&rsquo;s <em>live</em>.</h1>
        <p className="lyp-done-sub">
          Students can find your place right now — posting it cost nothing and there is no
          review queue. We tied it to <strong>{email}</strong>.
        </p>
      </div>

      <div className="lyp-draft-card is-live">
        <div className="lyp-draft-tag is-live">Live listing</div>
        <div className="lyp-draft-name">{saved.title}</div>
        {saved.summary && <div className="lyp-draft-sum">{saved.summary}</div>}
        <div className="lyp-cta-row" style={{ marginTop: 14 }}>
          <a href={listingPath} className="lyp-btn is-primary" target="_blank" rel="noopener">
            See it the way students do →
          </a>
        </div>
      </div>

      <section className="lyp-group">
        <h2 className="lyp-group-h">
          {saved.accountExisted
            ? 'Sign in to manage it'
            : 'One code finishes your account'}
        </h2>
        <p className="lyp-group-note">
          {saved.accountExisted
            ? <>That email already has a HomeHive account and the listing is in it. Enter the code
              we just sent to <strong>{email}</strong> to open it.</>
            : <>We made your account from <strong>{email}</strong> — no password to invent.
              Enter the 6-digit code we just sent there to confirm it and get into your portal,
              where you add photos, edit the listing and read your inquiries.</>}
        </p>

        <div className="lyp-code-row">
          <input
            ref={codeRef}
            className="lyp-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label={`${codeLength}-digit code`}
            placeholder={'0'.repeat(codeLength)}
            value={code}
            onChange={e => {
              setCode(sanitizeCode(e.target.value, codeLength))
              setVerifyError(null)
            }}
            onKeyDown={e => { if (e.key === 'Enter') void verify() }}
          />
          <button
            type="button"
            className="lyp-btn is-primary"
            onClick={() => void verify()}
            disabled={verifying || code.length < codeLength}
          >
            {verifying ? 'Checking…' : 'Confirm & open my portal →'}
          </button>
        </div>

        {(verifyError || sendError) && (
          <div className="lyp-error" role="alert">{verifyError || sendError}</div>
        )}

        <p className="lyp-fine">
          {sending ? 'Sending your code…' : `Code sent to ${email}.`}{' '}
          <button
            type="button"
            className="lyp-btn is-text"
            onClick={() => void requestCode(true)}
            disabled={sending || cooldown > 0}
          >
            {cooldown > 0 ? `Send another in ${cooldown}s` : 'Send another code'}
          </button>
          <br />
          Not urgent — your listing stays live either way. You can do this from{' '}
          <Link href="/login">the sign-in page</Link> whenever you like.
        </p>
      </section>

      <PlanStrip saved={saved} />

      <div className="lyp-done-foot">
        <Link href="/homes" className="lyp-btn is-ghost">See what else is listed near ASU</Link>
        <button type="button" onClick={onRestart} className="lyp-btn is-text">List another place</button>
      </div>
    </div>
  )
}

/**
 * What costs money, under what does not.
 *
 * Shown on both end screens, and on neither of them does it gate anything: the
 * listing is free and already live. Starter is preselected because one
 * property is what almost everybody arriving here has, and the choice is
 * recorded as a preference so that a drop-off between "chose Growth" and
 * "paid" is a number we can see.
 */
function PlanStrip({ saved }: { saved: SaveResponse }) {
  const [plan, setPlan] = useState<PlanTier>(saved.suggestedPlan)

  const choose = (tier: PlanTier) => {
    setPlan(tier)
    fetch(`/api/listing-drafts/${encodeURIComponent(saved.token)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: tier }),
    }).catch(() => { /* a preference, not a transaction */ })
  }

  return (
    <section className="lyp-group">
      <h2 className="lyp-group-h">Later — when a student inquires</h2>
      <p className="lyp-group-note">
        Your free listing collects real inquiries and we email you about every one, with the
        student&rsquo;s name, email and phone masked. A plan unlocks those details and the rest of
        the portal — screening, tours, leases, rent collection. Priced by how many properties
        you list, nothing else. Cancel any time.
      </p>

      <div className="lyp-plans">
        {PLAN_ORDER.map(tier => {
          const def = PLANS[tier]
          return (
            <button
              key={tier}
              type="button"
              onClick={() => choose(tier)}
              aria-pressed={plan === tier}
              className={`lyp-plan${plan === tier ? ' is-on' : ''}`}
            >
              <div className="lyp-plan-top">
                <span className="lyp-plan-name">{def.name}</span>
                {tier === saved.suggestedPlan && <span className="lyp-plan-flag">Fits one place</span>}
              </div>
              <div className="lyp-plan-price">{formatMonthly(def.priceCents)}</div>
              <div className="lyp-plan-limit">
                {formatPropertyLimit(def.propertyLimit)} propert{def.propertyLimit === 1 ? 'y' : 'ies'} unlocked
              </div>
              <div className="lyp-plan-audience">{def.audience}</div>
              <span className="lyp-plan-tick" aria-hidden="true">✓</span>
            </button>
          )
        })}
      </div>

      <p className="lyp-fine">
        Nothing here charges a card. {PLANS[plan].name} is the one your place fits today; you
        start it from your dashboard whenever the first inquiry is worth answering.
      </p>
    </section>
  )
}

// ── THE PUBLISH SCREEN (THE FALLBACK) ────────────────────────────────────────

/**
 * Where the form ends when the listing could NOT be published: a saved draft,
 * and the signup → claim path that used to be the only one.
 *
 * Reached in three cases, all of them rare: an account already at its property
 * ceiling (the only legitimate one — publishing a fourth free listing is the
 * thing the free tier does not do), a deployment with no service-role key, and
 * a database error on the property insert. `publishBlockedBy` says which, and
 * the screen says the true thing in each case.
 *
 * What it must never do is imply the listing is live. The heading, the card
 * tag and the first line all say the opposite, in those words, because a
 * person who closes this tab believing they have posted their room will wait a
 * week for messages that were never coming.
 */
function PublishScreen({ saved, email, onRestart }: {
  saved: SaveResponse; email: string; onRestart: () => void
}) {
  const claimPath = `/landlord/listings/claim?draft=${encodeURIComponent(saved.token)}&plan=${saved.suggestedPlan}`
  const signupHref =
    `/signup?role=landlord&next=${encodeURIComponent(claimPath)}` +
    (email ? `&email=${encodeURIComponent(email)}` : '')
  const loginHref = `/login?next=${encodeURIComponent(claimPath)}`

  // The one blocked case with its own answer: they own as many places as a
  // free account may, so the next step is their plan, not another account.
  const atLimit = saved.publishBlockedBy === 'limit_reached'

  return (
    <div className="lyp-done">
      <div className="lyp-done-head">
        <div className="lyp-done-tick" aria-hidden="true">✓</div>
        <h1 className="lyp-done-h1">Saved. <em>One step from live.</em></h1>
        <p className="lyp-done-sub">
          {atLimit
            ? <>We have your listing written down and <strong>nobody can see it yet</strong>.
              That email is already using every listing a free account gets, so this one
              publishes as soon as you open it from your dashboard.</>
            : <>We have your listing written down and <strong>nobody can see it yet</strong>.
              Sign in with that email and it publishes to students straight away — free, no card,
              no review queue.</>}
        </p>
      </div>

      <div className="lyp-draft-card">
        <div className="lyp-draft-tag">Your draft — not published</div>
        <div className="lyp-draft-name">{saved.title}</div>
        {saved.summary && <div className="lyp-draft-sum">{saved.summary}</div>}
        <div className="lyp-draft-note">
          {saved.emailSent
            ? <>A copy and a link back to it are on their way to <strong>{email}</strong>.</>
            : <>Keep this tab open — we could not send the confirmation email. Write to{' '}
              <a href="mailto:hello@homehive.live">hello@homehive.live</a> if you lose it.</>}
        </div>
      </div>

      <section className="lyp-group">
        <h2 className="lyp-group-h">
          {atLimit ? 'Sign in and publish it' : 'Make your account, and it goes live'}
        </h2>
        <p className="lyp-group-note">
          Email and a 6-digit code. No password to invent, no card. Your draft comes with you
          and publishes to students as soon as you are in.
        </p>
        <div className="lyp-cta-row">
          <a href={atLimit ? loginHref : signupHref} className="lyp-btn is-primary">
            {atLimit ? 'Sign in & publish →' : 'Create account & publish — free →'}
          </a>
          <a href={atLimit ? signupHref : loginHref} className="lyp-btn is-ghost">
            {atLimit ? 'Use a different email' : 'I already have an account'}
          </a>
        </div>
        <p className="lyp-fine">
          Photos, the exact address and the description are all editable afterwards — the draft
          is a starting point, not a commitment. You can keep up to three places listed for free.
        </p>
      </section>

      <PlanStrip saved={saved} />

      <div className="lyp-done-foot">
        <Link href="/homes" className="lyp-btn is-ghost">See what else is listed near ASU</Link>
        <button type="button" onClick={onRestart} className="lyp-btn is-text">List another place</button>
      </div>
    </div>
  )
}

// ── THE FORM ─────────────────────────────────────────────────────────────────

/**
 * `?kind=` — the home page's shortcut chips, and any link that already knows
 * what somebody is posting.
 *
 * It pre-answers the one question that shapes the rest and opens on step 2,
 * which is the point of the chips: somebody who clicked "Sublease my place"
 * has answered question one, and being asked it again is the site not
 * listening. An unrecognised value is ignored rather than errored.
 */
function prefillKind(raw: string | null): PostKind | null {
  if (!raw) return null
  return POST_KINDS.some(o => o.value === raw) ? (raw as PostKind) : null
}

export default function ListYourPlaceClient() {
  return (
    // useSearchParams needs a boundary for this page to stay statically
    // rendered; without it the whole route opts into dynamic rendering and the
    // first screen of the form waits on the server.
    <Suspense fallback={null}>
      <ListYourPlaceForm />
    </Suspense>
  )
}

function ListYourPlaceForm() {
  const params = useSearchParams()
  const kindParam = useMemo(() => prefillKind(params.get('kind')), [params])
  const draftParam = params.get('draft')

  const [form, setForm] = useState<DraftInput>(() =>
    kindParam ? { ...EMPTY_DRAFT, post_kind: kindParam } : EMPTY_DRAFT)
  const [index, setIndex] = useState(kindParam ? 1 : 0)
  const [touched, setTouched] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<SaveResponse | null>(null)
  const [resumed, setResumed] = useState<ResumedDraft | null>(null)
  const topRef = useRef<HTMLDivElement | null>(null)

  const steps = useMemo(() => stepsFor(form.post_kind), [form.post_kind])
  const step: StepId = steps[Math.min(index, steps.length - 1)]
  const isLast = index === steps.length - 1
  // Eight screens, and the eighth is the payment one. Counting it is the only
  // honest thing for the bar to do: it is a screen they will see.
  const totalScreens = steps.length + 1

  const partial = isPartialPost(form.post_kind)
  const tenant = isTenantPost(form.post_kind)
  const fixedTerm = hasFixedTerm(form.post_kind)
  const months = useMemo(() => monthChips(), [])

  const set = <K extends keyof DraftInput>(key: K, value: DraftInput[K]) => {
    setForm(f => ({ ...f, [key]: value }))
    setFieldErrors(e => {
      if (!(key in e)) return e
      const n = { ...e }; delete n[key as string]; return n
    })
  }

  const toggleAmenity = (value: string) =>
    setForm(f => ({
      ...f,
      amenities: f.amenities.includes(value)
        ? f.amenities.filter(v => v !== value)
        : [...f.amenities, value],
    }))

  // ── Resume from an email link ──────────────────────────────────────────────
  // The draft is read back by token and dropped straight onto the publish
  // screen. Re-rendering nine screens of answers they already gave would be
  // the site asking them to do the work twice; what they came back for is the
  // plan and the account.
  useEffect(() => {
    if (!draftParam) return
    let alive = true
    ;(async () => {
      try {
        const res = await fetch(`/api/listing-drafts/${encodeURIComponent(draftParam)}`)
        const json = await res.json()
        if (!alive) return
        if (!res.ok) { setError(json?.error || 'We could not find that draft.'); return }
        setResumed(json as ResumedDraft)
        if (json.status === 'draft' && json.token) {
          setSaved({
            success: true,
            token: json.token,
            title: json.title || 'Your listing',
            summary: json.summary || '',
            // Already emailed when the draft was first saved; claiming it was
            // just sent again would be a second, false, claim.
            emailSent: true,
            suggestedPlan: (json.intendedPlan as PlanTier) || 'starter',
            // A row that comes back as `draft` is one the instant publish
            // could not finish. The claim path is what is left, so this
            // reopens on the fallback screen — never on "it's live".
            published: false,
            slug: null,
            listingUrl: null,
            accountExisted: false,
            publishBlockedBy: null,
          })
          if (json.email) setForm(f => ({ ...f, email: json.email }))
        }
      } catch {
        if (alive) setError('We could not reach the server. Try that link again.')
      }
    })()
    return () => { alive = false }
  }, [draftParam])

  // Each step scrolls its own heading into view. Without this, advancing on a
  // phone leaves you looking at the middle of the next question with the
  // heading off-screen above you.
  useEffect(() => {
    if (!touched) return
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [index, touched])

  /**
   * What blocks THIS step.
   *
   * `validateDraft()` is the whole form's rules; a step may only be blocked by
   * the rules about fields it actually shows. Checking the lot on every step
   * would stop somebody on screen two over a missing email, which is both
   * confusing and unfixable from where they are standing.
   */
  const FIELDS_BY_STEP: Record<StepId, string[]> = {
    kind: ['post_kind'],
    space: ['total_bedrooms', 'bedrooms_offered'],
    where: ['address', 'city'],
    money: ['rent'],
    // Both ends of the term. A sublease that cannot say when it starts is
    // as unanswerable as one that cannot say when it ends, and only the
    // second half was ever required here.
    dates: ['available_from', 'term_end'],
    details: [],
    you: ['first_name', 'email'],
  }

  const blockers = (): Record<string, string> => {
    const all = validateDraft(form)
    const mine = FIELDS_BY_STEP[step]
    const out: Record<string, string> = {}
    for (const k of mine) if (all[k]) out[k] = all[k]
    return out
  }

  const advance = () => {
    const bad = blockers()
    if (Object.keys(bad).length > 0) {
      setFieldErrors(bad)
      setError(Object.values(bad)[0])
      return
    }
    setFieldErrors({})
    setError(null)
    setTouched(true)
    setIndex(i => Math.min(i + 1, steps.length - 1))
  }

  const back = () => {
    setError(null)
    setTouched(true)
    setIndex(i => Math.max(0, i - 1))
  }

  /** Picking the one question that shapes the rest moves on by itself. */
  const pickKind = (k: PostKind) => {
    setForm(f => ({
      ...f,
      post_kind: k,
      // The kind already said whether a tenant or an owner is posting, so the
      // form never asks. A whole-place or by-room post is an owner's.
      posted_as: isTenantPost(k) ? 'student' : 'owner',
    }))
    setError(null)
    setTouched(true)
    setIndex(1)
  }

  const submit = async () => {
    const all = validateDraft(form)
    if (Object.keys(all).length > 0) {
      setFieldErrors(all)
      setError(Object.values(all)[0])
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/listing-drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim() || null,
          email: form.email.trim(),
          title: form.title.trim() || null,
          available_from: form.available_from || null,
          term_end: form.term_end || null,
          // Stitches this listing into the same visitor journey as the
          // browsing that preceded it — same identity columns as
          // property_page_views and housing_requests.
          anonymous_id: getAnonId() || null,
          session_id: getSessionId() || null,
          utm_source: localStorage.getItem('utm_source') || null,
          referrer: document.referrer || localStorage.getItem('utm_referrer') || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json?.error || 'Something went wrong. Please try again.')
        return
      }
      setSaved(json as SaveResponse)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      setError('We could not reach the server. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const restart = () => {
    setSaved(null); setResumed(null); setForm(EMPTY_DRAFT)
    setIndex(0); setTouched(false); setError(null); setFieldErrors({})
  }

  // ── A draft that is already a listing ─────────────────────────────────────
  if (resumed?.status === 'claimed') {
    return (
      <main className="lyp">
        <div className="lyp-wrap">
          <div className="lyp-done">
            <div className="lyp-done-head">
              <div className="lyp-done-tick" aria-hidden="true">✓</div>
              <h1 className="lyp-done-h1">That one is <em>already published</em></h1>
              <p className="lyp-done-sub">
                {resumed.title ? <><strong>{resumed.title}</strong> is </> : 'It is '}
                a listing on your account now, so there is nothing left to do here.
              </p>
            </div>
            <div className="lyp-cta-row">
              {resumed.propertySlug && (
                <Link href={`/homes/${resumed.propertySlug}`} className="lyp-btn is-primary">
                  See the listing →
                </Link>
              )}
              <Link href="/landlord/listings" className="lyp-btn is-ghost">Open my listings</Link>
            </div>
            <div className="lyp-done-foot">
              <button type="button" onClick={restart} className="lyp-btn is-text">List another place</button>
            </div>
          </div>
        </div>
        <ListYourPlaceStyles />
      </main>
    )
  }

  if (saved) {
    return (
      <main className="lyp">
        <div className="lyp-prog" role="progressbar" aria-valuemin={1} aria-valuemax={totalScreens} aria-valuenow={totalScreens}>
          <div className="lyp-prog-bar" style={{ width: '100%' }} />
          <div className="lyp-prog-meta">
            <span>Step {totalScreens} of {totalScreens}</span>
            <span className="lyp-prog-name">{saved.published ? 'Live' : 'Publish'}</span>
          </div>
        </div>
        <div className="lyp-wrap">
          {/* The live screen renders only on a slug the server returned. A
              listing that did not publish must never be shown as one that
              did. */}
          {saved.published && saved.slug
            ? <LiveScreen
                saved={{ ...saved, slug: saved.slug }}
                email={(resumed?.email || form.email).trim()}
                onRestart={restart}
              />
            : <PublishScreen
                saved={saved}
                email={(resumed?.email || form.email).trim()}
                onRestart={restart}
              />}
        </div>
        <ListYourPlaceStyles />
      </main>
    )
  }

  const suggestedTitle = suggestTitle(form)
  const reviewLine = summarizeDraft(form)

  return (
    <main className="lyp">
      {/* The progress bar. Counts the payment screen too, so the end of the
          form is visible from the first screen rather than sprung at the end. */}
      <div className="lyp-prog" role="progressbar" aria-valuemin={1} aria-valuemax={totalScreens} aria-valuenow={index + 1}>
        <div className="lyp-prog-bar" style={{ width: `${((index + 1) / totalScreens) * 100}%` }} />
        <div className="lyp-prog-meta">
          <span>Step {index + 1} of {totalScreens}</span>
          <span className="lyp-prog-name">{STEP_TITLE[step]}</span>
        </div>
      </div>

      <div className="lyp-wrap">
        <div ref={topRef} className="lyp-anchor" />

        <header className="lyp-head">
          {index === 0 && (
            <div className="lyp-eyebrow">Free to write · no account yet · about 2 minutes</div>
          )}
          <h1 className="lyp-h1">{STEP_TITLE[step]}</h1>
          <p className="lyp-sub">{STEP_SUB[step]}</p>
        </header>

        {/* ── STEP: KIND ──────────────────────────────────────────────────── */}
        {step === 'kind' && (
          <>
            <div className="lyp-cards">
              {POST_KINDS.map(o => (
                <BigCard
                  key={o.value}
                  glyph={o.glyph}
                  label={o.label}
                  hint={o.hint}
                  selected={form.post_kind === o.value}
                  onClick={() => pickKind(o.value)}
                />
              ))}
            </div>
            <p className="lyp-fine">
              Writing it is free and nothing publishes by itself. You will see exactly what
              publishing costs at the end, before you make an account.
            </p>
          </>
        )}

        {/* ── STEP: SPACE ─────────────────────────────────────────────────── */}
        {step === 'space' && (
          <>
            <Field label="What kind of place is it?">
              <Chips options={PLACE_TYPES} value={form.place_type} onChange={v => set('place_type', v)} />
            </Field>

            {/* The two numbers. Asked separately, in this order, with the
                whole-place one first — because the answer to "how many are you
                renting out" only means something once the size is known. */}
            <Field
              label="How many bedrooms does the whole place have?"
              hint="The whole unit, including rooms that are not for rent."
              error={fieldErrors.total_bedrooms}
            >
              <CountChips
                value={form.total_bedrooms}
                onChange={v => {
                  set('total_bedrooms', v)
                  // Offering more rooms than exist is the typo this form is
                  // most likely to collect. Clamp as they type rather than
                  // arguing with them two screens later.
                  if (v != null && form.bedrooms_offered != null && form.bedrooms_offered > v) {
                    set('bedrooms_offered', v)
                  }
                }}
                min={0}
                max={6}
              />
            </Field>

            {partial && (
              <Field
                label="How many of those are you renting out?"
                hint={form.post_kind === 'room_in_my_place'
                  ? 'Usually one — your room, or the spare.'
                  : 'Just your spot, or more than one.'}
                error={fieldErrors.bedrooms_offered}
              >
                <CountChips
                  value={form.bedrooms_offered}
                  onChange={v => set('bedrooms_offered', v)}
                  min={1}
                  max={Math.max(1, Math.min(form.total_bedrooms ?? 6, 6))}
                />
              </Field>
            )}

            <Field label="Bathrooms">
              <div className="lyp-chips">
                {[1, 1.5, 2, 2.5, 3, 3.5, 4].map(n => (
                  <Chip
                    key={n}
                    label={Number.isInteger(n) ? String(n) : n.toFixed(1)}
                    selected={form.bathrooms === n}
                    onClick={() => set('bathrooms', n)}
                  />
                ))}
              </div>
            </Field>

            {partial && (
              <>
                <Field label="Private or shared bedroom?">
                  <Chips
                    options={ROOM_SHARES.filter(o => o.value !== 'entire_place')}
                    value={form.room_share}
                    onChange={v => set('room_share', v)}
                  />
                </Field>
                <Field label="Own bathroom?" hint="The first thing anyone asks.">
                  <YesNo
                    value={form.private_bathroom}
                    onChange={v => set('private_bathroom', v)}
                    yes="Private bathroom"
                    no="Shared bathroom"
                  />
                </Field>
              </>
            )}

            <Field label="Furnished?">
              <Chips options={FURNISHED_OPTIONS} value={form.furnished} onChange={v => set('furnished', v)} />
            </Field>

            {partial && (
              <>
                <Field
                  label="How many people are already living there?"
                  hint="Staying put after the new person moves in."
                >
                  <CountChips
                    value={form.roommates_staying}
                    onChange={v => set('roommates_staying', v)}
                    min={0}
                    max={5}
                  />
                </Field>

                {/* The sentence that actually gets a reply. Students write it
                    unprompted in every Facebook post and no listing form has
                    ever had a box for it. */}
                <Field
                  label="Tell them about the roommates"
                  hint="The bit people really want to know. Skip it if you would rather not."
                >
                  <textarea
                    className="lyp-input lyp-textarea"
                    rows={3}
                    maxLength={600}
                    placeholder="e.g. Two of us, both juniors — pretty quiet during the week, clean, not a party house."
                    value={form.roommate_blurb}
                    onChange={e => set('roommate_blurb', e.target.value)}
                  />
                </Field>

                <Field label="Any preference on who moves in?" hint="Optional, and only ever shown as a preference.">
                  <Chips
                    options={GENDER_PREFERENCES}
                    value={form.gender_preference}
                    onChange={v => set('gender_preference', v)}
                  />
                </Field>
              </>
            )}
          </>
        )}

        {/* ── STEP: WHERE ─────────────────────────────────────────────────── */}
        {step === 'where' && (
          <>
            <Field
              label="Complex or building name"
              hint="If it has one. Students search by it more than by street."
            >
              <input
                className="lyp-input"
                maxLength={120}
                placeholder="e.g. The Vue on Apache"
                value={form.complex_name}
                onChange={e => set('complex_name', e.target.value)}
              />
            </Field>

            <Field
              label="Address or cross streets"
              hint="Cross streets are fine. You can sharpen it later — but one of these two is what puts your place on the map."
              error={fieldErrors.address}
            >
              <input
                className="lyp-input"
                maxLength={300}
                placeholder="e.g. Apache Blvd & Rural Rd, Tempe"
                value={form.address}
                onChange={e => set('address', e.target.value)}
              />
            </Field>

            {/* The service area, asked rather than inferred. Most posts on this
                form name a complex and never type a street line, and "The Vue
                on Apache" does not say which city it is in — so this is the
                only field that can. Three chips, because there are three
                cities and the answer is nearly always the first.

                Pre-answered when the typed location already names one: a line
                pasted as "…, Tempe, AZ 85281" has answered the question, and
                `validateDraft` accepts that answer without a tap. */}
            <Field
              label="Which city?"
              hint={`HomeHive lists ${SERVICE_AREA_LABEL} only — the three cities around the ASU Tempe campus.`}
              error={fieldErrors.city}
            >
              <div className="lyp-chips">
                {SERVICE_CITIES.map(city => (
                  <Chip
                    key={city}
                    label={city}
                    selected={(form.city ?? serviceCityOf(form.address) ?? serviceCityOf(form.complex_name)) === city}
                    onClick={() => set('city', city)}
                  />
                ))}
              </div>
            </Field>

            {/* Miles to campus is what every public surface sorts on, and
                nobody knows theirs. Asked as a commute and converted — see
                milesFromCommute(). */}
            <Field label="How do you usually get to campus?">
              <div className="lyp-chips">
                {COMMUTE_MODES.map(o => (
                  <Chip
                    key={o.value}
                    label={`${o.glyph ?? ''} ${o.label}`.trim()}
                    selected={form.commute_mode === o.value}
                    onClick={() => set('commute_mode', o.value)}
                  />
                ))}
              </div>
            </Field>

            {form.commute_mode && (
              <Field label="And how long does that take, door to door?">
                <div className="lyp-chips">
                  {COMMUTE_MINUTE_CHIPS.map(m => (
                    <Chip
                      key={m}
                      label={`${m} min`}
                      selected={form.commute_minutes === m}
                      onClick={() => set('commute_minutes', m)}
                    />
                  ))}
                </div>
              </Field>
            )}
          </>
        )}

        {/* ── STEP: MONEY ─────────────────────────────────────────────────── */}
        {step === 'money' && (
          <>
            <Field
              label={partial ? 'Rent per room, per month' : 'Rent per month'}
              hint={partial
                ? 'What one person pays. Not the whole-house rent.'
                : 'What the whole place goes for.'}
              error={fieldErrors.rent}
            >
              <div className="lyp-money">
                <span className="lyp-money-sign" aria-hidden="true">$</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className="lyp-input is-money"
                  placeholder={partial ? '650' : '2,400'}
                  value={form.rent ?? ''}
                  onChange={e => {
                    const n = Number.parseInt(e.target.value, 10)
                    set('rent', Number.isFinite(n) ? n : null)
                  }}
                />
                <span className="lyp-money-unit">/mo</span>
              </div>
            </Field>

            {/* "or best offer" is on half the posts this replaces. Hiding it
                does not make the price firmer, it moves the haggling to the
                first message. */}
            <Field label="Is the price negotiable?">
              <YesNo
                value={form.rent_negotiable}
                onChange={v => set('rent_negotiable', v)}
                yes="Open to offers"
                no="Firm"
              />
            </Field>

            <Field label="Are utilities included in that?">
              <YesNo
                value={form.utilities_included}
                onChange={v => set('utilities_included', v)}
                yes="Included"
                no="Paid separately"
              />
            </Field>

            {form.utilities_included === false && (
              <Field label="Roughly what do utilities run per month?" hint="Optional — a guess is better than nothing.">
                <div className="lyp-money">
                  <span className="lyp-money-sign" aria-hidden="true">$</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    className="lyp-input is-money"
                    placeholder="60"
                    value={form.utilities_estimate ?? ''}
                    onChange={e => {
                      const n = Number.parseInt(e.target.value, 10)
                      set('utilities_estimate', Number.isFinite(n) ? n : null)
                    }}
                  />
                </div>
              </Field>
            )}

            <Field label="Security deposit" hint="Optional. Leave blank if there isn't one.">
              <div className="lyp-money">
                <span className="lyp-money-sign" aria-hidden="true">$</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className="lyp-input is-money"
                  placeholder="500"
                  value={form.security_deposit ?? ''}
                  onChange={e => {
                    const n = Number.parseInt(e.target.value, 10)
                    set('security_deposit', Number.isFinite(n) ? n : null)
                  }}
                />
              </div>
            </Field>

            {/* The reason a sublease that has sat for three weeks finally
                moves. Worth a field of its own. */}
            <Field
              label="Offering anything to get it filled?"
              hint="Optional, and it works. People write this in bold."
            >
              <input
                className="lyp-input"
                maxLength={300}
                placeholder="e.g. I'll cover January's rent, or $200 off the first month"
                value={form.concession}
                onChange={e => set('concession', e.target.value)}
              />
            </Field>
          </>
        )}

        {/* ── STEP: DATES ─────────────────────────────────────────────────── */}
        {step === 'dates' && (
          <>
            <Field label="When can someone move in?" error={fieldErrors.available_from}>
              <div className="lyp-chips">
                {months.map(m => (
                  <Chip
                    key={m.value}
                    label={m.label}
                    selected={form.available_from === m.value}
                    onClick={() => set('available_from', m.value)}
                  />
                ))}
              </div>
              <input
                type="date"
                className="lyp-input is-date lyp-input--sp"
                value={form.available_from}
                onChange={e => set('available_from', e.target.value)}
                aria-label="Exact move-in date"
              />
            </Field>

            {fixedTerm && (
              <Field
                label={form.post_kind === 'sublease' ? 'When does the sublease end?' : 'When does the lease end?'}
                hint="The one thing every reply asks about. A post without it gets ignored."
                error={fieldErrors.term_end}
              >
                <input
                  type="date"
                  className="lyp-input is-date"
                  value={form.term_end}
                  onChange={e => set('term_end', e.target.value)}
                />
              </Field>
            )}

            <Field label="Flexible on the dates?">
              <YesNo
                value={form.date_flexible}
                onChange={v => set('date_flexible', v)}
                yes="Somewhat flexible"
                no="These dates"
              />
            </Field>

            <Field label="How long is the term?">
              <Chips options={LEASE_LENGTHS} value={form.lease_length} onChange={v => set('lease_length', v)} />
            </Field>
          </>
        )}

        {/* ── STEP: DETAILS ───────────────────────────────────────────────── */}
        {step === 'details' && (
          <>
            <Field
              label="Give it a title"
              hint="Optional — we will use the one below if you skip it."
            >
              <input
                className="lyp-input"
                maxLength={140}
                placeholder={suggestedTitle}
                value={form.title}
                onChange={e => set('title', e.target.value)}
              />
            </Field>

            <Field
              label="Describe it the way you would in a post"
              hint="Plain words beat a brochure. What is good about it, and what somebody should know."
            >
              <textarea
                className="lyp-input lyp-textarea"
                rows={5}
                maxLength={4000}
                placeholder={"e.g. Big corner room with a window seat, 10 min bike to campus on the canal path. Parking spot included. Kitchen is shared but we all cook at different times."}
                value={form.description}
                onChange={e => set('description', e.target.value)}
              />
            </Field>

            {tenant && (
              <Field
                label="Why are you leaving?"
                hint="Optional, and it helps more than you would think — it answers the question behind every cheap sublease."
              >
                <input
                  className="lyp-input"
                  maxLength={300}
                  placeholder="e.g. Studying abroad in the spring"
                  value={form.reason}
                  onChange={e => set('reason', e.target.value)}
                />
              </Field>
            )}

            <Field label="What does it come with?" hint="Tap everything that applies.">
              <div className="lyp-chips">
                {AMENITY_CHIPS.map(a => (
                  <Chip
                    key={a}
                    label={a}
                    wide
                    selected={form.amenities.includes(a)}
                    onClick={() => toggleAmenity(a)}
                  />
                ))}
              </div>
            </Field>

            <Field label="Pets?">
              <Chips options={PETS_OPTIONS} value={form.pets_allowed} onChange={v => set('pets_allowed', v)} />
            </Field>

            {/* Only a tenant needs their landlord's blessing. "Haven't asked
                yet" is the most useful answer we can collect, because the
                follow-up email can then tell them to go and ask. */}
            {tenant && (
              <Field
                label="Does your landlord have to approve it?"
                hint="An honest answer here saves a deal falling over later."
              >
                <Chips
                  options={LANDLORD_APPROVALS}
                  value={form.landlord_approval}
                  onChange={v => set('landlord_approval', v)}
                />
              </Field>
            )}

            <Field
              label="How many photos do you have ready?"
              hint="You add them after your account — listings with photos get almost all the replies."
            >
              <div className="lyp-chips">
                {[{ n: 0, l: 'None yet' }, { n: 3, l: 'A few' }, { n: 6, l: 'Half a dozen' }, { n: 12, l: 'Plenty' }].map(o => (
                  <Chip
                    key={o.n}
                    label={o.l}
                    selected={form.photo_count === o.n}
                    onClick={() => set('photo_count', o.n)}
                  />
                ))}
              </div>
            </Field>
          </>
        )}

        {/* ── STEP: YOU ───────────────────────────────────────────────────── */}
        {step === 'you' && (
          <>
            {/* The answers read back before anything is saved. The poster's own
                words are the best check that the form understood them, and the
                two bedroom numbers are the thing most worth checking. */}
            {reviewLine && (
              <div className="lyp-review">
                <div className="lyp-review-tag">What students will see</div>
                <div className="lyp-review-name">{form.title.trim() || suggestedTitle}</div>
                <div className="lyp-review-sum">{reviewLine}</div>
                <button type="button" className="lyp-btn is-text" onClick={() => { setTouched(true); setIndex(1) }}>
                  Change something
                </button>
              </div>
            )}

            <div className="lyp-row">
              <Field label="First name" error={fieldErrors.first_name}>
                <input
                  className="lyp-input"
                  maxLength={80}
                  autoComplete="given-name"
                  value={form.first_name}
                  onChange={e => set('first_name', e.target.value)}
                />
              </Field>
              <Field label="Last name" hint="Optional.">
                <input
                  className="lyp-input"
                  maxLength={80}
                  autoComplete="family-name"
                  value={form.last_name}
                  onChange={e => set('last_name', e.target.value)}
                />
              </Field>
            </div>

            <Field
              label="Email"
              hint="Your listing is tied to this address, and it becomes your login. We send the link to it."
              error={fieldErrors.email}
            >
              <input
                type="email"
                className="lyp-input"
                maxLength={200}
                autoComplete="email"
                inputMode="email"
                placeholder="you@asu.edu"
                value={form.email}
                onChange={e => set('email', e.target.value)}
              />
            </Field>

            <div className="lyp-row">
              <Field label="Phone" hint="Optional. Never shown publicly.">
                <input
                  type="tel"
                  className="lyp-input"
                  maxLength={40}
                  autoComplete="tel"
                  value={form.phone}
                  onChange={e => set('phone', e.target.value)}
                />
              </Field>
              <Field label="School" hint="Optional.">
                <input
                  className="lyp-input"
                  maxLength={120}
                  placeholder="e.g. ASU Tempe"
                  value={form.school}
                  onChange={e => set('school', e.target.value)}
                />
              </Field>
            </div>

            <Field label="How should renters reach you?">
              <Chips options={CONTACT_PREFS} value={form.preferred_contact} onChange={v => set('preferred_contact', v)} />
            </Field>

            <p className="lyp-fine">
              Pressing publish puts your listing in front of students straight away — free, no
              card, no review queue. We make your account from the email above and send a 6-digit
              code to confirm it; photos, the address and the wording are all editable afterwards,
              and you can take it down whenever you like.
            </p>
          </>
        )}

        {error && <div className="lyp-error" role="alert">{error}</div>}
      </div>

      {/* ── ACTION BAR ────────────────────────────────────────────────────── */}
      <div className="lyp-bar">
        <div className="lyp-bar-in">
          {index > 0
            ? <button type="button" onClick={back} className="lyp-btn is-ghost">Back</button>
            : <Link href="/for-landlords" className="lyp-btn is-text">How it works</Link>}

          {step !== 'kind' && (
            isLast ? (
              <button type="button" onClick={submit} disabled={submitting} className="lyp-btn is-primary">
                {submitting ? 'Publishing…' : 'Publish my listing — free →'}
              </button>
            ) : (
              <button type="button" onClick={advance} className="lyp-btn is-primary">Continue →</button>
            )
          )}
        </div>
      </div>

      <ListYourPlaceStyles />
    </main>
  )
}

// ── STYLES ───────────────────────────────────────────────────────────────────
// Scoped to `.lyp`, built on the public brand tokens so this page cannot drift
// from the rest of the marketing site. Gold is the action colour and never
// carries text on a light band — it is 1.6:1 on cream, so a gold button wears
// dark ink and gold is never used for a word on its own.

function ListYourPlaceStyles() {
  return (
    <style>{`
      .lyp { background: var(--hh-bg); min-height: 100vh; padding-bottom: 140px;
             font-family: var(--hh-font-ui, Geist, sans-serif); color: var(--hh-text); }

      /* ── PROGRESS ── */
      .lyp-prog { position: sticky; top: 0; z-index: 20; background: var(--hh-bg);
                  border-bottom: 1px solid var(--hh-border-faint); }
      .lyp-prog-bar { height: 4px; background: var(--hh-hive-800);
                      transition: width 0.35s cubic-bezier(.4,0,.2,1); }
      .lyp-prog-meta { display: flex; justify-content: space-between; align-items: center; gap: 12px;
                       max-width: 720px; margin: 0 auto; padding: 9px 16px;
                       font-size: 12px; font-weight: 600; color: var(--hh-text-muted); }
      .lyp-prog-name { color: var(--hh-hive-800); font-weight: 600;
                       overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

      .lyp-wrap { max-width: 720px; margin: 0 auto; padding: 0 16px; }
      .lyp-anchor { height: 1px; scroll-margin-top: 90px; }

      /* ── HEADINGS ── */
      .lyp-head { padding: 34px 0 26px; }
      .lyp-eyebrow { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: 0.08em;
                     text-transform: uppercase; color: var(--hh-honey-700);
                     background: var(--hh-honey-50); border: 1px solid var(--hh-honey-200);
                     border-radius: 100px; padding: 5px 13px; margin-bottom: 16px; }
      .lyp-h1 { font-family: var(--hh-font-display, Newsreader, serif); font-weight: 350;
                font-size: clamp(27px, 5.6vw, 40px); line-height: 1.1; letter-spacing: -0.025em;
                color: var(--hh-hive-800); margin: 0 0 10px; }
      .lyp-sub { font-size: 15px; line-height: 1.6; color: var(--hh-text-muted); margin: 0; max-width: 56ch; }

      /* ── BIG CARDS ── */
      .lyp-cards { display: grid; gap: 10px; }
      .lyp-card { display: flex; align-items: center; gap: 14px; width: 100%; text-align: left;
                  background: #fff; border: 1.5px solid var(--hh-border-faint); border-radius: 14px;
                  padding: 16px 18px; cursor: pointer; font-family: inherit;
                  transition: border-color .15s, box-shadow .15s, transform .1s;
                  /* 44px is the smallest reliable touch target; these are well over. */
                  min-height: 62px; }
      .lyp-card:hover { border-color: var(--hh-hive-800); }
      .lyp-card:active { transform: scale(0.995); }
      .lyp-card.is-on { border-color: var(--hh-hive-800); box-shadow: 0 0 0 3px var(--hh-hive-50); }
      .lyp-card-glyph { font-size: 23px; line-height: 1; flex-shrink: 0; }
      .lyp-card-text { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
      .lyp-card-label { font-size: 15.5px; font-weight: 600; color: var(--hh-text); }
      .lyp-card-hint { font-size: 13px; line-height: 1.45; color: var(--hh-text-muted); }
      .lyp-card-tick { flex-shrink: 0; width: 24px; height: 24px; border-radius: 50%;
                       background: var(--hh-hive-800); color: #fff; font-size: 12px; font-weight: 700;
                       display: grid; place-items: center; opacity: 0; transition: opacity .15s; }
      .lyp-card.is-on .lyp-card-tick { opacity: 1; }

      /* ── FIELDS & CHIPS ── */
      .lyp-field { margin-bottom: 28px; }
      .lyp-label { font-size: 14.5px; font-weight: 600; color: var(--hh-text); margin-bottom: 4px; }
      .lyp-hint { font-size: 12.5px; line-height: 1.5; color: var(--hh-text-muted); margin-bottom: 11px; }
      .lyp-label + .lyp-chips, .lyp-label + .lyp-cards, .lyp-label + .lyp-input,
      .lyp-label + .lyp-money { margin-top: 10px; }
      .lyp-field-err { font-size: 12.5px; font-weight: 600; color: #9f1239; margin-top: 8px; }

      .lyp-chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .lyp-chip { font-family: inherit; font-size: 13.5px; font-weight: 500; cursor: pointer;
                  /* Tall enough to hit reliably with a thumb. */
                  min-height: 42px; padding: 10px 16px; border-radius: 100px;
                  background: #fff; color: var(--hh-text-2);
                  border: 1.5px solid var(--hh-border-faint);
                  transition: all .13s; white-space: nowrap; }
      .lyp-chip.is-wide { white-space: normal; text-align: left; }
      .lyp-chip:hover { border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
      .lyp-chip.is-on { background: var(--hh-hive-800); border-color: var(--hh-hive-800);
                        color: #fff; font-weight: 600; }

      /* ── INPUTS ── */
      .lyp-input { width: 100%; box-sizing: border-box; font-family: inherit;
                   /* 16px exactly: anything smaller makes iOS Safari zoom the
                      page on focus, which on a long form is disorienting. */
                   font-size: 16px; padding: 13px 15px; border-radius: 11px;
                   border: 1.5px solid var(--hh-border-faint); background: #fff;
                   color: var(--hh-text); outline: none; transition: border-color .13s, box-shadow .13s; }
      .lyp-input:focus { border-color: var(--hh-hive-800); box-shadow: 0 0 0 3px var(--hh-hive-50); }
      .lyp-input.is-date { max-width: 220px; }
      .lyp-input.is-tiny { width: 86px; min-height: 42px; padding: 9px 12px; border-radius: 100px;
                           text-align: center; }
      .lyp-input--sp { margin-top: 10px; }
      .lyp-textarea { resize: vertical; line-height: 1.55; }
      .lyp-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }

      .lyp-money { display: flex; align-items: center; gap: 8px; }
      .lyp-money-sign { font-size: 19px; font-weight: 600; color: var(--hh-text-muted); }
      .lyp-money-unit { font-size: 14px; color: var(--hh-text-muted); }
      .lyp-input.is-money { max-width: 160px; font-size: 19px; font-weight: 600; }

      .lyp-fine { font-size: 12.5px; line-height: 1.6; color: var(--hh-text-muted);
                  border-top: 1px solid var(--hh-border-faint); padding-top: 16px; margin: 4px 0 0; }

      .lyp-error { background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239;
                   font-size: 13.5px; font-weight: 500; border-radius: 11px;
                   padding: 12px 15px; margin: 4px 0 8px; }

      /* ── REVIEW ── */
      .lyp-review { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 15px;
                    padding: 18px 20px; margin-bottom: 28px; }
      .lyp-review-tag { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em;
                        text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 7px; }
      .lyp-review-name { font-size: 16px; font-weight: 600; color: var(--hh-text); line-height: 1.35; }
      .lyp-review-sum { font-size: 13.5px; color: var(--hh-text-2); line-height: 1.55; margin-top: 4px; }

      /* ── ACTION BAR ── */
      .lyp-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 25;
                 background: rgba(255,247,242,0.94); backdrop-filter: blur(10px);
                 border-top: 1px solid var(--hh-border-faint); }
      .lyp-bar-in { max-width: 720px; margin: 0 auto; padding: 13px 16px;
                    display: flex; align-items: center; justify-content: space-between; gap: 12px;
                    padding-bottom: calc(13px + env(safe-area-inset-bottom)); }

      .lyp-btn { display: inline-flex; align-items: center; justify-content: center;
                 font-family: inherit; font-size: 15px; font-weight: 600; cursor: pointer;
                 min-height: 50px; padding: 14px 26px; border-radius: 100px;
                 text-decoration: none; border: 1.5px solid transparent; transition: all .15s; }
      .lyp-btn:disabled { opacity: 0.55; cursor: default; }
      /* Gold is the one action colour, and it carries dark text — never white. */
      .lyp-btn.is-primary { background: var(--hh-honey-600); color: var(--hh-ink-900);
                            box-shadow: 0 6px 18px rgba(255,198,39,0.3); flex: 1; max-width: 340px; }
      .lyp-btn.is-primary:hover:not(:disabled) { background: var(--hh-hive-800); color: #fff; }
      .lyp-btn.is-ghost { background: #fff; color: var(--hh-text-2); border-color: var(--hh-border); }
      .lyp-btn.is-ghost:hover { border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
      .lyp-btn.is-text { background: none; color: var(--hh-text-muted); padding: 14px 6px;
                         text-decoration: underline; text-underline-offset: 3px; font-weight: 500; }
      .lyp-btn.is-text:hover { color: var(--hh-hive-800); }

      /* ── PUBLISH SCREEN ── */
      .lyp-done { padding: 34px 0 20px; }
      .lyp-done-head { text-align: center; margin-bottom: 30px; }
      .lyp-done-tick { width: 46px; height: 46px; margin: 0 auto 16px; border-radius: 50%;
                       background: var(--hh-status-verified); color: #fff;
                       font-size: 21px; font-weight: 700; display: grid; place-items: center; }
      .lyp-done-h1 { font-family: var(--hh-font-display, Newsreader, serif); font-weight: 350;
                     font-size: clamp(27px, 5.6vw, 42px); line-height: 1.1; letter-spacing: -0.025em;
                     color: var(--hh-hive-800); margin: 0 0 10px; }
      .lyp-done-h1 em { font-style: italic; }
      .lyp-done-sub { font-size: 15px; line-height: 1.6; color: var(--hh-text-muted); margin: 0 auto;
                      max-width: 52ch; }
      .lyp-done-sub a { color: var(--hh-hive-800); }

      .lyp-draft-card { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 16px;
                        padding: 20px 22px; margin-bottom: 34px; }
      .lyp-draft-tag { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em;
                       text-transform: uppercase; color: var(--hh-honey-700); margin-bottom: 7px; }
      .lyp-draft-name { font-size: 17px; font-weight: 600; color: var(--hh-text); line-height: 1.35; }
      .lyp-draft-sum { font-size: 13.5px; color: var(--hh-text-2); line-height: 1.55; margin-top: 4px; }
      .lyp-draft-note { font-size: 12.5px; color: var(--hh-text-muted); line-height: 1.6; margin-top: 12px;
                        border-top: 1px solid var(--hh-border-faint); padding-top: 12px; }
      .lyp-draft-note a { color: var(--hh-hive-800); }

      .lyp-group { margin-bottom: 36px; }
      .lyp-group-h { font-size: 11.5px; font-weight: 700; letter-spacing: 0.08em;
                     text-transform: uppercase; margin: 0 0 6px; color: var(--hh-hive-800); }
      .lyp-group-note { font-size: 13.5px; line-height: 1.6; color: var(--hh-text-muted); margin: 0 0 16px;
                        max-width: 60ch; }

      /* ── FINISH THE ACCOUNT ── */
      .lyp-done-tick.is-live { background: var(--hh-status-verified); }
      .lyp-draft-card.is-live { border-color: var(--hh-status-verified); }
      .lyp-draft-tag.is-live { color: var(--hh-status-verified); }

      .lyp-code-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: stretch; }
      .lyp-code { flex: 0 0 auto; width: 9ch; box-sizing: border-box;
                  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
                  font-size: 22px; font-weight: 700; letter-spacing: 0.22em; text-align: center;
                  padding: 14px 10px; color: var(--hh-text); background: #fff;
                  border: 1.5px solid var(--hh-border); border-radius: 12px; outline: none; }
      .lyp-code:focus { border-color: var(--hh-hive-800); }
      .lyp-code-row .lyp-btn { flex: 1 1 220px; }
      @media (max-width: 480px) {
        .lyp-code { width: 100%; flex: 1 1 100%; }
      }

      /* ── PLANS ── */
      .lyp-plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
      .lyp-plan { position: relative; text-align: left; background: #fff; cursor: pointer;
                  border: 1.5px solid var(--hh-border-faint); border-radius: 15px;
                  padding: 18px 18px 20px; font-family: inherit;
                  transition: border-color .15s, box-shadow .15s, transform .15s; }
      .lyp-plan:hover { border-color: var(--hh-hive-800); transform: translateY(-2px); }
      .lyp-plan.is-on { border-color: var(--hh-hive-800); box-shadow: 0 0 0 3px var(--hh-hive-50); }
      .lyp-plan-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
      .lyp-plan-name { font-size: 14px; font-weight: 700; color: var(--hh-hive-800); }
      .lyp-plan-flag { font-size: 9.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase;
                       background: var(--hh-honey-50); color: var(--hh-honey-700);
                       border: 1px solid var(--hh-honey-200); border-radius: 100px; padding: 3px 8px; }
      .lyp-plan-price { font-size: 25px; font-weight: 700; color: var(--hh-text); letter-spacing: -0.02em; }
      .lyp-plan-limit { font-size: 12.5px; font-weight: 600; color: var(--hh-text-2); margin-top: 2px; }
      .lyp-plan-audience { font-size: 12px; line-height: 1.5; color: var(--hh-text-muted); margin-top: 9px; }
      .lyp-plan-tick { position: absolute; top: 14px; right: 14px; width: 22px; height: 22px;
                       border-radius: 50%; background: var(--hh-hive-800); color: #fff;
                       font-size: 11px; font-weight: 700; display: grid; place-items: center;
                       opacity: 0; transition: opacity .15s; }
      .lyp-plan.is-on .lyp-plan-tick { opacity: 1; }

      .lyp-cta-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
      .lyp-cta-row .lyp-btn.is-primary { flex: 0 1 auto; max-width: none; }

      .lyp-done-foot { display: flex; align-items: center; justify-content: center; gap: 14px;
                       flex-wrap: wrap; border-top: 1px solid var(--hh-border-faint); padding-top: 26px; }

      /* ── PHONE ── */
      @media (max-width: 640px) {
        .lyp-head { padding: 26px 0 20px; }
        .lyp-row { grid-template-columns: 1fr; gap: 0; }
        .lyp-plans { grid-template-columns: 1fr; }
        .lyp-prog-name { display: none; }
        /* The primary action takes the width it needs to be hit without aiming. */
        .lyp-btn.is-primary { max-width: none; }
        .lyp-btn.is-ghost { padding: 14px 20px; }
        .lyp-cta-row { flex-direction: column; align-items: stretch; }
        .lyp-cta-row .lyp-btn { width: 100%; }
        .lyp-done-foot { flex-direction: column; }
        .lyp-done-foot .lyp-btn { width: 100%; }
      }
    `}</style>
  )
}
