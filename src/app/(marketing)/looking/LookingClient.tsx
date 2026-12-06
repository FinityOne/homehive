'use client'

/**
 * "Tell us what you're looking for" — the demand-side intake form.
 *
 * This replaces the thing students actually do today, which is post "ASU
 * junior looking for a private room under $800, walkable, move in August" into
 * a Facebook group and refresh it for a week. That post works because it costs
 * nothing to write and asks for no account. So this form holds to the same
 * bargain, and every design decision below follows from it:
 *
 *   • No login, ever. The only required answers are what they want, their
 *     first name and an email — everything else can be skipped, and the
 *     Continue button never blocks on an optional question.
 *   • Tap, don't type. Phone-first: big targets, chips instead of dropdowns
 *     (a <select> on iOS is a modal wheel, which is the slowest control on the
 *     device), one question per idea, and a native date input only where a
 *     date genuinely matters.
 *   • The progress bar is honest. It counts the steps that will actually be
 *     shown, so a student can see the end from the first screen — the single
 *     biggest driver of completion on a multi-step form.
 *   • It ends with something, not a thank-you. The matches come back in the
 *     POST response and render in place, with the misses printed on each card.
 *     See src/lib/housingMatch.ts for why the gaps are shown rather than hidden.
 *
 * Validation is mirrored server-side in src/app/api/housing-requests/route.ts,
 * which is the copy that counts — this one only exists to keep a student from
 * reaching the end and being told no.
 */

import { Suspense, useState, useMemo, useRef, useEffect } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { getAnonId, getSessionId } from '@/lib/visitorId'
import {
  REQUEST_TYPES, SPACE_TYPES, LEASE_LENGTHS, COMMUTE_MODES, COMMUTE_CEILINGS,
  PARKING_NEEDS, FURNISHED_PREFS, LAUNDRY_PREFS, CONTACT_PREFS,
  BUDGET_BANDS, AREA_CHIPS, MUST_HAVE_CHIPS, SCHOOL_CHIPS, STUDENT_YEARS,
  type RequestType, type SpaceType, type LeaseLength, type CommuteMode,
  type ParkingNeed, type FurnishedPref, type LaundryPref, type PreferredContact,
} from '@/lib/housingRequests'

// ── WHAT THE RESULTS SCREEN RENDERS ──────────────────────────────────────────
// The shape the POST route returns: deliberately not a `Property`, because the
// response is public and a Property row carries owner ids and internal status.

type MatchCard = {
  slug: string
  name: string
  image: string | null
  price: number
  beds: number
  baths: number
  listingType: 'standard_rental' | 'sublease' | 'lease_transfer'
  score: number
  tier: 'strong' | 'close'
  reasons: string[]
  misses: string[]
  commuteMinutes: number
}

type SubmitResponse = {
  success: true
  id: string
  emailSent: boolean
  emptyReason: 'no_inventory' | 'roommate_request' | 'nothing_close' | null
  matches: MatchCard[]
}

// ── FORM STATE ───────────────────────────────────────────────────────────────

type Form = {
  request_type: RequestType | null
  space_type: SpaceType | null
  occupants: number
  open_to_strangers: boolean | null
  budget_min: number | null
  budget_max: number | null
  budget_includes_utilities: boolean | null
  move_in_from: string
  move_in_flexible: boolean
  move_out_by: string
  lease_length: LeaseLength | null
  commute_mode: CommuteMode | null
  max_commute_minutes: number | null
  areas: string[]
  parking: ParkingNeed | null
  furnished: FurnishedPref | null
  laundry: LaundryPref | null
  has_pets: boolean
  pet_details: string
  must_haves: string[]
  first_name: string
  last_name: string
  email: string
  phone: string
  preferred_contact: PreferredContact | null
  school: string
  student_year: string
  notes: string
}

const EMPTY: Form = {
  request_type: null, space_type: null, occupants: 1, open_to_strangers: null,
  budget_min: null, budget_max: null, budget_includes_utilities: null,
  move_in_from: '', move_in_flexible: false, move_out_by: '', lease_length: null,
  commute_mode: null, max_commute_minutes: null, areas: [],
  parking: null, furnished: null, laundry: null, has_pets: false, pet_details: '',
  must_haves: [],
  first_name: '', last_name: '', email: '', phone: '', preferred_contact: null,
  school: '', student_year: '', notes: '',
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

/**
 * The steps, in order.
 *
 * `space` is dropped for a roommate request: someone who already has the place
 * and needs a person is not choosing between a private and a shared room, and
 * a step that does not apply is worse than one more step — it makes the whole
 * form feel like it was written for somebody else. Dropping it from this array
 * also shortens the progress bar, which is the honest thing for it to show.
 */
const ALL_STEPS = ['what', 'space', 'money', 'where', 'extras', 'you'] as const
type StepId = (typeof ALL_STEPS)[number]

function stepsFor(type: RequestType | null): StepId[] {
  if (type === 'roommate') return ALL_STEPS.filter(s => s !== 'space')
  return [...ALL_STEPS]
}

const STEP_TITLE: Record<StepId, string> = {
  what: "What are you looking for?",
  space: 'The space',
  money: 'Budget & timing',
  where: 'How close to campus?',
  extras: 'Anything else that matters?',
  you: 'Where should we send matches?',
}

const STEP_SUB: Record<StepId, string> = {
  what: 'Pick the one that fits best. You can say more on the next screens.',
  space: 'Roughly what you want to live in, and who with.',
  money: 'A range is fine — we show what is close, not just what is exact.',
  where: 'We measure door-to-door, including locking up a bike or parking a car.',
  extras: 'All optional. Skip it if none of it matters to you.',
  you: 'We email you the matches and keep your request on file for new listings.',
}

// ── THE NEXT TWELVE MONTHS, AS CHIPS ─────────────────────────────────────────

/**
 * Move-in options as months rather than a date picker.
 *
 * Students think in "August" and "after winter break", not in calendar days,
 * and a native date input on a phone is four taps to get to next August. The
 * value is the first of the month, which is also when almost every student
 * lease starts; the exact-date input on the same step is there for the
 * minority who have a real date.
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

// ── CONTROLS ─────────────────────────────────────────────────────────────────

function Chip({ label, selected, onClick, wide }: {
  label: string; selected: boolean; onClick: () => void; wide?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`lk-chip${selected ? ' is-on' : ''}${wide ? ' is-wide' : ''}`}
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
    <button type="button" onClick={onClick} aria-pressed={selected} className={`lk-card${selected ? ' is-on' : ''}`}>
      {glyph && <span className="lk-card-glyph" aria-hidden="true">{glyph}</span>}
      <span className="lk-card-text">
        <span className="lk-card-label">{label}</span>
        {hint && <span className="lk-card-hint">{hint}</span>}
      </span>
      <span className="lk-card-tick" aria-hidden="true">✓</span>
    </button>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="lk-field">
      <div className="lk-label">{label}</div>
      {hint && <div className="lk-hint">{hint}</div>}
      {children}
    </div>
  )
}

/** A yes/no, as two chips. Never a checkbox — too small a target on a phone. */
function YesNo({ value, onChange, yes = 'Yes', no = 'No' }: {
  value: boolean | null; onChange: (v: boolean) => void; yes?: string; no?: string
}) {
  return (
    <div className="lk-chips">
      <Chip label={yes} selected={value === true} onClick={() => onChange(true)} />
      <Chip label={no} selected={value === false} onClick={() => onChange(false)} />
    </div>
  )
}

// ── RESULTS ──────────────────────────────────────────────────────────────────

const LISTING_TYPE_LABEL: Record<MatchCard['listingType'], string> = {
  standard_rental: 'Standard lease',
  sublease: 'Sublease',
  lease_transfer: 'Lease transfer',
}

function ResultCard({ m }: { m: MatchCard }) {
  return (
    <Link href={`/homes/${m.slug}`} className="lk-res">
      <div className="lk-res-media">
        {m.image
          ? <img src={m.image} alt={m.name} loading="lazy" />
          : <div className="lk-res-ph" aria-hidden="true">🏠</div>}
        <span className={`lk-res-tier is-${m.tier}`}>
          {m.tier === 'strong' ? 'Fits what you asked' : 'Close'}
        </span>
      </div>
      <div className="lk-res-body">
        <div className="lk-res-name">{m.name}</div>
        <div className="lk-res-meta">
          <strong>${m.price.toLocaleString('en-US')}</strong>/mo
          <span aria-hidden="true"> · </span>{m.commuteMinutes} min to campus
          {m.beds ? <><span aria-hidden="true"> · </span>{m.beds} bed{m.beds === 1 ? '' : 's'}</> : null}
          {m.listingType !== 'standard_rental' && (
            <><span aria-hidden="true"> · </span>{LISTING_TYPE_LABEL[m.listingType]}</>
          )}
        </div>
        <div className="lk-res-chips">
          {m.reasons.slice(0, 3).map(r => <span key={r} className="lk-tag is-good">{r}</span>)}
          {/* The gaps, printed. A results screen that hides them is the reason
              students stop trusting a matcher — see housingMatch.ts. */}
          {m.misses.slice(0, 2).map(r => <span key={r} className="lk-tag is-warn">{r}</span>)}
        </div>
      </div>
    </Link>
  )
}

function Results({ res, form, onRestart }: { res: SubmitResponse; form: Form; onRestart: () => void }) {
  const strong = res.matches.filter(m => m.tier === 'strong')
  const close = res.matches.filter(m => m.tier === 'close')

  return (
    <div className="lk-done">
      <div className="lk-done-head">
        <div className="lk-done-tick" aria-hidden="true">✓</div>
        <h1 className="lk-done-h1">
          {res.matches.length
            ? <>We found <em>{res.matches.length} place{res.matches.length === 1 ? '' : 's'}</em> for you</>
            : <>Your request is <em>in</em></>}
        </h1>
        <p className="lk-done-sub">
          {res.emailSent
            ? <>A copy is on its way to <strong>{form.email}</strong>, with everything below.</>
            : <>We have saved it. If the confirmation email does not arrive, write to{' '}
              <a href="mailto:hello@homehive.live">hello@homehive.live</a>.</>}
        </p>
      </div>

      {strong.length > 0 && (
        <section className="lk-group">
          <h2 className="lk-group-h is-good">Fits what you asked for</h2>
          <div className="lk-res-grid">{strong.map(m => <ResultCard key={m.slug} m={m} />)}</div>
        </section>
      )}

      {close.length > 0 && (
        <section className="lk-group">
          <h2 className="lk-group-h is-warn">Close, with trade-offs</h2>
          <p className="lk-group-note">
            These miss on something you asked for. The gap is named on each one so you can judge it yourself.
          </p>
          <div className="lk-res-grid">{close.map(m => <ResultCard key={m.slug} m={m} />)}</div>
        </section>
      )}

      {/* Nothing to show. Three different situations, and none of them is a
          dead end — the student is the most valuable row in the table at this
          point, so each branch hands them a real next step. */}
      {res.matches.length === 0 && (
        <div className="lk-empty">
          {res.emptyReason === 'roommate_request' ? (
            <>
              <div className="lk-empty-h">Next: your roommate profile</div>
              <p>
                You have the place and need the person — so listings are not what you need from us.
                Roommate matching pairs you with students by budget, move-in and lifestyle, and takes
                about two minutes.
              </p>
              <Link href="/roommates" className="lk-btn is-primary">Build your roommate profile →</Link>
            </>
          ) : res.emptyReason === 'no_inventory' ? (
            <>
              <div className="lk-empty-h">We will come to you</div>
              <p>
                Nothing is live right now that we would honestly put in front of you. Your request is on
                file, and new places near ASU are added every week — yours is the list we check them against.
              </p>
              <Link href="/homes" className="lk-btn is-ghost">Browse what is listed →</Link>
            </>
          ) : (
            <>
              <div className="lk-empty-h">Nothing close enough yet</div>
              <p>
                We scored everything live against your answers and nothing scored well enough that we would
                call it a match. That is worth knowing — your request now sits on the list we check every
                new listing against, and we will email you the moment something fits.
              </p>
              <Link href="/homes" className="lk-btn is-ghost">Browse everything near ASU →</Link>
            </>
          )}
        </div>
      )}

      <div className="lk-done-foot">
        <Link href="/homes" className="lk-btn is-ghost">See all homes near ASU</Link>
        <button type="button" onClick={onRestart} className="lk-btn is-text">Start another request</button>
      </div>
    </div>
  )
}

// ── THE FORM ─────────────────────────────────────────────────────────────────

/**
 * `?for=` — the home page's shortcut chips, and any link that already knows
 * what the student wants.
 *
 * It pre-answers the one question that shapes the rest and opens the form on
 * step 2, which is the whole point of the chips: a student who clicked "A
 * lease takeover" has already answered question one and being asked it again
 * is the site not listening. An unrecognised value is ignored rather than
 * errored — a stale or hand-edited link should simply start at the beginning.
 */
function prefillFromQuery(raw: string | null): RequestType | null {
  if (!raw) return null
  return REQUEST_TYPES.some(o => o.value === raw) ? (raw as RequestType) : null
}

export default function LookingClient() {
  return (
    // useSearchParams needs a boundary for this page to stay statically
    // rendered; without it the whole route opts into dynamic rendering and the
    // first screen of the form waits on the server.
    <Suspense fallback={null}>
      <LookingForm />
    </Suspense>
  )
}

function LookingForm() {
  const params = useSearchParams()
  const prefill = useMemo(() => prefillFromQuery(params.get('for')), [params])

  const [form, setForm] = useState<Form>(() =>
    prefill ? { ...EMPTY, request_type: prefill } : EMPTY)
  const [index, setIndex] = useState(prefill ? 1 : 0)
  const [touched, setTouched] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SubmitResponse | null>(null)
  const topRef = useRef<HTMLDivElement | null>(null)

  const steps = useMemo(() => stepsFor(form.request_type), [form.request_type])
  const step = steps[Math.min(index, steps.length - 1)]
  const isLast = index === steps.length - 1

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm(f => ({ ...f, [key]: value }))

  const toggle = (key: 'areas' | 'must_haves', value: string) =>
    setForm(f => ({
      ...f,
      [key]: f[key].includes(value) ? f[key].filter(v => v !== value) : [...f[key], value],
    }))

  // Each step scrolls its own heading into view. Without this, advancing on a
  // phone leaves the student looking at the middle of the next question with
  // the heading off-screen above them.
  useEffect(() => {
    if (!touched) return
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [index, touched])

  /**
   * Only two gates in the whole form, and both are on answers we cannot act
   * without. Everything else advances freely — a Continue button greyed out
   * over an optional question is the most common way a form like this loses
   * people, and it loses them silently.
   */
  const blocked = (): string | null => {
    if (step === 'what' && !form.request_type) return 'Pick what you are looking for.'
    if (step === 'you') {
      if (!form.first_name.trim()) return 'We need a first name to put on your request.'
      if (!EMAIL_RE.test(form.email.trim())) return 'Enter an email we can send matches to.'
    }
    return null
  }

  const advance = () => {
    const why = blocked()
    if (why) { setError(why); return }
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
  const pickType = (t: RequestType) => {
    setForm(f => ({ ...f, request_type: t }))
    setError(null)
    setTouched(true)
    setIndex(1)
  }

  const submit = async () => {
    const why = blocked()
    if (why) { setError(why); return }

    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/housing-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim() || null,
          email: form.email.trim(),
          move_in_from: form.move_in_from || null,
          move_out_by: form.move_out_by || null,
          // Stitches this request into the same visitor journey as the
          // browsing that preceded it — same identity columns as
          // property_page_views and listing_events.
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
      setResult(json as SubmitResponse)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      setError('We could not reach the server. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const months = useMemo(() => monthChips(), [])
  const shortTerm = form.request_type === 'sublease' || form.request_type === 'lease_takeover'

  if (result) {
    return (
      <main className="lk">
        <div className="lk-wrap">
          <Results res={result} form={form} onRestart={() => {
            // Back to a genuinely blank form, step one — including when the
            // visitor arrived on a `?for=` link, which would otherwise reopen
            // on step 2 of the request they have just filed.
            setResult(null); setForm(EMPTY); setIndex(0); setTouched(false); setError(null)
          }} />
        </div>
        <LookingStyles />
      </main>
    )
  }

  return (
    <main className="lk">
      {/* The progress bar. Counts only the steps that will be shown, so the
          end of the form is visible from the first screen. */}
      <div className="lk-prog" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1}>
        <div className="lk-prog-bar" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        <div className="lk-prog-meta">
          <span>Step {index + 1} of {steps.length}</span>
          <span className="lk-prog-name">{STEP_TITLE[step]}</span>
        </div>
      </div>

      <div className="lk-wrap">
        <div ref={topRef} className="lk-anchor" />

        <header className="lk-head">
          {index === 0 && (
            <div className="lk-eyebrow">Free · no account · about 90 seconds</div>
          )}
          <h1 className="lk-h1">{STEP_TITLE[step]}</h1>
          <p className="lk-sub">{STEP_SUB[step]}</p>
        </header>

        {/* ── STEP: WHAT ──────────────────────────────────────────────────── */}
        {step === 'what' && (
          <div className="lk-cards">
            {REQUEST_TYPES.map(o => (
              <BigCard
                key={o.value}
                glyph={o.glyph}
                label={o.label}
                hint={o.hint}
                selected={form.request_type === o.value}
                onClick={() => pickType(o.value)}
              />
            ))}
          </div>
        )}

        {/* ── STEP: SPACE ─────────────────────────────────────────────────── */}
        {step === 'space' && (
          <>
            <Field label="What kind of space?">
              <div className="lk-cards is-tight">
                {SPACE_TYPES.map(o => (
                  <BigCard
                    key={o.value}
                    label={o.label}
                    hint={o.hint}
                    selected={form.space_type === o.value}
                    onClick={() => set('space_type', o.value)}
                  />
                ))}
              </div>
            </Field>

            <Field label="How many of you need housing?" hint="Including you.">
              <div className="lk-chips">
                {[1, 2, 3, 4, 5, 6].map(n => (
                  <Chip
                    key={n}
                    label={n === 6 ? '6+' : String(n)}
                    selected={form.occupants === n}
                    onClick={() => set('occupants', n)}
                  />
                ))}
              </div>
            </Field>

            {/* The one lifestyle answer that is a hard filter rather than a
                score — see the disqualifiers in housingMatch.ts. */}
            <Field
              label="Open to living with people you have not met?"
              hint="A no means we will not show you rooms in shared houses, however well they price."
            >
              <YesNo
                value={form.open_to_strangers}
                onChange={v => set('open_to_strangers', v)}
                yes="Yes, that's fine"
                no="No, people I know only"
              />
            </Field>
          </>
        )}

        {/* ── STEP: MONEY & TIMING ────────────────────────────────────────── */}
        {step === 'money' && (
          <>
            <Field label="Monthly budget" hint="Per person, per month.">
              <div className="lk-chips">
                {BUDGET_BANDS.map(b => (
                  <Chip
                    key={b.label}
                    label={b.label}
                    wide
                    selected={form.budget_min === b.min && form.budget_max === b.max}
                    onClick={() => setForm(f => ({ ...f, budget_min: b.min, budget_max: b.max }))}
                  />
                ))}
              </div>
            </Field>

            <Field label="Should that cover utilities?" hint="$900 means two different things depending on the answer.">
              <YesNo
                value={form.budget_includes_utilities}
                onChange={v => set('budget_includes_utilities', v)}
                yes="Yes, all in"
                no="Rent only"
              />
            </Field>

            <Field label="When do you want to move in?">
              <div className="lk-chips">
                {months.map(m => (
                  <Chip
                    key={m.value}
                    label={m.label}
                    selected={form.move_in_from === m.value}
                    onClick={() => set('move_in_from', m.value)}
                  />
                ))}
              </div>
              <label className="lk-inline">
                <span>Or an exact date</span>
                <input
                  type="date"
                  className="lk-input is-date"
                  value={form.move_in_from}
                  onChange={e => set('move_in_from', e.target.value)}
                />
              </label>
              <div className="lk-chips lk-chips--sp">
                <Chip
                  label="My date is flexible"
                  selected={form.move_in_flexible}
                  onClick={() => set('move_in_flexible', !form.move_in_flexible)}
                />
              </div>
            </Field>

            <Field label="How long do you need it for?">
              <div className="lk-chips">
                {LEASE_LENGTHS.map(o => (
                  <Chip
                    key={o.value}
                    label={o.hint ? `${o.label} (${o.hint})` : o.label}
                    selected={form.lease_length === o.value}
                    onClick={() => set('lease_length', o.value)}
                  />
                ))}
              </div>
            </Field>

            {/* Only where an end date is part of the request. A move-out field
                on a 12-month lease search is a question with no answer. */}
            {shortTerm && (
              <Field label="Out by" hint="Leave it blank if you are flexible on the end.">
                <input
                  type="date"
                  className="lk-input is-date"
                  value={form.move_out_by}
                  onChange={e => set('move_out_by', e.target.value)}
                />
              </Field>
            )}
          </>
        )}

        {/* ── STEP: WHERE ─────────────────────────────────────────────────── */}
        {step === 'where' && (
          <>
            <Field label="How will you get to campus?">
              <div className="lk-chips">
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

            {form.commute_mode && form.commute_mode !== 'any' && (
              <Field label="Longest you would do, one way?">
                <div className="lk-chips">
                  {COMMUTE_CEILINGS.map(n => (
                    <Chip
                      key={n}
                      label={`${n} min`}
                      selected={form.max_commute_minutes === n}
                      onClick={() => set('max_commute_minutes', n)}
                    />
                  ))}
                </div>
              </Field>
            )}

            <Field label="Any areas you have in mind?" hint="Pick as many as you like, or none.">
              <div className="lk-chips">
                {AREA_CHIPS.map(a => (
                  <Chip key={a} label={a} wide selected={form.areas.includes(a)} onClick={() => toggle('areas', a)} />
                ))}
              </div>
            </Field>
          </>
        )}

        {/* ── STEP: EXTRAS (all optional) ─────────────────────────────────── */}
        {step === 'extras' && (
          <>
            <Field label="Must-haves" hint="We rank on these. A place without one is still shown, just lower.">
              <div className="lk-chips">
                {MUST_HAVE_CHIPS.map(c => (
                  <Chip key={c} label={c} selected={form.must_haves.includes(c)} onClick={() => toggle('must_haves', c)} />
                ))}
              </div>
            </Field>

            <Field label="Parking">
              <div className="lk-chips">
                {PARKING_NEEDS.map(o => (
                  <Chip key={o.value} label={o.label} selected={form.parking === o.value} onClick={() => set('parking', o.value)} />
                ))}
              </div>
            </Field>

            <Field label="Furnished?">
              <div className="lk-chips">
                {FURNISHED_PREFS.map(o => (
                  <Chip key={o.value} label={o.label} selected={form.furnished === o.value} onClick={() => set('furnished', o.value)} />
                ))}
              </div>
            </Field>

            <Field label="Laundry">
              <div className="lk-chips">
                {LAUNDRY_PREFS.map(o => (
                  <Chip key={o.value} label={o.label} selected={form.laundry === o.value} onClick={() => set('laundry', o.value)} />
                ))}
              </div>
            </Field>

            <Field label="Bringing a pet?">
              <YesNo value={form.has_pets} onChange={v => set('has_pets', v)} yes="Yes" no="No pets" />
              {form.has_pets && (
                <input
                  className="lk-input lk-input--sp"
                  placeholder="What kind? e.g. 20lb dog, house-trained"
                  value={form.pet_details}
                  maxLength={300}
                  onChange={e => set('pet_details', e.target.value)}
                />
              )}
            </Field>
          </>
        )}

        {/* ── STEP: YOU ───────────────────────────────────────────────────── */}
        {step === 'you' && (
          <>
            <div className="lk-row">
              <Field label="First name">
                <input
                  className="lk-input"
                  value={form.first_name}
                  maxLength={80}
                  autoComplete="given-name"
                  onChange={e => set('first_name', e.target.value)}
                />
              </Field>
              <Field label="Last name" hint="Optional.">
                <input
                  className="lk-input"
                  value={form.last_name}
                  maxLength={80}
                  autoComplete="family-name"
                  onChange={e => set('last_name', e.target.value)}
                />
              </Field>
            </div>

            <Field label="Email" hint="Where your matches and any new ones go.">
              <input
                className="lk-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={form.email}
                maxLength={200}
                onChange={e => set('email', e.target.value)}
              />
            </Field>

            <div className="lk-row">
              <Field label="Phone" hint="Optional — faster for tours.">
                <input
                  className="lk-input"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  maxLength={40}
                  onChange={e => set('phone', e.target.value)}
                />
              </Field>
              <Field label="Best way to reach you">
                <div className="lk-chips">
                  {CONTACT_PREFS.map(o => (
                    <Chip
                      key={o.value}
                      label={o.label}
                      selected={form.preferred_contact === o.value}
                      onClick={() => set('preferred_contact', o.value)}
                    />
                  ))}
                </div>
              </Field>
            </div>

            <Field label="School">
              <div className="lk-chips">
                {SCHOOL_CHIPS.map(s => (
                  <Chip key={s} label={s} selected={form.school === s} onClick={() => set('school', s)} />
                ))}
              </div>
            </Field>

            <Field label="Year">
              <div className="lk-chips">
                {STUDENT_YEARS.map(s => (
                  <Chip key={s} label={s} selected={form.student_year === s} onClick={() => set('student_year', s)} />
                ))}
              </div>
            </Field>

            <Field label="Anything else?" hint="The thing a form never asks. Optional.">
              <textarea
                className="lk-input lk-textarea"
                rows={4}
                maxLength={2000}
                placeholder="e.g. I'm coming from out of state and can't tour in person until August"
                value={form.notes}
                onChange={e => set('notes', e.target.value)}
              />
            </Field>

            <p className="lk-fine">
              We use this to send you matches and to tell landlords what students are asking for —
              never your details without you asking us to. No account, no spam.
            </p>
          </>
        )}

        {error && <div className="lk-error" role="alert">{error}</div>}
      </div>

      {/* The action bar. Sticky at the foot on a phone, where a Continue button
          that scrolls away is a dead end. */}
      <div className="lk-bar">
        <div className="lk-bar-in">
          {index > 0
            ? <button type="button" onClick={back} className="lk-btn is-ghost" disabled={submitting}>Back</button>
            : <Link href="/homes" className="lk-btn is-text">Just browse instead</Link>}

          {isLast ? (
            <button type="button" onClick={submit} className="lk-btn is-primary" disabled={submitting}>
              {submitting ? 'Finding matches…' : 'See my matches'}
            </button>
          ) : (
            <button type="button" onClick={advance} className="lk-btn is-primary" disabled={submitting}>
              Continue
            </button>
          )}
        </div>
      </div>

      <LookingStyles />
    </main>
  )
}

// ── STYLES ───────────────────────────────────────────────────────────────────
// Scoped to `.lk`, built on the public brand tokens so this page cannot drift
// from the rest of the marketing site. Gold is the action colour and never
// carries text on a light band — it is 1.6:1 on cream.

function LookingStyles() {
  return (
    <style>{`
      .lk { background: var(--hh-bg); min-height: 100vh; padding-bottom: 120px;
            font-family: var(--hh-font-ui, Geist, sans-serif); color: var(--hh-text); }

      /* ── PROGRESS ── */
      .lk-prog { position: sticky; top: 0; z-index: 20; background: var(--hh-bg);
                 border-bottom: 1px solid var(--hh-border-faint); }
      .lk-prog-bar { height: 4px; background: var(--hh-hive-800);
                     transition: width 0.35s cubic-bezier(.4,0,.2,1); }
      .lk-prog-meta { display: flex; justify-content: space-between; align-items: center; gap: 12px;
                      max-width: 720px; margin: 0 auto; padding: 9px 16px;
                      font-size: 12px; font-weight: 600; color: var(--hh-text-muted); }
      .lk-prog-name { color: var(--hh-hive-800); font-weight: 600;
                      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

      .lk-wrap { max-width: 720px; margin: 0 auto; padding: 0 16px; }
      .lk-anchor { height: 1px; scroll-margin-top: 90px; }

      /* ── HEADINGS ── */
      .lk-head { padding: 34px 0 26px; }
      .lk-eyebrow { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: 0.08em;
                    text-transform: uppercase; color: var(--hh-honey-700);
                    background: var(--hh-honey-50); border: 1px solid var(--hh-honey-200);
                    border-radius: 100px; padding: 5px 13px; margin-bottom: 16px; }
      .lk-h1 { font-family: var(--hh-font-display, Newsreader, serif); font-weight: 350;
               font-size: clamp(27px, 5.6vw, 40px); line-height: 1.1; letter-spacing: -0.025em;
               color: var(--hh-hive-800); margin: 0 0 10px; }
      .lk-sub { font-size: 15px; line-height: 1.6; color: var(--hh-text-muted); margin: 0; max-width: 56ch; }

      /* ── BIG CARDS ── */
      .lk-cards { display: grid; gap: 10px; }
      .lk-cards.is-tight { gap: 8px; }
      .lk-card { display: flex; align-items: center; gap: 14px; width: 100%; text-align: left;
                 background: #fff; border: 1.5px solid var(--hh-border-faint); border-radius: 14px;
                 padding: 16px 18px; cursor: pointer; font-family: inherit;
                 transition: border-color .15s, box-shadow .15s, transform .1s;
                 /* 44px is the smallest reliable touch target; these are well over. */
                 min-height: 62px; }
      .lk-card:hover { border-color: var(--hh-hive-800); }
      .lk-card:active { transform: scale(0.995); }
      .lk-card.is-on { border-color: var(--hh-hive-800); box-shadow: 0 0 0 3px var(--hh-hive-50); }
      .lk-card-glyph { font-size: 23px; line-height: 1; flex-shrink: 0; }
      .lk-card-text { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
      .lk-card-label { font-size: 15.5px; font-weight: 600; color: var(--hh-text); }
      .lk-card-hint { font-size: 13px; line-height: 1.45; color: var(--hh-text-muted); }
      .lk-card-tick { flex-shrink: 0; width: 24px; height: 24px; border-radius: 50%;
                      background: var(--hh-hive-800); color: #fff; font-size: 12px; font-weight: 700;
                      display: grid; place-items: center; opacity: 0; transition: opacity .15s; }
      .lk-card.is-on .lk-card-tick { opacity: 1; }

      /* ── FIELDS & CHIPS ── */
      .lk-field { margin-bottom: 28px; }
      .lk-label { font-size: 14.5px; font-weight: 600; color: var(--hh-text); margin-bottom: 4px; }
      .lk-hint { font-size: 12.5px; line-height: 1.5; color: var(--hh-text-muted); margin-bottom: 11px; }
      .lk-label + .lk-chips, .lk-label + .lk-cards, .lk-label + .lk-input { margin-top: 10px; }

      .lk-chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .lk-chips--sp { margin-top: 12px; }
      .lk-chip { font-family: inherit; font-size: 13.5px; font-weight: 500; cursor: pointer;
                 /* Tall enough to hit reliably with a thumb. */
                 min-height: 42px; padding: 10px 16px; border-radius: 100px;
                 background: #fff; color: var(--hh-text-2);
                 border: 1.5px solid var(--hh-border-faint);
                 transition: all .13s; white-space: nowrap; }
      .lk-chip.is-wide { white-space: normal; text-align: left; }
      .lk-chip:hover { border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
      .lk-chip.is-on { background: var(--hh-hive-800); border-color: var(--hh-hive-800);
                       color: #fff; font-weight: 600; }

      /* ── INPUTS ── */
      .lk-input { width: 100%; box-sizing: border-box; font-family: inherit;
                  /* 16px exactly: anything smaller makes iOS Safari zoom the
                     page on focus, which on a long form is disorienting. */
                  font-size: 16px; padding: 13px 15px; border-radius: 11px;
                  border: 1.5px solid var(--hh-border-faint); background: #fff;
                  color: var(--hh-text); outline: none; transition: border-color .13s, box-shadow .13s; }
      .lk-input:focus { border-color: var(--hh-hive-800); box-shadow: 0 0 0 3px var(--hh-hive-50); }
      .lk-input.is-date { max-width: 220px; }
      .lk-input--sp { margin-top: 10px; }
      .lk-textarea { resize: vertical; line-height: 1.55; }
      .lk-inline { display: flex; align-items: center; gap: 10px; margin-top: 12px;
                   font-size: 13px; color: var(--hh-text-muted); flex-wrap: wrap; }
      .lk-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
      .lk-fine { font-size: 12.5px; line-height: 1.6; color: var(--hh-text-muted);
                 border-top: 1px solid var(--hh-border-faint); padding-top: 16px; margin: 4px 0 0; }

      .lk-error { background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239;
                  font-size: 13.5px; font-weight: 500; border-radius: 11px;
                  padding: 12px 15px; margin: 4px 0 8px; }

      /* ── ACTION BAR ── */
      .lk-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 25;
                background: rgba(255,247,242,0.94); backdrop-filter: blur(10px);
                border-top: 1px solid var(--hh-border-faint); }
      .lk-bar-in { max-width: 720px; margin: 0 auto; padding: 13px 16px;
                   display: flex; align-items: center; justify-content: space-between; gap: 12px;
                   padding-bottom: calc(13px + env(safe-area-inset-bottom)); }

      .lk-btn { display: inline-flex; align-items: center; justify-content: center;
                font-family: inherit; font-size: 15px; font-weight: 600; cursor: pointer;
                min-height: 50px; padding: 14px 26px; border-radius: 100px;
                text-decoration: none; border: 1.5px solid transparent; transition: all .15s; }
      .lk-btn:disabled { opacity: 0.55; cursor: default; }
      /* Gold is the one action colour, and it carries dark text — never white. */
      .lk-btn.is-primary { background: var(--hh-honey-600); color: var(--hh-ink-900);
                           box-shadow: 0 6px 18px rgba(255,198,39,0.3); flex: 1; max-width: 300px; }
      .lk-btn.is-primary:hover:not(:disabled) { background: var(--hh-hive-800); color: #fff; }
      .lk-btn.is-ghost { background: #fff; color: var(--hh-text-2); border-color: var(--hh-border); }
      .lk-btn.is-ghost:hover { border-color: var(--hh-hive-800); color: var(--hh-hive-800); }
      .lk-btn.is-text { background: none; color: var(--hh-text-muted); padding: 14px 6px;
                        text-decoration: underline; text-underline-offset: 3px; font-weight: 500; }
      .lk-btn.is-text:hover { color: var(--hh-hive-800); }

      /* ── RESULTS ── */
      .lk-done { padding: 34px 0 20px; }
      .lk-done-head { text-align: center; margin-bottom: 36px; }
      .lk-done-tick { width: 46px; height: 46px; margin: 0 auto 16px; border-radius: 50%;
                      background: var(--hh-status-verified); color: #fff;
                      font-size: 21px; font-weight: 700; display: grid; place-items: center; }
      .lk-done-h1 { font-family: var(--hh-font-display, Newsreader, serif); font-weight: 350;
                    font-size: clamp(27px, 5.6vw, 42px); line-height: 1.1; letter-spacing: -0.025em;
                    color: var(--hh-hive-800); margin: 0 0 10px; }
      .lk-done-h1 em { font-style: italic; }
      .lk-done-sub { font-size: 15px; line-height: 1.6; color: var(--hh-text-muted); margin: 0; }
      .lk-done-sub a { color: var(--hh-hive-800); }

      .lk-group { margin-bottom: 34px; }
      .lk-group-h { font-size: 11.5px; font-weight: 700; letter-spacing: 0.08em;
                    text-transform: uppercase; margin: 0 0 6px; }
      .lk-group-h.is-good { color: var(--hh-status-verified); }
      .lk-group-h.is-warn { color: var(--hh-honey-700); }
      .lk-group-note { font-size: 13px; line-height: 1.55; color: var(--hh-text-muted); margin: 0 0 14px; }

      .lk-res-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; }
      .lk-res { display: flex; flex-direction: column; text-decoration: none; background: #fff;
                border: 1px solid var(--hh-border-faint); border-radius: 15px; overflow: hidden;
                transition: border-color .15s, transform .15s, box-shadow .15s; }
      .lk-res:hover { border-color: var(--hh-hive-800); transform: translateY(-2px);
                      box-shadow: 0 10px 26px rgba(31,21,23,0.09); }
      .lk-res-media { position: relative; aspect-ratio: 16 / 10; background: var(--hh-bg-alt); }
      .lk-res-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .lk-res-ph { width: 100%; height: 100%; display: grid; place-items: center; font-size: 30px; opacity: .35; }
      .lk-res-tier { position: absolute; top: 10px; left: 10px; font-size: 10.5px; font-weight: 700;
                     letter-spacing: 0.04em; text-transform: uppercase; padding: 5px 10px;
                     border-radius: 100px; }
      .lk-res-tier.is-strong { background: #ecfdf3; color: #166534; border: 1px solid #bbf7d0; }
      .lk-res-tier.is-close  { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
      .lk-res-body { padding: 13px 15px 15px; }
      .lk-res-name { font-size: 15px; font-weight: 600; color: var(--hh-text); margin-bottom: 3px;
                     line-height: 1.3; }
      .lk-res-meta { font-size: 12.5px; color: var(--hh-text-muted); margin-bottom: 10px; }
      .lk-res-meta strong { color: var(--hh-text); font-weight: 700; }
      .lk-res-chips { display: flex; flex-wrap: wrap; gap: 5px; }
      .lk-tag { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 100px; }
      .lk-tag.is-good { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
      .lk-tag.is-warn { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }

      .lk-empty { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 16px;
                  padding: 26px 24px; margin-bottom: 28px; }
      .lk-empty-h { font-family: var(--hh-font-display, Newsreader, serif); font-size: 21px;
                    font-weight: 400; color: var(--hh-hive-800); margin-bottom: 9px; }
      .lk-empty p { font-size: 14.5px; line-height: 1.65; color: var(--hh-text-2); margin: 0 0 18px; }

      .lk-done-foot { display: flex; align-items: center; justify-content: center; gap: 14px;
                      flex-wrap: wrap; border-top: 1px solid var(--hh-border-faint); padding-top: 26px; }

      /* ── PHONE ── */
      @media (max-width: 640px) {
        .lk-head { padding: 26px 0 20px; }
        .lk-row { grid-template-columns: 1fr; gap: 0; }
        .lk-res-grid { grid-template-columns: 1fr; }
        .lk-prog-name { display: none; }
        /* The primary action takes the width it needs to be hit without aiming. */
        .lk-btn.is-primary { max-width: none; }
        .lk-btn.is-ghost { padding: 14px 20px; }
        .lk-done-foot { flex-direction: column; }
        .lk-done-foot .lk-btn { width: 100%; }
      }
    `}</style>
  )
}
