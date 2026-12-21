import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import gsap from 'gsap'
import { BILLBOARD_FOCUS } from '../billboard/constants'
import { FACADE_RADIUS } from '../billboard/constants'

const DEG = Math.PI / 180

/** Cinematic default framing, expressed around the billboard focus point. */
function defaultView(aspect: number) {
  const portrait = aspect < 1
  return {
    az: 43 * DEG,
    polar: (portrait ? 97 : 99.5) * DEG,
    dist: portrait ? 47 : aspect < 1.4 ? 54 : 51,
    fov: portrait ? 62 : aspect < 1.4 ? 48 : 42,
  }
}

export function CameraRig({
  resetSignal,
  reducedMotion,
  onInteract,
}: {
  resetSignal: number
  reducedMotion: boolean
  onInteract?: () => void
}) {
  const controls = useRef<OrbitControlsImpl>(null)
  const { camera, size } = useThree()
  const target = useMemo(() => new THREE.Vector3(...BILLBOARD_FOCUS), [])
  const aspect = size.width / Math.max(1, size.height)
  const view = useMemo(() => defaultView(aspect), [aspect])
  const tween = useRef<gsap.core.Tween | null>(null)
  const introDone = useRef(false)

  const place = (az: number, polar: number, dist: number) => {
    const s = new THREE.Spherical(dist, polar, az)
    camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(s))
    camera.lookAt(target)
    controls.current?.update()
  }

  // field of view adapts to the viewport shape
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    cam.fov = view.fov
    cam.updateProjectionMatrix()
  }, [camera, view.fov])

  const flyTo = (from: { az: number; polar: number; dist: number }, duration: number) => {
    tween.current?.kill()
    const state = { ...from }
    if (controls.current) controls.current.enabled = false
    tween.current = gsap.to(state, {
      az: view.az,
      polar: view.polar,
      dist: view.dist,
      duration,
      ease: 'power3.inOut',
      onUpdate: () => place(state.az, state.polar, state.dist),
      onComplete: () => {
        if (controls.current) controls.current.enabled = true
        introDone.current = true
      },
    })
  }

  // intro fly-in
  useEffect(() => {
    if (reducedMotion) {
      place(view.az, view.polar, view.dist)
      introDone.current = true
      return
    }
    place(view.az + 24 * DEG, 78 * DEG, view.dist * 1.9)
    flyTo({ az: view.az + 24 * DEG, polar: 78 * DEG, dist: view.dist * 1.9 }, 4.2)
    return () => {
      tween.current?.kill()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // keep the default framing correct when the viewport changes shape
  useEffect(() => {
    if (introDone.current && controls.current) {
      const off = camera.position.clone().sub(target)
      const s = new THREE.Spherical().setFromVector3(off)
      place(s.theta, s.phi, Math.min(Math.max(s.radius, 20), view.dist * 1.35))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.dist])

  // "recenter" requests
  useEffect(() => {
    if (resetSignal === 0) return
    const off = camera.position.clone().sub(target)
    const s = new THREE.Spherical().setFromVector3(off)
    if (reducedMotion) place(view.az, view.polar, view.dist)
    else flyTo({ az: s.theta, polar: s.phi, dist: s.radius }, 1.6)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal])

  // Safety net: never below street level and never inside the hero tower.
  useFrame(() => {
    const p = camera.position
    if (p.y < 1.7) p.y = 1.7
    if (p.x < FACADE_RADIUS + 3 && p.z < FACADE_RADIUS + 3) {
      if (p.x > p.z) p.x = FACADE_RADIUS + 3
      else p.z = FACADE_RADIUS + 3
    }
  })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={target}
      enablePan={false}
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.42}
      zoomSpeed={0.65}
      minDistance={20}
      maxDistance={aspect < 1 ? 78 : 64}
      minPolarAngle={74 * DEG}
      maxPolarAngle={107 * DEG}
      minAzimuthAngle={view.az - 32 * DEG}
      maxAzimuthAngle={view.az + 30 * DEG}
      onStart={onInteract}
    />
  )
}
