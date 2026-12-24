// notify — sends queued notification emails (table email_outbox) via Resend.
//
// Woken by the database right after an email is queued (pg_net) and every 10
// minutes by pg_cron for retries; header `x-cleanup-secret: <CLEANUP_SECRET>`.
// Not callable by visitors.
//
// Configuration (Edge Function secrets):
//   RESEND_API_KEY       required to send; without it nothing is sent and the
//                        queue simply waits (emails go out once it is set)
//   EMAIL_FROM           default "KisuMisu <onboarding@resend.dev>" (Resend's
//                        test sender, which only delivers to the Resend
//                        account's own address); use an address on a domain
//                        verified in Resend to reach real visitors
//   EMAIL_REPLY_TO       optional reply-to address
//   EMAIL_DAILY_LIMIT    default 95 (Resend free plan: 100 a day)
//   EMAIL_MONTHLY_LIMIT  default 2900 (Resend free plan: 3,000 a month)
//   SITE_URL             link to the billboard in the emails
import { handle, json, HttpError, requireEnv } from '../_shared/http.ts'
import { serviceClient } from '../_shared/supabase.ts'
import { renderEmail, type EmailKind } from '../_shared/emailTemplates.ts'

const RESEND_URL = Deno.env.get('RESEND_API_URL') ?? 'https://api.resend.com/emails'
const BATCH = 20

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

interface Claimed {
  id: number
  advertisement_id: string
  kind: EmailKind
  email: string
  payload: { tracking_url?: string; note?: string | null; transaction_id?: string | null; free?: boolean; rotation?: boolean }
  attempts: number
  reference_code: string
  title: string
}

type Outcome = { outcome: 'sent'; providerId: string } | { outcome: 'retry' | 'failed'; error: string } | { outcome: 'defer'; error: string; retryAt: Date }

async function send(e: Claimed, key: string): Promise<Outcome> {
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '')
  const msg = renderEmail({
    kind: e.kind,
    reference: e.reference_code,
    title: e.title,
    siteUrl: site || 'https://kisumisu.vercel.app',
    trackingUrl: e.payload?.tracking_url ?? null,
    note: e.payload?.note ?? null,
    transactionId: e.payload?.transaction_id ?? null,
    free: e.payload?.free === true,
    rotation: e.payload?.rotation === true,
  })
  const replyTo = Deno.env.get('EMAIL_REPLY_TO')
  let res: Response
  try {
    res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        // Resend de-duplicates requests with the same key, so a retry after a
        // lost response never sends the email twice
        'Idempotency-Key': `viceboard-email-${e.id}`,
      },
      body: JSON.stringify({
        from: Deno.env.get('EMAIL_FROM') ?? 'KisuMisu <onboarding@resend.dev>',
        to: [e.email],
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        tags: [{ name: 'kind', value: e.kind }],
      }),
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    return { outcome: 'retry', error: `network: ${(err as Error).message}` }
  }
  const body = await res.json().catch(() => ({}))
  if (res.ok && body?.id) return { outcome: 'sent', providerId: String(body.id) }
  const detail = `${res.status} ${body?.name ?? ''} ${body?.message ?? ''}`.trim()
  if (res.status === 429) {
    const quota = /quota/i.test(`${body?.name} ${body?.message}`)
    return { outcome: 'defer', error: detail, retryAt: new Date(Date.now() + (quota ? 3600_000 : 60_000)) }
  }
  if (res.status >= 500) return { outcome: 'retry', error: detail }
  // 4xx: bad address, unverified sender domain, test-mode restriction, … — needs a person
  return { outcome: 'failed', error: detail }
}

Deno.serve(
  handle(async (req) => {
    const secret = requireEnv('CLEANUP_SECRET')
    if (!timingSafeEqual(req.headers.get('x-cleanup-secret') ?? '', secret)) throw new HttpError(401, 'Unauthorized.')

    const key = Deno.env.get('RESEND_API_KEY')
    if (!key) return json(req, { sent: 0, skipped: 'RESEND_API_KEY is not set; emails stay queued' })

    const db = serviceClient()
    const daily = Number(Deno.env.get('EMAIL_DAILY_LIMIT') ?? '95')
    const monthly = Number(Deno.env.get('EMAIL_MONTHLY_LIMIT') ?? '2900')
    const [d, m] = await Promise.all([
      db.rpc('emails_sent_since', { p_since: new Date(Date.now() - 86_400_000).toISOString() }),
      db.rpc('emails_sent_since', { p_since: new Date(Date.now() - 30 * 86_400_000).toISOString() }),
    ])
    if (d.error || m.error) throw new Error((d.error ?? m.error)!.message)
    const room = Math.min(daily - Number(d.data), monthly - Number(m.data))
    if (room <= 0) return json(req, { sent: 0, skipped: 'sending limit reached; emails stay queued' })

    const claimed = await db.rpc('claim_emails', { p_limit: Math.min(BATCH, room) })
    if (claimed.error) throw new Error(claimed.error.message)
    const result = { sent: 0, retry: 0, failed: 0, deferred: 0 }
    let stop = false
    for (const e of (claimed.data ?? []) as Claimed[]) {
      // after a rate-limit / quota answer, put the rest back without trying
      const o: Outcome = stop ? { outcome: 'defer', error: 'deferred after rate limit', retryAt: new Date(Date.now() + 60_000) } : await send(e, key)
      if (o.outcome === 'defer') stop = true
      const done = await db.rpc('complete_email', {
        p_id: e.id,
        p_outcome: o.outcome,
        p_error: 'error' in o ? o.error : null,
        p_provider_id: o.outcome === 'sent' ? o.providerId : null,
        p_retry_at: o.outcome === 'defer' ? o.retryAt.toISOString() : null,
      })
      if (done.error) console.error('complete_email', e.id, done.error.message)
      result[o.outcome === 'sent' ? 'sent' : o.outcome === 'defer' ? 'deferred' : o.outcome]++
      if (o.outcome !== 'sent' && o.outcome !== 'defer') console.warn('email', e.id, e.kind, o.outcome, 'error' in o ? o.error : '')
      // Resend's default limit is 2 requests per second
      if (!stop) await new Promise((r) => setTimeout(r, 550))
    }
    return json(req, result)
  }),
)
