'use client'

/**
 * `/roommates` — the student side of roommate matching.
 *
 * This was a four-step lead form that ended on "we'll reach out within 24
 * hours". It is now a six-step sign-up that ends on the student's actual
 * matches, and the three steps that were added are the whole point:
 *
 *   • **Step 5 creates an account.** Not because we want accounts — because
 *     without one there is nothing for the student to come back to, no way to
 *     change an answer, and no way to receive a request from another student.
 *     The eighteen questions are still asked *before* the account, deliberately:
 *     a form whose first screen is "log in" is a form nobody fills in.
 *
 *   • **Step 6 asks for a photo**, with the reasons printed next to it. It can
 *     be skipped in one tap and the copy says plainly what skipping costs. A
 *     requirement would be dishonest — matching works identically without one —
 *     and a guilt trip would be worse.
 *
 *   • **Step 7 shows who they matched with**, immediately. The old ending asked
 *     a 19-year-old to trust a promise about a phone call; this one answers the
 *     question they came with, and is honest when the pool is thin.
 *
 * The account step is also where an existing student is recognised: if the
 * address already has an account we send a sign-in code instead of a sign-up
 * one, say so, and their existing profile is updated rather than duplicated.
 */

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { supabase, getCurrentUser } from '@/lib/supabase'
import { normalizeCodeLength, sanitizeCode, DEFAULT_CODE_LENGTH } from '@/lib/authCode'
import { RoommatePhoto, PhotoAdvice, ROOMMATE_PHOTO_CSS } from '@/components/tenant/RoommatePhoto'
import { INTEREST_OPTIONS, CAMPUS_OPTIONS } from '@/lib/roommateMatch'
import { BUDGET_BANDS, PHOTO_ADVICE } from '@/lib/roommateProfile'
import PhoneInput from '@/components/ui/PhoneInput'
import RoommateBoard, { ROOMMATE_BOARD_CSS } from '@/components/roommates/RoommateBoard'

type FormData = {
  first_name: string
  last_name: string
  email: string
  phone: string
  grad_semester: string
  major: string
  campus: string
  housing_type: string
  move_in_month: string
  budget: string
  roommates_wanted: string
  sleep_schedule: string
  cleanliness: string
  guests_frequency: string
  noise_preference: string
  pets: string
  smoking: string
  gender: string
  gender_preference: string
  headline: string
  about_me: string
  interests: string[]
}

const INITIAL: FormData = {
  first_name: '', last_name: '', email: '', phone: '',
  grad_semester: '', major: '', campus: '',
  housing_type: '', move_in_month: '', budget: '', roommates_wanted: '',
  sleep_schedule: '', cleanliness: '', guests_frequency: '', noise_preference: '',
  pets: '', smoking: '', gender: '', gender_preference: '',
  headline: '', about_me: '', interests: [],
}

const TOTAL_STEPS = 6

function Pill({ label, selected, disabled, onClick }: {
  label: string; selected: boolean; disabled?: boolean; onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`rmp-pill${selected ? ' on' : ''}`}
    >
      {label}
    </button>
  )
}

function PillGroup({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="rmp-pills">
      {options.map(o => (
        <Pill key={o} label={o} selected={value === o} onClick={() => onChange(o)} />
      ))}
    </div>
  )
}

/** Multi-select, capped. Past the cap the unselected pills go dead rather than
 *  silently doing nothing — a disabled control explains itself. */
function PillMulti({ options, value, onChange, max }: {
  options: readonly string[]; value: string[]; onChange: (v: string[]) => void; max: number
}) {
  const atCap = value.length >= max
  return (
    <div className="rmp-pills">
      {options.map(o => {
        const on = value.includes(o)
        return (
          <Pill
            key={o}
            label={o}
            selected={on}
            disabled={!on && atCap}
            onClick={() => onChange(on ? value.filter(x => x !== o) : [...value, o])}
          />
        )
      })}
    </div>
  )
}

const GRAD_OPTIONS = [
  'Spring 2026', 'Fall 2026', 'Spring 2027', 'Fall 2027',
  'Spring 2028', 'Fall 2028', 'Grad student', 'PhD candidate', 'Exchange student',
]
const HOUSING_OPTIONS = ['Room in shared house', 'Full apartment', 'Either works']
const MOVEIN_OPTIONS = ['Aug 2025', 'Jan 2026', 'Aug 2026', 'Flexible']
const BUDGET_OPTIONS = BUDGET_BANDS.map(b => b.label)
const ROOMMATES_OPTIONS = ['0 (solo)', '1', '2', '3+']
const SLEEP_OPTIONS = ['Before midnight', 'Night owl (1am+)', 'Varies']
const CLEAN_OPTIONS = ['Spotless', 'Tidy', 'Relaxed', 'Chaotic is fine']
const GUESTS_OPTIONS = ['Often social', 'Sometimes', 'Rarely', 'Never']
const NOISE_OPTIONS = ['Library quiet', 'Background noise ok', 'Lively is fine']
const PETS_OPTIONS = ['I have a pet', 'Love pets', 'No pets please']
const SMOKING_OPTIONS = ['Yes', 'Outside only', 'No please']
const GENDER_PREF_OPTIONS = ['No preference', 'Women only', 'Men only']
const GENDER_OPTIONS = [
  { label: 'Woman', value: 'female' },
  { label: 'Man', value: 'male' },
  { label: 'Non-binary', value: 'nonbinary' },
  { label: 'Rather not say', value: 'prefer_not_to_say' },
]

const step1Valid = (f: FormData) => !!(f.first_name.trim() && f.last_name.trim() && f.email.trim() && f.grad_semester)
const step2Valid = (f: FormData) => !!(f.housing_type && f.move_in_month && f.budget && f.roommates_wanted)
const step3Valid = (f: FormData) => !!(f.sleep_schedule && f.cleanliness && f.guests_frequency && f.noise_preference)
const step4Valid = (f: FormData) => !!(f.pets && f.smoking && f.gender_preference)
const STEP_VALID = [step1Valid, step2Valid, step3Valid, step4Valid]

const RESEND_COOLDOWN = 30

export default function RoommatesPage() {
  const [step, setStep] = useState(1)
  const [form, setForm] = useState<FormData>(INITIAL)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // ── Account state ──────────────────────────────────────────────────────────
  const [stage, setStage] = useState<'ask' | 'code'>('ask')
  const [code, setCode] = useState('')
  const [codeLength, setCodeLength] = useState(DEFAULT_CODE_LENGTH)
  const [cooldown, setCooldown] = useState(0)
  const [returning, setReturning] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  /** Null until `getCurrentUser` has answered, so the board's Message links are
   *  not pointed at the wrong door on first paint. */
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  /** Set once the profile row is written, so Back cannot write it twice. */
  const savedRef = useRef(false)

  // ── Photo + result state ───────────────────────────────────────────────────
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [result, setResult] = useState<{ count: number; strong: number; pool: number; top: TopMatch[] } | null>(null)

  const set = <K extends keyof FormData>(field: K, value: FormData[K]) =>
    setForm(f => ({ ...f, [field]: value }))

  useEffect(() => {
    const t = setInterval(() => setCooldown(c => (c > 0 ? c - 1 : 0)), 1000)
    return () => clearInterval(t)
  }, [])

  // A student who is already signed in should not be asked to sign in again.
  // Their name and address are prefilled and the account step is skipped.
  useEffect(() => {
    let cancelled = false
    getCurrentUser().then(async user => {
      if (cancelled) return
      setSignedIn(!!user)
      if (!user) return
      setUserId(user.id)
      const { data } = await supabase.from('profiles').select('full_name, phone').eq('id', user.id).maybeSingle()
      if (cancelled) return
      const parts = (data?.full_name || '').trim().split(' ')
      setForm(f => ({
        ...f,
        first_name: f.first_name || parts[0] || '',
        last_name: f.last_name || parts.slice(1).join(' '),
        email: f.email || user.email || '',
        phone: f.phone || data?.phone || '',
      }))
    })
    return () => { cancelled = true }
  }, [])

  const authedHeaders = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    return {
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    }
  }

  /** Write the profile. Runs once, as soon as there is an account to own it. */
  const saveProfile = async (): Promise<boolean> => {
    if (savedRef.current) return true
    const res = await fetch('/api/roommate-profiles', {
      method: 'POST',
      headers: await authedHeaders(),
      body: JSON.stringify({
        ...form,
        roommates_wanted: form.roommates_wanted === '0 (solo)' ? '0' : form.roommates_wanted,
      }),
    })
    if (!res.ok) {
      const d = await res.json().catch(() => ({}))
      setError(d.error || 'We could not save your profile. Please try again.')
      return false
    }
    savedRef.current = true
    return true
  }

  // ── Account step ───────────────────────────────────────────────────────────

  const sendCode = async (mode: 'signup' | 'login', isResend = false) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email,
          mode,
          name: `${form.first_name} ${form.last_name}`.trim(),
          role: 'tenant',
        }),
      })
      const data = await res.json().catch(() => ({}))

      // The address already has an account. That is not an error for this flow —
      // it is a returning student — so we quietly switch to a sign-in code and
      // tell them which one is in their inbox.
      if (res.status === 409 || data.error === 'exists') {
        setReturning(true)
        setLoading(false)
        return sendCode('login', isResend)
      }
      if (!res.ok) {
        setError(data.error || 'We could not send your code. Please try again.')
        setLoading(false)
        return
      }
      const len = normalizeCodeLength(data.codeLength)
      setCodeLength(len)
      setCode(c => sanitizeCode(c, len))
      setStage('code')
      setCooldown(RESEND_COOLDOWN)
    } catch {
      setError('Network error. Please check your connection and try again.')
    }
    setLoading(false)
  }

  const verifyCode = async () => {
    if (code.length < codeLength) {
      setError(`Enter the ${codeLength}-digit code from your email.`)
      return
    }
    setLoading(true)
    setError(null)

    const { data, error: verifyError } = await supabase.auth.verifyOtp({
      email: form.email,
      token: code,
      type: 'email',
    })

    if (verifyError || !data.user) {
      const msg = verifyError?.message?.toLowerCase() || ''
      setError(
        msg.includes('expired') || msg.includes('invalid')
          ? 'That code is invalid or expired. Request a new one below.'
          : msg.includes('too many') || msg.includes('rate limit')
            ? 'Too many attempts. Please wait a few minutes and try again.'
            : 'That code isn’t right. Double-check and try again.'
      )
      setLoading(false)
      return
    }

    setUserId(data.user.id)

    // The answers are saved the moment there is an account to attach them to,
    // not at the end. A student who closes the tab on the photo step has a
    // complete, matchable profile — losing eighteen answers to a skipped photo
    // would be indefensible.
    const ok = await saveProfile()
    setLoading(false)
    if (ok) setStep(6)
  }

  /** Signed-in students skip the code entirely and go straight to the photo. */
  const continueAsSignedIn = async () => {
    setLoading(true)
    setError(null)
    const ok = await saveProfile()
    setLoading(false)
    if (ok) setStep(6)
  }

  // ── Finishing ──────────────────────────────────────────────────────────────

  const finish = async () => {
    setLoading(true)
    setError(null)
    const res = await fetch('/api/roommates/matches', { headers: await authedHeaders() })
    if (res.ok) {
      const data = await res.json()
      const matches = (data.matches ?? []) as TopMatch[]
      setResult({
        count: matches.length,
        strong: matches.filter(m => m.tier === 'strong').length,
        pool: data.poolSize ?? 0,
        top: matches.slice(0, 3),
      })
    } else {
      // A failed read here must not look like a failed sign-up: the profile is
      // saved either way, so we land them on the done screen with no numbers
      // rather than on an error.
      setResult({ count: 0, strong: 0, pool: 0, top: [] })
    }
    setLoading(false)
    setStep(7)
  }

  const canContinue = step <= 4 ? STEP_VALID[step - 1](form) : true
  const progress = Math.min(step, TOTAL_STEPS) / TOTAL_STEPS

  return (
    <>
      <style>{PAGE_CSS}</style>

      <div className="rmp-root">
        <div className="rmp-topbar">
          <div className="rmp-topbar-fill" style={{ width: step === 7 ? '100%' : `${progress * 100}%` }} />
        </div>

        <div className={`rmp-page${step === 1 ? ' with-board' : ''}`}>
          {step === 7 && result ? (
            <DoneScreen firstName={form.first_name} result={result} hasPhoto={!!photoUrl} />
          ) : (
            <>
              {step > 1 && step !== 6 && (
                <button className="rmp-back" onClick={() => { setError(null); setStage('ask'); setStep(s => s - 1) }}>
                  ← Back
                </button>
              )}
              <div className="rmp-step-label">Step {Math.min(step, TOTAL_STEPS)} of {TOTAL_STEPS}</div>

              {/* ── 1. About you ───────────────────────────────────────────── */}
              {step === 1 && (
                <>
                  <div className="rmp-eyebrow">About you</div>
                  <h1 className="rmp-headline">Let’s start with the basics.</h1>

                  <div className="rmp-grid-2">
                    <div>
                      <label className="rmp-label" htmlFor="fn">First name *</label>
                      <input id="fn" className="rmp-input" placeholder="Jordan" value={form.first_name} onChange={e => set('first_name', e.target.value)} />
                    </div>
                    <div>
                      <label className="rmp-label" htmlFor="ln">Last name *</label>
                      <input id="ln" className="rmp-input" placeholder="Lee" value={form.last_name} onChange={e => set('last_name', e.target.value)} />
                      <div className="rmp-hint">Other students only ever see your initial.</div>
                    </div>
                  </div>

                  <div className="rmp-grid-2">
                    <div>
                      <label className="rmp-label" htmlFor="em">Email *</label>
                      <input id="em" className="rmp-input" type="email" placeholder="you@asu.edu" value={form.email} onChange={e => set('email', e.target.value)} />
                      <div className="rmp-hint">This is your login. Never shown to other students.</div>
                    </div>
                    <div>
                      <label className="rmp-label" htmlFor="ph">Phone (optional)</label>
                      {/* The app's one phone engine (src/lib/phone.ts), not a raw
                          tel input: this number is handed to another student the
                          moment a connection is accepted, so it has to be stored
                          in one shape rather than however it was typed. */}
                      <PhoneInput
                        id="ph"
                        value={form.phone}
                        onChange={e164 => set('phone', e164)}
                        placeholder="(480) 000-0000"
                        borderRadius="10px"
                        style={{ fontSize: 15, padding: '12px 14px' }}
                      />
                    </div>
                  </div>

                  <div className="rmp-field">
                    <label className="rmp-label">Graduation semester *</label>
                    <PillGroup options={GRAD_OPTIONS} value={form.grad_semester} onChange={v => set('grad_semester', v)} />
                  </div>

                  <div className="rmp-grid-2">
                    <div>
                      <label className="rmp-label" htmlFor="mj">Major (optional)</label>
                      <input id="mj" className="rmp-input" placeholder="e.g. Computer Science" value={form.major} onChange={e => set('major', e.target.value)} />
                    </div>
                  </div>

                  <div className="rmp-field">
                    <label className="rmp-label">Which campus?</label>
                    <PillGroup options={[...CAMPUS_OPTIONS]} value={form.campus} onChange={v => set('campus', v)} />
                  </div>
                </>
              )}

              {/* ── 2. Your setup ──────────────────────────────────────────── */}
              {step === 2 && (
                <>
                  <div className="rmp-eyebrow">Your setup</div>
                  <h1 className="rmp-headline">What are you looking for?</h1>

                  <div className="rmp-q">
                    <p className="rmp-qt">Housing type</p>
                    <PillGroup options={HOUSING_OPTIONS} value={form.housing_type} onChange={v => set('housing_type', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Move-in</p>
                    <PillGroup options={MOVEIN_OPTIONS} value={form.move_in_month} onChange={v => set('move_in_month', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Monthly budget per person</p>
                    <PillGroup options={BUDGET_OPTIONS} value={form.budget} onChange={v => set('budget', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">How many roommates do you want?</p>
                    <PillGroup options={ROOMMATES_OPTIONS} value={form.roommates_wanted} onChange={v => set('roommates_wanted', v)} />
                  </div>
                </>
              )}

              {/* ── 3. Your vibe ───────────────────────────────────────────── */}
              {step === 3 && (
                <>
                  <div className="rmp-eyebrow">Your vibe</div>
                  <h1 className="rmp-headline">What kind of home do you keep?</h1>

                  <div className="rmp-q">
                    <p className="rmp-qt">Sleep schedule</p>
                    <PillGroup options={SLEEP_OPTIONS} value={form.sleep_schedule} onChange={v => set('sleep_schedule', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Cleanliness</p>
                    <PillGroup options={CLEAN_OPTIONS} value={form.cleanliness} onChange={v => set('cleanliness', v)} />
                    <div className="rmp-hint">The question housemates actually fall out over, so it carries the most weight in your matches.</div>
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Guests</p>
                    <PillGroup options={GUESTS_OPTIONS} value={form.guests_frequency} onChange={v => set('guests_frequency', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Noise level</p>
                    <PillGroup options={NOISE_OPTIONS} value={form.noise_preference} onChange={v => set('noise_preference', v)} />
                  </div>
                </>
              )}

              {/* ── 4. A few more ──────────────────────────────────────────── */}
              {step === 4 && (
                <>
                  <div className="rmp-eyebrow">A few more</div>
                  <h1 className="rmp-headline">Almost there — a few final things.</h1>

                  <div className="rmp-q">
                    <p className="rmp-qt">Pets</p>
                    <PillGroup options={PETS_OPTIONS} value={form.pets} onChange={v => set('pets', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Smoking / vaping</p>
                    <PillGroup options={SMOKING_OPTIONS} value={form.smoking} onChange={v => set('smoking', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">Gender preference for housemates</p>
                    <PillGroup options={GENDER_PREF_OPTIONS} value={form.gender_preference} onChange={v => set('gender_preference', v)} />
                  </div>
                  <div className="rmp-q">
                    <p className="rmp-qt">And your own gender (optional)</p>
                    <PillGroup
                      options={GENDER_OPTIONS.map(o => o.label)}
                      value={GENDER_OPTIONS.find(o => o.value === form.gender)?.label ?? ''}
                      onChange={v => set('gender', GENDER_OPTIONS.find(o => o.label === v)?.value ?? '')}
                    />
                    <div className="rmp-hint">
                      This is the only way we can honour the answer above — for you and
                      for the students who said the same. Leave it blank and you will
                      still be shown; we simply cannot check it.
                    </div>
                  </div>

                  <div className="rmp-q">
                    <p className="rmp-qt">Interests (pick up to 6)</p>
                    <PillMulti options={INTEREST_OPTIONS} value={form.interests} max={6} onChange={v => set('interests', v)} />
                    <div className="rmp-hint">What most first messages open with.</div>
                  </div>

                  <div className="rmp-field">
                    <label className="rmp-label" htmlFor="hl">One line about you</label>
                    <input
                      id="hl" className="rmp-input" maxLength={90}
                      placeholder="CS junior, early riser, cooks on Sundays"
                      value={form.headline}
                      onChange={e => set('headline', e.target.value)}
                    />
                    <div className="rmp-count">{form.headline.length} / 90</div>
                  </div>

                  <div className="rmp-field">
                    <label className="rmp-label" htmlFor="ab">What should your future roommates know?</label>
                    <textarea
                      id="ab" className="rmp-textarea" maxLength={600}
                      placeholder="I'm a junior studying CS, usually in class until 3pm, keep things clean, love cooking on weekends..."
                      value={form.about_me}
                      onChange={e => set('about_me', e.target.value)}
                    />
                    <div className="rmp-count">{form.about_me.length} / 600</div>
                  </div>
                </>
              )}

              {/* ── 5. Your account ───────────────────────────────────────── */}
              {step === 5 && (
                <>
                  <div className="rmp-eyebrow">Your account</div>
                  {stage === 'ask' ? (
                    <>
                      <h1 className="rmp-headline">Save this as your profile.</h1>
                      <p className="rmp-body">
                        An account is what lets you come back and change an answer, see
                        who you matched with, and receive a request from another
                        student. No password — we email you a {codeLength}-digit code.
                      </p>
                      <div className="rmp-review">
                        <div><span>Name</span><strong>{form.first_name} {form.last_name}</strong></div>
                        <div><span>Email</span><strong>{form.email}</strong></div>
                        <div><span>Looking for</span><strong>{form.housing_type}, {form.move_in_month}</strong></div>
                        <div><span>Budget</span><strong>{form.budget}</strong></div>
                      </div>
                      {userId ? (
                        <>
                          <p className="rmp-body">
                            You are already signed in as <strong>{form.email}</strong>, so
                            there is nothing to confirm.
                          </p>
                          <button className="rmp-continue" onClick={continueAsSignedIn} disabled={loading}>
                            {loading ? 'Saving…' : 'Save my profile →'}
                          </button>
                        </>
                      ) : (
                        <button className="rmp-continue" onClick={() => sendCode('signup')} disabled={loading}>
                          {loading ? 'Sending…' : 'Email me a code →'}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <h1 className="rmp-headline">Check your email.</h1>
                      <p className="rmp-body">
                        {returning
                          ? <>You already have a HomeHive account, so we sent a <strong>sign-in</strong> code to <strong>{form.email}</strong>. Entering it will update your existing roommate profile rather than making a second one.</>
                          : <>We sent a {codeLength}-digit code to <strong>{form.email}</strong>.</>}
                      </p>
                      <div className="rmp-field">
                        <label className="rmp-label" htmlFor="code">Your code</label>
                        <input
                          id="code"
                          className="rmp-input rmp-code"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={codeLength}
                          placeholder={'0'.repeat(codeLength)}
                          value={code}
                          onChange={e => setCode(sanitizeCode(e.target.value, codeLength))}
                          onKeyDown={e => { if (e.key === 'Enter' && !loading) verifyCode() }}
                        />
                      </div>
                      <button className="rmp-continue" onClick={verifyCode} disabled={loading || code.length < codeLength}>
                        {loading ? 'Checking…' : 'Confirm and save →'}
                      </button>
                      <button
                        className="rmp-text-btn"
                        disabled={cooldown > 0 || loading}
                        onClick={() => sendCode(returning ? 'login' : 'signup', true)}
                      >
                        {cooldown > 0 ? `Resend in ${cooldown}s` : 'Send another code'}
                      </button>
                      <button className="rmp-text-btn" onClick={() => { setStage('ask'); setError(null) }}>
                        Use a different email
                      </button>
                    </>
                  )}
                </>
              )}

              {/* ── 6. Your photo ─────────────────────────────────────────── */}
              {step === 6 && userId && (
                <>
                  <div className="rmp-eyebrow">Your photo</div>
                  <h1 className="rmp-headline">Put a face to it.</h1>
                  <p className="rmp-body">{PHOTO_ADVICE.why}</p>

                  <div className="rmp-photo-card">
                    <RoommatePhoto
                      userId={userId}
                      photoUrl={photoUrl}
                      firstName={form.first_name}
                      size={120}
                      onChange={async url => {
                        setPhotoUrl(url)
                        const res = await fetch('/api/roommates/me', {
                          method: 'PATCH',
                          headers: await authedHeaders(),
                          body: JSON.stringify({ photo_url: url }),
                        })
                        if (!res.ok) {
                          setPhotoUrl(null)
                          setError('Your photo uploaded but did not save to your profile. Try again from your portal.')
                        }
                      }}
                      onError={msg => setError(msg)}
                    />
                  </div>

                  <PhotoAdvice />

                  <button className="rmp-continue" onClick={finish} disabled={loading}>
                    {loading ? 'Finding your matches…' : photoUrl ? 'See my matches →' : 'Continue without a photo →'}
                  </button>
                  {!photoUrl && <p className="rmp-trust">{PHOTO_ADVICE.skip}</p>}
                </>
              )}

              {error && <div className="rmp-error">{error}</div>}

              {step <= 4 && (
                <>
                  <button className="rmp-continue" disabled={!canContinue} onClick={() => setStep(s => s + 1)}>
                    Continue →
                  </button>
                  <p className="rmp-trust">
                    Free · Your email and phone are never shown to other students
                  </p>
                </>
              )}
            </>
          )}
        </div>

        {/* The board sits under step one only. A student who has started
            answering is mid-task, and a wall of other people's profiles under
            question three is an invitation to abandon the form; a student who
            has finished has the real, scored version waiting in the portal and
            does not need the redacted one. Step one is the only place it
            answers a question the reader is actually asking. */}
        {step === 1 && <RoommateBoard signedIn={signedIn} />}
      </div>
    </>
  )
}

// ─── The ending ───────────────────────────────────────────────────────────────

type TopMatch = {
  profileId: string
  score: number
  tier: 'strong' | 'close'
  agreements: string[]
  card: {
    displayName: string
    firstName: string
    photoUrl: string | null
    headline: string | null
    major: string | null
    gradSemester: string | null
    campus: string | null
    moveInMonth: string | null
    budgetLabel: string | null
  }
}

/**
 * What the student actually came for.
 *
 * It is honest about a thin pool rather than dressing three profiles up as a
 * result set, because this is a new market and the student can count. A page
 * that says "we are small, here is exactly what we have, you are listed for the
 * next person" keeps someone who comes back in a fortnight; "0 matches!" does
 * not, and neither does a fabricated number.
 */
function DoneScreen({
  firstName, result, hasPhoto,
}: {
  firstName: string
  result: { count: number; strong: number; pool: number; top: TopMatch[] }
  hasPhoto: boolean
}) {
  const { count, strong, pool, top } = result

  return (
    <div className="rmp-done">
      <div className="rmp-tick">✓</div>
      <div className="rmp-eyebrow">You’re in</div>
      <h1 className="rmp-headline" style={{ marginBottom: 14 }}>
        {count > 0
          ? `${count} ${count === 1 ? 'student' : 'students'} to look at, ${firstName}.`
          : `Your profile is live, ${firstName}.`}
      </h1>

      <p className="rmp-body rmp-center">
        {count > 0
          ? <>We compared you with {pool} other {pool === 1 ? 'profile' : 'profiles'} and {count} line up with what you asked for{strong > 0 ? `, ${strong} of them strongly` : ''}. Nobody can see your email, phone or surname — those are shared only if you both accept.</>
          : pool === 0
            ? <>Nobody else has a live roommate profile right this minute. You are listed, so the next student to fill this in will see you, and we will email you when that happens.</>
            : <>We compared you with {pool} other {pool === 1 ? 'profile' : 'profiles'} and none of them line up with what you asked for yet. You are listed, so new students will see you — widening your move-in month or budget in your portal is what usually opens it up.</>}
      </p>

      {top.length > 0 && (
        <div className="rmp-top">
          {top.map(m => (
            <div className="rmp-top-card" key={m.profileId}>
              <div className="rmp-top-face">
                {m.card.photoUrl
                  ? <img src={m.card.photoUrl} alt="" />
                  : <span>{m.card.firstName[0]?.toUpperCase()}</span>}
              </div>
              <div className="rmp-top-body">
                <div className="rmp-top-name">
                  {m.card.displayName}
                  <span className={`rmp-top-score${m.tier === 'strong' ? ' strong' : ''}`}>{m.score}</span>
                </div>
                <div className="rmp-top-sub">
                  {[m.card.major, m.card.campus && `ASU ${m.card.campus}`].filter(Boolean).join(' · ')}
                </div>
                {m.agreements[0] && <div className="rmp-top-why">✓ {m.agreements[0]}</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      {!hasPhoto && (
        <div className="rmp-nudge">
          <strong>You skipped the photo.</strong> {PHOTO_ADVICE.skip} It is the first
          thing on your profile checklist in the portal.
        </div>
      )}

      <div className="rmp-done-actions">
        <Link className="rmp-continue inline" href="/dashboard/roommates">
          {count > 0 ? 'Open my matches →' : 'Open my profile →'}
        </Link>
        <Link className="rmp-text-btn inline" href="/homes">Browse available homes</Link>
      </div>
    </div>
  )
}

// ─── CSS ──────────────────────────────────────────────────────────────────────
// The public site's `--hh-*` system, with fallbacks so the page still renders
// if it is ever mounted outside the marketing layout. The photo control's own
// rules are appended rather than duplicated.

const PAGE_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,wght@0,300;0,400;1,300;1,400&family=Geist:wght@300;400;500;600&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--hh-bg, #FFF7F2); }

  .rmp-root { background: var(--hh-bg, #FFF7F2); min-height: 100vh; font-family: 'Geist', sans-serif; }
  .rmp-page { max-width: 640px; margin: 0 auto; padding: 48px 24px 96px; }
  /* The board supplies its own bottom space, so the wizard stops short of it
     rather than leaving 96px of cream between the form and the first card. */
  .rmp-page.with-board { padding-bottom: 40px; }
  .rmp-topbar { position: fixed; top: 0; left: 0; right: 0; z-index: 100; height: 3px;
    background: var(--hh-border, #E6DCD7); }
  .rmp-topbar-fill { height: 3px; background: var(--hh-accent, #FFC627); transition: width .35s ease; }
  @media (prefers-reduced-motion: reduce) { .rmp-topbar-fill { transition: none; } }

  .rmp-eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase;
    color: var(--hh-accent-strong, #8A5A00); margin-bottom: 10px; }
  .rmp-headline { font-family: 'Newsreader', Georgia, serif; font-size: 32px; font-weight: 400;
    color: var(--hh-ink-900, #1F1517); line-height: 1.2; margin-bottom: 28px; }
  .rmp-body { font-size: 15px; line-height: 1.7; color: var(--hh-ink-500, #8E7B79); margin-bottom: 22px; }
  .rmp-center { max-width: 460px; margin-left: auto; margin-right: auto; }

  .rmp-step-label { font-size: 12px; color: var(--hh-ink-400, #A8938F); margin-bottom: 16px; font-weight: 500; }
  .rmp-back { background: none; border: none; cursor: pointer; font-size: 13px; padding: 0;
    color: var(--hh-ink-500, #8E7B79); font-family: 'Geist', sans-serif; margin-bottom: 28px;
    display: flex; align-items: center; gap: 5px; }
  .rmp-back:hover { color: var(--hh-ink-900, #1F1517); }

  .rmp-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 20px; }
  .rmp-field { margin-bottom: 22px; }
  .rmp-q { margin-bottom: 24px; }
  .rmp-qt { font-size: 14px; font-weight: 600; color: var(--hh-ink-900, #1F1517); margin-bottom: 10px; }
  .rmp-label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px;
    text-transform: uppercase; letter-spacing: .5px; color: var(--hh-ink-500, #8E7B79); }
  .rmp-hint { font-size: 12px; color: var(--hh-ink-400, #A8938F); margin-top: 7px; line-height: 1.55; }
  .rmp-count { font-size: 11px; color: var(--hh-ink-400, #A8938F); text-align: right; margin-top: 4px; }

  .rmp-input { width: 100%; padding: 12px 14px; border: 1.5px solid var(--hh-border, #E6DCD7);
    border-radius: 10px; font-size: 15px; font-family: 'Geist', sans-serif;
    color: var(--hh-ink-900, #1F1517); background: #fff; outline: none; }
  .rmp-input:focus { border-color: var(--hh-ink-900, #1F1517); }
  .rmp-code { letter-spacing: 8px; font-size: 22px; text-align: center; font-variant-numeric: tabular-nums; }
  .rmp-textarea { width: 100%; padding: 12px 14px; border: 1.5px solid var(--hh-border, #E6DCD7);
    border-radius: 10px; font-size: 15px; font-family: 'Geist', sans-serif;
    color: var(--hh-ink-900, #1F1517); background: #fff; outline: none; resize: none; height: 120px; }

  .rmp-pills { display: flex; flex-wrap: wrap; gap: 8px; }
  .rmp-pill { padding: 9px 18px; border-radius: 100px; cursor: pointer; white-space: nowrap;
    border: 1.5px solid var(--hh-border, #E6DCD7); background: transparent;
    color: var(--hh-ink-600, #6E5B59); font-size: 13px; font-weight: 500;
    font-family: 'Geist', sans-serif; transition: all .15s; }
  .rmp-pill:hover:not(:disabled) { border-color: var(--hh-ink-600, #6E5B59); }
  .rmp-pill.on { background: var(--hh-ink-900, #1F1517); border-color: var(--hh-ink-900, #1F1517); color: #fff; }
  .rmp-pill:disabled { opacity: .35; cursor: not-allowed; }

  .rmp-continue { width: 100%; padding: 13px 32px; background: var(--hh-ink-900, #1F1517);
    color: #fff; border: none; border-radius: 100px; font-size: 15px; font-weight: 600;
    cursor: pointer; font-family: 'Geist', sans-serif; margin-top: 8px; }
  .rmp-continue:disabled { opacity: .35; cursor: not-allowed; }
  .rmp-continue.inline { display: inline-block; width: auto; text-decoration: none; text-align: center; }
  .rmp-text-btn { display: block; width: 100%; background: none; border: none; cursor: pointer;
    font-family: 'Geist', sans-serif; font-size: 13px; color: var(--hh-ink-500, #8E7B79);
    padding: 12px 0 0; text-decoration: underline; text-underline-offset: 3px; }
  .rmp-text-btn:disabled { opacity: .5; cursor: not-allowed; text-decoration: none; }
  .rmp-text-btn.inline { width: auto; display: inline-block; }
  .rmp-trust { font-size: 12px; color: var(--hh-ink-400, #A8938F); text-align: center;
    margin-top: 14px; line-height: 1.6; }

  .rmp-error { background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px;
    padding: 12px 16px; font-size: 13px; color: #dc2626; margin: 16px 0; }

  .rmp-review { border: 1.5px solid var(--hh-border, #E6DCD7); border-radius: 12px;
    padding: 16px 18px; margin-bottom: 24px; background: #fff; }
  .rmp-review > div { display: flex; justify-content: space-between; gap: 14px; padding: 6px 0;
    font-size: 14px; }
  .rmp-review span { color: var(--hh-ink-400, #A8938F); }
  .rmp-review strong { color: var(--hh-ink-900, #1F1517); font-weight: 600; text-align: right; }

  .rmp-photo-card { background: #fff; border: 1.5px solid var(--hh-border, #E6DCD7);
    border-radius: 14px; padding: 22px; margin-bottom: 22px; }

  /* ── The ending ── */
  .rmp-done { text-align: center; padding-top: 28px; }
  .rmp-tick { width: 64px; height: 64px; border-radius: 50%; margin: 0 auto 24px;
    background: rgba(255,198,39,0.12); border: 2px solid rgba(255,198,39,0.4);
    display: grid; place-items: center; font-size: 28px; }
  .rmp-top { display: flex; flex-direction: column; gap: 10px; margin: 26px 0; text-align: left; }
  .rmp-top-card { display: flex; gap: 13px; align-items: center; background: #fff;
    border: 1.5px solid var(--hh-border, #E6DCD7); border-radius: 14px; padding: 14px 16px; }
  .rmp-top-face { width: 48px; height: 48px; border-radius: 50%; flex-shrink: 0; overflow: hidden;
    background: var(--hh-accent-wash, #FFF3C4); display: grid; place-items: center;
    font-family: 'Newsreader', Georgia, serif; font-size: 19px; color: var(--hh-accent-strong, #8A5A00); }
  .rmp-top-face img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rmp-top-body { min-width: 0; }
  .rmp-top-name { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600;
    color: var(--hh-ink-900, #1F1517); }
  .rmp-top-score { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 100px;
    background: var(--hh-border, #E6DCD7); color: var(--hh-ink-600, #6E5B59); }
  .rmp-top-score.strong { background: #E8F4ED; color: #0F7A43; }
  .rmp-top-sub { font-size: 12px; color: var(--hh-ink-400, #A8938F); margin-top: 2px; }
  .rmp-top-why { font-size: 12px; color: var(--hh-ink-600, #6E5B59); margin-top: 6px; }

  .rmp-nudge { text-align: left; background: #FFF8E6; border: 1px solid #FFE4A3;
    border-radius: 12px; padding: 14px 16px; font-size: 13px; line-height: 1.6;
    color: #6E5B59; margin-bottom: 24px; }
  .rmp-nudge strong { color: #8A5A00; }
  .rmp-done-actions { display: flex; flex-direction: column; align-items: center; gap: 4px; }

  @media (max-width: 520px) {
    .rmp-grid-2 { grid-template-columns: 1fr; }
    .rmp-headline { font-size: 26px; }
    .rmp-page { padding: 36px 16px 80px; }
  }

  ${ROOMMATE_PHOTO_CSS}
  ${ROOMMATE_BOARD_CSS}
`
