import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { BACKEND_CONFIGURED, SUPABASE_ANON_KEY, SUPABASE_URL } from './env'

let client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient | null {
  if (!BACKEND_CONFIGURED) return null
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'viceboard-admin-auth' },
      realtime: { params: { eventsPerSecond: 5 } },
    })
  }
  return client
}
