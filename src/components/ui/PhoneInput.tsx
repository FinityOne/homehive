'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { applyPhoneDelete, applyPhoneEdit, formatPhoneWhileTyping, phoneDigits, type PhoneEdit } from '@/lib/phone'

// Re-exported so every `from '@/components/ui/PhoneInput'` import keeps
// working; the formatting engine itself lives in `src/lib/phone.ts`.
export { formatPhoneDisplay, isCompletePhone, phoneDigits, toE164 } from '@/lib/phone'

interface PhoneInputProps {
  value: string
  onChange: (e164: string) => void
  placeholder?: string
  required?: boolean
  borderRadius?: string
  style?: React.CSSProperties
  name?: string
  id?: string
  disabled?: boolean
  /** Force the "all 10 digits" hint instead of waiting for a blur. */
  showError?: boolean
}

export default function PhoneInput({
  value,
  onChange,
  placeholder = '(555) 000-0000',
  required,
  borderRadius = '8px',
  style,
  name,
  id,
  disabled,
  showError,
}: PhoneInputProps) {
  const [focused, setFocused] = useState(false)
  const [touched, setTouched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  // Caret position to restore once React has re-rendered with the new value.
  const caretRef = useRef<number | null>(null)

  const digits = phoneDigits(value)
  const display = formatPhoneWhileTyping(digits)

  // React re-renders with the formatted string; put the caret back where the
  // typist left it rather than letting the browser drop it at the end.
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el || caretRef.current === null) return
    const pos = Math.min(caretRef.current, el.value.length)
    caretRef.current = null
    el.setSelectionRange(pos, pos)
  })

  /** Push an edit up to the parent and remember where the caret should land. */
  function commit(next: PhoneEdit) {
    caretRef.current = next.caret
    const el = inputRef.current
    if (el) {
      // Keep the DOM honest even when the digits did not change (a rejected
      // letter, a separator-only edit): React skips that re-render, and the
      // field would otherwise keep showing what the browser just typed in.
      el.value = next.display
      el.setSelectionRange(next.caret, next.caret)
    }
    onChange(next.digits ? `+1${next.digits}` : '')
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value
    commit(applyPhoneEdit(raw, e.target.selectionStart ?? raw.length))
  }

  // Backspace/Delete across a formatting character must eat the neighbouring
  // digit instead of no-oping and feeling stuck.
  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Backspace' && e.key !== 'Delete') return
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd
    // A selection, or a modifier-driven word/line delete: let the browser do
    // it and reformat from whatever it leaves behind.
    if (start === null || end === null || start !== end || e.metaKey || e.altKey || e.ctrlKey) return

    const next = applyPhoneDelete(el.value, start, e.key === 'Backspace' ? -1 : 1)
    if (!next) return // an ordinary delete of a digit — the browser's job
    e.preventDefault()
    commit(next)
  }

  const incomplete = digits.length > 0 && digits.length < 10
  const invalid = (showError ?? (touched && !focused)) && incomplete
  const borderColor = invalid ? '#b91c1c' : focused ? '#8C1D40' : '#e8e5de'

  return (
    <div style={{ width: '100%' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        border: `1.5px solid ${borderColor}`,
        borderRadius,
        overflow: 'hidden',
        background: '#fff',
        transition: 'border-color 0.15s',
        width: '100%',
        ...style,
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '0 10px 0 12px',
          height: '44px',
          background: '#f8f7f4',
          borderRight: `1px solid ${focused ? 'rgba(140,29,64,0.3)' : '#e8e5de'}`,
          flexShrink: 0,
          fontSize: '13px',
          fontWeight: 600,
          color: '#4a4a4a',
          userSelect: 'none',
          transition: 'border-color 0.15s',
          whiteSpace: 'nowrap',
          fontFamily: "'DM Sans', sans-serif",
        }}>
          🇺🇸 +1
        </div>
        <input
          ref={inputRef}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          name={name}
          id={id}
          disabled={disabled}
          required={required}
          // No maxLength: it would clip a pasted "+1 (480) 555-1234" mid-number.
          // applyPhoneEdit caps the digits instead.
          placeholder={placeholder}
          value={display}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setTouched(true) }}
          style={{
            flex: 1,
            padding: '11px 14px',
            border: 'none',
            outline: 'none',
            fontSize: '14px',
            fontFamily: "'DM Sans', sans-serif",
            background: 'transparent',
            color: '#1a1a1a',
            minWidth: 0,
          }}
        />
      </div>
      {invalid && (
        <div style={{ fontSize: '11px', color: '#b91c1c', marginTop: '5px', paddingLeft: '2px', fontFamily: "'DM Sans', sans-serif" }}>
          Enter all 10 digits — {digits.length} so far.
        </div>
      )}
    </div>
  )
}
