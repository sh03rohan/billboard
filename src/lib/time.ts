/**
 * Elapsed-time helpers for the Last Updated timer.
 *
 * The timer never uses page-load time. It is derived from the database's
 * billboard_state.updated_at plus an estimate of the offset between this
 * device's clock and the database clock (from get_live_billboard().server_now),
 * so every visitor sees the same value regardless of time zone or a skewed
 * local clock.
 */
let serverOffsetMs = 0

export function setServerClock(serverNowIso: string, requestStartedAt: number, responseAt: number) {
  const server = Date.parse(serverNowIso)
  if (!Number.isFinite(server)) return
  // assume the server stamped the response halfway through the round trip
  const localMid = (requestStartedAt + responseAt) / 2
  serverOffsetMs = server - localMid
}

export function serverNow(): number {
  return Date.now() + serverOffsetMs
}

export interface Elapsed {
  days: number
  hours: number
  minutes: number
  seconds: number
}

export function elapsedSince(iso: string | null | undefined, now = serverNow()): Elapsed | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  let s = Math.max(0, Math.floor((now - t) / 1000))
  const days = Math.floor(s / 86400)
  s -= days * 86400
  const hours = Math.floor(s / 3600)
  s -= hours * 3600
  const minutes = Math.floor(s / 60)
  return { days, hours, minutes, seconds: s - minutes * 60 }
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** "02D : 14H : 32M : 09S" */
export function formatElapsed(e: Elapsed | null): string {
  if (!e) return '--D : --H : --M : --S'
  return `${p2(e.days)}D : ${p2(e.hours)}H : ${p2(e.minutes)}M : ${p2(e.seconds)}S`
}
