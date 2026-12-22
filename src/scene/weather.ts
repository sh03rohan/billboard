import { getSupabase } from '../lib/supabase'

/**
 * Dhaka's current weather, as stored by the `weather` Edge Function (MET
 * Norway data, refreshed every 15 minutes). Read once at start and every
 * 10 minutes; if it can't be read, the city simply has clear weather.
 *
 * Override for testing and marketing shots:
 *   ?weather=clear|partly|cloudy|fog|lightrain|rain|heavyrain|thunder
 */
export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'thunder'

export interface Weather {
  kind: WeatherKind
  /** falling rain, 0 … 1 */
  rain: number
  /** cloud cover, 0 … 1 */
  cover: number
  /** fog / haze, 0 … 1 */
  fog: number
  /** streets still wet, 0 … 1 (stays for a while after the rain stops) */
  wet: number
  lightning: boolean
  temperatureC: number | null
  windMs: number
  /** true when the data came from the weather service (not a fallback or override) */
  live: boolean
}

export const CLEAR: Weather = { kind: 'clear', rain: 0, cover: 0.05, fog: 0, wet: 0, lightning: false, temperatureC: null, windMs: 2, live: false }

const PRESETS: Record<string, Partial<Weather>> = {
  clear: { kind: 'clear', cover: 0.05 },
  partly: { kind: 'partly', cover: 0.45 },
  cloudy: { kind: 'cloudy', cover: 0.92 },
  fog: { kind: 'fog', cover: 0.8, fog: 1 },
  lightrain: { kind: 'rain', rain: 0.35, cover: 0.9, wet: 1 },
  rain: { kind: 'rain', rain: 0.65, cover: 0.95, wet: 1 },
  heavyrain: { kind: 'rain', rain: 1, cover: 1, wet: 1, windMs: 6 },
  thunder: { kind: 'thunder', rain: 0.8, cover: 1, wet: 1, lightning: true, windMs: 7 },
}

const param = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('weather')
export const weatherOverride = param && param in PRESETS ? param : null

interface Stored {
  kind: WeatherKind
  rain: number
  cover: number
  temperature_c: number | null
  wind_ms: number | null
  last_rain_at: string | null
  fetched_at: string | null
  server_now: string
}

/** Stored summary → what the city shows. */
export function fromStored(s: Stored): Weather {
  const now = new Date(s.server_now).getTime()
  // streets dry over ~3 hours after the last rain
  const sinceRain = s.last_rain_at ? (now - new Date(s.last_rain_at).getTime()) / 3_600_000 : Infinity
  const wet = s.rain > 0 ? 1 : Math.max(0, 1 - sinceRain / 3)
  // data older than 3 hours (service down?) is not trusted: clear sky
  const stale = !s.fetched_at || now - new Date(s.fetched_at).getTime() > 3 * 3_600_000
  if (stale) return CLEAR
  return {
    kind: s.kind,
    rain: s.rain,
    cover: s.cover,
    fog: s.kind === 'fog' ? 1 : 0,
    wet: Math.round(wet * 100) / 100,
    lightning: s.kind === 'thunder',
    temperatureC: s.temperature_c,
    windMs: s.wind_ms ?? 2,
    live: true,
  }
}

type Listener = (w: Weather) => void
let current: Weather = weatherOverride ? { ...CLEAR, ...PRESETS[weatherOverride] } : CLEAR
const listeners = new Set<Listener>()
let started = false

async function refresh() {
  const sb = getSupabase()
  if (!sb || weatherOverride) return
  const { data, error } = await sb.rpc('get_weather')
  if (error || !data) return
  const next = fromStored(data as Stored)
  if (JSON.stringify(next) === JSON.stringify(current)) return
  current = next
  listeners.forEach((l) => l(current))
}

export function getWeather(): Weather {
  return current
}

export function subscribeWeather(fn: Listener): () => void {
  listeners.add(fn)
  if (!started && typeof window !== 'undefined') {
    started = true
    void refresh()
    setInterval(() => void refresh(), 10 * 60_000)
  }
  return () => listeners.delete(fn)
}
