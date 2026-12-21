import * as THREE from 'three'

/**
 * Art-direction presets: lighting, sky, fog, facade tint, street wetness and
 * glow. Geometry and the billboard are identical across looks.
 * Pick one with ?look=<key>; "golden" is the default (chosen art direction),
 * "current" is the earlier dusk look.
 */
export interface Look {
  label: string
  sky: { zenith: [number, number, number]; upper: [number, number, number]; mid: [number, number, number]; horizon: [number, number, number] }
  sunDir: [number, number, number]
  sunColor: string
  sunIntensity: number
  hemi: [string, string, number]
  fill: [string, number]
  fog: [string, number]
  envIntensity: number
  exposure: number
  bloom: number
  /** luminance above which the glow pass kicks in */
  bloomThreshold: number
  /** multiplier applied to facade albedo per style */
  tint: Partial<Record<'glass' | 'deco' | 'resi' | 'tower' | 'storefront', string>>
  /** lit-window brightness multiplier */
  windows: number
  road: { roughness: number; env: number }
}

export const LOOKS: Record<string, Look> = {
  current: {
    label: 'Dusk (previous)',
    sky: { zenith: [0.045, 0.03, 0.13], upper: [0.24, 0.07, 0.3], mid: [0.72, 0.17, 0.38], horizon: [1.25, 0.46, 0.22] },
    sunDir: [0.9, 0.13, -0.55],
    sunColor: '#ffa860',
    sunIntensity: 3.6,
    hemi: ['#8f7fc4', '#6a3a22', 1.05],
    fill: ['#ff6fb5', 0.65],
    fog: ['#4b2148', 0.0052],
    envIntensity: 0.85,
    exposure: 1.0,
    bloom: 0.6,
    bloomThreshold: 1.0,
    tint: {},
    windows: 1,
    road: { roughness: 0.92, env: 0.5 },
  },
  // A: warm, sunlit, high-contrast — late golden hour by the sea
  golden: {
    label: 'A · Golden Hour',
    sky: { zenith: [0.07, 0.17, 0.42], upper: [0.3, 0.42, 0.66], mid: [1.05, 0.62, 0.42], horizon: [1.7, 0.92, 0.42] },
    sunDir: [0.95, 0.2, -0.3],
    sunColor: '#ffc27a',
    sunIntensity: 4.0,
    hemi: ['#a9c2e6', '#8a5a3a', 0.95],
    fill: ['#ffb3a0', 0.35],
    fog: ['#b88a82', 0.0034],
    envIntensity: 1.0,
    exposure: 0.98,
    bloom: 0.32,
    bloomThreshold: 1.35,
    tint: { tower: '#f4e6da', deco: '#fff6ee', resi: '#fff2e4', glass: '#d8ecff' },
    windows: 0.55,
    road: { roughness: 0.85, env: 0.55 },
  },
  // B: blue hour after rain — dark sky, wet reflective streets, neon does the lighting
  neon: {
    label: 'B · Neon Night',
    sky: { zenith: [0.012, 0.014, 0.06], upper: [0.05, 0.04, 0.16], mid: [0.26, 0.07, 0.28], horizon: [0.75, 0.2, 0.22] },
    sunDir: [0.9, 0.06, -0.55],
    sunColor: '#ff7a50',
    sunIntensity: 1.2,
    hemi: ['#3a3d90', '#120812', 0.45],
    fill: ['#ff3d9a', 1.0],
    fog: ['#170c24', 0.0068],
    envIntensity: 1.2,
    exposure: 0.92,
    bloom: 0.85,
    bloomThreshold: 1.0,
    tint: { tower: '#6f6a8c', deco: '#80708e', resi: '#6c6880', glass: '#5c6c90' },
    windows: 2.4,
    road: { roughness: 0.32, env: 1.6 },
  },
  // C: soft pastel haze — dreamy, airy, lighter overall
  pastel: {
    label: 'C · Pastel Haze',
    sky: { zenith: [0.32, 0.3, 0.62], upper: [0.72, 0.52, 0.78], mid: [1.1, 0.64, 0.66], horizon: [1.45, 0.86, 0.6] },
    sunDir: [0.9, 0.16, -0.45],
    sunColor: '#ffd6aa',
    sunIntensity: 3.2,
    hemi: ['#d2b8ec', '#a87862', 1.35],
    fill: ['#ffb6d6', 0.45],
    fog: ['#c792ad', 0.0062],
    envIntensity: 1.05,
    exposure: 1.04,
    bloom: 0.45,
    bloomThreshold: 1.15,
    tint: { tower: '#fff0f6', deco: '#ffeaf2', resi: '#fff0ea', glass: '#e8e4ff' },
    windows: 0.8,
    road: { roughness: 0.8, env: 0.6 },
  },
}

export const LOOK_KEY: string = (() => {
  if (typeof window === 'undefined') return 'golden'
  const k = new URLSearchParams(window.location.search).get('look') ?? 'golden'
  return k in LOOKS ? k : 'golden'
})()

export const look: Look = LOOKS[LOOK_KEY]
export const lookSunDir = new THREE.Vector3(...look.sunDir).normalize()
