import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

/**
 * Selective-looking bloom: only HDR values above the threshold (neon,
 * LED screen highlights, headlights, the sun) glow. Rendering is taken over
 * from R3F (useFrame priority 1).
 */
export function Bloom({ strength = 0.5, radius = 0.55, threshold = 0.85, samples = 4 }) {
  const { gl, scene, camera, size, viewport } = useThree()
  const composer = useRef<EffectComposer | null>(null)
  const pass = useRef<UnrealBloomPass | null>(null)

  useEffect(() => {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples })
    const c = new EffectComposer(gl, rt)
    c.addPass(new RenderPass(scene, camera))
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), strength, radius, threshold)
    pass.current = bloomPass
    c.addPass(bloomPass)
    c.addPass(new OutputPass())
    composer.current = c
    return () => {
      composer.current = null
      c.dispose()
    }
    // strength/threshold change with the time of day: updated in place below, no rebuild
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera, radius, samples])

  useEffect(() => {
    if (!pass.current) return
    pass.current.strength = strength
    pass.current.threshold = threshold
  }, [strength, threshold])

  useEffect(() => {
    composer.current?.setPixelRatio(viewport.dpr)
    composer.current?.setSize(size.width, size.height)
  }, [gl, size, viewport.dpr, radius, samples])

  useFrame((_, dt) => {
    if (composer.current) composer.current.render(dt)
    else gl.render(scene, camera)
  }, 1)
  return null
}
