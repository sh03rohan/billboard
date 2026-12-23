import { useEffect, useRef, useState } from 'react'
import type { BillboardPresenter } from '../billboard/presenter'
import type { TimerSource } from '../scene/Billboard3D'
import type { QualitySettings } from '../scene/quality'
import { createCity, type CityApi, type CityView } from './engine.js'

const VIEWS: { id: CityView; label: string }[] = [
  { id: 'site', label: 'Billboard' },
  { id: 'street', label: 'Street' },
  { id: 'ride', label: 'Rickshaw' },
]

export interface DhakaSceneProps {
  presenter: BillboardPresenter
  timer: React.RefObject<TimerSource>
  quality: QualitySettings
  reducedMotion: boolean
  paused: boolean
  resetSignal: number
  onScreenClick?: () => void
  onInteract?: () => void
  onReady?: () => void
  /** the device can't run it: show the classic city */
  onFallback: () => void
  /** filled while the city is mounted: takes a picture of it for sharing */
  snapshot?: React.RefObject<CityApi['snapshot'] | null>
}

/** Mounts the realistic Dhaka street and its two small controls (view, sound). */
export function DhakaScene({ presenter, timer, quality, reducedMotion, paused, resetSignal, snapshot, ...cb }: DhakaSceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const city = useRef<CityApi | null>(null)
  const cbs = useRef(cb)
  useEffect(() => {
    cbs.current = cb
  })
  const [full, setFull] = useState(false)
  const [view, setView] = useState<CityView>('site')
  const [sound, setSound] = useState<'off' | 'loading' | 'on' | 'blocked' | 'failed'>('off')

  useEffect(() => {
    if (!host.current) return
    let api: CityApi
    try {
      api = createCity({
        host: host.current,
        presenter,
        timer,
        tier: quality.tier,
        reducedMotion,
        onReady: () => cbs.current.onReady?.(),
        onFull: () => setFull(true),
        onScreenClick: () => cbs.current.onScreenClick?.(),
        onInteract: () => cbs.current.onInteract?.(),
        onError: () => cbs.current.onFallback(),
      })
    } catch (e) {
      console.error(e)
      cbs.current.onFallback()
      return
    }
    city.current = api
    if (snapshot) snapshot.current = api.snapshot
    if (import.meta.env.DEV) (window as unknown as { __city?: CityApi }).__city = api
    return () => {
      city.current = null
      if (snapshot) snapshot.current = null
      api.dispose()
    }
  }, [presenter, timer, quality.tier, reducedMotion, snapshot])

  useEffect(() => city.current?.setPaused(paused), [paused])

  const show = (v: CityView) => {
    setView(v)
    city.current?.setView(v)
  }
  const firstReset = useRef(resetSignal)
  useEffect(() => {
    if (resetSignal === firstReset.current) return
    firstReset.current = resetSignal
    setView('site')
    city.current?.setView('site')
  }, [resetSignal])

  // the button tells the truth: phones can keep audio blocked until another tap
  useEffect(() => {
    if (sound !== 'on' && sound !== 'blocked') return
    const id = setInterval(() => {
      const s = city.current?.sfx
      if (s?.on) setSound(s.level()[2] === 'running' ? 'on' : 'blocked')
    }, 500)
    return () => clearInterval(id)
  }, [sound])

  const toggleSound = async () => {
    const s = city.current?.sfx
    if (!s) return
    if (s.on) {
      s.stop()
      setSound('off')
      return
    }
    setSound('loading')
    try {
      await s.start() // must begin inside the tap
      setSound('on')
    } catch (e) {
      console.error(e)
      setSound('failed')
    }
  }
  const soundLabel = { off: 'Sound off', loading: 'Loading sound', on: 'Sound on', blocked: 'Tap for sound', failed: 'Sound failed, retry' }[sound]

  return (
    <>
      <div ref={host} className="fixed inset-0" role="img" aria-label="3D Dhaka street corner with the KisuMisu curved LED billboard, traffic and people" />
      <div
        className={`fixed left-4 z-20 flex flex-col items-start gap-2 transition-opacity duration-500 sm:left-6 ${full && !paused ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        style={{ bottom: 'calc(max(1rem, env(safe-area-inset-bottom)) + 4rem)' }}
      >
        <button type="button" onClick={toggleSound} aria-pressed={sound === 'on'} className="glass flex h-11 items-center gap-2 rounded-full px-4 text-xs font-bold text-white/85 hover:text-white">
          <span className={`h-2 w-2 rounded-full ${sound === 'on' ? 'animate-pulse bg-ember-400' : 'bg-white/35'}`} />
          {soundLabel}
        </button>
        <div className="glass flex rounded-full p-1" role="group" aria-label="Camera">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => show(v.id)}
              aria-pressed={view === v.id}
              className={`h-9 rounded-full px-3 text-xs font-bold ${view === v.id ? 'bg-ember-400 text-ink-950' : 'text-white/75 hover:text-white'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
