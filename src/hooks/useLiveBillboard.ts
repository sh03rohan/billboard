import { useEffect, useRef, useState } from 'react'
import { fetchLiveBillboard } from '../lib/api'
import { BACKEND_CONFIGURED } from '../lib/env'
import { getSupabase } from '../lib/supabase'
import type { LiveBillboard } from '../lib/types'

export type LiveStatus = 'unconfigured' | 'loading' | 'live' | 'error'

/**
 * Loads the live billboard and keeps it in sync:
 *  - Supabase Realtime (postgres_changes on billboard_state) pushes every
 *    publication / removal / reset to all visitors instantly;
 *  - on (re)subscribe, tab focus and network recovery it re-fetches, so a
 *    visitor who was disconnected never keeps stale content;
 *  - a slow poll is a last-resort safety net if websockets are blocked.
 */
export function useLiveBillboard() {
  const [live, setLive] = useState<LiveBillboard | null>(null)
  const [status, setStatus] = useState<LiveStatus>(BACKEND_CONFIGURED ? 'loading' : 'unconfigured')
  const [connected, setConnected] = useState(false)
  const lastKey = useRef('')

  useEffect(() => {
    const sb = getSupabase()
    if (!sb) return
    let alive = true
    let retry: ReturnType<typeof setTimeout> | undefined
    let inflight = false
    let again = false

    const refresh = async () => {
      if (inflight) {
        again = true
        return
      }
      inflight = true
      try {
        const l = await fetchLiveBillboard()
        if (!alive) return
        // in rotation the ad on air changes by the clock, which is not news: the line is
        const what = l.rotation ? `${l.rotation.started_at}|${l.rotation.ads.map((a) => a.id).join()}` : `${l.advertisement?.id ?? ''}|${l.advertisement?.media_url ?? ''}`
        const key = `${l.version}|${l.updated_at}|${l.mode ?? ''}|${what}`
        if (key !== lastKey.current) {
          lastKey.current = key
          setLive(l)
        }
        setStatus('live')
      } catch (err) {
        if (!alive) return
        console.warn('[viceboard] live billboard fetch failed', err)
        setStatus((s) => (s === 'live' ? 'live' : 'error'))
        clearTimeout(retry)
        retry = setTimeout(refresh, 5000)
      } finally {
        inflight = false
        if (again && alive) {
          again = false
          void refresh()
        }
      }
    }

    void refresh()

    const channel = sb
      .channel('viceboard-billboard-state')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'billboard_state' }, () => {
        void refresh()
      })
      .subscribe((s) => {
        if (!alive) return
        const ok = s === 'SUBSCRIBED'
        setConnected(ok)
        // catch up on anything missed while disconnected
        if (ok) void refresh()
      })

    const poll = setInterval(refresh, 60_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', refresh)

    return () => {
      alive = false
      clearTimeout(retry)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refresh)
      void sb.removeChannel(channel)
    }
  }, [])

  return { live, status, connected }
}
