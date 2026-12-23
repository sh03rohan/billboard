import type { BillboardPresenter } from '../billboard/presenter'
import type { TimerSource } from '../scene/Billboard3D'
import type { QualityTier } from '../scene/quality'

export type CityView = 'site' | 'street' | 'ride'

export interface CityApi {
  readonly loaded: boolean
  readonly full: boolean
  readonly view: CityView
  readonly sfx: { readonly on: boolean; preload(): Promise<void>; start(): Promise<void>; stop(): void; level(): [number, number, string] }
  /** a still of the billboard, or null while the city is still loading */
  snapshot(width: number, height: number): HTMLCanvasElement | null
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
