import * as THREE from 'three'
import type { Slot } from './vehicleDesigns'

/**
 * Automotive glass without a transmission pass: a thin tinted dielectric whose
 * opacity follows the Fresnel term, so you see into the cabin when looking
 * straight through it and get a sky reflection at grazing angles, as with real
 * glass (≈4 % reflectance at normal incidence, rising towards 100 % at grazing).
 */
export function fresnelGlass(opts: { tint?: string; base?: number; envIntensity?: number } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color: opts.tint ?? '#1e2c35',
    ior: 2.0, // a little stronger than real glass so the sky reflection reads at this scale
    specularIntensity: 1,
    metalness: 0,
    roughness: 0.04,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMapIntensity: opts.envIntensity ?? 3.2,
    transparent: true,
    opacity: opts.base ?? 0.66,
    depthWrite: false,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float vbF = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.2);
       diffuseColor.a = mix(diffuseColor.a, 0.96, vbF);
       #include <opaque_fragment>`,
    )
  }
  m.customProgramCacheKey = () => 'vb-fresnel-glass'
  return m
}

export function vehicleMaterials(paint: string, accent: string, night: boolean, physical = true): Record<Slot, THREE.Material> {
  const emissive = (c: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false })
  return {
    paint: physical
      ? new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 })
      : new THREE.MeshStandardMaterial({ color: paint, metalness: 0.45, roughness: 0.3 }),
    accent: new THREE.MeshStandardMaterial({ color: accent, metalness: 0.25, roughness: 0.4 }),
    white: new THREE.MeshStandardMaterial({ color: '#ece8e1', metalness: 0.15, roughness: 0.42 }),
    glass: fresnelGlass(),
    darkGlass: new THREE.MeshStandardMaterial({ color: '#15202a', metalness: 0.2, roughness: 0.05, envMapIntensity: 2.2 }),
    trim: new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.65 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#e4e7ec', metalness: 1, roughness: 0.14 }),
    tire: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.93 }),
    rim: new THREE.MeshStandardMaterial({ color: '#b9bec6', metalness: 0.9, roughness: 0.25 }),
    head: night ? emissive('#fff4e0', 6) : new THREE.MeshStandardMaterial({ color: '#f4f6fa', metalness: 0.2, roughness: 0.05, emissive: '#ffffff', emissiveIntensity: 0.25 }),
    drl: emissive('#f2f6ff', night ? 4 : 2.2),
    amber: new THREE.MeshStandardMaterial({ color: '#ff9a1a', roughness: 0.2, emissive: '#ff8a00', emissiveIntensity: night ? 0.6 : 0.15 }),
    tail: night ? emissive('#ff1a2e', 2.2) : new THREE.MeshStandardMaterial({ color: '#c8101f', roughness: 0.2, emissive: '#ff1a2e', emissiveIntensity: 0.12 }),
    reverse: new THREE.MeshStandardMaterial({ color: '#e9ecef', roughness: 0.15, metalness: 0.1 }),
    reflector: new THREE.MeshStandardMaterial({ color: '#b0101c', roughness: 0.3, emissive: '#ff1a2e', emissiveIntensity: 0.05 }),
    plate: new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.5, emissive: '#ffffff', emissiveIntensity: night ? 0.25 : 0 }),
    sign: emissive('#ffb21e', night ? 3 : 1.4),
    interior: new THREE.MeshStandardMaterial({ color: '#2a2a2e', roughness: 0.8 }),
    seat: new THREE.MeshStandardMaterial({ color: '#3b3438', roughness: 0.85 }),
    skin: new THREE.MeshStandardMaterial({ color: '#a8714a', roughness: 0.7 }),
    shirt: new THREE.MeshStandardMaterial({ color: '#d8d0c0', roughness: 0.85 }),
    jacket: new THREE.MeshStandardMaterial({ color: '#23252c', roughness: 0.6 }),
    pants: new THREE.MeshStandardMaterial({ color: '#2a3550', roughness: 0.85 }),
  }
}
