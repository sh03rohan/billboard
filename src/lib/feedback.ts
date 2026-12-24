import { getSupabase } from './supabase'
import { serverNow } from './time'
import type { SubmissionStatus } from './types'

export type Rating = 'amazing' | 'great' | 'okay' | 'needs_improvement'

export const RATINGS: { value: Rating; label: string; emoji: string }[] = [
  { value: 'amazing', label: 'Amazing', emoji: '🤩' },
  { value: 'great', label: 'Great', emoji: '😊' },
  { value: 'okay', label: 'Okay', emoji: '🙂' },
  { value: 'needs_improvement', label: 'Needs improvement', emoji: '🛠️' },
]
export const ratingOf = (v: Rating) => RATINGS.find((r) => r.value === v) ?? RATINGS[1]

export const FEEDBACK_MAX = 500
export const NAME_MAX = 40

export interface WallMessage {
  id: string
  rating: Rating
  message: string
  name: string | null
  /** yyyy-mm-dd */
  date: string
}

function client() {
  const sb = getSupabase()
  if (!sb) throw new Error('The KisuMisu backend is not configured on this deployment.')
  return sb
}

export async function fetchMessageWall(): Promise<WallMessage[]> {
  const { data, error } = await client().rpc('get_message_wall')
  if (error) throw new Error(error.message)
  return data as WallMessage[]
}

/** True exactly once per ad (the database decides, so other tabs and devices count too). */
export async function claimFeedbackPrompt(adId: string, token: string): Promise<boolean> {
  const { data, error } = await client().rpc('claim_feedback_prompt', { p_ad_id: adId, p_token: token })
  if (error) throw new Error(error.message)
  return data === true
}

export interface FeedbackInput {
  rating: Rating
  liked: string
  improve: string
  name: string
  allowPublic: boolean
}

export async function sendFeedback(adId: string, token: string, f: FeedbackInput): Promise<void> {
  const { error } = await client().rpc('submit_feedback', {
    p_ad_id: adId,
    p_token: token,
    p_rating: f.rating,
    p_liked: f.liked,
    p_improve: f.improve,
    p_display_name: f.name,
    p_allow_public: f.allowPublic,
  })
  if (!error) return
  if (/already sent/i.test(error.message)) throw new Error('Feedback for this ad was already sent. Thank you!')
  if (/not found/i.test(error.message)) throw new Error('This ad is no longer available, so feedback can’t be sent.')
  throw new Error('Could not send your feedback. Check your connection and try again.')
}

/** Feedback is asked for while the experience is fresh, not weeks later. */
const RECENT_MS = 7 * 86_400_000
export const wasRecentlyPublished = (s: SubmissionStatus) =>
  (s.status === 'published' || s.status === 'superseded') && !!s.published_at && serverNow() - Date.parse(s.published_at) < RECENT_MS

// Ads that need no more checks on this device. The database has the final say.
const KEY = 'kisumisu.feedback-asked'
function askedIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
export const wasAsked = (id: string) => askedIds().includes(id)
const LAST = 'kisumisu.feedback-last'
/** Someone with several ads in rotation is asked about one of them a day. */
export function askedToday(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(LAST) ?? 0) < 86_400_000
  } catch {
    return false
  }
}
export function markAskedToday() {
  try {
    localStorage.setItem(LAST, String(Date.now()))
  } catch {
    /* storage blocked */
  }
}
export function markAsked(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...askedIds().filter((x) => x !== id)].slice(0, 50)))
  } catch {
    /* storage blocked: the database still remembers */
  }
}
