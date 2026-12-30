'use client'

/**
 * Roommate matching, in the member portal.
 *
 * The public `/roommates` form is where a student *starts*; this is where the
 * profile lives afterwards. Three tabs, in the order a student uses them:
 *
 *   • **Profile** — what other students see, editable, with the strength meter
 *     that tells them what is still missing and why it costs them replies. The
 *     photo sits at the very top because it is the heaviest item on that meter
 *     and the one most students have not done.
 *   • **Matches** — the ranked board. Every card prints what the two of them
 *     agree on *and* where they do not, because a bare percentage is a slot
 *     machine and the differences are what a student actually needs to read.
 *   • **Requests** — the ones waiting on an answer, and the ones already
 *     accepted, which is the only place a phone number ever appears.
 *
 * Everything here is read through `/api/roommates/*`, never straight from the
 * table: those routes project other students down to a safe card. The portal
 * has no business holding anybody's email but its own user's.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { supabase, getCurrentUser } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import Icon from '@/components/NavIcons'
import TenantSheet from '@/components/tenant/TenantSheet'
import {
  TenantStyles, PageHead, Section, Empty, Badge, PageSkeleton, Tabs, useUrlTab,
} from '@/components/tenant/TenantFrame'
import { RoommatePhoto, PhotoAdvice, ROOMMATE_PHOTO_CSS } from '@/components/tenant/RoommatePhoto'
import { INTEREST_OPTIONS, CAMPUS_OPTIONS, type ProfileStrength } from '@/lib/roommateMatch'
import {
  BUDGET_BANDS, budgetBandFor, VISIBILITY_COPY, type RoommateCard, type RoommateProfileRow,
} from '@/lib/roommateProfile'

// ── The form's own option lists, mirrored from /roommates ─────────────────────
// Kept as plain arrays rather than imported from the marketing page: that page
// is a client component with its own layout, and importing it here would pull a
// whole wizard into the portal bundle for four string lists.
const GRAD_OPTIONS = [
  'Spring 2026', 'Fall 2026', 'Spring 2027', 'Fall 2027',
  'Spring 2028', 'Fall 2028', 'Grad student', 'PhD candidate', 'Exchange student',
]
const HOUSING_OPTIONS = ['Room in shared house', 'Full apartment', 'Either works']
const MOVEIN_OPTIONS = ['Aug 2025', 'Jan 2026', 'Aug 2026', 'Flexible']
const ROOMMATES_OPTIONS = [
  { label: '0 (solo)', value: 0 }, { label: '1', value: 1 },
  { label: '2', value: 2 }, { label: '3+', value: 3 },
]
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

type MatchRow = {
  profileId: string
  score: number
  tier: 'strong' | 'close'
  agreements: string[]
  differences: string[]
  knownShare: number
  card: RoommateCard
  connection: { status: 'pending' | 'accepted' | 'declined'; incoming: boolean } | null
}

type RequestRow = {
  connectionId: string
  sentAt: string
  message: string | null
  score: number | null
  card: RoommateCard
}

type Payload = {
  profile: RoommateProfileRow | null
  strength: ProfileStrength | null
  matches: MatchRow[]
  requests: RequestRow[]
  accepted: { connectionId: string; card: RoommateCard }[]
  poolSize: number
}

/** One conversation in the list. `lastAt` is what it sorts on, server-side. */
type ThreadSummary = {
  connectionId: string
  card: RoommateCard
  unread: number
  messageCount: number
  lastMessage: { body: string; at: string; fromMe: boolean } | null
  lastAt: string
}

/** One bubble. `isRequest` marks the synthetic first message — the line the
 *  sender attached to their original request, which predates the thread. */
type ThreadMessage = {
  id: string
  body: string
  at: string
  fromMe: boolean
  isRequest: boolean
}

const TABS = ['profile', 'matches', 'requests', 'messages'] as const
type Tab = (typeof TABS)[number]

async function authedFetch(url: string, init?: RequestInit) {
  const { data: { session } } = await supabase.auth.getSession()
  return fetch(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token ?? ''}`,
    },
  })
}

export default function RoommatesPortalPage() {
  const router = useRouter()
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null)
  const [tab, setTab] = useUrlTab<Tab>('tab', TABS, 'profile')
  /** Conversations, loaded alongside the board so the tab's unread badge is
   *  right before the tab is ever opened. */
  const [threads, setThreads] = useState<ThreadSummary[]>([])
  const [unread, setUnread] = useState(0)
  /** Which conversation is open, by connection id. */
  const [openThreadId, setOpenThreadId] = useState<string | null>(null)
  /** Set by the `?message=` deep link when the student has to ask first. */
  const [askProfileId, setAskProfileId] = useState<string | null>(null)
  /** So the deep link is acted on once rather than on every reload. */
  const deepLinkDone = useRef(false)

  const say = useCallback((msg: string, bad = false) => {
    setToast({ msg, bad })
    setTimeout(() => setToast(null), 4000)
  }, [])

  const loadThreads = useCallback(async () => {
    const res = await authedFetch('/api/roommates/messages')
    if (!res.ok) return
    const json = await res.json().catch(() => null)
    if (!json) return
    setThreads(json.threads ?? [])
    setUnread(json.unread ?? 0)
  }, [])

  const load = useCallback(async () => {
    // The board and the conversations are independent reads, so they go out
    // together; a slow mailbox must not hold up the matches.
    const [res] = await Promise.all([authedFetch('/api/roommates/matches'), loadThreads()])
    if (!res.ok) { setLoading(false); return }
    setData(await res.json())
    setLoading(false)
  }, [loadThreads])

  useEffect(() => {
    document.title = 'Roommate matching — Member Portal | HomeHive'
  }, [])

  useEffect(() => {
    let cancelled = false
    const boot = async () => {
      const user = await getCurrentUser()
      if (!user) { router.push('/login?next=/dashboard/roommates'); return }
      if (cancelled) return
      setUserId(user.id)
      await load()
    }
    boot()
    return () => { cancelled = true }
  }, [router, load])

  /**
   * `?message=<profileId>` — arriving from the public board on `/roommates`.
   *
   * The board's Message button cannot know whether these two have already
   * accepted each other, so it does not try: it names a student and leaves the
   * decision here, where the connection state is known.
   *
   *   • already connected → open that conversation
   *   • not yet           → open the request sheet, because a first approach is
   *                         a request in this product and always has been. The
   *                         deep link is a shortcut through the board, not a
   *                         way around the consent step.
   *   • not a match       → say so plainly. A student can reach this URL from a
   *                         board that does not run the hard filters, and
   *                         "nothing happened" would be the worst answer.
   *
   * The parameter is stripped afterwards so a refresh, or a back-button, does
   * not reopen a sheet the student has already closed.
   */
  useEffect(() => {
    if (loading || deepLinkDone.current || !data?.profile) return
    const wanted = new URLSearchParams(window.location.search).get('message')
    if (!wanted) return
    deepLinkDone.current = true

    const thread = threads.find(t => t.card.id === wanted)
    const match = data.matches.find(m => m.profileId === wanted)

    if (thread) {
      setOpenThreadId(thread.connectionId)
      setTab('messages')
    } else if (match?.connection?.status === 'pending') {
      setTab('requests')
      say(match.connection.incoming
        ? `${match.card.firstName} has already asked you — answer it here.`
        : `You have already asked ${match.card.firstName}. They have been emailed.`)
    } else if (match) {
      setAskProfileId(wanted)
      setTab('matches')
    } else {
      setTab('matches')
      say('That student is not on your board — one of you answered something the other said was non-negotiable.', true)
    }

    const url = new URL(window.location.href)
    url.searchParams.delete('message')
    window.history.replaceState(null, '', url.toString())
  }, [loading, data, threads, setTab, say])

  if (loading) {
    return (<><TenantStyles css={PAGE_CSS} /><PageSkeleton panel cards={3} /></>)
  }

  // No profile yet. The portal does not reproduce the eighteen-question form —
  // the public flow is better at it and already exists — so this hands them to
  // it and says what it is for.
  if (!data?.profile) {
    return (
      <>
        <TenantStyles css={PAGE_CSS} />
        <div className="tp-wrap">
          <PageHead
            title="Find a roommate"
            lede="Students at ASU looking for the same kind of place, at the same time, for about the same money."
          />
          <Empty icon="users" title="You have not set up a roommate profile">
            It takes about two minutes: how you live, what you can pay, when you need
            to move — and a photo, which is the part that actually gets you replies.
            We show you students you match with; nobody sees your email or phone
            unless you both agree.
            <div style={{ marginTop: 18 }}>
              <Link className="tp-btn tp-btn-primary" href="/roommates">Set up my profile</Link>
            </div>
          </Empty>
        </div>
      </>
    )
  }

  const pendingIn = data.requests.length

  return (
    <>
      <TenantStyles css={PAGE_CSS} />
      <div className="tp-wrap">
        <PageHead
          title="Roommate matching"
          lede={
            data.profile.visibility === 'hidden'
              ? 'Your profile is hidden — you can still browse, but students cannot find or message you.'
              : 'Students at ASU who are looking for what you are looking for.'
          }
        />

        <Tabs
          tabs={[
            { id: 'profile', label: 'My profile' },
            { id: 'matches', label: 'Matches', badge: data.matches.length },
            { id: 'requests', label: 'Requests', badge: pendingIn },
            { id: 'messages', label: 'Messages', badge: unread },
          ]}
          active={tab}
          onChange={setTab}
        />

        {tab === 'profile' && userId && (
          <ProfileTab
            userId={userId}
            profile={data.profile}
            strength={data.strength}
            onSaved={(profile, strength) => setData(d => (d ? { ...d, profile, strength } : d))}
            say={say}
          />
        )}

        {tab === 'matches' && (
          <MatchesTab
            data={data}
            reload={load}
            say={say}
            onGoToProfile={() => setTab('profile')}
            askProfileId={askProfileId}
            onAskHandled={() => setAskProfileId(null)}
          />
        )}

        {tab === 'requests' && (
          <RequestsTab data={data} reload={load} say={say} />
        )}

        {tab === 'messages' && (
          <MessagesTab
            threads={threads}
            openId={openThreadId}
            onOpen={setOpenThreadId}
            reload={loadThreads}
            say={say}
            onGoToMatches={() => setTab('matches')}
          />
        )}
      </div>

      {toast && (
        <div className={`rm-toast${toast.bad ? ' bad' : ''}`} role="status">{toast.msg}</div>
      )}
    </>
  )
}

// ─── Profile ──────────────────────────────────────────────────────────────────

function ProfileTab({
  userId, profile, strength, onSaved, say,
}: {
  userId: string
  profile: RoommateProfileRow
  strength: ProfileStrength | null
  onSaved: (p: RoommateProfileRow, s: ProfileStrength) => void
  say: (msg: string, bad?: boolean) => void
}) {
  const [form, setForm] = useState(() => ({
    first_name: profile.first_name ?? '',
    last_name: profile.last_name ?? '',
    phone: profile.phone ?? '',
    headline: profile.headline ?? '',
    about_me: profile.about_me ?? '',
    major: profile.major ?? '',
    campus: profile.campus ?? '',
    grad_semester: profile.grad_semester ?? '',
    housing_type: profile.housing_type ?? '',
    move_in_month: profile.move_in_month ?? '',
    budget: budgetBandFor(profile.budget_min, profile.budget_max),
    roommates_wanted: profile.roommates_wanted ?? 1,
    sleep_schedule: profile.sleep_schedule ?? '',
    cleanliness: profile.cleanliness ?? '',
    guests_frequency: profile.guests_frequency ?? '',
    noise_preference: profile.noise_preference ?? '',
    pets: profile.pets ?? '',
    smoking: profile.smoking ?? '',
    gender: profile.gender ?? '',
    gender_preference: profile.gender_preference ?? 'No preference',
    interests: profile.interests ?? [],
  }))
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm(f => ({ ...f, [key]: value }))
    setDirty(true)
  }

  /**
   * Save a patch.
   *
   * The photo and the visibility switch save on the spot rather than waiting for
   * the Save button: a student who uploads a photo and closes the tab has
   * uploaded a photo, and a student who presses "Hide me" means now.
   */
  const patch = async (body: Record<string, unknown>, successMsg?: string) => {
    const res = await authedFetch('/api/roommates/me', { method: 'PATCH', body: JSON.stringify(body) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { say(json.error || 'That did not save. Please try again.', true); return false }
    onSaved(json.profile, json.strength)
    if (successMsg) say(successMsg)
    return true
  }

  const save = async () => {
    setSaving(true)
    const ok = await patch({ ...form }, 'Profile saved.')
    if (ok) setDirty(false)
    setSaving(false)
  }

  const hidden = profile.visibility === 'hidden'

  return (
    <>
      {/* The meter, and the one thing to do next. Above the fields, because
          "add a photo" is more use to a student than a text input is. */}
      {strength && <StrengthPanel strength={strength} />}

      <Section title="Your photo">
        <div className="tp-card">
          <div className="tp-card-bd">
            <RoommatePhoto
              userId={userId}
              photoUrl={profile.photo_url}
              firstName={profile.first_name}
              onChange={async url => {
                await patch({ photo_url: url }, url ? 'Photo updated.' : 'Photo removed.')
              }}
              onError={msg => say(msg, true)}
            />
            <div style={{ marginTop: 18 }}><PhotoAdvice /></div>
          </div>
        </div>
      </Section>

      <Section title="What students read first">
        <div className="tp-card">
          <div className="tp-card-bd rm-fields">
            <Field label="One line about you" hint={`${form.headline.length}/90`}>
              <input
                className="tp-input"
                maxLength={90}
                placeholder="CS junior, early riser, cooks on Sundays"
                value={form.headline}
                onChange={e => set('headline', e.target.value)}
              />
            </Field>
            <Field label="A short intro" hint={`${form.about_me.length}/600`}>
              <textarea
                className="tp-textarea"
                maxLength={600}
                rows={4}
                placeholder="How you actually live at home — when you are in, how you split chores, what you cannot stand. Three honest sentences beat a paragraph of adjectives."
                value={form.about_me}
                onChange={e => set('about_me', e.target.value)}
              />
            </Field>
            <div className="rm-two">
              <Field label="First name">
                <input className="tp-input" value={form.first_name} onChange={e => set('first_name', e.target.value)} />
              </Field>
              <Field label="Last name" hint="Only the initial is shown">
                <input className="tp-input" value={form.last_name} onChange={e => set('last_name', e.target.value)} />
              </Field>
            </div>
          </div>
        </div>
      </Section>

      <Section title="At ASU">
        <div className="tp-card">
          <div className="tp-card-bd rm-fields">
            <div className="rm-two">
              <Field label="Major">
                <input className="tp-input" placeholder="e.g. Computer Science" value={form.major} onChange={e => set('major', e.target.value)} />
              </Field>
              <Field label="Graduating">
                <Select value={form.grad_semester} options={GRAD_OPTIONS} onChange={v => set('grad_semester', v)} />
              </Field>
            </div>
            <Field label="Campus">
              <Pills options={[...CAMPUS_OPTIONS]} value={form.campus} onChange={v => set('campus', v)} />
            </Field>
            <Field label="Interests" hint="Pick up to 8 — these are what people open with">
              <PillsMulti
                options={[...INTEREST_OPTIONS]}
                value={form.interests}
                max={8}
                onChange={v => set('interests', v)}
              />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="What you are looking for">
        <div className="tp-card">
          <div className="tp-card-bd rm-fields">
            <Field label="Housing type">
              <Pills options={HOUSING_OPTIONS} value={form.housing_type} onChange={v => set('housing_type', v)} />
            </Field>
            <Field label="Move-in">
              <Pills options={MOVEIN_OPTIONS} value={form.move_in_month} onChange={v => set('move_in_month', v)} />
            </Field>
            <Field label="Monthly budget per person">
              <Pills options={BUDGET_BANDS.map(b => b.label)} value={form.budget} onChange={v => set('budget', v)} />
            </Field>
            <Field label="How many housemates">
              <Pills
                options={ROOMMATES_OPTIONS.map(o => o.label)}
                value={ROOMMATES_OPTIONS.find(o => o.value === form.roommates_wanted)?.label ?? ''}
                onChange={v => set('roommates_wanted', ROOMMATES_OPTIONS.find(o => o.label === v)?.value ?? 1)}
              />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="How you live">
        <div className="tp-card">
          <div className="tp-card-bd rm-fields">
            <Field label="Cleanliness" hint="The question housemates actually fall out over">
              <Pills options={CLEAN_OPTIONS} value={form.cleanliness} onChange={v => set('cleanliness', v)} />
            </Field>
            <Field label="Sleep schedule">
              <Pills options={SLEEP_OPTIONS} value={form.sleep_schedule} onChange={v => set('sleep_schedule', v)} />
            </Field>
            <Field label="Guests">
              <Pills options={GUESTS_OPTIONS} value={form.guests_frequency} onChange={v => set('guests_frequency', v)} />
            </Field>
            <Field label="Noise at home">
              <Pills options={NOISE_OPTIONS} value={form.noise_preference} onChange={v => set('noise_preference', v)} />
            </Field>
            <Field label="Pets">
              <Pills options={PETS_OPTIONS} value={form.pets} onChange={v => set('pets', v)} />
            </Field>
            <Field label="Smoking / vaping">
              <Pills options={SMOKING_OPTIONS} value={form.smoking} onChange={v => set('smoking', v)} />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Who you live with">
        <div className="tp-card">
          <div className="tp-card-bd rm-fields">
            <Field
              label="Housemate gender preference"
              hint="Applied both ways: we also keep you out of the results of anyone whose answer rules you out."
            >
              <Pills options={GENDER_PREF_OPTIONS} value={form.gender_preference} onChange={v => set('gender_preference', v)} />
            </Field>
            <Field
              label="Your own gender"
              hint="Optional, and only used to honour the answer above. Students who leave it blank are still shown — we cannot check a blank, and hiding them would empty the board."
            >
              <Pills
                options={GENDER_OPTIONS.map(o => o.label)}
                value={GENDER_OPTIONS.find(o => o.value === form.gender)?.label ?? ''}
                onChange={v => set('gender', GENDER_OPTIONS.find(o => o.label === v)?.value ?? '')}
              />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Who can see you">
        <div className="tp-card">
          <div className="tp-card-bd">
            {(['matches', 'hidden'] as const).map(v => (
              <button
                key={v}
                type="button"
                className={`tp-option${profile.visibility === v ? ' on' : ''}`}
                style={{ marginBottom: 10 }}
                onClick={() => {
                  if (profile.visibility === v) return
                  patch({ visibility: v }, v === 'hidden' ? 'You are hidden from other students.' : 'You are listed again.')
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>{VISIBILITY_COPY[v].label}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 4, lineHeight: 1.55 }}>
                  {VISIBILITY_COPY[v].detail}
                </div>
              </button>
            ))}
          </div>
        </div>
      </Section>

      <div className="rm-savebar">
        <button className="tp-btn tp-btn-primary lg" onClick={save} disabled={saving || !dirty}>
          {saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
        </button>
        {hidden && <Badge tone="idle">Hidden from other students</Badge>}
      </div>
    </>
  )
}

/** The completeness meter, and the single next thing worth doing. */
function StrengthPanel({ strength }: { strength: ProfileStrength }) {
  const done = strength.percent >= 100
  return (
    <div className="tp-panel">
      <div className="tp-panel-eyebrow">Your profile</div>
      <div className="tp-panel-fig">
        <div className="tp-panel-v">{strength.percent}%</div>
        <div className="tp-panel-sub">
          {done
            ? 'Complete. Students can see everything they need to decide whether to write to you.'
            : strength.next?.why}
        </div>
      </div>
      <div className="rm-meter"><div className="rm-meter-fill" style={{ width: `${strength.percent}%` }} /></div>
      <div className="rm-checks">
        {strength.items.map(i => (
          <span key={i.id} className={`rm-check${i.done ? ' on' : ''}`}>
            <Icon name={i.done ? 'check' : 'dot'} size={13} />{i.label}
          </span>
        ))}
      </div>
    </div>
  )
}

// ─── Matches ──────────────────────────────────────────────────────────────────

function MatchesTab({
  data, reload, say, onGoToProfile, askProfileId, onAskHandled,
}: {
  data: Payload
  reload: () => Promise<void>
  say: (msg: string, bad?: boolean) => void
  onGoToProfile: () => void
  /** A student the `?message=` deep link asked us to open the sheet for. */
  askProfileId: string | null
  onAskHandled: () => void
}) {
  const [asking, setAsking] = useState<MatchRow | null>(null)
  const noPhoto = !data.profile?.photo_url

  // The deep link names a profile; the sheet needs the whole match row, which
  // only exists once the board has loaded. Consumed immediately so closing the
  // sheet does not immediately reopen it.
  useEffect(() => {
    if (!askProfileId) return
    const match = data.matches.find(m => m.profileId === askProfileId)
    if (match) setAsking(match)
    onAskHandled()
  }, [askProfileId, data.matches, onAskHandled])

  if (data.profile?.visibility === 'hidden') {
    return (
      <Empty icon="eye" title="You are hidden right now">
        You can still see your matches, but nobody can see or message you. Switch
        back on from your profile whenever you want to be found.
        <div style={{ marginTop: 16 }}>
          <button className="tp-btn tp-btn-secondary" onClick={onGoToProfile}>Open my profile</button>
        </div>
      </Empty>
    )
  }

  return (
    <>
      {/* The nudge, where it costs the most to ignore. Not a modal, not a
          blocker — the matches below work either way. */}
      {noPhoto && (
        <div className="tp-note warn" style={{ marginBottom: 16 }}>
          <strong>You have no photo.</strong> Every student below can see your
          answers but not your face, and that is the single biggest reason a
          request goes unanswered.{' '}
          <button className="rm-inline-link" onClick={onGoToProfile}>Add one now →</button>
        </div>
      )}

      {data.matches.length === 0 ? (
        <Empty icon="users" title="No matches yet">
          {data.poolSize === 0
            ? 'Nobody else has a live roommate profile at the moment. We will keep looking — your profile is listed, so the next student to join will see you.'
            : `We looked at ${data.poolSize} other ${data.poolSize === 1 ? 'profile' : 'profiles'} and none of them line up with what you asked for. Widening your move-in month or budget is usually what opens it up.`}
          <div style={{ marginTop: 16 }}>
            <button className="tp-btn tp-btn-secondary" onClick={onGoToProfile}>Adjust what I am looking for</button>
          </div>
        </Empty>
      ) : (
        <>
          <div className="rm-pool">
            {data.matches.length} {data.matches.length === 1 ? 'student' : 'students'} out of{' '}
            {data.poolSize} on the board fit what you asked for.
          </div>
          <div className="rm-grid">
            {data.matches.map(m => (
              <MatchCard key={m.profileId} match={m} onAsk={() => setAsking(m)} />
            ))}
          </div>
        </>
      )}

      {asking && (
        <ConnectSheet
          match={asking}
          onClose={() => setAsking(null)}
          onSent={async (msg) => {
            setAsking(null)
            say(msg)
            await reload()
          }}
          onError={msg => say(msg, true)}
        />
      )}
    </>
  )
}

function MatchCard({ match, onAsk }: { match: MatchRow; onAsk: () => void }) {
  const { card, score, tier, agreements, differences, connection } = match
  const [open, setOpen] = useState(false)

  return (
    <div className="rm-card">
      <div className="rm-card-top">
        <div className="rm-avatar">
          {card.photoUrl
            ? <img src={card.photoUrl} alt="" />
            : <span className="rm-avatar-initial">{card.firstName[0]?.toUpperCase()}</span>}
        </div>
        <div className="rm-card-id">
          <div className="rm-name">{card.displayName}</div>
          <div className="rm-sub">
            {[card.major, card.gradSemester].filter(Boolean).join(' · ') || 'ASU student'}
          </div>
          {card.campus && <div className="rm-sub">ASU {card.campus}</div>}
        </div>
        <div className={`rm-score ${tier}`}>
          <div className="rm-score-n">{score}</div>
          <div className="rm-score-l">{tier === 'strong' ? 'strong fit' : 'close'}</div>
        </div>
      </div>

      {card.headline && <div className="rm-headline">“{card.headline}”</div>}

      <div className="rm-facts">
        {card.moveInMonth && <span><Icon name="calendar" size={13} />{card.moveInMonth}</span>}
        {card.budgetLabel && <span><Icon name="creditCard" size={13} />{card.budgetLabel}</span>}
        {card.housingType && <span><Icon name="home" size={13} />{card.housingType}</span>}
      </div>

      {agreements.length > 0 && (
        <ul className="rm-list good">
          {agreements.slice(0, open ? 99 : 3).map(a => <li key={a}>{a}</li>)}
        </ul>
      )}

      {/* The differences are not hidden behind the score. A student who can see
          that the only problem is $60 of rent can decide for themselves. */}
      {differences.length > 0 && (
        <ul className="rm-list diff">
          {differences.slice(0, open ? 99 : 2).map(d => <li key={d}>{d}</li>)}
        </ul>
      )}

      {open && card.about && <p className="rm-about">{card.about}</p>}

      {open && card.interests.length > 0 && (
        <div className="rm-tags">{card.interests.map(i => <span key={i}>{i}</span>)}</div>
      )}

      {open && (
        <dl className="rm-detail">
          {([
            ['Cleanliness', card.cleanliness],
            ['Sleep', card.sleepSchedule],
            ['Guests', card.guestsFrequency],
            ['Noise', card.noisePreference],
            ['Pets', card.pets],
            ['Smoking', card.smoking],
            ['Housemates wanted', card.roommatesWanted != null ? String(card.roommatesWanted) : null],
          ] as [string, string | null][])
            .filter(([, v]) => !!v)
            .map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
        </dl>
      )}

      <div className="rm-card-ft">
        <button className="rm-inline-link" onClick={() => setOpen(o => !o)}>
          {open ? 'Less' : 'More about them'}
        </button>
        {connection?.status === 'accepted' ? (
          <Badge tone="paid">Connected</Badge>
        ) : connection?.status === 'pending' ? (
          <Badge tone="idle">{connection.incoming ? 'Asked you' : 'Request sent'}</Badge>
        ) : (
          <button className="tp-btn tp-btn-primary sm" onClick={onAsk}>Connect</button>
        )}
      </div>
    </div>
  )
}

/** Writing the first message. One field, and a plain statement of what it sends. */
function ConnectSheet({
  match, onClose, onSent, onError,
}: {
  match: MatchRow
  onClose: () => void
  onSent: (msg: string) => void
  onError: (msg: string) => void
}) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)

  const send = async () => {
    setSending(true)
    const res = await authedFetch('/api/roommates/connect', {
      method: 'POST',
      body: JSON.stringify({ profileId: match.profileId, message }),
    })
    const json = await res.json().catch(() => ({}))
    setSending(false)
    if (!res.ok) { onError(json.error || 'That request did not send.'); return }
    if (json.status === 'accepted') {
      onSent(`You and ${match.card.firstName} are connected — check your email for their details.`)
      return
    }
    onSent(`Sent. ${match.card.firstName} has been emailed and can answer from their portal.`)
  }

  return (
    <TenantSheet
      kicker="Roommate request"
      title={`Ask ${match.card.displayName}`}
      subtitle="They see your first name, initial, photo and answers — never your email, phone or surname. Those are shared only if you both accept."
      onClose={onClose}
      dismissible={!sending}
      footer={
        <button className="tp-btn tp-btn-primary full lg" onClick={send} disabled={sending}>
          {sending ? 'Sending…' : 'Send request'}
        </button>
      }
    >
      <label className="tp-label" htmlFor="rm-msg">Say something (optional)</label>
      <textarea
        id="rm-msg"
        className="tp-textarea"
        rows={5}
        maxLength={500}
        placeholder={`Hi ${match.card.firstName} — I am also looking for ${match.card.moveInMonth ?? 'the same term'} and keep similar hours. Want to compare places?`}
        value={message}
        onChange={e => setMessage(e.target.value)}
      />
      <div className="tp-hint">{message.length}/500</div>
      {match.agreements.length > 0 && (
        <>
          <div className="tp-label" style={{ marginTop: 18 }}>Why we matched you</div>
          <ul className="rm-list good">{match.agreements.map(a => <li key={a}>{a}</li>)}</ul>
        </>
      )}
      {match.differences.length > 0 && (
        <>
          <div className="tp-label" style={{ marginTop: 14 }}>Worth asking them about</div>
          <ul className="rm-list diff">{match.differences.map(d => <li key={d}>{d}</li>)}</ul>
        </>
      )}
    </TenantSheet>
  )
}

// ─── Requests ─────────────────────────────────────────────────────────────────

function RequestsTab({
  data, reload, say,
}: {
  data: Payload
  reload: () => Promise<void>
  say: (msg: string, bad?: boolean) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)

  const respond = async (connectionId: string, decision: 'accept' | 'decline', name: string) => {
    setBusy(connectionId)
    const res = await authedFetch('/api/roommates/connect', {
      method: 'PATCH',
      body: JSON.stringify({ connectionId, decision }),
    })
    const json = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) { say(json.error || 'That did not go through.', true); return }
    say(decision === 'accept'
      ? `You and ${name} are connected — both of you have been emailed the details.`
      : 'Declined. They are not told anything beyond that.')
    await reload()
  }

  const sentPending = data.matches.filter(m => m.connection?.status === 'pending' && !m.connection.incoming)

  return (
    <>
      <Section title={`Waiting on you${data.requests.length ? ` (${data.requests.length})` : ''}`}>
        {data.requests.length === 0 ? (
          <Empty icon="mail" title="No requests right now">
            When a student asks to talk about living together, it lands here and in
            your email. A full profile with a photo is what makes that happen.
          </Empty>
        ) : (
          <div className="rm-grid">
            {data.requests.map(r => (
              <div className="rm-card" key={r.connectionId}>
                <div className="rm-card-top">
                  <div className="rm-avatar">
                    {r.card.photoUrl
                      ? <img src={r.card.photoUrl} alt="" />
                      : <span className="rm-avatar-initial">{r.card.firstName[0]?.toUpperCase()}</span>}
                  </div>
                  <div className="rm-card-id">
                    <div className="rm-name">{r.card.displayName}</div>
                    <div className="rm-sub">
                      {[r.card.major, r.card.gradSemester].filter(Boolean).join(' · ') || 'ASU student'}
                    </div>
                  </div>
                  {r.score != null && <div className="rm-score close"><div className="rm-score-n">{r.score}</div><div className="rm-score-l">fit</div></div>}
                </div>
                {r.card.headline && <div className="rm-headline">“{r.card.headline}”</div>}
                {r.message && <p className="rm-quote">{r.message}</p>}
                <div className="rm-facts">
                  {r.card.moveInMonth && <span><Icon name="calendar" size={13} />{r.card.moveInMonth}</span>}
                  {r.card.budgetLabel && <span><Icon name="creditCard" size={13} />{r.card.budgetLabel}</span>}
                </div>
                <div className="rm-card-ft">
                  <button
                    className="tp-btn tp-btn-ghost sm"
                    disabled={busy === r.connectionId}
                    onClick={() => respond(r.connectionId, 'decline', r.card.firstName)}
                  >
                    Decline
                  </button>
                  <button
                    className="tp-btn tp-btn-primary sm"
                    disabled={busy === r.connectionId}
                    onClick={() => respond(r.connectionId, 'accept', r.card.firstName)}
                  >
                    {busy === r.connectionId ? 'Working…' : 'Accept & share contacts'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {data.accepted.length > 0 && (
        <Section title="Connected">
          <div className="rm-grid">
            {data.accepted.map(a => (
              <div className="rm-card" key={a.connectionId}>
                <div className="rm-card-top">
                  <div className="rm-avatar">
                    {a.card.photoUrl
                      ? <img src={a.card.photoUrl} alt="" />
                      : <span className="rm-avatar-initial">{a.card.firstName[0]?.toUpperCase()}</span>}
                  </div>
                  <div className="rm-card-id">
                    <div className="rm-name">{a.card.contact?.fullName ?? a.card.displayName}</div>
                    <div className="rm-sub">
                      {[a.card.major, a.card.gradSemester].filter(Boolean).join(' · ') || 'ASU student'}
                    </div>
                  </div>
                  <Badge tone="paid">Connected</Badge>
                </div>
                {/* The only place in the product a contact detail is printed. */}
                {a.card.contact && (
                  <dl className="rm-detail">
                    <div>
                      <dt>Email</dt>
                      <dd><a href={`mailto:${a.card.contact.email}`}>{a.card.contact.email}</a></dd>
                    </div>
                    {a.card.contact.phone && (
                      <div><dt>Phone</dt><dd>{a.card.contact.phone}</dd></div>
                    )}
                  </dl>
                )}
                <div className="rm-card-ft">
                  <Link className="tp-btn tp-btn-secondary sm" href="/homes">Browse places together</Link>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {sentPending.length > 0 && (
        <Section title="Sent, waiting on them">
          <div className="tp-card">
            <div className="tp-card-bd">
              {sentPending.map(m => (
                <div className="tp-row" key={m.profileId}>
                  <div className="tp-row-main">
                    <div className="tp-row-label">{m.card.displayName}</div>
                    <div className="tp-row-sub">{m.score}% fit · emailed, no answer yet</div>
                  </div>
                  <Badge tone="idle">Pending</Badge>
                </div>
              ))}
            </div>
          </div>
        </Section>
      )}
    </>
  )
}

// ─── Messages ─────────────────────────────────────────────────────────────────
//
// The conversation two students have *after* they have accepted each other.
//
// Until now the product stopped at the acceptance: both sides were emailed the
// other's address and left to it. That works, and it also means the thing a
// student came here to do finishes somewhere we cannot help with — no history,
// no record of who said what, and a 19-year-old handing their personal email to
// a stranger as the price of asking about a lease.
//
// The rule that shapes this screen: **a thread exists only where there is an
// accepted connection.** There is no "message anyone" box, there is no way to
// start a thread from here, and the server re-checks it on every read and every
// send. New people are reached by asking — the Matches tab, the request sheet,
// the acceptance. This tab is only the part that comes after.

function MessagesTab({
  threads, openId, onOpen, reload, say, onGoToMatches,
}: {
  threads: ThreadSummary[]
  openId: string | null
  onOpen: (id: string | null) => void
  reload: () => Promise<void>
  say: (msg: string, bad?: boolean) => void
  onGoToMatches: () => void
}) {
  if (threads.length === 0) {
    return (
      <Empty icon="message" title="No conversations yet">
        You can message a student once you have both accepted. Send a request
        from your matches — when they say yes, the conversation opens here and
        you both get each other&rsquo;s details.
        <div style={{ marginTop: 16 }}>
          <button className="tp-btn tp-btn-secondary" onClick={onGoToMatches}>See my matches</button>
        </div>
      </Empty>
    )
  }

  const open = threads.find(t => t.connectionId === openId) ?? null

  return (
    <>
      <div className="rm-threads">
        {threads.map(t => (
          <button className="rm-thread" key={t.connectionId} onClick={() => onOpen(t.connectionId)}>
            <div className="rm-avatar sm">
              {t.card.photoUrl
                ? <img src={t.card.photoUrl} alt="" />
                : <span className="rm-avatar-initial">{t.card.firstName[0]?.toUpperCase()}</span>}
            </div>
            <div className="rm-thread-body">
              <div className="rm-thread-top">
                <span className="rm-name">{t.card.contact?.fullName ?? t.card.displayName}</span>
                <span className="rm-thread-when">{shortWhen(t.lastAt)}</span>
              </div>
              <div className={`rm-thread-last${t.unread > 0 ? ' unread' : ''}`}>
                {t.lastMessage
                  ? `${t.lastMessage.fromMe ? 'You: ' : ''}${t.lastMessage.body}`
                  : 'You are connected — say hello.'}
              </div>
            </div>
            {t.unread > 0 && <span className="rm-unread">{t.unread}</span>}
          </button>
        ))}
      </div>

      {open && (
        <ThreadSheet
          thread={open}
          onClose={() => { onOpen(null); reload() }}
          say={say}
        />
      )}
    </>
  )
}

/**
 * One conversation.
 *
 * The thread is re-fetched when it opens rather than being assembled from the
 * list payload: the list carries only the last message, and opening is also
 * what marks the other side's messages read, which is a server decision.
 *
 * Sent messages are appended optimistically from the POST's own response — the
 * row the server actually wrote, not a guess at it — so the bubble that appears
 * is the bubble that exists.
 */
function ThreadSheet({
  thread, onClose, say,
}: {
  thread: ThreadSummary
  onClose: () => void
  say: (msg: string, bad?: boolean) => void
}) {
  const [messages, setMessages] = useState<ThreadMessage[] | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let cancelled = false
    authedFetch(`/api/roommates/messages?connectionId=${encodeURIComponent(thread.connectionId)}`)
      .then(async res => {
        const json = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) { say(json.error || 'Could not open that conversation.', true); onClose(); return }
        setMessages(json.messages ?? [])
      })
    return () => { cancelled = true }
  }, [thread.connectionId, say, onClose])

  // Jump to the newest message whenever the list grows — on open, and after
  // every send. `auto` rather than `smooth`: on open there is nothing to
  // animate from, and an animated scroll on a sheet that just appeared reads
  // as a glitch.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'auto' })
  }, [messages])

  const send = async () => {
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    const res = await authedFetch('/api/roommates/messages', {
      method: 'POST',
      body: JSON.stringify({ connectionId: thread.connectionId, body }),
    })
    const json = await res.json().catch(() => ({}))
    setSending(false)
    if (!res.ok) { say(json.error || 'That did not send.', true); return }
    setMessages(prev => [...(prev ?? []), json.message as ThreadMessage])
    setDraft('')
  }

  const contact = thread.card.contact

  return (
    <TenantSheet
      kicker="Conversation"
      title={contact?.fullName ?? thread.card.displayName}
      subtitle={[thread.card.major, thread.card.campus && `ASU ${thread.card.campus}`]
        .filter(Boolean).join(' · ') || 'You are connected'}
      onClose={onClose}
      dismissible={!sending}
      footer={
        <div className="rm-composer">
          <textarea
            className="tp-textarea"
            rows={2}
            maxLength={2000}
            placeholder={`Message ${thread.card.firstName}…`}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              // Enter sends, Shift+Enter breaks the line. This is a chat box and
              // it should behave like every other one this audience uses.
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
            }}
          />
          <button
            className="tp-btn tp-btn-primary"
            onClick={send}
            disabled={sending || draft.trim().length === 0}
          >
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      }
    >
      {/* Contact details sit at the top of the thread rather than on a separate
          screen, because this is the one place both students have agreed. */}
      {contact && (
        <div className="rm-contact">
          <a href={`mailto:${contact.email}`}>{contact.email}</a>
          {contact.phone && <span>{contact.phone}</span>}
        </div>
      )}

      {messages === null ? (
        <p className="tp-hint">Loading…</p>
      ) : messages.length === 0 ? (
        <p className="tp-hint">
          Nothing said yet. Worth agreeing early: the month you both want to move,
          what each of you can pay, and whether you are after a room or a whole place.
        </p>
      ) : (
        <div className="rm-bubbles">
          {messages.map(m => (
            <div className={`rm-bubble${m.fromMe ? ' mine' : ''}`} key={m.id}>
              {m.isRequest && <div className="rm-bubble-kicker">With their request</div>}
              <div className="rm-bubble-body">{m.body}</div>
              <div className="rm-bubble-when">{shortWhen(m.at)}</div>
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}
    </TenantSheet>
  )
}

/** A timestamp as a human reads one: time today, weekday this week, date past that. */
function shortWhen(iso: string): string {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return ''
  const days = (Date.now() - then.getTime()) / 86_400_000
  if (days < 1) return then.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (days < 7) return then.toLocaleDateString('en-US', { weekday: 'short' })
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// ─── Small shared controls ────────────────────────────────────────────────────

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="rm-field">
      <div className="tp-label">{label}</div>
      {children}
      {hint && <div className="tp-hint">{hint}</div>}
    </div>
  )
}

function Select({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select className="tp-input" value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Select…</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  )
}

/**
 * The pill picker, single- or multi-select.
 *
 * Real buttons rather than styled divs, so the keyboard reaches them and a
 * screen reader announces the pressed state — these are the only controls on
 * the page, and half the profile is set with them.
 */
function Pill({ label, on, disabled, onClick }: {
  label: string; on: boolean; disabled?: boolean; onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`rm-pill${on ? ' on' : ''}`}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

function Pills({ options, value, onChange }: {
  options: string[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="rm-pills">
      {options.map(o => (
        <Pill key={o} label={o} on={value === o} onClick={() => onChange(value === o ? '' : o)} />
      ))}
    </div>
  )
}

/** The same control, multi-select and capped. Past the cap the unselected pills
 *  go dead rather than silently refusing — a disabled control explains itself. */
function PillsMulti({ options, value, onChange, max }: {
  options: string[]
  value: string[]
  onChange: (v: string[]) => void
  max: number
}) {
  const atCap = value.length >= max
  return (
    <div className="rm-pills">
      {options.map(o => {
        const on = value.includes(o)
        return (
          <Pill
            key={o}
            label={o}
            on={on}
            disabled={!on && atCap}
            onClick={() => onChange(on ? value.filter(x => x !== o) : [...value, o])}
          />
        )
      })}
    </div>
  )
}

// ─── CSS ──────────────────────────────────────────────────────────────────────
// Injected via TenantStyles so the theme's tokens are declared first and these
// rules can read them. Everything here is layout; every colour is a token.

const PAGE_CSS = `
  ${ROOMMATE_PHOTO_CSS}

  .rm-fields { display: flex; flex-direction: column; gap: 18px; }
  .rm-field { display: flex; flex-direction: column; gap: 7px; }
  .rm-two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }

  .rm-pills { display: flex; flex-wrap: wrap; gap: 8px; }
  .rm-pill { padding: 8px 15px; border-radius: 999px; cursor: pointer;
    border: 1.5px solid var(--line); background: var(--surface);
    font-family: var(--sans); font-size: 13px; font-weight: 500; color: var(--ink-3);
    transition: border-color .14s ease, background-color .14s ease, color .14s ease; }
  .rm-pill:hover:not(:disabled) { border-color: var(--ink-4); color: var(--ink); }
  .rm-pill.on { background: var(--primary); border-color: var(--primary); color: #fff; }
  .rm-pill:disabled { opacity: .4; cursor: not-allowed; }

  .rm-meter { height: 6px; border-radius: 999px; background: var(--on-dark-line);
    overflow: hidden; margin: 14px 0 12px; }
  .rm-meter-fill { height: 100%; border-radius: 999px; background: var(--accent);
    transition: width .35s ease; }
  @media (prefers-reduced-motion: reduce) { .rm-meter-fill { transition: none; } }
  .rm-checks { display: flex; flex-wrap: wrap; gap: 8px 14px; }
  .rm-check { display: inline-flex; align-items: center; gap: 5px; font-size: 12px;
    color: var(--on-dark-2); }
  .rm-check.on { color: var(--accent); }

  .rm-pool { font-size: 13px; color: var(--ink-3); margin-bottom: 14px; }

  .rm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; }
  .rm-card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
    padding: 18px; display: flex; flex-direction: column; gap: 12px; box-shadow: var(--shadow); }
  .rm-card-top { display: flex; align-items: flex-start; gap: 12px; }
  .rm-avatar { width: 52px; height: 52px; border-radius: 50%; overflow: hidden; flex-shrink: 0;
    background: var(--primary-tint); display: grid; place-items: center; }
  .rm-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rm-avatar-initial { font-family: var(--display); font-size: 20px; color: var(--primary-ink); }
  .rm-card-id { flex: 1; min-width: 0; }
  .rm-name { font-size: 15px; font-weight: 700; color: var(--ink); }
  .rm-sub { font-size: 12px; color: var(--ink-4); margin-top: 2px; }

  .rm-score { text-align: center; flex-shrink: 0; padding: 6px 10px; border-radius: var(--r-sm);
    border: 1px solid var(--line); background: var(--surface-2); }
  .rm-score.strong { border-color: var(--paid-line); background: var(--paid-wash); }
  .rm-score-n { font-family: var(--display); font-size: 19px; line-height: 1; color: var(--ink); }
  .rm-score.strong .rm-score-n { color: var(--paid); }
  .rm-score-l { font-size: 10px; letter-spacing: .4px; text-transform: uppercase;
    color: var(--ink-4); margin-top: 3px; }

  .rm-headline { font-family: var(--display); font-style: italic; font-size: 15px;
    line-height: 1.5; color: var(--ink-2); }
  .rm-about { font-size: 13px; line-height: 1.6; color: var(--ink-3); }
  .rm-quote { font-size: 13px; line-height: 1.6; color: var(--ink-2); white-space: pre-wrap;
    border-left: 3px solid var(--primary-tint); padding: 2px 0 2px 12px; }

  .rm-facts { display: flex; flex-wrap: wrap; gap: 6px 14px; }
  .rm-facts span { display: inline-flex; align-items: center; gap: 5px; font-size: 12px;
    color: var(--ink-3); }

  .rm-list { list-style: none; display: flex; flex-direction: column; gap: 5px; }
  .rm-list li { font-size: 13px; line-height: 1.5; padding-left: 17px; position: relative; }
  .rm-list.good li { color: var(--ink-2); }
  .rm-list.good li::before { content: '✓'; position: absolute; left: 0; color: var(--paid); font-weight: 700; }
  .rm-list.diff li { color: var(--ink-3); }
  .rm-list.diff li::before { content: '≠'; position: absolute; left: 0; color: var(--fee); font-weight: 700; }

  .rm-tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .rm-tags span { font-size: 11px; padding: 3px 9px; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--line-2); color: var(--ink-3); }

  .rm-detail { display: flex; flex-direction: column; gap: 6px; }
  .rm-detail > div { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
  .rm-detail dt { color: var(--ink-4); }
  .rm-detail dd { color: var(--ink); font-weight: 600; text-align: right; }
  .rm-detail dd a { color: var(--primary); }

  .rm-card-ft { display: flex; align-items: center; justify-content: space-between; gap: 10px;
    margin-top: auto; padding-top: 4px; }

  .rm-inline-link { background: none; border: none; padding: 0; cursor: pointer;
    font-family: inherit; font-size: 13px; font-weight: 600; color: var(--primary);
    text-decoration: underline; text-underline-offset: 3px; }

  .rm-savebar { display: flex; align-items: center; gap: 12px; margin-top: 24px;
    padding-top: 20px; border-top: 1px solid var(--line-2); }


  /* ── Conversations ── */
  /* Tokens only, from src/lib/tenantTheme.ts. Gold is a fill on dark alone in
     this system, so an unread badge is the maroon --primary, not --accent. */
  .rm-threads { display: flex; flex-direction: column; gap: 8px; }
  .rm-thread { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left;
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
    padding: 14px 16px; cursor: pointer; font-family: inherit; }
  .rm-thread:hover { border-color: var(--primary-tint); background: var(--surface-2); }
  .rm-avatar.sm { width: 40px; height: 40px; }
  .rm-avatar.sm .rm-avatar-initial { font-size: 16px; }
  .rm-thread-body { min-width: 0; flex: 1; }
  .rm-thread-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .rm-thread-when { font-size: 11px; color: var(--ink-4); flex-shrink: 0; }
  .rm-thread-last { font-size: 13px; color: var(--ink-4); margin-top: 2px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rm-thread-last.unread { color: var(--ink); font-weight: 600; }
  .rm-unread { flex-shrink: 0; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
    background: var(--primary); color: #fff; font-size: 11px; font-weight: 700;
    display: grid; place-items: center; }

  .rm-contact { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-bottom: 16px;
    padding-bottom: 14px; border-bottom: 1px solid var(--line-2); font-size: 13px;
    color: var(--ink-3); }
  .rm-contact a { color: var(--primary); font-weight: 600; }

  .rm-bubbles { display: flex; flex-direction: column; gap: 10px; }
  .rm-bubble { max-width: 82%; align-self: flex-start; background: var(--surface-2);
    border: 1px solid var(--line-2); border-radius: var(--r-lg); border-bottom-left-radius: var(--r-sm);
    padding: 10px 13px; }
  .rm-bubble.mine { align-self: flex-end; background: var(--primary-wash);
    border-color: var(--primary-tint); border-bottom-left-radius: var(--r-lg);
    border-bottom-right-radius: var(--r-sm); }
  .rm-bubble-kicker { font-size: 10px; font-weight: 700; letter-spacing: .5px;
    text-transform: uppercase; color: var(--ink-4); margin-bottom: 5px; }
  .rm-bubble-body { font-size: 14px; line-height: 1.6; color: var(--ink); white-space: pre-wrap;
    overflow-wrap: anywhere; }
  .rm-bubble-when { font-size: 10.5px; color: var(--ink-4); margin-top: 5px; text-align: right; }

  .rm-composer { display: flex; gap: 10px; align-items: flex-end; }
  .rm-composer .tp-textarea { flex: 1; resize: none; }

  .rm-toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
    background: var(--dark); color: var(--on-dark); font-size: 13px; font-weight: 500;
    padding: 12px 20px; border-radius: 999px; box-shadow: var(--shadow-lg); z-index: 200;
    max-width: calc(100vw - 32px); text-align: center; }
  .rm-toast.bad { background: var(--owed); color: #fff; }

  @media (max-width: 560px) {
    .rm-two { grid-template-columns: 1fr; }
    .rm-grid { grid-template-columns: 1fr; }
    .rm-savebar { position: sticky; bottom: 0; background: var(--page); padding-bottom: 16px; }
    .rm-bubble { max-width: 92%; }
  }
`
