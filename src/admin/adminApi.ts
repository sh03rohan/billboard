import type { Session } from '@supabase/supabase-js'
import { getSupabase } from '../lib/supabase'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/env'
import type { Rating } from '../lib/feedback'
import type { BillboardMode, AdStatus, CustomField, LiveBillboard, PublicSettings } from '../lib/types'

export interface AdminAd {
  id: string
  title: string
  description: string
  media_type: 'image' | 'video'
  media_url: string | null
  poster_url: string | null
  submission_media_path: string
  submission_poster_path: string | null
  media_mime: string
  media_bytes: number
  media_duration_s: number | null
  media_width: number | null
  media_height: number | null
  custom_fields: CustomField[]
  cta_text: string
  website_url: string | null
  contact_info: string | null
  info_display_seconds: number
  info_position: 'after' | 'before'
  status: AdStatus
  reference_code: string
  moderation_note: string | null
  moderated_at: string | null
  published_at: string | null
  created_at: string
  files_purged_at: string | null
  /** rotation: in line until */
  slot_expires_at: string | null
  /** time left while rotation is switched off */
  slot_remaining: string | null
  media_codec: string | null
  media_kbps: number | null
  media_optimized: boolean
  free_submission: boolean
  review_reasons: { category: string; field: string; term: string }[]
}

export interface AdminPayment {
  id: string
  advertisement_id: string
  amount: number
  currency: string
  provider: 'bkash_manual' | 'bkash_api'
  transaction_id: string | null
  provider_payment_id: string | null
  sender_number: string | null
  payment_status: 'pending' | 'verified' | 'rejected' | 'failed'
  verification_data: Record<string, unknown>
  created_at: string
  verified_at: string | null
}

export interface AuditEntry {
  id: number
  actor: string | null
  action: string
  target_id: string | null
  details: Record<string, unknown>
  created_at: string
}

// Explicit column list: the token/IP hashes are not readable by admins either.
const AD_COLUMNS =
  'id,title,description,media_type,media_url,poster_url,submission_media_path,submission_poster_path,media_mime,media_bytes,media_duration_s,media_width,media_height,custom_fields,cta_text,website_url,contact_info,info_display_seconds,info_position,status,reference_code,moderation_note,moderated_at,published_at,created_at,files_purged_at,media_codec,media_kbps,media_optimized,free_submission,review_reasons,slot_expires_at,slot_remaining'

function sb() {
  const c = getSupabase()
  if (!c) throw new Error('Backend not configured.')
  return c
}

function check<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export async function isAdmin(): Promise<boolean> {
  const r = await sb().rpc('is_admin')
  return !r.error && r.data === true
}

export async function listAds(statuses: AdStatus[], limit = 100): Promise<AdminAd[]> {
  return check(
    await sb().from('advertisements').select(AD_COLUMNS).in('status', statuses).order('created_at', { ascending: false }).limit(limit),
  ) as unknown as AdminAd[]
}

export async function listPayments(limit = 200): Promise<AdminPayment[]> {
  return check(await sb().from('payments').select('*').order('created_at', { ascending: false }).limit(limit)) as AdminPayment[]
}

export async function listAudit(limit = 60): Promise<AuditEntry[]> {
  return check(await sb().from('audit_log').select('*').order('created_at', { ascending: false }).limit(limit)) as AuditEntry[]
}

export interface AdminFeedback {
  id: string
  submitted_at: string
  rating: Rating
  liked: string | null
  improve: string | null
  display_name: string | null
  allow_public: boolean
  wall_status: 'pending' | 'approved' | 'hidden'
  advertisements: { title: string; reference_code: string } | null
}

export async function listFeedback(limit = 300): Promise<AdminFeedback[]> {
  return check(
    await sb()
      .from('ad_feedback')
      .select('id,submitted_at,rating,liked,improve,display_name,allow_public,wall_status,advertisements(title,reference_code)')
      .not('submitted_at', 'is', null)
      .is('erased_at', null)
      .order('submitted_at', { ascending: false })
      .limit(limit),
  ) as unknown as AdminFeedback[]
}

export async function reviewFeedback(id: string, status: AdminFeedback['wall_status']) {
  check(await sb().rpc('admin_review_feedback', { p_id: id, p_status: status }))
}

export async function deleteFeedback(id: string) {
  check(await sb().rpc('admin_delete_feedback', { p_id: id }))
}

export async function getLive(): Promise<LiveBillboard> {
  return check(await sb().rpc('get_live_billboard')) as LiveBillboard
}

export async function getSettings(): Promise<PublicSettings> {
  return check(await sb().rpc('get_public_settings')) as PublicSettings
}

export async function saveSettings(p: Partial<PublicSettings>): Promise<PublicSettings> {
  return check(await sb().rpc('admin_update_settings', { p })) as PublicSettings
}

/** Its own call: the database moves the ads along with the switch. */
export async function setBillboardMode(mode: BillboardMode): Promise<PublicSettings> {
  return check(await sb().rpc('admin_set_billboard_mode', { p_mode: mode })) as PublicSettings
}

export async function reviewPayment(id: string, approve: boolean, note: string) {
  check(await sb().rpc('admin_review_payment', { p_payment_id: id, p_approve: approve, p_note: note || null }))
}

export async function rejectAd(id: string, reason: string) {
  check(await sb().rpc('admin_reject_advertisement', { p_ad_id: id, p_reason: reason }))
}

export async function signedMediaUrl(path: string): Promise<string | null> {
  const r = await sb().storage.from('ad-submissions').createSignedUrl(path, 900)
  return r.data?.signedUrl ?? null
}

async function adminAction(session: Session, body: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-actions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`)
  return data
}

export const publishAd = (s: Session, id: string) => adminAction(s, { action: 'publish', advertisement_id: id })
export const removeAd = (s: Session, id: string, reason: string) => adminAction(s, { action: 'remove', advertisement_id: id, reason })
export const emergencyReset = (s: Session, reason: string) => adminAction(s, { action: 'reset', reason })

export interface EmailStatusRow {
  advertisement_id: string
  email_masked: string
  kind: string | null
  status: string | null
  attempts: number | null
  last_error: string | null
  sent_at: string | null
}

/** Masked address + delivery status of the notification emails for these ads. */
export async function emailStatus(adIds: string[]): Promise<EmailStatusRow[]> {
  if (!adIds.length) return []
  return (check(await sb().rpc('admin_email_status', { p_ad_ids: adIds })) as EmailStatusRow[]) ?? []
}

export async function retryEmails(adId: string): Promise<number> {
  return check(await sb().rpc('admin_retry_emails', { p_ad_id: adId })) as number
}
