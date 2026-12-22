import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

/**
 * Vehicle designs. Local frame: +x forward, +y up, +z = the vehicle's right
 * (curb) side, ground at y = 0. The driver sits on the left (-z).
 *
 * Sizes follow published specs (40 ft low-floor transit bus 12.2 × 2.6 m;
 * 16 ft-box straight truck ~7.6 m; full-size pickup ~5.9 m; high-roof van
 * ~5.9 × 2.0 × 2.6 m; sport motorcycle 1.42 m wheelbase, 17 in wheels;
 * scooter 12 in wheels).
 *
 * Lighting follows FMVSS 108 conventions: white headlamps and daytime running
 * strips, amber front turn signals and side markers, red tail / stop lamps, a
 * centre high-mounted stop lamp, white reverse lamps, red rear reflectors, and
 * for vehicles 80 in (2.03 m) or wider: amber clearance + three identification
 * lamps at the top front, red ones at the top rear.
 *
 * Cabins are glass volumes with an interior (dashboard, seats, steering wheel,
 * driver) inside, so the glass reads as glass instead of black paint.
 * Each design returns one merged geometry per material slot.
 */
export type Slot =
  | 'paint'
  | 'accent'
  | 'white'
  | 'glass'
  | 'darkGlass'
  | 'trim'
  | 'chrome'
  | 'tire'
  | 'rim'
  | 'head'
  | 'drl'
  | 'amber'
  | 'tail'
  | 'reverse'
  | 'reflector'
  | 'plate'
  | 'sign'
  | 'interior'
  | 'seat'
  | 'skin'
  | 'shirt'
  | 'jacket'
  | 'pants'
/** A wheel shape (built around its hub at the origin) and where it is mounted; these parts spin. */
export type WheelSet = { radius: number; parts: Partial<Record<Slot, THREE.BufferGeometry>>; mounts: [number, number, number][] }
export type Design = { length: number; width: number; parts: Partial<Record<Slot, THREE.BufferGeometry>>; wheels: WheelSet[] }

type Bag = Partial<Record<Slot, THREE.BufferGeometry[]>>
type V2 = [number, number]
function put(bag: Bag, slot: Slot, g: THREE.BufferGeometry) {
  ;(bag[slot] ??= []).push(g)
}
// wheels are collected separately per vehicle so they can rotate
const wheelSets = new WeakMap<Bag, Map<string, { radius: number; bag: Bag; mounts: [number, number, number][] }>>()
function mountWheel(bag: Bag, key: string, radius: number, at: [number, number, number], build: (wb: Bag) => void) {
  let sets = wheelSets.get(bag)
  if (!sets) wheelSets.set(bag, (sets = new Map()))
  let set = sets.get(key)
  if (!set) {
    set = { radius, bag: {}, mounts: [] }
    build(set.bag)
    sets.set(key, set)
  }
  set.mounts.push(at)
}

function mergeBag(bag: Bag): Partial<Record<Slot, THREE.BufferGeometry>> {
  const parts: Partial<Record<Slot, THREE.BufferGeometry>> = {}
  for (const k of Object.keys(bag) as Slot[]) {
    const list = bag[k]!.map((g) => {
      const n = g.index ? g.toNonIndexed() : g
      for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name)
      return n
    })
    parts[k] = mergeGeometries(list)!
    bag[k]!.forEach((g) => g.dispose())
  }
  return parts
}

function finish(bag: Bag, length: number, width: number): Design {
  const wheels: WheelSet[] = [...(wheelSets.get(bag)?.values() ?? [])].map((w) => ({ radius: w.radius, mounts: w.mounts, parts: mergeBag(w.bag) }))
  return { length, width, parts: mergeBag(bag), wheels }
}


// --- primitives ------------------------------------------------------------------------
const box = (lx: number, ly: number, lz: number, x: number, y: number, z = 0) => new THREE.BoxGeometry(lx, ly, lz).translate(x, y, z)
const rbox = (lx: number, ly: number, lz: number, r: number, x: number, y: number, z = 0) =>
  new RoundedBoxGeometry(lx, ly, lz, 2, Math.min(r, lx / 2 - 0.001, ly / 2 - 0.001, lz / 2 - 0.001)).translate(x, y, z)
const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)

/** Side profile (x, y) extruded across the width; the bevel rounds edges without growing the outline. */
function extrude(points: V2[], depth: number, bevel = 0.04, smooth = false): THREE.BufferGeometry {
  const pts = smooth
    ? new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal').getPoints(points.length * 6).slice(0, -1)
    : points.map(([x, y]) => new THREE.Vector3(x, y, 0))
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y)))
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
    curveSegments: 6,
  })
  g.translate(0, 0, -(depth - 2 * bevel) / 2)
  g.computeVertexNormals()
  return g
}

/** Profile whose bottom edge has wheel arches; `top` runs from the back to the front. */
function archedSide(front: number, back: number, bottom: number, arches: V2[], top: V2[]): V2[] {
  const pts: V2[] = [[front, bottom]]
  for (const [cx, r] of [...arches].sort((a, b) => b[0] - a[0]))
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI
      pts.push([cx + r * Math.cos(a), bottom + r * Math.sin(a)])
    }
  pts.push([back, bottom], ...top)
  return pts
}

/** Slab lying along the side-view line a → b. */
function slab(a: V2, b: V2, thick: number, depth: number, z = 0) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  return new THREE.BoxGeometry(Math.hypot(dx, dy), thick, depth)
    .rotateZ(Math.atan2(dy, dx))
    .translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z)
}

function between(a: THREE.Vector3, b: THREE.Vector3, r1: number, r2 = r1, seg = 10) {
  const d = new THREE.Vector3().subVectors(b, a)
  const g = new THREE.CylinderGeometry(r2, r1, d.length(), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), d.clone().normalize()))
  const m = a.clone().add(b).multiplyScalar(0.5)
  return g.translate(m.x, m.y, m.z)
}

/** Put a part on both sides (z and -z). */
function pair(bag: Bag, slot: Slot, make: (s: 1 | -1) => THREE.BufferGeometry) {
  put(bag, slot, make(1))
  put(bag, slot, make(-1))
}

// --- shared details ----------------------------------------------------------------------
function wheel(bag: Bag, x: number, z: number, r: number, w: number, opts: { dual?: boolean; spokes?: number } = {}) {
  const s = Math.sign(z) || 1
  const n = opts.spokes ?? 5
  mountWheel(bag, `car|${r}|${w}|${opts.dual ? 1 : 0}|${n}|${s}`, r, [x, r, z], (wb) => {
    const outer = (s * w) / 2
    put(wb, 'tire', new THREE.CylinderGeometry(r, r, w, 24).rotateX(Math.PI / 2))
    put(wb, 'tire', new THREE.TorusGeometry(r - 0.04, 0.04, 6, 24).translate(0, 0, outer)) // rounded sidewall
    put(wb, 'trim', new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.03, 20).rotateX(Math.PI / 2).translate(0, 0, outer + s * 0.005)) // dark barrel
    put(wb, 'rim', new THREE.TorusGeometry(r * 0.58, 0.022, 4, 24).translate(0, 0, outer + s * 0.02)) // rim lip
    for (let i = 0; i < n; i++) put(wb, 'rim', new THREE.BoxGeometry(r * 0.48, r * 0.12, 0.03).translate(r * 0.3, 0, 0).rotateZ((i / n) * Math.PI * 2).translate(0, 0, outer + s * 0.02))
    put(wb, 'chrome', new THREE.CylinderGeometry(r * 0.14, r * 0.17, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0, outer + s * 0.035))
    for (let i = 0; i < 5; i++) put(wb, 'chrome', new THREE.CylinderGeometry(0.018, 0.018, 0.03, 6).rotateX(Math.PI / 2).translate(Math.cos((i / 5) * Math.PI * 2) * r * 0.1, Math.sin((i / 5) * Math.PI * 2) * r * 0.1, outer + s * 0.06)) // lug nuts
    if (opts.dual) put(wb, 'tire', new THREE.CylinderGeometry(r, r, w, 24).rotateX(Math.PI / 2).translate(0, 0, -s * (w + 0.03)))
  })
}

/** Rectangular headlamp: dark bezel, chrome reflector, twin lenses, DRL strip on top, amber turn signal outboard. */
function headlamp(bag: Bag, x: number, y: number, z: number, w: number, h: number, opts: { drl?: boolean; turnOut?: number } = {}) {
  pair(bag, 'trim', (s) => box(0.05, h + 0.04, w + 0.04, x - 0.01, y, s * z))
  pair(bag, 'chrome', (s) => box(0.05, h, w, x, y, s * z))
  pair(bag, 'head', (s) => new THREE.CylinderGeometry(h * 0.36, h * 0.36, 0.04, 14).rotateZ(Math.PI / 2).translate(x + 0.015, y, s * (z - w * 0.2)))
  pair(bag, 'head', (s) => new THREE.CylinderGeometry(h * 0.3, h * 0.3, 0.04, 14).rotateZ(Math.PI / 2).translate(x + 0.015, y, s * (z + w * 0.2)))
  if (opts.drl !== false) pair(bag, 'drl', (s) => box(0.03, Math.max(0.02, h * 0.16), w * 0.95, x + 0.02, y + h / 2 + 0.015, s * z))
  const t = opts.turnOut ?? 0.09
  if (t > 0) pair(bag, 'amber', (s) => box(0.05, h * 0.75, t, x + 0.005, y, s * (z + w / 2 + t / 2 + 0.01)))
}

/** Rear lamp cluster: red tail/stop, white reverse, amber turn. */
function tailCluster(bag: Bag, x: number, y: number, z: number, w: number, h: number) {
  pair(bag, 'trim', (s) => box(0.04, h + 0.03, w + 0.03, x + 0.01, y, s * z))
  pair(bag, 'tail', (s) => box(0.04, h, w * 0.6, x, y, s * (z + w * 0.2)))
  pair(bag, 'reverse', (s) => box(0.04, h * 0.45, w * 0.36, x, y - h * 0.26, s * (z - w * 0.31)))
  pair(bag, 'amber', (s) => box(0.04, h * 0.45, w * 0.36, x, y + h * 0.26, s * (z - w * 0.31)))
}

function plate(bag: Bag, x: number, y: number, facing: 1 | -1) {
  put(bag, 'trim', box(0.02, 0.18, 0.36, x, y))
  put(bag, 'plate', box(0.02, 0.15, 0.32, x + facing * 0.006, y))
}

/** Door mirror on a short arm, with an amber repeater on its front edge. */
function mirror(bag: Bag, x: number, y: number, zBody: number, housing: Slot = 'paint', size = 1) {
  pair(bag, 'trim', (s) => box(0.08 * size, 0.04 * size, 0.1 * size, x, y - 0.03 * size, s * (zBody + 0.05 * size)))
  pair(bag, housing, (s) => rbox(0.12 * size, 0.12 * size, 0.2 * size, 0.035 * size, x, y, s * (zBody + 0.16 * size)))
  pair(bag, 'darkGlass', (s) => box(0.01, 0.1 * size, 0.17 * size, x - 0.061 * size, y, s * (zBody + 0.16 * size)))
  pair(bag, 'amber', (s) => box(0.012, 0.018 * size, 0.12 * size, x + 0.06 * size, y - 0.02 * size, s * (zBody + 0.18 * size)))
}

/** Pillar strips on both sides of a glasshouse, along side-view line a → b. */
function pillar(bag: Bag, slot: Slot, a: V2, b: V2, halfW: number, thick = 0.08) {
  pair(bag, slot, (s) => slab(a, b, thick, 0.05, s * (halfW + 0.005)))
}

/** Seated person: torso, shoulders, neck, head with hair, arms reaching forward. */
function seatedPerson(bag: Bag, x: number, y: number, z: number, scale = 1, reach = 0.32) {
  const sh = y + 0.5 * scale
  put(bag, 'shirt', between(v(x - 0.04, y + 0.05, z), v(x, sh, z), 0.15 * scale, 0.17 * scale))
  put(bag, 'shirt', new THREE.SphereGeometry(0.15 * scale, 10, 8).scale(0.8, 0.55, 1.35).translate(x, sh, z))
  put(bag, 'skin', between(v(x, sh, z), v(x + 0.01, sh + 0.1 * scale, z), 0.05 * scale))
  put(bag, 'skin', new THREE.SphereGeometry(0.1 * scale, 12, 10).scale(0.95, 1.12, 0.9).translate(x + 0.02, sh + 0.2 * scale, z))
  put(bag, 'trim', new THREE.SphereGeometry(0.104 * scale, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.97, 1.0, 0.94).translate(x + 0.005, sh + 0.22 * scale, z))
  for (const s of [1, -1]) {
    const a = v(x, sh - 0.03, z + s * 0.17 * scale)
    const hand = v(x + reach, sh - 0.18, z + s * 0.16 * scale)
    put(bag, 'shirt', between(a, hand, 0.05 * scale, 0.04 * scale))
    put(bag, 'skin', new THREE.SphereGeometry(0.04 * scale, 8, 6).translate(hand.x, hand.y, hand.z))
  }
}

/** Driver's place: seat, steering wheel, dashboard, and the driver. */
function cockpit(bag: Bag, o: { seatX: number; floorY: number; z: number; wheelX: number; wheelY: number; dashX: number; dashY: number; width: number; wheelR?: number; tilt?: number }) {
  const { seatX, floorY, z } = o
  put(bag, 'seat', rbox(0.5, 0.12, 0.5, 0.04, seatX + 0.05, floorY + 0.06, z))
  put(bag, 'seat', rbox(0.12, 0.62, 0.5, 0.04, 0, 0.3, 0).rotateZ(0.18).translate(seatX - 0.2, floorY + 0.1, z))
  put(bag, 'seat', rbox(0.1, 0.18, 0.3, 0.04, seatX - 0.3, floorY + 0.82, z))
  put(bag, 'interior', rbox(0.4, 0.22, o.width, 0.05, o.dashX, o.dashY))
  const r = o.wheelR ?? 0.19
  put(bag, 'trim', new THREE.TorusGeometry(r, 0.025, 6, 20).rotateY(Math.PI / 2).rotateZ(o.tilt ?? 0.45).translate(o.wheelX, o.wheelY, z))
  put(bag, 'trim', between(v(o.wheelX, o.wheelY, z), v(o.dashX - 0.1, o.dashY, z), 0.03))
  seatedPerson(bag, seatX - 0.08, floorY + 0.14, z, 1, o.wheelX - seatX + 0.02)
}

function wipers(bag: Bag, x: number, y: number, spread: number, len: number) {
  for (const z of [-spread, spread * 0.15]) put(bag, 'trim', box(0.025, 0.02, len, x, y, z + len / 2 - 0.05).rotateY(0.25))
}

// ======================================================================================
// cars
interface CarSpec {
  L: number
  W: number
  wheelR: number
  axles: [number, number]
  bottom: number
  belt: number
  lower: V2[] // top edge of the lower body, back → front
  glass: V2[] // glasshouse polygon
  aPillar: [V2, V2]
  cPillar: [V2, V2]
  bPillarX: number[]
  roof: { x: number; y: number; len: number }
  doorSeams: number[]
  seatX: number
  floorY: number
  dash: V2
  wheelPos: V2
  head: { x: number; y: number; z: number; w: number; h: number }
  tail: { x: number; y: number; z: number; w: number; h: number }
  chmsl: V2
  mirror: V2
  rearSeat?: number
}

function car(spec: CarSpec, extras?: (bag: Bag) => void): Design {
  const bag: Bag = {}
  const { L, W } = spec
  const hw = W / 2
  const front = L / 2
  const back = -L / 2
  const arch = spec.wheelR + 0.07
  put(bag, 'paint', extrude(archedSide(front, back, spec.bottom, [[spec.axles[0], arch], [spec.axles[1], arch]], spec.lower), W, 0.09))
  // glasshouse (transparent) with painted roof and pillars
  put(bag, 'glass', extrude(spec.glass, W - 0.16, 0.05))
  put(bag, 'paint', rbox(spec.roof.len, 0.07, W - 0.12, 0.035, spec.roof.x, spec.roof.y))
  pillar(bag, 'paint', spec.aPillar[0], spec.aPillar[1], hw - 0.085, 0.09)
  pillar(bag, 'paint', spec.cPillar[0], spec.cPillar[1], hw - 0.085, 0.16)
  // black window seals along the belt line and under the roof edge
  const gx = spec.glass.map((p) => p[0])
  const g0 = Math.min(...gx) + 0.08
  const g1 = Math.max(...gx) - 0.08
  pair(bag, 'trim', (s) => box(g1 - g0, 0.035, 0.02, (g0 + g1) / 2, spec.belt + 0.015, s * (hw - 0.075)))
  pair(bag, 'trim', (s) => box(spec.roof.len, 0.03, 0.02, spec.roof.x, spec.roof.y - 0.045, s * (hw - 0.075)))
  for (const bx of spec.bPillarX) pair(bag, 'trim', (s) => box(0.09, spec.roof.y - spec.belt, 0.05, bx, (spec.roof.y + spec.belt) / 2, s * (hw - 0.08)))
  // interior
  cockpit(bag, { seatX: spec.seatX, floorY: spec.floorY, z: -0.36, wheelX: spec.wheelPos[0], wheelY: spec.wheelPos[1], dashX: spec.dash[0], dashY: spec.dash[1], width: W - 0.3 })
  put(bag, 'seat', rbox(0.12, 0.55, 0.5, 0.04, spec.seatX - 0.2, spec.floorY + 0.42, 0.36))
  if (spec.rearSeat !== undefined) put(bag, 'seat', rbox(0.14, 0.5, W - 0.4, 0.05, spec.rearSeat, spec.floorY + 0.4, 0))
  // body details: door seams, handles, mirrors, wipers
  for (const dx of spec.doorSeams) put(bag, 'trim', box(0.012, spec.belt - spec.bottom - 0.14, W + 0.004, dx, (spec.belt + spec.bottom) / 2 + 0.02))
  for (const dx of spec.doorSeams.slice(1)) pair(bag, 'chrome', (s) => box(0.15, 0.028, 0.02, dx + 0.22, spec.belt - 0.12, s * (hw + 0.004)))
  mirror(bag, spec.mirror[0], spec.mirror[1], hw - 0.04)
  wipers(bag, spec.aPillar[0][0] - 0.1, spec.aPillar[0][1] + 0.03, 0.55, 0.5)
  // front
  const h = spec.head
  headlamp(bag, h.x, h.y, h.z, h.w, h.h)
  const grilleW = (h.z - h.w / 2) * 2 - 0.12
  put(bag, 'trim', rbox(0.05, h.h * 0.9, grilleW, 0.02, h.x - 0.005, h.y - 0.02))
  for (let i = 0; i < 3; i++) put(bag, 'chrome', box(0.055, 0.012, grilleW - 0.08, h.x, h.y - h.h * 0.3 + i * h.h * 0.3))
  put(bag, 'trim', rbox(0.06, 0.1, W - 0.5, 0.03, front - 0.01, spec.bottom + 0.1))
  plate(bag, front + 0.005, spec.bottom + 0.26, 1)
  // rear
  const t = spec.tail
  tailCluster(bag, t.x, t.y, t.z, t.w, t.h)
  put(bag, 'tail', box(0.03, 0.03, 0.4, spec.chmsl[0], spec.chmsl[1]))
  plate(bag, back - 0.005, spec.bottom + 0.3, -1)
  put(bag, 'trim', rbox(0.1, 0.1, W - 0.08, 0.03, back + 0.03, spec.bottom + 0.08))
  pair(bag, 'reflector', (s) => box(0.02, 0.035, 0.12, back - 0.002, spec.bottom + 0.15, s * (hw - 0.2)))
  pair(bag, 'amber', (s) => box(0.1, 0.035, 0.012, front - 0.25, h.y - 0.05, s * (hw + 0.002))) // side markers
  pair(bag, 'tail', (s) => box(0.1, 0.035, 0.012, back + 0.2, t.y, s * (hw + 0.002)))
  for (const x of spec.axles) for (const s of [1, -1] as const) wheel(bag, x, s * (hw - 0.14), spec.wheelR, 0.24)
  extras?.(bag)
  return finish(bag, L, W)
}

export function sedan(taxi = false): Design {
  return car(
    {
      L: 4.75,
      W: 1.82,
      wheelR: 0.33,
      axles: [1.45, -1.38],
      bottom: 0.28,
      belt: 0.95,
      lower: [[-2.375, 0.78], [-2.27, 0.97], [-1.5, 0.98], [0.95, 0.93], [2.0, 0.84], [2.34, 0.74], [2.39, 0.5]],
      glass: [[0.97, 0.92], [0.15, 1.38], [-1.0, 1.4], [-1.56, 0.97]],
      aPillar: [[0.97, 0.93], [0.15, 1.39]],
      cPillar: [[-1.0, 1.4], [-1.56, 0.97]],
      bPillarX: [-0.38],
      roof: { x: -0.42, y: 1.42, len: 1.25 },
      doorSeams: [0.9, -0.38, -1.45],
      seatX: 0.0,
      floorY: 0.45,
      dash: [0.72, 1.0],
      wheelPos: [0.46, 1.1],
      head: { x: 2.36, y: 0.66, z: 0.6, w: 0.42, h: 0.12 },
      tail: { x: -2.385, y: 0.7, z: 0.62, w: 0.46, h: 0.14 },
      chmsl: [-1.5, 1.0],
      mirror: [0.82, 1.02],
      rearSeat: -1.15,
    },
    taxi
      ? (bag) => {
          put(bag, 'trim', rbox(0.5, 0.05, 0.24, 0.02, -0.4, 1.48))
          put(bag, 'sign', rbox(0.46, 0.14, 0.2, 0.04, -0.4, 1.57))
          put(bag, 'trim', box(3.6, 0.07, 1.824, -0.2, 0.72)) // checker stripe
          for (let i = 0; i < 18; i++) put(bag, 'white', box(0.1, 0.035, 1.826, -1.9 + i * 0.2, 0.72 + (i % 2 ? 0.017 : -0.017)))
        }
      : undefined,
  )
}

export function suv(): Design {
  return car(
    {
      L: 4.85,
      W: 1.92,
      wheelR: 0.38,
      axles: [1.5, -1.42],
      bottom: 0.36,
      belt: 1.13,
      lower: [[-2.425, 1.0], [-2.35, 1.14], [-1.6, 1.15], [1.05, 1.12], [2.15, 1.0], [2.4, 0.88], [2.44, 0.58]],
      glass: [[1.07, 1.11], [0.38, 1.62], [-2.18, 1.64], [-2.34, 1.13]],
      aPillar: [[1.07, 1.12], [0.38, 1.63]],
      cPillar: [[-2.0, 1.64], [-2.34, 1.13]],
      bPillarX: [-0.3, -1.35],
      roof: { x: -0.9, y: 1.66, len: 2.55 },
      doorSeams: [1.0, -0.3, -1.4],
      seatX: 0.05,
      floorY: 0.6,
      dash: [0.82, 1.18],
      wheelPos: [0.52, 1.28],
      head: { x: 2.42, y: 0.84, z: 0.62, w: 0.44, h: 0.14 },
      tail: { x: -2.43, y: 1.02, z: 0.72, w: 0.3, h: 0.3 },
      chmsl: [-2.35, 1.62],
      mirror: [0.92, 1.22],
      rearSeat: -1.05,
    },
    (bag) => {
      for (const s of [1, -1]) put(bag, 'chrome', box(2.3, 0.04, 0.04, -0.9, 1.73, s * 0.72)) // roof rails
    },
  )
}

export function pickup(): Design {
  const bag: Bag = {}
  const W = 2.0
  const hw = W / 2
  put(bag, 'paint', extrude(archedSide(2.95, -2.95, 0.42, [[1.85, 0.5], [-1.75, 0.5]], [[-2.95, 1.16], [1.3, 1.16], [2.75, 1.08], [2.97, 0.95]]), W, 0.08))
  put(bag, 'glass', extrude([[1.45, 1.14], [0.92, 1.76], [-0.62, 1.76], [-0.7, 1.14]], W - 0.16, 0.05))
  put(bag, 'paint', rbox(1.6, 0.08, W - 0.12, 0.03, 0.15, 1.8))
  put(bag, 'paint', box(0.1, 0.66, W - 0.14, -0.68, 1.45))
  pillar(bag, 'paint', [1.45, 1.15], [0.92, 1.77], hw - 0.085, 0.09)
  pair(bag, 'trim', (s) => box(0.09, 0.6, 0.05, 0.13, 1.45, s * (hw - 0.08)))
  cockpit(bag, { seatX: 0.35, floorY: 0.62, z: -0.4, wheelX: 0.8, wheelY: 1.28, dashX: 1.15, dashY: 1.2, width: W - 0.3 })
  put(bag, 'seat', rbox(0.12, 0.55, 0.5, 0.04, 0.15, 1.04, 0.4))
  // open bed with liner, ribs, rails, tailgate
  put(bag, 'interior', box(2.1, 0.03, W - 0.2, -1.82, 1.165))
  for (let i = 0; i < 6; i++) put(bag, 'trim', box(2.05, 0.012, 0.05, -1.82, 1.18, -0.75 + i * 0.3))
  pair(bag, 'paint', (s) => box(2.15, 0.06, 0.1, -1.82, 1.2, s * (hw - 0.05)))
  for (const x of [-0.75, 1.3]) put(bag, 'trim', box(0.012, 0.6, W + 0.004, x, 0.85))
  pair(bag, 'chrome', (s) => box(0.15, 0.028, 0.02, -0.5, 1.05, s * (hw + 0.004)))
  put(bag, 'trim', box(0.02, 0.04, W - 0.1, -2.96, 1.1))
  put(bag, 'chrome', box(0.02, 0.03, 0.2, -2.96, 1.03))
  mirror(bag, 1.25, 1.42, hw - 0.04, 'chrome', 1.2)
  wipers(bag, 1.36, 1.2, 0.6, 0.55)
  // front
  put(bag, 'trim', box(0.06, 0.4, 1.2, 2.97, 0.82))
  put(bag, 'chrome', box(0.04, 0.05, 1.3, 2.995, 1.03))
  put(bag, 'chrome', box(0.04, 0.05, 1.3, 2.995, 0.61))
  for (let i = 0; i < 4; i++) put(bag, 'chrome', box(0.04, 0.02, 1.15, 2.99, 0.68 + i * 0.09))
  headlamp(bag, 2.97, 0.92, 0.78, 0.3, 0.16, { turnOut: 0.08 })
  put(bag, 'chrome', rbox(0.2, 0.2, W + 0.04, 0.05, 3.0, 0.46))
  plate(bag, 3.1, 0.46, 1)
  // rear
  tailCluster(bag, -2.97, 0.95, 0.88, 0.16, 0.36)
  put(bag, 'tail', box(0.03, 0.04, 0.4, -0.74, 1.82)) // CHMSL above the rear window
  put(bag, 'chrome', rbox(0.18, 0.18, W + 0.02, 0.05, -2.99, 0.5))
  plate(bag, -3.085, 0.53, -1)
  pair(bag, 'reflector', (s) => box(0.02, 0.04, 0.12, -3.085, 0.5, s * 0.75))
  pair(bag, 'amber', (s) => box(0.1, 0.04, 0.012, 2.7, 0.82, s * (hw + 0.002)))
  pair(bag, 'tail', (s) => box(0.1, 0.04, 0.012, -2.8, 0.82, s * (hw + 0.002)))
  for (const x of [1.85, -1.75]) for (const s of [1, -1]) wheel(bag, x, s * 0.82, 0.42, 0.3, { spokes: 6 })
  return finish(bag, 6.0, 2.0)
}

export function deliveryVan(): Design {
  const bag: Bag = {}
  const W = 2.0
  const hw = W / 2
  put(
    bag,
    'white',
    extrude(archedSide(2.95, -2.95, 0.4, [[2.0, 0.48], [-1.65, 0.48]], [[-2.95, 2.5], [-2.85, 2.6], [0.6, 2.6], [0.6, 1.5], [2.1, 1.5], [2.82, 1.25], [2.97, 1.0]]), W, 0.08),
  )
  put(bag, 'glass', extrude([[0.6, 1.49], [2.12, 1.49], [1.32, 2.57], [0.6, 2.57]], W - 0.14, 0.05))
  put(bag, 'white', rbox(0.8, 0.09, W - 0.06, 0.04, 0.98, 2.56))
  pillar(bag, 'white', [2.12, 1.5], [1.32, 2.58], hw - 0.075, 0.11)
  pair(bag, 'white', (s) => box(0.12, 1.08, 0.05, 0.66, 2.04, s * (hw - 0.07)))
  cockpit(bag, { seatX: 1.0, floorY: 1.0, z: -0.42, wheelX: 1.48, wheelY: 1.68, dashX: 1.9, dashY: 1.58, width: W - 0.3, tilt: 0.75 })
  put(bag, 'seat', rbox(0.12, 0.55, 0.5, 0.04, 0.8, 1.42, 0.42))
  put(bag, 'interior', box(0.04, 1.0, W - 0.2, 0.62, 2.0)) // bulkhead behind the seats
  // livery, seams, sliding door, rear doors
  put(bag, 'accent', box(5.94, 0.22, W + 0.02, -0.05, 1.12))
  put(bag, 'paint', box(3.4, 0.5, W + 0.02, -1.15, 1.85))
  for (const x of [0.55, -0.9]) put(bag, 'trim', box(0.012, 1.85, W + 0.004, x, 1.45))
  put(bag, 'trim', box(0.012, 0.85, W + 0.004, 1.95, 0.95))
  pair(bag, 'trim', (s) => box(0.9, 0.025, 0.02, -0.2, 2.32, s * (hw + 0.004)))
  pair(bag, 'chrome', (s) => box(0.15, 0.028, 0.02, 0.35, 1.32, s * (hw + 0.004)))
  put(bag, 'trim', box(0.02, 2.0, 0.02, -2.96, 1.5))
  pair(bag, 'chrome', (s) => box(0.02, 0.03, 0.14, -2.96, 1.4, s * 0.12))
  pair(bag, 'darkGlass', (s) => box(0.02, 0.5, 0.75, -2.955, 2.05, s * 0.48))
  // front
  mirror(bag, 2.02, 1.85, hw - 0.04, 'trim', 1.5)
  wipers(bag, 2.02, 1.58, 0.6, 0.6)
  headlamp(bag, 2.9, 1.1, 0.68, 0.36, 0.17, { turnOut: 0.09 })
  put(bag, 'trim', box(0.05, 0.3, 1.0, 2.975, 0.86))
  for (let i = 0; i < 3; i++) put(bag, 'chrome', box(0.055, 0.015, 0.95, 2.98, 0.77 + i * 0.09))
  put(bag, 'trim', rbox(0.18, 0.28, W + 0.04, 0.05, 2.99, 0.56))
  plate(bag, 3.085, 0.58, 1)
  // rear: tall vertical lamp clusters, CHMSL at the roof
  tailCluster(bag, -2.97, 1.3, 0.88, 0.14, 0.55)
  put(bag, 'tail', box(0.03, 0.05, 0.36, -2.965, 2.52))
  put(bag, 'trim', rbox(0.16, 0.24, W + 0.02, 0.05, -2.98, 0.55))
  plate(bag, -3.065, 0.75, -1)
  pair(bag, 'reflector', (s) => box(0.02, 0.05, 0.12, -3.065, 0.55, s * 0.75))
  pair(bag, 'amber', (s) => box(0.1, 0.04, 0.012, 2.72, 0.95, s * (hw + 0.002)))
  pair(bag, 'tail', (s) => box(0.1, 0.04, 0.012, -2.82, 0.95, s * (hw + 0.002)))
  for (const x of [2.0, -1.65]) for (const s of [1, -1]) wheel(bag, x, s * 0.84, 0.4, 0.26, { spokes: 6 })
  return finish(bag, 6.0, 2.0)
}

/** Clearance lamps (corners) + three identification lamps (centre) across the top of a wide vehicle. */
function topLamps(bag: Bag, x: number, y: number, halfW: number, slot: Slot, facing: 1 | -1) {
  for (const z of [-halfW + 0.08, halfW - 0.08, -0.25, 0, 0.25]) {
    put(bag, 'trim', box(0.03, 0.07, 0.11, x, y, z))
    put(bag, slot, box(0.03, 0.05, 0.09, x + facing * 0.012, y, z))
  }
}

export function boxTruck(): Design {
  const bag: Bag = {}
  const W = 2.4
  const hw = W / 2
  // cab: lower body, glasshouse, roof, back wall, pillars, wind deflector
  put(bag, 'paint', extrude(archedSide(3.8, 1.5, 0.62, [[2.9, 0.62]], [[1.5, 1.65], [3.66, 1.65], [3.8, 1.45]]), W, 0.07))
  put(bag, 'glass', extrude([[1.62, 1.64], [3.67, 1.64], [3.43, 2.6], [1.62, 2.6]], W - 0.14, 0.05))
  put(bag, 'paint', rbox(2.25, 0.2, W, 0.07, 2.47, 2.68))
  put(bag, 'paint', box(0.14, 1.0, W, 1.57, 2.14))
  pillar(bag, 'paint', [3.67, 1.65], [3.43, 2.61], hw - 0.075, 0.12)
  pair(bag, 'paint', (s) => box(0.1, 0.98, 0.06, 2.15, 2.12, s * (hw - 0.07)))
  put(bag, 'paint', extrude([[1.55, 2.76], [2.95, 2.76], [1.6, 3.32]], 2.2, 0.04))
  topLamps(bag, 3.0, 2.8, 1.0, 'amber', 1)
  cockpit(bag, { seatX: 2.6, floorY: 1.2, z: -0.55, wheelX: 3.1, wheelY: 1.88, dashX: 3.42, dashY: 1.72, width: W - 0.3, wheelR: 0.23, tilt: 1.0 })
  put(bag, 'seat', rbox(0.12, 0.6, 0.5, 0.04, 2.4, 1.62, 0.55))
  put(bag, 'trim', box(0.012, 0.9, W + 0.004, 2.2, 1.1))
  put(bag, 'trim', box(0.012, 0.75, W + 0.004, 3.45, 1.15))
  pair(bag, 'chrome', (s) => box(0.16, 0.03, 0.02, 2.4, 1.52, s * (hw + 0.004)))
  pair(bag, 'chrome', (s) => between(v(2.08, 1.1, s * (hw + 0.04)), v(2.08, 2.0, s * (hw + 0.04)), 0.018))
  pair(bag, 'trim', (s) => box(0.45, 0.05, 0.3, 2.6, 0.85, s * (hw - 0.1)))
  // west-coast mirrors with convex spot mirrors
  for (const s of [1, -1]) {
    put(bag, 'trim', between(v(3.3, 2.35, s * hw), v(3.4, 2.35, s * (hw + 0.28)), 0.015))
    put(bag, 'trim', between(v(3.3, 1.7, s * hw), v(3.4, 1.7, s * (hw + 0.28)), 0.015))
    put(bag, 'trim', rbox(0.07, 0.55, 0.18, 0.03, 3.42, 2.05, s * (hw + 0.3)))
    put(bag, 'darkGlass', box(0.01, 0.5, 0.15, 3.38, 2.05, s * (hw + 0.3)))
    put(bag, 'chrome', new THREE.SphereGeometry(0.07, 10, 6, 0, Math.PI).rotateY(-Math.PI / 2).translate(3.4, 1.62, s * (hw + 0.3)))
  }
  wipers(bag, 3.62, 1.72, 0.9, 0.75)
  // front: chrome grille, lamps, bumper, plate
  put(bag, 'trim', box(0.06, 0.62, 1.4, 3.81, 1.08))
  for (let i = 0; i < 5; i++) put(bag, 'chrome', box(0.07, 0.035, 1.38, 3.83, 0.83 + i * 0.12))
  put(bag, 'chrome', box(0.05, 0.05, 1.5, 3.835, 1.42))
  headlamp(bag, 3.82, 1.33, 0.92, 0.38, 0.22, { turnOut: 0.12 })
  put(bag, 'trim', rbox(0.28, 0.32, W + 0.08, 0.05, 3.86, 0.66))
  plate(bag, 4.005, 0.66, 1)
  pair(bag, 'amber', (s) => box(0.1, 0.05, 0.012, 3.55, 1.25, s * (hw + 0.002)))
  // chassis, fuel tank with straps, battery box
  put(bag, 'trim', box(7.2, 0.28, 1.0, -0.1, 0.78))
  put(bag, 'chrome', new THREE.CylinderGeometry(0.26, 0.26, 0.95, 16).rotateZ(Math.PI / 2).translate(0.75, 0.72, -0.98))
  for (const x of [0.4, 1.1]) put(bag, 'trim', box(0.06, 0.54, 0.56, x, 0.72, -0.98))
  put(bag, 'trim', box(0.7, 0.45, 0.45, 0.8, 0.75, 1.0))
  // cargo box: livery, conspicuity tape, roll-up door, lamps
  put(bag, 'white', rbox(5.3, 2.5, 2.46, 0.05, -1.15, 2.2))
  put(bag, 'accent', box(5.32, 0.32, 2.48, -1.15, 1.32))
  put(bag, 'accent', box(5.32, 0.08, 2.48, -1.15, 1.6))
  for (let i = 0; i < 12; i++) put(bag, i % 2 ? 'white' : 'reflector', box(0.42, 0.05, 2.47, -3.6 + i * 0.44, 1.02))
  for (let i = 0; i < 8; i++) put(bag, 'trim', box(0.03, 0.022, 2.2, -3.81, 1.15 + i * 0.3))
  pair(bag, 'chrome', (s) => box(0.05, 2.45, 0.06, -3.82, 2.2, s * 1.18))
  put(bag, 'chrome', box(0.04, 0.04, 0.3, -3.83, 1.15))
  topLamps(bag, -3.81, 3.36, hw, 'tail', -1)
  topLamps(bag, 1.46, 3.36, hw, 'amber', 1)
  pair(bag, 'amber', (s) => box(0.1, 0.05, 0.012, 1.0, 1.05, s * 1.232))
  pair(bag, 'tail', (s) => box(0.1, 0.05, 0.012, -3.6, 1.05, s * 1.232))
  put(bag, 'trim', box(0.12, 0.14, 2.2, -3.72, 0.55))
  for (let i = 0; i < 6; i++) put(bag, i % 2 ? 'white' : 'reflector', box(0.125, 0.06, 0.36, -3.72, 0.55, -0.9 + i * 0.36))
  tailCluster(bag, -3.83, 0.82, 0.95, 0.34, 0.2)
  pair(bag, 'reflector', (s) => box(0.02, 0.06, 0.06, -3.835, 1.02, s * 0.95))
  plate(bag, -3.79, 0.82, -1)
  wheel(bag, 2.9, 0.98, 0.5, 0.3, { spokes: 8 })
  wheel(bag, 2.9, -0.98, 0.5, 0.3, { spokes: 8 })
  wheel(bag, -2.3, 0.98, 0.5, 0.26, { dual: true, spokes: 8 })
  wheel(bag, -2.3, -0.98, 0.5, 0.26, { dual: true, spokes: 8 })
  return finish(bag, 7.65, 2.46)
}

export function cityBus(): Design {
  const bag: Bag = {}
  const W = 2.55
  const hw = W / 2
  const beltY = 1.6
  const roofY = 2.78
  // lower body (open at the front for the windshield), glass band, roof cap, rear wall
  put(bag, 'white', extrude(archedSide(6.1, -6.1, 0.32, [[3.9, 0.62], [-2.9, 0.62]], [[-6.1, beltY], [5.72, beltY], [5.72, 0.95], [6.12, 0.95]]), W, 0.08))
  put(bag, 'glass', extrude([[-5.96, beltY - 0.01], [5.74, beltY - 0.01], [5.74, 0.94], [6.12, 0.94], [6.1, roofY + 0.01], [-5.96, roofY + 0.01]], W - 0.1, 0.06))
  put(bag, 'white', rbox(12.2, 0.36, W, 0.12, 0, roofY + 0.16))
  put(bag, 'white', box(0.16, roofY - beltY, W, -6.02, (roofY + beltY) / 2))
  put(bag, 'darkGlass', box(0.02, 0.7, 1.9, -6.105, 2.3))
  for (let x = -5.3; x < 5.0; x += 1.45) if (Math.abs(x - 0.1) > 0.7 && Math.abs(x - 4.95) > 0.6) pair(bag, 'white', (s) => box(0.12, roofY - beltY, 0.06, x, (roofY + beltY) / 2, s * (hw - 0.03)))
  pair(bag, 'trim', (s) => box(0.14, roofY - 0.95, 0.14, 6.03, (roofY + 0.95) / 2, s * (hw - 0.07)))
  put(bag, 'trim', box(0.05, roofY - 0.95, 0.06, 6.11, (roofY + 0.95) / 2))
  put(bag, 'trim', box(0.06, 0.06, W - 0.1, 6.1, 0.95))
  // interior: driver, seat rows, some passengers, grab rails
  cockpit(bag, { seatX: 5.15, floorY: 0.75, z: -0.75, wheelX: 5.62, wheelY: 1.38, dashX: 5.9, dashY: 1.05, width: W - 0.3, wheelR: 0.24, tilt: 1.15 })
  let k = 0
  for (let x = 3.6; x > -5.6; x -= 0.86)
    for (const z of [-0.85, -0.42, 0.42, 0.85]) {
      if (x > 3 && z > 0) continue
      if (Math.abs(x - 0.1) < 0.6 && z > 0) continue
      put(bag, 'seat', rbox(0.1, 0.55, 0.4, 0.03, x - 0.2, 1.2, z))
      if ((k++ * 7) % 5 < 2) seatedPerson(bag, x, 0.98, z, 0.95, 0.15)
    }
  for (const z of [-0.6, 0.6]) put(bag, 'chrome', box(11.0, 0.03, 0.03, -0.3, 2.55, z))
  // livery
  put(bag, 'paint', box(12.0, 0.42, W + 0.02, 0, 0.6))
  put(bag, 'accent', slab([-6.0, 1.12], [5.7, 1.38], 0.14, W + 0.03))
  put(bag, 'paint', box(12.0, 0.1, W + 0.02, 0, roofY + 0.06))
  // doors on the curb side
  for (const x of [4.95, 0.1]) {
    put(bag, 'darkGlass', box(1.1, beltY - 0.38, 0.03, x, (beltY + 0.38) / 2, hw + 0.01))
    put(bag, 'trim', box(0.05, beltY - 0.36, 0.04, x, (beltY + 0.38) / 2, hw + 0.02))
    put(bag, 'trim', box(1.16, 0.05, 0.04, x, 0.38, hw + 0.02))
  }
  // route signs, roof HVAC, top lamps, bumpers, lamps, plates, mirrors
  put(bag, 'trim', box(0.05, 0.36, 2.2, 6.11, 2.95))
  put(bag, 'sign', box(0.03, 0.24, 1.9, 6.13, 2.95))
  put(bag, 'trim', box(0.95, 0.22, 0.03, 4.0, 2.92, hw + 0.012))
  put(bag, 'sign', box(0.88, 0.15, 0.03, 4.0, 2.92, hw + 0.018))
  put(bag, 'white', rbox(3.4, 0.34, 1.9, 0.1, -1.6, 3.28))
  put(bag, 'trim', box(3.0, 0.04, 1.6, -1.6, 3.46))
  topLamps(bag, 6.13, 3.08, hw - 0.05, 'amber', 1)
  topLamps(bag, -6.11, 3.08, hw - 0.05, 'tail', -1)
  put(bag, 'trim', rbox(0.2, 0.36, W - 0.05, 0.05, 6.18, 0.52))
  put(bag, 'trim', rbox(0.2, 0.36, W - 0.05, 0.05, -6.18, 0.52))
  headlamp(bag, 6.13, 0.8, 0.88, 0.42, 0.2, { turnOut: 0.12 })
  plate(bag, 6.29, 0.55, 1)
  for (const s of [1, -1])
    for (let i = 0; i < 3; i++) put(bag, i === 2 ? 'amber' : 'tail', new THREE.CylinderGeometry(0.085, 0.085, 0.04, 14).rotateZ(Math.PI / 2).translate(-6.125, 0.85 + i * 0.22, s * 1.05))
  pair(bag, 'reverse', (s) => new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12).rotateZ(Math.PI / 2).translate(-6.125, 0.62, s * 1.05))
  for (let i = 0; i < 6; i++) put(bag, 'trim', box(0.03, 0.04, 1.5, -6.115, 1.0 + i * 0.1))
  plate(bag, -6.29, 0.55, -1)
  pair(bag, 'reflector', (s) => box(0.02, 0.06, 0.12, -6.29, 0.52, s * 0.8))
  for (const x of [5.2, 1.6, -1.6, -5.4]) pair(bag, x > 0 ? 'amber' : 'tail', (s) => box(0.12, 0.05, 0.012, x, 0.9, s * (hw + 0.002)))
  for (const s of [1, -1]) {
    put(bag, 'trim', between(v(6.05, 2.75, s * 1.1), v(6.4, 2.6, s * 1.35), 0.02))
    put(bag, 'trim', rbox(0.08, 0.45, 0.2, 0.03, 6.42, 2.4, s * 1.38))
    put(bag, 'darkGlass', box(0.01, 0.4, 0.17, 6.375, 2.4, s * 1.38))
  }
  // folding bike rack on the front bumper
  put(bag, 'chrome', box(0.04, 0.04, 1.2, 6.36, 0.72))
  pair(bag, 'chrome', (s) => box(0.3, 0.035, 0.035, 6.48, 0.72, s * 0.55))
  wipers(bag, 6.12, 1.05, 1.0, 0.9)
  wheel(bag, 3.9, 1.05, 0.5, 0.32, { spokes: 8 })
  wheel(bag, 3.9, -1.05, 0.5, 0.32, { spokes: 8 })
  wheel(bag, -2.9, 1.0, 0.5, 0.28, { dual: true, spokes: 8 })
  wheel(bag, -2.9, -1.0, 0.5, 0.28, { dual: true, spokes: 8 })
  return finish(bag, 12.5, 2.56)
}

// ======================================================================================
// two-wheelers
function bikeWheel(bag: Bag, x: number, R: number, tube: number, spokes = 5) {
  mountWheel(bag, `bike|${R}|${tube}|${spokes}`, R + tube, [x, R + tube, 0], (wb) => {
    put(wb, 'tire', new THREE.TorusGeometry(R, tube, 8, 28))
    put(wb, 'trim', new THREE.TorusGeometry(R - tube * 0.9, 0.018, 4, 24))
    for (let i = 0; i < spokes; i++) put(wb, 'rim', new THREE.BoxGeometry(R - tube, 0.03, 0.03).translate((R - tube) / 2, 0, 0).rotateZ((i / spokes) * Math.PI * 2))
    put(wb, 'chrome', new THREE.CylinderGeometry(R * 0.55, R * 0.55, 0.012, 18).rotateX(Math.PI / 2).translate(0, 0, 0.05))
    for (let i = 0; i < 6; i++) put(wb, 'trim', new THREE.CylinderGeometry(0.012, 0.012, 0.014, 6).rotateX(Math.PI / 2).translate(Math.cos(i) * R * 0.42, Math.sin(i) * R * 0.42, 0.056)) // disc holes
    put(wb, 'trim', new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10).rotateX(Math.PI / 2))
  })
}

function fender(bag: Bag, x: number, y: number, r: number, width: number, a0: number, a1: number) {
  put(bag, 'paint', new THREE.TorusGeometry(r, 0.022, 4, 20, a1 - a0).scale(1, 1, width / 0.044).rotateZ(a0).translate(x, y, 0))
}

function rider(bag: Bag, hip: THREE.Vector3, lean: number, hands: THREE.Vector3, knee: THREE.Vector3, foot: THREE.Vector3) {
  const shoulder = hip.clone().add(v(Math.sin(lean) * 0.5, Math.cos(lean) * 0.5))
  const neck = hip.clone().add(v(Math.sin(lean) * 0.6, Math.cos(lean) * 0.6))
  put(bag, 'jacket', between(hip.clone().add(v(0, 0.06)), shoulder, 0.16, 0.19))
  put(bag, 'jacket', between(shoulder, neck.clone().add(v(0.02, 0.06)), 0.07, 0.06))
  put(bag, 'jacket', new THREE.SphereGeometry(0.17, 12, 8).scale(1, 0.7, 1.25).translate(shoulder.x, shoulder.y, 0))
  put(bag, 'pants', new THREE.SphereGeometry(0.15, 10, 8).scale(1, 0.8, 1.15).translate(hip.x, hip.y, 0))
  const hc = v(neck.x + 0.03, neck.y + 0.12)
  put(bag, 'paint', new THREE.SphereGeometry(0.145, 16, 12).scale(1.05, 1, 0.95).translate(hc.x, hc.y, 0))
  put(bag, 'darkGlass', new THREE.SphereGeometry(0.149, 14, 8, -0.95, 1.9, 1.05, 0.7).rotateY(Math.PI / 2).translate(hc.x, hc.y, 0)) // visor
  put(bag, 'trim', box(0.12, 0.03, 0.2, hc.x - 0.02, hc.y - 0.13))
  for (const s of [1, -1]) {
    const sh = shoulder.clone().setZ(s * 0.19)
    const hand = hands.clone().setZ(s * Math.abs(hands.z))
    const elbow = sh.clone().lerp(hand, 0.5).add(v(-0.02, -0.08, s * 0.04))
    put(bag, 'jacket', between(sh, elbow, 0.07, 0.06))
    put(bag, 'jacket', new THREE.SphereGeometry(0.06, 8, 6).translate(elbow.x, elbow.y, elbow.z))
    put(bag, 'jacket', between(elbow, hand, 0.058, 0.045))
    put(bag, 'trim', new THREE.SphereGeometry(0.048, 8, 6).translate(hand.x, hand.y, hand.z))
    const h = hip.clone().setZ(s * 0.1)
    const k = knee.clone().setZ(s * Math.abs(knee.z || 0.17))
    const f = foot.clone().setZ(s * Math.abs(foot.z || 0.15))
    put(bag, 'pants', between(h, k, 0.085, 0.065))
    put(bag, 'pants', new THREE.SphereGeometry(0.066, 8, 6).translate(k.x, k.y, k.z))
    put(bag, 'pants', between(k, f, 0.06, 0.045))
    put(bag, 'trim', rbox(0.25, 0.1, 0.11, 0.03, f.x + 0.06, f.y - 0.02, f.z))
  }
}

export function motorcycle(): Design {
  const bag: Bag = {}
  const R = 0.265
  const T = 0.06
  const axleY = R + T
  bikeWheel(bag, 0.71, R, T)
  bikeWheel(bag, -0.71, R, T)
  const rake = (25 * Math.PI) / 180
  const top = v(0.71 - Math.sin(rake) * 0.78, axleY + Math.cos(rake) * 0.78)
  pair(bag, 'chrome', (s) => between(v(0.71, axleY, s * 0.09), top.clone().setZ(s * 0.09), 0.024))
  pair(bag, 'trim', (s) => between(v(0.69, axleY + 0.05, s * 0.09), v(0.6, axleY + 0.3, s * 0.09), 0.034))
  put(bag, 'trim', box(0.06, 0.04, 0.22, top.x, top.y - 0.08))
  // headlight with DRL ring, instrument, bars, mirrors, turn signals
  put(bag, 'chrome', new THREE.CylinderGeometry(0.085, 0.07, 0.12, 16).rotateZ(Math.PI / 2).translate(top.x + 0.12, top.y - 0.07, 0))
  put(bag, 'head', new THREE.CircleGeometry(0.075, 16).rotateY(Math.PI / 2).translate(top.x + 0.182, top.y - 0.07, 0))
  put(bag, 'drl', new THREE.TorusGeometry(0.075, 0.008, 4, 20).rotateY(Math.PI / 2).translate(top.x + 0.183, top.y - 0.07, 0))
  put(bag, 'trim', new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12).rotateZ(1.2).translate(top.x - 0.02, top.y + 0.04, 0))
  put(bag, 'trim', between(v(top.x - 0.06, top.y + 0.05, -0.34), v(top.x - 0.06, top.y + 0.05, 0.34), 0.017))
  pair(bag, 'trim', (s) => between(v(top.x - 0.06, top.y + 0.05, s * 0.3), v(top.x - 0.1, top.y + 0.26, s * 0.38), 0.008))
  pair(bag, 'darkGlass', (s) => new THREE.SphereGeometry(0.05, 10, 6).scale(0.4, 0.7, 1).translate(top.x - 0.1, top.y + 0.28, s * 0.4))
  pair(bag, 'amber', (s) => between(v(top.x + 0.08, top.y - 0.07, s * 0.08), v(top.x + 0.1, top.y - 0.07, s * 0.2), 0.022))
  fender(bag, 0.71, axleY, R + T + 0.04, 0.13, 0.35, 1.9)
  fender(bag, -0.71, axleY, R + T + 0.04, 0.14, 1.2, 2.3)
  // frame, tank, seat, tail, plate, rear signals
  put(bag, 'trim', between(top.clone().add(v(0, -0.02)), v(-0.2, 0.55), 0.035))
  put(bag, 'paint', new THREE.SphereGeometry(0.2, 18, 12).scale(1.5, 0.72, 0.78).translate(0.15, 0.93, 0))
  put(bag, 'chrome', new THREE.CylinderGeometry(0.035, 0.035, 0.02, 10).translate(0.2, 1.075, 0))
  put(bag, 'trim', rbox(0.6, 0.08, 0.27, 0.035, -0.32, 0.89))
  put(bag, 'paint', extrude([[-0.5, 0.8], [-0.8, 0.86], [-1.0, 0.98], [-0.97, 1.03], [-0.75, 0.97], [-0.52, 0.94]], 0.22, 0.03, true))
  put(bag, 'tail', box(0.03, 0.05, 0.12, -0.99, 0.99))
  put(bag, 'trim', between(v(-0.9, 0.95), v(-1.05, 0.72), 0.015))
  put(bag, 'plate', box(0.02, 0.12, 0.2, -1.06, 0.66))
  pair(bag, 'amber', (s) => between(v(-0.95, 0.82, s * 0.06), v(-0.97, 0.82, s * 0.18), 0.02))
  pair(bag, 'reflector', (s) => box(0.02, 0.03, 0.04, -1.07, 0.58, s * 0.05))
  // engine, swingarm, exhaust, shock
  put(bag, 'trim', rbox(0.46, 0.34, 0.3, 0.05, 0.05, 0.56))
  for (let i = 0; i < 4; i++) put(bag, 'chrome', box(0.26, 0.018, 0.33, 0.1, 0.66 + i * 0.045))
  put(bag, 'chrome', new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16).rotateX(Math.PI / 2).translate(0.0, 0.5, 0.165))
  pair(bag, 'trim', (s) => between(v(-0.12, 0.5, s * 0.1), v(-0.71, axleY, s * 0.1), 0.03))
  put(bag, 'chrome', between(v(-0.05, 0.38, 0.17), v(-0.75, 0.5, 0.19), 0.045, 0.055))
  put(bag, 'trim', between(v(-0.5, 0.72, 0.12), v(-0.62, 0.42, 0.12), 0.03))
  rider(bag, v(-0.24, 0.97), (33 * Math.PI) / 180, v(top.x - 0.06, top.y + 0.05, 0.3), v(0.16, 0.8, 0.2), v(-0.06, 0.4, 0.2))
  return finish(bag, 2.15, 0.8)
}

export function scooter(): Design {
  const bag: Bag = {}
  const R = 0.2
  const T = 0.065
  const axleY = R + T
  bikeWheel(bag, 0.62, R, T, 6)
  bikeWheel(bag, -0.62, R, T, 6)
  put(
    bag,
    'paint',
    extrude(
      [[0.42, 0.3], [-0.28, 0.3], [-0.5, 0.42], [-0.9, 0.5], [-1.0, 0.66], [-0.9, 0.82], [-0.28, 0.82], [-0.2, 0.52], [-0.05, 0.46], [0.32, 0.46], [0.42, 0.62], [0.48, 1.0], [0.58, 1.1], [0.68, 0.95], [0.74, 0.6], [0.62, 0.38]],
      0.4,
      0.06,
      true,
    ),
  )
  put(bag, 'trim', box(0.6, 0.02, 0.3, 0.06, 0.475))
  put(bag, 'trim', rbox(0.66, 0.1, 0.32, 0.045, -0.55, 0.87))
  put(bag, 'chrome', between(v(0.62, axleY), v(0.7, 0.72), 0.03))
  fender(bag, 0.62, axleY, R + T + 0.035, 0.15, 0.1, 2.2)
  put(bag, 'trim', between(v(0.6, 1.05), v(0.44, 1.16), 0.035))
  put(bag, 'paint', rbox(0.14, 0.09, 0.5, 0.04, 0.44, 1.17))
  put(bag, 'trim', between(v(0.42, 1.16, -0.34), v(0.42, 1.16, 0.34), 0.018))
  pair(bag, 'trim', (s) => between(v(0.42, 1.18, s * 0.22), v(0.38, 1.38, s * 0.3), 0.008))
  pair(bag, 'darkGlass', (s) => new THREE.SphereGeometry(0.045, 10, 6).scale(0.4, 0.7, 1).translate(0.38, 1.4, s * 0.31))
  pair(bag, 'amber', (s) => box(0.03, 0.04, 0.08, 0.51, 1.17, s * 0.25))
  put(bag, 'head', new THREE.CircleGeometry(0.07, 16).rotateY(Math.PI / 2).translate(0.755, 0.82, 0))
  put(bag, 'drl', box(0.02, 0.02, 0.16, 0.74, 0.92))
  put(bag, 'glass', slab([0.5, 1.1], [0.42, 1.36], 0.015, 0.36))
  put(bag, 'tail', box(0.03, 0.06, 0.2, -0.995, 0.7))
  pair(bag, 'amber', (s) => box(0.03, 0.04, 0.06, -0.99, 0.62, s * 0.14))
  put(bag, 'plate', box(0.02, 0.11, 0.18, -1.0, 0.52))
  put(bag, 'white', rbox(0.36, 0.28, 0.32, 0.05, -0.9, 0.99))
  put(bag, 'accent', box(0.365, 0.06, 0.325, -0.9, 1.0))
  rider(bag, v(-0.36, 0.98), (14 * Math.PI) / 180, v(0.42, 1.16, 0.27), v(0.02, 0.94, 0.17), v(0.12, 0.53, 0.14))
  return finish(bag, 1.95, 0.7)
}

export const VEHICLE_DESIGNS = { sedan: () => sedan(false), taxi: () => sedan(true), suv, pickup, deliveryVan, boxTruck, cityBus, motorcycle, scooter }
