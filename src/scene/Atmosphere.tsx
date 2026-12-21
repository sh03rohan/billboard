import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { look, lookSunDir } from './looks'

export const SUN_DIR = lookSunDir
export const FOG_COLOR = new THREE.Color(look.fog[0])

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }
`

const skyFragment = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uClouds;
  uniform vec3 uZenith;
  uniform vec3 uUpper;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float sd = max(dot(d, uSunDir), 0.0);

    vec3 zenith  = uZenith;
    vec3 upper   = uUpper;
    vec3 mid     = uMid;
    vec3 horizon = uHorizon;

    // horizon glow is strongest towards the sun
    float sunSide = pow(sd, 1.6);
    vec3 hz = mix(mid * 1.05, horizon, 0.35 + 0.65 * sunSide);
    vec3 col = mix(hz, mid, smoothstep(0.0, 0.12 + 0.12 * sunSide, h));
    col = mix(col, upper, smoothstep(0.1, 0.38, h));
    col = mix(col, zenith, smoothstep(0.32, 0.85, h));

    // sun halo + disk
    col += vec3(1.0, 0.45, 0.15) * pow(sd, 6.0) * 0.55;
    col += vec3(1.0, 0.7, 0.35) * pow(sd, 90.0) * 1.6;
    col += vec3(1.0, 0.85, 0.6) * smoothstep(0.99955, 0.99985, sd) * 8.0;

    // stratus streaks lit from below by the setting sun
    if (uClouds > 0.0 && h > 0.0) {
      vec2 cp = d.xz / (h + 0.12);
      cp *= vec2(0.6, 2.4);
      cp.x += uTime * 0.004;
      float n = fbm(cp * 1.3);
      float c = smoothstep(0.52, 0.78, n) * smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.3, 0.6, h));
      vec3 cloudCol = mix(vec3(0.38, 0.12, 0.32), vec3(1.3, 0.55, 0.32), pow(sd, 3.0) * 0.9 + 0.1);
      col = mix(col, cloudCol, c * 0.75 * uClouds);
    }

    // below the horizon: dark haze matching the fog
    if (h < 0.0) col = mix(col, vec3(0.29, 0.13, 0.28), smoothstep(0.0, -0.06, h));

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

export function createSkyMaterial(clouds = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIR.clone() },
      uTime: { value: 0 },
      uClouds: { value: clouds },
      uZenith: { value: new THREE.Vector3(...look.sky.zenith) },
      uUpper: { value: new THREE.Vector3(...look.sky.upper) },
      uMid: { value: new THREE.Vector3(...look.sky.mid) },
      uHorizon: { value: new THREE.Vector3(...look.sky.horizon) },
    },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  })
}

/**
 * Sunset sky dome, image-based lighting generated from that same sky, the
 * low sun (key light), a hemisphere fill and exponential fog.
 */
export function Atmosphere({ shadows, clouds }: { shadows: boolean; clouds: boolean }) {
  const { gl, scene } = useThree()
  const skyMat = useMemo(() => createSkyMaterial(clouds ? 1 : 0), [clouds])
  const sunRef = useRef<THREE.DirectionalLight>(null)

  useEffect(() => {
    // Environment map from the procedural sky (for reflections on glass,
    // car paint and the billboard frame).
    const pmrem = new THREE.PMREMGenerator(gl)
    const envScene = new THREE.Scene()
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), createSkyMaterial(clouds ? 1 : 0))
    envScene.add(envSky)
    // a dark ground disc so reflections are not lit from below
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2).translate(0, -2, 0),
      new THREE.MeshBasicMaterial({ color: '#1a0f1c' }),
    )
    envScene.add(ground)
    const rt = pmrem.fromScene(envScene, 0.015)
    scene.environment = rt.texture
    scene.environmentIntensity = look.envIntensity
    scene.fog = new THREE.FogExp2(FOG_COLOR.clone(), look.fog[1])
    return () => {
      scene.environment = null
      scene.fog = null
      rt.dispose()
      pmrem.dispose()
      envSky.geometry.dispose()
      ;(envSky.material as THREE.Material).dispose()
      ground.geometry.dispose()
      ;(ground.material as THREE.Material).dispose()
    }
  }, [gl, scene, clouds])

  useEffect(() => () => skyMat.dispose(), [skyMat])

  useFrame((_, dt) => {
    skyMat.uniforms.uTime.value += dt
  })

  const sunPos = useMemo(() => SUN_DIR.clone().multiplyScalar(160), [])

  return (
    <>
      <mesh material={skyMat} frustumCulled={false} renderOrder={-1000}>
        <sphereGeometry args={[900, 48, 24]} />
      </mesh>
      <hemisphereLight args={look.hemi} />
      <directionalLight
        ref={sunRef}
        position={sunPos}
        intensity={look.sunIntensity}
        color={look.sunColor}
        castShadow={shadows}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-90}
        shadow-camera-right={90}
        shadow-camera-top={90}
        shadow-camera-bottom={-90}
        shadow-camera-near={10}
        shadow-camera-far={400}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
      {/* cool magenta fill from the street side, shapes the facades facing the camera */}
      <directionalLight position={[60, 30, 80]} intensity={look.fill[1]} color={look.fill[0]} />
    </>
  )
}
