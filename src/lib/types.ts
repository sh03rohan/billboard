import type { CustomField } from '../../supabase/functions/_shared/adRules.ts'
export type { CustomField }

import type { Rotation } from './rotation'

/** single: a new ad replaces the live one. rotation: live ads take turns. */
export type BillboardMode = 'single' | 'rotation'

export type MediaType = 'image' | 'video'

/** What the billboard needs to render an advertisement. */
export interface BillboardAd {
  id: string
  title: string
  description: string
  media_type: MediaType
  media_url: string | null
  poster_url: string | null
  custom_fields: CustomField[]
  cta_text: string
  website_url: string | null
  contact_info: string | null
  info_display_seconds: number
  /** Video ads: text shown after the video (default) or before it. */
  info_position?: 'after' | 'before'
  published_at?: string | null
}

export interface LiveBillboard {
  updated_at: string
  version: number
  server_now: string
  /** the ad on air when this was fetched */
  advertisement: BillboardAd | null
  mode?: BillboardMode
  /** the whole line, in rotation mode */
  rotation?: Rotation | null
}

export interface PublicSettings {
  price_bdt: number
  payment_mode: 'manual' | 'bkash_api'
  bkash_number: string | null
  bkash_account_type: 'personal' | 'merchant' | 'agent'
  max_image_mb: number
  max_video_mb: number
  max_video_seconds: number
  min_video_seconds: number
  max_video_kbps?: number
  default_info_seconds: number
  submissions_open: boolean
  /** off = ads are free right now */
  payments_enabled?: boolean
  review_all_free?: boolean
  stale_upload_hours?: number
  unpaid_days?: number
  file_retention_days?: number
  billboard_mode?: BillboardMode
  rotation_image_seconds?: number
  rotation_video_seconds?: number
  rotation_hours?: number
  rotation_max_per_person?: number
  /** visitors sign in with Google before their ad is sent */
  login_required?: boolean
  google_client_id?: string | null
}

export const DEFAULT_SETTINGS: PublicSettings = {
  price_bdt: 20,
  payment_mode: 'manual',
  bkash_number: null,
  bkash_account_type: 'personal',
  max_image_mb: 8,
  max_video_mb: 40,
  max_video_seconds: 60,
  min_video_seconds: 3,
  default_info_seconds: 6,
  submissions_open: true,
}

export type AdStatus =
  | 'awaiting_media'
  | 'pending_payment'
  | 'pending_review'
  | 'published'
  | 'superseded'
  | 'rejected'
  | 'removed'

export interface SubmissionStatus {
  id: string
  title: string
  status: AdStatus
  reference_code: string
  free?: boolean
  review_reasons?: { category: string; field: string }[]
  moderation_note: string | null
  created_at: string
  published_at: string | null
  /** rotation: in line until this time */
  until?: string | null
  /** rotation is switched off for now; the ad keeps its remaining time */
  paused?: boolean
  /** it left because its time was over, not because it was replaced */
  time_over?: boolean
  /** the owner's ad as shown on the billboard, while its files still exist */
  ad?: BillboardAd | null
  payment: null | {
    status: 'pending' | 'verified' | 'rejected' | 'failed'
    provider: 'bkash_manual' | 'bkash_api'
    transaction_id: string | null
    created_at: string
    verified_at: string | null
  }
}
