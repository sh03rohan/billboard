import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchSubmissionStatus, loadStoredSubmissions } from '../lib/api'
import { BACKEND_CONFIGURED } from '../lib/env'
import { askedToday, claimFeedbackPrompt, markAsked, markAskedToday, wasAsked, wasRecentlyPublished } from '../lib/feedback'

export interface FeedbackSubject {
  id: string
  token: string
  /** still on the billboard (false: already replaced) */
  live: boolean
}

const DELAY_MS = 10_000

/**
 * Finds this visitor's newest published ad that has not been asked about yet.
 * Looks when the page opens, after a submission (`nonce`), and when one of
 * their ads appears among the live ones (e.g. an admin just approved it).
 */
export function useMyPublishedAd(liveIds: string[], nonce: number): FeedbackSubject | null {
  const [subject, setSubject] = useState<FeedbackSubject | null>(null)
  const mine = useMemo(() => {
    const own = new Set(loadStoredSubmissions().map((s) => s.id))
    return liveIds.filter((id) => own.has(id)).join()
  }, [liveIds])
  useEffect(() => {
    if (!BACKEND_CONFIGURED) return
    let stop = false
    void (async () => {
      for (const s of loadStoredSubmissions()) {
        if (wasAsked(s.id)) continue
        const st = await fetchSubmissionStatus(s.id, s.token).catch(() => null)
        if (stop) return
        if (!st) continue
        if (wasRecentlyPublished(st)) return setSubject({ id: s.id, token: s.token, live: st.status === 'published' })
        // finished long ago or never went live: no need to look again
        if (['published', 'superseded', 'rejected', 'removed'].includes(st.status)) markAsked(s.id)
      }
    })()
    return () => {
      stop = true
    }
  }, [mine, nonce])
  return subject
}

/**
 * Opens the feedback popup 10 seconds after `subject` is known to be live, or
 * as soon as nothing else is in the way (`blocked`). At most once per ad, and
 * with `daily` (rotation mode, several ads per person) at most once a day.
 */
export function useFeedbackPrompt(subject: FeedbackSubject | null, blocked: boolean, daily: boolean) {
  const [due, setDue] = useState<string | null>(null)
  const [open, setOpen] = useState<FeedbackSubject | null>(null)
  const claiming = useRef<string | null>(null)
  const id = subject?.id ?? null

  useEffect(() => {
    if (!id || wasAsked(id) || (daily && askedToday())) return
    const t = setTimeout(() => setDue(id), DELAY_MS)
    return () => clearTimeout(t)
  }, [id, daily])

  useEffect(() => {
    if (!subject || due !== subject.id || blocked || claiming.current === subject.id || wasAsked(subject.id)) return
    claiming.current = subject.id
    claimFeedbackPrompt(subject.id, subject.token)
      .then((first) => {
        markAsked(subject.id)
        if (!first) return
        markAskedToday()
        setOpen(subject)
      })
      // offline or a server error: stay quiet, the next visit tries again
      .catch(() => {})
  }, [subject, due, blocked])

  return { feedbackFor: open, closeFeedback: useCallback(() => setOpen(null), []) }
}
