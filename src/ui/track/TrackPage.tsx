import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ApiError, fetchSubmissionStatus, finalizeSubmission, loadStoredSubmissions, storeSubmission, type PaymentInstructions } from '../../lib/api'
import { BACKEND_CONFIGURED } from '../../lib/env'
import { readTrackingToken } from '../../lib/tracking'
import type { SubmissionStatus } from '../../lib/types'
import { PaymentStep } from '../editor/PaymentStep'
import { STATUS_LABELS } from '../statusLabels'
import { CATEGORY_LABELS, FIELD_LABELS, type ScreenCategory } from '../../../supabase/functions/_shared/contentRules.ts'
import { ShareTracking } from './ShareTracking'

const SharePanel = lazy(() => import('../share/SharePanel'))

const EXPLAIN: Record<string, string> = {
  awaiting_media: 'The upload was not finished. Please create the ad again from the billboard.',
  pending_payment: 'Your ad is saved. Pay ৳20 with bKash to send it for review.',
  pending_review: 'Payment received. Your ad is being checked and goes live as soon as it is approved.',
  published: 'Your ad is live on the billboard right now.',
  superseded: 'Your ad was live and has since been replaced by a newer one.',
  rejected: 'Your ad was not approved.',
  removed: 'Your ad was taken down by a moderator.',
}

/** Private status page: /track/<id>#<token> */
export default function TrackPage() {
  const { id = '' } = useParams()
  // follow the URL: editing or pasting a different #token re-reads it
  const { hash } = useLocation()
  const token = readTrackingToken(hash)
  const [status, setStatus] = useState<SubmissionStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [payment, setPayment] = useState<PaymentInstructions | null>(null)
  const [sharing, setSharing] = useState(false)
  const [saved, setSaved] = useState(() => loadStoredSubmissions().some((s) => s.id === id))

  useEffect(() => {
    document.title = 'Track your ad · KisuMisu'
  }, [])

  const load = async () => {
    if (!BACKEND_CONFIGURED) return setError('The billboard backend is not configured on this deployment.')
    if (!token) return setError('This tracking link is incomplete. Please use the full link you saved, including the part after #.')
    try {
      const s = await fetchSubmissionStatus(id, token)
      setStatus(s)
      setError(null)
      if (s.status === 'pending_payment') setPayment(await finalizeSubmission(id, token))
      else setPayment(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this submission.')
    }
  }

  useEffect(() => {
    setStatus(null)
    setPayment(null)
    setError(null)
    void load()
    const t = setInterval(() => void load(), 30_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token])

  const label = status ? STATUS_LABELS[status.status] : null
  return (
    <main className="min-h-full bg-[radial-gradient(ellipse_at_top,#3a1a2a_0%,#0b0610_60%)] px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-lg">
        <Link to="/" className="font-display text-3xl tracking-[0.06em] text-white">
          Kisu<span className="text-ember-400">Misu</span>
        </Link>
        <h1 className="mt-6 text-2xl font-extrabold text-white">Your advertisement</h1>

        {error && (
          <p className="mt-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-100" role="alert">
            {error}
          </p>
        )}
        {!status && !error && <p className="mt-4 text-sm text-white/50">Loading…</p>}

        {status && (
          <div className="glass mt-4 space-y-4 rounded-3xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-lg font-extrabold text-white">{status.title}</p>
                <p className="font-mono text-xs text-white/45">
                  {status.reference_code} · submitted {new Date(status.created_at).toLocaleString()}
                </p>
              </div>
              {label && <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.68rem] font-extrabold uppercase tracking-wider ${label.tone}`}>{label.text}</span>}
            </div>
            <p className="text-sm text-white/70">
              {status.status === 'pending_review' && status.free
                ? 'Your ad is waiting for a quick check by our team and goes live as soon as it is approved.'
                : EXPLAIN[status.status]}
            </p>
            {!!status.review_reasons?.length && (
              <div className="rounded-xl border border-amber-300/20 bg-amber-400/10 p-3 text-sm text-amber-100">
                <p className="font-bold">Why it needs a review</p>
                <ul className="mt-1 list-disc pl-5 text-xs text-amber-100/85">
                  {status.review_reasons.map((r, i) => (
                    <li key={i}>
                      {CATEGORY_LABELS[r.category as ScreenCategory]?.en ?? r.category} <span lang="bn">({CATEGORY_LABELS[r.category as ScreenCategory]?.bn})</span> · in {FIELD_LABELS[r.field] ?? r.field}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {status.moderation_note && <p className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-100">Reason: {status.moderation_note}</p>}
            {status.payment && (
              <p className="text-xs text-white/55">
                Payment {status.payment.status}
                {status.payment.transaction_id ? ` · TrxID ${status.payment.transaction_id}` : ''}
                {status.payment.status === 'rejected' ? ' — please pay again or send the correct Transaction ID.' : ''}
              </p>
            )}
            {status.status === 'published' && (
              <>
                <Link to="/" className="btn-primary w-full">See it on the billboard</Link>
                <button type="button" className="btn-ghost w-full" onClick={() => setSharing(true)}>Share it with everyone</button>
              </>
            )}
          </div>
        )}

        {status?.status === 'pending_payment' && payment && token && (
          <div className="glass mt-4 rounded-3xl p-5">
            <h2 className="mb-3 text-lg font-extrabold text-white">Pay with bKash</h2>
            <PaymentStep adId={id} token={token} info={payment} onPaid={() => void load()} />
          </div>
        )}

        {status && token && (
          <div className="mt-4 space-y-3">
            {!saved && (
              <button
                className="btn-ghost w-full"
                onClick={() => {
                  storeSubmission({ id, token, reference: status.reference_code, title: status.title, created_at: status.created_at })
                  setSaved(true)
                }}
              >
                Save to “My submissions” on this device
              </button>
            )}
            <ShareTracking id={id} token={token} reference={status.reference_code} title={status.title} status={status.status} />
          </div>
        )}

        <p className="mt-8 text-center text-xs text-white/40">
          <Link to="/" className="underline hover:text-white/70">Back to the billboard</Link>
        </p>
      </div>
      {sharing && status && (
        <Suspense fallback={null}>
          <SharePanel title={status.title} onClose={() => setSharing(false)} />
        </Suspense>
      )}
    </main>
  )
}
