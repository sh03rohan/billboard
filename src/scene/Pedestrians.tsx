import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { CURB_H } from './layout'
import { rng } from './textures'

/**
 * Articulated pedestrians with a biomechanically based walk cycle.
 *
 * Proportions (fractions of stature H, after Drillis & Contini as reproduced in
 * standard biomechanics texts): hip joint 0.530 H, knee 0.285 H, ankle 0.039 H,
 * shoulder 0.818 H, shoulder width 0.259 H, upper arm 0.186 H, forearm 0.146 H,
 * foot 0.152 H, head ≈ 1/7.5 H.
 *
 * Gait (normal walking): stance ≈ 60 % / swing ≈ 40 % of the cycle; hip ≈ 30°
 * flexion at heel strike to ≈ 10° extension at toe-off; knee ≈ 15° loading
 * flexion in early stance and ≈ 60° peak flexion in swing; arms swing opposite
 * the legs; the body's vertical motion (~4 cm) is not faked: the figure is
 * lowered each frame until its lowest foot touches the ground.
 */
const H = 1.72
const HIP_Y = 0.53 * H
const THIGH = (0.53 - 0.285) * H
const SHIN = (0.285 - 0.039) * H
const ANKLE_Y = 0.039 * H
const FOOT = 0.152 * H
const HIP_HALF = 0.085
const WAIST_Y = HIP_Y + 0.07
const SHOULDER_Y = 0.818 * H
const SHOULDER_HALF = (0.259 * H) / 2 - 0.045
const UPPER_ARM = 0.186 * H
const FOREARM = 0.146 * H
const STRIDE = 1.3 // m per full cycle (two steps) at H, scaled per person

const PATHS: [number, number, number, number][] = [
  [-110, 5.9, 3, 5.9],
  [5.9, -110, 5.9, 3],
  [-110, 26.4, 3, 26.4],
  [26.4, -110, 26.4, 3],
]

const SHIRTS = ['#f4f1ec', '#1d1d24', '#e8506e', '#3a8fd8', '#f2b33a', '#5bb89a', '#8a5cd8', '#d8d0c0', '#c0392b', '#2f4858', '#ff8f6b', '#7fb3d5']
const PANTS = ['#1f2a44', '#2b2b2f', '#3d3a36', '#6b5b45', '#1c3a5e', '#d8cfc0', '#4a4a52']
const SKINS = ['#8d5a3b', '#a8714a', '#c68b5e', '#6b4226', '#e0b08a', '#9c6644', '#b98563']
const HAIRS = ['#120d0a', '#1f1610', '#3a2618', '#0c0c0c', '#4a3020']
const SHOES = ['#141414', '#f2f2f2', '#5a3a22', '#2a2a40']

// --- keyframed gait curves (phase 0 = heel strike of this leg) -------------------
type Keys = [number, number][]
function sample(keys: Keys, p: number): number {
  for (let i = 1; i < keys.length; i++) {
    const [p1, v1] = keys[i]
    const [p0, v0] = keys[i - 1]
    if (p <= p1) {
      const t = (p - p0) / (p1 - p0)
      return v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos(Math.PI * t)) // smooth ease between keys
    }
  }
  return keys[keys.length - 1][1]
}
const D = Math.PI / 180
const HIP_KEYS: Keys = [[0, 30], [0.3, 8], [0.55, -10], [0.6, -8], [0.85, 26], [1, 30]]
const KNEE_KEYS: Keys = [[0, 4], [0.15, 15], [0.4, 4], [0.6, 38], [0.72, 60], [0.88, 22], [0.97, 3], [1, 4]]
const FOOT_PITCH_KEYS: Keys = [[0, 12], [0.1, 0], [0.45, 0], [0.6, -28], [0.7, -12], [0.88, 6], [1, 12]] // + = toes up

// --- geometry -------------------------------------------------------------------
/** Tapered limb hanging down from a joint at the origin (lathe profile). */
function limb(length: number, rTop: number, rMid: number, rBottom: number, segs = 10): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.02),
    new THREE.Vector2(rTop * 0.85, 0.01),
    new THREE.Vector2(rTop, -length * 0.08),
    new THREE.Vector2(rMid, -length * 0.4),
    new THREE.Vector2(rBottom, -length * 0.92),
    new THREE.Vector2(rBottom * 0.8, -length),
    new THREE.Vector2(0.001, -length - 0.01),
  ]
  return new THREE.LatheGeometry(pts, segs)
}

function figureGeometries() {
  const thigh = limb(THIGH, 0.095, 0.08, 0.06)
  const shin = limb(SHIN, 0.06, 0.064, 0.042) // calf bulge
  const foot = new RoundedBoxGeometry(0.095, 0.075, FOOT, 2, 0.03).translate(0, -ANKLE_Y + 0.0375, FOOT / 2 - 0.06)
  const pelvis = new RoundedBoxGeometry(0.33, 0.21, 0.21, 3, 0.09).translate(0, HIP_Y + 0.025, 0)
  // torso from the waist up: lathe with chest and shoulders, flattened front-to-back
  const torso = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.04),
      new THREE.Vector2(0.158, -0.04),
      new THREE.Vector2(0.152, 0.1),
      new THREE.Vector2(0.178, 0.28),
      new THREE.Vector2(0.205, SHOULDER_Y - WAIST_Y - 0.08),
      new THREE.Vector2(0.2, SHOULDER_Y - WAIST_Y),
      new THREE.Vector2(0.11, SHOULDER_Y - WAIST_Y + 0.05),
      new THREE.Vector2(0.001, SHOULDER_Y - WAIST_Y + 0.06),
    ],
    16,
  ).scale(1, 1, 0.66)
  // head + neck (skin), origin at the base of the neck
  const neck = new THREE.CylinderGeometry(0.05, 0.058, 0.07, 10).translate(0, 0.035, 0)
  const head = new THREE.SphereGeometry(0.11, 14, 12).scale(0.92, 1.12, 1).translate(0, 0.165, 0.01)
  const nose = new THREE.ConeGeometry(0.018, 0.04, 6).rotateX(Math.PI / 2).translate(0, 0.155, 0.12)
  const headNeck = mergeGeometries([neck, head, nose])!
  const hair = new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.93, 1.1, 1.02).translate(0, 0.18, -0.008)
  const deltoid = new THREE.SphereGeometry(0.068, 10, 8).scale(1, 1.1, 0.95).translate(0, -0.02, 0)
  const upperArmOnly = limb(UPPER_ARM, 0.06, 0.054, 0.043, 10)
  const upperArm = mergeGeometries([deltoid, upperArmOnly])!
  const forearmOnly = limb(FOREARM, 0.043, 0.04, 0.03, 10)
  const hand = new THREE.SphereGeometry(0.045, 8, 6).scale(0.75, 1.5, 0.55).translate(0, -FOREARM - 0.06, 0)
  const forearm = mergeGeometries([forearmOnly, hand])!
  ;[neck, head, nose, forearmOnly, hand, deltoid, upperArmOnly].forEach((g) => g.dispose())
  return { thigh, shin, foot, pelvis, torso, headNeck, hair, upperArm, forearm }
}

interface Walker {
  path: number
  t: number
  dir: 1 | -1
  speed: number
  phase: number
  lateral: number
  scale: number
  armAmp: number
}

const PART_KEYS = ['torso', 'pelvis', 'headNeck', 'hair', 'upperArm', 'forearm', 'thigh', 'shin', 'foot'] as const
type PartKey = (typeof PART_KEYS)[number]
const PAIRED: Record<PartKey, boolean> = { torso: false, pelvis: false, headNeck: false, hair: false, upperArm: true, forearm: true, thigh: true, shin: true, foot: true }

export function Pedestrians({ count, paths = PATHS }: { count: number; paths?: [number, number, number, number][] }) {
  const built = useMemo(() => {
    const geos = figureGeometries()
    const mat = (rough = 0.85) => new THREE.MeshStandardMaterial({ roughness: rough })
    const mats: Record<PartKey, THREE.MeshStandardMaterial> = {
      torso: mat(),
      pelvis: mat(),
      headNeck: mat(0.65),
      hair: mat(0.6),
      upperArm: mat(),
      forearm: mat(0.65),
      thigh: mat(),
      shin: mat(),
      foot: mat(0.5),
    }
    const meshes = {} as Record<PartKey, THREE.InstancedMesh>
    for (const k of PART_KEYS) {
      const m = new THREE.InstancedMesh(geos[k], mats[k], PAIRED[k] ? count * 2 : count)
      m.frustumCulled = false
      m.castShadow = k === 'torso' || k === 'thigh' || k === 'shin'
      meshes[k] = m
    }
    const r = rng(314)
    const c = new THREE.Color()
    const walkers: Walker[] = []
    for (let i = 0; i < count; i++) {
      const scale = 0.9 + r() * 0.16
      const speed = 1.05 + r() * 0.35
      walkers.push({ path: i % paths.length, t: r(), dir: r() < 0.5 ? 1 : -1, speed, phase: r(), lateral: (r() - 0.5) * 1.0, scale, armAmp: 14 + (speed - 1) * 22 + r() * 4 })
      const shirt = SHIRTS[Math.floor(r() * SHIRTS.length)]
      const pants = r() < 0.12 ? shirt : PANTS[Math.floor(r() * PANTS.length)] // some wear one-colour outfits / dresses
      const skin = SKINS[Math.floor(r() * SKINS.length)]
      const set = (k: PartKey, color: string) => {
        if (PAIRED[k]) {
          meshes[k].setColorAt(i * 2, c.set(color))
          meshes[k].setColorAt(i * 2 + 1, c.set(color))
        } else meshes[k].setColorAt(i, c.set(color))
      }
      set('torso', shirt)
      set('upperArm', shirt)
      set('pelvis', pants)
      set('thigh', pants)
      set('shin', pants)
      set('headNeck', skin)
      set('forearm', skin)
      set('hair', HAIRS[Math.floor(r() * HAIRS.length)])
      set('foot', SHOES[Math.floor(r() * SHOES.length)])
    }
    return { geos, mats, meshes, walkers }
  }, [count, paths])

  useEffect(
    () => () => {
      Object.values(built.geos).forEach((g) => g.dispose())
      Object.values(built.mats).forEach((m) => m.dispose())
    },
    [built],
  )

  // scratch objects (no allocation per frame)
  const s = useMemo(
    () => ({
      body: new THREE.Matrix4(),
      pelvis: new THREE.Matrix4(),
      torso: new THREE.Matrix4(),
      a: new THREE.Matrix4(),
      b: new THREE.Matrix4(),
      c: new THREE.Matrix4(),
      t: new THREE.Matrix4(),
      rx: new THREE.Matrix4(),
      ry: new THREE.Matrix4(),
      rz: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      sc: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
    }),
    [],
  )

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const { meshes } = built
    built.walkers.forEach((w, i) => {
      // --- travel along the sidewalk -----------------------------------------
      const [x0, z0, x1, z1] = paths[w.path]
      const len = Math.hypot(x1 - x0, z1 - z0)
      w.t += (w.dir * w.speed * dt) / len
      if (w.t > 1 || w.t < 0) {
        w.t = Math.min(1, Math.max(0, w.t))
        w.dir = w.t >= 1 ? -1 : 1
      }
      const stride = STRIDE * w.scale
      w.phase = (w.phase + (w.speed * dt) / stride) % 1

      // --- joint angles for both legs (right leg half a cycle later) ----------
      const pL = w.phase
      const pR = (w.phase + 0.5) % 1
      const hipL = sample(HIP_KEYS, pL) * D
      const hipR = sample(HIP_KEYS, pR) * D
      const kneeL = sample(KNEE_KEYS, pL) * D
      const kneeR = sample(KNEE_KEYS, pR) * D
      const footL = sample(FOOT_PITCH_KEYS, pL) * D
      const footR = sample(FOOT_PITCH_KEYS, pR) * D

      // lowest point of each foot relative to the hip joint (sagittal plane)
      const footLow = (hip: number, knee: number, pitch: number) => {
        const ankle = -THIGH * Math.cos(hip) - SHIN * Math.cos(hip - knee)
        const toeDrop = Math.min(0, Math.sin(pitch) * (FOOT - 0.06)) // toes down at push-off
        const heelDrop = Math.min(0, -Math.sin(pitch) * 0.06) // heel down at heel strike
        return ankle - ANKLE_Y + Math.min(toeDrop, heelDrop)
      }
      const lowest = Math.min(footLow(hipL, kneeL, footL), footLow(hipR, kneeR, footR))
      const hipHeight = -lowest // keeps the supporting foot on the ground → natural ~4 cm bob

      // pelvis rotation and lateral sway follow the stance leg
      const cyc = w.phase * Math.PI * 2
      const pelvisYaw = Math.sin(cyc) * 5 * D
      const sway = Math.cos(cyc) * 0.018

      // --- body matrix ------------------------------------------------------------
      const dx = (x1 - x0) / len
      const dz = (z1 - z0) / len
      const heading = Math.atan2(dx * w.dir, dz * w.dir)
      s.q.setFromAxisAngle(s.up, heading)
      s.p.set(x0 + (x1 - x0) * w.t - dz * w.lateral, CURB_H, z0 + (z1 - z0) * w.t + dx * w.lateral)
      s.sc.setScalar(w.scale)
      s.body.compose(s.p, s.q, s.sc)
      // raise/lower so the hip sits at the computed height above the ground
      s.body.multiply(s.t.makeTranslation(sway, hipHeight - HIP_Y, 0))

      s.pelvis.copy(s.body).multiply(s.ry.makeRotationY(pelvisYaw))
      meshes.pelvis.setMatrixAt(i, s.pelvis)
      // torso counter-rotates against the pelvis, slight forward lean
      s.torso
        .copy(s.body)
        .multiply(s.t.makeTranslation(0, WAIST_Y, 0))
        .multiply(s.ry.makeRotationY(-pelvisYaw * 0.8))
        .multiply(s.rx.makeRotationX(3 * D))
      meshes.torso.setMatrixAt(i, s.torso)
      s.a.copy(s.torso).multiply(s.t.makeTranslation(0, SHOULDER_Y - WAIST_Y + 0.045, 0))
      meshes.headNeck.setMatrixAt(i, s.a)
      meshes.hair.setMatrixAt(i, s.a)

      // --- legs ----------------------------------------------------------------------
      const leg = (side: -1 | 1, hip: number, knee: number, pitch: number, slot: number) => {
        s.a.copy(s.pelvis).multiply(s.t.makeTranslation(side * HIP_HALF, HIP_Y, 0)).multiply(s.rx.makeRotationX(-hip))
        meshes.thigh.setMatrixAt(slot, s.a)
        s.b.copy(s.a).multiply(s.t.makeTranslation(0, -THIGH, 0)).multiply(s.rx.makeRotationX(knee))
        meshes.shin.setMatrixAt(slot, s.b)
        // foot keeps its world pitch: undo the thigh+shin rotation
        s.c.copy(s.b).multiply(s.t.makeTranslation(0, -SHIN, 0)).multiply(s.rx.makeRotationX(pitch + hip - knee))
        meshes.foot.setMatrixAt(slot, s.c)
      }
      leg(-1, hipL, kneeL, footL, i * 2)
      leg(1, hipR, kneeR, footR, i * 2 + 1)

      // --- arms: swing opposite to the leg on the same side --------------------------
      const arm = (side: -1 | 1, oppositeHip: number, slot: number) => {
        // relaxed pendulum swing, a little more backward reach than forward
        const norm = oppositeHip / (30 * D)
        const swing = norm * w.armAmp * D * (norm > 0 ? 0.6 : 0.75) + 2 * D
        s.a
          .copy(s.torso)
          .multiply(s.t.makeTranslation(side * SHOULDER_HALF, SHOULDER_Y - WAIST_Y - 0.035, 0))
          .multiply(s.rx.makeRotationX(-swing))
          .multiply(s.rz.makeRotationZ(side * 6 * D)) // arms hang slightly away from the body
        meshes.upperArm.setMatrixAt(slot, s.a)
        const elbow = (12 + Math.max(0, swing / D) * 0.45) * D // elbow bends a little more on the forward swing
        s.b.copy(s.a).multiply(s.t.makeTranslation(0, -UPPER_ARM, 0)).multiply(s.rx.makeRotationX(-elbow))
        meshes.forearm.setMatrixAt(slot, s.b)
      }
      arm(-1, hipR, i * 2)
      arm(1, hipL, i * 2 + 1)
    })
    for (const k of PART_KEYS) meshes[k].instanceMatrix.needsUpdate = true
  })

  return (
    <>
      {PART_KEYS.map((k) => (
        <primitive key={k} object={built.meshes[k]} />
      ))}
    </>
  )
}
