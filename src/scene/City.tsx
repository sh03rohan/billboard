import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useDayLookEffect } from './useDayLook'
import { buildingGeometry, facadeMaterial, facadeTile, roofMaterial } from './buildingKit'
import {
  asphaltTexture,
  crosswalkTexture,
  neonSignTexture,
  pavingTexture,
  plazaTexture,
  rng,
  roadMarkingsTexture,
} from './textures'
import { CURB_H, ROAD_A0, ROAD_A1, ROAD_B0, ROAD_B1, WORLD } from './layout'
import type { FacadeStyle } from './textures'
import { look } from './looks'

interface BuildingSpec {
  x0: number
  x1: number
  z0: number
  z1: number
  h: number
  style: FacadeStyle
  seed: number
  neon?: { text: string; color: string; face: '+x' | '+z' | '-x' | '-z'; y: number; w: number }
  trim?: string // neon edge colour
  setback?: number // stepped upper section height
}

// Composition-driven placement around the intersection.
const BUILDINGS: BuildingSpec[] = [
  // main block, along avenue A (left of the tower)
  { x0: -42, x1: -24, z0: -20, z1: 4, h: 17, style: 'deco', seed: 1, trim: '#ff4fa8',
    neon: { text: 'PALMERA', color: '#ff4fa8', face: '+z', y: 13, w: 13 } },
  { x0: -70, x1: -44, z0: -26, z1: 4, h: 46, style: 'glass', seed: 2, setback: 34 },
  { x0: -96, x1: -72, z0: -22, z1: 4, h: 30, style: 'resi', seed: 3 },
  { x0: -130, x1: -98, z0: -30, z1: 4, h: 88, style: 'tower', seed: 4 },
  // main block, along avenue B (right of the tower)
  { x0: -18, x1: 4, z0: -44, z1: -24, h: 26, style: 'resi', seed: 5, trim: '#38e0ff' },
  { x0: -24, x1: 4, z0: -78, z1: -46, h: 62, style: 'tower', seed: 6, setback: 48 },
  { x0: -20, x1: 4, z0: -110, z1: -80, h: 40, style: 'glass', seed: 7 },
  { x0: -30, x1: 4, z0: -150, z1: -112, h: 120, style: 'tower', seed: 8 },
  // behind the tower
  { x0: -60, x1: -30, z0: -70, z1: -34, h: 84, style: 'glass', seed: 9, setback: 66 },
  { x0: -110, x1: -66, z0: -90, z1: -40, h: 72, style: 'tower', seed: 10 },
  // across avenue A (front-left)
  { x0: -22, x1: 4, z0: 28, z1: 52, h: 14, style: 'deco', seed: 11, trim: '#38e0ff',
    neon: { text: 'NIGHT CAFÉ', color: '#38e0ff', face: '-z', y: 10.5, w: 14 } },
  { x0: -52, x1: -24, z0: 28, z1: 56, h: 36, style: 'resi', seed: 12 },
  { x0: -86, x1: -54, z0: 28, z1: 60, h: 58, style: 'glass', seed: 13 },
  { x0: -124, x1: -88, z0: 28, z1: 66, h: 26, style: 'deco', seed: 14, trim: '#ff9a2e' },
  // across avenue B (front-right)
  { x0: 28, x1: 50, z0: -20, z1: 4, h: 20, style: 'deco', seed: 15, trim: '#ff4fa8',
    neon: { text: 'SUNSET MOTEL', color: '#ff7a2e', face: '-x', y: 16, w: 16 } },
  { x0: 28, x1: 56, z0: -54, z1: -22, h: 50, style: 'glass', seed: 16 },
  { x0: 28, x1: 62, z0: -96, z1: -56, h: 84, style: 'tower', seed: 17, setback: 62 },
  { x0: 28, x1: 54, z0: -130, z1: -98, h: 34, style: 'resi', seed: 18 },
  // behind the viewer's plaza (visible when looking around)
  { x0: 70, x1: 100, z0: 34, z1: 70, h: 44, style: 'resi', seed: 19 },
  { x0: 34, x1: 66, z0: 76, z1: 104, h: 30, style: 'deco', seed: 20, trim: '#9b5cff' },
  { x0: 74, x1: 110, z0: 76, z1: 120, h: 70, style: 'glass', seed: 21 },
]

function faceTransform(b: BuildingSpec, face: '+x' | '+z' | '-x' | '-z', y: number) {
  const cx = (b.x0 + b.x1) / 2
  const cz = (b.z0 + b.z1) / 2
  switch (face) {
    case '+z':
      return { pos: [cx, y, b.z1 + 0.25], rot: 0 }
    case '-z':
      return { pos: [cx, y, b.z0 - 0.25], rot: Math.PI }
    case '+x':
      return { pos: [b.x1 + 0.25, y, cz], rot: Math.PI / 2 }
    default:
      return { pos: [b.x0 - 0.25, y, cz], rot: -Math.PI / 2 }
  }
}

function Building({ b }: { b: BuildingSpec }) {
  const w = b.x1 - b.x0
  const d = b.z1 - b.z0
  const tile = facadeTile(b.style, b.seed)
  const lower = b.setback ?? b.h
  const geo = useMemo(() => buildingGeometry(w, lower, d, tile), [w, lower, d, tile])
  const upperGeo = useMemo(
    () => (b.setback ? buildingGeometry(w * 0.72, b.h - b.setback, d * 0.72, tile) : null),
    [b.setback, b.h, w, d, tile],
  )
  useEffect(() => () => {
    geo.dispose()
    upperGeo?.dispose()
  }, [geo, upperGeo])
  const mats = useMemo(() => [facadeMaterial(b.style, b.seed), roofMaterial()], [b.style, b.seed])
  const cx = (b.x0 + b.x1) / 2
  const cz = (b.z0 + b.z1) / 2

  const neon = useMemo(() => {
    if (!b.neon) return null
    const m = new THREE.MeshBasicMaterial({
      map: neonSignTexture(b.neon.text, b.neon.color),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      color: new THREE.Color(2.4, 2.4, 2.4),
    })
    return { m, ...faceTransform(b, b.neon.face, b.neon.y) }
  }, [b])
  useEffect(() => () => neon?.m.dispose(), [neon])

  const trimMat = useMemo(
    () =>
      b.trim
        ? new THREE.MeshBasicMaterial({ color: new THREE.Color(b.trim).multiplyScalar(2.6), toneMapped: false })
        : null,
    [b.trim],
  )
  useEffect(() => () => trimMat?.dispose(), [trimMat])

  return (
    <group>
      <mesh geometry={geo} material={mats} position={[cx, 0, cz]} castShadow receiveShadow />
      {upperGeo && <mesh geometry={upperGeo} material={mats} position={[cx, lower, cz]} castShadow receiveShadow />}
      {/* parapet / rooftop units */}
      <mesh position={[cx + w * 0.15, (upperGeo ? b.h : lower) + 1.2, cz - d * 0.1]} material={roofMaterial()} castShadow>
        <boxGeometry args={[Math.min(6, w * 0.3), 2.4, Math.min(5, d * 0.3)]} />
      </mesh>
      {trimMat && (
        <>
          {/* neon roofline trims on the two street-facing edges */}
          <mesh position={[cx, lower - 0.4, b.z1 + 0.06]} material={trimMat}>
            <boxGeometry args={[w, 0.18, 0.08]} />
          </mesh>
          <mesh position={[b.x1 + 0.06, lower - 0.4, cz]} material={trimMat}>
            <boxGeometry args={[0.08, 0.18, d]} />
          </mesh>
          <mesh position={[b.x0 - 0.06, lower - 0.4, cz]} material={trimMat}>
            <boxGeometry args={[0.08, 0.18, d]} />
          </mesh>
          <mesh position={[cx, lower - 0.4, b.z0 - 0.06]} material={trimMat}>
            <boxGeometry args={[w, 0.18, 0.08]} />
          </mesh>
          <mesh position={[cx, 4.2, b.z1 + 0.06]} material={trimMat}>
            <boxGeometry args={[w, 0.1, 0.08]} />
          </mesh>
          <mesh position={[b.x1 + 0.06, 4.2, cz]} material={trimMat}>
            <boxGeometry args={[0.08, 0.1, d]} />
          </mesh>
        </>
      )}
      {neon && (
        <mesh
          position={neon.pos as THREE.Vector3Tuple}
          rotation={[0, neon.rot, 0]}
          material={neon.m}
        >
          <planeGeometry args={[b.neon!.w, b.neon!.w / 4]} />
        </mesh>
      )}
    </group>
  )
}

/** Ground slab for a block (sidewalk level) with paving UVs in metres. */
function Block({ x0, x1, z0, z1, tex, tile }: { x0: number; x1: number; z0: number; z1: number; tex: THREE.Texture; tile: number }) {
  const geo = useMemo(() => buildingGeometry(x1 - x0, CURB_H, z1 - z0, [tile, tile]), [x0, x1, z0, z1, tile])
  const mats = useMemo(() => {
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, color: '#c9bcb5' })
    const curb = new THREE.MeshStandardMaterial({ color: '#9a918d', roughness: 0.8 })
    return [curb, top]
  }, [tex])
  useEffect(() => () => {
    geo.dispose()
    mats.forEach((m) => m.dispose())
  }, [geo, mats])
  return <mesh geometry={geo} material={mats} position={[(x0 + x1) / 2, 0, (z0 + z1) / 2]} receiveShadow />
}

function Roads() {
  const parts = useMemo(() => {
    const asphalt = asphaltTexture()
    const mkAsphalt = (lenX: number, lenZ: number) => {
      const m = new THREE.MeshStandardMaterial({
        map: asphalt.map.clone(),
        roughnessMap: asphalt.roughnessMap.clone(),
        roughness: look.road.roughness,
        metalness: 0.0,
        envMapIntensity: look.road.env,
      })
      m.map!.repeat.set(lenX / 8, lenZ / 8)
      m.roughnessMap!.repeat.set(lenX / 8, lenZ / 8)
      m.map!.needsUpdate = true
      m.roughnessMap!.needsUpdate = true
      return m
    }
    const markA = roadMarkingsTexture().clone()
    markA.wrapT = THREE.RepeatWrapping
    markA.repeat.set(1, (WORLD - 30) / 16)
    markA.needsUpdate = true
    const markMat = new THREE.MeshStandardMaterial({
      map: markA,
      transparent: true,
      depthWrite: false,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    const cw = crosswalkTexture()
    const cwMat = new THREE.MeshStandardMaterial({
      map: cw,
      transparent: true,
      depthWrite: false,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    const stopMat = new THREE.MeshStandardMaterial({ color: '#e8e3d6', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 })
    return { mkAsphalt, markMat, cwMat, stopMat }
  }, [])

  const aLen = WORLD * 2
  const matA = useMemo(() => parts.mkAsphalt(aLen, ROAD_A1 - ROAD_A0), [parts, aLen])
  const matB = useMemo(() => parts.mkAsphalt(ROAD_B1 - ROAD_B0, WORLD - ROAD_A1), [parts])
  // wet streets after rain: darker, smoother, more reflective (the sky and lights show in them)
  useDayLookEffect(
    (l) => {
      for (const m of [matA, matB]) {
        m.roughness = THREE.MathUtils.lerp(look.road.roughness, 0.16, l.wet)
        m.envMapIntensity = THREE.MathUtils.lerp(look.road.env, 2.0, l.wet)
        m.color.setScalar(THREE.MathUtils.lerp(1, 0.6, l.wet))
      }
    },
    [matA, matB],
  )
  useEffect(() => () => {
    matA.dispose()
    matB.dispose()
    parts.markMat.dispose()
    parts.cwMat.dispose()
    parts.stopMat.dispose()
  }, [matA, matB, parts])

  const W = ROAD_A1 - ROAD_A0
  const segLen = WORLD - 30
  const cA = (ROAD_A0 + ROAD_A1) / 2
  const cB = (ROAD_B0 + ROAD_B1) / 2
  return (
    <group>
      {/* avenue A (full length, includes the intersection) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, cA]} material={matA} receiveShadow>
        <planeGeometry args={[aLen, W]} />
      </mesh>
      {/* avenue B, either side of the intersection */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cB, 0.001, (ROAD_A0 - WORLD) / 2]} material={matB} receiveShadow>
        <planeGeometry args={[W, WORLD + ROAD_A0]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cB, 0.001, (ROAD_A1 + WORLD) / 2]} material={matB} receiveShadow>
        <planeGeometry args={[W, WORLD - ROAD_A1]} />
      </mesh>

      {/* lane markings (texture runs along v) */}
      {[
        { pos: [-(segLen / 2) + 4.6 - 0.0, 0.012, cA], rot: Math.PI / 2 },
        { pos: [27.4 + segLen / 2, 0.012, cA], rot: Math.PI / 2 },
        { pos: [cB, 0.012, 4.6 - segLen / 2], rot: 0 },
        { pos: [cB, 0.012, 27.4 + segLen / 2], rot: 0 },
      ].map((m, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, m.rot]} position={m.pos as THREE.Vector3Tuple} material={parts.markMat}>
          <planeGeometry args={[W, segLen]} />
        </mesh>
      ))}

      {/* crosswalks + stop lines */}
      {[
        { pos: [6.8, 0.013, cA], rot: 0, w: 3.4, l: W },
        { pos: [25.2, 0.013, cA], rot: 0, w: 3.4, l: W },
        { pos: [cB, 0.013, 6.8], rot: Math.PI / 2, w: 3.4, l: W },
        { pos: [cB, 0.013, 25.2], rot: Math.PI / 2, w: 3.4, l: W },
      ].map((c, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, c.rot + Math.PI / 2]} position={c.pos as THREE.Vector3Tuple} material={parts.cwMat}>
          <planeGeometry args={[c.l, c.w]} />
        </mesh>
      ))}
      {[
        { pos: [4.6, 0.014, cA + 3.5], s: [0.45, 7] },
        { pos: [27.4, 0.014, cA - 3.5], s: [0.45, 7] },
        { pos: [cB - 3.5, 0.014, 4.6], s: [7, 0.45] },
        { pos: [cB + 3.5, 0.014, 27.4], s: [7, 0.45] },
      ].map((s, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={s.pos as THREE.Vector3Tuple} material={parts.stopMat}>
          <planeGeometry args={s.s as [number, number]} />
        </mesh>
      ))}
    </group>
  )
}

/** Low-detail skyline silhouettes far away, to give the city depth. */
function Skyline({ count }: { count: number }) {
  const mesh = useMemo(() => {
    const r = rng(1234)
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const mat = facadeMaterial('glass', 99, 1.1).clone()
    mat.map = mat.map!.clone()
    mat.emissiveMap = mat.emissiveMap!.clone()
    mat.map.repeat.set(3, 6)
    mat.emissiveMap.repeat.set(3, 6)
    mat.map.needsUpdate = true
    mat.emissiveMap.needsUpdate = true
    const inst = new THREE.InstancedMesh(geo, mat, count)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    let placed = 0
    for (let i = 0; placed < count && i < count * 6; i++) {
      const ang = r() * Math.PI * 2
      const dist = 170 + r() * 160
      const x = Math.cos(ang) * dist
      const z = Math.sin(ang) * dist
      // keep the avenues' vistas open
      if (Math.abs(z - 16) < 22 || Math.abs(x - 16) < 22) continue
      const w = 14 + r() * 26
      const h = 30 + Math.pow(r(), 1.8) * 150
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 0.3)
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, h, 14 + r() * 24))
      inst.setMatrixAt(placed++, m)
    }
    inst.count = placed
    inst.instanceMatrix.needsUpdate = true
    return inst
  }, [count])
  useEffect(() => () => {
    mesh.geometry.dispose()
    ;(mesh.material as THREE.Material).dispose()
  }, [mesh])
  return <primitive object={mesh} />
}

export function City({ skyline }: { skyline: number }) {
  const paving = pavingTexture()
  const plaza = plazaTexture()
  return (
    <group>
      {/* base ground beyond the blocks */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[WORLD * 4, WORLD * 4]} />
        <meshStandardMaterial color="#1d1820" roughness={1} />
      </mesh>
      <Roads />
      <Block x0={-WORLD} x1={ROAD_B0} z0={-WORLD} z1={ROAD_A0} tex={paving} tile={3} />
      <Block x0={-WORLD} x1={ROAD_B0} z0={ROAD_A1} z1={WORLD} tex={paving} tile={3} />
      <Block x0={ROAD_B1} x1={WORLD} z0={-WORLD} z1={ROAD_A0} tex={paving} tile={3} />
      <Block x0={ROAD_B1} x1={WORLD} z0={ROAD_A1} z1={WORLD} tex={plaza} tile={6} />
      {BUILDINGS.map((b, i) => (
        <Building key={i} b={b} />
      ))}
      <Skyline count={skyline} />
    </group>
  )
}
