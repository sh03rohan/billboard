import * as THREE from 'three'
// Same GPU rain as the classic city (src/scene/Rain.tsx), without React.
const vert = /* glsl */ `
  attribute vec4 aSeed;   // xyz: position in the box, w: speed/visibility
  attribute float aEnd;   // 0 = bottom of the streak, 1 = top
  uniform float uTime;
  uniform vec3 uCenter;
  uniform vec3 uBox;
  uniform float uFall;
  uniform vec2 uWind;
  uniform float uLen;
  uniform float uAmount;
  varying float vAlpha;
  varying float vEnd;
  void main() {
    float speed = uFall * (0.8 + 0.4 * aSeed.w);
    vec3 p;
    // horizontally fixed in the world, wrapped into a box around the camera
    p.xz = uCenter.xz + mod(aSeed.xz * uBox.xz - uCenter.xz - uWind * uTime, uBox.xz) - uBox.xz * 0.5;
    p.y = mod(aSeed.y * uBox.y - uTime * speed, uBox.y);
    vec3 dir = normalize(vec3(-uWind.x, speed, -uWind.y));
    p += dir * uLen * aEnd;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // fewer drops in light rain; fade with distance like fog
    float visible = step(aSeed.w, uAmount);
    float dist = length(mv.xyz);
    // drops right in front of the lens would streak across the billboard: fade them out
    vAlpha = visible * exp(-dist * 0.012) * smoothstep(6.0, 16.0, dist);
    vEnd = aEnd;
  }
`
const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  varying float vEnd;
  void main() {
    if (vAlpha < 0.01) discard;
    gl_FragColor = vec4(uColor, uOpacity * vAlpha * (0.35 + 0.65 * vEnd));
  }
`

export function createRain(count) {
  const seeds = new Float32Array(count * 8), ends = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) { const s = [Math.random(), Math.random(), Math.random(), Math.random()]; for (let k = 0; k < 2; k++) { seeds.set(s, (i * 2 + k) * 4); ends[i * 2 + k] = k } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4)); g.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1))
  const u = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(46, 40, 46) }, uFall: { value: 12 }, uWind: { value: new THREE.Vector2(0.8, 0.3) }, uLen: { value: 1.9 }, uAmount: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.32 } }
  const mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false })); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false
  return { mesh,
    set(l) { u.uAmount.value = l.rain; mesh.visible = l.rain > 0.01; const d = Math.min(1, Math.max(0, (l.elevation + 6) / 16)); u.uColor.value.setRGB(0.5 + 0.4 * d, 0.54 + 0.4 * d, 0.66 + 0.3 * d); u.uOpacity.value = 0.24 + 0.18 * l.rain; u.uFall.value = 10 + 4 * l.rain; const w = Math.min(8, l.windMs); u.uWind.value.set(w * 0.8, w * 0.35) },
    step(dt, p) { if (mesh.visible) { u.uTime.value += dt; u.uCenter.value.copy(p) } } }
}
