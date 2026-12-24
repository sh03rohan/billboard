import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePresenter } from '../../hooks/usePresenter'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import type { BillboardContent } from '../../billboard/constants'
import type { TimerSource } from '../../scene/Billboard3D'
import { prefersReducedMotion, webglAvailable } from '../../scene/quality'
import { LIMITS, isValidEmail, isValidHttpUrl, normalizeEmail, normalizeUrl, validateContent, validateMedia, type FieldErrors } from '../../../supabase/functions/_shared/adRules.ts'
import {
  ApiError,
  createSubmission,
  finalizeSubmission,
  loadStoredSubmissions,
  storeSubmission,
  uploadToSignedUrl,
  type PaymentInstructions,
} from '../../lib/api'
import { BACKEND_CONFIGURED } from '../../lib/env'
import type { PublicSettings } from '../../lib/types'
import { CheckIcon, CloseIcon } from '../icons'
import { FieldsEditor, newField, type EditableField } from './FieldsEditor'
import { MediaPicker } from './MediaPicker'
import { PaymentStep } from './PaymentStep'
import { accountToken, dropSession, useAccount } from '../../lib/account'
import { insideApp } from '../account/google'
import { OpenInBrowser } from '../account/OpenInBrowser'
import { SignInDialog } from '../account/SignInDialog'
import { NextTurn, useLine } from '../NextTurn'
import { PreviewPane } from './PreviewPane'
import { ShareTracking } from '../track/ShareTracking'
import { HumanCheck, TURNSTILE_SITE_KEY } from './HumanCheck'
import { ReviewNotice } from './ReviewNotice'
import type { TurnstileInstance } from '@marsidev/react-turnstile'
import { clearDraft, loadDraft, loadDraftFile, saveDraftFile, saveDraftForm } from './draft'
import { probeMedia, releaseMedia, type ProbedMedia } from './mediaProbe'

/**
 * The optional "Email me updates" field. Hidden until a sending domain is
 * verified in Resend (until then Resend only delivers to the account owner).
 * Turn on with the Vercel env var VITE_EMAIL_UPDATES=on.
 */
const EMAIL_UPDATES = import.meta.env.VITE_EMAIL_UPDATES === 'on'

type Step = 'compose' | 'uploading' | 'payment' | 'submitted' | 'live' | 'resuming'

interface FormState {
  title: string
  description: string
  fields: EditableField[]
  cta: string
  website: string
  contact: string
  infoSeconds: number
  infoPosition: 'after' | 'before'
  notifyEmail: string
}

function Counter({ value, max }: { value: string; max: number }) {
  const n = [...value].length
  return <span className={`text-xs tabular-nums ${n > max ? 'text-rose-300' : 'text-white/35'}`}>{n}/{max}</span>
}

export default function EditorPanel({
  settings,
  resumeId,
  onClose: closePanel,
  onSubmitted,
  onUploading,
  onOutcome,
}: {
  settings: PublicSettings
  resumeId: string | null
  onClose: () => void
  onSubmitted: (published: boolean) => void
  onUploading: (busy: boolean) => void
  /** sent: from now on the address leads to this ad */
  onOutcome: (id: string) => void
}) {
  const reducedMotion = useMemo(prefersReducedMotion, [])
  const canUse3D = useMemo(webglAvailable, [])
  const presenter = usePresenter(reducedMotion)

  // The preview timer starts at 00 — as the real one will at publication.
  const openedAt = useMemo(() => new Date().toISOString(), [])
  const timer = useRef<TimerSource>({ updatedAt: openedAt, connected: true })

  const [draft] = useState(() => (resumeId ? null : loadDraft<FormState>()))
  const [form, setForm] = useState<FormState>(() => ({
    title: '',
    description: '',
    fields: [newField()],
    cta: '',
    website: '',
    contact: '',
    infoSeconds: settings.default_info_seconds,
    infoPosition: 'after',
    notifyEmail: '',
    ...(draft && { ...draft.form, fields: draft.form.fields.map((f) => newField(f.label, f.value)) }),
  }))
  const [media, setMedia] = useState<ProbedMedia | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [step, setStep] = useState<Step>(resumeId ? 'resuming' : 'compose')
  const [progress, setProgress] = useState(0)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submission, setSubmission] = useState<{ id: string; token: string; info: PaymentInstructions } | null>(null)
  const [reviewNotice, setReviewNotice] = useState<PaymentInstructions['review']>(null)
  const free = settings.payments_enabled === false
  const rotation = settings.billboard_mode === 'rotation'
  const afterApproval = rotation ? 'it takes turns with the other ads on the billboard.' : 'it replaces the current one for every visitor and the timer restarts at 00.'
  const line = useLine(rotation && step === 'live')
  /** next screen after the upload is verified: payment, live, or waiting for review (+ popup with the reasons) */
  const showOutcome = (id: string, token: string, info: PaymentInstructions) => {
    setSubmission({ id, token, info })
    setStep(info.status === 'published' ? 'live' : info.status === 'pending_review' ? 'submitted' : 'payment')
    if (info.review) setReviewNotice(info.review)
  }
  const sentId = useRef<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const turnstileRef = useRef<TurnstileInstance>(null)
  const account = useAccount()
  const [signIn, setSignIn] = useState(false)
  const needsLogin = settings.login_required && account === null
  const [noGoogleHere] = useState(insideApp)
  const [humanToken, setHumanToken] = useState<string | null>(null)
  useDialogFocus(dialogRef, '#ad-title')

  const mediaRef = useRef(media)
  mediaRef.current = media
  useEffect(() => () => releaseMedia(mediaRef.current), [])

  // ---- a refresh or the back button keeps the ad being made ------------------
  const composing = step === 'compose' || step === 'uploading'
  useEffect(() => {
    if (composing) saveDraftForm(form)
  }, [form, composing])
  const pickMedia = useCallback((m: ProbedMedia | null) => {
    releaseMedia(mediaRef.current)
    setMedia(m)
    saveDraftFile(m)
  }, [])
  const [restoring, setRestoring] = useState(!!draft?.file)
  useEffect(() => {
    if (!draft?.file) return
    let gone = false
    void loadDraftFile(draft.id)
      .then(async (d) => (d ? { ...(await probeMedia(d.file)), optimizedFrom: d.optimizedFrom } : null))
      .then((m) => {
        if (gone || mediaRef.current) releaseMedia(m) // already gone, or something else was picked
        else setMedia(m)
      })
      .catch((e) => console.warn('[kisumisu] could not restore the draft file', e))
      .finally(() => !gone && setRestoring(false))
    return () => {
      gone = true
    }
  }, [draft])
  /** Closing is a decision: the draft goes. Back and refresh keep it. */
  const onClose = useCallback(() => {
    clearDraft()
    closePanel()
  }, [closePanel])
  const uploading = step === 'uploading'
  useEffect(() => {
    onUploading(uploading)
    if (!uploading) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      onUploading(false)
    }
  }, [uploading, onUploading])

  // ---- live preview --------------------------------------------------------
  const content: BillboardContent = useMemo(
    () => ({
      // the order is part of the key, so switching it replays the preview from the start
      key: media ? `preview:${media.url}:${form.infoPosition}` : 'preview:none',
      title: form.title.trim() || 'Your headline here',
      description: form.description.trim() || (media ? '' : 'Describe your offer in a sentence or two. This text reveals with a cinematic animation.'),
      custom_fields: form.fields
        .filter((f) => f.label.trim() || f.value.trim())
        .map((f) => ({ label: f.label.trim() || 'Label', value: f.value.trim() || 'Value' })),
      cta_text: form.cta.trim(),
      // only a URL that would pass validation is previewed (no "www..x" domains)
      website_url: isValidHttpUrl(normalizeUrl(form.website)) ? normalizeUrl(form.website) : null,
      contact_info: form.contact.trim() || null,
      info_display_seconds: form.infoSeconds,
      info_position: form.infoPosition,
      media: media ? { type: media.kind, url: media.url, posterUrl: media.posterUrl } : null,
    }),
    [form, media],
  )
  useEffect(() => {
    presenter?.setContent(content)
  }, [presenter, content])

  // ---- resume a saved submission -------------------------------------------
  useEffect(() => {
    if (!resumeId || resumeId === sentId.current) return // just sent from here: already on screen
    const saved = loadStoredSubmissions().find((s) => s.id === resumeId)
    if (!saved) {
      setStep('compose')
      return
    }
    finalizeSubmission(saved.id, saved.token)
      .then((info) => showOutcome(saved.id, saved.token, info))
      .catch((e) => {
        setSubmitError(e instanceof ApiError ? e.message : 'Could not load the submission.')
        setStep('compose')
      })
  }, [resumeId])

  // ---- close on Escape --------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && step !== 'uploading') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, step])

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }))

  const submit = async () => {
    setSubmitError(null)
    const { value, errors: errs } = validateContent(
      {
        title: form.title,
        description: form.description,
        custom_fields: form.fields.map(({ label, value }) => ({ label, value })),
        cta_text: form.cta,
        website_url: form.website,
        contact_info: form.contact,
        info_display_seconds: form.infoSeconds,
        info_position: form.infoPosition,
      },
      settings.default_info_seconds,
    )
    const notifyEmail = normalizeEmail(form.notifyEmail)
    if (notifyEmail && !isValidEmail(notifyEmail)) errs.notify_email = 'Please enter a valid email address, or leave it empty.'
    if (!media) errs.media = 'Add an image or a video.'
    else {
      const m = validateMedia({ mime: media.mime, bytes: media.bytes, duration_s: media.duration }, settings)
      if (m) errs.media = m
    }
    setErrors(errs)
    if (Object.keys(errs).length) {
      setSubmitError('Please fix the highlighted fields.')
      return
    }
    if (!BACKEND_CONFIGURED) {
      setSubmitError('This deployment is not connected to the KisuMisu backend yet, so submissions are disabled.')
      return
    }
    if (!settings.submissions_open) {
      setSubmitError('Submissions are temporarily closed. Please try again later.')
      return
    }
    const session = await accountToken()
    if (settings.login_required && !session) {
      setSignIn(true) // publishing goes on by itself after signing in
      return
    }
    let token = humanToken
    if (TURNSTILE_SITE_KEY && !token) {
      // the check usually finishes on its own; wait briefly for it
      token = await turnstileRef.current?.getResponsePromise(15_000).catch(() => null) ?? null
      if (!token) {
        setSubmitError('Please complete the security check above the button, then try again.')
        return
      }
    }

    setStep('uploading')
    setProgress(0)
    abort.current = new AbortController()
    try {
      const created = await createSubmission(value, {
        mime: media!.mime,
        bytes: media!.bytes,
        duration_s: media!.duration,
        width: media!.width,
        height: media!.height,
        optimized: !!media!.optimizedFrom,
      }, token, notifyEmail || null, session)
      const posterShare = media!.poster ? 0.08 : 0
      await uploadToSignedUrl(
        created.uploads.bucket,
        created.uploads.media,
        media!.file,
        (f) => setProgress(f * (1 - posterShare) * 0.96),
        abort.current.signal,
      )
      if (created.uploads.poster && media!.poster) {
        await uploadToSignedUrl(
          created.uploads.bucket,
          created.uploads.poster,
          media!.poster,
          (f) => setProgress((1 - posterShare) * 0.96 + f * posterShare * 0.96),
          abort.current.signal,
        )
      }
      const info = await finalizeSubmission(created.advertisement_id, created.submission_token)
      setProgress(1)
      storeSubmission({
        id: created.advertisement_id,
        token: created.submission_token,
        reference: created.reference_code,
        title: value.title,
        created_at: new Date().toISOString(),
      })
      onSubmitted(info.status === 'published')
      showOutcome(created.advertisement_id, created.submission_token, info)
      clearDraft()
      sentId.current = created.advertisement_id
      onOutcome(created.advertisement_id)
    } catch (e) {
      setHumanToken(null)
      turnstileRef.current?.reset()
      const err = e instanceof ApiError ? e : new ApiError('Something went wrong. Please try again.')
      if (err.details?.login) {
        // the session ran out, or login was switched on while this page was open
        await dropSession()
        setSubmitError(err.message)
        if (settings.google_client_id) setSignIn(true)
      } else {
        if (err.details) setErrors(err.details)
        setSubmitError(err.message)
      }
      setStep('compose')
    }
  }

  const steps = free ? [
    { key: 'compose', label: 'Design' },
    { key: 'live', label: 'Go live' },
  ] : [
    { key: 'compose', label: 'Design' },
    { key: 'payment', label: 'Pay ৳20' },
    { key: 'submitted', label: 'Review' },
  ]
  const activeIndex = free ? (step === 'submitted' || step === 'live' ? 1 : 0) : step === 'submitted' || step === 'live' ? 2 : step === 'payment' ? 1 : 0

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink-950/75 backdrop-blur-sm sm:p-4 lg:p-6" role="dialog" aria-modal="true" aria-labelledby="editor-title" ref={dialogRef} tabIndex={-1}>
      <div className="glass flex h-full w-full max-w-[1480px] flex-col overflow-hidden animate-rise sm:rounded-3xl">
        {/* header */}
        <div className="flex items-center gap-4 border-b border-white/8 px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0 flex-1">
            <h2 id="editor-title" className="font-display text-xl tracking-[0.04em] text-white sm:text-2xl">
              Create your billboard ad
            </h2>
          </div>
          <ol className="hidden items-center gap-2 md:flex" aria-label="Progress">
            {steps.map((s, i) => (
              <li key={s.key} className="flex items-center gap-2">
                <span
                  className={`grid h-6 w-6 place-items-center rounded-full text-[0.7rem] font-extrabold ${
                    i < activeIndex ? 'bg-emerald-400/90 text-black' : i === activeIndex ? 'bg-ember-400 text-black' : 'bg-white/10 text-white/50'
                  }`}
                >
                  {i < activeIndex ? <CheckIcon width={12} height={12} strokeWidth={3} /> : i + 1}
                </span>
                <span className={`text-xs font-bold ${i === activeIndex ? 'text-white' : 'text-white/45'}`}>{s.label}</span>
                {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-white/15" />}
              </li>
            ))}
          </ol>
          <button
            onClick={onClose}
            disabled={step === 'uploading'}
            className="grid h-10 w-10 place-items-center rounded-full text-white/65 hover:bg-white/10 hover:text-white disabled:opacity-30"
            aria-label="Close editor"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(380px,1fr)] lg:overflow-hidden">
          {/* preview */}
          <section className="sticky top-0 z-10 border-b border-white/8 bg-ink-900/95 px-3 pb-2.5 pt-2.5 backdrop-blur sm:p-5 lg:static lg:z-auto lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:bg-transparent lg:backdrop-blur-none" aria-label="Live preview">
            {presenter && <PreviewPane presenter={presenter} timer={timer} canUse3D={canUse3D} infoSeconds={form.infoSeconds} />}
          </section>

          {/* form / steps */}
          <section className="px-4 pt-5 sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:pb-5">
            {(step === 'compose' || step === 'uploading') && (
              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit()
                }}
              >
                {needsLogin && noGoogleHere && <OpenInBrowser />}
                <fieldset disabled={step === 'uploading'} className="space-y-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="label" htmlFor="ad-title">Advertisement title *</label>
                      <Counter value={form.title} max={LIMITS.titleMax} />
                    </div>
                    <input
                      id="ad-title"
                      className="field text-base font-bold"
                      placeholder="e.g. Grand Opening — Dhanmondi"
                      value={form.title}
                      maxLength={LIMITS.titleMax + 10}
                      onChange={(e) => set('title', e.target.value)}
                      aria-invalid={!!errors.title}
                    />
                    {errors.title && <p className="mt-1 text-xs text-rose-300">{errors.title}</p>}
                  </div>

                  <MediaPicker media={media} onChange={pickMedia} settings={settings} error={errors.media} />
                  {restoring && <p role="status" className="!mt-2 text-xs text-white/55">Bringing back your image or video…</p>}

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="label" htmlFor="ad-desc">Description</label>
                      <Counter value={form.description} max={LIMITS.descriptionMax} />
                    </div>
                    <textarea
                      id="ad-desc"
                      rows={3}
                      className="field resize-none"
                      placeholder="What makes your offer worth a look?"
                      value={form.description}
                      maxLength={LIMITS.descriptionMax + 20}
                      onChange={(e) => set('description', e.target.value)}
                      aria-invalid={!!errors.description}
                    />
                    {errors.description && <p className="mt-1 text-xs text-rose-300">{errors.description}</p>}
                  </div>

                  <FieldsEditor fields={form.fields} onChange={(f) => set('fields', f)} errors={errors} />

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="label" htmlFor="ad-cta">CTA text</label>
                        <Counter value={form.cta} max={LIMITS.ctaMax} />
                      </div>
                      <input id="ad-cta" className="field" placeholder="e.g. Order now" value={form.cta} maxLength={LIMITS.ctaMax + 5} onChange={(e) => set('cta', e.target.value)} aria-invalid={!!errors.cta_text} />
                      {errors.cta_text && <p className="mt-1 text-xs text-rose-300">{errors.cta_text}</p>}
                    </div>
                    <div>
                      <label className="label" htmlFor="ad-url">Website URL</label>
                      <input id="ad-url" className="field" placeholder="example.com" inputMode="url" value={form.website} maxLength={LIMITS.websiteMax} onChange={(e) => set('website', e.target.value)} aria-invalid={!!errors.website_url} />
                      {errors.website_url && <p className="mt-1 text-xs text-rose-300">{errors.website_url}</p>}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="label" htmlFor="ad-contact">Contact information (optional)</label>
                      <Counter value={form.contact} max={LIMITS.contactMax} />
                    </div>
                    <input id="ad-contact" className="field" placeholder="e.g. 01XXXXXXXXX · hello@example.com" value={form.contact} maxLength={LIMITS.contactMax + 5} onChange={(e) => set('contact', e.target.value)} aria-invalid={!!errors.contact_info} />
                    {errors.contact_info && <p className="mt-1 text-xs text-rose-300">{errors.contact_info}</p>}
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="label" htmlFor="ad-info">Information screen duration</label>
                      <span className="text-xs font-bold tabular-nums text-ember-300">{form.infoSeconds}s</span>
                    </div>
                    <input
                      id="ad-info"
                      type="range"
                      min={LIMITS.infoSecondsMin}
                      max={LIMITS.infoSecondsMax}
                      value={form.infoSeconds}
                      onChange={(e) => set('infoSeconds', Number(e.target.value))}
                      className="w-full accent-[#ff9a2e]"
                    />
                    <p className="mt-1 text-xs text-white/40">How long the title, details and CTA stay on screen after each video loop or image reveal.</p>
                  </div>

                  {media?.kind === 'video' && (
                    <div role="radiogroup" aria-labelledby="ad-order-label">
                      <p id="ad-order-label" className="label">When to show the text</p>
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        {([
                          ['after', 'Video first', 'Video plays, then the title, details and button.'],
                          ['before', 'Text first', 'Title, details and button first, then the video.'],
                        ] as const).map(([v, label, help]) => (
                          <button
                            key={v}
                            type="button"
                            role="radio"
                            aria-checked={form.infoPosition === v}
                            onClick={() => set('infoPosition', v)}
                            className={`rounded-xl border px-3 py-2.5 text-left transition ${form.infoPosition === v ? 'border-ember-400/70 bg-ember-400/10 text-white' : 'border-white/10 text-white/60 hover:border-white/25'}`}
                          >
                            <span className="block text-sm font-bold">{label}</span>
                            <span className="mt-0.5 block text-xs text-white/45">{help}</span>
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-xs text-white/40">After that the billboard keeps looping: video, text, video, text…</p>
                    </div>
                  )}
                </fieldset>

                {EMAIL_UPDATES && (
                  <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
                    <label className="label" htmlFor="ad-notify">Email me updates (optional)</label>
                    <input
                      id="ad-notify"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      className="field"
                      placeholder="you@example.com"
                      value={form.notifyEmail}
                      maxLength={254}
                      onChange={(e) => set('notifyEmail', e.target.value)}
                      aria-invalid={!!errors.notify_email}
                      aria-describedby="ad-notify-help"
                    />
                    {errors.notify_email && <p className="mt-1 text-xs text-rose-300">{errors.notify_email}</p>}
                    <p id="ad-notify-help" className="mt-1 text-xs text-white/40">
                      Private — never shown on the billboard. We email you your tracking link and when your payment is checked and your ad goes live. Only about this ad.
                    </p>
                  </div>
                )}

                {submitError && (
                  <p className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200" role="alert">
                    {submitError}
                  </p>
                )}

                {step === 'uploading' ? (
                  <div className="space-y-2" aria-live="polite">
                    <div className="flex justify-between text-xs font-bold text-white/70">
                      <span>Uploading securely…</span>
                      <span className="tabular-nums">{Math.round(progress * 100)}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-ember-300 to-ember-500 transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
                    </div>
                    <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => abort.current?.abort()}>
                      Cancel upload
                    </button>
                  </div>
                ) : (
                  <div className="sticky bottom-0 -mx-4 border-t border-white/8 bg-ink-900/90 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 sm:py-4 lg:-bottom-5 lg:-mb-5">
                    <HumanCheck ref={turnstileRef} onToken={setHumanToken} />
                    <button type="submit" className="btn-primary w-full !py-3.5">
                      {free ? 'Publish free' : `Continue to payment · ৳${settings.price_bdt}`}
                    </button>
                    {needsLogin && <p className="mt-2 text-center text-xs text-white/55">You sign in with Google when you publish.</p>}
                    <p className="mt-2 hidden text-center text-[0.7rem] text-white/40 sm:block">
                      {free
                        ? 'Free right now. Ads with words that need checking wait for our team first.'
                        : 'Your ad is reviewed before it goes live. Pending ads never replace the live billboard.'}
                    </p>
                  </div>
                )}
              </form>
            )}

            {step === 'resuming' && <p className="text-sm text-white/60">Loading your submission…</p>}

            {step === 'payment' && submission && (
              <div className="space-y-4">
                <div>
                  <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-ember-300">Step 2</p>
                  <h3 className="mt-1 text-xl font-extrabold text-white">Pay with bKash</h3>
                  <p className="mt-1 text-sm text-white/55">Your design is uploaded and saved. Complete the payment to send it for review.</p>
                </div>
                <PaymentStep adId={submission.id} token={submission.token} info={submission.info} onPaid={() => setStep('submitted')} />
                <ShareTracking id={submission.id} token={submission.token} reference={submission.info.reference_code} />
              </div>
            )}

            {step === 'live' && submission && (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-400/15 text-3xl" aria-hidden>🎉</div>
                <h3 className="text-2xl font-extrabold text-white">Your ad is live!</h3>
                <p className="mx-auto max-w-sm text-sm text-white/60">
                  {rotation
                    ? `It joined the ads on the billboard and gets one of the next turns. It keeps coming back for ${settings.rotation_hours} hours.`
                    : 'It is on the billboard for every visitor right now, and the Last Updated timer has restarted at 00. It stays up until someone else takes the spot.'}
                </p>
                <NextTurn line={line} adId={submission.id} />
                <p className="font-mono text-ember-300">Reference {submission.info.reference_code}</p>
                <ShareTracking id={submission.id} token={submission.token} reference={submission.info.reference_code} />
                <button className="btn-primary" onClick={onClose}>See it on the billboard</button>
              </div>
            )}

            {step === 'submitted' && submission && (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  <CheckIcon width={26} height={26} />
                </div>
                <h3 className="text-2xl font-extrabold text-white">{submission.info.free ? 'Waiting for review' : 'Submitted for verification'}</h3>
                <p className="mx-auto max-w-sm text-sm text-white/60">
                  {submission.info.free
                    ? 'Our team checks your ad soon. Once approved, ' + afterApproval
                    : 'We are verifying your bKash payment and reviewing the content. Once approved, ' + afterApproval}
                </p>
                <p className="font-mono text-ember-300">Reference {submission.info.reference_code}</p>
                <ShareTracking id={submission.id} token={submission.token} reference={submission.info.reference_code} />
                <button className="btn-primary" onClick={onClose}>Back to the city</button>
              </div>
            )}
          </section>
        </div>
      </div>
      {signIn && settings.google_client_id && (
        <SignInDialog
          clientId={settings.google_client_id}
          reason="Your ad stays as it is. It goes out as soon as you are signed in."
          onClose={() => setSignIn(false)}
          onDone={() => {
            setSignIn(false)
            void submit()
          }}
        />
      )}
      {reviewNotice && <ReviewNotice review={reviewNotice} paid={!submission?.info.free} onClose={() => setReviewNotice(null)} />}
    </div>
  )
}
