'use client'

import { useRef, useState, useEffect } from 'react'
import { getCurrentUser } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { createProperty, replacePropertyRooms, uploadPropertyImage } from '@/lib/properties'
import { useLandlordPlan } from '@/lib/useLandlordPlan'
import { schoolYearLabel, schoolYearLongLabel, schoolYearOptions, schoolYearForDateString } from '@/lib/schoolYear'
import {
  INITIAL_FORM,
  LISTING_TYPES,
  LISTING_TYPE_LABELS,
  PHOTO_TARGET,
  SHOT_LIST,
  STEPS,
  STEP_IDS,
  UNIT_TYPES,
  UNIT_TYPE_LABELS,
  isByRoom as isByRoomForm,
  listingStrength,
  photoCoaching,
  validateStep,
  type RoomRow,
  type StepId,
  type WizardForm,
} from '@/lib/listingWizard'
import {
  LEASE_TERMS, ROOM_SHARE_OPTIONS, hasFixedTerm, occupancySummary, shareChip, termSummary,
} from '@/lib/leaseTerms'
import {
  SERVICE_CITIES, SERVICE_AREA_LABEL, composeAddress, serviceCityOf, streetPartOf,
} from '@/lib/serviceArea'
import Link from 'next/link'

/**
 * Four screens, in the order a student reads a listing.
 *
 * Situation → Essentials → Photos → Review. Everything optional lives in one
 * collapsed panel on the last screen, so nothing a landlord can skip is ever
 * standing between them and the next button. Which fields those are is decided
 * in src/lib/listingWizard.ts, not here.
 */
export default function NewListingWizard() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState(0)
  const [form, setForm] = useState<WizardForm>(INITIAL_FORM)
  const [rooms, setRooms] = useState<RoomRow[]>([{ name: '', price: '', is_available: true }])
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [uploadStatus, setUploadStatus] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [submitBlockedByPlan, setSubmitBlockedByPlan] = useState(false)
  // Publishing is free, and so is being seen — `listingStatus.ts` is the one
  // definition of what makes a listing public and the plan is no longer part
  // of it. What a plan buys is the *lead*: who inquired, and how to reach them.
  //
  // So this flag no longer decides whether the button says "publish" (it
  // always does, because it always publishes). It decides only whether the
  // review step explains the masking a free landlord is about to meet — a
  // listing that goes live and then produces inquiries they cannot read is
  // the surprise worth heading off, and the one the old copy got backwards by
  // telling them the listing itself would sit and wait.
  const plan = useLandlordPlan()
  const willPublish = plan?.canPublish !== false

  useEffect(() => { document.title = 'New Listing — Landlord | HomeHive' }, [])

  /**
   * `?type=` pre-answers the first screen.
   *
   * The start guide asks "which one is you?" in the student's own words —
   * renting a room, subletting for the summer, getting out of a lease — and
   * those three answers *are* the three listing types. Asking the same
   * question again in the product's vocabulary one click later is how a form
   * starts to feel like paperwork, so the choice travels in the URL and the
   * first step arrives already selected. The step is not skipped: they can
   * still see and change it, which matters because the guide's wording and
   * the wizard's are not identical.
   *
   * Read from `window.location` rather than `useSearchParams` on purpose —
   * the hook would put a Suspense requirement on a client page that has no
   * other reason for one. An unrecognised value is ignored rather than
   * trusted: the form must never carry a `listing_type` the DB will reject.
   */
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('type')
    if (!asked) return
    if (!LISTING_TYPES.some(t => t.type === asked)) return
    setForm(f => (f.listing_type ? f : { ...f, listing_type: asked as WizardForm['listing_type'] }))
  }, [])

  const stepId: StepId = STEP_IDS[step]

  const set = <K extends keyof WizardForm>(k: K, v: WizardForm[K]) => {
    setForm(f => ({ ...f, [k]: v }))
    setErrors(e => { const n = { ...e }; delete n[k as string]; return n })
  }

  const addFiles = (files: FileList) => {
    // Snapshot before any await — a live FileList empties once the input resets.
    setPendingFiles(prev => [...prev, ...Array.from(files)])
  }

  const removeFile = (i: number) => {
    setPendingFiles(prev => prev.filter((_, idx) => idx !== i))
  }

  const moveFileFirst = (i: number) => {
    setPendingFiles(prev => {
      if (i <= 0 || i >= prev.length) return prev
      const next = [...prev]
      const [picked] = next.splice(i, 1)
      next.unshift(picked)
      return next
    })
  }

  const isByRoom = isByRoomForm(form)
  // A sublease or a takeover is a fixed slice of somebody else's lease, so
  // both ends of it are required. `hasFixedTerm` is the same test the public
  // form, the edit tabs and the admin console use.
  const termRequired = hasFixedTerm(form.listing_type)
  const reviewOccupancy = occupancySummary({
    beds: Number(form.beds) || null,
    available: Number(form.bedrooms_offered) || null,
    room_share: form.room_share || null,
    rental_mode: isByRoomForm(form) ? 'by_room' : 'whole_home',
    roommates_count: Number(form.roommates_count) || null,
  })
  const termPreview = termSummary({
    available_from: form.move_in_date || null,
    lease_end_date: form.lease_end_date || null,
    lease_term: form.lease_term || null,
  })

  // Generated from the clock, so the dropdown ages forward without a release.
  const yearChoices = schoolYearOptions()
  const suggestedYear = schoolYearForDateString(form.move_in_date)

  const updateRoom = (i: number, field: keyof RoomRow, value: string | boolean) => {
    setRooms(rs => rs.map((r, idx) => idx === i ? { ...r, [field]: value } : r))
    setErrors(e => { const n = { ...e }; delete n[`room_${field === 'name' ? 'name' : 'price'}_${i}`]; return n })
  }
  const addRoom = () => setRooms(rs => [...rs, { name: '', price: '', is_available: true }])
  const removeRoom = (i: number) => setRooms(rs => rs.filter((_, idx) => idx !== i))

  const roomTotal = rooms.reduce((s, r) => s + (Number(r.price) || 0), 0)
  const roomMinPrice = rooms.length > 0 ? Math.min(...rooms.map(r => Number(r.price) || 0)) : 0

  const coaching = photoCoaching(pendingFiles.length)
  const strength = listingStrength(form, rooms, pendingFiles.length)

  const next = () => {
    const e = validateStep(stepId, form, rooms)
    setErrors(e)
    if (Object.keys(e).length === 0) setStep(s => s + 1)
  }
  const back = () => setStep(s => s - 1)

  const goToStep = (id: StepId) => {
    setErrors({})
    setStep(STEP_IDS.indexOf(id))
    if (id === 'review') setAdvancedOpen(true)
  }

  const handlePublish = async () => {
    setSubmitting(true)
    setSubmitError('')
    setSubmitBlockedByPlan(false)
    setUploadStatus('')

    const user = await getCurrentUser()
    if (!user) { router.push('/login'); return }

    const initialPrice = isByRoom ? (roomMinPrice || 0) : Number(form.price)

    const { slug, id, error, reason } = await createProperty(user.id, {
      name: form.name.trim(),
      address: form.address.trim(),
      description: form.description.trim(),
      price: initialPrice,
      listing_type: form.listing_type!,
      unit_type: form.unit_type,
      roommates_count: form.roommates_count ? Number(form.roommates_count) : null,
      lease_end_date: form.lease_end_date || null,
      lease_term: form.lease_term || null,
      room_share: form.room_share || null,
      beds: Number(form.beds) || 1,
      baths: Number(form.baths) || 1,
      sqft: form.sqft,
      // `total_rooms` is the size of the place and `available` is the part of
      // it on offer. A sublease used to write `roommates_count` into
      // `total_rooms`, so a room in a 4-bedroom house claimed to BE a
      // 1-bedroom house.
      total_rooms: isByRoom ? rooms.length : Number(form.beds) || 1,
      available: isByRoom
        ? rooms.filter(r => r.is_available).length
        : Number(form.bedrooms_offered) || Number(form.available) || 1,
      asu_distance: Number(form.asu_distance) || 0,
      security_deposit: form.security_deposit === '' ? null : Number(form.security_deposit),
      utilities_included: form.utilities_included,
      rental_mode: isByRoom ? 'by_room' : 'whole_home',
      available_from: form.move_in_date || null,
      school_year_start: form.school_year_start ? Number(form.school_year_start) : null,
    })

    if (error || !slug || !id) {
      setSubmitting(false)
      setSubmitError(error || 'Something went wrong. Please try again.')
      // Hitting the plan cap is the one failure with an obvious next step, so
      // offer it as a link rather than leaving them re-reading the message.
      setSubmitBlockedByPlan(
        reason === 'no_plan' || reason === 'limit_reached' || reason === 'free_limit_reached'
      )
      return
    }

    if (isByRoom && rooms.length > 0) {
      await replacePropertyRooms(
        id,
        rooms.map(r => ({ name: r.name.trim(), price: Number(r.price), is_available: r.is_available })),
        true
      )
    }

    if (pendingFiles.length > 0) {
      const uploadedUrls: string[] = []
      for (let i = 0; i < pendingFiles.length; i++) {
        setUploadStatus(`Uploading photo ${i + 1} of ${pendingFiles.length}…`)
        const { url, error: upErr } = await uploadPropertyImage(pendingFiles[i], user.id, id)
        if (upErr || !url) {
          setSubmitting(false)
          setSubmitError('Listing created but photo upload failed. You can add photos from the listing page.')
          router.push(`/landlord/listings/${slug}`)
          return
        }
        uploadedUrls.push(url)
      }
      await fetch(`/api/properties/${id}/images`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: uploadedUrls, ownerId: user.id }),
      })
    }

    try {
      await fetch(`/api/listings/${slug}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerId: user.id, propertyName: form.name.trim(), propertyId: id }),
      })
    } catch (_) {}

    router.push(`/landlord/listings/${slug}`)
  }

  /* ── Small shared pieces ─────────────────────────────────────────────── */

  const Why = ({ children }: { children: React.ReactNode }) => (
    <div className="why-note">{children}</div>
  )

  const optionalTag = (
    <span style={{ textTransform: 'none', fontWeight: 400, color: '#a08c8f' }}>(optional)</span>
  )

  return (
    <>
      <style>{`
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        .wiz-wrap { max-width: 660px; margin: 0 auto; padding: 32px 20px 80px; font-family: 'Inter', sans-serif; }
        .wiz-back { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #897174; text-decoration: none; margin-bottom: 24px; background: none; border: none; cursor: pointer; font-family: 'Inter', sans-serif; padding: 0; }
        .wiz-back:hover { color: #191c1d; }

        .wiz-progress { margin-bottom: 28px; }
        .wiz-steps { display: flex; gap: 4px; margin-bottom: 8px; }
        .wiz-step-bar { flex: 1; height: 3px; border-radius: 10px; background: #ddbfc3; transition: background 0.2s; }
        .wiz-step-bar.done { background: #10b981; }
        .wiz-step-bar.active { background: #8C1D40; }
        .wiz-step-label { font-size: 12px; color: #897174; }
        .wiz-step-label strong { color: #191c1d; }

        .wiz-card { background: #fff; border: 1px solid #ddbfc3; border-radius: 16px; padding: 28px; margin-bottom: 16px; }
        .wiz-card-title { font-family: 'Manrope', sans-serif; font-size: 22px; font-weight: 700; color: #191c1d; letter-spacing: -0.02em; margin-bottom: 4px; }
        .wiz-card-sub { font-size: 13px; color: #897174; margin-bottom: 24px; line-height: 1.55; }

        .why-note { font-size: 12px; color: #6b5c3a; background: #fdf9f0; border-left: 3px solid #e8d8b0; border-radius: 0 6px 6px 0; padding: 7px 11px; line-height: 1.5; margin-top: 6px; }

        .section-label { font-size: 11px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; color: #897174; margin-bottom: 10px; }
        .section-split { margin-top: 26px; padding-top: 22px; border-top: 1px solid #f3ebe7; }

        .type-grid { display: flex; flex-direction: column; gap: 10px; }
        .type-opt { border: 2px solid #ddbfc3; border-radius: 12px; padding: 16px 18px; cursor: pointer; display: flex; flex-direction: column; gap: 6px; transition: border-color 0.15s, background 0.15s; background: #fff; width: 100%; text-align: left; font-family: 'Inter', sans-serif; }
        .type-opt:hover { border-color: #897174; }
        .type-opt.selected { border-color: #8C1D40; background: #fdf2f5; }
        .type-opt-who { font-size: 10px; font-weight: 700; letter-spacing: 0.7px; text-transform: uppercase; color: #897174; }
        .type-opt.selected .type-opt-who { color: #8C1D40; }
        .type-opt-title { font-size: 14px; font-weight: 600; color: #191c1d; }
        .type-opt-desc { font-size: 12px; color: #564145; line-height: 1.55; }

        .unit-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .unit-opt { border: 2px solid #ddbfc3; border-radius: 10px; padding: 13px 15px; cursor: pointer; font-size: 13px; font-weight: 500; color: #191c1d; transition: border-color 0.15s, background 0.15s; background: #fff; font-family: 'Inter', sans-serif; text-align: left; }
        .unit-opt:hover { border-color: #897174; }
        .unit-opt.selected { border-color: #8C1D40; background: #fdf2f5; color: #8C1D40; }

        .field-group { display: flex; flex-direction: column; gap: 16px; }
        .field-wrap { display: flex; flex-direction: column; gap: 5px; }
        .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .field-label { font-size: 11px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: #897174; }
        .field-input { padding: 10px 13px; border: 1.5px solid #ddbfc3; border-radius: 9px; font-size: 14px; font-family: 'Inter', sans-serif; color: #191c1d; background: #fff; outline: none; transition: border-color 0.15s; width: 100%; }
        .field-input:focus { border-color: #8C1D40; }
        .field-input::placeholder { color: #ddbfc3; }
        .field-input.error { border-color: #f5c6d0; }
        .field-error { font-size: 11px; color: #8C1D40; margin-top: 2px; }
        textarea.field-input { resize: vertical; min-height: 92px; }

        .choice-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .choice-chip { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; text-align: left; padding: 11px 13px; border: 1.5px solid #ddbfc3; border-radius: 9px; background: #fff; cursor: pointer; font-family: 'Inter', sans-serif; }
        .choice-chip:hover { border-color: #b98b92; }
        .choice-chip.on { border-color: #8C1D40; background: #fdf6f8; }

        /* The three cities we serve. A row of pills, not a <select>: there are
           three of them, the answer is nearly always the first, and a dropdown
           hides two thirds of the rule behind a tap. */
        .city-pick { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
        .city-chip { padding: 6px 13px; border: 1.5px solid #ddbfc3; border-radius: 100px; background: #fff;
          cursor: pointer; font-family: 'Inter', sans-serif; font-size: 13px; font-weight: 600; color: #5a4248; }
        .city-chip:hover { border-color: #b98b92; }
        .city-chip.on { border-color: #8C1D40; background: #8C1D40; color: #fff; }
        .choice-label { font-size: 13px; font-weight: 600; color: #191c1d; }
        .choice-hint { font-size: 11px; color: #897174; line-height: 1.35; }

        .rent-mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .rent-mode-opt { border: 2px solid #ddbfc3; border-radius: 10px; padding: 14px 15px; cursor: pointer; text-align: left; background: #fff; font-family: 'Inter', sans-serif; transition: border-color 0.15s, background 0.15s; width: 100%; }
        .rent-mode-opt:hover { border-color: #897174; }
        .rent-mode-opt.selected { border-color: #8C1D40; background: #fdf2f5; }
        .rent-mode-title { font-size: 13px; font-weight: 600; color: #191c1d; margin-bottom: 3px; }
        .rent-mode-opt.selected .rent-mode-title { color: #8C1D40; }
        .rent-mode-desc { font-size: 11px; color: #897174; line-height: 1.4; }

        .room-row { display: grid; grid-template-columns: 1fr 110px 80px auto; gap: 8px; align-items: center; margin-bottom: 8px; }
        .room-avail-btn { padding: 9px 10px; border-radius: 8px; font-size: 11px; font-weight: 600; cursor: pointer; border: 1.5px solid; font-family: 'Inter', sans-serif; white-space: nowrap; transition: all 0.15s; }
        .room-avail-btn.available { border-color: #10b981; background: #f0fdf4; color: #10b981; }
        .room-avail-btn.unavailable { border-color: #ddbfc3; background: #fff; color: #897174; }
        .room-remove-btn { background: #fef2f2; color: #ef4444; border: 1.5px solid #fecaca; border-radius: 8px; padding: 9px 10px; font-size: 12px; cursor: pointer; font-family: 'Inter', sans-serif; }
        .room-remove-btn:hover { background: #fee2e2; }
        .btn-add-room { background: #f9f0f1; color: #8C1D40; border: 1.5px dashed #ddbfc3; border-radius: 9px; padding: 10px 14px; font-size: 13px; font-weight: 500; cursor: pointer; font-family: 'Inter', sans-serif; width: 100%; margin-top: 4px; }
        .btn-add-room:hover { background: #fdf2f5; }
        .room-total-bar { background: #fdf2f5; border: 1px solid #ddbfc3; border-radius: 9px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; margin-top: 12px; gap: 12px; }
        .room-total-label { font-size: 12px; color: #897174; }
        .room-total-val { font-size: 15px; font-weight: 700; color: #8C1D40; }
        .price-prefix { position: relative; }
        .price-prefix::before { content: '$'; position: absolute; left: 13px; top: 50%; transform: translateY(-50%); color: #897174; font-size: 14px; pointer-events: none; }
        .price-prefix .field-input { padding-left: 22px; }

        /* ── Photos ── */
        .photo-why { border-radius: 12px; padding: 16px 18px; margin-bottom: 18px; }
        .photo-why.empty { background: #fdf2f5; border: 1px solid #f0c9d3; }
        .photo-why.thin  { background: #fdf9f0; border: 1px solid #e8d8b0; }
        .photo-why.good  { background: #f0fdf4; border: 1px solid #bbf7d0; }
        .photo-why-head { font-size: 14px; font-weight: 700; color: #191c1d; margin-bottom: 5px; }
        .photo-why-body { font-size: 12.5px; line-height: 1.6; color: #564145; }

        .photo-count { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
        .photo-count-track { flex: 1; height: 6px; border-radius: 10px; background: #f3ebe7; overflow: hidden; }
        .photo-count-fill { height: 100%; border-radius: 10px; background: #10b981; transition: width 0.25s; }
        .photo-count-text { font-size: 12px; color: #897174; white-space: nowrap; }

        .shot-list { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
        .shot-item { display: flex; gap: 9px; align-items: flex-start; font-size: 12.5px; line-height: 1.5; }
        .shot-dot { color: #8C1D40; flex-shrink: 0; }
        .shot-name { font-weight: 600; color: #191c1d; }
        .shot-why { color: #897174; }

        .photo-upload-zone { border: 2px dashed #ddbfc3; border-radius: 12px; padding: 28px 20px; text-align: center; cursor: pointer; transition: border-color 0.15s, background 0.15s; margin-bottom: 14px; }
        .photo-upload-zone:hover { border-color: #8C1D40; background: #fdf2f5; }
        .photo-upload-icon { font-size: 28px; margin-bottom: 8px; }
        .photo-upload-text { font-size: 14px; font-weight: 500; color: #564145; margin-bottom: 3px; }
        .photo-upload-sub { font-size: 12px; color: #897174; }
        .photo-preview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; margin-bottom: 14px; }
        .photo-preview-card { position: relative; border-radius: 9px; overflow: hidden; border: 1.5px solid #ddbfc3; aspect-ratio: 4/3; }
        .photo-preview-card.hero { border-color: #FFC627; border-width: 2px; }
        .photo-preview-thumb { width: 100%; height: 100%; object-fit: cover; display: block; }
        .photo-preview-badge { position: absolute; top: 6px; left: 6px; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: #8C1D40; background: rgba(255,255,255,0.92); border-radius: 20px; padding: 2px 7px; }
        .photo-preview-remove { position: absolute; top: 5px; right: 5px; background: rgba(0,0,0,0.55); color: #fff; border: none; border-radius: 50%; width: 22px; height: 22px; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background 0.1s; }
        .photo-preview-remove:hover { background: rgba(140,29,64,0.85); }
        .photo-make-hero { position: absolute; bottom: 5px; left: 5px; right: 5px; background: rgba(255,255,255,0.93); border: none; border-radius: 6px; padding: 4px 0; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: #8C1D40; cursor: pointer; font-family: 'Inter', sans-serif; }
        .photo-make-hero:hover { background: #fff; }

        /* ── Review ── */
        .strength { border: 1px solid #ddbfc3; border-radius: 12px; padding: 16px 18px; margin-bottom: 20px; background: #fffdfb; }
        .strength-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 10px; }
        .strength-title { font-size: 14px; font-weight: 700; color: #191c1d; }
        .strength-pct { font-size: 13px; font-weight: 700; color: #8C1D40; }
        .strength-track { height: 6px; border-radius: 10px; background: #f3ebe7; overflow: hidden; margin-bottom: 14px; }
        .strength-fill { height: 100%; border-radius: 10px; background: #10b981; transition: width 0.25s; }
        .strength-gap { display: flex; gap: 9px; align-items: flex-start; font-size: 12.5px; line-height: 1.5; margin-bottom: 9px; }
        .strength-gap-fix { background: none; border: none; padding: 0; font: inherit; font-weight: 700; color: #8C1D40; cursor: pointer; text-decoration: underline; white-space: nowrap; }

        .adv-toggle { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #fff; border: 1.5px solid #ddbfc3; border-radius: 12px; padding: 15px 18px; cursor: pointer; font-family: 'Inter', sans-serif; text-align: left; transition: border-color 0.15s; }
        .adv-toggle:hover { border-color: #897174; }
        .adv-toggle-title { font-size: 14px; font-weight: 600; color: #191c1d; }
        .adv-toggle-sub { font-size: 12px; color: #897174; margin-top: 2px; }
        .adv-chevron { font-size: 13px; color: #897174; flex-shrink: 0; }
        .adv-body { border: 1.5px solid #ddbfc3; border-top: none; border-radius: 0 0 12px 12px; padding: 20px 18px; margin-top: -12px; }

        .review-section { margin-bottom: 20px; }
        .review-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: #897174; margin-bottom: 6px; }
        .review-row { display: flex; justify-content: space-between; font-size: 14px; padding: 8px 0; border-bottom: 1px solid #f3f4f5; color: #191c1d; gap: 12px; }
        .review-val { font-weight: 500; text-align: right; }
        .review-photos { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
        .review-thumb { width: 80px; height: 60px; object-fit: cover; border-radius: 6px; border: 1px solid #ddbfc3; }

        .wiz-nav { display: flex; gap: 10px; }
        .btn-back { flex: 1; padding: 13px; background: #fff; color: #191c1d; border: 1.5px solid #ddbfc3; border-radius: 9px; font-size: 14px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif; transition: border-color 0.15s; }
        .btn-back:hover { border-color: #191c1d; }
        .btn-next { flex: 2; padding: 13px; background: #191c1d; color: #fff; border: none; border-radius: 9px; font-size: 14px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif; transition: background 0.2s; }
        .btn-next:hover:not(:disabled) { background: #2e3132; }
        .btn-next:disabled { opacity: 0.6; cursor: not-allowed; }
        .btn-publish { flex: 2; padding: 13px; background: linear-gradient(135deg, #6c002a, #8c1d40); color: #fff; border: none; border-radius: 9px; font-size: 14px; font-weight: 600; cursor: pointer; font-family: 'Inter', sans-serif; transition: opacity 0.2s; }
        .btn-publish:hover:not(:disabled) { opacity: 0.88; }
        .btn-publish:disabled { opacity: 0.6; cursor: not-allowed; }

        .toggle-card { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; border-radius: 9px; cursor: pointer; transition: all 0.15s; user-select: none; gap: 12px; }

        @media (max-width: 480px) {
          .unit-grid { grid-template-columns: 1fr; }
          .field-row { grid-template-columns: 1fr; }
          .choice-row { grid-template-columns: 1fr; }
          .rent-mode-grid { grid-template-columns: 1fr; }
          .room-row { grid-template-columns: 1fr 90px; }
          .room-row .room-avail-btn, .room-row .room-remove-btn { display: none; }
        }
      `}</style>

      <div className="wiz-wrap">

        <Link href="/landlord/listings" className="wiz-back">← Back to listings</Link>

        <div className="wiz-progress">
          <div className="wiz-steps">
            {STEPS.map((_, i) => (
              <div key={i} className={`wiz-step-bar${i < step ? ' done' : i === step ? ' active' : ''}`} />
            ))}
          </div>
          <div className="wiz-step-label">
            Step <strong>{step + 1} of {STEPS.length}</strong> — {STEPS[step].label}
          </div>
        </div>

        {/* ── STEP 1: Situation — taps only, no typing ── */}
        {stepId === 'situation' && (
          <div className="wiz-card">
            <div className="wiz-card-title">What are you listing?</div>
            <div className="wiz-card-sub">Three taps. Everything after this is about the place itself.</div>

            <div className="type-grid">
              {LISTING_TYPES.map(opt => (
                <button
                  key={opt.type}
                  className={`type-opt${form.listing_type === opt.type ? ' selected' : ''}`}
                  onClick={() => set('listing_type', opt.type)}
                >
                  <div className="type-opt-who">{opt.who}</div>
                  <div className="type-opt-title">{opt.title}</div>
                  <div className="type-opt-desc">{opt.desc}</div>
                </button>
              ))}
            </div>
            {errors.listing_type && <div className="field-error" style={{ marginTop: '12px' }}>{errors.listing_type}</div>}

            <div className="section-split">
              <div className="section-label">What kind of place is it?</div>
              <div className="unit-grid">
                {UNIT_TYPES.map(u => (
                  <button
                    key={u.type}
                    className={`unit-opt${form.unit_type === u.type ? ' selected' : ''}`}
                    onClick={() => set('unit_type', u.type)}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
              {errors.unit_type && <div className="field-error" style={{ marginTop: '8px' }}>{errors.unit_type}</div>}
              <Why>Students filter by place type, and our matcher uses it to decide which housing requests your home answers.</Why>
            </div>

            {form.listing_type === 'standard_rental' && (
              <div className="section-split">
                <div className="section-label">How do you charge rent?</div>
                <div className="rent-mode-grid">
                  <button
                    className={`rent-mode-opt${form.rental_mode === 'whole_home' ? ' selected' : ''}`}
                    onClick={() => set('rental_mode', 'whole_home')}
                  >
                    <div className="rent-mode-title">Entire property</div>
                    <div className="rent-mode-desc">One price for the whole unit — house, apartment, or condo</div>
                  </button>
                  <button
                    className={`rent-mode-opt${form.rental_mode === 'by_room' ? ' selected' : ''}`}
                    onClick={() => set('rental_mode', 'by_room')}
                  >
                    <div className="rent-mode-title">By room / by unit</div>
                    <div className="rent-mode-desc">Each bedroom or unit has its own name and price — ideal for house shares or apartment complexes</div>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── STEP 2: The essentials ── */}
        {stepId === 'essentials' && (
          <div className="wiz-card">
            <div className="wiz-card-title">The essentials.</div>
            <div className="wiz-card-sub">
              Six answers, and only the ones a student needs before they decide whether to ask about your place.
              The nice-to-haves come at the end, and they are optional.
            </div>

            <div className="field-group">
              <div className="field-wrap">
                <label className="field-label">Listing title</label>
                <input
                  type="text"
                  className={`field-input${errors.name ? ' error' : ''}`}
                  placeholder={isByRoom ? 'e.g. Tempe Commons — 4BR house near ASU' : 'e.g. Sunny room near Tempe campus'}
                  value={form.name}
                  onChange={e => set('name', e.target.value)}
                />
                {errors.name && <div className="field-error">{errors.name}</div>}
                <Why>This is the only line of text on your search card, and browse search matches on the title and address — nothing else.</Why>
              </div>

              <div className="field-wrap">
                <label className="field-label">Street address</label>
                <input
                  type="text"
                  className={`field-input${errors.address ? ' error' : ''}`}
                  placeholder="1234 Apache Blvd, Tempe, AZ 85281"
                  value={form.address}
                  onChange={e => set('address', e.target.value)}
                />
                {/* The service area, as three buttons rather than a rule
                    discovered by being refused. Tapping one writes the city
                    into the address line — which is where the city lives on
                    every listing, there being no city column — and
                    `composeAddress` will not append it twice if the pasted
                    line already named it. */}
                <div className="city-pick" role="group" aria-label={`City — ${SERVICE_AREA_LABEL} only`}>
                  {SERVICE_CITIES.map(city => (
                    <button
                      key={city}
                      type="button"
                      className={`city-chip${serviceCityOf(form.address) === city ? ' on' : ''}`}
                      aria-pressed={serviceCityOf(form.address) === city}
                      onClick={() => set('address', composeAddress(streetPartOf(form.address), city))}
                    >
                      {city}
                    </button>
                  ))}
                </div>
                {errors.address && <div className="field-error">{errors.address}</div>}
                <Why>The address places your pin on the browse map, which is how students shortlist by commute. HomeHive lists {SERVICE_AREA_LABEL} only, so the address has to be in one of them.</Why>
              </div>

              <div className="field-wrap">
                <label className="field-label">Distance to ASU (miles)</label>
                <input
                  type="number" min="0" step="0.1"
                  className={`field-input${errors.asu_distance ? ' error' : ''}`}
                  placeholder="e.g. 0.8"
                  value={form.asu_distance}
                  onChange={e => set('asu_distance', e.target.value)}
                />
                {errors.asu_distance && <div className="field-error">{errors.asu_distance}</div>}
                <Why>An estimate is fine. Students sort and filter by distance, and a listing without one drops out of those results.</Why>
              </div>

              {/* How big the place is — asked of every listing type.
                  The sublease branch used to skip this entirely and ask
                  "rooms you're subleasing" instead, which went into
                  `roommates_count` and published a room in a 4-bedroom house
                  as a 1-bedroom home. */}
              <div className="field-row">
                  <div className="field-wrap">
                    <label className="field-label">Bedrooms in the whole place</label>
                    <input
                      type="number" min="1"
                      className={`field-input${errors.beds ? ' error' : ''}`}
                      placeholder="e.g. 3"
                      value={form.beds}
                      onChange={e => set('beds', e.target.value)}
                    />
                    {errors.beds && <div className="field-error">{errors.beds}</div>}
                  </div>
                  <div className="field-wrap">
                    <label className="field-label">Bathrooms</label>
                    <input
                      type="number" min="1" step="0.5"
                      className={`field-input${errors.baths ? ' error' : ''}`}
                      placeholder="e.g. 2"
                      value={form.baths}
                      onChange={e => set('baths', e.target.value)}
                    />
                    {errors.baths && <div className="field-error">{errors.baths}</div>}
                  </div>
              </div>

              {/* ── What the renter actually gets ───────────────────────── */}
              <div className="field-row">
                <div className="field-wrap">
                  <label className="field-label">Bedrooms on offer</label>
                  <input
                    type="number" min="1"
                    className={`field-input${errors.bedrooms_offered ? ' error' : ''}`}
                    placeholder={form.beds ? `all ${form.beds}` : 'all of them'}
                    value={form.bedrooms_offered}
                    onChange={e => set('bedrooms_offered', e.target.value)}
                  />
                  {errors.bedrooms_offered && <div className="field-error">{errors.bedrooms_offered}</div>}
                  <Why>
                    Leave blank if the whole place goes to one person or group. Fill it in and
                    the listing says {shareChip({
                      beds: Number(form.beds) || null,
                      available: Number(form.bedrooms_offered) || null,
                      room_share: form.room_share || null,
                    }) || '"1 of 4 bd"'} instead of pricing a single room like the whole house.
                  </Why>
                </div>
                <div className="field-wrap">
                  <label className="field-label">Roommates already living there</label>
                  <input
                    type="number" min="0"
                    className="field-input"
                    placeholder="e.g. 2 — 0 if nobody"
                    value={form.roommates_count}
                    onChange={e => set('roommates_count', e.target.value)}
                  />
                  <Why>People the renter would be moving in with. Not a count of rooms.</Why>
                </div>
              </div>

              <div className="field-wrap">
                <label className="field-label">What the renter gets</label>
                <div className="choice-row">
                  {ROOM_SHARE_OPTIONS.map(o => (
                    <button
                      key={o.value}
                      type="button"
                      className={`choice-chip${form.room_share === o.value ? ' on' : ''}`}
                      onClick={() => set('room_share', form.room_share === o.value ? '' : o.value)}
                    >
                      <span className="choice-label">{o.label}</span>
                      <span className="choice-hint">{o.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* ── The term ────────────────────────────────────────────── */}
              <div className="field-row">
                <div className="field-wrap">
                  <label className="field-label">
                    Move-in date{termRequired ? '' : ' (optional)'}
                  </label>
                  <input
                    type="date"
                    className={`field-input${errors.move_in_date ? ' error' : ''}`}
                    value={form.move_in_date}
                    onChange={e => set('move_in_date', e.target.value)}
                  />
                  {errors.move_in_date && <div className="field-error">{errors.move_in_date}</div>}
                </div>
                <div className="field-wrap">
                  <label className="field-label">
                    {termRequired ? 'Ends' : 'End date (optional)'}
                  </label>
                  <input
                    type="date"
                    className={`field-input${errors.lease_end_date ? ' error' : ''}`}
                    value={form.lease_end_date}
                    onChange={e => set('lease_end_date', e.target.value)}
                  />
                  {errors.lease_end_date && <div className="field-error">{errors.lease_end_date}</div>}
                </div>
              </div>

              <div className="field-wrap">
                <label className="field-label">Lease length</label>
                <select
                  className="field-input"
                  value={form.lease_term}
                  onChange={e => set('lease_term', e.target.value as typeof form.lease_term)}
                >
                  <option value="">Not specified</option>
                  {LEASE_TERMS.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
                <Why>
                  {termPreview
                    ? `Students will see "${termPreview}" on the listing, the search card and any post we build for you.`
                    : 'Students filter on how long a lease runs. A listing with no term answers that question in the DMs instead.'}
                </Why>
              </div>

              {/* ── Rent ── */}
              {isByRoom ? (
                <div>
                  <div className="field-label" style={{ marginBottom: '8px' }}>
                    Rooms / units
                    <span style={{ fontWeight: 400, textTransform: 'none', color: '#897174', marginLeft: '6px' }}>— name and price each one</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px 80px auto', gap: '8px', marginBottom: '6px', padding: '0 2px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: '#897174', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Room / Unit name</div>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: '#897174', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Price/mo</div>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: '#897174', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Status</div>
                    <div />
                  </div>
                  {rooms.map((room, i) => (
                    <div key={i} className="room-row">
                      <input
                        type="text"
                        className={`field-input${errors[`room_name_${i}`] ? ' error' : ''}`}
                        placeholder={`e.g. ${i === 0 ? 'Master Bedroom' : i === 1 ? 'Room B' : `Unit ${100 + i + 1}`}`}
                        value={room.name}
                        onChange={e => updateRoom(i, 'name', e.target.value)}
                      />
                      <div className="price-prefix">
                        <input
                          type="number" min="1"
                          className={`field-input${errors[`room_price_${i}`] ? ' error' : ''}`}
                          placeholder="700"
                          value={room.price}
                          onChange={e => updateRoom(i, 'price', e.target.value)}
                        />
                      </div>
                      <button
                        className={`room-avail-btn ${room.is_available ? 'available' : 'unavailable'}`}
                        onClick={() => updateRoom(i, 'is_available', !room.is_available)}
                        title="Toggle availability"
                      >
                        {room.is_available ? 'Open' : 'Filled'}
                      </button>
                      {rooms.length > 1
                        ? <button className="room-remove-btn" onClick={() => removeRoom(i)} title="Remove">✕</button>
                        : <div />}
                    </div>
                  ))}
                  {errors.rooms && <div className="field-error" style={{ marginTop: '4px' }}>{errors.rooms}</div>}
                  {Object.keys(errors).some(k => k.startsWith('room_')) && (
                    <div className="field-error" style={{ marginTop: '4px' }}>Every room needs a name and a price.</div>
                  )}
                  <button className="btn-add-room" onClick={addRoom}>+ Add room / unit</button>
                  {rooms.length > 0 && (
                    <div className="room-total-bar">
                      <div>
                        <div className="room-total-label">{rooms.filter(r => r.is_available).length} of {rooms.length} rooms available</div>
                        <div style={{ fontSize: '11px', color: '#8C1D40', marginTop: '2px' }}>Listing shows &ldquo;from ${roomMinPrice.toLocaleString()}/mo&rdquo;</div>
                      </div>
                      <div>
                        <div className="room-total-label" style={{ textAlign: 'right' }}>Total potential rent</div>
                        <div className="room-total-val">${roomTotal.toLocaleString()}/mo</div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="field-wrap">
                  <label className="field-label">Monthly rent ($/mo)</label>
                  <input
                    type="number" min="1"
                    className={`field-input${errors.price ? ' error' : ''}`}
                    placeholder="e.g. 750"
                    value={form.price}
                    onChange={e => set('price', e.target.value)}
                  />
                  {errors.price && <div className="field-error">{errors.price}</div>}
                  <Why>Price is the first filter almost every student sets, so a listing has to carry one to appear at all.</Why>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── STEP 3: Photos ── */}
        {stepId === 'photos' && (
          <div className="wiz-card">
            <div className="wiz-card-title">Photos.</div>
            <div className="wiz-card-sub">
              This is the step that decides whether anyone opens your listing. Everything else on this page can be
              edited later in a minute; a photo is the one thing we cannot write for you.
            </div>

            <div className={`photo-why ${coaching.tone}`}>
              <div className="photo-why-head">{coaching.headline}</div>
              <div className="photo-why-body">{coaching.detail}</div>
            </div>

            <div className="photo-count">
              <div className="photo-count-track">
                <div
                  className="photo-count-fill"
                  style={{ width: `${Math.min(100, Math.round((pendingFiles.length / PHOTO_TARGET) * 100))}%` }}
                />
              </div>
              <div className="photo-count-text">{pendingFiles.length} of {PHOTO_TARGET}</div>
            </div>

            {pendingFiles.length > 0 && (
              <div className="photo-preview-grid">
                {pendingFiles.map((file, i) => (
                  <div key={i} className={`photo-preview-card${i === 0 ? ' hero' : ''}`}>
                    <img src={URL.createObjectURL(file)} alt={`Photo ${i + 1}`} className="photo-preview-thumb" />
                    {i === 0 && <span className="photo-preview-badge">Search card ★</span>}
                    <button className="photo-preview-remove" onClick={() => removeFile(i)} title="Remove">×</button>
                    {i > 0 && (
                      <button className="photo-make-hero" onClick={() => moveFileFirst(i)}>
                        Use on search card
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div
              className="photo-upload-zone"
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={e => e.key === 'Enter' && fileInputRef.current?.click()}
            >
              <div className="photo-upload-icon">📷</div>
              <div className="photo-upload-text">{pendingFiles.length > 0 ? 'Add more photos' : 'Upload photos'}</div>
              <div className="photo-upload-sub">Click to select · JPG, PNG, WEBP · pick several at once</div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*"
              style={{ display: 'none' }}
              onChange={e => {
                if (e.target.files && e.target.files.length > 0) addFiles(e.target.files)
                // Reset after the snapshot so re-picking the same file fires onChange.
                e.target.value = ''
              }}
            />

            <div className="section-split">
              <div className="section-label">What to shoot, and why</div>
              <div className="shot-list">
                {SHOT_LIST.map(s => (
                  <div key={s.shot} className="shot-item">
                    <span className="shot-dot">•</span>
                    <span>
                      <span className="shot-name">{s.shot}</span>
                      <span className="shot-why"> — {s.why}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 4: Review + the one optional panel ── */}
        {stepId === 'review' && (
          <>
            <div className="wiz-card">
              <div className="wiz-card-title">Review your listing.</div>
              <div className="wiz-card-sub">
                {willPublish
                  ? 'Everything look good? Hit publish and your listing goes live immediately.'
                  : 'Everything look good? Hit publish and your listing goes live to students immediately. You will be emailed about every inquiry, with the student’s name, email and phone masked until you start a plan.'}
              </div>

              <div className="strength">
                <div className="strength-head">
                  <div className="strength-title">{strength.headline}</div>
                  <div className="strength-pct">{strength.pct}%</div>
                </div>
                <div className="strength-track">
                  <div className="strength-fill" style={{ width: `${strength.pct}%` }} />
                </div>
                {strength.gaps.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: '#166534' }}>
                    Nothing missing. Students get the full picture from the search card onwards.
                  </div>
                ) : (
                  <>
                    {strength.gaps.slice(0, 3).map(gap => (
                      <div key={gap.label} className="strength-gap">
                        <span className="shot-dot">•</span>
                        <span>
                          <span className="shot-name">{gap.label}</span>
                          <span className="shot-why"> — {gap.why} </span>
                          <button className="strength-gap-fix" onClick={() => goToStep(gap.step)}>
                            {gap.step === 'review' ? 'Add below' : 'Fix it'}
                          </button>
                        </span>
                      </div>
                    ))}
                    <div style={{ fontSize: '12px', color: '#897174', marginTop: '10px' }}>
                      None of these block publishing — you can add them any time from the listing page.
                    </div>
                  </>
                )}
              </div>

              {pendingFiles.length > 0 && (
                <div className="review-section">
                  <div className="review-label">Photos ({pendingFiles.length})</div>
                  <div className="review-photos">
                    {pendingFiles.map((file, i) => (
                      <img key={i} src={URL.createObjectURL(file)} alt={`Photo ${i + 1}`} className="review-thumb" />
                    ))}
                  </div>
                </div>
              )}

              <div className="review-section">
                <div className="review-label">The place</div>
                <div className="review-row">
                  <span>Type</span>
                  <span className="review-val">
                    {LISTING_TYPE_LABELS[form.listing_type!]}
                    {form.listing_type === 'standard_rental' && ` · ${isByRoom ? 'By room / unit' : 'Entire property'}`}
                  </span>
                </div>
                {form.unit_type && (
                  <div className="review-row">
                    <span>Unit</span>
                    <span className="review-val">{UNIT_TYPE_LABELS[form.unit_type]}</span>
                  </div>
                )}
                <div className="review-row"><span>Title</span><span className="review-val">{form.name}</span></div>
                <div className="review-row"><span>Address</span><span className="review-val" style={{ maxWidth: '60%' }}>{form.address}</span></div>
                <div className="review-row"><span>Distance to ASU</span><span className="review-val">{form.asu_distance} mi</span></div>
                <div className="review-row"><span>Beds</span><span className="review-val">{form.beds}</span></div>
                <div className="review-row"><span>Baths</span><span className="review-val">{form.baths}</span></div>
                {reviewOccupancy && (
                  <div className="review-row"><span>On offer</span><span className="review-val">{reviewOccupancy}</span></div>
                )}
                {termPreview && (
                  <div className="review-row"><span>Term</span><span className="review-val">{termPreview}</span></div>
                )}
                {isByRoom && (
                  <div className="review-row">
                    <span>Rooms / units</span>
                    <span className="review-val">{rooms.length} defined ({rooms.filter(r => r.is_available).length} available)</span>
                  </div>
                )}
              </div>

              <div className="review-section">
                <div className="review-label">Pricing</div>
                {isByRoom ? (
                  <>
                    {rooms.map((r, i) => (
                      <div className="review-row" key={i}>
                        <span>{r.name || `Room ${i + 1}`}</span>
                        <span className="review-val" style={{ color: '#10b981', fontWeight: 700 }}>
                          ${Number(r.price).toLocaleString()}/mo {!r.is_available && <span style={{ color: '#897174', fontWeight: 400 }}>(filled)</span>}
                        </span>
                      </div>
                    ))}
                    <div className="review-row" style={{ borderTop: '2px solid #191c1d', paddingTop: '10px', fontWeight: 700, fontSize: '15px' }}>
                      <span>Total potential rent</span>
                      <span className="review-val" style={{ color: '#10b981' }}>${roomTotal.toLocaleString()}/mo</span>
                    </div>
                  </>
                ) : (
                  <div className="review-row">
                    <span>Monthly rent</span>
                    <span className="review-val" style={{ color: '#10b981', fontWeight: 700 }}>${Number(form.price).toLocaleString()}/mo</span>
                  </div>
                )}
                <div className="review-row">
                  <span>Utilities</span>
                  <span className="review-val" style={{ color: form.utilities_included ? '#10b981' : undefined }}>
                    {form.utilities_included ? 'Included' : 'Not included'}
                  </span>
                </div>
                <div className="review-row">
                  <span>Security deposit</span>
                  <span className="review-val" style={{ color: form.security_deposit === '0' ? '#10b981' : undefined, fontWeight: form.security_deposit === '0' ? 700 : undefined }}>
                    {form.security_deposit === '' ? 'Not set' : form.security_deposit === '0' ? '$0 — No deposit' : `$${Number(form.security_deposit).toLocaleString()}`}
                  </span>
                </div>
              </div>

              {submitError && (
                <div style={{ background: '#fdf2f5', border: '1px solid #f5c6d0', borderRadius: '8px', padding: '10px 14px', fontSize: '13px', color: '#8C1D40', marginBottom: '16px' }}>
                  {submitError}
                  {submitBlockedByPlan && (
                    <div style={{ marginTop: '8px' }}>
                      <Link href="/landlord/subscribe" style={{ color: '#8C1D40', fontWeight: 700, textDecoration: 'underline' }}>
                        See plans &rarr;
                      </Link>
                    </div>
                  )}
                </div>
              )}
              {uploadStatus && (
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '10px 14px', fontSize: '13px', color: '#166534', marginBottom: '16px' }}>
                  {uploadStatus}
                </div>
              )}
            </div>

            {/* ── The one optional panel. Nothing in here is required. ── */}
            <div style={{ marginBottom: '16px' }}>
              <button
                className="adv-toggle"
                onClick={() => setAdvancedOpen(o => !o)}
                style={advancedOpen ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : undefined}
              >
                <div>
                  <div className="adv-toggle-title">Advanced details — all optional</div>
                  <div className="adv-toggle-sub">
                    Description, square footage, deposit, utilities, dates. Skip the lot and publish —
                    or add them here and your listing answers more questions on its own.
                  </div>
                </div>
                <div className="adv-chevron">{advancedOpen ? '▲' : '▼'}</div>
              </button>

              {advancedOpen && (
                <div className="adv-body">
                  <div className="field-group">
                    <div className="field-wrap">
                      <label className="field-label">Description {optionalTag}</label>
                      <textarea
                        className="field-input"
                        placeholder="Describe your place — the layout, what's walkable, who it suits, house rules…"
                        value={form.description}
                        onChange={e => set('description', e.target.value)}
                      />
                      <Why>
                        The highest-value optional field on this page. A few honest lines answer the questions
                        you would otherwise reply to one email at a time.
                      </Why>
                    </div>

                    <div className="field-row">
                      <div className="field-wrap">
                        <label className="field-label">Sq ft {optionalTag}</label>
                        <input
                          type="text"
                          className="field-input"
                          placeholder="e.g. 1,100"
                          value={form.sqft}
                          onChange={e => set('sqft', e.target.value)}
                        />
                      </div>
                      <div className="field-wrap">
                        <label className="field-label">Security deposit ($) {optionalTag}</label>
                        <input
                          type="number" min="0"
                          className="field-input"
                          placeholder="e.g. 750 — or 0 for none"
                          value={form.security_deposit}
                          onChange={e => set('security_deposit', e.target.value)}
                        />
                        {form.security_deposit === '0' && (
                          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px', fontWeight: 500 }}>
                            No security deposit — shown as a selling point on your listing.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="field-wrap">
                      <label className="field-label">Utilities</label>
                      <div
                        className="toggle-card"
                        onClick={() => set('utilities_included', !form.utilities_included)}
                        style={{ border: `1.5px solid ${form.utilities_included ? '#10b981' : '#ddbfc3'}`, background: form.utilities_included ? '#f0fdf4' : '#fff' }}
                      >
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#191c1d' }}>
                            {form.utilities_included ? 'Utilities included' : 'Utilities not included'}
                          </div>
                          <div style={{ fontSize: '12px', color: '#897174', marginTop: '2px' }}>Water, electric, gas — covered in rent</div>
                        </div>
                        <div style={{ width: '42px', height: '24px', borderRadius: '12px', background: form.utilities_included ? '#10b981' : '#ddbfc3', transition: 'background 0.2s', position: 'relative', flexShrink: 0 }}>
                          <div style={{ width: '18px', height: '18px', borderRadius: '50%', background: '#fff', position: 'absolute', top: '3px', transition: 'left 0.2s', left: form.utilities_included ? '21px' : '3px', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
                        </div>
                      </div>
                    </div>

                    <div className="field-wrap">
                      <label className="field-label">School year {optionalTag}</label>
                      <select
                        className="field-input"
                        value={form.school_year_start}
                        onChange={e => set('school_year_start', e.target.value)}
                      >
                        <option value="">Don&apos;t show a school year</option>
                        {yearChoices.map(y => (
                          <option key={y} value={String(y)}>{schoolYearLongLabel(y)}</option>
                        ))}
                      </select>
                      <div style={{ fontSize: '12px', color: '#897174', marginTop: '4px' }}>
                        {suggestedYear != null && form.school_year_start !== String(suggestedYear) ? (
                          <>
                            Your move-in date falls in the {schoolYearLabel(suggestedYear)} school year.{' '}
                            <button
                              type="button"
                              onClick={() => set('school_year_start', String(suggestedYear))}
                              style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: '#8C1D40', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                            >
                              Use {schoolYearLabel(suggestedYear)}
                            </button>
                          </>
                        ) : (
                          'Shown as a pill on your listing so students know which year they are leasing for.'
                        )}
                      </div>
                    </div>

                    {!isByRoom && form.listing_type === 'standard_rental' && (
                      <div className="field-wrap">
                        <label className="field-label">Rooms available {optionalTag}</label>
                        <input
                          type="number" min="1"
                          className="field-input"
                          placeholder="1"
                          value={form.available}
                          onChange={e => set('available', e.target.value)}
                        />
                        <div style={{ fontSize: '12px', color: '#897174', marginTop: '4px' }}>
                          Leave this alone unless you are renting out individual rooms of the home under one price.
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Skipping photos is allowed — and named for what it is. */}
        {stepId === 'photos' && pendingFiles.length === 0 && (
          <div style={{ textAlign: 'center', marginBottom: '8px' }}>
            <button
              onClick={() => setStep(STEP_IDS.indexOf('review'))}
              style={{ font: 'inherit', fontSize: '13px', color: '#897174', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
            >
              Continue without photos — add them from the listing page later
            </button>
          </div>
        )}

        <div className="wiz-nav">
          {step > 0 && (
            <button className="btn-back" onClick={back}>← Back</button>
          )}
          {stepId !== 'review' ? (
            <button className="btn-next" onClick={next}>
              {stepId === 'photos' && pendingFiles.length > 0 ? 'Looks good →' : 'Continue →'}
            </button>
          ) : (
            <button className="btn-publish" onClick={handlePublish} disabled={submitting}>
              {submitting
                ? (uploadStatus || 'Publishing…')
                : 'Publish listing →'}
            </button>
          )}
        </div>

      </div>
    </>
  )
}
