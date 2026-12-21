/**
 * City block layout (plan view, metres). The main tower's rounded corner is
 * centred on the origin; two avenues cross in front of it:
 *   Avenue A runs along x (between z = ROAD_A0 and ROAD_A1)
 *   Avenue B runs along z (between x = ROAD_B0 and ROAD_B1)
 * The camera looks at the tower from the plaza on the opposite corner.
 */
export const ROAD_A0 = 9
export const ROAD_A1 = 23
export const ROAD_B0 = 9
export const ROAD_B1 = 23
export const ROAD_W = ROAD_A1 - ROAD_A0
export const CURB_H = 0.16
export const WORLD = 320 // half-size of the ground

/** Stop lines, just outside the crosswalks around the intersection. */
export const STOP_NEAR = 4.6 // for traffic moving in + direction
export const STOP_FAR = 27.4 // for traffic moving in - direction

export const ROAD_A_CENTER = (ROAD_A0 + ROAD_A1) / 2
export const ROAD_B_CENTER = (ROAD_B0 + ROAD_B1) / 2

/** Lane centre lines (right-hand traffic). */
export const LANES = {
  // along x
  aWest: [ROAD_A0 + 2.1, ROAD_A0 + 5.3], // heading -x
  aEast: [ROAD_A1 - 5.3, ROAD_A1 - 2.1], // heading +x
  // along z
  bNorth: [ROAD_B1 - 5.3, ROAD_B1 - 2.1], // heading -z
  bSouth: [ROAD_B0 + 2.1, ROAD_B0 + 5.3], // heading +z
}

/** Traffic signal timing, shared by the lights and the cars (seconds). */
export const SIGNAL_CYCLE = 24
export type SignalColor = 'green' | 'yellow' | 'red'

/** Deterministic signal state for avenue A ('a') or avenue B ('b'). */
export function signalState(axis: 'a' | 'b', t: number): SignalColor {
  const p = ((t % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE
  // 0–9 A green, 9–11.5 A yellow, 11.5–12 all red, 12–21 B green, 21–23.5 B yellow, 23.5–24 all red
  if (axis === 'a') {
    if (p < 9) return 'green'
    if (p < 11.5) return 'yellow'
    return 'red'
  }
  if (p >= 12 && p < 21) return 'green'
  if (p >= 21 && p < 23.5) return 'yellow'
  return 'red'
}
