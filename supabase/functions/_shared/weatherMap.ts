// Turns a MET Norway Locationforecast 2.0 (compact) response into the small
// summary the city needs. Pure function, unit-tested.

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'thunder'

export interface WeatherSummary {
  kind: WeatherKind
  /** 0 none … 1 heavy */
  rain: number
  /** cloud cover 0 … 1 */
  cover: number
  symbol: string | null
  temperature_c: number | null
  wind_ms: number | null
  precip_mm: number | null
  valid_at: string | null
}

interface MetStep {
  time: string
  data: {
    instant?: { details?: { air_temperature?: number; cloud_area_fraction?: number; wind_speed?: number; fog_area_fraction?: number } }
    next_1_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } }
    next_6_hours?: { summary?: { symbol_code?: string } }
  }
}

/** MET symbol_code → kind + rain intensity. "_day/_night/_polartwilight" suffixes are ignored. */
export function classifySymbol(symbol: string | null | undefined): { kind: WeatherKind; rain: number; cover: number } {
  const s = (symbol ?? 'clearsky').replace(/_(day|night|polartwilight)$/, '')
  const strength = s.startsWith('light') ? 0.35 : s.startsWith('heavy') ? 1 : 0.65
  if (s.includes('thunder')) return { kind: 'thunder', rain: Math.max(0.5, strength), cover: 1 }
  if (/rain|sleet|snow|showers/.test(s)) return { kind: 'rain', rain: strength, cover: s.includes('showers') ? 0.75 : 0.95 }
  if (s === 'fog') return { kind: 'fog', rain: 0, cover: 0.85 }
  if (s === 'cloudy') return { kind: 'cloudy', rain: 0, cover: 0.92 }
  if (s === 'partlycloudy') return { kind: 'partly', rain: 0, cover: 0.5 }
  if (s === 'fair') return { kind: 'partly', rain: 0, cover: 0.22 }
  return { kind: 'clear', rain: 0, cover: 0.05 }
}

/** The time step that covers `now` (or the first one). */
export function summarize(json: unknown, now = new Date()): WeatherSummary | null {
  const steps = (json as { properties?: { timeseries?: MetStep[] } })?.properties?.timeseries
  if (!Array.isArray(steps) || !steps.length) return null
  let step = steps[0]
  for (const s of steps) {
    if (new Date(s.time).getTime() <= now.getTime()) step = s
    else break
  }
  const d = step.data?.instant?.details ?? {}
  const symbol = step.data?.next_1_hours?.summary?.symbol_code ?? step.data?.next_6_hours?.summary?.symbol_code ?? null
  const c = classifySymbol(symbol)
  const precip = step.data?.next_1_hours?.details?.precipitation_amount
  // The measured cloud fraction refines the cover, within the range the symbol
  // implies: MET counts thin high cloud too, so a "partly cloudy" hour can
  // report 98 % — it must not turn into a grey overcast sky.
  const RANGE: Record<string, [number, number]> = { clear: [0, 0.3], partly: [0.15, 0.6], cloudy: [0.75, 1], fog: [0.6, 1], rain: [0.75, 1], thunder: [0.85, 1] }
  const [lo, hi] = RANGE[c.kind]
  const cover = typeof d.cloud_area_fraction === 'number' ? Math.min(hi, Math.max(lo, d.cloud_area_fraction / 100)) : c.cover
  return {
    kind: c.kind,
    rain: c.rain,
    cover: Math.round(Math.min(1, Math.max(0, cover)) * 100) / 100,
    symbol,
    temperature_c: typeof d.air_temperature === 'number' ? d.air_temperature : null,
    wind_ms: typeof d.wind_speed === 'number' ? d.wind_speed : null,
    precip_mm: typeof precip === 'number' ? precip : null,
    valid_at: step.time ?? null,
  }
}
