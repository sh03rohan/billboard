import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LANES, STOP_FAR, STOP_NEAR, signalState } from './layout'
import { glowTexture, rng } from './textures'
import { VEHICLE_DESIGNS, type Design, type Slot } from './vehicleDesigns'
import { vehicleMaterials } from './vehicleMaterials'
import { useDayLookEffect } from './useDayLook'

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

// --- intersection turns ----------------------------------------------------------
// The junction box spans STOP_NEAR..STOP_FAR on both axes (stop lines included).
type Turn = 'straight' | 'left' | 'right'
const laneKeyOf = (axis: 'x' | 'z', dir: 1 | -1): LaneKey =>
  axis === 'x' ? (dir === 1 ? 'aEast' : 'aWest') : dir === 1 ? 'bSouth' : 'bNorth'
const entryAlong = (d: LaneDef) => (d.dir === 1 ? STOP_NEAR : STOP_FAR)
const exitAlong = (d: LaneDef) => (d.dir === 1 ? STOP_FAR : STOP_NEAR)
const dirVec = (d: LaneDef): [number, number] => (d.axis === 'x' ? [d.dir, 0] : [0, d.dir])
const pointOn = (d: LaneDef, offset: number, along: number): [number, number] => (d.axis === 'x' ? [along, offset] : [offset, along])
/** Right-hand traffic: the kerb-side line is the one furthest to the driver's right. */
function kerbLine(key: LaneKey): number {
  const d = LANE_DEFS[key]
  const [a, b] = LANES[key]
  const right = (o: number) => (d.axis === 'x' ? o * d.dir : -o * d.dir)
  return right(a) > right(b) ? a : b
}
const innerLine = (key: LaneKey) => (LANES[key][0] === kerbLine(key) ? LANES[key][1] : LANES[key][0])
function turnTarget(key: LaneKey, turn: 'left' | 'right'): LaneKey {
  const d = LANE_DEFS[key]
  // right of +x is +z, right of +z is -x (seen from above, y up)
  const right = d.axis === 'x' ? laneKeyOf('z', d.dir) : laneKeyOf('x', (-d.dir) as 1 | -1)
  const rd = LANE_DEFS[right]
  return turn === 'right' ? right : laneKeyOf(rd.axis, (-rd.dir) as 1 | -1)
}

interface TurnPath {
  to: LaneKey
  toOffset: number
  pts: [number, number][]
  cum: number[]
  length: number
}
const pathCache = new Map<string, TurnPath>()
/** Cubic Bézier from the entry point on this line to the exit point on the target line, tangent to both. */
function turnPath(from: LaneKey, offset: number, turn: 'left' | 'right'): TurnPath {
  const key = `${from}|${offset}|${turn}`
  const hit = pathCache.get(key)
  if (hit) return hit
  const d0 = LANE_DEFS[from]
  const to = turnTarget(from, turn)
  const d1 = LANE_DEFS[to]
  const toOffset = turn === 'right' ? kerbLine(to) : innerLine(to)
  const p0 = pointOn(d0, offset, entryAlong(d0))
  const p1 = pointOn(d1, toOffset, exitAlong(d1))
  const corner: [number, number] = d0.axis === 'x' ? [p1[0], p0[1]] : [p0[0], p1[1]]
  const a = Math.hypot(corner[0] - p0[0], corner[1] - p0[1]) * 0.55
  const b = Math.hypot(p1[0] - corner[0], p1[1] - corner[1]) * 0.55
  const [u0x, u0z] = dirVec(d0)
  const [u1x, u1z] = dirVec(d1)
  const c0: [number, number] = [p0[0] + u0x * a, p0[1] + u0z * a]
  const c1: [number, number] = [p1[0] - u1x * b, p1[1] - u1z * b]
  const pts: [number, number][] = []
  const cum: number[] = []
  const N = 32
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const m = 1 - t
    pts.push([
      m * m * m * p0[0] + 3 * m * m * t * c0[0] + 3 * m * t * t * c1[0] + t * t * t * p1[0],
      m * m * m * p0[1] + 3 * m * m * t * c0[1] + 3 * m * t * t * c1[1] + t * t * t * p1[1],
    ])
    cum.push(i === 0 ? 0 : cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  }
  const p: TurnPath = { to, toOffset, pts, cum, length: cum[N] }
  pathCache.set(key, p)
  return p
}
/** Position and direction at arc length s along a turn path. */
function samplePath(p: TurnPath, s: number): [number, number, number, number] {
  let i = 1
  while (i < p.cum.length - 1 && p.cum[i] < s) i++
  const f = THREE.MathUtils.clamp((s - p.cum[i - 1]) / (p.cum[i] - p.cum[i - 1] || 1), 0, 1)
  const [ax, az] = p.pts[i - 1]
  const [bx, bz] = p.pts[i]
  return [ax + (bx - ax) * f, az + (bz - az) * f, bx - ax, bz - az]
}
const TURN_SPEED = { left: 6.5, right: 4.8 }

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
  motorcycle: { weight: 14, vmax: [11, 15], accel: 3.6, brake: 5.5, paints: ['#b3122e', '#0f0f14', '#2f6fd8', '#f2a33a', '#c9ccd4'], accents: ['#ffffff'], beam: 1.6 },
  scooter: { weight: 11, vmax: [8, 11], accel: 2.6, brake: 5, paints: ['#2bb3b1', '#f4f1ec', '#e63b7a', '#f7d046'], accents: ['#e63b7a', '#2f6fd8'], beam: 1.4 },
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
  turn: Turn | null // decided while approaching the junction
  path: TurnPath | null // set while turning
  s: number // distance along the turn path
  wid: number
  /** last world pose (x, z, heading vector), for diagnostics */
  x: number
  z: number
  hx: number
  hz: number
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
        turn: null,
        path: null,
        s: 0,
        wid: 0,
        x: 0,
        z: 0,
        hx: 1,
        hz: 0,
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
      veh.wid = designs.get(veh.kind)!.width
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

  // dev builds expose the simulation for automated checks (like window.__vbPresenters)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as { __vbTraffic?: Vehicle[] }).__vbTraffic = built.vehicles
  }, [built])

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

  // headlights and their pools on the road: full at night, daytime running lights by day
  useDayLookEffect(
    (l) => {
      ;(built.base.head as THREE.MeshBasicMaterial).color.set('#fff4e0').multiplyScalar(1.3 + 4.7 * l.lamps)
      built.beamMat.color.set('#ffe6c4').multiplyScalar(0.5 * l.lamps)
      built.beams.visible = l.lamps > 0.02
    },
    [built],
  )

  const s = useMemo(() => ({ m: new THREE.Matrix4(), b: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0), c: new THREE.Color(), bm: new THREE.Matrix4(), bp: new THREE.Vector3(), bq: new THREE.Quaternion(), bs: new THREE.Vector3(), w: new THREE.Matrix4(), wr: new THREE.Matrix4(), z: new THREE.Vector3(0, 0, 1) }), [])

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const t = clock.elapsedTime
    const { vehicles, meshes, wheelMeshes, beams } = built

    // where every vehicle sits for car-following: straight vehicles on their own
    // line; turning ones both on the line they are leaving (until clear of it)
    // and, virtually, on the line they are joining
    const occ: { lane: LaneKey; offset: number; pos: number; len: number; who: Vehicle }[] = []
    for (const o of vehicles) {
      if (!o.path) {
        occ.push({ lane: o.lane, offset: o.offset, pos: o.pos, len: o.len, who: o })
        continue
      }
      const dFrom = LANE_DEFS[o.lane]
      const dTo = LANE_DEFS[o.path.to]
      if (o.s < o.len) occ.push({ lane: o.lane, offset: o.offset, pos: entryAlong(dFrom) + dFrom.dir * o.s, len: o.len, who: o })
      occ.push({ lane: o.path.to, offset: o.path.toOffset, pos: exitAlong(dTo) - dTo.dir * (o.path.length - o.s), len: o.len, who: o })
    }

    // who is inside the junction box right now (to keep it clear, like real drivers do)
    const inBox: { who: Vehicle; axis: 'x' | 'z'; turning: boolean; turn: Turn | null }[] = []
    for (const o of vehicles) {
      const d = LANE_DEFS[o.lane]
      if (o.path) inBox.push({ who: o, axis: d.axis, turning: true, turn: o.turn })
      else if (o.pos > STOP_NEAR - o.len / 2 && o.pos < STOP_FAR + o.len / 2) inBox.push({ who: o, axis: d.axis, turning: false, turn: o.turn })
    }

    vehicles.forEach((veh, i) => {
      const spec = KINDS[veh.kind]
      let target = veh.vmax
      let followLane: LaneKey
      let followOffset: number
      let followPos: number

      if (!veh.path) {
        const def = LANE_DEFS[veh.lane]
        const front = veh.pos + def.dir * (veh.len / 2)
        const toEntry = (entryAlong(def) - veh.pos) * def.dir // centre to junction entry

        // decide once per approach (kerb line may turn right, inner line may turn left)
        if (toEntry > 70) veh.turn = null
        else if (veh.turn === null && toEntry > 0) {
          const roll = ((i * 7919 + Math.floor(t * 0.37 + i)) % 100) / 100
          const kerb = veh.offset === kerbLine(veh.lane)
          veh.turn = veh.kind === 'cityBus' ? 'straight' : kerb ? (roll < 0.4 ? 'right' : 'straight') : roll < 0.35 ? 'left' : 'straight'
        }

        // traffic light: stop before the line on red, and on amber if there is room to stop
        const light = signalState(def.signal, t)
        const toStop = (def.stop - front) * def.dir
        if (light !== 'green' && toStop > -0.3 && toStop < 55) {
          const canStop = toStop > (veh.v * veh.v) / (2 * spec.brake * 1.3) - 1
          if (light === 'red' || canStop) target = Math.min(target, Math.sqrt(Math.max(0, 2 * spec.brake * (toStop - 0.6))))
        }

        // don't enter the junction while cross traffic or a turning vehicle is still in it
        if (toStop > -0.3 && toStop < 25) {
          const blocked = inBox.some(
            (o) => o.who !== veh && (o.axis !== def.axis || (o.turning && o.turn === 'left' && LANE_DEFS[o.who.lane].dir !== def.dir)),
          )
          if (blocked) target = Math.min(target, Math.sqrt(Math.max(0, 2 * spec.brake * (toStop - 0.6))))
        }

        if (veh.turn === 'left' || veh.turn === 'right') {
          // slow down for the corner
          const vt = TURN_SPEED[veh.turn]
          if (toEntry > 0) target = Math.min(target, Math.sqrt(vt * vt + 2 * spec.brake * toEntry))
          // a left turn yields to oncoming traffic that is approaching or crossing the junction
          if (veh.turn === 'left' && toEntry > -0.5 && toEntry < 25) {
            const opp = laneKeyOf(def.axis, (-def.dir) as 1 | -1)
            const od = LANE_DEFS[opp]
            const conflict = vehicles.some((o) => {
              if (o.path || o.lane !== opp || o.turn === 'left') return false
              const oTo = (entryAlong(od) - o.pos) * od.dir
              const inside = oTo <= 0 && oTo > -(STOP_FAR - STOP_NEAR) - o.len / 2
              return inside || (oTo > 0 && oTo < 30 && o.v > 0.8)
            })
            if (conflict) target = Math.min(target, Math.sqrt(Math.max(0, 2 * spec.brake * (toEntry - 0.3))))
          }
          if (toEntry <= 0) {
            veh.path = turnPath(veh.lane, veh.offset, veh.turn)
            veh.s = -toEntry
          }
        }
        followLane = veh.lane
        followOffset = veh.offset
        followPos = veh.pos
      }

      if (veh.path) {
        target = Math.min(target, TURN_SPEED[veh.turn === 'left' ? 'left' : 'right'])
        const dTo = LANE_DEFS[veh.path.to]
        followLane = veh.path.to
        followOffset = veh.path.toOffset
        followPos = exitAlong(dTo) - dTo.dir * (veh.path.length - veh.s)
      }

      // following: keep a gap to the vehicle ahead on the same line, bumper to bumper
      const fDir = LANE_DEFS[followLane!].dir
      let gap = Infinity
      let aheadLen = 0
      for (const o of occ) {
        if (o.who === veh || o.lane !== followLane! || o.offset !== followOffset!) continue
        const d = (o.pos - followPos!) * fDir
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
      veh.dist += veh.v * dt

      // move along the line or the turn path
      let px: number
      let pz: number
      let hx: number
      let hz: number
      if (veh.path) {
        veh.s += veh.v * dt
        if (veh.s >= veh.path.length) {
          const dTo = LANE_DEFS[veh.path.to]
          veh.lane = veh.path.to
          veh.offset = veh.path.toOffset
          veh.pos = exitAlong(dTo) + dTo.dir * (veh.s - veh.path.length)
          veh.path = null
          veh.turn = 'straight' // done with this junction until the next lap
        }
      } else {
        const def = LANE_DEFS[veh.lane]
        veh.pos += veh.v * def.dir * dt
        if (veh.pos * def.dir > RANGE) veh.pos -= def.dir * RANGE * 2
      }
      if (veh.path) {
        ;[px, pz, hx, hz] = samplePath(veh.path, veh.s)
      } else {
        const def = LANE_DEFS[veh.lane]
        ;[px, pz] = pointOn(def, veh.offset, veh.pos)
        ;[hx, hz] = dirVec(def)
      }

      // pose: local +x is forward; yaw θ maps +x to (cos θ, -sin θ) in (x, z)
      s.q.setFromAxisAngle(s.up, Math.atan2(-hz, hx))
      s.p.set(px, 0, pz)
      veh.x = px
      veh.z = pz
      veh.hx = hx / (Math.hypot(hx, hz) || 1)
      veh.hz = hz / (Math.hypot(hx, hz) || 1)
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
