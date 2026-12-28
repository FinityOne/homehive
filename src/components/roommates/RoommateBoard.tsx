'use client'

/**
 * The public board of students looking for a roommate, shown under the
 * `/roommates` sign-up.
 *
 * Why it is here at all: the page used to open on question one of eighteen and
 * show nothing until all of them were answered and an account existed. A
 * student had to take it on faith that anybody else was on the other side. The
 * board answers that first — here are the people, here is what they are like,
 * here is what they can pay — and the form then reads as the way to reach them
 * rather than as the price of finding out.
 *
 * ── WHAT A CARD SHOWS, AND WHY IT SHOWS SO LITTLE ────────────────────────────
 * Everything on it arrives from `/api/roommates/directory` as a
 * `RoommateDirectoryCard`, which is a `publicCard` with fields removed (see
 * src/lib/roommateProfile.ts). This component cannot show a surname, an email,
 * a phone number, a photo or a written intro because it is never sent one —
 * there is no prop here to leak and no fetch that widens it.
 *
 * The redaction is *stated on the card* rather than hidden. A blanked-out line
 * that says "first name and photo shown once you're both in" tells a reader two
 * true things at once: this person is real and has filled the thing in, and
 * their details are being held back — which is the same promise being made to
 * the reader about their own profile, demonstrated instead of asserted. A card
 * that silently omitted the photo would just look like an empty profile.
 *
 * ── THE MESSAGE BUTTON ───────────────────────────────────────────────────────
 * It never opens a composer here. Messaging happens in the member portal,
 * behind an account, so the button is a link into it: straight there when the
 * reader is already signed in, through `/login?next=…` when they are not —
 * and that login page carries `next` on to `/signup`, so "log in" and "create
 * an account" both land on the same thread.
 */

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ACTIVITY_COPY, type RoommateDirectoryCard } from '@/lib/roommateProfile'
import { CAMPUS_OPTIONS } from '@/lib/roommateMatch'

type Props = {
  /** Null while unknown, so the button is not wrong on first paint. */
  signedIn: boolean | null
}

/** Where the Message button goes. The portal, one way or the other. */
export function messageHref(profileId: string, signedIn: boolean | null): string {
  const target = `/dashboard/roommates?message=${encodeURIComponent(profileId)}`
  return signedIn ? target : `/login?next=${encodeURIComponent(target)}`
}

export default function RoommateBoard({ signedIn }: Props) {
  const [students, setStudents] = useState<RoommateDirectoryCard[] | null>(null)
  const [total, setTotal] = useState(0)
  const [campus, setCampus] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (nextCampus: string, offset: number) => {
    const params = new URLSearchParams({ offset: String(offset) })
    if (nextCampus) params.set('campus', nextCampus)
    const res = await fetch(`/api/roommates/directory?${params}`)
    if (!res.ok) throw new Error('directory')
    return res.json() as Promise<{ students: RoommateDirectoryCard[]; total: number }>
  }, [])

  useEffect(() => {
    let cancelled = false
    setStudents(null)
    setFailed(false)
    load(campus, 0)
      .then(data => {
        if (cancelled) return
        setStudents(data.students)
        setTotal(data.total)
      })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [campus, load])

  const loadMore = async () => {
    if (!students) return
    setLoadingMore(true)
    try {
      const data = await load(campus, students.length)
      setStudents(prev => [...(prev ?? []), ...data.students])
      setTotal(data.total)
    } catch {
      setFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }

  // A board that failed to load says so rather than rendering as an empty
  // market. "Nobody is looking" and "we could not reach the server" are very
  // different things to tell someone deciding whether to sign up.
  if (failed) {
    return (
      <section className="rmb" id="looking">
        <div className="rmb-inner">
          <p className="rmb-fail">We could not load the board just now. Refreshing usually fixes it.</p>
        </div>
      </section>
    )
  }

  return (
    <section className="rmb" id="looking">
      <div className="rmb-inner">
        <div className="rmb-head">
          <div>
            <div className="rmb-eyebrow">Looking right now</div>
            <h2 className="rmb-title">
              {students === null
                ? 'Students looking for a roommate'
                : total === 0
                  ? 'Nobody is listed yet'
                  : `${total} ${total === 1 ? 'student is' : 'students are'} looking for a roommate`}
            </h2>
            <p className="rmb-sub">
              {total === 0
                ? 'You would be the first. Fill in the questions above and the next student to look will see you.'
                : 'Names, photos and contact details are held back until two students both accept. Answer the questions above to see who you actually line up with — and to message them.'}
            </p>
          </div>

          {(total > 0 || campus) && (
            <div className="rmb-filter">
              <label className="rmb-filter-label" htmlFor="rmb-campus">Campus</label>
              <select
                id="rmb-campus"
                className="rmb-select"
                value={campus}
                onChange={e => setCampus(e.target.value)}
              >
                <option value="">All campuses</option>
                {CAMPUS_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
        </div>

        {students === null ? (
          <div className="rmb-grid" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map(i => <div className="rmb-card rmb-skel" key={i} />)}
          </div>
        ) : students.length === 0 ? (
          <p className="rmb-empty">
            {campus
              ? 'No one at that campus yet. Try all campuses — plenty of students are flexible about the commute.'
              : 'No live profiles this minute.'}
          </p>
        ) : (
          <>
            <div className="rmb-grid">
              {students.map(s => <BoardCard key={s.id} student={s} signedIn={signedIn} />)}
            </div>

            {students.length < total && (
              <button className="rmb-more" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : `Show more (${total - students.length} left)`}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  )
}

/**
 * One student.
 *
 * The lifestyle answers are rendered as chips rather than a labelled table
 * because on a public board they are being *scanned*, not compared: a reader is
 * looking for the one word that rules somebody in or out ("Spotless", "Night
 * owl", "No pets please"). The labelled version belongs on the match card in
 * the portal, where two people's answers sit side by side and the label is what
 * makes the comparison legible.
 */
function BoardCard({ student, signedIn }: { student: RoommateDirectoryCard; signedIn: boolean | null }) {
  const chips = [
    student.cleanliness,
    student.sleepSchedule,
    student.noisePreference,
    student.guestsFrequency,
    student.pets,
    student.smoking,
  ].filter((v): v is string => !!v)

  const facts: Array<[string, string]> = []
  if (student.campus) facts.push(['Campus', `ASU ${student.campus}`])
  if (student.housingType) facts.push(['Wants', student.housingType])
  if (student.moveInMonth) facts.push(['Move-in', student.moveInMonth])
  if (student.budgetLabel) facts.push(['Budget', `${student.budgetLabel}/mo`])
  if (student.roommatesWanted != null) {
    facts.push([
      'Roommates',
      student.roommatesWanted === 0 ? 'Prefers solo' : `${student.roommatesWanted}`,
    ])
  }

  return (
    <article className="rmb-card">
      <div className="rmb-card-top">
        {/* The redacted face. An initial, not a photograph — and it says so,
            because a blank circle on its own reads as a half-finished profile
            rather than as a privacy decision. */}
        <div className={`rmb-face${student.hasPhoto ? ' has-photo' : ''}`} aria-hidden="true">
          {student.firstName[0]?.toUpperCase()}
        </div>
        <div className="rmb-card-id">
          <div className="rmb-name">
            {student.firstName} <span className="rmb-redacted" aria-label="surname hidden">▮▮▮▮</span>
          </div>
          <div className="rmb-meta">
            {[student.major, student.gradSemester].filter(Boolean).join(' · ') || 'ASU student'}
          </div>
        </div>
        <span className={`rmb-activity rmb-activity-${student.activity}`}>
          {ACTIVITY_COPY[student.activity]}
        </span>
      </div>

      {student.headline && <p className="rmb-headline">“{student.headline}”</p>}

      {facts.length > 0 && (
        <dl className="rmb-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}

      {chips.length > 0 && (
        <div className="rmb-chips">
          {chips.map(c => <span className="rmb-chip" key={c}>{c}</span>)}
        </div>
      )}

      {student.interests.length > 0 && (
        <div className="rmb-interests">{student.interests.slice(0, 5).join(' · ')}</div>
      )}

      <div className="rmb-card-foot">
        <span className="rmb-hidden-note">
          {student.hasPhoto ? 'Photo and full name' : 'Full name and contact'} shown once you both accept
        </span>
        <Link className="rmb-msg" href={messageHref(student.id, signedIn)}>
          Message {student.firstName} →
        </Link>
      </div>
    </article>
  )
}

/**
 * Appended to the page's own stylesheet rather than rendered as `<style jsx>`,
 * which does not reach JSX a helper returned — `BoardCard` would come out
 * unstyled. The `--hh-*` tokens carry fallbacks for the same reason the rest of
 * the page's do.
 */
export const ROOMMATE_BOARD_CSS = `
  .rmb { border-top: 1px solid var(--hh-border, #E6DCD7); background: var(--hh-bg, #FFF7F2);
    padding: 56px 24px 96px; }
  .rmb-inner { max-width: 1080px; margin: 0 auto; }

  .rmb-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px;
    margin-bottom: 28px; flex-wrap: wrap; }
  .rmb-eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase;
    color: var(--hh-accent-strong, #8A5A00); margin-bottom: 10px; }
  .rmb-title { font-family: 'Newsreader', Georgia, serif; font-size: 28px; font-weight: 400;
    color: var(--hh-ink-900, #1F1517); line-height: 1.25; margin-bottom: 10px; }
  .rmb-sub { font-size: 14px; line-height: 1.65; color: var(--hh-ink-500, #8E7B79); max-width: 620px; }
  .rmb-empty, .rmb-fail { font-size: 14px; line-height: 1.65; color: var(--hh-ink-500, #8E7B79);
    background: #fff; border: 1.5px solid var(--hh-border, #E6DCD7); border-radius: 14px;
    padding: 20px 22px; }

  .rmb-filter { display: flex; flex-direction: column; gap: 6px; }
  .rmb-filter-label { font-size: 11px; font-weight: 600; letter-spacing: .5px; text-transform: uppercase;
    color: var(--hh-ink-500, #8E7B79); }
  .rmb-select { padding: 10px 14px; border: 1.5px solid var(--hh-border, #E6DCD7); border-radius: 100px;
    background: #fff; font-family: 'Geist', sans-serif; font-size: 13px;
    color: var(--hh-ink-900, #1F1517); cursor: pointer; }

  .rmb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; }

  .rmb-card { background: #fff; border: 1.5px solid var(--hh-border, #E6DCD7); border-radius: 16px;
    padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
  .rmb-skel { min-height: 268px; border-style: dashed; opacity: .5; }

  .rmb-card-top { display: flex; align-items: center; gap: 12px; }
  .rmb-face { width: 44px; height: 44px; border-radius: 50%; flex-shrink: 0; display: grid;
    place-items: center; font-family: 'Newsreader', Georgia, serif; font-size: 18px;
    background: var(--hh-accent-wash, #FFF3C4); color: var(--hh-accent-strong, #8A5A00); }
  /* A student who uploaded a photo gets a ring, so "they have one, you cannot
     see it yet" is visible without serving the file. */
  .rmb-face.has-photo { box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px var(--hh-accent, #FFC627); }
  .rmb-card-id { min-width: 0; flex: 1; }
  .rmb-name { font-size: 15px; font-weight: 600; color: var(--hh-ink-900, #1F1517);
    display: flex; align-items: center; gap: 6px; }
  .rmb-redacted { letter-spacing: -1px; font-size: 11px; color: var(--hh-border, #E6DCD7); }
  .rmb-meta { font-size: 12px; color: var(--hh-ink-400, #A8938F); margin-top: 2px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .rmb-activity { font-size: 10px; font-weight: 700; letter-spacing: .4px; text-transform: uppercase;
    padding: 4px 9px; border-radius: 100px; white-space: nowrap; flex-shrink: 0;
    background: var(--hh-border, #E6DCD7); color: var(--hh-ink-600, #6E5B59); }
  .rmb-activity-today { background: #E8F4ED; color: #0F7A43; }
  .rmb-activity-week  { background: #FFF3C4; color: #8A5A00; }

  .rmb-headline { font-family: 'Newsreader', Georgia, serif; font-size: 16px; line-height: 1.45;
    color: var(--hh-ink-900, #1F1517); }

  .rmb-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; }
  .rmb-facts dt { font-size: 10px; font-weight: 600; letter-spacing: .5px; text-transform: uppercase;
    color: var(--hh-ink-400, #A8938F); margin-bottom: 1px; }
  .rmb-facts dd { font-size: 13px; font-weight: 600; color: var(--hh-ink-900, #1F1517); }

  .rmb-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .rmb-chip { font-size: 11.5px; padding: 4px 10px; border-radius: 100px;
    background: var(--hh-bg, #FFF7F2); border: 1px solid var(--hh-border, #E6DCD7);
    color: var(--hh-ink-600, #6E5B59); }
  .rmb-interests { font-size: 12px; color: var(--hh-ink-400, #A8938F); line-height: 1.5; }

  .rmb-card-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--hh-border, #E6DCD7);
    display: flex; flex-direction: column; gap: 10px; }
  .rmb-hidden-note { font-size: 11.5px; color: var(--hh-ink-400, #A8938F); line-height: 1.5; }
  .rmb-msg { align-self: flex-start; text-decoration: none; padding: 9px 18px; border-radius: 100px;
    background: var(--hh-ink-900, #1F1517); color: #fff; font-size: 13px; font-weight: 600; }
  .rmb-msg:hover { background: #3A2A2C; }

  .rmb-more { display: block; margin: 24px auto 0; padding: 11px 26px; border-radius: 100px;
    border: 1.5px solid var(--hh-border, #E6DCD7); background: #fff; cursor: pointer;
    font-family: 'Geist', sans-serif; font-size: 13px; font-weight: 600;
    color: var(--hh-ink-900, #1F1517); }
  .rmb-more:disabled { opacity: .5; cursor: not-allowed; }

  @media (max-width: 520px) {
    .rmb { padding: 40px 16px 72px; }
    .rmb-title { font-size: 23px; }
    .rmb-grid { grid-template-columns: 1fr; }
  }
`
