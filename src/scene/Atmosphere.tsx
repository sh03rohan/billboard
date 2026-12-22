import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { getDayLook, subscribeDayLook, type DayLook } from './dayCycle'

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
  uniform vec3 uCloudLit;
  uniform vec3 uCloudShade;
  uniform vec3 uGround;
  uniform float uStars;
  uniform float uCover;
  uniform float uFlash;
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
      cp *= vec2(0.6, 2.4 - 1.2 * uCover);
      cp.x += uTime * (0.004 + 0.006 * uCover);
      float n = fbm(cp * 1.3);
      float c = smoothstep(0.52 - 0.34 * uCover, 0.78 - 0.24 * uCover, n) * smoothstep(0.0, 0.06, h)
              * (1.0 - smoothstep(0.3 + 0.55 * uCover, 0.6 + 0.4 * uCover, h));
      vec3 cloudCol = mix(uCloudShade, uCloudLit, pow(sd, 3.0) * 0.9 + 0.1);
      col = mix(col, cloudCol, c * 0.75 * uClouds);
    }

    // overcast: a grey veil over the whole sky, lit softly by the sun's side
    if (uCover > 0.3 && h > -0.02) {
      vec3 veil = mix(uCloudShade, uCloudLit, 0.3 + 0.35 * pow(sd, 2.0));
      col = mix(col, veil, smoothstep(0.3, 1.0, uCover) * 0.8 * smoothstep(-0.02, 0.12, h));
    }
    // lightning
    col += vec3(0.75, 0.8, 1.0) * uFlash * (0.6 + 0.4 * smoothstep(0.0, 0.4, h));

    // stars at night: a sparse hashed field above the haze, gently twinkling
    if (uStars > 0.0 && h > 0.04) {
      vec2 sp = d.xz / (h + 0.35) * 220.0;
      vec2 cell = floor(sp);
      float r = hash(cell);
      vec2 off = vec2(hash(cell + 7.1), hash(cell + 3.7)) - 0.5;
      float dist = length(fract(sp) - 0.5 - off * 0.6);
      float star = step(0.985, r) * smoothstep(0.12, 0.0, dist);
      float tw = 0.65 + 0.35 * sin(uTime * (1.5 + r * 3.0) + r * 40.0);
      col += vec3(0.85, 0.9, 1.0) * star * tw * uStars * smoothstep(0.04, 0.25, h) * 1.4;
    }

    // below the horizon: dark haze matching the fog
    if (h < 0.0) col = mix(col, uGround, smoothstep(0.0, -0.06, h));

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

export function createSkyMaterial(clouds = 1, l: DayLook = getDayLook()) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uClouds: { value: clouds },
      uZenith: { value: new THREE.Vector3() },
      uUpper: { value: new THREE.Vector3() },
      uMid: { value: new THREE.Vector3() },
      uHorizon: { value: new THREE.Vector3() },
      uCloudLit: { value: new THREE.Vector3() },
      uCloudShade: { value: new THREE.Vector3() },
      uGround: { value: new THREE.Vector3() },
      uStars: { value: 0 },
      uCover: { value: 0 },
      uFlash: { value: 0 },
    },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  })
  applySky(m, l)
  return m
}

function applySky(m: THREE.ShaderMaterial, l: DayLook) {
  const u = m.uniforms
  ;(u.uSunDir.value as THREE.Vector3).set(...l.sunDir)
  ;(u.uZenith.value as THREE.Vector3).set(...l.sky.zenith)
  ;(u.uUpper.value as THREE.Vector3).set(...l.sky.upper)
  ;(u.uMid.value as THREE.Vector3).set(...l.sky.mid)
  ;(u.uHorizon.value as THREE.Vector3).set(...l.sky.horizon)
  ;(u.uCloudLit.value as THREE.Vector3).set(...l.cloudLit)
  ;(u.uCloudShade.value as THREE.Vector3).set(...l.cloudShade)
  ;(u.uGround.value as THREE.Vector3).set(...l.ground)
  u.uStars.value = l.stars
  u.uCover.value = l.cover
}

/**
 * Sky dome, image-based lighting generated from that same sky, the key light
 * (sun by day, moon by night), a hemisphere fill and exponential fog. All of
 * it follows the city's time of day (dayCycle.ts).
 */
export function Atmosphere({ shadows, clouds }: { shadows: boolean; clouds: boolean }) {
  const { gl, scene } = useThree()
  const skyMat = useMemo(() => createSkyMaterial(clouds ? 1 : 0), [clouds])
  const sunRef = useRef<THREE.DirectionalLight>(null)
  const hemiRef = useRef<THREE.HemisphereLight>(null)
  const fillRef = useRef<THREE.DirectionalLight>(null)

  useEffect(() => {
    // Environment map from the procedural sky (reflections on glass, car paint
    // and the billboard frame), rebuilt when the light has changed noticeably.
    const pmrem = new THREE.PMREMGenerator(gl)
    const envScene = new THREE.Scene()
    const envSkyMat = createSkyMaterial(clouds ? 1 : 0)
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), envSkyMat)
    envScene.add(envSky)
    // a dark ground disc so reflections are not lit from below
    const groundMat = new THREE.MeshBasicMaterial({ color: '#1a0f1c' })
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2).translate(0, -2, 0), groundMat)
    envScene.add(ground)
    let rt: THREE.WebGLRenderTarget | null = null
    let envElevation = Infinity
    const fog = new THREE.FogExp2('#000000', 0.004)
    scene.fog = fog

    const apply = (l: DayLook) => {
      applySky(skyMat, l)
      if (Math.abs(l.elevation - envElevation) > 1.5) {
        applySky(envSkyMat, l)
        groundMat.color.setRGB(...l.ground).multiplyScalar(0.5)
        const next = pmrem.fromScene(envScene, 0.015)
        scene.environment = next.texture
        rt?.dispose()
        rt = next
        envElevation = l.elevation
      }
      scene.environmentIntensity = l.envIntensity
      fog.color.set(l.fog[0])
      fog.density = l.fog[1]
      gl.toneMappingExposure = l.exposure
      const sun = sunRef.current
      if (sun) {
        sun.position.set(...l.keyDir).multiplyScalar(160)
        sun.color.set(l.sunColor)
        sun.intensity = l.sunIntensity
      }
      const hemi = hemiRef.current
      if (hemi) {
        hemi.color.set(l.hemi[0])
        hemi.groundColor.set(l.hemi[1])
        hemi.intensity = l.hemi[2]
      }
      const fill = fillRef.current
      if (fill) {
        fill.color.set(l.fill[0])
        fill.intensity = l.fill[1]
      }
    }
    apply(getDayLook())
    const unsubscribe = subscribeDayLook(apply)
    return () => {
      unsubscribe()
      scene.environment = null
      scene.fog = null
      rt?.dispose()
      pmrem.dispose()
      envSky.geometry.dispose()
      envSkyMat.dispose()
      ground.geometry.dispose()
      groundMat.dispose()
    }
  }, [gl, scene, clouds, skyMat])

  useEffect(() => () => skyMat.dispose(), [skyMat])

  // lightning: irregular double flashes every few seconds during a thunderstorm
  const flash = useRef({ next: 3, t: 0, level: 0 })
  useFrame((_, dt) => {
    skyMat.uniforms.uTime.value += dt
    const f = flash.current
    const l = getDayLook()
    if (l.lightning) {
      f.t += dt
      if (f.t >= f.next) {
        f.t = 0
        f.next = 4 + Math.random() * 10
        f.level = 1
      }
    }
    // fast decay with a second flicker
    f.level = Math.max(0, f.level - dt * 4.5)
    const k = f.level > 0 ? f.level * (f.level > 0.55 && f.level < 0.7 ? 0.3 : 1) : 0
    skyMat.uniforms.uFlash.value = k * 0.9
    const hemi = hemiRef.current
    if (hemi) hemi.intensity = l.hemi[2] + k * 2.2
  })

  return (
    <>
      <mesh material={skyMat} frustumCulled={false} renderOrder={-1000}>
        <sphereGeometry args={[900, 48, 24]} />
      </mesh>
      <hemisphereLight ref={hemiRef} />
      <directionalLight
        ref={sunRef}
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
      {/* fill from the street side, shapes the facades facing the camera */}
      <directionalLight ref={fillRef} position={[60, 30, 80]} />
    </>
  )
}
