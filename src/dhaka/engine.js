import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { ribbonGeometry, CornerPath } from '../billboard/geometry'
import { BILLBOARD_FOCUS } from '../billboard/constants'
import { createLedMaterial } from '../billboard/ledMaterial'
import { TimerPainter } from '../billboard/timerPainter'
import { serverNow } from '../lib/time'
import { getDayLook, subscribeDayLook } from '../scene/dayCycle'
import { Traffic, Crowd, signal, PAINT_RIDER } from './life.js'
import { createSound } from './sound.js'
import { createRain } from './rain.js'
import { chunks, image, json, prefetch, unzip } from './load.js'
import * as S from './shaders.js'

/**
 * The realistic Dhaka street corner, built to be light: the whole city is about
 * a hundred draw calls, shadows are rendered once per light change, and every
 * surface shares one small shader. Models and baked soft shadows come from
 * Blender (tools/city). `o`: see engine.d.ts.
 */
const ARCH = {"bus": [[1.9200000000000004, 0.48, 0.58], [-2.75, 0.48, 0.58]], "dd": [[2.1700000000000004, 0.48, 0.58], [-3.0, 0.48, 0.58]], "cng": [[-0.78, 0.21, 0.275]], "easy": [[-0.86, 0.23, 0.29]], "truck": [[2.62, 0.48, 0.58]], "leguna": [[1.45, 0.29, 0.36], [-1.28, 0.29, 0.36]]}
// door cut lines (front edge, its slope, middle, rear | sill, belt, rear axle, wheel radius)
const DOOR = { sedan: [1.0, 0.1, -0.3, -1.2, 0.41, 0.985, -1.38, 0.335], suv: [0.93, 0.12, -0.3, -1.62, 0.47, 1.06, -1.4, 0.37], micro: [1.05, 0.34, 0.605, -0.69, 0.43, 1.075, -3, 0.1] }
const TIMES = [ // golden hour, midday, night
  { sun: '#ffc08a', sunI: 8.6, sky: [3.5, 3.3, 3.5], gnd: [2.1, 1.7, 1.35], exp: 1.02, fog: '#c79a78', fogD: 0.0021, night: 0.12, lit: 0.42, day: 0.7 },
  { sun: '#fff1dc', sunI: 8.2, sky: [3.5, 3.8, 4.3], gnd: [2.4, 2.25, 2.0], exp: 0.9, fog: '#a9bccd', fogD: 0.0016, night: 0, lit: 0.12, day: 1.1 },
  { sun: '#8fa6d8', sunI: 0.3, sky: [0.46, 0.47, 0.66], gnd: [0.36, 0.28, 0.22], exp: 1.3, fog: '#1d1719', fogD: 0.0026, night: 1, lit: 0.55, day: 0.03 },
]
const D = Math.PI / 180, AZ = 43 * D, FOCUS = new THREE.Vector3(...BILLBOARD_FOCUS)
const clamp01 = (x) => Math.min(1, Math.max(0, x)), sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const nextFrame = () => new Promise((r) => (document.hidden ? setTimeout(r, 30) : requestAnimationFrame(() => r())))

export function createCity(o) {
  prefetch()
  const HI = o.tier === 'high', host = o.host; let dead = false
  const W_ = () => Math.max(1, host.clientWidth), H_ = () => Math.max(1, host.clientHeight)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false, alpha: false }); const cv = renderer.domElement
  const PR = Math.min(devicePixelRatio || 1, 1.5); renderer.setPixelRatio(PR); renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.setClearColor('#0b0910'); cv.style.touchAction = 'none'; host.appendChild(cv)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.5, 900); scene.matrixWorldAutoUpdate = true
  // ---------------------------------------------------------------- shared uniforms and materials
  const tex = (img, srgb, wrap = THREE.RepeatWrapping) => { const t = new THREE.Texture(img); t.flipY = false; t.wrapS = t.wrapT = wrap; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = HI ? 8 : 4; t.needsUpdate = true; return t }
  const cube = () => new THREE.WebGLCubeRenderTarget(HI ? 256 : 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); let cubeA = cube(), cubeB = cube()
  const SH = HI ? 3072 : 2048, shRT = new THREE.WebGLRenderTarget(SH, SH, { depthTexture: new THREE.DepthTexture(SH, SH, THREE.UnsignedIntType) }); shRT.depthTexture.compareFunction = THREE.LessEqualCompare; shRT.depthTexture.minFilter = shRT.depthTexture.magFilter = THREE.LinearFilter
  const v3 = () => ({ value: new THREE.Vector3(0, 1, 0) }), n1 = (v = 0) => ({ value: v }), blank = tex(new ImageData(1, 1), false)
  const G = { uSunDir: v3(), uSunCol: v3(), uSky: v3(), uGnd: v3(), uFogC: v3(), uFogD: n1(0.002), uNight: n1(), uDay: n1(1), uExp: n1(1), uRaw: n1(), uWet: n1(), uFlash: n1(), uCube: n1(cubeA.texture), uLampT: n1(blank), uGrime: n1(blank), uSh: n1(shRT.depthTexture), uShM: { value: new THREE.Matrix4() }, uShT: n1(0.8 / SH), uLit: n1(), uLamp: n1(), uSig: { value: [0, 0, 0, 0, 0, 0] }, uGAO: n1(blank), uSurf: n1(null), uSurfN: n1(null), uBump: n1(), uSigns: n1(blank), uDk: n1(blank), uLeaf: n1(blank), uBones: n1(null), uLut: n1(null) }
  { const t = new THREE.Data3DTexture(S.toneTable(), 40, 40, 40); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; G.uLut.value = t }
  const HV = 'precision highp float; precision highp int; precision highp sampler3D;\n#define attribute in\n#define varying out\n#define texture2D texture\nuniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 cameraPosition;\n', HF = 'precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler3D;\n#define varying in\n#define texture2D texture\n#define gl_FragColor fragC\nuniform vec3 cameraPosition; out vec4 fragC;\n'
  const mat = (v, f, extra = {}, p = {}, light = true) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: HV + (v.includes('instanceMatrix') ? 'attribute mat4 instanceMatrix;\n' : '') + v, fragmentShader: HF + (light ? S.LIGHT : '') + f, uniforms: { ...G, ...extra }, ...p })
  const M = { s: mat(S.WORLD_V(false), S.WORLD_F(HI), {}, { side: THREE.DoubleSide }), g: mat(S.GLASS_V, S.GLASS_F(HI)), a: mat(S.ATLAS_V(false), S.ATLAS_F, {}, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), ground: mat(S.WORLD_V(true), S.GROUND_F), folk: mat(S.FOLK_V, S.FOLK_F) }
  const geo = (c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(c.P, 4, true)); g.setAttribute('normal', new THREE.BufferAttribute(c.N, 4, true)); g.setAttribute('aX', new THREE.BufferAttribute(c.X, c.X instanceof Uint16Array ? 2 : 4, true)); g.setAttribute('aD', new THREE.BufferAttribute(c.D, 4, false)); g.setIndex(new THREE.BufferAttribute(c.I, 1)); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.SQRT2 * 1.2248); return g }
  // Buildings and street are drawn once and kept while the camera rests; only `dyn` is redrawn every frame.
  const dyn = new THREE.Scene(); let still = null, dirty = true, sig = ''
  const keep = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), mat('attribute vec3 position; varying vec2 v; void main(){ v=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', 'uniform sampler2D tC; uniform highp sampler2D tD; varying vec2 v; void main(){ fragC=vec4(texture(tC,v).rgb,1.); gl_FragDepth=texture(tD,v).r; }', { tC: n1(null), tD: n1(null) }, { depthTest: true, depthFunc: THREE.AlwaysDepth }, false)); keep.frustumCulled = false; const keepScene = new THREE.Scene(); keepScene.add(keep)
  // ---------------------------------------------------------------- sky, billboard, timer
  const skyU = { a: n1(blank), b: n1(blank), n: n1(blank), w: { value: new THREE.Vector3(1, 0, 0) }, k: { value: new THREE.Vector3(1, 1, 0.17) }, rot: n1(), grey: n1(), haze: v3() }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), mat('attribute vec3 position;\n' + S.SKY_V, S.SKY_F, skyU, { side: THREE.BackSide, depthWrite: false })); sky.frustumCulled = false; sky.renderOrder = 2; sky.layers.enable(1); scene.add(sky)
  const sp = new CornerPath(5.645, 9), screen = new THREE.Mesh(ribbonGeometry(sp, 0, sp.length, 14, 22, { arcSegments: 72 }), createLedMaterial(o.presenter.uniforms)); const tp = new TimerPainter(), tTex = new THREE.CanvasTexture(tp.canvas); tTex.colorSpace = THREE.SRGBColorSpace; tTex.anisotropy = 4
  const tPath = new CornerPath(5.76, 9), timerMesh = new THREE.Mesh(ribbonGeometry(tPath, tPath.mid - 6.4, tPath.mid + 6.4, 11.0, 12.99, { arcSegments: 48 }), new THREE.MeshBasicMaterial({ map: tTex, fog: false, toneMapped: false })); dyn.add(screen, timerMesh)
  // ---------------------------------------------------------------- static shadow map
  const shScene = new THREE.Scene(), shCam = new THREE.OrthographicCamera(-74, 74, 66, -52, 1, 340), depthF = 'void main(){ fragC=vec4(1.); }'
  const dm = mat('attribute vec4 position; void main(){ gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position.xyz,1.); }', depthF, {}, { side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 }, false)
  const dmI = (atlas, u) => mat(`attribute vec4 position; ${atlas ? 'attribute vec2 aX;' : ''} uniform vec3 uC, uE; varying vec2 vC; void main(){ vC=${atlas ? 'aX' : 'vec2(0.)'}; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position.xyz*uE+uC,1.); }`, atlas ? 'uniform sampler2D uLeaf; varying vec2 vC; void main(){ if(texture2D(uLeaf,vC).a<.42) discard; fragC=vec4(1.); }' : 'varying vec2 vC; ' + depthF, u, { side: THREE.DoubleSide, colorWrite: false }, false)
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), sunD = new THREE.Vector3(0, 1, 0)
  function drawShadows() { shCam.position.set(2, 6, 4).addScaledVector(sunD, 160); shCam.lookAt(2, 6, 4); shCam.updateMatrixWorld(); shCam.updateProjectionMatrix(); G.uShM.value.copy(bias).multiply(shCam.projectionMatrix).multiply(shCam.matrixWorldInverse); renderer.setRenderTarget(shRT); renderer.clear(); renderer.render(shScene, shCam); renderer.setRenderTarget(null) }
  const cubeCam = new THREE.CubeCamera(0.5, 800, cubeA); cubeCam.position.set(17, 11, 17); cubeCam.layers.set(1); cubeCam.children.forEach((c) => c.layers.set(1)); scene.add(cubeCam)
  function capture() { G.uRaw.value = 1; G.uCube.value = cubeA.texture; cubeCam.renderTarget = cubeB; cubeCam.update(renderer, scene); G.uRaw.value = 0; [cubeA, cubeB] = [cubeB, cubeA]; G.uCube.value = cubeA.texture }
  // ---------------------------------------------------------------- building the scene from chunks
  function addWorld(list) { for (const c of list) { if (c.n !== 'w' && c.n !== 'ground') continue; const m = new THREE.Mesh(geo(c), c.n === 'ground' ? M.ground : M[c.k]); m.position.set(...c.c); m.scale.set(...c.e); m.updateMatrixWorld(); m.matrixAutoUpdate = false; if (c.k !== 'g') m.layers.enable(1); m.renderOrder = c.n === 'ground' ? 1 : 0; scene.add(m); dirty = true; if (c.k === 's' && c.n === 'w') { const q = new THREE.Mesh(m.geometry, dm); q.position.copy(m.position); q.scale.copy(m.scale); q.updateMatrixWorld(); q.matrixAutoUpdate = false; shScene.add(q) } } }
  const inst = (c, m, n) => { const g = geo(c), im = new THREE.InstancedMesh(g, m, n); im.frustumCulled = false; return im }, box = (c) => ({ uC: { value: new THREE.Vector3(...c.c) }, uE: { value: new THREE.Vector3(...c.e) } })
  const paintCols = (g, a, b) => { g.setAttribute('iCol', new THREE.InstancedBufferAttribute(a, 3)); g.setAttribute('iCol2', new THREE.InstancedBufferAttribute(b, 3)) }
  function addTrees(list, place) { const Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Matrix4(); for (const c of list) { const P = place[{ palm: 'palms', tree: 'trees' }[c.n]]; if (!P) continue; const u = box(c), m = inst(c, c.k === 'a' ? mat(S.ATLAS_V(true), S.ATLAS_F, u, { side: THREE.DoubleSide }) : mat(S.OBJ_V(false), S.OBJ_F(false, []), u, { side: THREE.DoubleSide }), P.length); P.forEach(([x, y, z, r, s], i) => m.setMatrixAt(i, X.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(Y, r), new THREE.Vector3(s, s, s)))); const w = new Float32Array(P.length * 3).fill(1); paintCols(m.geometry, w, w); m.layers.enable(1); scene.add(m); const q = new THREE.InstancedMesh(m.geometry, dmI(c.k === 'a', u), P.length); q.instanceMatrix = m.instanceMatrix; q.frustumCulled = false; shScene.add(q) } }
  function lampTexture(lamps) { const n = 192, d = new Uint16Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = ((i + 0.5) / n) * 140 - 70, z = ((j + 0.5) / n) * 140 - 70; let s = 0; for (const [lx, lz, dx, dz] of lamps) { const a = lx + dx * 2.35 - x, b = lz + dz * 2.35 - z, d2 = a * a + b * b + 62; if (d2 < 520) { const c = 7.9 / Math.sqrt(d2); s += (c * 0.85 + 0.15) * (c * c * 0.9 + 0.1) * (1 - d2 / 520) ** 1.5 / (d2 + 3) } } d[j * n + i] = THREE.DataUtils.toHalfFloat(s) } const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t }
  function stack(img) { const n = img.width, k = img.height / n, c = document.createElement('canvas'); c.width = n; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); const t = new THREE.DataArrayTexture(new Uint8Array(x.getImageData(0, 0, n, img.height).data.buffer), n, n, k); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = HI ? 8 : 4; t.needsUpdate = true; return t }
  // ---------------------------------------------------------------- traffic and people
  let traffic = null, crowd = null, moveVehicles = null; const live = new THREE.Group(); live.visible = false; dyn.add(live); const sfx = createSound(HI)
  function buildVehicles(list, wheels) {
    const T = {}, C = {}, sync = []; for (const v of traffic.v) (T[v.mesh] ??= []).push(v); for (const c of list) (C[c.n] ??= []).push(c); const col = new THREE.Color(), rgb = (L, f) => { const a = new Float32Array(L.length * 3); L.forEach((v, i) => col.set(f(v)).toArray(a, i * 3)); return a }
    for (const [n, L] of Object.entries(T)) { const a = rgb(L, (v) => v.col), b = rgb(L, () => PAINT_RIDER[(Math.random() * PAINT_RIDER.length) | 0]); for (const [tag, near] of C[n + '~'] ? [[n, 1], [n + '~', 0]] : [[n, 2]]) for (const c of [...(C[tag] ?? []), ...(near === 0 ? (C[n] ?? []).filter((x) => x.k === 't') : [])]) { const u = box(c), d = DOOR[n]; if (d) { u.uDoorA = { value: new THREE.Vector4(...d.slice(0, 4)) }; u.uDoorB = { value: new THREE.Vector4(...d.slice(4)) } } const m = inst(c, c.k === 'a' ? mat(S.ATLAS_V(true), S.ATLAS_F, u, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }) : c.k === 't' ? mat(S.OBJ_V(false), S.PANE_F, u, { transparent: true, depthWrite: false, side: THREE.DoubleSide }) : mat(S.OBJ_V(false), S.OBJ_F(!!d, ARCH[n] ?? []), u, { side: THREE.DoubleSide }), L.length); paintCols(m.geometry, a.slice(), b.slice()); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (c.k === 't') m.renderOrder = 6; live.add(m); sync.push([m, L, near, a, b]) } }
    const W = {}, WM = []; for (const [n, L] of Object.entries(T)) for (const v of L) for (const [x, y, z, k] of wheels[n] ?? []) (W[k] ??= []).push([v, x, y, z]); for (const [k, L] of Object.entries(W)) for (const c of C['wh_' + k] ?? []) { const m = inst(c, mat(S.OBJ_V(false), S.OBJ_F(false, []), box(c)), L.length), w = new Float32Array(L.length * 3).fill(1); paintCols(m.geometry, w, w); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); live.add(m); WM.push([m, L]) }
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), vs = 'varying vec2 v; void main(){ v=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }', flat = (f, u, n, p) => { const m = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -5, vertexShader: vs, fragmentShader: f, uniforms: u, ...p }), n); m.frustumCulled = false; m.renderOrder = 4; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); live.add(m); return m }
    const sh = flat('varying vec2 v; void main(){ vec2 a=1.-smoothstep(vec2(.60,.46),vec2(1.),abs(v)); gl_FragColor=vec4(.0,.0,.004,a.x*a.y*.80); }', {}, traffic.v.length), lt = flat('uniform float k; varying vec2 v; void main(){ float u=v.x*.5+.5, w=.22+u*.75, a=smoothstep(w,w*.25,abs(v.y))*smoothstep(0.,.12,u)*pow(1.-u,1.4); gl_FragColor=vec4(vec3(1.,.86,.62)*a*.30*k,1.); }', { k: G.uNight }, traffic.v.length, { blending: THREE.AdditiveBlending }), fs = flat('varying vec2 v; void main(){ float a=1.-smoothstep(.1,1.,length(v)); gl_FragColor=vec4(0.,0.,.004,a*.55); }', {}, crowd.list.length)
    const X = new THREE.Matrix4(), X2 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), O = new THREE.Vector3(), One = new THREE.Vector3(1, 1, 1), Sz = new THREE.Vector3(), Up = new THREE.Vector3(0, 1, 0), MV = new Map(traffic.v.map((v) => [v, new THREE.Matrix4()]))
    return (t) => {
      for (const v of traffic.v) { const heavy = v.len > 7, idle = v.s < 0.3 && v.kind !== 'rick' && v.kind !== 'easy' ? 0.0022 : 0; O.set(v.x, Math.sin(v.dist * 2.3 + v.ph) * Math.min(1, v.s / 4) * (heavy ? 0.012 : 0.009) + Math.sin(t * 55 + v.ph) * idle, v.z); e.set(Math.sin(v.dist * 1.1 + v.ph) * 0.006 * Math.min(1, v.s / 3), v.ry, v.a * (heavy ? 0.0045 : 0.007)); MV.get(v).compose(O, q.setFromEuler(e), One) }
      // close vehicles use the detailed model, the rest the light one
      for (const v of traffic.v) v.near = (v.x - camera.position.x) ** 2 + (v.z - camera.position.z) ** 2 < (v.near ? 30 ** 2 : 26 ** 2)
      for (const [m, L, near, a, b] of sync) { let k = 0; const A = m.geometry.attributes.iCol, B = m.geometry.attributes.iCol2; let swap = false; for (let i = 0; i < L.length; i++) { if (near !== 2 && !!L[i].near !== !!near) continue; m.setMatrixAt(k, MV.get(L[i])); if (A.array[k * 3] !== a[i * 3] || A.array[k * 3 + 1] !== a[i * 3 + 1]) { for (let j = 0; j < 3; j++) { A.array[k * 3 + j] = a[i * 3 + j]; B.array[k * 3 + j] = b[i * 3 + j] } swap = true } k++ } m.count = k; m.visible = k > 0; m.instanceMatrix.needsUpdate = true; if (swap) A.needsUpdate = B.needsUpdate = true }
      for (const [m, L] of WM) { for (let i = 0; i < L.length; i++) { const [v, x, y, z] = L[i]; e.set(0, 0, -v.dist / y); m.setMatrixAt(i, X.multiplyMatrices(MV.get(v), X2.compose(O.set(x, y, z), q.setFromEuler(e), One))) } m.instanceMatrix.needsUpdate = true }
      lt.visible = G.uNight.value > 0.2; traffic.v.forEach((v, i) => { q.setFromAxisAngle(Up, v.ry); sh.setMatrixAt(i, X.compose(O.set(v.x, 0.02, v.z), q, Sz.set(v.len * 1.12, 1, v.w * 1.38))); if (!lt.visible) return; const on = v.kind === 'rick' ? 0.001 : 1, r = v.len / 2 + 4.6; lt.setMatrixAt(i, X.compose(O.set(v.x + Math.cos(v.ry) * r, 0.03, v.z - Math.sin(v.ry) * r), q, Sz.set(9.2 * on, 1, 5.4 * on))) }); sh.instanceMatrix.needsUpdate = lt.instanceMatrix.needsUpdate = true; q.identity(); crowd.list.forEach((p, i) => fs.setMatrixAt(i, X.compose(O.set(p.x, p.y + 0.015, p.z), q, Sz.set(0.95, 1, 0.95)))); fs.instanceMatrix.needsUpdate = true
    }
  }
  function folk(buf, J) { const g = {}, h = new Uint16Array(buf, J._m[0], J._m[1]), t = new THREE.DataTexture(h.slice(), 51, J._rows, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; G.uBones.value = t; for (const [n, e] of Object.entries(J)) { if (n[0] === '_') continue; const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(new Int16Array(buf, e.pos[0], e.pos[1]), 4, true)); b.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, e.nor[0], e.nor[1]), 4, true)); b.setAttribute('aB', new THREE.BufferAttribute(new Uint8Array(buf, e.b[0], e.b[1]), 4, false)); b.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, e.idx[0], e.idx[1]), 1)); g[n] = b } return { J, G: g, mat: M.folk, hi: false } }
  // ---------------------------------------------------------------- light: the site's Dhaka clock and weather
  const rain = createRain(HI ? 7000 : 3500); dyn.add(rain.mesh); const C1 = new THREE.Color(), C2 = new THREE.Color(); let look = null, envKey = '', baseExp = 1, ready = false
  function applyLook(l) {
    look = l; if (dead || !ready) return; const e = l.elevation, wn = sm(3, -7, e), wd = sm(9, 30, e), W = [Math.max(0, 1 - wn - wd), wd, wn], mix = (k) => TIMES.reduce((a, t, i) => a + t[k] * W[i], 0), tri = (k, v) => v.set(...[0, 1, 2].map((c) => TIMES.reduce((a, t, i) => a + t[k][c] * W[i], 0))), hex = (k) => { let r = 0, g = 0, b = 0; TIMES.forEach((t, i) => { C1.set(t[k]); r += C1.r * W[i]; g += C1.g * W[i]; b += C1.b * W[i] }); return C2.setRGB(r, g, b) }
    const heavy = clamp01((l.cover - 0.3) / 0.7), day = 1 - wn, storm = Math.min(0.5, 0.2 * heavy + 0.3 * l.rain + 0.3 * l.fogAmount) * day, grey = Math.min(1, heavy * 0.9 + l.fogAmount * 0.5)
    G.uNight.value = Math.max(mix('night'), storm); G.uLamp.value = G.uNight.value > 0.1 ? G.uNight.value ** 0.7 : 0; G.uLit.value = Math.min(0.62, mix('lit') + storm * 0.6); G.uDay.value = mix('day') * (1 - 0.35 * heavy); G.uWet.value = l.wet
    sunD.set(...l.keyDir).normalize(); if (sunD.y < 0.07) sunD.setY(0.07).normalize(); G.uSunDir.value.copy(sunD); const sc = hex('sun'), si = mix('sunI') * (1 - 0.88 * heavy) * (1 - 0.35 * l.fogAmount); G.uSunCol.value.set(sc.r, sc.g, sc.b).multiplyScalar(si)
    const fc = hex('fog'), fg = 0.06 + 0.94 * day, fk = Math.min(0.85, l.rain * 0.55 + l.fogAmount * 0.8 + heavy * 0.35); G.uFogC.value.set(fc.r, fc.g, fc.b).lerp(new THREE.Vector3(0.24 * fg, 0.27 * fg, 0.32 * fg), fk); G.uFogD.value = mix('fogD') * (1 + 1.1 * l.rain + 5 * l.fogAmount + 0.5 * heavy)
    skyU.w.value.set(...W); skyU.grey.value = grey; skyU.haze.value.copy(G.uFogC.value); skyU.rot.value = wn > 0.95 ? 0 : -(Math.atan2(sunD.z, sunD.x) - Math.atan2(0.3, 0.95)) / (2 * Math.PI)
    for (const [k, u] of [['sky', G.uSky.value], ['gnd', G.uGnd.value]]) { tri(k, u); const y = (u.x + u.y + u.z) / 3; u.lerp(new THREE.Vector3(y * 0.96, y, y * 1.05), grey * 0.8).multiplyScalar(1 - 0.1 * heavy) } baseExp = mix('exp') * (1 + 0.12 * heavy * day); G.uExp.value = baseExp; dirty = true; rain.set(l)
    const key = [Math.round(e / 1.2), Math.round(Math.atan2(sunD.z, sunD.x) * 14), Math.round(grey * 8), Math.round(l.wet * 3), full ? 1 : 0].join(); if (key === envKey) return; envKey = key; drawShadows(); capture(); dirty = true
  }
  // ---------------------------------------------------------------- camera: always around the billboard, same limits as before
  const controls = new OrbitControls(camera, cv); Object.assign(controls, { enableDamping: true, dampingFactor: 0.09, enablePan: false, rotateSpeed: 0.45, zoomSpeed: 0.7, minDistance: 18, minPolarAngle: 70 * D, maxPolarAngle: 113 * D, minAzimuthAngle: 18 * D, maxAzimuthAngle: 73 * D }); controls.target.copy(FOCUS)
  let view = 'site', ride = null, fly = null, moved = false; const sph = new THREE.Spherical(), pose = (k) => { const a = W_() / H_(), tall = a < 1; return k === 'street' ? { az: 37 * D, po: 112.5 * D, d: tall ? 38 : 37, f: tall ? 74 : 58 } : { az: AZ, po: (tall ? 94 : 93.2) * D, d: tall ? 47 : a < 1.4 ? 54 : 51, f: tall ? 62 : a < 1.4 ? 48 : 42 } }
  const put = (p) => { camera.position.copy(FOCUS).add(new THREE.Vector3().setFromSpherical(sph.set(p.d, p.po, p.az))); if (camera.position.y < 1.7) camera.position.y = 1.7; camera.fov = p.f; camera.updateProjectionMatrix(); controls.target.copy(FOCUS); camera.lookAt(FOCUS) }, here = () => { sph.setFromVector3(camera.position.clone().sub(FOCUS)); return { az: sph.theta, po: sph.phi, d: sph.radius, f: camera.fov } }
  const pickRide = () => traffic.v.filter((v) => v.kind === 'rick').map((v) => { const to = (16 - v.u) * v.d; return [v, to > 2 ? to : 400 - to] }).sort((a, b) => a[1] - b[1])[0][0]
  function setView(k, now) { if (k === 'ride') { if (!traffic || !live.visible) return; view = k; ride = pickRide(); fly = null; controls.enabled = false; camera.fov = W_() < H_() ? 76 : 60; camera.updateProjectionMatrix(); return } const from = here(), was = ride; ride = null; view = k; moved = false; controls.enabled = true; const p = pose(k); if (now || was || o.reducedMotion) { fly = null; put(p) } else fly = { a: from, b: p, s: performance.now(), ms: 1500 } }
  controls.addEventListener('start', () => { moved = true; fly = null; o.onInteract?.() })
  function size() { renderer.setSize(W_(), H_()); camera.aspect = W_() / H_(); camera.updateProjectionMatrix(); controls.maxDistance = camera.aspect < 1 ? 60 : 64 }
  // ---------------------------------------------------------------- the living street
  const dirV = new THREE.Vector3(); let crow = 5, call = 4
  function simulate(dt, now) {
    if (!live.visible) return
    for (const [k, v] of traffic.step(dt)) { if (k === 'horn') sfx.horn(v); else if (k === 'air') sfx.play('X_air', v.x, 0.5, v.z, 0.7); else if (k === 'call') sfx.play('C_0', v.x + 3, 1.6, v.z - 1.4, 0.9) }
    const cam = camera.position; for (const [k, p] of crowd.step(dt, traffic.t)) { if (!sfx.on) continue; const d = Math.hypot(p.x - cam.x, p.z - cam.z, cam.y); if (k === 'step') { if (d < 26) sfx.play('F_' + ((Math.random() * 4) | 0), p.x, 0.1, p.z, 0.55, 0.9 + Math.random() * 0.25, null, 2.6) } else if (d < 45) { const f = ['salwar', 'hijab', 'borka'].includes(p.n); sfx.play('T_' + (f ? 3 + ((Math.random() * 2) | 0) : [0, 1, 2, 5][(Math.random() * 4) | 0]), p.x, 1.5, p.z, 0.5, 0.95 + Math.random() * 0.1, p, 3) } }
    if (sfx.on) { call -= dt; if (call < 0) { call = 9 + Math.random() * 12; const c = [['C_1', -12.6, 9], ['C_3', -27, 8], ['C_3', 31.2, 8.6], ['C_2', 8, 25]][(Math.random() * 4) | 0]; sfx.play(c[0], c[1], 1.6, c[2], 0.75, 1, null, 4.5) } crow -= dt; if (crow < 0 && G.uNight.value < 0.8) { crow = 6 + Math.random() * 14; sfx.play('K_' + ((Math.random() * 2) | 0), -30 + Math.random() * 60, 22, -20 + Math.random() * 50, 0.6, 0.92 + Math.random() * 0.16, null, 12) } }
    moveVehicles(now / 1000); ['a', 'b'].forEach((x, i) => { const g = signal(x, traffic.t); 'GYR'.split('').forEach((c, j) => { G.uSig.value[i * 3 + j] = c === g ? 1.7 - 0.5 * G.uNight.value : 0.07 }) }); const sg = signal('a', traffic.t) + signal('b', traffic.t); if (sg !== sig) { sig = sg; dirty = true }
    if (ride && (ride.u - 16) * ride.d > 52) ride = pickRide(); if (ride) { const c = Math.cos(ride.ry), s = -Math.sin(ride.ry); camera.position.set(ride.x - c * 0.35, 1.78 + Math.sin(ride.dist * 1.4) * 0.012, ride.z - s * 0.35); camera.lookAt(ride.x + c * 9, 1.45, ride.z + s * 9) }
    if (sfx.on) { camera.getWorldDirection(dirV); sfx.frame(cam, dirV, traffic.v, dt, look?.rain ?? 0, 0.3 / (1 + Math.max(0, cam.y - 2) * 0.09)) }
  }
  // ---------------------------------------------------------------- frame loop with automatic quality
  let filming = false, last = 0, frames = 0, fpsT = 0, running = false, flashAt = 6, flash = 0, low = 0, high = 0, ratio = PR, cap = PR, nextRatio = 0, turned = 0, turn = 1, slowTurn = 0, lite = 0, full = false, warm = 0
  let tuning = true
  function tune(f, turning) { // twice a second, with the frame rate and whether the camera was moving
    if (!tuning) return; if (warm < 4) { warm++; return }
    if (turning) { // never visibly soft: about one picture dot per screen dot at least, and back up as soon as there is room
      const least = f < 20 ? 0.65 : Math.min(1, Math.max(0.8, 0.95 / ratio)); if (f < 40) { if (++slowTurn >= 2) { slowTurn = 0; turn = Math.max(least, turn * 0.88); quick() } } else { slowTurn = 0; turn = Math.max(turn, least); if (f > 52) turn = Math.min(1, turn * 1.08) }
    } else {
      if (f < 48) { low++; high = 0 } else { low = 0; high = f > 56 ? high + 1 : 0 }
      if (low >= 3) { low = 0; quick(); const min = f < 20 ? 0.6 : 0.8; if (ratio > min) { nextRatio = Math.max(min, ratio * (f < 30 ? 0.75 : 0.87)); cap = nextRatio * 1.05 } } if (high > 14 && ratio < cap - 0.02) { high = 0; nextRatio = Math.min(cap, ratio * 1.1) }
    }
  }
  function quick() { if (lite) return; lite = 1; G.uBump.value = 0; M.g.fragmentShader = M.g.fragmentShader.replace('dist>85.', 'dist>35.').replace('dist>40.', 'dist>30.'); M.g.needsUpdate = true; dirty = true }
  const lastM = new THREE.Matrix4(); let rest = 0, turnRT = null
  function draw() {
    camera.updateMatrixWorld(); let moving = false; for (let i = 0; i < 16; i++) if (Math.abs(lastM.elements[i] - camera.matrixWorld.elements[i]) > 2e-5) { moving = true; break } lastM.copy(camera.matrixWorld); rest = moving ? 0 : rest + 1; renderer.autoClear = false
    if (rest < 2) {
      dirty = true; if (turn >= 1) { renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera); renderer.render(dyn, camera); return } // moving: straight to the screen
      const w = Math.round(cv.width * turn), h = Math.round(cv.height * turn); if (!turnRT || turnRT.width !== w || turnRT.height !== h) { turnRT?.dispose(); turnRT = new THREE.WebGLRenderTarget(w, h, { samples: 4, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }) }
      renderer.setRenderTarget(turnRT); renderer.clear(); renderer.render(scene, camera); const u = keep.material.uniforms; u.tC.value = turnRT.texture; u.tD.value = turnRT.depthTexture; renderer.setRenderTarget(null); renderer.clear(); renderer.render(keepScene, camera); renderer.render(dyn, camera); u.tC.value = still?.texture ?? null; u.tD.value = still?.depthTexture ?? null; return
    }
    const w = cv.width, h = cv.height; if (!still || still.width !== w || still.height !== h) { still?.dispose(); still = new THREE.WebGLRenderTarget(w, h, { samples: 4, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); keep.material.uniforms.tC.value = still.texture; keep.material.uniforms.tD.value = still.depthTexture; dirty = true }
    if (dirty) { dirty = false; renderer.setRenderTarget(still); renderer.clear(); renderer.render(scene, camera) }
    renderer.setRenderTarget(null); renderer.clear(); renderer.render(keepScene, camera); renderer.render(dyn, camera)
  }
  function frame(now) {
    const gap = Math.max(0, now - last) / 1000, dt = Math.min(0.05, gap); last = now; o.presenter.tick(Math.min(gap, 0.1))
    const tm = o.timer.current; if (tp.update(tm?.updatedAt ?? null, serverNow(), { connected: tm?.connected ?? false })) tTex.needsUpdate = true
    simulate(dt, now)
    if (fly) { const k = clamp01((now - fly.s) / fly.ms), e = k * k * (3 - 2 * k), m = (x) => fly.a[x] + (fly.b[x] - fly.a[x]) * e; put({ az: m('az'), po: m('po'), d: m('d'), f: m('f') }); if (k >= 1) fly = null } else if (!ride) { const far = sm(25, 50, controls.getDistance()); controls.minAzimuthAngle = (9 + 9 * far) * D; controls.maxAzimuthAngle = (76 - 3 * far) * D; controls.update(); if (camera.position.y < 1.7) { camera.position.y = 1.7; camera.lookAt(FOCUS) } }
    if (look?.lightning) { flashAt -= dt; if (flashAt < 0) { flashAt = 5 + Math.random() * 13; flash = 1; const far = Math.random(); setTimeout(() => !dead && sfx.play('X_thunder' + ((Math.random() * 2) | 0), camera.position.x + 60, 60, camera.position.z - 60, 1.5 - far * 0.6, 0.85 + Math.random() * 0.3, null, 60), 300 + far * 2200) } } flash = Math.max(0, flash - dt * 3.2); const fl = flash * (Math.sin(now * 0.05) > -0.3 ? 1 : 0.25); G.uFlash.value = fl * 0.7; G.uExp.value = baseExp * (1 + fl * 1.1)
    if (nextRatio) { ratio = nextRatio; nextRatio = 0; renderer.setPixelRatio(ratio); size(); dirty = true } // resizing clears the canvas: always redraw in the same frame
    if (fl > 0) dirty = true; rain.step(dt, camera.position); draw()
    frames++; if (rest === 0) turned++; if (now - fpsT > 500 && frames > 1) { const f = (frames * 1000) / (now - fpsT), ok = now - fpsT < 2500 && !document.hidden; const t = turned > frames * 0.6; frames = turned = 0; fpsT = now; if (ok) tune(f, t) }
  }
  const run = (on) => { if (dead || filming || on === running) return; running = on; last = fpsT = performance.now(); frames = 0; warm = 0; renderer.setAnimationLoop(on ? frame : null) }
  // a tap on the LED screen (not a drag) opens the advertiser's link
  const ray = new THREE.Raycaster(), hitScreen = (ev) => { const b = cv.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((ev.clientX - b.left) / b.width) * 2 - 1, 1 - ((ev.clientY - b.top) / b.height) * 2), camera); return ray.intersectObject(screen, false).length > 0 }; let down = null
  cv.addEventListener('pointerdown', (ev) => { down = [ev.clientX, ev.clientY]; cv.style.cursor = 'grabbing' }); cv.addEventListener('pointerup', (ev) => { cv.style.cursor = 'grab'; if (down && Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) < 6 && hitScreen(ev)) o.onScreenClick?.(); down = null }); cv.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' && !ev.buttons) cv.style.cursor = hitScreen(ev) ? 'pointer' : 'grab' })
  cv.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); if (!dead) o.onError?.(new Error('WebGL context lost')) })
  const ro = new ResizeObserver(() => { if (dead || filming || !ready || !host.clientWidth || !host.clientHeight) return; size(); if (view !== 'ride' && !fly && !moved) put(pose(view)); rest = 0; draw() })
  const poke = () => sfx.poke(), vis = () => sfx.hidden(document.hidden || !running); for (const e of ['pointerup', 'touchend', 'keydown']) addEventListener(e, poke, { passive: true }); document.addEventListener('visibilitychange', vis)
  // ---------------------------------------------------------------- start: billboard and near street first, everything else after
  let paused = false, unsub = null
  async function boot() {
    const [near, pl, surf, signs, grime, gao, leaf, s0, s1, s2] = await Promise.all([chunks('near.bin'), json('place.json'), image('surf_c.webp'), image('signs.webp'), image('grime.webp'), image('ground_ao.webp'), image('leaves.webp'), image('sky_gold.webp'), image('sky_noon.webp'), image('sky_night.webp')]); if (dead) return
    G.uSurf.value = stack(surf); G.uSurfN.value = G.uSurf.value; G.uGrime.value = tex(grime); G.uGAO.value = tex(gao, false, THREE.ClampToEdgeWrapping); G.uSigns.value = tex(signs, true, THREE.ClampToEdgeWrapping); G.uLeaf.value = tex(leaf, true, THREE.ClampToEdgeWrapping); G.uLampT.value = lampTexture(pl.lamps)
    for (const [k, i] of [['a', s0], ['b', s1], ['n', s2]]) { const t = tex(i); t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; skyU[k].value = t }
    addWorld(near); addTrees(near, pl); size(); put(pose('site')); ready = true; unsub = subscribeDayLook(applyLook); applyLook(getDayLook()); ro.observe(host); api.loaded = true; o.presenter.tick(0.016); draw()
    if (!o.reducedMotion) { const b = pose('site'); fly = { a: { az: b.az + 14 * D, po: b.po - 12 * D, d: b.d * 1.22, f: b.f }, b, s: performance.now() + 250, ms: 2600 } } if (!paused) run(true); o.onReady?.()
    // second wave, in small steps so the first moments stay smooth
    const art = image('dhaka.webp', 'low').then((i) => { if (!dead) { G.uDk.value = tex(i, true, THREE.ClampToEdgeWrapping); dirty = true } })
    const far = chunks('far.bin', 'low'), veh = chunks('veh.bin', 'low'), fb = unzip('people.bin', 'low'), fj = json('people.json'), wj = json('wheels.json'), nrm = HI ? image('surf_n.webp', 'low') : null
    for (const c of await far) { if (dead) return; addWorld([c]); await nextFrame() }
    const [vl, wheels, pb, pj] = await Promise.all([veh, wj, fb, fj, art]); if (dead) return; traffic = new Traffic(!HI || o.reducedMotion); crowd = new Crowd(folk(pb, pj), traffic, HI ? 26 : 16, live); await nextFrame(); if (dead) return; moveVehicles = buildVehicles(vl, wheels); for (let i = 0; i < 200; i++) { traffic.step(0.05); crowd.step(0.05, traffic.t) } moveVehicles(0); await nextFrame(); if (dead) return
    await renderer.compileAsync(live, camera, dyn).catch(() => {}); if (dead) return; live.visible = true; full = true; envKey = ''; applyLook(getDayLook()); if (nrm) { const n = stack(await nrm); if (dead) return; G.uSurfN.value = n; if (!lite) { G.uBump.value = 0.9; dirty = true } } warm = 0; api.full = true; o.onFull?.()
  }
  /** One still of the billboard at any size, drawn between two frames so the visible picture never changes. */
  function snapshot(w, h, led) {
    if (!ready || dead || filming) return null
    const own = screen.material; if (led) screen.material = createLedMaterial(led)
    const q = camera.quaternion.clone(), p = camera.position.clone(), f = camera.fov, k = w / h
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = k; put({ az: AZ, po: (k < 1 ? 94 : 93.2) * D, d: k < 1 ? 45 : 49, f: k < 0.7 ? 60 : k < 1 ? 47 : 40 }); camera.updateMatrixWorld()
    renderer.autoClear = false; renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera); renderer.render(dyn, camera)
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(cv, 0, 0, w, h)
    if (led) { screen.material.dispose(); screen.material = own }
    camera.position.copy(p); camera.quaternion.copy(q); camera.fov = f; renderer.setPixelRatio(ratio); size(); dirty = true; rest = 0; draw(); return c
  }
  /** Renders the city frame by frame for a video, at its own pace: slow devices take longer but the result is just as smooth. */
  function film(w, h, led) {
    if (!full || dead || filming) return null
    const p = camera.position.clone(), q = camera.quaternion.clone(), f = camera.fov, own = screen.material, seat = ride, sharp = turn
    run(false); filming = true; sfx.hush = true; ride = null; screen.material = createLedMaterial(led); renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.autoClear = false; G.uFlash.value = 0; G.uExp.value = baseExp; turn = 1; rest = 0; dirty = true; let ms = performance.now(); const began = serverNow(), ms0 = ms
    return {
      frame(dt, pose) {
        if (dead) throw new Error('the city was closed')
        ms += dt * 1000; camera.aspect = w / h; put({ az: pose.az * D, po: pose.po * D, d: pose.d, f: pose.f }); camera.updateMatrixWorld()
        const tm = o.timer.current; if (tp.update(tm?.updatedAt ?? null, began + ms - ms0, { connected: tm?.connected ?? false })) tTex.needsUpdate = true
        simulate(dt, ms); rain.step(dt, camera.position); draw(); return cv // once the camera stands still only the screen, traffic and people are drawn again
      },
      get rain() { return look?.rain ?? 0 },
      end() { if (dead || !filming) return; filming = false; sfx.hush = false; ride = seat; turn = sharp; screen.material.dispose(); screen.material = own; camera.position.copy(p); camera.quaternion.copy(q); camera.fov = f; renderer.setPixelRatio(ratio); size(); dirty = true; rest = 0; draw(); run(!paused) },
    }
  }
  const api = { sfx, film, snapshot, loaded: false, full: false, setPaused(p) { paused = p; if (api.loaded) run(!p); sfx.hidden(p || document.hidden) }, setView, get view() { return view },
    dispose() { dead = true; renderer.setAnimationLoop(null); sfx.stop(); unsub?.(); ro.disconnect(); for (const e of ['pointerup', 'touchend', 'keydown']) removeEventListener(e, poke); document.removeEventListener('visibilitychange', vis); controls.dispose(); for (const s of [scene, dyn]) s.traverse((m) => m.geometry?.dispose()); still?.dispose(); turnRT?.dispose(); cubeA.dispose(); cubeB.dispose(); shRT.dispose(); renderer.dispose(); renderer.forceContextLoss(); cv.remove() },
    debug: { dyn, draw, get dirty() { return dirty }, set dirty(v) { dirty = v }, scene, camera, controls, renderer, G, step: simulate, frame, applyLook, get traffic() { return traffic }, get ratio() { return [+ratio.toFixed(2), +turn.toFixed(2), lite] }, set turn(v) { turn = v }, tune: (f, t) => tune(f, t), tuneOff() { tuning = false } } }
  boot().catch((e) => { if (!dead) { console.error(e); if (!api.loaded) o.onError?.(e) } }); return api
}
