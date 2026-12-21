import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LANES, STOP_FAR, STOP_NEAR, signalState } from './layout'
import { glowTexture, rng } from './textures'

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
const CAR_LEN = 4.6
const PAINTS = ['#f4f1ec', '#0f0f14', '#e63b7a', '#2bb3b1', '#f2a33a', '#6a4cff', '#c9ccd4', '#b3122e', '#f7d046']

interface Car {
  group: THREE.Group
  lane: LaneKey
  offset: number // lateral coordinate
  pos: number
  v: number
  vmax: number
  tail: THREE.MeshBasicMaterial
}

/** Side-profile shape extruded across the car's width (x = length, y = height). */
function profile(points: [number, number][], depth: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 })
  g.translate(0, 0, -depth / 2)
  g.computeVertexNormals()
  return g
}

export function carGeometries() {
  // sedan: body up to the beltline, glass greenhouse on top, painted roof panel
  const body = profile([[-2.32, 0.36], [2.28, 0.36], [2.36, 0.6], [2.2, 0.79], [0.95, 0.9], [-1.95, 0.96], [-2.32, 0.86]], 1.66, 0.07)
  const cabin = profile([[0.95, 0.9], [0.22, 1.36], [-1.12, 1.36], [-1.88, 0.95]], 1.52, 0.04)
  const roof = new THREE.BoxGeometry(1.36, 0.06, 1.5).translate(-0.45, 1.41, 0)
  // SUV / taxi-van: taller, boxier
  const suvBody = profile([[-2.4, 0.4], [2.34, 0.4], [2.42, 0.72], [2.26, 0.98], [1.15, 1.06], [-2.3, 1.1], [-2.42, 1.0]], 1.76, 0.08)
  const suvCabin = profile([[1.15, 1.06], [0.5, 1.6], [-2.2, 1.6], [-2.3, 1.1]], 1.62, 0.04)
  const suvRoof = new THREE.BoxGeometry(2.6, 0.07, 1.62).translate(-0.85, 1.65, 0)
  const wheel = new THREE.CylinderGeometry(0.37, 0.37, 0.3, 18).rotateX(Math.PI / 2)
  const rim = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 12).rotateX(Math.PI / 2)
  const lamp = new THREE.BoxGeometry(0.06, 0.13, 0.42)
  return { body, cabin, roof, suvBody, suvCabin, suvRoof, wheel, rim, lamp }
}

export function Traffic({ count, physicalPaint }: { count: number; physicalPaint: boolean }) {
  const shared = useMemo(() => {
    const geos = carGeometries()
    const paints = PAINTS.map((c) =>
      physicalPaint
        ? new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 })
        : new THREE.MeshStandardMaterial({ color: c, metalness: 0.55, roughness: 0.3 }),
    )
    const glass = new THREE.MeshStandardMaterial({ color: '#0b0c12', metalness: 0.9, roughness: 0.06, envMapIntensity: 1.6 })
    const tire = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.9 })
    const rim = new THREE.MeshStandardMaterial({ color: '#b8bcc4', metalness: 0.9, roughness: 0.3 })
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3df').multiplyScalar(5), toneMapped: false })
    const beam = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color('#ffe6c4').multiplyScalar(0.5),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const beamGeo = new THREE.PlaneGeometry(7, 3.2).rotateX(-Math.PI / 2)
    return { geos, paints, glass, tire, rim, head, beam, beamGeo }
  }, [physicalPaint])

  const cars = useMemo(() => {
    const r = rng(99)
    const out: Car[] = []
    const laneKeys = Object.keys(LANES) as LaneKey[]
    for (let i = 0; i < count; i++) {
      const lane = laneKeys[i % laneKeys.length]
      const lanes = LANES[lane]
      const offset = lanes[Math.floor(i / laneKeys.length) % 2]
      const g = new THREE.Group()
      const suv = r() < 0.35
      const paint = shared.paints[Math.floor(r() * shared.paints.length)]
      const body = new THREE.Mesh(suv ? shared.geos.suvBody : shared.geos.body, paint)
      const cabin = new THREE.Mesh(suv ? shared.geos.suvCabin : shared.geos.cabin, shared.glass)
      const roof = new THREE.Mesh(suv ? shared.geos.suvRoof : shared.geos.roof, paint)
      body.castShadow = true
      g.add(body, cabin, roof)
      for (const [x, z] of [
        [1.48, 0.86],
        [1.48, -0.86],
        [-1.48, 0.86],
        [-1.48, -0.86],
      ]) {
        const w = new THREE.Mesh(shared.geos.wheel, shared.tire)
        w.position.set(x, 0.37, z)
        const rimMesh = new THREE.Mesh(shared.geos.rim, shared.rim)
        rimMesh.position.set(x, 0.37, z)
        g.add(w, rimMesh)
      }
      const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1530').multiplyScalar(1.6), toneMapped: false })
      const halfL = suv ? 2.44 : 2.38
      const lampY = suv ? 0.82 : 0.66
      for (const z of [0.62, -0.62]) {
        const h = new THREE.Mesh(shared.geos.lamp, shared.head)
        h.position.set(halfL, lampY, z)
        const t = new THREE.Mesh(shared.geos.lamp, tail)
        t.position.set(-halfL, lampY, z)
        g.add(h, t)
      }
      const beam = new THREE.Mesh(shared.beamGeo, shared.beam)
      beam.position.set(halfL + 3.6, 0.03, 0)
      g.add(beam)

      const def = LANE_DEFS[lane]
      // heading: local +x is forward
      g.rotation.y = def.axis === 'x' ? (def.dir === 1 ? 0 : Math.PI) : def.dir === 1 ? -Math.PI / 2 : Math.PI / 2
      const pos = -RANGE + ((i * 53.7 + r() * 30) % (RANGE * 2))
      out.push({ group: g, lane, offset, pos, v: 6 + r() * 4, vmax: 9 + r() * 5, tail })
    }
    return out
  }, [count, shared])

  useEffect(
    () => () => {
      cars.forEach((c) => c.tail.dispose())
    },
    [cars],
  )
  useEffect(
    () => () => {
      Object.values(shared.geos).forEach((g) => g.dispose())
      shared.paints.forEach((m) => m.dispose())
      shared.glass.dispose()
      shared.tire.dispose()
      shared.rim.dispose()
      shared.head.dispose()
      shared.beam.dispose()
      shared.beamGeo.dispose()
    },
    [shared],
  )

  const root = useRef<THREE.Group>(null)

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const t = clock.elapsedTime
    for (const car of cars) {
      const def = LANE_DEFS[car.lane]
      const front = car.pos + def.dir * (CAR_LEN / 2)
      let target = car.vmax

      // traffic light
      const light = signalState(def.signal, t)
      const toStop = (def.stop - front) * def.dir
      if (light !== 'green' && toStop > -0.3 && toStop < 45) {
        const canStop = toStop > (car.v * car.v) / (2 * 6) - 1
        if (light === 'red' || canStop) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 4.5 * (toStop - 0.6))))
      }

      // car following (same lane line)
      let gap = Infinity
      for (const o of cars) {
        if (o === car || o.lane !== car.lane || o.offset !== car.offset) continue
        const d = (o.pos - car.pos) * def.dir
        if (d > 0 && d < gap) gap = d
      }
      if (gap < Infinity) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 5 * (gap - CAR_LEN - 2.6))))

      const dv = THREE.MathUtils.clamp(target - car.v, -9 * dt, 2.6 * dt)
      const braking = dv < -0.02 || car.v < 0.3
      car.v = Math.max(0, car.v + dv)
      car.pos += car.v * def.dir * dt
      if (car.pos * def.dir > RANGE) car.pos -= def.dir * RANGE * 2

      car.tail.color.setRGB(1, 0.08, 0.15).multiplyScalar(braking ? 4.5 : 1.4)
      if (def.axis === 'x') car.group.position.set(car.pos, 0, car.offset)
      else car.group.position.set(car.offset, 0, car.pos)
    }
  })

  return (
    <group ref={root}>
      {cars.map((c, i) => (
        <primitive key={i} object={c.group} />
      ))}
    </group>
  )
}
