import type { QualityTier } from '../scene/quality'

/**
 * Which city to show. The realistic Dhaka street needs WebGL 2 and a
 * reasonably capable device; everything else keeps the lighter classic city.
 * ?city=dhaka or ?city=classic forces one (for testing).
 */
export function wantsDhaka(tier: QualityTier): boolean {
  const forced = new URLSearchParams(window.location.search).get('city')
  if (forced === 'classic') return false
  if (!('DecompressionStream' in window) || !document.createElement('canvas').getContext('webgl2')) return false
  if (forced === 'dhaka') return true
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  if (nav.connection?.saveData) return false
  return tier !== 'low' || ((nav.hardwareConcurrency ?? 4) > 3 && (nav.deviceMemory ?? 4) > 2)
}
