'use client'

/**
 * The photo control, and the advice that goes with it.
 *
 * Shared by the public `/roommates` flow and the portal's profile editor
 * because the advice is the feature — a second copy of this copy is a second
 * place for it to go stale, and the wizard's version is the one students read
 * first.
 *
 * Two mechanics it owns, both of which have bitten this codebase before:
 *
 *   • **The FileList is live.** `input.files` empties when the input's value is
 *     reset, and the usual `e.target.value = ''` in the handler means an async
 *     upload sees zero files and no-ops in silence. The file is read out
 *     synchronously here, before anything is awaited.
 *   • **The content type comes from the extension, not the browser.** iOS hands
 *     us an empty `File.type` for HEIC and the bucket answers 415. That is what
 *     `roommatePhotoPath` is for.
 */

import { useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { roommatePhotoPath, MAX_PHOTO_BYTES, PHOTO_ADVICE } from '@/lib/roommateProfile'

export function RoommatePhoto({
  userId, photoUrl, firstName, onChange, onError, size = 112, busyLabel,
}: {
  userId: string
  photoUrl: string | null
  firstName: string
  /** Called with the new public URL, or null when the photo is removed. */
  onChange: (url: string | null) => void | Promise<void>
  onError: (message: string) => void
  size?: number
  busyLabel?: string
}) {
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const handle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // Snapshot before anything async — see the note at the top of the file.
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (file.size > MAX_PHOTO_BYTES) {
      onError('That photo is over 10MB. Most phones can send a smaller version.')
      return
    }

    setUploading(true)
    const { path, contentType } = roommatePhotoPath(userId, file)
    const { error } = await supabase.storage
      .from('roommate-photos')
      .upload(path, file, { contentType, upsert: true })

    if (error) {
      setUploading(false)
      onError('That upload did not go through. Try a JPEG or PNG.')
      return
    }

    const { data } = supabase.storage.from('roommate-photos').getPublicUrl(path)
    await onChange(data.publicUrl)
    setUploading(false)
  }

  return (
    <div className="rmphoto">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,image/heic,image/heif,image/avif"
        style={{ display: 'none' }}
        onChange={handle}
      />
      <div className="rmphoto-row">
        <button
          type="button"
          className="rmphoto-well"
          style={{ width: size, height: size }}
          onClick={() => !uploading && input.current?.click()}
          aria-label={photoUrl ? 'Change your photo' : 'Add your photo'}
        >
          {photoUrl
            ? <img src={photoUrl} alt="" className="rmphoto-img" />
            : <span className="rmphoto-initial">{firstName?.[0]?.toUpperCase() || '?'}</span>}
          {uploading && <span className="rmphoto-busy"><span className="rmphoto-spin" /></span>}
        </button>

        <div className="rmphoto-side">
          <button
            type="button"
            className="tp-btn tp-btn-primary sm"
            disabled={uploading}
            onClick={() => input.current?.click()}
          >
            {uploading ? (busyLabel ?? 'Uploading…') : photoUrl ? 'Replace photo' : 'Add your photo'}
          </button>
          {photoUrl && !uploading && (
            <button type="button" className="rmphoto-remove" onClick={() => onChange(null)}>
              Remove
            </button>
          )}
          <div className="rmphoto-limit">JPEG, PNG, HEIC or WebP · up to 10MB</div>
        </div>
      </div>
    </div>
  )
}

/** The why-and-how, as its own block so either screen can place it. */
export function PhotoAdvice({ compact = false }: { compact?: boolean }) {
  return (
    <div className="rmadvice">
      <p className="rmadvice-why">{PHOTO_ADVICE.why}</p>
      {!compact && (
        <div className="rmadvice-cols">
          <div>
            <div className="rmadvice-h">What works</div>
            <ul className="rmadvice-list good">
              {PHOTO_ADVICE.dos.map(d => <li key={d}>{d}</li>)}
            </ul>
          </div>
          <div>
            <div className="rmadvice-h">What does not</div>
            <ul className="rmadvice-list bad">
              {PHOTO_ADVICE.donts.map(d => <li key={d}>{d}</li>)}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The CSS for both, as a string the host page injects.
 *
 * A plain `<style>` string rather than `<style jsx>`: styled-jsx scopes to the
 * component that declares it and does not reach JSX returned by a helper, which
 * is a bug this codebase has already shipped once. A string the page injects
 * reaches everything it renders.
 */
export const ROOMMATE_PHOTO_CSS = `
  .rmphoto-row { display: flex; gap: 18px; align-items: center; }
  .rmphoto-well { position: relative; border-radius: 50%; overflow: hidden; flex-shrink: 0;
    border: 2px dashed var(--line, #E3D9D5); background: var(--surface-2, #FBF8F5);
    cursor: pointer; padding: 0; display: grid; place-items: center; }
  .rmphoto-well:hover { border-color: var(--primary, #8C1D40); }
  .rmphoto-img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rmphoto-initial { font-family: var(--display, Georgia, serif); font-size: 34px;
    color: var(--ink-4, #8E7B79); }
  .rmphoto-busy { position: absolute; inset: 0; display: grid; place-items: center;
    background: rgba(74,15,34,0.55); }
  .rmphoto-spin { width: 20px; height: 20px; border-radius: 50%;
    border: 2px solid rgba(255,255,255,0.35); border-top-color: #fff;
    animation: rmphoto-spin .7s linear infinite; }
  @keyframes rmphoto-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .rmphoto-spin { animation-duration: 2s; } }
  .rmphoto-side { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
  .rmphoto-remove { background: none; border: none; padding: 0; cursor: pointer;
    font-family: inherit; font-size: 13px; color: var(--ink-4, #8E7B79);
    text-decoration: underline; text-underline-offset: 3px; }
  .rmphoto-remove:hover { color: var(--owed, #B3261E); }
  .rmphoto-limit { font-size: 12px; color: var(--ink-4, #8E7B79); }

  .rmadvice-why { font-size: 14px; line-height: 1.65; color: var(--ink-2, #40302F); }
  .rmadvice-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 16px; }
  .rmadvice-h { font-size: 11px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase;
    color: var(--ink-4, #8E7B79); margin-bottom: 8px; }
  .rmadvice-list { list-style: none; display: flex; flex-direction: column; gap: 7px; }
  .rmadvice-list li { font-size: 13px; line-height: 1.5; color: var(--ink-2, #40302F);
    padding-left: 18px; position: relative; }
  .rmadvice-list.good li::before { content: '✓'; position: absolute; left: 0;
    color: var(--paid, #0F7A43); font-weight: 700; }
  .rmadvice-list.bad li::before { content: '×'; position: absolute; left: 0;
    color: var(--ink-4, #8E7B79); font-weight: 700; }
  @media (max-width: 560px) {
    .rmadvice-cols { grid-template-columns: 1fr; gap: 14px; }
    .rmphoto-row { gap: 14px; }
  }
`
