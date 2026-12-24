import { useState } from 'react'
import { chromeLink } from './google'

/** Shown inside Facebook, Messenger, Instagram…, where Google sign-in is refused. */
export function OpenInBrowser() {
  const [copied, setCopied] = useState<boolean | null>(null)
  const chrome = chromeLink()
  return (
    <div className="space-y-3 rounded-2xl border border-amber-300/25 bg-amber-400/10 p-4 text-sm text-amber-50">
      <p>
        <b>Open KisuMisu in {chrome ? 'Chrome' : 'Safari or Chrome'} first.</b> You need to sign in with Google to publish, and Google does not allow that inside this app.
      </p>
      <p lang="bn" className="text-amber-50/80">পাবলিশ করতে Google দিয়ে লগইন লাগবে, কিন্তু এই অ্যাপের ভেতরে Google লগইন কাজ করে না। আগে ব্রাউজারে পেজটি খুলুন।</p>
      <div className="flex flex-wrap items-center gap-2">
        {chrome && <a className="btn-primary !py-2 text-xs" href={chrome}>Open in Chrome</a>}
        <button
          type="button"
          className="btn-ghost !py-2 text-xs"
          onClick={() => void navigator.clipboard.writeText(window.location.origin).then(() => setCopied(true), () => setCopied(false))}
        >
          Copy the link
        </button>
        <span role="status" className="text-xs">{copied ? 'Copied. Paste it in your browser.' : copied === false ? window.location.origin : ''}</span>
      </div>
    </div>
  )
}
