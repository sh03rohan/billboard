import { forwardRef } from 'react'
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile'

export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ''

/**
 * Cloudflare Turnstile bot check. Usually invisible ("interaction-only"):
 * it only shows a checkbox when Cloudflare is unsure. Renders nothing when
 * VITE_TURNSTILE_SITE_KEY is not configured.
 */
export const HumanCheck = forwardRef<TurnstileInstance, { onToken: (t: string | null) => void }>(function HumanCheck({ onToken }, ref) {
  if (!TURNSTILE_SITE_KEY) return null
  return (
    <Turnstile
      ref={ref}
      siteKey={TURNSTILE_SITE_KEY}
      options={{ action: 'submit-ad', theme: 'dark', size: 'flexible', appearance: 'interaction-only', refreshExpired: 'auto' }}
      onSuccess={(t) => onToken(t)}
      onExpire={() => onToken(null)}
      onError={() => onToken(null)}
      className="mb-3"
    />
  )
})
