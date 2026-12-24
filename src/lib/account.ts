import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { ApiError, forgetSubmission, loadStoredSubmissions } from './api'
import { BACKEND_CONFIGURED, SUPABASE_ANON_KEY, SUPABASE_URL } from './env'
import type { SubmissionStatus } from './types'

/** A visitor's Google account. Separate from the admin's session on purpose. */
export interface Account {
  id: string
  email: string
}

const KEY = 'kisumisu-account'
let client: SupabaseClient | null = null
// undefined: a saved session is still being checked
let account: Account | null | undefined
const listeners = new Set<() => void>()

function auth(): SupabaseClient {
  if (!BACKEND_CONFIGURED) throw new ApiError('The KisuMisu backend is not configured on this deployment.', 503)
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: KEY, detectSessionInUrl: false },
    })
    client.auth.onAuthStateChange((_event, session) => {
      const next = session ? { id: session.user.id, email: session.user.email ?? 'Google account' } : null
      if (next?.id === account?.id && account !== undefined) return
      account = next
      listeners.forEach((f) => f())
    })
  }
  return client
}

function hasSavedSession(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  // nobody who never signed in pays for a second client
  if (account === undefined && hasSavedSession()) auth()
  return () => void listeners.delete(f)
}
/** null: not signed in; undefined: not known yet. */
export const useAccount = (): Account | null | undefined => useSyncExternalStore(subscribe, () => (account === undefined && !client && !hasSavedSession() ? null : account))

/** The session to send with a request, refreshed if it ran out. */
export async function accountToken(): Promise<string | null> {
  if (!client && !hasSavedSession()) return null
  const { data } = await auth().auth.getSession()
  return data.session?.access_token ?? null
}

/** Exchanges Google's signed ID token for a session (Supabase verifies it). */
export async function signInWithGoogleToken(token: string, nonce: string) {
  const { error } = await auth().auth.signInWithIdToken({ provider: 'google', token, nonce })
  if (error) throw new ApiError(/disabled|not enabled|audience/i.test(error.message) ? 'Google sign-in is not set up correctly yet. Please try again later.' : 'Google sign-in did not work. Please try again.')
  // ads sent from this browser before signing in; not worth failing the sign-in for
  await claimStored().catch((e) => console.warn('[kisumisu] could not link earlier ads', e))
}

export async function claimStored() {
  const items = loadStoredSubmissions().map(({ id, token }) => ({ id, token }))
  if (!items.length) return
  const { error } = await auth().rpc('claim_submissions', { p_items: items })
  if (error) throw new ApiError(error.message)
}

export async function fetchMySubmissions(): Promise<SubmissionStatus[]> {
  const { data, error } = await auth().rpc('get_my_submissions')
  if (error) throw new ApiError(error.message)
  return data as SubmissionStatus[]
}

/** Signs out here. The account's ads leave this browser too: it may be shared. */
export async function signOut() {
  const mine = await fetchMySubmissions().catch(() => [])
  await auth().auth.signOut({ scope: 'local' })
  mine.forEach((s) => forgetSubmission(s.id))
}

/** The session was refused: forget it, so the visitor can sign in again. */
export const dropSession = () => auth().auth.signOut({ scope: 'local' }).then(() => {}, () => {})
