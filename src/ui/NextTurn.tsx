import { useEffect, useState } from 'react'
import { fetchLiveBillboard } from '../lib/api'
import { nextTurnOf } from '../lib/rotation'
import { serverNow } from '../lib/time'
import type { LiveBillboard } from '../lib/types'

/** The line, refreshed every minute, re-rendering every second; null in single mode. */
export function useLine(enabled = true): LiveBillboard['rotation'] {
  const [line, setLine] = useState<LiveBillboard['rotation']>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let stop = false
    const load = () => void fetchLiveBillboard().then((l) => !stop && setLine(l.rotation ?? null)).catch(() => {})
    load()
    const a = setInterval(load, 60_000)
    return () => {
      stop = true
      clearInterval(a)
    }
  }, [enabled])
  useEffect(() => {
    if (!line) return
    const b = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(b)
  }, [line])
  return line
}

const clock = (ms: number) => {
  const s = Math.max(1, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** "Next turn in 4:20 · until 25 Dec, 3:00 PM" for one ad in the line. */
export function NextTurn({ line, adId, className = '' }: { line: LiveBillboard['rotation']; adId: string; className?: string }) {
  const ad = line?.ads.find((a) => a.id === adId)
  if (!line || !ad) return null
  const now = serverNow()
  const turn = nextTurnOf(line, adId, now)
  const on = line.ads.length === 1 || (turn && turn.start <= now)
  return (
    <p className={`text-xs text-white/60 ${className}`}>
      <b className="tabular-nums text-ember-300">{on ? 'On the billboard right now' : turn ? `Next turn in ${clock(turn.start - now)}` : 'In line'}</b>
      {ad.until && <> · in line until {new Date(ad.until).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}</>}
    </p>
  )
}
