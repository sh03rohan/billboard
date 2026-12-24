import { getSupabase } from './supabase'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './env'
import { setServerClock } from './time'
import type { AdContentInput, MediaInput } from '../../supabase/functions/_shared/adRules.ts'
import { DEFAULT_SETTINGS, type LiveBillboard, type PublicSettings, type SubmissionStatus } from './types'

export class ApiError extends Error {
  status: number
  details?: Record<string, string>
  constructor(message: string, status = 0, details?: Record<string, string>) {
    super(message)
    this.status = status
    this.details = details
  }
}

function requireClient() {
  const sb = getSupabase()
  if (!sb) throw new ApiError('The KisuMisu backend is not configured on this deployment.', 503)
  return sb
}

function friendlyDbError(message: string): string {
  if (/already been submitted/i.test(message)) return 'This transaction ID has already been used.'
  if (/invalid transaction/i.test(message)) return 'That does not look like a bKash transaction ID.'
  if (/invalid sender/i.test(message)) return 'Enter the 11-digit bKash number you paid from.'
  if (/not awaiting payment/i.test(message)) return 'This submission is no longer awaiting payment.'
  if (/not found/i.test(message)) return 'Submission not found. It may have expired.'
  return message
}

// ---------------------------------------------------------------------------
// Public billboard
// ---------------------------------------------------------------------------
export async function fetchLiveBillboard(): Promise<LiveBillboard> {
  const sb = requireClient()
  const started = Date.now()
  const { data, error } = await sb.rpc('get_live_billboard')
  const done = Date.now()
  if (error) throw new ApiError(error.message)
  const live = data as LiveBillboard
  setServerClock(live.server_now, started, done)
  return live
}

export async function fetchPublicSettings(): Promise<PublicSettings> {
  const sb = getSupabase()
  if (!sb) return DEFAULT_SETTINGS
  const { data, error } = await sb.rpc('get_public_settings')
  if (error || !data) return DEFAULT_SETTINGS
  const s = data as PublicSettings
  return { ...s, max_image_mb: Number(s.max_image_mb), max_video_mb: Number(s.max_video_mb) }
}

// ---------------------------------------------------------------------------
// Submission flow (Edge Function: submit-ad)
// ---------------------------------------------------------------------------
async function callFunction<T>(name: string, body: unknown, accessToken?: string): Promise<T> {
  requireClient()
  let res: Response
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken ?? SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Network error. Check your connection and try again.')
  }
  let payload: { error?: string; details?: Record<string, string> } & Record<string, unknown> = {}
  try {
    payload = await res.json()
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(payload.error ?? `Request failed (${res.status}).`, res.status, payload.details)
  return payload as T
}

export interface SignedUpload {
  path: string
  token: string
  signed_url: string
}

export interface CreatedSubmission {
  advertisement_id: string
  reference_code: string
  submission_token: string
  uploads: { bucket: string; media: SignedUpload; poster: SignedUpload | null }
}

/** Why an ad waits for an administrator (categories + fields; never the matched words). */
export interface ReviewInfo {
  reasons: { category: string; field: string }[]
  /** no flagged words, but admins currently review every free ad */
  manual_review: boolean
}

/** What finalize returns: payment details, or (free ads) live / waiting for review. */
export interface PaymentInstructions {
  advertisement_id: string
  status: string
  reference_code: string
  free?: boolean
  review?: ReviewInfo | null
  payment: null | {
    mode: 'manual' | 'bkash_api'
    amount: number
    currency: 'BDT'
    bkash_number: string | null
    bkash_account_type: string
  }
}

/** A random id for this browser, so one person's ads take turns as one person. */
function deviceId(): string | undefined {
  const KEY = 'kisumisu.device'
  try {
    let id = localStorage.getItem(KEY)
    if (!id) localStorage.setItem(KEY, (id = crypto.randomUUID()))
    return id
  } catch {
    return undefined
  }
}

export function createSubmission(content: AdContentInput, media: MediaInput & { optimized?: boolean }, turnstileToken?: string | null, notifyEmail?: string | null, accessToken?: string | null) {
  return callFunction<CreatedSubmission>('submit-ad', {
    action: 'create',
    content,
    media,
    turnstile_token: turnstileToken ?? undefined,
    notify_email: notifyEmail ?? undefined,
    device_id: deviceId(),
  }, accessToken ?? undefined)
}

export function finalizeSubmission(advertisement_id: string, submission_token: string) {
  return callFunction<PaymentInstructions>('submit-ad', { action: 'finalize', advertisement_id, submission_token })
}

/** Uploads a file to a signed upload URL with progress reporting. */
export function uploadToSignedUrl(
  bucket: string,
  upload: SignedUpload,
  file: Blob,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const url = `${SUPABASE_URL}/storage/v1/object/upload/sign/${bucket}/${upload.path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}?token=${encodeURIComponent(upload.token)}`
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY)
    xhr.setRequestHeader('x-upsert', 'true')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1)
        resolve()
      } else {
        let msg = `Upload failed (${xhr.status}).`
        try {
          msg = JSON.parse(xhr.responseText).message ?? msg
        } catch {
          /* ignore */
        }
        reject(new ApiError(msg, xhr.status))
      }
    }
    xhr.onerror = () => reject(new ApiError('Upload failed. Check your connection and try again.'))
    xhr.onabort = () => reject(new ApiError('Upload cancelled.'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    const form = new FormData()
    form.append('cacheControl', '3600')
    form.append('', file)
    xhr.send(form)
  })
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------
export async function submitManualPayment(adId: string, token: string, trxId: string, sender: string) {
  const sb = requireClient()
  const { data, error } = await sb.rpc('submit_manual_payment', {
    p_ad_id: adId,
    p_token: token,
    p_transaction_id: trxId,
    p_sender_number: sender,
  })
  if (error) throw new ApiError(friendlyDbError(error.message))
  return data as { payment_id: string; status: string }
}

export async function startBkashCheckout(adId: string, token: string): Promise<string> {
  const r = await callFunction<{ bkash_url: string }>('bkash-checkout', {
    advertisement_id: adId,
    submission_token: token,
  })
  return r.bkash_url
}

export async function fetchSubmissionStatus(adId: string, token: string): Promise<SubmissionStatus> {
  const sb = requireClient()
  const { data, error } = await sb.rpc('get_submission_status', { p_ad_id: adId, p_token: token })
  if (error) throw new ApiError(friendlyDbError(error.message))
  return data as SubmissionStatus
}

// ---------------------------------------------------------------------------
// Locally remembered submissions (so a visitor can track their status)
// ---------------------------------------------------------------------------
export interface StoredSubmission {
  id: string
  token: string
  reference: string
  title: string
  created_at: string
}
const STORE_KEY = 'viceboard.submissions'

export function loadStoredSubmissions(): StoredSubmission[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function storeSubmission(s: StoredSubmission) {
  const list = loadStoredSubmissions().filter((x) => x.id !== s.id)
  list.unshift(s)
  localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, 30)))
}

export function forgetSubmission(id: string) {
  localStorage.setItem(STORE_KEY, JSON.stringify(loadStoredSubmissions().filter((x) => x.id !== id)))
}
