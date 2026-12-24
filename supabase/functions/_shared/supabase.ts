import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { HttpError, requireEnv, sha256Hex } from './http.ts'

let admin: SupabaseClient | null = null

/** Service-role client. Never exposed to browsers. */
export function serviceClient(): SupabaseClient {
  if (!admin) {
    admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return admin
}

/** Client that acts as the calling user (RLS + auth.uid() apply). */
export function userClient(jwt: string): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  })
}

export interface Settings {
  payment_mode: 'manual' | 'bkash_api'
  bkash_number: string | null
  bkash_account_type: string
  max_image_mb: number
  max_video_mb: number
  max_video_seconds: number
  min_video_seconds: number
  max_video_kbps: number
  default_info_seconds: number
  submissions_open: boolean
  payments_enabled: boolean
  review_all_free: boolean
  billboard_mode: 'single' | 'rotation'
  rotation_max_per_person: number
}

export async function loadSettings(): Promise<Settings> {
  const { data, error } = await serviceClient().from('app_settings').select('*').eq('id', 1).single()
  if (error || !data) throw new HttpError(500, 'Could not load settings.')
  return {
    ...data,
    max_image_mb: Number(data.max_image_mb),
    max_video_mb: Number(data.max_video_mb),
  } as Settings
}

/** Loads a submission and checks the submitter's token. */
export async function loadOwnedSubmission(adId: string, token: unknown) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) {
    throw new HttpError(403, 'Invalid submission token.')
  }
  const { data, error } = await serviceClient()
    .from('advertisements')
    .select('*')
    .eq('id', adId)
    .eq('submitter_token_hash', await sha256Hex(token))
    .maybeSingle()
  if (error) throw new HttpError(500, 'Could not load submission.')
  if (!data) throw new HttpError(404, 'Submission not found.')
  return data
}

/** Verifies the bearer token belongs to a user listed in admin_users. */
export async function requireAdmin(req: Request): Promise<{ userId: string; jwt: string }> {
  const auth = req.headers.get('authorization') ?? ''
  const jwt = auth.replace(/^Bearer\s+/i, '')
  if (!jwt) throw new HttpError(401, 'Sign in required.')
  const { data, error } = await serviceClient().auth.getUser(jwt)
  if (error || !data.user) throw new HttpError(401, 'Invalid session.')
  const { data: row } = await serviceClient()
    .from('admin_users')
    .select('user_id')
    .eq('user_id', data.user.id)
    .maybeSingle()
  if (!row) throw new HttpError(403, 'Admin privileges required.')
  return { userId: data.user.id, jwt }
}
