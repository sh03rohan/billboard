import { useEffect, useState } from 'react'
import { getSupabase } from '../lib/supabase'

const clean = (v: string) => v.replace(/\D/g, '').slice(0, 6)

function CodeForm({ button, onCode }: { button: string; onCode: (code: string) => Promise<string | null> }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        const problem = await onCode(code).catch((x: Error) => x.message)
        setBusy(false)
        if (!problem) return
        setCode('')
        setError(problem)
      }}
    >
      <div>
        <label className="label" htmlFor="otp">6-digit code from your authenticator app</label>
        <input id="otp" className="field font-mono tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(clean(e.target.value))} required />
      </div>
      {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
      <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : button}</button>
    </form>
  )
}

const verify = (factorId: string) => async (code: string) => {
  const { error } = await getSupabase()!.auth.mfa.challengeAndVerify({ factorId, code })
  return error ? (/invalid/i.test(error.message) ? 'That code is not right. Wait for the next one and try again.' : error.message) : null
}

/** After the password: the code. The new session arrives through onAuthStateChange. */
export function CodeStep({ factorId }: { factorId: string }) {
  return (
    <>
      <h2 className="mb-3 text-lg font-bold">Two-step sign-in</h2>
      <CodeForm button="Continue" onCode={verify(factorId)} />
      <button type="button" className="btn-ghost mt-3 w-full" onClick={() => void getSupabase()!.auth.signOut({ scope: 'local' })}>Sign out</button>
    </>
  )
}

/** Settings: connect an authenticator app to this admin account. */
export function TwoStepSettings() {
  const mfa = getSupabase()!.auth.mfa
  const [on, setOn] = useState<boolean | null>(null)
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void mfa.listFactors().then(({ data }) => data && setOn(data.totp.length > 0))
  }, [mfa])

  const start = async () => {
    setError(null)
    // set-ups that were never finished
    const { data: old } = await mfa.listFactors()
    for (const f of old?.all ?? []) if (f.status === 'unverified') await mfa.unenroll({ factorId: f.id })
    const { data, error } = await mfa.enroll({ factorType: 'totp', issuer: 'KisuMisu', friendlyName: 'KisuMisu admin' })
    if (error) setError(error.message)
    else setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
  }

  return (
    <section className="glass mb-5 max-w-2xl rounded-2xl p-5">
      <h2 className="text-lg font-bold">Two-step sign-in</h2>
      <p className="mt-1 text-sm text-white/60">
        {on
          ? 'On. Signing in here needs your password and a code from your phone.'
          : 'With this on, somebody who gets hold of your password still cannot get in: a code from your phone is needed too.'}
      </p>
      {error && <p className="mt-2 text-sm text-rose-300" role="alert">{error}</p>}
      {on === false && !setup && <button type="button" className="btn-primary mt-4" onClick={() => void start()}>Set up two-step sign-in</button>}
      {setup && (
        <div className="mt-4 grid gap-5 sm:grid-cols-[180px_1fr]">
          <img src={setup.qr} alt="QR code for your authenticator app" className="h-44 w-44 rounded-xl bg-white p-2" />
          <div className="space-y-3">
            <p className="text-sm text-white/70">Scan this with Google Authenticator on your phone, then type the code it shows.</p>
            <p className="text-xs text-white/50">
              No camera? Enter this key in the app: <code className="break-all text-white/80">{setup.secret}</code>. Keep a copy of it somewhere safe: it brings the codes back on a new phone. Never send it to anyone.
            </p>
            <CodeForm
              button="Turn on"
              onCode={async (code) => {
                const problem = await verify(setup.id)(code)
                if (!problem) {
                  setSetup(null)
                  setOn(true)
                }
                return problem
              }}
            />
          </div>
        </div>
      )}
    </section>
  )
}
