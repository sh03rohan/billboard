import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { BillboardPresenter } from '../../billboard/presenter'
import { BILLBOARD_FOCUS } from '../../billboard/constants'
import { Atmosphere } from '../../scene/Atmosphere'
import { Billboard3D, type TimerSource } from '../../scene/Billboard3D'
import { MainBuilding } from '../../scene/MainBuilding'

const DEG = Math.PI / 180

/** The submitter's ad on the real curved billboard model. */
export default function Preview3D({ presenter, timer }: { presenter: BillboardPresenter; timer: React.RefObject<TimerSource> }) {
  const [tx, ty, tz] = BILLBOARD_FOCUS
  const d = 33
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ fov: 38, near: 1, far: 2400, position: [tx + d * 0.68, ty - 5, tz + d * 0.72] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping
      }}
    >
      <Atmosphere shadows={false} clouds />
      <MainBuilding />
      <Billboard3D presenter={presenter} timer={timer} />
      <OrbitControls
        target={[tx, ty, tz]}
        enablePan={false}
        enableDamping
        minDistance={22}
        maxDistance={46}
        minPolarAngle={70 * DEG}
        maxPolarAngle={100 * DEG}
        minAzimuthAngle={10 * DEG}
        maxAzimuthAngle={80 * DEG}
        rotateSpeed={0.5}
      />
    </Canvas>
  )
}
