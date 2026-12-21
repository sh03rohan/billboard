import { useEffect, useState } from 'react'

/** Shown after bKash redirects the payer back to the site. */
export function PaymentReturnBanner({ onTrack }: { onTrack: () => void }) {
  const [result, setResult] = useState<string | null>(null)
  useEffect(() => {
    const url = new URL(window.location.href)
    const r = url.searchParams.get('payment')
    if (!r) return
    setResult(r)
    url.searchParams.delete('payment')
    url.searchParams.delete('ad')
    window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash)
  }, [])
  if (!result) return null
  const ok = result === 'success'
  return (
    <div className="fixed left-1/2 top-20 z-40 w-[min(92vw,30rem)] -translate-x-1/2 animate-rise">
      <div className={`glass rounded-2xl p-4 ${ok ? 'border-emerald-400/30' : 'border-rose-400/30'}`} role="status">
        <p className="font-bold text-white">
          {ok ? 'Payment verified with bKash' : result === 'cancelled' ? 'Payment cancelled' : 'Payment was not completed'}
        </p>
        <p className="mt-1 text-sm text-white/65">
          {ok
            ? 'Your advertisement is now waiting for moderation. It goes live for everyone as soon as it is approved.'
            : 'No money was taken unless bKash confirmed the payment. You can try again from My submissions.'}
        </p>
        <div className="mt-3 flex gap-2">
          <button className="btn-primary !py-2" onClick={() => { setResult(null); onTrack() }}>Track submission</button>
          <button className="btn-ghost !py-2" onClick={() => setResult(null)}>Dismiss</button>
        </div>
      </div>
    </div>
  )
}
