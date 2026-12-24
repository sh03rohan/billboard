import { useEffect, useMemo, useState } from 'react'
import { takesTurns, upcomingTurns, type Rotation, type Turn } from '../lib/rotation'
import { serverNow } from '../lib/time'
import type { BillboardAd, LiveBillboard } from '../lib/types'

interface Now {
  rotation: Rotation
  turn: Turn | null
  next: Turn | null
}
const look = (rotation: Rotation): Now => {
  const [turn = null, next = null] = upcomingTurns(rotation, serverNow())
  return { rotation, turn, next }
}

/**
 * What the billboard shows right now. In single mode that is simply the live
 * ad (turn: null). In rotation mode the ad changes by the server's clock, so
 * every visitor sees the same one. `frozen` holds the current ad (while the
 * city is paused behind the editor or being filmed); hidden tabs don't advance
 * and so download nothing.
 */
export function useOnAir(live: LiveBillboard | null, frozen: boolean): { ad: BillboardAd | null; turn: Turn | null; next: Turn | null } {
  const rotation = takesTurns(live?.rotation) ? live!.rotation! : null
  const first = useMemo(() => rotation && look(rotation), [rotation])
  const [state, setState] = useState<Now | null>(null)

  useEffect(() => {
    if (!rotation || frozen) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const step = () => {
      clearTimeout(timer)
      if (document.hidden) return
      const now = look(rotation)
      setState(now)
      if (now.turn) timer = setTimeout(step, Math.max(50, now.turn.end - serverNow() + 20))
    }
    step()
    document.addEventListener('visibilitychange', step)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', step)
    }
  }, [rotation, frozen])

  const now = rotation ? (state?.rotation === rotation ? state : first) : null
  return { ad: now ? (now.turn?.ad ?? null) : (live?.advertisement ?? null), turn: now?.turn ?? null, next: now?.next ?? null }
}
