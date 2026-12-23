import type { QualityTier } from '../scene/quality'

const KEY = 'kisumisu.city'

/** ?city=dhaka: keep the realistic city even on a machine that is too slow for it. */
export const forcedDhaka = () => new URLSearchParams(window.location.search).get('city') === 'dhaka'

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
  try {
    if (sessionStorage.getItem(KEY) === 'classic') return false
  } catch {
    /* storage blocked: decide from the device alone */
  }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  if (nav.connection?.saveData) return false
  return tier !== 'low' || ((nav.hardwareConcurrency ?? 4) > 3 && (nav.deviceMemory ?? 4) > 2)
}

/** The device could not keep up: stay on the classic city for this visit. */
export function rememberClassic() {
  try {
    sessionStorage.setItem(KEY, 'classic')
  } catch {
    /* fine: it will be measured again next time */
  }
}
