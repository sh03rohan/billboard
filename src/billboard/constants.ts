import { CornerPath } from './geometry'
import type { CustomField } from '../lib/types'

// ---- Physical billboard (world units ≈ metres) ------------------------------
export const FACADE_RADIUS = 5 // rounded corner radius of the main building
export const SCREEN_OFFSET = 0.55 // LED surface stands proud of the facade
export const SCREEN_RADIUS = FACADE_RADIUS + SCREEN_OFFSET
export const SCREEN_FLAT = 9 // straight run on each side of the corner
export const SCREEN_BOTTOM = 14
export const SCREEN_HEIGHT = 8
export const SCREEN_TOP = SCREEN_BOTTOM + SCREEN_HEIGHT

export const screenPath = new CornerPath(SCREEN_RADIUS, SCREEN_FLAT)
export const SCREEN_LENGTH = screenPath.length
export const SCREEN_ASPECT = SCREEN_LENGTH / SCREEN_HEIGHT

// Dedicated timer panel under the screen, centred on the corner.
export const TIMER_WIDTH = 13.5
export const TIMER_HEIGHT = 2.1
export const TIMER_TOP = SCREEN_BOTTOM - 0.6
export const TIMER_BOTTOM = TIMER_TOP - TIMER_HEIGHT

/** World-space point the camera orbits around (centre of the screen). */
export const BILLBOARD_FOCUS = (() => {
  const p = screenPath.at(screenPath.mid)
  return [p.x * 0.6, SCREEN_BOTTOM + SCREEN_HEIGHT * 0.38, p.z * 0.6] as const
})()

// ---- Content canvas -----------------------------------------------------------
export const OVERLAY_W = 2048
export const OVERLAY_H = Math.round(OVERLAY_W / SCREEN_ASPECT)
export const TIMER_CANVAS_W = 1536
export const TIMER_CANVAS_H = Math.round(TIMER_CANVAS_W / (TIMER_WIDTH / TIMER_HEIGHT))

// The span of the canvas (u) that lies on the curved corner.
export const ARC_U0 = SCREEN_FLAT / SCREEN_LENGTH
export const ARC_U1 = 1 - ARC_U0

// ---- Content model ------------------------------------------------------------
export interface BillboardMedia {
  type: 'image' | 'video'
  url: string
  posterUrl?: string | null
}

/** Everything the presenter needs; used for live ads and for editor previews. */
export interface BillboardContent {
  key: string // changes whenever the content changes
  title: string
  description: string
  custom_fields: CustomField[]
  cta_text: string
  website_url: string | null
  contact_info: string | null
  info_display_seconds: number
  /** Video ads: reveal the text after the video (default) or before it. */
  info_position?: 'after' | 'before'
  media: BillboardMedia | null
  /** System "available" screen shown when no advertisement is live. */
  house?: boolean
}

export const FONT_DISPLAY = `'Anton', 'VB Taka', 'Hind Siliguri', 'Impact', sans-serif`
export const FONT_BODY = `'Manrope Variable', 'VB Taka', 'Hind Siliguri', 'Segoe UI', system-ui, sans-serif`
export const FONT_MONO = `'JetBrains Mono Variable', ui-monospace, 'SFMono-Regular', monospace`

export const AMBER = '#ffad3b'
export const AMBER_DEEP = '#ff7a1a'
