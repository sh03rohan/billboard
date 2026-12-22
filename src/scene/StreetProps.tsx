import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useDayLookEffect } from './useDayLook'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { frondTexture, glowTexture, rng, trunkTexture } from './textures'
import { CURB_H, ROAD_A0, ROAD_A1, ROAD_B0, ROAD_B1, signalState, type SignalColor } from './layout'

// ---------------------------------------------------------------------------
// Palms
// ---------------------------------------------------------------------------
const TRUNK_H = 9

function palmGeometries() {
  // trunk: tapered cylinder bent along +x
  const trunk = new THREE.CylinderGeometry(0.17, 0.3, TRUNK_H, 10, 14, true)
  trunk.translate(0, TRUNK_H / 2, 0)
  const p = trunk.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const t = y / TRUNK_H
    p.setX(i, p.getX(i) + 0.9 * t * t)
    // ring bulges
    const ring = 1 + 0.06 * Math.max(0, Math.sin(y * 9))
    p.setX(i, p.getX(i) * ring)
    p.setZ(i, p.getZ(i) * ring)
  }
  trunk.computeVertexNormals()
  const uv = trunk.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 6)

  // crown: fronds radiating from the top of the trunk
  const crownX = 0.9
  const fronds: THREE.BufferGeometry[] = []
  const r = rng(77)
  const n = 11
  for (let k = 0; k < n; k++) {
    const L = 4.2 + r() * 1.3
    const segs = 9
    const width = 1.6
    const pitch = 0.55 - r() * 0.5 - (k % 3 === 0 ? 0.25 : 0)
    const droop = 0.42 + r() * 0.25
    const positions: number[] = []
    const uvs: number[] = []
    const idx: number[] = []
    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      const x = L * t
      const y = Math.sin(pitch) * L * t - droop * L * t * t
      const w = width * (0.25 + 0.75 * Math.sin(Math.min(1, t * 1.15) * Math.PI)) * 0.5
      // slight V-fold along the rib
      positions.push(x, y + w * 0.25, -w, x, y, 0, x, y + w * 0.25, w)
      uvs.push(0, t, 0.5, t, 1, t)
      if (i > 0) {
        const a = (i - 1) * 3
        const b = i * 3
        idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    g.rotateY((k / n) * Math.PI * 2 + r() * 0.3)
    g.translate(crownX, TRUNK_H - 0.1, 0)
    fronds.push(g)
  }
  const crown = mergeGeometries(fronds)!
  fronds.forEach((f) => f.dispose())
  return { trunk, crown }
}

function swayMaterial(base: THREE.MeshStandardMaterial, time: { value: number }) {
  base.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
        #else
          float phase = 0.0;
        #endif
        float reach = max(0.0, position.y - ${(TRUNK_H * 0.55).toFixed(2)}) + length(position.xz) * 0.3;
        float sway = sin(uTime * 1.3 + phase) * 0.05 + sin(uTime * 2.7 + phase * 1.7) * 0.02;
        transformed.x += sway * reach;
        transformed.z += cos(uTime * 1.1 + phase) * 0.035 * reach;
        transformed.y += sin(uTime * 2.1 + phase + position.x) * 0.03 * reach;`,
      )
  }
  base.customProgramCacheKey = () => 'palm-sway'
  return base
}

export function Palms({ count, reducedMotion }: { count: number; reducedMotion: boolean }) {
  const time = useMemo(() => ({ value: 0 }), [])
  const built = useMemo(() => {
    const { trunk, crown } = palmGeometries()
    const trunkMat = swayMaterial(
      new THREE.MeshStandardMaterial({ map: trunkTexture(), roughness: 0.95, color: '#b9a48c' }),
      time,
    )
    const frondMat = swayMaterial(
      new THREE.MeshStandardMaterial({
        map: frondTexture(),
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.75,
        color: '#9fb58a',
        emissive: new THREE.Color('#3a1c10'),
        emissiveIntensity: 0.25,
      }),
      time,
    )
    // placements: sidewalk rows + plaza clusters
    const spots: [number, number, number][] = []
    const r = rng(2024)
    const push = (x: number, z: number) => spots.push([x, z, r() * Math.PI * 2])
    for (let x = -150; x <= -12; x += 17) push(x + r() * 2, ROAD_A0 - 2.2) // main side, avenue A
    for (let z = -150; z <= -14; z += 17) push(ROAD_B0 - 2.2, z + r() * 2) // main side, avenue B
    for (let x = -150; x <= 0; x += 19) push(x + r() * 3, ROAD_A1 + 2.4) // across avenue A
    for (let z = -150; z <= -4; z += 19) push(ROAD_B1 + 2.4, z + r() * 3) // across avenue B
    // plaza palms line the curbs, keeping the view corridor to the billboard clear
    const plaza: [number, number][] = [
      [26, 44], [26, 56], [26, 68], [44, 26], [56, 26], [68, 26], [60, 60], [72, 50], [50, 72], [80, 66], [66, 80],
    ]
    plaza.forEach(([x, z]) => push(x, z))
    const order = spots.sort((a, b) => Math.hypot(a[0] - 16, a[1] - 16) - Math.hypot(b[0] - 16, b[1] - 16))
    const chosen = order.slice(0, count + 14)
    const n = chosen.length
    const trunks = new THREE.InstancedMesh(trunk, trunkMat, n)
    const crowns = new THREE.InstancedMesh(crown, frondMat, n)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    chosen.forEach(([x, z, rot], i) => {
      const s = 0.85 + r() * 0.45
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot)
      m.compose(new THREE.Vector3(x, CURB_H, z), q, new THREE.Vector3(s, s * (0.9 + r() * 0.35), s))
      trunks.setMatrixAt(i, m)
      crowns.setMatrixAt(i, m)
    })
    trunks.castShadow = crowns.castShadow = true
    trunks.receiveShadow = true
    return { trunks, crowns, trunk, crown, trunkMat, frondMat }
  }, [count, time])

  useEffect(
    () => () => {
      built.trunk.dispose()
      built.crown.dispose()
      built.trunkMat.dispose()
      built.frondMat.dispose()
    },
    [built],
  )

  useFrame((_, dt) => {
    if (!reducedMotion) time.value += dt
  })

  return (
    <>
      <primitive object={built.trunks} />
      <primitive object={built.crowns} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Street lights with fake light pools
// ---------------------------------------------------------------------------
export function StreetLights() {
  const built = useMemo(() => {
    const spots: { x: number; z: number; dir: number }[] = []
    const skip = (v: number) => v > -6 && v < 38
    for (let x = -170; x <= 170; x += 26) {
      if (skip(x)) continue
      spots.push({ x, z: ROAD_A0 - 1.2, dir: 0 }) // arm towards +z
      spots.push({ x: x + 13, z: ROAD_A1 + 1.2, dir: Math.PI })
    }
    for (let z = -170; z <= 170; z += 26) {
      if (skip(z)) continue
      spots.push({ x: ROAD_B0 - 1.2, z, dir: Math.PI / 2 }) // arm towards +x
      spots.push({ x: ROAD_B1 + 1.2, z: z + 13, dir: -Math.PI / 2 })
    }
    // a few around the intersection corners
    spots.push({ x: ROAD_B0 - 1.4, z: ROAD_A0 - 1.4 - 10, dir: Math.PI / 2 })
    spots.push({ x: ROAD_B1 + 1.4, z: ROAD_A1 + 1.4 + 10, dir: -Math.PI / 2 })

    const pole = new THREE.CylinderGeometry(0.09, 0.14, 8.5, 8).translate(0, 4.25, 0)
    const arm = new THREE.BoxGeometry(0.12, 0.12, 2.6).translate(0, 8.3, 1.25)
    const body = mergeGeometries([pole, arm])!
    pole.dispose()
    arm.dispose()
    const head = new THREE.BoxGeometry(0.5, 0.14, 0.9).translate(0, 8.2, 2.45)

    const bodyMat = new THREE.MeshStandardMaterial({ color: '#2b2a30', metalness: 0.7, roughness: 0.4 })
    const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc988').multiplyScalar(4), toneMapped: false })
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color('#ff9f52').multiplyScalar(0.55),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const pool = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2)

    const bodies = new THREE.InstancedMesh(body, bodyMat, spots.length)
    const heads = new THREE.InstancedMesh(head, headMat, spots.length)
    const pools = new THREE.InstancedMesh(pool, poolMat, spots.length)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const one = new THREE.Vector3(1, 1, 1)
    spots.forEach((s, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.dir)
      m.compose(new THREE.Vector3(s.x, CURB_H, s.z), q, one)
      bodies.setMatrixAt(i, m)
      heads.setMatrixAt(i, m)
      const fwd = new THREE.Vector3(0, 0, 2.4).applyQuaternion(q)
      m.compose(new THREE.Vector3(s.x + fwd.x, 0.03, s.z + fwd.z), q, one)
      pools.setMatrixAt(i, m)
    })
    bodies.castShadow = true
    return { bodies, heads, pools, body, head, pool, bodyMat, headMat, poolMat }
  }, [])
  useEffect(
    () => () => {
      built.body.dispose()
      built.head.dispose()
      built.pool.dispose()
      built.bodyMat.dispose()
      built.headMat.dispose()
      built.poolMat.dispose()
    },
    [built],
  )
  // lamps switch on as it gets dark (time of day)
  useDayLookEffect(
    (l) => {
      built.headMat.color.copy(LAMP_OFF).lerp(LAMP_ON, l.lamps)
      built.poolMat.color.copy(POOL).multiplyScalar(l.lamps)
      built.pools.visible = l.lamps > 0.02
    },
    [built],
  )
  return (
    <>
      <primitive object={built.bodies} />
      <primitive object={built.heads} />
      <primitive object={built.pools} />
    </>
  )
}

const LAMP_ON = new THREE.Color('#ffc988').multiplyScalar(4)
const LAMP_OFF = new THREE.Color('#cfc8bc').multiplyScalar(0.55)
const POOL = new THREE.Color('#ff9f52').multiplyScalar(0.55)

// ---------------------------------------------------------------------------
// Traffic signals (mast arms on the far-side corners)
// ---------------------------------------------------------------------------
interface SignalSpec {
  axis: 'a' | 'b'
  corner: [number, number]
  armDir: [number, number] // unit vector along the arm
  face: number // yaw so the lamps (local +x) face approaching traffic
}

const SIGNALS: SignalSpec[] = [
  { axis: 'a', corner: [ROAD_B0 - 1.3, ROAD_A0 - 1.3], armDir: [0, 1], face: 0 }, // westbound: lamps face +x
  { axis: 'a', corner: [ROAD_B1 + 1.3, ROAD_A1 + 1.3], armDir: [0, -1], face: Math.PI }, // eastbound: lamps face -x
  { axis: 'b', corner: [ROAD_B0 - 1.3, ROAD_A1 + 1.3], armDir: [1, 0], face: Math.PI / 2 }, // southbound: lamps face -z
  { axis: 'b', corner: [ROAD_B1 + 1.3, ROAD_A0 - 1.3], armDir: [-1, 0], face: -Math.PI / 2 }, // northbound: lamps face +z
]

const LAMP_COLORS: Record<SignalColor, THREE.Color> = {
  red: new THREE.Color('#ff2a1a'),
  yellow: new THREE.Color('#ffb21a'),
  green: new THREE.Color('#1aff8a'),
}

export function TrafficSignals() {
  const mats = useMemo(() => {
    const make = () =>
      (['red', 'yellow', 'green'] as SignalColor[]).map(
        (c) => new THREE.MeshBasicMaterial({ color: LAMP_COLORS[c].clone(), toneMapped: false }),
      )
    return {
      a: make(),
      b: make(),
      metal: new THREE.MeshStandardMaterial({ color: '#2a2930', metalness: 0.7, roughness: 0.45 }),
      housing: new THREE.MeshStandardMaterial({ color: '#141317', roughness: 0.6 }),
    }
  }, [])
  useEffect(
    () => () => {
      ;[...mats.a, ...mats.b, mats.metal, mats.housing].forEach((m) => m.dispose())
    },
    [mats],
  )

  const last = useRef<{ a: SignalColor | null; b: SignalColor | null }>({ a: null, b: null })
  useFrame(({ clock }) => {
    for (const axis of ['a', 'b'] as const) {
      const s = signalState(axis, clock.elapsedTime)
      if (s === last.current[axis]) continue
      last.current[axis] = s
      ;(['red', 'yellow', 'green'] as SignalColor[]).forEach((c, i) => {
        mats[axis][i].color.copy(LAMP_COLORS[c]).multiplyScalar(c === s ? 5 : 0.06)
      })
    }
  })

  return (
    <group>
      {SIGNALS.map((s, i) => {
        const [cx, cz] = s.corner
        const armLen = 9
        const armYaw = Math.atan2(s.armDir[0], s.armDir[1])
        return (
          <group key={i} position={[cx, CURB_H, cz]}>
            <mesh position={[0, 3.6, 0]} material={mats.metal} castShadow>
              <cylinderGeometry args={[0.13, 0.17, 7.2, 10]} />
            </mesh>
            <group rotation={[0, armYaw, 0]}>
              <mesh position={[0, 6.9, armLen / 2]} material={mats.metal} castShadow>
                <boxGeometry args={[0.14, 0.16, armLen]} />
              </mesh>
              {[3.3, 6.8].map((d) => (
                <group key={d} position={[0, 6.2, d]} rotation={[0, s.face - armYaw, 0]}>
                  <mesh material={mats.housing} castShadow>
                    <boxGeometry args={[0.36, 1.1, 0.36]} />
                  </mesh>
                  {[0.34, 0, -0.34].map((y, li) => (
                    <mesh key={li} position={[0.19, y, 0]} rotation={[0, 0, Math.PI / 2]} material={mats[s.axis][li]}>
                      <cylinderGeometry args={[0.12, 0.12, 0.04, 14]} />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          </group>
        )
      })}
    </group>
  )
}

// ---------------------------------------------------------------------------
// Plaza furniture
// ---------------------------------------------------------------------------
export function PlazaFurniture() {
  const mats = useMemo(
    () => ({
      planter: new THREE.MeshStandardMaterial({ color: '#d8cfc6', roughness: 0.8 }),
      wood: new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 0.7 }),
      neon: new THREE.MeshBasicMaterial({ color: new THREE.Color('#38e0ff').multiplyScalar(2.5), toneMapped: false }),
    }),
    [],
  )
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  const planters: [number, number, number][] = [
    [26, 44, 1.4],
    [44, 26, 1.4],
    [60, 60, 1.6],
    [26, 56, 1.2],
    [56, 26, 1.2],
  ]
  return (
    <group>
      {planters.map(([x, z, r], i) => (
        <group key={i} position={[x, CURB_H, z]}>
          <mesh position={[0, 0.3, 0]} material={mats.planter} castShadow receiveShadow>
            <cylinderGeometry args={[r, r * 1.05, 0.6, 20]} />
          </mesh>
          <mesh position={[0, 0.61, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mats.neon}>
            <ringGeometry args={[r - 0.06, r, 32]} />
          </mesh>
        </group>
      ))}
      {[
        [50, 34, Math.PI / 2],
        [34, 50, 0],
        [64, 44, Math.PI / 3],
      ].map(([x, z, rot], i) => (
        <group key={i} position={[x, CURB_H, z]} rotation={[0, rot, 0]}>
          <mesh position={[0, 0.45, 0]} material={mats.wood} castShadow receiveShadow>
            <boxGeometry args={[2.4, 0.12, 0.6]} />
          </mesh>
          <mesh position={[-1, 0.22, 0]} material={mats.planter}>
            <boxGeometry args={[0.15, 0.44, 0.5]} />
          </mesh>
          <mesh position={[1, 0.22, 0]} material={mats.planter}>
            <boxGeometry args={[0.15, 0.44, 0.5]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
