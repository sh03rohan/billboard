export type QualityTier = 'low' | 'medium' | 'high'

export interface QualitySettings {
  tier: QualityTier
  dpr: [number, number]
  shadows: boolean
  bloom: boolean
  cars: number
  pedestrians: number
  palms: number
  skyline: number
  physicalPaint: boolean
}

export function detectTier(): QualityTier {
  if (typeof window === 'undefined') return 'medium'
  const url = new URLSearchParams(window.location.search).get('quality')
  if (url === 'low' || url === 'medium' || url === 'high') return url
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const small = Math.min(window.innerWidth, window.innerHeight) < 600
  const cores = nav.hardwareConcurrency ?? 4
  const mem = nav.deviceMemory ?? 8
  if (nav.connection?.saveData) return 'low'
  if ((coarse && small) || cores <= 2 || mem <= 2) return 'low'
  if (coarse || cores <= 4 || mem <= 4) return 'medium'
  return 'high'
}

export function qualitySettings(tier: QualityTier): QualitySettings {
  switch (tier) {
    case 'low':
      return { tier, dpr: [1, 1.5], shadows: false, bloom: false, cars: 10, pedestrians: 10, palms: 10, skyline: 30, physicalPaint: false }
    case 'medium':
      return { tier, dpr: [1, 1.75], shadows: false, bloom: true, cars: 18, pedestrians: 20, palms: 16, skyline: 48, physicalPaint: false }
    default:
      return { tier, dpr: [1, 2], shadows: true, bloom: true, cars: 28, pedestrians: 34, palms: 22, skyline: 70, physicalPaint: true }
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}
