import { useEffect, useMemo, useRef, useState } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { ApiError, fetchSubmissionStatus, forgetSubmission, loadStoredSubmissions, type StoredSubmission } from '../lib/api'
import { claimStored, fetchMySubmissions, signOut, useAccount } from '../lib/account'
import type { SubmissionStatus } from '../lib/types'
import { SignInDialog } from './account/SignInDialog'
import { CloseIcon } from './icons'
import { NextTurn, useLine } from './NextTurn'
import { statusLabel } from './statusLabels'
import { ShareTracking } from './track/ShareTracking'


/** token is null for ads of the account that were sent from another device */
type Item = Omit<StoredSubmission, 'token'> & { token: string | null }

export default function SubmissionsPanel({ googleClientId, onClose, onResume }: { googleClientId: string | null; onClose: () => void; onResume: (id: string) => void }) {
  const [local, setLocal] = useState<StoredSubmission[]>(loadStoredSubmissions)
  const account = useAccount()
  const accountId = account?.id
  const [mine, setMine] = useState<{ of: string; list: SubmissionStatus[] } | null>(null)
  const [accountError, setAccountError] = useState(false)
  const [signIn, setSignIn] = useState(false)
  useEffect(() => {
    if (!accountId) return
    let gone = false
    // ads sent from here without signing in belong to this account as well
    claimStored()
      .catch(() => {})
      .then(fetchMySubmissions)
      .then((list) => !gone && (setMine({ of: accountId, list }), setAccountError(false)), () => !gone && setAccountError(true))
    return () => {
      gone = true
    }
  }, [accountId])
  const items = useMemo<Item[]>(() => {
    const here = new Set(local.map((s) => s.id))
    const elsewhere = mine && mine.of === accountId ? mine.list.filter((s) => !here.has(s.id)) : []
    return [...local, ...elsewhere.map((s) => ({ id: s.id, token: null, reference: s.reference_code, title: s.title, created_at: s.created_at }))].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  }, [local, mine, accountId])
  const linked = useMemo(() => new Map((mine && mine.of === accountId ? mine.list : []).map((s) => [s.id, s])), [mine, accountId])
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const line = useLine(items.length > 0)
  const [status, setStatus] = useState<Record<string, SubmissionStatus | { error: string }>>({})

  useEffect(() => {
    local.forEach((s) => {
      fetchSubmissionStatus(s.id, s.token)
        .then((r) => setStatus((m) => ({ ...m, [s.id]: r })))
        .catch((e) => setStatus((m) => ({ ...m, [s.id]: { error: e instanceof ApiError ? e.message : 'Unavailable' } })))
    })
  }, [local])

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
        {account ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs text-white/60">
            <span className="min-w-0 truncate">Signed in as <b className="text-white/85">{account.email}</b></span>
            <button
              className="btn-ghost shrink-0 !py-1.5 text-xs"
              onClick={() => void signOut().then(() => { setMine(null); setLocal(loadStoredSubmissions()) })}
            >
              Sign out
            </button>
          </div>
        ) : (
          <p className="mb-4 text-xs text-white/45">Saved on this device only. Keep this browser to track or finish your submissions.</p>
        )}
        {accountError && account && <p role="alert" className="mb-3 text-xs text-rose-200">Your ads from other devices could not be loaded. Please try again.</p>}
        {googleClientId && account === null && (
          <button type="button" className="btn-ghost mb-4 w-full !py-2 text-xs" onClick={() => setSignIn(true)}>Sign in to see your ads from every device</button>
        )}
        {signIn && googleClientId && <SignInDialog clientId={googleClientId} reason="Your ads then show up on every device you sign in on." onClose={() => setSignIn(false)} onDone={() => setSignIn(false)} />}
        {items.length === 0 && <p className="text-sm text-white/60">No submissions yet.</p>}
        <ul className="space-y-3">
          {items.map((s) => {
            const st = status[s.id] ?? linked.get(s.id)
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
                {s.token ? (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-bold text-white/60 hover:text-white">Tracking link for other devices</summary>
                    <div className="mt-2">
                      <ShareTracking id={s.id} token={s.token} reference={s.reference} status={ok} compact />
                    </div>
                  </details>
                ) : (
                  <p className="mt-2 text-xs text-white/45">Sent from another device.{ok?.status === 'pending_payment' && ' Open KisuMisu there to pay.'}</p>
                )}
                <div className="mt-3 flex gap-2">
                  {s.token && ok?.status === 'pending_payment' && (
                    <button className="btn-primary !py-1.5 text-xs" onClick={() => onResume(s.id)}>
                      {ok.payment?.status === 'rejected' || ok.payment?.status === 'failed' ? 'Retry payment' : 'Pay now'}
                    </button>
                  )}
                  {/* an account's ads always stay in its list */}
                  {s.token && !linked.has(s.id) && (
                    <button
                      className="btn-ghost !py-1.5 text-xs"
                      onClick={() => {
                        forgetSubmission(s.id)
                        setLocal(loadStoredSubmissions())
                      }}
                    >
                      Forget
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
