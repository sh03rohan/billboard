import { LOOKS, type Look } from './looks'
import { getWeather, subscribeWeather, type Weather, type WeatherKind } from './weather'

// Pure maths, no three.js: this module is also used by the page header, which
// must not pull the 3D library into the first download.
type V3 = [number, number, number]
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))

/**
 * Real time of day for the city, following the actual sun over Dhaka.
 *
 * Everyone sees the same moment: the sun's position is computed for Dhaka
 * from the current UTC time (no network, no permissions), and a set of
 * hand-made looks is blended by the sun's elevation, so the city drifts from
 * night through dawn, day and golden hour to dusk.
 *
 * URL overrides (handy for testing and marketing shots):
 *   ?time=night|dawn|morning|noon|afternoon|golden|dusk   fixed moment
 *   ?time=21:30                                           fixed Dhaka clock time, today
 *   ?timelapse=600                                        time runs 600x faster
 *   ?look=golden|neon|pastel|current                      a fixed preset, as before
 */

export const DHAKA = { lat: 23.8103, lon: 90.4125, tz: 'Asia/Dhaka' }

/** Everything the scene needs from the time of day. */
export interface DayLook extends Look {
  /** street lamps, headlight beams: 0 = off (day) … 1 = full (night) */
  lamps: number
  /** star field strength in the sky */
  stars: number
  cloudLit: [number, number, number]
  cloudShade: [number, number, number]
  /** sky colour below the horizon */
  ground: [number, number, number]
  /** direction the key light comes from (sun by day, moon by night), scene space */
  keyDir: V3
  /** real sun direction, scene space (for the sky glow) */
  sunDir: [number, number, number]
  phase: 'night' | 'dawn' | 'morning' | 'noon' | 'afternoon' | 'golden' | 'dusk'
  elevation: number
  // ---- weather (weather.ts) ----
  weather: WeatherKind
  /** cloud cover 0 … 1 */
  cover: number
  /** falling rain 0 … 1 */
  rain: number
  /** fog / haze 0 … 1 */
  fogAmount: number
  /** wet streets 0 … 1 */
  wet: number
  lightning: boolean
  windMs: number
  temperatureC: number | null
}

// ---------------------------------------------------------------------------
// Sun position (NOAA-style approximation, accurate to a fraction of a degree)
// ---------------------------------------------------------------------------
export function sunPosition(date: Date, lat = DHAKA.lat, lon = DHAKA.lon): { elevation: number; azimuth: number } {
  const rad = Math.PI / 180
  const d = date.getTime() / 86_400_000 - 10957.5 // days since J2000.0
  const g = (((357.529 + 0.98560028 * d) % 360) + 360) % 360
  const q = (((280.459 + 0.98564736 * d) % 360) + 360) % 360
  const L = (q + 1.915 * Math.sin(g * rad) + 0.02 * Math.sin(2 * g * rad)) * rad
  const e = (23.439 - 0.00000036 * d) * rad
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24
  const ha = ((gmst + lon / 15) * 15 * rad - ra) // local hour angle
  const phi = lat * rad
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha))
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha))
  return { elevation: el / rad, azimuth: ((az / rad) % 360 + 360) % 360 }
}

/**
 * Scene orientation: the art-directed golden-hour sun (looks.ts) comes from
 * the city's west, so a real evening sun lights the billboard the way the
 * look was designed; morning light comes from the opposite side.
 */
const WEST = Math.atan2(-0.3, 0.95)
function sceneDir(elevation: number, azimuth: number): V3 {
  const t = WEST + ((azimuth - 270) * Math.PI) / 180
  const el = (elevation * Math.PI) / 180
  return norm([Math.cos(t) * Math.cos(el), Math.sin(el), Math.sin(t) * Math.cos(el)])
}
/** a high, cool moon on the opposite side for night-time shading and shadows */
const MOON_DIR: V3 = norm([-0.45, 0.78, 0.43])

// ---------------------------------------------------------------------------
// Keyframes, by sun elevation (degrees). Evening and morning differ near the
// horizon (warm golden vs. softer pink dawn).
// ---------------------------------------------------------------------------
type Key = Omit<DayLook, 'keyDir' | 'sunDir' | 'phase' | 'elevation' | 'label' | 'tint' | 'road' | 'weather' | 'cover' | 'rain' | 'fogAmount' | 'wet' | 'lightning' | 'windMs' | 'temperatureC'>
const extra = { cloudLit: [1.3, 0.55, 0.32] as [number, number, number], cloudShade: [0.38, 0.12, 0.32] as [number, number, number] }

const NIGHT: Key = {
  sky: { zenith: [0.008, 0.012, 0.04], upper: [0.02, 0.03, 0.09], mid: [0.07, 0.06, 0.15], horizon: [0.3, 0.14, 0.2] },
  sunColor: '#9fb3ff',
  sunIntensity: 0.35,
  hemi: ['#4a5a9a', '#141018', 0.5],
  fill: ['#c25aa0', 0.38],
  fog: ['#140c22', 0.0058],
  envIntensity: 0.75,
  exposure: 1.04,
  bloom: 0.62,
  bloomThreshold: 1.12,
  windows: 1.7,
  lamps: 1,
  stars: 1,
  cloudLit: [0.16, 0.12, 0.22],
  cloudShade: [0.05, 0.04, 0.09],
  ground: [0.07, 0.04, 0.09],
}
const BLUE_HOUR: Key = {
  sky: { zenith: [0.03, 0.05, 0.16], upper: [0.1, 0.11, 0.3], mid: [0.4, 0.2, 0.42], horizon: [1.05, 0.44, 0.3] },
  sunColor: '#ff8a5c',
  sunIntensity: 0.7,
  hemi: ['#6a6ab0', '#3a1c22', 0.62],
  fill: ['#ff6aa8', 0.5],
  fog: ['#2c1734', 0.0056],
  envIntensity: 0.85,
  exposure: 1.0,
  bloom: 0.55,
  bloomThreshold: 1.1,
  windows: 1.4,
  lamps: 1,
  stars: 0.25,
  cloudLit: [0.95, 0.42, 0.36],
  cloudShade: [0.22, 0.1, 0.24],
  ground: [0.2, 0.09, 0.18],
}
const golden = LOOKS.golden
const GOLDEN: Key = { ...golden, lamps: 0.25, stars: 0, ...extra, ground: [0.29, 0.13, 0.28] }
const DAWN: Key = {
  ...GOLDEN,
  sky: { zenith: [0.12, 0.2, 0.46], upper: [0.42, 0.46, 0.72], mid: [1.0, 0.7, 0.66], horizon: [1.45, 0.86, 0.58] },
  sunColor: '#ffcf9e',
  sunIntensity: 3.3,
  hemi: ['#b6c4ea', '#8a6a5a', 0.95],
  fill: ['#ffc2c8', 0.35],
  fog: ['#c6a6aa', 0.0042],
  windows: 0.75,
  lamps: 0.45,
  cloudLit: [1.35, 0.78, 0.62],
  cloudShade: [0.48, 0.32, 0.46],
  ground: [0.34, 0.22, 0.3],
}
const AFTERNOON: Key = {
  sky: { zenith: [0.1, 0.25, 0.62], upper: [0.32, 0.5, 0.86], mid: [0.66, 0.76, 0.92], horizon: [1.0, 0.92, 0.84] },
  sunColor: '#fff0d6',
  sunIntensity: 4.2,
  hemi: ['#bcd4f2', '#8a6a4a', 1.1],
  fill: ['#ffd8c8', 0.25],
  fog: ['#bcc6d4', 0.0028],
  envIntensity: 1.0,
  exposure: 0.98,
  bloom: 0.26,
  bloomThreshold: 1.6,
  windows: 0.32,
  lamps: 0,
  stars: 0,
  cloudLit: [1.25, 1.2, 1.15],
  cloudShade: [0.66, 0.68, 0.76],
  ground: [0.42, 0.42, 0.46],
}
const NOON: Key = {
  ...AFTERNOON,
  sky: { zenith: [0.08, 0.24, 0.66], upper: [0.28, 0.5, 0.9], mid: [0.58, 0.74, 0.95], horizon: [0.9, 0.93, 0.96] },
  sunColor: '#fff7ea',
  sunIntensity: 4.5,
  hemi: ['#c7dcf5', '#8c7458', 1.2],
  fog: ['#c3ccd8', 0.0026],
  bloom: 0.22,
  bloomThreshold: 1.7,
  windows: 0.25,
}

const EVENING_KEYS: [number, Key][] = [[-18, NIGHT], [-9, NIGHT], [-3.5, BLUE_HOUR], [3, GOLDEN], [16, AFTERNOON], [50, NOON]]
const MORNING_KEYS: [number, Key][] = [[-18, NIGHT], [-9, NIGHT], [-3.5, BLUE_HOUR], [3, DAWN], [16, AFTERNOON], [50, NOON]]

// ---------------------------------------------------------------------------
// blending
// ---------------------------------------------------------------------------
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerp3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
// blend colours in linear light, like THREE.Color.lerp after set(hex)
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)
const hexLin = (h: string): V3 => [1, 3, 5].map((i) => toLin(parseInt(h.slice(i, i + 2), 16) / 255)) as V3
const lerpHex = (a: string, b: string, t: number) =>
  '#' +
  lerp3(hexLin(a), hexLin(b), t)
    .map((c) => Math.round(clamp01(toSrgb(c)) * 255).toString(16).padStart(2, '0'))
    .join('')
const smooth = (t: number) => t * t * (3 - 2 * t)

function blend(a: Key, b: Key, t: number): Key {
  return {
    sky: {
      zenith: lerp3(a.sky.zenith, b.sky.zenith, t),
      upper: lerp3(a.sky.upper, b.sky.upper, t),
      mid: lerp3(a.sky.mid, b.sky.mid, t),
      horizon: lerp3(a.sky.horizon, b.sky.horizon, t),
    },
    sunColor: lerpHex(a.sunColor, b.sunColor, t),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, t),
    hemi: [lerpHex(a.hemi[0], b.hemi[0], t), lerpHex(a.hemi[1], b.hemi[1], t), lerp(a.hemi[2], b.hemi[2], t)],
    fill: [lerpHex(a.fill[0], b.fill[0], t), lerp(a.fill[1], b.fill[1], t)],
    fog: [lerpHex(a.fog[0], b.fog[0], t), lerp(a.fog[1], b.fog[1], t)],
    envIntensity: lerp(a.envIntensity, b.envIntensity, t),
    exposure: lerp(a.exposure, b.exposure, t),
    bloom: lerp(a.bloom, b.bloom, t),
    bloomThreshold: lerp(a.bloomThreshold, b.bloomThreshold, t),
    windows: lerp(a.windows, b.windows, t),
    lamps: lerp(a.lamps, b.lamps, t),
    stars: lerp(a.stars, b.stars, t),
    cloudLit: lerp3(a.cloudLit, b.cloudLit, t),
    cloudShade: lerp3(a.cloudShade, b.cloudShade, t),
    ground: lerp3(a.ground, b.ground, t),
  }
}

function phaseOf(elevation: number, morning: boolean): DayLook['phase'] {
  if (elevation < -6) return 'night'
  if (elevation < 1) return morning ? 'dawn' : 'dusk'
  if (elevation < 10) return morning ? 'dawn' : 'golden'
  if (elevation < 30) return morning ? 'morning' : 'afternoon'
  return 'noon'
}

const NO_WEATHER = { weather: 'clear' as WeatherKind, cover: 0.05, rain: 0, fogAmount: 0, wet: 0, lightning: false, windMs: 2, temperatureC: null }

/**
 * Weather on top of the time of day: overcast skies take the sun's strength
 * and turn the sky grey; rain and fog thicken the haze; lamps and headlights
 * come on in a dark storm; wet streets reflect more.
 */
export function applyWeather(l: DayLook, w: Weather): DayLook {
  const day = clamp01((l.elevation + 6) / 16)
  const heavy = clamp01((w.cover - 0.3) / 0.7)
  const grey = (c: V3, amount: number, level: number): V3 => {
    const y = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15
    return lerp3(c, [y * level, y * level * 1.02, y * level * 1.08], amount)
  }
  const fogTo = lerpHex('#1a1822', '#98a1ac', day)
  const fogMix = clamp01(Math.max(w.rain * 0.6, w.fog * 0.85, heavy * 0.35))
  return {
    ...l,
    sunIntensity: l.sunIntensity * (1 - 0.8 * heavy) * (1 - 0.35 * w.fog),
    hemi: [lerpHex(l.hemi[0], '#aab2be', heavy * 0.55 * day), l.hemi[1], l.hemi[2] * (1 + 0.15 * heavy * day)],
    fill: [l.fill[0], l.fill[1] * (1 - 0.4 * heavy)],
    fog: [lerpHex(l.fog[0], fogTo, fogMix), l.fog[1] * (1 + 0.9 * w.rain + 2.4 * w.fog + 0.4 * heavy)],
    exposure: l.exposure * (1 - 0.06 * heavy * day),
    envIntensity: l.envIntensity * (1 + 0.35 * w.wet),
    sky: {
      zenith: grey(l.sky.zenith, heavy * 0.75, 0.9),
      upper: grey(l.sky.upper, heavy * 0.75, 0.95),
      mid: grey(l.sky.mid, heavy * 0.7, 1.0),
      horizon: grey(l.sky.horizon, heavy * 0.65, 1.0),
    },
    cloudLit: lerp3(l.cloudLit, lerp3([0.14, 0.14, 0.18], [0.86, 0.88, 0.92], day), heavy * 0.8),
    cloudShade: lerp3(l.cloudShade, lerp3([0.05, 0.05, 0.07], [0.44, 0.46, 0.52], day), heavy * 0.8),
    lamps: Math.max(l.lamps, Math.min(0.8, 0.35 * heavy + 0.45 * w.rain + 0.45 * w.fog)),
    windows: l.windows * (1 + 0.6 * heavy * day),
    stars: l.stars * (1 - w.cover),
    weather: w.kind,
    cover: w.cover,
    rain: w.rain,
    fogAmount: w.fog,
    wet: w.wet,
    lightning: w.lightning,
    windMs: w.windMs,
    temperatureC: w.temperatureC,
  }
}

export function lookForSun(elevation: number, azimuth: number): DayLook {
  const morning = azimuth < 180
  const keys = morning ? MORNING_KEYS : EVENING_KEYS
  let k: Key = keys[keys.length - 1][1]
  if (elevation <= keys[0][0]) k = keys[0][1]
  else
    for (let i = 1; i < keys.length; i++) {
      if (elevation <= keys[i][0]) {
        const t = smooth((elevation - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))
        k = blend(keys[i - 1][1], keys[i][1], t)
        break
      }
    }
  const sun = sceneDir(elevation, azimuth)
  // key light: the sun by day, crossfading to the moon below the horizon
  const m = smooth(clamp01((-elevation - 2) / 6))
  const keyDir = norm(lerp3(sceneDir(Math.max(elevation, 2), azimuth), MOON_DIR, m))
  return {
    ...k,
    label: 'Live · Dhaka',
    tint: golden.tint,
    road: golden.road,
    sunDir: sun,
    keyDir,
    phase: phaseOf(elevation, morning),
    elevation,
    ...NO_WEATHER,
  }
}

/** A fixed preset (?look=) in DayLook form, with lamps fully on as before. */
function staticLook(l: Look): DayLook {
  const d = norm(l.sunDir)
  return {
    ...l,
    lamps: 1,
    stars: 0,
    ...extra,
    ground: [0.29, 0.13, 0.28],
    keyDir: d,
    sunDir: d,
    phase: 'golden',
    elevation: Math.asin(d[1]) * (180 / Math.PI),
    ...NO_WEATHER,
  }
}

// ---------------------------------------------------------------------------
// clock + overrides
// ---------------------------------------------------------------------------
const NAMED: Record<string, [number, number]> = {
  // [elevation, azimuth]
  night: [-25, 300],
  dawn: [2, 110],
  morning: [22, 120],
  noon: [62, 180],
  afternoon: [26, 235],
  golden: [5, 245],
  dusk: [-4, 250],
}

const params = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)
const lookParam = params.get('look')
const timeParam = params.get('time')
const timelapse = Math.max(1, Number(params.get('timelapse') ?? 1) || 1)
const startedAt = Date.now()

/** Dhaka clock time "HH:MM" for a given moment. */
export function dhakaClock(date: Date): string {
  return date.toLocaleTimeString('en-US', { timeZone: DHAKA.tz, hour: 'numeric', minute: '2-digit' })
}

/** "now" as the city sees it (honours ?time=HH:MM and ?timelapse=). */
export function cityNow(): Date {
  if (timeParam && /^\d{1,2}:\d{2}$/.test(timeParam)) {
    const [h, m] = timeParam.split(':').map(Number)
    // today's date in Dhaka, at that local time (Dhaka is UTC+6, no DST)
    const today = new Date().toLocaleDateString('en-CA', { timeZone: DHAKA.tz })
    return new Date(`${today}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+06:00`)
  }
  return new Date(startedAt + (Date.now() - startedAt) * timelapse)
}

function timeLook(date: Date): DayLook {
  if (lookParam && lookParam in LOOKS) return staticLook(LOOKS[lookParam])
  if (timeParam && timeParam in NAMED) return lookForSun(...NAMED[timeParam])
  const { elevation, azimuth } = sunPosition(date)
  return lookForSun(elevation, azimuth)
}

export function computeLook(date = cityNow()): DayLook {
  return applyWeather(timeLook(date), getWeather())
}

/** A named fixed moment (?time=night), shown instead of a clock. */
export const namedTime: string | null = timeParam && timeParam in NAMED ? timeParam : null

/** True when the city follows the real clock (no fixed look or time). */
export const isLiveTime = !(lookParam && lookParam in LOOKS) && !(timeParam && (timeParam in NAMED || /^\d{1,2}:\d{2}$/.test(timeParam)))

// ---------------------------------------------------------------------------
// shared store: one current look for the whole scene
// ---------------------------------------------------------------------------
type Listener = (l: DayLook) => void
let current: DayLook = computeLook()
const listeners = new Set<Listener>()
let timer: ReturnType<typeof setInterval> | null = null
let weatherHooked = false

export function getDayLook(): DayLook {
  return current
}

export function subscribeDayLook(fn: Listener): () => void {
  listeners.add(fn)
  if (!weatherHooked && typeof window !== 'undefined') {
    // new weather: update the look right away instead of at the next tick
    weatherHooked = true
    subscribeWeather(() => {
      current = computeLook()
      listeners.forEach((l) => l(current))
    })
  }
  if (!timer && typeof window !== 'undefined') {
    // the sun moves ~0.25° a minute; with a timelapse, update more often
    const every = timelapse > 1 ? 250 : 20_000
    timer = setInterval(() => {
      current = computeLook()
      listeners.forEach((l) => l(current))
    }, every)
  }
  return () => {
    listeners.delete(fn)
    if (!listeners.size && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}
