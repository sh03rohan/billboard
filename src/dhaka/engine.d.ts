import type { BillboardPresenter } from '../billboard/presenter'
import type { LedUniforms } from '../billboard/ledMaterial'
import type { TimerSource } from '../scene/Billboard3D'
import type { QualityTier } from '../scene/quality'

/** camera around the billboard: angles in degrees, distance in metres, field of view in degrees */
export interface FilmPose {
  az: number
  po: number
  d: number
  f: number
}
export interface CityFilm {
  frame(dt: number, pose: FilmPose): HTMLCanvasElement
  readonly rain: number
  end(): void
}

export type CityView = 'site' | 'street' | 'ride'

export interface CityApi {
  readonly loaded: boolean
  readonly full: boolean
  readonly view: CityView
  readonly sfx: { readonly on: boolean; preload(): Promise<void>; start(): Promise<void>; stop(): void; level(): [number, number, string] }
  /** a still of the billboard, or null while the city is still loading */
  snapshot(width: number, height: number, led?: LedUniforms): HTMLCanvasElement | null
  /** takes over the picture to render a video frame by frame; null until the whole city has loaded */
  film(width: number, height: number, led: LedUniforms): CityFilm | null
  setPaused(paused: boolean): void
  setView(view: CityView): void
  dispose(): void
  readonly debug: unknown
}

export function createCity(options: {
  host: HTMLElement
  presenter: BillboardPresenter
  timer: { readonly current: TimerSource }
  tier: QualityTier
  reducedMotion: boolean
  /** billboard and nearby street are on screen */
  onReady?: () => void
  /** traffic, people and distant blocks have arrived */
  onFull?: () => void
  onScreenClick?: () => void
  onInteract?: () => void
  onError?: (e: unknown) => void
}): CityApi
