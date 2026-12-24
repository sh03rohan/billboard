import { useEffect, useRef, useState } from 'react'
import { signInWithGoogleToken } from '../../lib/account'
import { ApiError } from '../../lib/api'
import { closeDialog, ModalDialog } from '../feedback/ModalDialog'
import { CloseIcon } from '../icons'
import { insideApp, loadGoogle, makeNonce } from './google'
import { OpenInBrowser } from './OpenInBrowser'

/** Google sign-in in a popup: the page, and the ad being made, stay as they are. */
export function SignInDialog({ clientId, reason, onDone, onClose }: { clientId: string; reason: string; onDone: () => void; onClose: () => void }) {
  const slot = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'working'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [blocked] = useState(insideApp)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])

  useEffect(() => {
    if (blocked) return
    let gone = false
    void (async () => {
      try {
        const [google, nonce] = await Promise.all([loadGoogle(), makeNonce()])
        const el = slot.current
        if (gone || !el) return
        google.initialize({
          client_id: clientId,
          nonce: nonce.hashed,
          use_fedcm_for_button: true,
          callback: ({ credential }) => {
            if (gone) return
            setState('working')
            setError(null)
            signInWithGoogleToken(credential, nonce.raw).then(
              () => !gone && done.current(),
              (e) => {
                if (gone) return
                setError(e instanceof ApiError ? e.message : 'Google sign-in did not work. Please try again.')
                setState('loading')
                setAttempt((n) => n + 1) // a nonce is good for one try
              },
            )
          },
        })
        el.replaceChildren()
        google.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(320, el.clientWidth) })
        setState('ready')
      } catch {
        if (!gone) setError('Google could not be reached. Check your connection, and any ad blocker, then try again.')
      }
    })()
    return () => {
      gone = true
    }
  }, [clientId, blocked, attempt])

  return (
    <ModalDialog labelledBy="signin-title" className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl p-5 sm:p-6" onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="signin-title" className="text-xl font-extrabold text-white">Sign in to continue</h2>
        <button type="button" onClick={closeDialog} aria-label="Close" className="-mr-2 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white">
          <CloseIcon />
        </button>
      </div>
      <p className="mt-1 text-sm text-white/65">{reason}</p>
      <div className="mt-5">
        {blocked ? (
          <OpenInBrowser />
        ) : (
          <>
            <div ref={slot} className={`flex min-h-11 justify-center ${state === 'working' ? 'invisible' : ''}`} />
            <p role="status" className="mt-2 text-center text-xs text-white/55">{state === 'working' ? 'Signing you in…' : state === 'loading' && !error ? 'Loading Google…' : ''}</p>
            {error && (
              <div role="alert" className="mt-2 text-center text-sm text-rose-200">
                {error}
                {state === 'loading' && <button type="button" className="ml-2 underline" onClick={() => { setError(null); setAttempt((n) => n + 1) }}>Try again</button>}
              </div>
            )}
          </>
        )}
      </div>
      <p className="mt-4 text-xs text-white/50">
        We keep your name, email and Google picture link only to know which ads are yours. They are never shown on the billboard, and we cannot see your password.{' '}
        <a href="/privacy" target="_blank" className="underline hover:text-white">Privacy policy</a>
      </p>
    </ModalDialog>
  )
}
