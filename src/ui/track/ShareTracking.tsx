import { useState } from 'react'
import { trackingUrl, whatsappShareUrl } from '../../lib/tracking'
import { CopyIcon, ExternalIcon } from '../icons'

/** Copy / share the private tracking link of a submission. */
export function ShareTracking({ id, token, reference, compact = false }: { id: string; token: string; reference: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false)
  const link = trackingUrl(id, token)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      // clipboard blocked: select the text so the user can copy it manually
      const el = document.getElementById(`track-${id}`) as HTMLInputElement | null
      el?.select()
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  return (
    <div className={compact ? '' : 'rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-left'}>
      {!compact && (
        <p className="mb-2 text-xs text-white/60">
          <b className="text-white">Save your private tracking link.</b> It shows the status on any phone or computer and lets you pay
          later. Anyone with the link can see this submission, so keep it to yourself.
        </p>
      )}
      <input
        id={`track-${id}`}
        readOnly
        value={link}
        aria-label="Private tracking link"
        className="field !py-1.5 font-mono text-[0.7rem] text-white/70"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={copy}>
          <CopyIcon width={13} height={13} /> {copied ? 'Copied' : 'Copy link'}
        </button>
        <a className="btn-ghost !px-3 !py-1.5 text-xs" href={whatsappShareUrl(link, reference)} target="_blank" rel="noopener noreferrer">
          <ExternalIcon width={13} height={13} /> Send to my WhatsApp
        </a>
        {typeof navigator !== 'undefined' && 'share' in navigator && (
          <button
            type="button"
            className="btn-ghost !px-3 !py-1.5 text-xs"
            onClick={() => navigator.share({ title: `VICEBOARD ad ${reference}`, url: link }).catch(() => {})}
          >
            Share…
          </button>
        )}
      </div>
    </div>
  )
}
