import * as THREE from 'three'
import { buildingTint, facadeTextures, type FacadeStyle } from './textures'
import { look } from './looks'

/**
 * Box with world-space UVs (u along the facade, v up), so window textures
 * keep a constant real-world scale on buildings of any size. The base sits
 * at y = 0. Material groups: 0 = facades, 1 = roof/bottom.
 */
export function buildingGeometry(w: number, h: number, d: number, tile: [number, number]): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(0, h / 2, 0)
  const pos = g.getAttribute('position')
  const nrm = g.getAttribute('normal')
  const uv = g.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const nx = nrm.getX(i)
    const ny = nrm.getY(i)
    const nz = nrm.getZ(i)
    if (Math.abs(ny) > 0.5) uv.setXY(i, x / tile[0], z / tile[0])
    else if (Math.abs(nx) > 0.5) uv.setXY(i, (nx > 0 ? -z : z) / tile[0], y / tile[1])
    else uv.setXY(i, (nz > 0 ? x : -x) / tile[0], y / tile[1])
  }
  uv.needsUpdate = true
  // collapse 6 box groups into 2: sides and caps
  g.clearGroups()
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (6 vertices per face in index)
  g.addGroup(0, 12, 0)
  g.addGroup(12, 12, 1)
  g.addGroup(24, 12, 0)
  return g
}

const materialCache = new Map<string, THREE.MeshStandardMaterial>()
let windowLevel = look.windows

/** Lit-window brightness for every facade (follows the time of day). */
export function setWindowLevel(level: number) {
  windowLevel = level
  for (const [key, m] of materialCache) m.emissiveIntensity = Number(key.split(':')[2]) * level
}

export function facadeMaterial(style: FacadeStyle, seed = 1, emissive = 1.5): THREE.MeshStandardMaterial {
  const key = `${style}:${seed}:${emissive}`
  let m = materialCache.get(key)
  if (!m) {
    const t = facadeTextures(style, seed)
    const glassy = style === 'glass'
    const tower = style === 'tower'
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(look.tint[style] ?? '#ffffff').multiply(new THREE.Color(buildingTint(style, seed))),
      map: t.map,
      emissiveMap: t.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: emissive * windowLevel,
      roughnessMap: t.roughnessMap,
      roughness: glassy ? 0.5 : tower ? 0.6 : 0.9,
      metalness: glassy ? 0.5 : tower ? 0.25 : 0.05,
      envMapIntensity: glassy ? 1.3 : tower ? 1.0 : 0.6,
    })
    materialCache.set(key, m)
  }
  return m
}

export function facadeTile(style: FacadeStyle, seed = 1): [number, number] {
  return facadeTextures(style, seed).tile
}

let roofMat: THREE.MeshStandardMaterial | null = null
export function roofMaterial(): THREE.MeshStandardMaterial {
  if (!roofMat) roofMat = new THREE.MeshStandardMaterial({ color: '#2a2630', roughness: 0.95, metalness: 0.05 })
  return roofMat
}

export function disposeBuildingMaterials() {
  materialCache.forEach((m) => m.dispose())
  materialCache.clear()
  roofMat?.dispose()
  roofMat = null
}
