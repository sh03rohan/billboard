import { Suspense, useState } from 'react'
import { Canvas, type ThreeEvent } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import type { BillboardPresenter } from '../billboard/presenter'
import { Atmosphere } from './Atmosphere'
import { Rain } from './Rain'
import { useDayLook, useDayLookEffect } from './useDayLook'
import { setWindowLevel } from './buildingKit'
import { Billboard3D, type TimerSource } from './Billboard3D'
import { CameraRig } from './CameraRig'
import { City } from './City'
import { Bloom } from './Effects'
import { MainBuilding } from './MainBuilding'
import { Palms, PlazaFurniture, StreetLights, TrafficSignals } from './StreetProps'
import { Traffic } from './Traffic'
import { Pedestrians } from './Pedestrians'
import type { QualitySettings } from './quality'

export interface CitySceneProps {
  presenter: BillboardPresenter
  timer: React.RefObject<TimerSource>
  quality: QualitySettings
  reducedMotion: boolean
  paused: boolean
  resetSignal: number
  onScreenClick?: (e: ThreeEvent<MouseEvent>) => void
  onInteract?: () => void
  onReady?: () => void
}

export function CityScene({
  presenter,
  timer,
  quality,
  reducedMotion,
  paused,
  resetSignal,
  onScreenClick,
  onInteract,
  onReady,
}: CitySceneProps) {
  const day = useDayLook()
  useDayLookEffect((l) => setWindowLevel(l.windows))
  const [dprScale, setDprScale] = useState(1)
  const [bloom, setBloom] = useState(quality.bloom)
  // adaptive scaling may lower resolution, but never below 0.85x (text on the
  // billboard turns to mush below that)
  const dpr: [number, number] = [Math.max(0.85, quality.dpr[0] * dprScale), Math.max(0.85, quality.dpr[1] * dprScale)]

  return (
    <Canvas
      className="!fixed inset-0"
      shadows={quality.shadows ? { type: THREE.PCFSoftShadowMap } : false}
      dpr={dpr}
      frameloop={paused ? 'never' : 'always'}
      gl={{ antialias: !quality.bloom, powerPreference: 'high-performance', alpha: false, stencil: false }}
      camera={{ fov: 40, near: 1, far: 2400, position: [80, 40, 90] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping
        gl.setClearColor('#120817')
        onReady?.()
      }}
      role="img"
      aria-label="3D city street with the VICEBOARD curved LED billboard"
    >
      <PerformanceMonitor
        onDecline={() => {
          setDprScale((s) => Math.max(0.6, s - 0.2))
          if (quality.tier !== 'high') setBloom(false)
        }}
        onIncline={() => setDprScale((s) => Math.min(1, s + 0.1))}
      />
      <Atmosphere shadows={quality.shadows} clouds={quality.tier !== 'low'} />
      <Suspense fallback={null}>
        <City skyline={quality.skyline} />
        <MainBuilding />
        <Billboard3D presenter={presenter} timer={timer} onScreenClick={onScreenClick} />
        <Palms count={quality.palms} reducedMotion={reducedMotion} />
        <StreetLights />
        <TrafficSignals />
        <PlazaFurniture />
        <Pedestrians count={quality.pedestrians} />
        <Traffic count={reducedMotion ? Math.ceil(quality.cars / 2) : quality.cars} physicalPaint={quality.physicalPaint} />
        <Rain count={quality.tier === 'high' ? 9000 : quality.tier === 'medium' ? 6000 : 3000} />
      </Suspense>
      <CameraRig resetSignal={resetSignal} reducedMotion={reducedMotion} onInteract={onInteract} />
      {bloom && <Bloom strength={quality.tier === 'high' ? day.bloom : day.bloom * 0.85} threshold={day.bloomThreshold} radius={0.6} samples={quality.tier === 'high' ? 4 : 2} />}
    </Canvas>
  )
}
