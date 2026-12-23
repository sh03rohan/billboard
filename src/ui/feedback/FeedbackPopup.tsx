import { useState, type ReactNode } from 'react'
import type { FeedbackSubject } from '../../hooks/useFeedbackPrompt'
import { FEEDBACK_MAX, NAME_MAX, RATINGS, sendFeedback, type Rating } from '../../lib/feedback'
import { closeDialog, ModalDialog } from './ModalDialog'

/** Optional feedback about publishing one ad. */
export default function FeedbackPopup({ subject, wallLink, onClose }: { subject: FeedbackSubject; wallLink: ReactNode; onClose: () => void }) {
  const [rating, setRating] = useState<Rating | null>(null)
  const [liked, setLiked] = useState('')
  const [improve, setImprove] = useState('')
  const [allowPublic, setAllowPublic] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [warned, setWarned] = useState(false)
  const [state, setState] = useState<'form' | 'sending' | 'sent'>('form')
  const shareable = liked.trim().length > 0

  const send = async () => {
    if (!rating) return setError('Please choose how your experience was.')
    setState('sending')
    setError(null)
    try {
      await sendFeedback(subject.id, subject.token, { rating, liked, improve, name, allowPublic: allowPublic && shareable })
      setState('sent')
    } catch (e) {
      setError((e as Error).message)
      setState('form')
    }
  }

  // Esc must not throw away something the person already wrote
  const keepOpen = () => {
    if (state === 'sent' || warned || !(liked.trim() || improve.trim())) return false
    setError(null)
    setWarned(true)
    return true
  }

  return (
    <ModalDialog
      labelledBy="feedback-title"
      onCancel={keepOpen}
      onClose={onClose}
      className="mx-auto mb-0 mt-auto max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 animate-rise sm:my-auto sm:rounded-3xl sm:p-7"
    >
      {state === 'sent' ? (
        <div className="py-4 text-center" role="status">
          <p className="text-4xl" aria-hidden="true">💛</p>
          <h1 id="feedback-title" className="mt-3 text-xl font-extrabold text-white">Thank you!</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-white/65">
            {allowPublic && shareable
              ? 'Your message may appear on the Message Wall after our team has had a look.'
              : 'We read every message. Your feedback stays private.'}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button type="button" autoFocus className="btn-primary" onClick={closeDialog}>Done</button>
            {wallLink}
          </div>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <div>
            <h1 id="feedback-title" className="text-xl font-extrabold text-white sm:text-2xl">
              {subject.live ? 'Your moment is live! 🎉' : 'Your moment was live! 🎉'}
            </h1>
            <p className="mt-1 text-sm text-white/65">Help us make KisuMisu better!</p>
          </div>

          <fieldset disabled={state === 'sending'}>
            <legend className="mb-2 text-sm font-bold text-white">How was your experience?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {RATINGS.map((r, i) => (
                <label
                  key={r.value}
                  className={`flex cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2.5 text-sm font-bold leading-tight transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ember-400 sm:flex-col sm:justify-start sm:gap-1.5 sm:py-3 sm:text-center sm:text-xs ${
                    rating === r.value ? 'border-ember-400 bg-ember-400/20 text-white' : 'border-white/10 bg-white/[0.03] text-white/75 hover:border-white/25'
                  }`}
                >
                  <input
                    type="radio"
                    name="rating"
                    value={r.value}
                    required
                    autoFocus={i === 0}
                    checked={rating === r.value}
                    onChange={() => {
                      setRating(r.value)
                      setError(null)
                    }}
                    className="sr-only"
                  />
                  <span className="text-xl sm:text-2xl" aria-hidden="true">{r.emoji}</span>
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>

          <TextArea id="fb-liked" label="What did you like about KisuMisu?" value={liked} onChange={setLiked} disabled={state === 'sending'} />
          <TextArea id="fb-improve" label="What can we improve?" value={improve} onChange={setImprove} disabled={state === 'sending'} />

          {shareable && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" checked={allowPublic} onChange={(e) => setAllowPublic(e.target.checked)} disabled={state === 'sending'} aria-describedby="fb-public-help" className="mt-0.5 h-4 w-4 shrink-0 accent-[#ff9a2e]" />
                <span className="font-bold text-white">You may show this on the public Message Wall</span>
              </label>
              <p id="fb-public-help" className="mt-1 pl-7 text-xs text-white/55">
                Only your rating and what you liked, after our team approves it. Suggestions always stay private.
              </p>
              {allowPublic && (
                <div className="mt-3 pl-7">
                  <label htmlFor="fb-name" className="mb-1.5 block text-xs font-bold text-white/70">Name to show (optional)</label>
                  <input id="fb-name" name="name" autoComplete="nickname" maxLength={NAME_MAX} placeholder="Anonymous" className="field !py-2" value={name} onChange={(e) => setName(e.target.value)} disabled={state === 'sending'} />
                </div>
              )}
            </div>
          )}

          <div className="sticky -bottom-5 -mx-5 -mb-5 border-t border-white/8 bg-ink-900/95 px-5 pb-5 pt-3 sm:-bottom-7 sm:-mx-7 sm:-mb-7 sm:px-7 sm:pb-6">
            <p role="alert" className="text-sm text-rose-300 empty:hidden">{error}</p>
            <p role="status" className="text-sm text-ember-300 empty:hidden">
              {warned && !error ? 'Your feedback is not sent yet. Send it, or choose Skip to discard it.' : ''}
            </p>
            <div className="mt-1 flex gap-2">
              <button type="submit" className="btn-primary flex-1" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send feedback'}</button>
              <button type="button" className="btn-ghost px-6" onClick={closeDialog} disabled={state === 'sending'}>Skip</button>
            </div>
          </div>
        </form>
      )}
    </ModalDialog>
  )
}

function TextArea({ id, label, value, onChange, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-bold text-white">
          {label} <span className="font-normal text-white/45">(optional)</span>
        </label>
        {value.length > FEEDBACK_MAX - 100 && <span className="text-xs tabular-nums text-white/45">{value.length}/{FEEDBACK_MAX}</span>}
      </div>
      <textarea id={id} name={id} rows={2} maxLength={FEEDBACK_MAX} className="field" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
    </div>
  )
}
