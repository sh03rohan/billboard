import * as THREE from 'three'

/**
 * LED screen material.
 * Composites (bottom → top): media texture (VideoTexture / image) or the
 * procedural "house" pattern → cinematic dimming + gradients → typography
 * overlay → LED pixel structure → switch transition. Output is emissive
 * (unlit) with a faint specular sheen so the panel reads as glass-fronted.
 */
export interface LedUniforms {
  [key: string]: THREE.IUniform
  uMap: THREE.IUniform<THREE.Texture | null>
  /** 1 while uMap is a video: three.js decodes sRGB for images only, custom shaders must do it for video */
  uMapIsVideo: THREE.IUniform<number>
  uHasMedia: THREE.IUniform<number>
  uMapXform: THREE.IUniform<THREE.Vector4>
  uOverlay: THREE.IUniform<THREE.Texture | null>
  uDim: THREE.IUniform<number>
  uGrad: THREE.IUniform<number>
  uSwitch: THREE.IUniform<number>
  uTime: THREE.IUniform<number>
  uLed: THREE.IUniform<number>
  uGrid: THREE.IUniform<THREE.Vector2>
  uBrightness: THREE.IUniform<number>
  uHouse: THREE.IUniform<number>
}

export function createLedUniforms(): LedUniforms {
  return {
    uMap: { value: null },
    uMapIsVideo: { value: 0 },
    uHasMedia: { value: 0 },
    uMapXform: { value: new THREE.Vector4(1, 1, 0, 0) },
    uOverlay: { value: null },
    uDim: { value: 0 },
    uGrad: { value: 0 },
    uSwitch: { value: 0 },
    uTime: { value: 0 },
    uLed: { value: 0.55 },
    uGrid: { value: new THREE.Vector2(640, 198) },
    uBrightness: { value: 1.12 },
    uHouse: { value: 0 },
  }
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMedia;
  uniform float uMapIsVideo;
  uniform vec4 uMapXform;
  uniform sampler2D uOverlay;
  uniform float uDim;
  uniform float uGrad;
  uniform float uSwitch;
  uniform float uTime;
  uniform float uLed;
  uniform vec2 uGrid;
  uniform float uBrightness;
  uniform float uHouse;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  // Animated neon pattern for the "available" house screen / loading state.
  vec3 housePattern(vec2 uv) {
    vec3 a = vec3(0.18, 0.02, 0.22);
    vec3 b = vec3(0.55, 0.06, 0.32);
    vec3 c = vec3(0.95, 0.38, 0.05);
    float t = uTime * 0.12;
    float w = sin((uv.x * 3.0 - t * 2.0) + sin(uv.y * 4.0 + t) * 0.6) * 0.5 + 0.5;
    vec3 col = mix(a, b, w);
    col = mix(col, c, smoothstep(0.75, 1.0, sin(uv.x * 7.0 + t * 3.0 - uv.y * 2.0) * 0.5 + 0.5) * 0.35);
    // perspective grid
    vec2 g = vec2(uv.x * 26.0, uv.y * 8.0 + t * 4.0);
    float lines = max(smoothstep(0.96, 1.0, fract(g.x)), smoothstep(0.93, 1.0, fract(g.y)));
    col += vec3(1.0, 0.45, 0.75) * lines * 0.12;
    return col * 0.8;
  }

  void main() {
    vec2 muv = vUv * uMapXform.xy + uMapXform.zw;
    vec3 media = texture2D(uMap, muv).rgb;
    // without this, videos looked washed out (gamma applied twice)
    vec3 lin = mix(media / 12.92, pow((media + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), media));
    media = mix(media, lin, uMapIsVideo);
    vec3 base = mix(housePattern(vUv), media, uHasMedia);

    // cinematic darkening behind the typography
    // (strong enough that white text stays readable over bright video frames)
    float shade = uDim * 0.6;
    shade += uGrad * (smoothstep(0.72, 0.0, vUv.x) * 0.7 + smoothstep(0.56, 1.0, vUv.x) * 0.55);
    shade += uGrad * smoothstep(0.55, 0.0, vUv.y) * 0.25;
    base *= 1.0 - clamp(shade, 0.0, 0.92);

    // media is boosted slightly so it glows; typography stays at 0.9 so the
    // bloom pass never haloes the text
    vec4 ov = texture2D(uOverlay, vUv);
    vec3 col = mix(base * uBrightness, ov.rgb * 0.9, ov.a);

    // LED pixel structure, faded out when cells become sub-pixel (no moiré)
    vec2 g = vUv * uGrid;
    vec2 f = fract(g) - 0.5;
    float d = max(abs(f.x), abs(f.y));
    float px = max(fwidth(g.x), fwidth(g.y));
    float vis = 1.0 - smoothstep(0.18, 0.55, px);
    float cell = smoothstep(0.5, 0.36, d);
    col *= mix(1.0, 0.35 + cell * 0.9, uLed * vis);

    // content switch: scanline wipe through black
    float band = smoothstep(0.0, 0.02, abs(vUv.y - (1.0 - uSwitch)) );
    col *= 1.0 - smoothstep(0.0, 0.6, uSwitch) * 0.97;
    col += vec3(1.0, 0.55, 0.2) * (1.0 - band) * step(0.01, uSwitch) * step(uSwitch, 0.99) * 1.5;

    // glass sheen: a very faint, neutral view-dependent reflection. It used to be
    // strong and purple, which lifted dark video toward lilac at the screen's
    // curved edges and made dark ads look faded; LED panels are matte.
    vec3 V = normalize(cameraPosition - vPosW);
    float fres = pow(1.0 - max(dot(normalize(vNormalW), V), 0.0), 5.0);
    col += vec3(0.5, 0.5, 0.55) * fres * 0.02;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

export function createLedMaterial(uniforms: LedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    toneMapped: false,
  })
}
