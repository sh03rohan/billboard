/**
 * Private tracking links: /track/<submission id>#<submission token>
 *
 * The token sits in the URL fragment (#…), which browsers never send to any
 * server, so it does not end up in Vercel or proxy logs or in Referer headers.
 * Anyone holding the link can see the submission's status and pay for it, so
 * it is shown to the submitter only.
 */
export function trackingUrl(id: string, token: string): string {
  return `${window.location.origin}/track/${encodeURIComponent(id)}#${token}`
}

export function readTrackingToken(hash: string = window.location.hash): string | null {
  const t = hash.replace(/^#/, '')
  return /^[A-Za-z0-9_-]{20,200}$/.test(t) ? t : null
}

export function whatsappShareUrl(link: string, reference: string): string {
  const text = `My VICEBOARD ad (${reference}) — track it here: ${link}`
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}
