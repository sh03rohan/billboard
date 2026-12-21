import * as THREE from 'three'

/**
 * Corner-wrapping path used by the main building and its LED billboard.
 *
 * Plan view (x right, z towards the street/camera). The building's rounded
 * corner is centred on the origin. A path at radius `r` runs:
 *   face A  : along z = r, from x = -flat to x = 0          (faces +z)
 *   arc     : quarter circle of radius r from +z round to +x
 *   face B  : along x = r, from z = 0 to z = -flat          (faces +x)
 * Arc length parameter s goes left → right as seen from the street, so a
 * texture's u coordinate (s / length) reads naturally around the corner.
 * Values of s outside [0, length] extrapolate along the flat faces.
 */
export interface PathSample {
  x: number
  z: number
  nx: number
  nz: number
}

export class CornerPath {
  readonly r: number
  readonly flat: number
  readonly arc: number
  readonly length: number

  constructor(r: number, flat: number) {
    this.r = r
    this.flat = flat
    this.arc = (Math.PI / 2) * r
    this.length = flat * 2 + this.arc
  }

  at(s: number): PathSample {
    const { r, flat, arc } = this
    if (s <= flat) return { x: -flat + s, z: r, nx: 0, nz: 1 }
    if (s >= flat + arc) return { x: r, z: -(s - flat - arc), nx: 1, nz: 0 }
    const theta = Math.PI / 2 - (s - flat) / r
    const c = Math.cos(theta)
    const sn = Math.sin(theta)
    return { x: r * c, z: r * sn, nx: c, nz: sn }
  }

  /** Maps an arc-length parameter of `other` to the same structural point on this path. */
  mapFrom(other: CornerPath, s: number): number {
    if (s <= other.flat) return s
    if (s >= other.flat + other.arc) return this.flat + this.arc + (s - other.flat - other.arc)
    return this.flat + ((s - other.flat) / other.arc) * this.arc
  }

  /** Arc-length parameter of the middle of the corner. */
  get mid(): number {
    return this.flat + this.arc / 2
  }

  /** Sample positions for [s0, s1]: dense on the arc, sparse on flat faces. */
  samples(s0: number, s1: number, arcSegments = 48): number[] {
    const out = new Set<number>([s0, s1])
    const a0 = this.flat
    const a1 = this.flat + this.arc
    for (let i = 0; i <= arcSegments; i++) {
      const s = a0 + (this.arc * i) / arcSegments
      if (s > s0 && s < s1) out.add(s)
    }
    // a few subdivisions on the flats keep lighting/UV interpolation smooth
    for (const [f0, f1] of [
      [s0, Math.min(s1, a0)],
      [Math.max(s0, a1), s1],
    ]) {
      if (f1 - f0 > 0.01) {
        const n = Math.max(1, Math.ceil((f1 - f0) / 3))
        for (let i = 1; i < n; i++) out.add(f0 + ((f1 - f0) * i) / n)
      }
    }
    return [...out].sort((a, b) => a - b)
  }
}

/**
 * Vertical ribbon following a CornerPath, between heights y0 and y1.
 * UV: u = (s - s0) / (s1 - s0), v = (y - y0) / (y1 - y0) unless `uvScale`
 * is given, in which case UVs are in world units divided by uvScale.
 */
export function ribbonGeometry(
  path: CornerPath,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  opts: { vSegments?: number; uvScale?: [number, number]; inward?: boolean; arcSegments?: number } = {},
): THREE.BufferGeometry {
  const ss = path.samples(s0, s1, opts.arcSegments ?? 48)
  const vSeg = opts.vSegments ?? 1
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cols = ss.length
  for (let j = 0; j <= vSeg; j++) {
    const y = y0 + ((y1 - y0) * j) / vSeg
    for (let i = 0; i < cols; i++) {
      const s = ss[i]
      const p = path.at(s)
      positions.push(p.x, y, p.z)
      const sign = opts.inward ? -1 : 1
      normals.push(p.nx * sign, 0, p.nz * sign)
      if (opts.uvScale) uvs.push((s - s0) / opts.uvScale[0], (y - y0) / opts.uvScale[1])
      else uvs.push((s - s0) / (s1 - s0), (y - y0) / (y1 - y0))
    }
  }
  for (let j = 0; j < vSeg; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols
      const d = c + 1
      // counter-clockwise when seen from the side the normal points to
      if (opts.inward) indices.push(a, c, b, b, c, d)
      else indices.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(indices)
  return g
}

/**
 * Horizontal strip (top or bottom face) between two concentric paths at
 * height y. Faces up when `up` is true.
 */
export function capGeometry(
  inner: CornerPath,
  outer: CornerPath,
  s0: number,
  s1: number,
  y: number,
  up: boolean,
): THREE.BufferGeometry {
  const ss = outer.samples(s0, s1)
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  ss.forEach((s, i) => {
    const t = (s - s0) / (s1 - s0)
    const po = outer.at(s)
    const pi = inner.at(inner.mapFrom(outer, s))
    positions.push(pi.x, y, pi.z, po.x, y, po.z)
    normals.push(0, up ? 1 : -1, 0, 0, up ? 1 : -1, 0)
    uvs.push(t, 0, t, 1)
    if (i > 0) {
      const a = (i - 1) * 2
      if (up) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(indices)
  return g
}
