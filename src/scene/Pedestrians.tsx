import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CURB_H } from './layout'
import { rng } from './textures'

/**
 * Low-poly pedestrians walking the sidewalks. Two instanced meshes share the
 * same matrices: clothing (tinted per person) and skin (head and hands).
 * Paths run between the building fronts and the palm/lamp line, so nobody
 * walks through street furniture.
 */
const PATHS: [number, number, number, number][] = [
  // [x0, z0, x1, z1]
  [-110, 5.9, 3, 5.9], // in front of the tower, avenue A side
  [5.9, -110, 5.9, 3], // in front of the tower, avenue B side
  [-110, 26.4, 3, 26.4], // across avenue A
  [26.4, -110, 26.4, 3], // across avenue B
]

const SHIRTS = ['#f4f1ec', '#1d1d24', '#e8506e', '#3a8fd8', '#f2b33a', '#5bb89a', '#8a5cd8', '#d8d0c0', '#c0392b', '#2f4858']
const SKINS = ['#8d5a3b', '#a8714a', '#c68b5e', '#6b4226', '#e0b08a', '#9c6644']

function figureGeometries() {
  const torso = new THREE.CapsuleGeometry(0.19, 0.5, 4, 8).translate(0, 1.18, 0)
  const legL = new THREE.CapsuleGeometry(0.075, 0.68, 3, 6).translate(-0.09, 0.45, 0)
  const legR = new THREE.CapsuleGeometry(0.075, 0.68, 3, 6).translate(0.09, 0.45, 0)
  const clothes = mergeGeometries([torso, legL, legR])!
  // legs darker than the shirt: bake a vertex colour so the instance tint keeps contrast
  const count = clothes.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  const torsoCount = torso.getAttribute('position').count
  for (let i = 0; i < count; i++) {
    const v = i < torsoCount ? 1 : 0.28
    colors.set([v, v, v], i * 3)
  }
  clothes.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const head = new THREE.SphereGeometry(0.12, 10, 8).translate(0, 1.66, 0)
  const handL = new THREE.SphereGeometry(0.05, 6, 4).translate(-0.24, 0.92, 0)
  const handR = new THREE.SphereGeometry(0.05, 6, 4).translate(0.24, 0.92, 0)
  const skin = mergeGeometries([head, handL, handR])!
  ;[torso, legL, legR, head, handL, handR].forEach((g) => g.dispose())
  return { clothes, skin }
}

interface Walker {
  path: number
  t: number // 0..1 along the path
  dir: 1 | -1
  speed: number // m/s
  phase: number
  lateral: number
}

export function Pedestrians({ count }: { count: number }) {
  const built = useMemo(() => {
    const { clothes, skin } = figureGeometries()
    const clothesMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.7 })
    const a = new THREE.InstancedMesh(clothes, clothesMat, count)
    const b = new THREE.InstancedMesh(skin, skinMat, count)
    a.castShadow = true
    const r = rng(314)
    const walkers: Walker[] = []
    const c = new THREE.Color()
    for (let i = 0; i < count; i++) {
      walkers.push({ path: i % PATHS.length, t: r(), dir: r() < 0.5 ? 1 : -1, speed: 1.1 + r() * 0.5, phase: r() * 10, lateral: (r() - 0.5) * 0.9 })
      a.setColorAt(i, c.set(SHIRTS[Math.floor(r() * SHIRTS.length)]))
      b.setColorAt(i, c.set(SKINS[Math.floor(r() * SKINS.length)]))
    }
    a.frustumCulled = b.frustumCulled = false
    return { a, b, clothes, skin, clothesMat, skinMat, walkers }
  }, [count])

  useEffect(
    () => () => {
      built.clothes.dispose()
      built.skin.dispose()
      built.clothesMat.dispose()
      built.skinMat.dispose()
    },
    [built],
  )

  const m = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const pos = useMemo(() => new THREE.Vector3(), [])
  const scale = useMemo(() => new THREE.Vector3(1, 1, 1), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    built.walkers.forEach((w, i) => {
      const [x0, z0, x1, z1] = PATHS[w.path]
      const len = Math.hypot(x1 - x0, z1 - z0)
      w.t += (w.dir * w.speed * dt) / len
      if (w.t > 1) {
        w.t = 1
        w.dir = -1
      } else if (w.t < 0) {
        w.t = 0
        w.dir = 1
      }
      w.phase += dt * w.speed * 5.2
      const dx = (x1 - x0) / len
      const dz = (z1 - z0) / len
      // perpendicular offset keeps people from walking in single file
      pos.set(x0 + (x1 - x0) * w.t - dz * w.lateral, CURB_H + Math.abs(Math.sin(w.phase)) * 0.045, z0 + (z1 - z0) * w.t + dx * w.lateral)
      q.setFromAxisAngle(up, Math.atan2(dx * w.dir, dz * w.dir))
      m.compose(pos, q, scale)
      built.a.setMatrixAt(i, m)
      built.b.setMatrixAt(i, m)
    })
    built.a.instanceMatrix.needsUpdate = true
    built.b.instanceMatrix.needsUpdate = true
  })

  return (
    <>
      <primitive object={built.a} />
      <primitive object={built.b} />
    </>
  )
}
