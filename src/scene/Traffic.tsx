import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LANES, STOP_FAR, STOP_NEAR, signalState } from './layout'
import { glowTexture, rng } from './textures'
import { VEHICLE_DESIGNS, type Design, type Slot } from './vehicleDesigns'
import { vehicleMaterials } from './vehicleMaterials'

type LaneKey = keyof typeof LANES
interface LaneDef {
  axis: 'x' | 'z'
  dir: 1 | -1
  signal: 'a' | 'b'
  stop: number
}
const LANE_DEFS: Record<LaneKey, LaneDef> = {
  aEast: { axis: 'x', dir: 1, signal: 'a', stop: STOP_NEAR },
  aWest: { axis: 'x', dir: -1, signal: 'a', stop: STOP_FAR },
  bSouth: { axis: 'z', dir: 1, signal: 'b', stop: STOP_NEAR },
  bNorth: { axis: 'z', dir: -1, signal: 'b', stop: STOP_FAR },
}
const RANGE = 210

type Kind = keyof typeof VEHICLE_DESIGNS
interface KindSpec {
  weight: number
  vmax: [number, number] // m/s range
  accel: number // m/s²
  brake: number // comfortable deceleration, m/s²
  paints: string[]
  accents: string[]
  beam: number // headlight beam width (0 = none)
}
const CAR_PAINTS = ['#f4f1ec', '#0f0f14', '#e63b7a', '#2bb3b1', '#f2a33a', '#6a4cff', '#c9ccd4', '#b3122e', '#1f4e8c', '#3d5a40']
const KINDS: Record<Kind, KindSpec> = {
  sedan: { weight: 30, vmax: [10, 14], accel: 2.6, brake: 4.5, paints: CAR_PAINTS, accents: ['#ffffff'], beam: 3.2 },
  suv: { weight: 16, vmax: [10, 13.5], accel: 2.4, brake: 4.5, paints: CAR_PAINTS, accents: ['#ffffff'], beam: 3.3 },
  taxi: { weight: 8, vmax: [10, 14], accel: 2.8, brake: 4.5, paints: ['#f7c600'], accents: ['#ffffff'], beam: 3.2 },
  pickup: { weight: 9, vmax: [10, 13], accel: 2.3, brake: 4.3, paints: ['#20242c', '#b3122e', '#c9ccd4', '#2f4858', '#f4f1ec'], accents: ['#ffffff'], beam: 3.4 },
  deliveryVan: { weight: 7, vmax: [9, 12], accel: 1.9, brake: 4, paints: ['#2f6fd8', '#e63b7a', '#2bb3b1', '#3d5a40'], accents: ['#f7d046', '#ffffff', '#ff8f6b'], beam: 3.4 },
  boxTruck: { weight: 5, vmax: [8, 10.5], accel: 1.3, brake: 3.5, paints: ['#f2a33a', '#f4f1ec', '#2f4858', '#b3122e'], accents: ['#6a4cff', '#2bb3b1', '#e63b7a'], beam: 3.6 },
  cityBus: { weight: 3, vmax: [8, 10], accel: 1.1, brake: 3.2, paints: ['#16a0a6'], accents: ['#ff4f8b'], beam: 3.8 },
  motorcycle: { weight: 8, vmax: [11, 15], accel: 3.6, brake: 5.5, paints: ['#b3122e', '#0f0f14', '#2f6fd8', '#f2a33a', '#c9ccd4'], accents: ['#ffffff'], beam: 1.6 },
  scooter: { weight: 6, vmax: [8, 11], accel: 2.6, brake: 5, paints: ['#2bb3b1', '#f4f1ec', '#e63b7a', '#f7d046'], accents: ['#e63b7a', '#2f6fd8'], beam: 1.4 },
}
const MAX_BUSES = (count: number) => (count < 14 ? 1 : 2)
const SHIRTS = ['#d8d0c0', '#3a8fd8', '#e8506e', '#f2b33a', '#5bb89a', '#1d1d24', '#f4f1ec']
const SKINS = ['#8d5a3b', '#a8714a', '#c68b5e', '#6b4226', '#e0b08a']

/** Slots whose colour varies per vehicle (driven by instanceColor on a white material). */
const PER_INSTANCE: Slot[] = ['paint', 'accent', 'tail', 'shirt', 'skin']
const SHADOW_SLOTS: Slot[] = ['paint', 'white', 'tire']

interface Vehicle {
  kind: Kind
  slot: number // instance index within its kind
  lane: LaneKey
  offset: number
  pos: number
  v: number
  vmax: number
  len: number
  dist: number // distance driven, turns the wheels
}

/** Deterministic mix of vehicle kinds by weight (buses capped). */
function pickKinds(count: number, r: () => number): Kind[] {
  const kinds = Object.keys(KINDS) as Kind[]
  const total = kinds.reduce((a, k) => a + KINDS[k].weight, 0)
  const out: Kind[] = []
  let buses = 0
  for (let i = 0; i < count; i++) {
    let x = r() * total
    let k: Kind = 'sedan'
    for (const kk of kinds) {
      x -= KINDS[kk].weight
      if (x <= 0) {
        k = kk
        break
      }
    }
    if (k === 'cityBus' && buses >= MAX_BUSES(count)) k = 'sedan'
    if (k === 'cityBus') buses++
    out.push(k)
  }
  return out
}

export function Traffic({ count, physicalPaint }: { count: number; physicalPaint: boolean }) {
  const built = useMemo(() => {
    const r = rng(99)
    const kindsList = pickKinds(count, r)
    const laneKeys = Object.keys(LANES) as LaneKey[]
    const perKind = new Map<Kind, number>()
    const vehicles: Vehicle[] = kindsList.map((kind, i) => {
      const slot = perKind.get(kind) ?? 0
      perKind.set(kind, slot + 1)
      const lane = laneKeys[i % laneKeys.length]
      const spec = KINDS[kind]
      const vmax = spec.vmax[0] + r() * (spec.vmax[1] - spec.vmax[0])
      return {
        kind,
        slot,
        lane,
        offset: LANES[lane][Math.floor(i / laneKeys.length) % 2],
        pos: -RANGE + ((i * 37.3 + r() * 20) % (RANGE * 2)),
        v: vmax * 0.7,
        vmax,
        len: 0,
        dist: r() * 10,
      }
    })

    // shared materials: white base so instance colours carry paint / tail brightness
    const base = vehicleMaterials('#ffffff', '#ffffff', true, physicalPaint)
    base.tail = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
    base.shirt = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 })
    base.skin = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })

    const designs = new Map<Kind, Design>()
    const meshes = new Map<Kind, { slot: Slot; mesh: THREE.InstancedMesh }[]>()
    const wheelMeshes = new Map<Kind, { set: Design['wheels'][number]; mesh: THREE.InstancedMesh }[]>()
    const c = new THREE.Color()
    for (const [kind, n] of perKind) {
      const d = VEHICLE_DESIGNS[kind]()
      designs.set(kind, d)
      const list: { slot: Slot; mesh: THREE.InstancedMesh }[] = []
      for (const slot of Object.keys(d.parts) as Slot[]) {
        const mesh = new THREE.InstancedMesh(d.parts[slot]!, base[slot], n)
        mesh.frustumCulled = false
        mesh.castShadow = SHADOW_SLOTS.includes(slot)
        mesh.receiveShadow = slot !== 'glass'
        if (slot === 'glass') mesh.renderOrder = 2
        list.push({ slot, mesh })
      }
      meshes.set(kind, list)
      const wl: { set: Design['wheels'][number]; mesh: THREE.InstancedMesh }[] = []
      for (const set of d.wheels)
        for (const slot of Object.keys(set.parts) as Slot[]) {
          const mesh = new THREE.InstancedMesh(set.parts[slot]!, base[slot], n * set.mounts.length)
          mesh.frustumCulled = false
          mesh.castShadow = slot === 'tire'
          mesh.receiveShadow = true
          wl.push({ set, mesh })
        }
      wheelMeshes.set(kind, wl)
    }
    // per-vehicle colours
    for (const veh of vehicles) {
      const spec = KINDS[veh.kind]
      veh.len = designs.get(veh.kind)!.length
      const paint = spec.paints[Math.floor(r() * spec.paints.length)]
      const accent = spec.accents[Math.floor(r() * spec.accents.length)]
      const shirt = SHIRTS[Math.floor(r() * SHIRTS.length)]
      const skin = SKINS[Math.floor(r() * SKINS.length)]
      for (const { slot, mesh } of meshes.get(veh.kind)!) {
        if (!PER_INSTANCE.includes(slot)) continue
        if (slot === 'paint') c.set(paint)
        else if (slot === 'accent') c.set(accent)
        else if (slot === 'shirt') c.set(shirt)
        else if (slot === 'skin') c.set(skin)
        else c.setRGB(1, 0.08, 0.15).multiplyScalar(1.6)
        mesh.setColorAt(veh.slot, c)
      }
    }
    for (const list of meshes.values()) for (const { mesh } of list) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true

    // headlight beams on the road (one instanced quad for all vehicles)
    const beamGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const beamMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color('#ffe6c4').multiplyScalar(0.5),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const beams = new THREE.InstancedMesh(beamGeo, beamMat, vehicles.length)
    beams.frustumCulled = false

    const group = new THREE.Group()
    for (const list of meshes.values()) for (const { mesh } of list) group.add(mesh)
    for (const list of wheelMeshes.values()) for (const { mesh } of list) group.add(mesh)
    group.add(beams)
    return { vehicles, meshes, wheelMeshes, designs, base, beams, beamGeo, beamMat, group }
  }, [count, physicalPaint])

  useEffect(
    () => () => {
      for (const d of built.designs.values()) {
        Object.values(d.parts).forEach((g) => g?.dispose())
        for (const w of d.wheels) Object.values(w.parts).forEach((g) => g?.dispose())
      }
      Object.values(built.base).forEach((m) => m.dispose())
      for (const list of built.meshes.values()) for (const { mesh } of list) mesh.dispose()
      for (const list of built.wheelMeshes.values()) for (const { mesh } of list) mesh.dispose()
      built.beams.dispose()
      built.beamGeo.dispose()
      built.beamMat.dispose()
    },
    [built],
  )

  const s = useMemo(() => ({ m: new THREE.Matrix4(), b: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0), c: new THREE.Color(), bm: new THREE.Matrix4(), bp: new THREE.Vector3(), bq: new THREE.Quaternion(), bs: new THREE.Vector3(), w: new THREE.Matrix4(), wr: new THREE.Matrix4(), z: new THREE.Vector3(0, 0, 1) }), [])

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const t = clock.elapsedTime
    const { vehicles, meshes, wheelMeshes, beams } = built
    vehicles.forEach((veh, i) => {
      const def = LANE_DEFS[veh.lane]
      const spec = KINDS[veh.kind]
      const front = veh.pos + def.dir * (veh.len / 2)
      let target = veh.vmax

      // traffic light: stop before the line on red, and on amber if there is room to stop
      const light = signalState(def.signal, t)
      const toStop = (def.stop - front) * def.dir
      if (light !== 'green' && toStop > -0.3 && toStop < 55) {
        const canStop = toStop > (veh.v * veh.v) / (2 * spec.brake * 1.3) - 1
        if (light === 'red' || canStop) target = Math.min(target, Math.sqrt(Math.max(0, 2 * spec.brake * (toStop - 0.6))))
      }

      // following: keep a gap to the vehicle ahead in the same lane line, measured bumper to bumper
      let gap = Infinity
      let aheadLen = 0
      for (const o of vehicles) {
        if (o === veh || o.lane !== veh.lane || o.offset !== veh.offset) continue
        const d = (o.pos - veh.pos) * def.dir
        if (d > 0 && d < gap) {
          gap = d
          aheadLen = o.len
        }
      }
      if (gap < Infinity) {
        const clear = gap - veh.len / 2 - aheadLen / 2 - 2.4
        target = Math.min(target, Math.sqrt(Math.max(0, 2 * spec.brake * clear)))
      }

      const dv = THREE.MathUtils.clamp(target - veh.v, -spec.brake * 2 * dt, spec.accel * dt)
      const braking = dv < -0.02 || veh.v < 0.3
      veh.v = Math.max(0, veh.v + dv)
      veh.pos += veh.v * def.dir * dt
      veh.dist += veh.v * dt
      if (veh.pos * def.dir > RANGE) veh.pos -= def.dir * RANGE * 2

      // pose
      const heading = def.axis === 'x' ? (def.dir === 1 ? 0 : Math.PI) : def.dir === 1 ? -Math.PI / 2 : Math.PI / 2
      s.q.setFromAxisAngle(s.up, heading)
      if (def.axis === 'x') s.p.set(veh.pos, 0, veh.offset)
      else s.p.set(veh.offset, 0, veh.pos)
      s.m.compose(s.p, s.q, s.one)
      for (const { slot, mesh } of meshes.get(veh.kind)!) {
        mesh.setMatrixAt(veh.slot, s.m)
        if (slot === 'tail') mesh.setColorAt(veh.slot, s.c.setRGB(1, 0.08, 0.15).multiplyScalar(braking ? 4.5 : 1.4))
      }
      // wheels roll without slipping: angle = distance / radius (clockwise seen from the right side)
      for (const { set, mesh } of wheelMeshes.get(veh.kind)!) {
        s.wr.makeRotationAxis(s.z, -veh.dist / set.radius)
        set.mounts.forEach(([mx, my, mz], k) => {
          s.w.copy(s.m).multiply(s.bm.makeTranslation(mx, my, mz)).multiply(s.wr)
          mesh.setMatrixAt(veh.slot * set.mounts.length + k, s.w)
        })
      }
      const bw = spec.beam
      s.b.copy(s.m).multiply(s.bm.compose(s.bp.set(veh.len / 2 + bw * 1.1, 0.03, 0), s.bq, s.bs.set(bw * 2.2, 1, bw)))
      beams.setMatrixAt(i, s.b)
    })
    for (const list of meshes.values())
      for (const { slot, mesh } of list) {
        mesh.instanceMatrix.needsUpdate = true
        if (slot === 'tail' && mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
    for (const list of wheelMeshes.values()) for (const { mesh } of list) mesh.instanceMatrix.needsUpdate = true
    beams.instanceMatrix.needsUpdate = true
  })

  return <primitive object={built.group} />
}
