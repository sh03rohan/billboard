import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { CornerPath, capGeometry, ribbonGeometry } from '../billboard/geometry'
import {
  FACADE_RADIUS,
  SCREEN_BOTTOM,
  SCREEN_FLAT,
  SCREEN_HEIGHT,
  SCREEN_RADIUS,
  SCREEN_TOP,
  TIMER_BOTTOM,
  TIMER_TOP,
  TIMER_WIDTH,
  screenPath,
} from '../billboard/constants'
import { createLedMaterial } from '../billboard/ledMaterial'
import type { BillboardPresenter } from '../billboard/presenter'
import { TimerPainter } from '../billboard/timerPainter'
import { serverNow } from '../lib/time'
import { neonSignTexture } from './textures'

export interface TimerSource {
  updatedAt: string | null
  connected: boolean
}

const BEZEL = 0.38
const CLICK_SLOP_PX = 6
const LIP = 0.32

/**
 * The curved, corner-wrapping LED billboard: screen surface (custom
 * geometry with arc-length UVs), metal frame, amber accent lines, the
 * dedicated Last Updated timer panel and the VICEBOARD crown sign.
 */
export function Billboard3D({
  presenter,
  timer,
  onScreenClick,
  tickPresenter = true,
}: {
  presenter: BillboardPresenter
  timer: React.RefObject<TimerSource>
  onScreenClick?: (e: ThreeEvent<MouseEvent>) => void
  tickPresenter?: boolean
}) {
  const parts = useMemo(() => {
    const len = screenPath.length
    const screen = ribbonGeometry(screenPath, 0, len, SCREEN_BOTTOM, SCREEN_TOP, { arcSegments: 72 })

    const backPath = new CornerPath(SCREEN_RADIUS - 0.14, SCREEN_FLAT)
    const ext = BEZEL
    const back = ribbonGeometry(backPath, -ext, backPath.length + ext, SCREEN_BOTTOM - ext, SCREEN_TOP + ext)

    const inner = new CornerPath(FACADE_RADIUS, SCREEN_FLAT)
    const outer = new CornerPath(SCREEN_RADIUS + LIP, SCREEN_FLAT)
    const s0 = -ext
    const s1 = outer.length + ext
    const yTop = SCREEN_TOP + ext
    const yBot = SCREEN_BOTTOM - ext
    const frameGeos = [
      capGeometry(inner, outer, s0, s1, yTop + 0.28, true),
      capGeometry(inner, outer, s0, s1, yTop, false),
      ribbonGeometry(outer, s0, s1, yTop, yTop + 0.28),
      capGeometry(inner, outer, s0, s1, yBot, true),
      capGeometry(inner, outer, s0, s1, yBot - 0.28, false),
      ribbonGeometry(outer, s0, s1, yBot - 0.28, yBot),
    ]
    const accentPath = new CornerPath(SCREEN_RADIUS + LIP + 0.015, SCREEN_FLAT)
    const accents = [
      ribbonGeometry(accentPath, s0, accentPath.length + ext, yTop + 0.1, yTop + 0.18),
      ribbonGeometry(accentPath, s0, accentPath.length + ext, yBot - 0.18, yBot - 0.1),
    ]

    // end caps
    const capDepth = SCREEN_RADIUS + LIP - FACADE_RADIUS
    const capH = SCREEN_HEIGHT + ext * 2 + 0.56
    const capY = (yTop + 0.28 + yBot - 0.28) / 2
    const endA = { pos: [-SCREEN_FLAT - ext - 0.15, capY, FACADE_RADIUS + capDepth / 2] as const, rot: 0 }
    const endB = { pos: [FACADE_RADIUS + capDepth / 2, capY, -SCREEN_FLAT - ext - 0.15] as const, rot: Math.PI / 2 }

    // timer panel + housing
    const mid = screenPath.mid
    const timerGeo = ribbonGeometry(screenPath, mid - TIMER_WIDTH / 2, mid + TIMER_WIDTH / 2, TIMER_BOTTOM, TIMER_TOP, {
      arcSegments: 72,
    })
    const tHousePath = new CornerPath(SCREEN_RADIUS - 0.1, SCREEN_FLAT)
    const tMid = tHousePath.mid
    const tw = TIMER_WIDTH / 2 + 0.3
    const timerHousing = [
      ribbonGeometry(tHousePath, tMid - tw, tMid + tw, TIMER_BOTTOM - 0.25, TIMER_TOP + 0.25),
      capGeometry(inner, new CornerPath(SCREEN_RADIUS + 0.12, SCREEN_FLAT), mid - tw, mid + tw, TIMER_TOP + 0.25, true),
      capGeometry(inner, new CornerPath(SCREEN_RADIUS + 0.12, SCREEN_FLAT), mid - tw, mid + tw, TIMER_BOTTOM - 0.25, false),
    ]
    // timer accent underline
    const tAccent = ribbonGeometry(
      new CornerPath(SCREEN_RADIUS + 0.02, SCREEN_FLAT),
      mid - TIMER_WIDTH / 2,
      mid + TIMER_WIDTH / 2,
      TIMER_BOTTOM - 0.16,
      TIMER_BOTTOM - 0.1,
    )

    // crown sign position (centre of the corner, slightly proud)
    const c = screenPath.at(mid)
    const sign = { pos: [c.x + c.nx * 0.2, SCREEN_TOP + ext + 1.25, c.z + c.nz * 0.2] as const, rot: Math.PI / 4 }

    return { screen, back, frameGeos, accents, endA, endB, capDepth, capH, timerGeo, timerHousing, tAccent, sign }
  }, [])

  useEffect(
    () => () => {
      parts.screen.dispose()
      parts.back.dispose()
      parts.frameGeos.forEach((g) => g.dispose())
      parts.accents.forEach((g) => g.dispose())
      parts.timerGeo.dispose()
      parts.timerHousing.forEach((g) => g.dispose())
      parts.tAccent.dispose()
    },
    [parts],
  )

  const screenMat = useMemo(() => createLedMaterial(presenter.uniforms), [presenter])
  useEffect(() => () => screenMat.dispose(), [screenMat])

  const frameMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#1d1b22', metalness: 0.85, roughness: 0.3, envMapIntensity: 1.2 }),
    [],
  )
  const accentMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9a2e').multiplyScalar(3), toneMapped: false, fog: false }),
    [],
  )

  // Timer: its own canvas, texture and mesh — independent of ad content.
  const timerPainter = useMemo(() => new TimerPainter(), [])
  const timerTex = useMemo(() => {
    const t = new THREE.CanvasTexture(timerPainter.canvas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }, [timerPainter])
  const timerMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: timerTex,
        toneMapped: false,
        fog: false,
        color: new THREE.Color(1.25, 1.25, 1.25),
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [timerTex],
  )

  const signMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: neonSignTexture('VICEBOARD', '#ff3d9a', `italic 900 150px 'Manrope Variable', sans-serif`),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        color: new THREE.Color(2.2, 2.2, 2.2),
      }),
    [],
  )

  useEffect(
    () => () => {
      frameMat.dispose()
      accentMat.dispose()
      timerTex.dispose()
      timerMat.dispose()
      signMat.dispose()
    },
    [frameMat, accentMat, timerTex, timerMat, signMat],
  )

  const pulse = useRef(0)
  useFrame((_, dt) => {
    if (tickPresenter) presenter.tick(Math.min(dt, 0.1))
    const t = timer.current
    if (timerPainter.update(t?.updatedAt ?? null, serverNow(), { connected: t?.connected ?? false })) {
      timerTex.needsUpdate = true
    }
    pulse.current += dt
    // gentle breathing plus a rare, frame-rate-independent neon flicker
    const slot = Math.floor(pulse.current * 12)
    const flicker = Math.abs(Math.sin(slot * 12.9898) * 43758.5453) % 1 < 0.012 ? -1.1 : 0
    signMat.color.setScalar(2.0 + Math.sin(pulse.current * 2.2) * 0.25 + flicker)
  })

  return (
    <group>
      {/* LED surface */}
      <mesh
        geometry={parts.screen}
        material={screenMat}
        onClick={(e) => {
          // A drag that starts and ends on the screen still fires click; only a
          // pointer that barely moved (mouse or touch) counts as a tap.
          if (e.delta > CLICK_SLOP_PX) return
          onScreenClick?.(e)
        }}
        onPointerOver={() => onScreenClick && (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      />
      {/* frame */}
      <mesh geometry={parts.back} material={frameMat} castShadow receiveShadow />
      {parts.frameGeos.map((g, i) => (
        <mesh key={i} geometry={g} material={frameMat} castShadow receiveShadow />
      ))}
      {parts.accents.map((g, i) => (
        <mesh key={i} geometry={g} material={accentMat} />
      ))}
      {[parts.endA, parts.endB].map((e, i) => (
        <mesh key={i} position={e.pos as unknown as THREE.Vector3Tuple} rotation={[0, e.rot, 0]} material={frameMat} castShadow>
          <boxGeometry args={[0.3, parts.capH, parts.capDepth]} />
        </mesh>
      ))}

      {/* persistent Last Updated timer: separate panel, drawn after the screen */}
      {parts.timerHousing.map((g, i) => (
        <mesh key={i} geometry={g} material={frameMat} receiveShadow />
      ))}
      <mesh geometry={parts.timerGeo} material={timerMat} renderOrder={10} />
      <mesh geometry={parts.tAccent} material={accentMat} />

      {/* crown sign */}
      <group position={parts.sign.pos as unknown as THREE.Vector3Tuple} rotation={[0, parts.sign.rot, 0]}>
        {/* dark backing plate so the neon still reads in daylight */}
        <mesh position={[0, 0, -0.08]} material={frameMat} castShadow>
          <boxGeometry args={[8.6, 1.75, 0.12]} />
        </mesh>
        <mesh material={signMat}>
          <planeGeometry args={[9, 2.25]} />
        </mesh>
      </group>
    </group>
  )
}
