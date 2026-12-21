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

  useEffect(() => {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples })
    const c = new EffectComposer(gl, rt)
    c.addPass(new RenderPass(scene, camera))
    c.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), strength, radius, threshold))
    c.addPass(new OutputPass())
    composer.current = c
    return () => {
      composer.current = null
      c.dispose()
    }
  }, [gl, scene, camera, strength, radius, threshold, samples])

  useEffect(() => {
    composer.current?.setPixelRatio(viewport.dpr)
    composer.current?.setSize(size.width, size.height)
  }, [gl, size, viewport.dpr, strength, radius, threshold])

  useFrame((_, dt) => {
    if (composer.current) composer.current.render(dt)
    else gl.render(scene, camera)
  }, 1)
  return null
}
