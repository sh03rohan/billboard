import type { BillboardAd } from './types'

export interface RotationAd extends BillboardAd {
  /** length of one turn */
  seconds: number
  /** leaves the line at this time */
  until: string | null
}

/** The line as the database hands it out: [index into ads, seconds] per turn. */
export interface Rotation {
  started_at: string
  ads: RotationAd[]
  /** plays once: what was on air, then brand-new ads */
  lead: [number, number][]
  /** then this repeats */
  loop: [number, number][]
}

export interface Turn {
  ad: RotationAd
  /** epoch ms, server clock */
  start: number
  end: number
}

/** The turn on air at `now` (server clock, ms) and the ones after it, one loop long. */
export function upcomingTurns(r: Rotation, now: number): Turn[] {
  const sum = (l: [number, number][]) => l.reduce((n, [, s]) => n + s * 1000, 0)
  const loopMs = sum(r.loop)
  const leadMs = sum(r.lead)
  let at = Date.parse(r.started_at)
  const t = Math.max(at, now)
  const turns: Turn[] = []
  const add = (list: [number, number][]) => {
    for (const [i, s] of list) {
      const end = at + s * 1000
      if (end > t && r.ads[i]) turns.push({ ad: r.ads[i], start: at, end })
      at = end
    }
  }
  if (t < at + leadMs) {
    add(r.lead)
    add(r.loop)
    return turns
  }
  if (loopMs <= 0) return []
  at += leadMs
  at += Math.floor((t - at) / loopMs) * loopMs
  add(r.loop)
  add(r.loop)
  return turns.slice(0, r.loop.length)
}

/** With a single ad there is nothing to take turns with: it simply stays on. */
export const takesTurns = (r: Rotation | null | undefined): r is Rotation => !!r && r.ads.length > 1

export function nextTurnOf(r: Rotation, adId: string, now: number): Turn | null {
  return upcomingTurns(r, now).find((t) => t.ad.id === adId) ?? null
}
