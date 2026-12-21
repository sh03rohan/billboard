// Cloudflare Turnstile server-side verification.
//
// Enforced only when TURNSTILE_SECRET_KEY is set, so the code can be deployed
// before the keys exist. Once set, a submission without a valid, unused token
// for this site and action is refused. If Cloudflare cannot be reached the
// check fails closed (the visitor is asked to try again).
import { HttpError } from './http.ts'

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_ACTION = 'submit-ad'

export function turnstileEnabled(): boolean {
  return !!Deno.env.get('TURNSTILE_SECRET_KEY')
}

/** Hostnames a token may come from: SITE_URL's host plus TURNSTILE_HOSTNAMES. */
function allowedHostnames(): string[] {
  const list = (Deno.env.get('TURNSTILE_HOSTNAMES') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  try {
    const site = Deno.env.get('SITE_URL')
    if (site) list.push(new URL(site).hostname)
  } catch {
    /* ignore */
  }
  return list
}

export async function requireHuman(token: unknown, ip: string): Promise<void> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY')
  if (!secret) return
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) {
    throw new HttpError(403, 'Please complete the security check and try again.', { turnstile: 'missing' })
  }
  const form = new FormData()
  form.append('secret', secret)
  form.append('response', token)
  if (ip && ip !== 'unknown') form.append('remoteip', ip)

  let data: { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[] }
  try {
    const res = await fetch(VERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(10_000) })
    data = await res.json()
  } catch {
    throw new HttpError(503, 'The security check could not be verified right now. Please try again in a moment.')
  }
  const hosts = allowedHostnames()
  // Cloudflare's test keys report "example.com"; real keys report the site's hostname.
  const testHost = data.hostname === 'example.com' && secret.startsWith('1x0000000000000000000000000000000')
  const hostOk = !hosts.length || hosts.includes(data.hostname ?? '') || testHost
  const actionOk = !data.action || data.action === TURNSTILE_ACTION
  if (!data.success || !hostOk || !actionOk) {
    console.warn('turnstile rejected', { codes: data['error-codes'], hostname: data.hostname, action: data.action })
    throw new HttpError(403, 'The security check failed. Please try again.', { turnstile: (data['error-codes'] ?? ['rejected']).join(',') })
  }
}
