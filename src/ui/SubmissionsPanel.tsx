import { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { ApiError, fetchSubmissionStatus, forgetSubmission, loadStoredSubmissions, type StoredSubmission } from '../lib/api'
import type { SubmissionStatus } from '../lib/types'
import { CloseIcon } from './icons'
import { NextTurn, useLine } from './NextTurn'
import { statusLabel } from './statusLabels'
import { ShareTracking } from './track/ShareTracking'


export default function SubmissionsPanel({ onClose, onResume }: { onClose: () => void; onResume: (id: string) => void }) {
  const [items, setItems] = useState<StoredSubmission[]>(loadStoredSubmissions)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const line = useLine(items.length > 0)
  const [status, setStatus] = useState<Record<string, SubmissionStatus | { error: string }>>({})

  useEffect(() => {
    items.forEach((s) => {
      fetchSubmissionStatus(s.id, s.token)
        .then((r) => setStatus((m) => ({ ...m, [s.id]: r })))
        .catch((e) => setStatus((m) => ({ ...m, [s.id]: { error: e instanceof ApiError ? e.message : 'Unavailable' } })))
    })
  }, [items])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink-950/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="subs-title" onClick={onClose} ref={dialogRef} tabIndex={-1}>
      <div className="glass h-full w-full max-w-md overflow-y-auto p-5 animate-rise sm:m-4 sm:h-auto sm:max-h-[calc(100%-2rem)] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 id="subs-title" className="font-display text-2xl tracking-wide">My submissions</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        <p className="mb-4 text-xs text-white/45">Saved on this device only. Keep this browser to track or finish your submissions.</p>
        {items.length === 0 && <p className="text-sm text-white/60">No submissions yet.</p>}
        <ul className="space-y-3">
          {items.map((s) => {
            const st = status[s.id]
            const ok = st && !('error' in st) ? st : null
            const label = ok ? statusLabel(ok) : null
            return (
              <li key={s.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-white">{s.title}</p>
                    <p className="font-mono text-xs text-white/45">
                      {s.reference} · {new Date(s.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  {label ? (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.68rem] font-extrabold uppercase tracking-wider ${label.tone}`}>{label.text}</span>
                  ) : (
                    <span className="text-xs text-white/40">{st && 'error' in st ? st.error : 'Checking…'}</span>
                  )}
                </div>
                <NextTurn line={line} adId={s.id} className="mt-2" />
                {ok?.paused && <p className="mt-2 text-xs text-white/55">Ads are not taking turns right now. Yours keeps its remaining time.</p>}
                {ok?.payment && (
                  <p className="mt-2 text-xs text-white/55">
                    Payment {ok.payment.status}
                    {ok.payment.transaction_id ? ` · TrxID ${ok.payment.transaction_id}` : ''}
                  </p>
                )}
                {ok?.moderation_note && <p className="mt-2 text-xs text-rose-200/80">Note: {ok.moderation_note}</p>}
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-bold text-white/60 hover:text-white">Tracking link for other devices</summary>
                  <div className="mt-2">
                    <ShareTracking id={s.id} token={s.token} reference={s.reference} status={ok} compact />
                  </div>
                </details>
                <div className="mt-3 flex gap-2">
                  {ok?.status === 'pending_payment' && (
                    <button className="btn-primary !py-1.5 text-xs" onClick={() => onResume(s.id)}>
                      {ok.payment?.status === 'rejected' || ok.payment?.status === 'failed' ? 'Retry payment' : 'Pay now'}
                    </button>
                  )}
                  <button
                    className="btn-ghost !py-1.5 text-xs"
                    onClick={() => {
                      forgetSubmission(s.id)
                      setItems(loadStoredSubmissions())
                    }}
                  >
                    Forget
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
