import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CornerPath, capGeometry, ribbonGeometry } from '../billboard/geometry'
import { FACADE_RADIUS } from '../billboard/constants'
import { facadeMaterial, facadeTile, roofMaterial } from './buildingKit'

export const MAIN_DEPTH = 22 // flat facade length on each side of the corner
export const MAIN_HEIGHT = 58
const PODIUM = 6

/**
 * The hero tower: a rounded-corner glass building on the street corner.
 * Its curved facade is built from the same CornerPath as the billboard, so
 * the LED screen wraps the corner exactly.
 */
export function MainBuilding() {
  const parts = useMemo(() => {
    const path = new CornerPath(FACADE_RADIUS, MAIN_DEPTH)
    const towerTile = facadeTile('tower', 3)
    const shopTile = facadeTile('storefront', 2)
    const facade = ribbonGeometry(path, 0, path.length, PODIUM, MAIN_HEIGHT, { uvScale: towerTile, vSegments: 1 })
    const podium = ribbonGeometry(path, 0, path.length, 0, PODIUM, { uvScale: shopTile })

    // Canopy over the storefronts
    const canopyOuter = new CornerPath(FACADE_RADIUS + 2.4, MAIN_DEPTH)
    const canopy = [
      capGeometry(path, canopyOuter, 0, canopyOuter.length, PODIUM + 0.35, true),
      capGeometry(path, canopyOuter, 0, canopyOuter.length, PODIUM, false),
      ribbonGeometry(canopyOuter, 0, canopyOuter.length, PODIUM, PODIUM + 0.35),
    ]
    const canopyNeon = ribbonGeometry(
      new CornerPath(FACADE_RADIUS + 2.42, MAIN_DEPTH),
      0,
      canopyOuter.length,
      PODIUM + 0.02,
      PODIUM + 0.12,
    )

    // Horizontal fins every few floors give the tower depth
    const finOuter = new CornerPath(FACADE_RADIUS + 0.45, MAIN_DEPTH)
    const fins: THREE.BufferGeometry[] = []
    for (const y of [10, 26, 30, 34, 38, 42, 46, 50]) {
      fins.push(capGeometry(path, finOuter, 0, finOuter.length, y + 0.22, true))
      fins.push(capGeometry(path, finOuter, 0, finOuter.length, y, false))
      fins.push(ribbonGeometry(finOuter, 0, finOuter.length, y, y + 0.22))
    }

    // Crown neon line + parapet
    const crown = ribbonGeometry(
      new CornerPath(FACADE_RADIUS + 0.04, MAIN_DEPTH),
      0,
      path.length,
      MAIN_HEIGHT - 0.9,
      MAIN_HEIGHT - 0.65,
    )

    // Roof slab: footprint with rounded corner
    const shape = new THREE.Shape()
    const R = FACADE_RADIUS
    const D = MAIN_DEPTH
    shape.moveTo(-D, R)
    shape.lineTo(0, R)
    shape.absarc(0, 0, R, Math.PI / 2, 0, true)
    shape.lineTo(R, -D)
    shape.lineTo(-D, -D)
    shape.lineTo(-D, R)
    const roof = new THREE.ShapeGeometry(shape, 24)
    roof.rotateX(Math.PI / 2) // shape (x, y) → world (x, z)
    roof.translate(0, MAIN_HEIGHT, 0)
    // the rotation leaves it facing down: flip winding and normals to face up
    ;(roof.index!.array as Uint16Array).reverse()
    const rn = roof.getAttribute('normal')
    for (let i = 0; i < rn.count; i++) rn.setXYZ(i, 0, 1, 0)

    return { facade, podium, canopy, canopyNeon, fins, crown, roof }
  }, [])

  useEffect(
    () => () => {
      Object.values(parts)
        .flat()
        .forEach((g) => (g as THREE.BufferGeometry).dispose())
    },
    [parts],
  )

  const mats = useMemo(() => {
    const fin = new THREE.MeshStandardMaterial({ color: '#ded6e3', roughness: 0.45, metalness: 0.3 })
    const canopy = new THREE.MeshStandardMaterial({ color: '#191519', roughness: 0.5, metalness: 0.6 })
    const neonPink = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2e9a').multiplyScalar(3.2), toneMapped: false })
    const neonViolet = new THREE.MeshBasicMaterial({ color: new THREE.Color('#9b5cff').multiplyScalar(3.4), toneMapped: false })
    const body = facadeMaterial('tower', 3, 1.35)
    const shop = facadeMaterial('storefront', 2, 2.2)
    return { fin, canopy, neonPink, neonViolet, body, shop }
  }, [])
  useEffect(
    () => () => {
      mats.fin.dispose()
      mats.canopy.dispose()
      mats.neonPink.dispose()
      mats.neonViolet.dispose()
    },
    [mats],
  )

  const beacon = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (beacon.current) beacon.current.color.setScalar(Math.sin(clock.elapsedTime * 2.4) > 0.6 ? 4 : 0.2).multiply(new THREE.Color(1, 0.1, 0.1))
  })

  const D = MAIN_DEPTH
  return (
    <group>
      <mesh geometry={parts.facade} material={mats.body} castShadow receiveShadow />
      <mesh geometry={parts.podium} material={mats.shop} receiveShadow />
      {/* interior volume (closes the back of the tower) */}
      <mesh position={[(-D + FACADE_RADIUS - 0.1) / 2, MAIN_HEIGHT / 2, (-D - 0.1) / 2]} material={mats.body} castShadow>
        <boxGeometry args={[D + FACADE_RADIUS - 0.1, MAIN_HEIGHT, D - 0.1]} />
      </mesh>
      <mesh position={[(-D - 0.1) / 2, MAIN_HEIGHT / 2, (-D + FACADE_RADIUS - 0.1) / 2]} material={mats.body} castShadow>
        <boxGeometry args={[D - 0.1, MAIN_HEIGHT, D + FACADE_RADIUS - 0.1]} />
      </mesh>
      <mesh geometry={parts.roof} material={roofMaterial()} receiveShadow />

      {parts.canopy.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.canopy} castShadow receiveShadow />
      ))}
      <mesh geometry={parts.canopyNeon} material={mats.neonPink} />
      {parts.fins.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.fin} castShadow receiveShadow />
      ))}
      <mesh geometry={parts.crown} material={mats.neonViolet} />

      {/* rooftop plant + mast */}
      <mesh position={[-9, MAIN_HEIGHT + 2, -9]} material={roofMaterial()} castShadow>
        <boxGeometry args={[12, 4, 10]} />
      </mesh>
      <mesh position={[-4, MAIN_HEIGHT + 9, -4]} castShadow>
        <cylinderGeometry args={[0.12, 0.35, 14, 8]} />
        <meshStandardMaterial color="#a9a2b0" metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh position={[-4, MAIN_HEIGHT + 16.2, -4]}>
        <sphereGeometry args={[0.35, 12, 8]} />
        <meshBasicMaterial ref={beacon} toneMapped={false} />
      </mesh>
    </group>
  )
}
