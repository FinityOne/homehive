'use client'

/**
 * /admin/featured — the Featured Boost queue.
 *
 * Somebody has paid $4.99 and one third of what they bought is already done:
 * their listing is on the home page. The other two thirds are sitting here
 * waiting for a person, and this page is that person's whole job.
 *
 * It is built around one question per row — **"would I be happy for a few
 * hundred students to receive this?"** — so everything needed to answer it is
 * on the row and nothing else is:
 *
 *   • The listing: photo, rent, rooms open, move-in date, and a link to the
 *     public page as a student sees it.
 *   • A warning if the listing has stopped being open to students since the
 *     payment. This is the failure that matters most: a blast about a house
 *     that let last week costs the next ten emails we send.
 *   • The email itself, rendered by the same code that will deliver it, in a
 *     sandboxed frame. Never an approximation.
 *   • The subject and the opening paragraph, editable, with a way back to the
 *     generated ones. Everything else in the email comes from the listing row,
 *     so there is nothing else to get wrong.
 *   • The group post caption, ready to paste, with the bold already baked in
 *     as the Unicode glyphs Facebook's composer cannot strip.
 *
 * Sending is one way and the button says so. Declining demands a reason,
 * because a declined boost owes its buyer an explanation and a refund.
 */

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { formatBoostPrice, GROUP_REACH } from '@/lib/featuredBoost'

type Item = {
  id: string
  paidAt: string | null
  amountCents: number
  emailStatus: 'queued' | 'sent' | 'declined'
  socialStatus: 'todo' | 'posted' | 'skipped'
  socialNote: string | null
  emailSentAt: string | null
  emailRecipients: number | null
  declinedReason: string | null
  featuredUntil: string | null
  daysLeft: number
  stillLive: boolean
  isFeatured: boolean
  landlord: { name: string | null; email: string | null }
  listing: {
    slug: string
    name: string
    address: string | null
    facts: string
    imageUrl: string | null
    url: string
    availableFrom: string | null
    available: number | null
  }
  email: {
    subject: string
    defaultSubject: string
    defaultIntro: string
    intro: string | null
    html: string
  }
  social: { unicode: string; plain: string; url: string; instructions: string[] }
}

type Payload = {
  items: Item[]
  audience: { size: number; bySource: Record<string, number>; skipped: Record<string, number> }
  counts: { queued: number; sent: number; declined: number; socialTodo: number; grossCents: number }
}

const TABS = [
  ['queued', 'Waiting'],
  ['sent', 'Sent'],
  ['declined', 'Declined'],
  ['all', 'Everything'],
] as const

export default function FeaturedQueuePage() {
  const router = useRouter()
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('queued')
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [open, setOpen] = useState<Item | null>(null)
  const [subject, setSubject] = useState('')
  const [intro, setIntro] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => { document.title = 'Featured Boost — Admin | HomeHive' }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) router.push('/login')
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const load = (which = tab) => {
    setLoading(true)
    fetch(`/api/admin/featured-boosts?status=${which}`)
      .then(async r => {
        const b = await r.json()
        if (!r.ok) throw new Error(b.error ?? `HTTP ${r.status}`)
        return b as Payload
      })
      .then(d => { setData(d); setError(null) })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load(tab) }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  const openItem = (item: Item) => {
    setOpen(item)
    setSubject(item.email.subject)
    setIntro(item.email.intro ?? item.email.defaultIntro)
    setReason('')
    setNotice(null)
  }

  const act = async (action: 'save' | 'send' | 'decline' | 'posted', extra: Record<string, unknown> = {}) => {
    if (!open) return
    setBusy(action)
    setError(null)
    try {
      const res = await fetch('/api/admin/featured-boosts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id: open.id, ...extra }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? 'That did not work.')

      if (action === 'save' && body.item) {
        setOpen(body.item as Item)
        setNotice('Saved. The preview below is what will send.')
      }
      if (action === 'send') {
        setNotice(
          `Sent to ${body.sent} student${body.sent === 1 ? '' : 's'}` +
          (body.failed ? `, ${body.failed} failed` : '') +
          (body.heldBack ? `, ${body.heldBack} held back by the per-send cap` : '') + '.',
        )
        setOpen(null)
        load(tab)
      }
      if (action === 'decline') {
        setNotice(body.reminder ?? 'Declined.')
        setOpen(null)
        load(tab)
      }
      if (action === 'posted') {
        setNotice('Group post recorded.')
        setOpen(null)
        load(tab)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.')
    } finally {
      setBusy(null)
    }
  }

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(null), 1800)
    } catch {
      setError('Could not reach the clipboard — select the text and copy it manually.')
    }
  }

  const items = data?.items ?? []

  return (
    <>
      <style>{`
        .fq-body { padding: 28px 28px 70px; max-width: 1200px; }
        .fq-card { background: #fff; border: 1.5px solid #e8e4db; border-radius: 13px; padding: 18px; }
        .fq-h2 { font-size: 13px; font-weight: 700; color: #1a1a1a; margin-bottom: 3px; }
        .fq-sub { font-size: 11.5px; color: #9b9b9b; line-height: 1.55; }
        .fq-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .fq-btn { border: 1.5px solid #e8e4db; background: #fff; border-radius: 9px; padding: 7px 13px; font-size: 12px; font-weight: 700; color: #1a1a1a; cursor: pointer; font-family: inherit; }
        .fq-btn:hover { border-color: #8C1D40; color: #8C1D40; }
        .fq-btn.primary { background: linear-gradient(135deg, #6c002a, #8c1d40); border-color: transparent; color: #fff; }
        .fq-btn.danger { border-color: #fecdd3; color: #9f1239; }
        .fq-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .fq-tab { border: 1.5px solid #e8e4db; background: #fff; border-radius: 999px; padding: 6px 13px; font-size: 12px; font-weight: 700; color: #6b6b6b; cursor: pointer; font-family: inherit; }
        .fq-tab.on { background: #1a1a1a; border-color: #1a1a1a; color: #fff; }
        .fq-stat { background: #faf9f6; border: 1px solid #e8e4db; border-radius: 10px; padding: 12px 14px; flex: 1; min-width: 118px; }
        .fq-stat .n { font-size: 22px; font-weight: 800; letter-spacing: -0.6px; color: #1a1a1a; }
        .fq-stat .l { font-size: 10.5px; color: #9b9b9b; margin-top: 2px; line-height: 1.4; }
        .fq-item { border: 1.5px solid #e8e4db; border-radius: 12px; padding: 14px; margin-bottom: 10px; display: flex; gap: 13px; align-items: flex-start; }
        .fq-item.wait { border-color: #fde68a; background: #fffdf5; }
        .fq-item.stale { border-color: #fecdd3; background: #fffafb; }
        .fq-thumb { width: 92px; height: 68px; border-radius: 9px; object-fit: cover; background: #f1ede6; flex-shrink: 0; }
        .fq-name { font-size: 14.5px; font-weight: 700; color: #1a1a1a; }
        .fq-meta { font-size: 11.5px; color: #9b9b9b; margin-top: 4px; line-height: 1.55; }
        .fq-pill { display: inline-block; font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.4px; margin-left: 6px; vertical-align: middle; }
        .fq-pill.wait { background: #fffbeb; color: #92400e; }
        .fq-pill.ok { background: #f0fdf4; color: #166534; }
        .fq-pill.bad { background: #fff1f2; color: #9f1239; }
        .fq-warn { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 9px; padding: 9px 12px; font-size: 12px; margin-top: 8px; line-height: 1.6; }
        .fq-err { background: #fff1f2; border: 1.5px solid #fecdd3; color: #9f1239; border-radius: 10px; padding: 11px 14px; font-size: 13px; margin-bottom: 14px; line-height: 1.6; }
        .fq-ok { background: #f0fdf4; border: 1.5px solid #bbf7d0; color: #166534; border-radius: 10px; padding: 11px 14px; font-size: 13px; margin-bottom: 14px; line-height: 1.6; }
        .fq-modal { position: fixed; inset: 0; background: rgba(26,26,26,0.45); display: flex; align-items: center; justify-content: center; padding: 18px; z-index: 100; }
        .fq-sheet { background: #fff; border-radius: 14px; max-width: 780px; width: 100%; max-height: 90vh; overflow-y: auto; padding: 22px; }
        .fq-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #9b9b9b; margin: 14px 0 6px; }
        .fq-input { width: 100%; border: 1.5px solid #e8e4db; border-radius: 9px; padding: 9px 11px; font-size: 13px; font-family: inherit; color: #1a1a1a; outline: none; }
        .fq-input:focus { border-color: #8C1D40; }
        textarea.fq-input { min-height: 84px; resize: vertical; line-height: 1.6; }
        .fq-frame { width: 100%; height: 440px; border: 1.5px solid #e8e4db; border-radius: 10px; background: #f8f9fa; }
        .fq-pre { background: #faf9f6; border: 1px solid #e8e4db; border-radius: 9px; padding: 12px; font-size: 12.5px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow-y: auto; }
        @media (max-width: 600px) { .fq-body { padding: 20px 16px 60px; } .fq-item { flex-direction: column; } .fq-thumb { width: 100%; height: 150px; } }
      `}</style>

      <div className="fq-body">
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 300, color: '#1a1a1a', letterSpacing: '-0.5px', marginBottom: 4 }}>
            Featured Boost
          </h1>
          <p style={{ fontSize: 13, color: '#9b9b9b', lineHeight: 1.6, maxWidth: 820 }}>
            Somebody paid {formatBoostPrice()} and their listing is already on the home page. What is waiting
            here is the student email and the group post — both carry their name and HomeHive&apos;s into other
            people&apos;s inboxes, so both are read by a person before they go.
          </p>
        </div>

        {error && <div className="fq-err">{error}</div>}
        {notice && <div className="fq-ok">{notice}</div>}

        <div className="fq-row" style={{ marginBottom: 16 }}>
          <div className="fq-stat">
            <div className="n" style={{ color: data?.counts.queued ? '#92400e' : '#1a1a1a' }}>{data?.counts.queued ?? 0}</div>
            <div className="l">Emails waiting to be read</div>
          </div>
          <div className="fq-stat">
            <div className="n" style={{ color: data?.counts.socialTodo ? '#92400e' : '#1a1a1a' }}>{data?.counts.socialTodo ?? 0}</div>
            <div className="l">Group posts not up yet</div>
          </div>
          <div className="fq-stat">
            <div className="n">{data?.audience.size ?? 0}</div>
            <div className="l">Students a send would reach today</div>
          </div>
          <div className="fq-stat">
            <div className="n">{formatBoostPrice(data?.counts.grossCents ?? 0)}</div>
            <div className="l">Boosts sold, gross</div>
          </div>
        </div>

        <div className="fq-card">
          <div className="fq-row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <div className="fq-h2">The queue</div>
              <div className="fq-sub">
                Newest payment first. Open one to read the email exactly as a student will get it.
              </div>
            </div>
            <div className="fq-row">
              {TABS.map(([k, l]) => (
                <button key={k} className={`fq-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
          </div>

          {loading ? (
            <div style={{ padding: 34, textAlign: 'center', color: '#9b9b9b', fontSize: 13 }}>Loading…</div>
          ) : items.length === 0 ? (
            <div style={{ padding: 34, textAlign: 'center', color: '#9b9b9b', fontSize: 13, lineHeight: 1.6 }}>
              {tab === 'queued' ? 'Nothing is waiting. Every boost that has been paid for has been dealt with.' : 'Nothing here.'}
            </div>
          ) : (
            items.map(it => (
              <div
                key={it.id}
                className={`fq-item${!it.stillLive ? ' stale' : it.emailStatus === 'queued' ? ' wait' : ''}`}
              >
                {it.listing.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img className="fq-thumb" src={it.listing.imageUrl} alt="" />
                  : <span className="fq-thumb" aria-hidden />}

                <div style={{ flex: 1, minWidth: 220 }}>
                  <div className="fq-name">
                    {it.listing.name}
                    {it.emailStatus === 'queued' && <span className="fq-pill wait">Email waiting</span>}
                    {it.emailStatus === 'sent' && <span className="fq-pill ok">Email sent</span>}
                    {it.emailStatus === 'declined' && <span className="fq-pill bad">Declined</span>}
                    {it.socialStatus === 'posted' && <span className="fq-pill ok">Posted</span>}
                    {it.socialStatus === 'todo' && <span className="fq-pill wait">Not posted</span>}
                    {!it.isFeatured && <span className="fq-pill bad">Not featured!</span>}
                  </div>
                  <div className="fq-meta">
                    {it.listing.facts}
                    {it.listing.address && <> · {it.listing.address}</>}
                  </div>
                  <div className="fq-meta">
                    {it.landlord.name ?? 'Unknown landlord'}
                    {it.landlord.email && <> · {it.landlord.email}</>}
                    {' · '}paid {it.paidAt ? new Date(it.paidAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}
                    {' · '}{it.daysLeft} day{it.daysLeft === 1 ? '' : 's'} of featuring left
                    {it.emailRecipients != null && <> · reached {it.emailRecipients} students</>}
                  </div>

                  {/* The check nobody should have to remember. */}
                  {!it.stillLive && (
                    <div className="fq-warn">
                      <strong>This listing is no longer open to students.</strong> It was marked rented,
                      switched off or archived after the payment. Sending the email now would walk a few
                      hundred students into a dead end — decline it and tell the landlord, or wait until
                      they re-open it.
                    </div>
                  )}
                  {!it.isFeatured && (
                    <div className="fq-warn">
                      <strong>Paid, but not on the home page.</strong> The featuring write failed or was
                      undone. Fix this before anything else — it is the part they have already been told is done.
                    </div>
                  )}
                  {it.declinedReason && (
                    <div className="fq-meta" style={{ color: '#9f1239' }}>Declined: {it.declinedReason}</div>
                  )}
                </div>

                <div className="fq-row" style={{ justifyContent: 'flex-end' }}>
                  <a className="fq-btn" href={it.listing.url} target="_blank" rel="noopener noreferrer">
                    View listing
                  </a>
                  <button className="fq-btn primary" onClick={() => openItem(it)}>
                    {it.emailStatus === 'queued' ? 'Read & approve' : 'Open'}
                  </button>
                </div>
              </div>
            ))
          )}

          {data && (
            <div style={{ fontSize: 11, color: '#9b9b9b', marginTop: 14, lineHeight: 1.7, borderTop: '1px solid #f1ede6', paddingTop: 12 }}>
              Today&apos;s audience is {data.audience.size} student{data.audience.size === 1 ? '' : 's'}:{' '}
              {Object.entries(data.audience.bySource)
                .filter(([, n]) => n > 0)
                .map(([k, n]) => `${n} from ${k.replace(/_/g, ' ')}`)
                .join(', ') || 'nobody yet'}
              {Object.keys(data.audience.skipped).length > 0 && (
                <> — held back: {Object.entries(data.audience.skipped).map(([k, n]) => `${n} ${k}`).join(', ')}</>
              )}
              . Every spotlight email carries a one-click unsubscribe, and unsubscribing from these never
              affects anything else HomeHive sends.
            </div>
          )}
        </div>
      </div>

      {/* ── READ, EDIT, APPROVE ─────────────────────────────────────────── */}
      {open && (
        <div className="fq-modal" onClick={e => { if (e.target === e.currentTarget) setOpen(null) }}>
          <div className="fq-sheet">
            <div className="fq-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <div className="fq-h2" style={{ fontSize: 15 }}>{open.listing.name}</div>
              <button className="fq-btn" onClick={() => setOpen(null)}>Close</button>
            </div>
            <div className="fq-sub" style={{ marginBottom: 10 }}>
              {open.listing.facts}
              {open.listing.address && <> · {open.listing.address}</>}
              {' · '}
              <a href={open.listing.url} target="_blank" rel="noopener noreferrer" style={{ color: '#8C1D40', fontWeight: 700 }}>
                open the public page
              </a>
            </div>

            {!open.stillLive && (
              <div className="fq-err">
                This listing is no longer open to students. The send button is refused by the server while
                that is true.
              </div>
            )}

            {/* ── THE EMAIL ──────────────────────────────────────────────── */}
            <div className="fq-label">Subject</div>
            <input
              className="fq-input"
              value={subject}
              onChange={e => setSubject(e.target.value)}
              disabled={open.emailStatus !== 'queued'}
            />
            {subject !== open.email.defaultSubject && open.emailStatus === 'queued' && (
              <button
                className="fq-btn"
                style={{ marginTop: 6, fontSize: 11 }}
                onClick={() => setSubject(open.email.defaultSubject)}
              >
                Back to the generated one
              </button>
            )}

            <div className="fq-label">Opening paragraph</div>
            <textarea
              className="fq-input"
              value={intro}
              onChange={e => setIntro(e.target.value)}
              disabled={open.emailStatus !== 'queued'}
            />
            <div className="fq-sub" style={{ marginTop: 6 }}>
              Everything else in the email — the rent, the rooms, the move-in date, the map link — is read
              from the listing row, so this is the only prose that can be wrong. Plain text; it is escaped
              before it is rendered.
            </div>
            {intro !== open.email.defaultIntro && open.emailStatus === 'queued' && (
              <button
                className="fq-btn"
                style={{ marginTop: 6, fontSize: 11 }}
                onClick={() => setIntro(open.email.defaultIntro)}
              >
                Back to the generated one
              </button>
            )}

            {open.emailStatus === 'queued' && (
              <div className="fq-row" style={{ marginTop: 12 }}>
                <button
                  className="fq-btn"
                  disabled={busy !== null}
                  onClick={() => act('save', { subject, intro })}
                >
                  {busy === 'save' ? 'Saving…' : 'Save & re-render'}
                </button>
              </div>
            )}

            <div className="fq-label">Exactly what a student receives</div>
            <iframe
              className="fq-frame"
              title="Spotlight email preview"
              /* Our own template, still sandboxed: an email preview has no
                 business running script or navigating the admin away. */
              sandbox=""
              srcDoc={open.email.html}
            />

            {/* ── THE GROUP POST ────────────────────────────────────────── */}
            <div className="fq-label">Group post — paste this</div>
            <div className="fq-pre">{open.social.unicode}</div>
            <div className="fq-row" style={{ marginTop: 8 }}>
              <button className="fq-btn" onClick={() => copy(open.social.unicode, 'uni')}>
                {copied === 'uni' ? 'Copied' : 'Copy with bold'}
              </button>
              <button className="fq-btn" onClick={() => copy(open.social.plain, 'plain')}>
                {copied === 'plain' ? 'Copied' : 'Copy plain text'}
              </button>
              {open.listing.imageUrl && (
                <a className="fq-btn" href={open.listing.imageUrl} target="_blank" rel="noopener noreferrer">
                  Open the photo
                </a>
              )}
            </div>
            <div className="fq-sub" style={{ marginTop: 8, lineHeight: 1.7 }}>
              {open.social.instructions.map(s => <div key={s}>· {s}</div>)}
              <div style={{ marginTop: 6 }}>
                The bold is Unicode glyphs, not formatting — it survives Facebook&apos;s plain-text composer.
                The link is deliberately left unstyled: a bolded URL is a 404. Group reach counted{' '}
                {GROUP_REACH.countedOn}.
              </div>
            </div>

            {open.socialStatus !== 'posted' && (
              <div className="fq-row" style={{ marginTop: 10 }}>
                <button className="fq-btn" disabled={busy !== null} onClick={() => act('posted', { socialStatus: 'posted' })}>
                  {busy === 'posted' ? 'Saving…' : 'Mark the group post up'}
                </button>
                <button className="fq-btn" disabled={busy !== null} onClick={() => act('posted', { socialStatus: 'skipped', note: 'Skipped by an admin' })}>
                  Could not post it
                </button>
              </div>
            )}

            {/* ── DECIDE ────────────────────────────────────────────────── */}
            {open.emailStatus === 'queued' && (
              <>
                <div className="fq-label">Decide</div>
                <input
                  className="fq-input"
                  placeholder="If you are declining, say why — the landlord gets told"
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                />
                <div className="fq-row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
                  <button
                    className="fq-btn danger"
                    disabled={busy !== null || reason.trim().length < 5}
                    onClick={() => act('decline', { reason })}
                  >
                    {busy === 'decline' ? 'Declining…' : 'Decline & refund'}
                  </button>
                  <button
                    className="fq-btn primary"
                    disabled={busy !== null || !open.stillLive}
                    title={!open.stillLive ? 'The listing is not open to students' : undefined}
                    onClick={() => act('send')}
                  >
                    {busy === 'send'
                      ? 'Sending…'
                      : `Approve & send to students`}
                  </button>
                </div>
                <div className="fq-sub" style={{ marginTop: 8 }}>
                  Sending is one way. Save your edits first if you have made any — the preview above is what
                  goes out.
                </div>
              </>
            )}

            {open.emailStatus === 'sent' && (
              <div className="fq-ok" style={{ marginTop: 14 }}>
                Sent {open.emailSentAt ? new Date(open.emailSentAt).toLocaleString('en-US') : ''} to{' '}
                {open.emailRecipients ?? 0} student{open.emailRecipients === 1 ? '' : 's'}.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
