import { useState } from 'react'
import { ApiError, startBkashCheckout, submitManualPayment, type PaymentInstructions } from '../../lib/api'
import { CopyIcon } from '../icons'

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-white/55 hover:bg-white/10 hover:text-white"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }}
      aria-label={`Copy ${text}`}
    >
      <CopyIcon width={12} height={12} /> {done ? 'Copied' : 'Copy'}
    </button>
  )
}

export function PaymentStep({
  adId,
  token,
  info,
  onPaid,
}: {
  adId: string
  token: string
  info: PaymentInstructions
  onPaid: () => void
}) {
  const [trx, setTrx] = useState('')
  const [sender, setSender] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const p = info.payment!

  const trxClean = trx.replace(/\s/g, '').toUpperCase()
  const senderClean = sender.replace(/[^0-9]/g, '').replace(/^880/, '')
  const trxValid = /^[A-Z0-9]{8,12}$/.test(trxClean)
  const senderValid = /^01[3-9][0-9]{8}$/.test(senderClean)

  if (p.mode === 'bkash_api') {
    return (
      <div className="space-y-4">
        <Amount reference={info.reference_code} />
        <p className="text-sm text-white/70">
          You will be taken to bKash's secure checkout to pay <b className="text-white">৳20</b>. After bKash confirms the payment, your
          advertisement goes to moderation and then live.
        </p>
        {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
        <button
          className="btn-primary w-full !bg-none !bg-[#e2136e] !text-white"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              window.location.href = await startBkashCheckout(adId, token)
            } catch (e) {
              setError(e instanceof ApiError ? e.message : 'Could not start the bKash payment.')
              setBusy(false)
            }
          }}
        >
          {busy ? 'Opening bKash…' : 'Pay ৳20 with bKash'}
        </button>
      </div>
    )
  }

  if (!p.bkash_number) {
    return (
      <div className="space-y-3">
        <Amount reference={info.reference_code} />
        <p className="rounded-xl border border-ember-400/30 bg-ember-400/10 p-3 text-sm text-ember-300">
          Payments are not configured on this billboard yet. Your submission has been saved — return later via “My submissions”
          to pay.
        </p>
      </div>
    )
  }

  const kind = p.bkash_account_type === 'merchant' ? 'Payment' : 'Send Money'
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!trxValid || !senderValid) return
        setBusy(true)
        setError(null)
        try {
          await submitManualPayment(adId, token, trxClean, senderClean)
          onPaid()
        } catch (err) {
          setError(err instanceof ApiError ? err.message : 'Could not submit the payment.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <Amount reference={info.reference_code} />
      <ol className="space-y-2.5 text-sm text-white/75">
        <li className="flex gap-3">
          <Step n={1} />
          <span>
            Open your bKash app and choose <b className="text-white">{kind}</b>.
          </span>
        </li>
        <li className="flex gap-3">
          <Step n={2} />
          <span>
            Send <b className="text-white">৳20</b> to <b className="font-mono text-ember-300">{p.bkash_number}</b> <Copy text={p.bkash_number} />
          </span>
        </li>
        <li className="flex gap-3">
          <Step n={3} />
          <span>
            Use reference <b className="font-mono text-ember-300">{info.reference_code}</b> <Copy text={info.reference_code} />
          </span>
        </li>
        <li className="flex gap-3">
          <Step n={4} />
          <span>Enter the Transaction ID (TrxID) from the bKash confirmation below.</span>
        </li>
      </ol>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="trx">
            Transaction ID
          </label>
          <input
            id="trx"
            className="field font-mono uppercase tracking-wider"
            placeholder="e.g. 9BC4D7E2FA"
            value={trx}
            onChange={(e) => setTrx(e.target.value)}
            maxLength={14}
            autoComplete="off"
            aria-invalid={trx.length > 0 && !trxValid}
          />
        </div>
        <div>
          <label className="label" htmlFor="sender">
            Your bKash number
          </label>
          <input
            id="sender"
            className="field font-mono"
            placeholder="01XXXXXXXXX"
            inputMode="tel"
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            maxLength={16}
            aria-invalid={sender.length > 0 && !senderValid}
          />
        </div>
      </div>
      {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
      <button className="btn-primary w-full" disabled={busy || !trxValid || !senderValid}>
        {busy ? 'Submitting…' : 'Submit payment for verification'}
      </button>
      <p className="text-xs leading-relaxed text-white/45">
        An administrator checks every Transaction ID against the bKash account before anything is published. A TrxID can only be
        used once. Your ad goes live only after the payment is verified and the content is approved.
      </p>
    </form>
  )
}

function Step({ n }: { n: number }) {
  return <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ember-400/20 text-[0.7rem] font-bold text-ember-300">{n}</span>
}

function Amount({ reference }: { reference: string }) {
  return (
    <div className="flex items-end justify-between rounded-2xl border border-white/10 bg-gradient-to-br from-[#e2136e]/20 to-transparent p-4">
      <div>
        <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-white/55">Amount due</p>
        <p className="font-display text-4xl tracking-wide text-white">৳20</p>
      </div>
      <div className="text-right">
        <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-white/55">Reference</p>
        <p className="font-mono text-lg font-bold text-ember-300">{reference}</p>
      </div>
    </div>
  )
}
