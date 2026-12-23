import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { Traffic, Crowd, loadPeople, buildVehicles, signal } from './life.js'
import { createSound } from './sound.js'
import { ribbonGeometry, CornerPath } from '../billboard/geometry'
import { createLedMaterial } from '../billboard/ledMaterial'
import { TimerPainter } from '../billboard/timerPainter'
import { serverNow } from '../lib/time'
import { getDayLook, subscribeDayLook } from '../scene/dayCycle'
import { createRain } from './rain.js'

/**
 * The realistic Dhaka street corner. Plain three.js (no React inside): models
 * and soft shadows are built and baked in Blender (tools/city), light, traffic,
 * people and sound run live. `o` = { host, presenter, timer, tier,
 * reducedMotion, onReady, onScreenClick, onInteract, onTooSlow, onError }.
 */
const unzip = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() }
export function createCity(o) {

const HI = o.tier === 'high', host = o.host
let dead = false
const W_ = () => Math.max(1, host.clientWidth), H_ = () => Math.max(1, host.clientHeight)
const AN = new THREE.Vector3(0.95, 0, 0.3).normalize()
const sunDir = (el) => new THREE.Vector3(AN.x * Math.cos(el), Math.sin(el), AN.z * Math.cos(el))
const D = Math.PI / 180
const TIMES = {
  golden: { sky: 'gold', dir: sunDir(14 * D), sun: '#ffc08a', sunI: 8.6, env: 0.62, skyI: 1.0, exp: 0.90, fog: ['#c79a78', 0.0021], night: 0.12, bloom: 0.07, lit: 0.42 },
  noon: { sky: 'noon', dir: sunDir(50 * D), sun: '#fff1dc', sunI: 8.2, env: 0.62, skyI: 1.0, exp: 0.82, fog: ['#a9bccd', 0.0016], night: 0, bloom: 0.04, lit: 0.12 },
  night: { sky: 'night', dir: new THREE.Vector3(-0.35, 0.75, 0.55).normalize(), sun: '#8fa6d8', sunI: 0.30, env: 1.5, skyI: 0.17, exp: 1.2, fog: ['#1d1719', 0.0026], night: 1, bloom: 0.17, lit: 0.55 },
}
const U = { uNight: { value: 0 }, uLit: { value: 0 }, uGrime: { value: null }, uGAO: { value: null }, uLamps: { value: [] }, uCube: { value: null }, uCubeI: { value: 1 }, uSun: { value: new THREE.Color() }, uDay: { value: 1 }, uTime: { value: 0 }, uWet: { value: 0 }, uSkyL: { value: new THREE.Color() }, uGndL: { value: new THREE.Color() } }

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(devicePixelRatio, HI ? 2 : 1.5))
renderer.toneMapping = THREE.AgXToneMapping
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap
host.appendChild(renderer.domElement); renderer.domElement.style.touchAction = 'none'
const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2('#999', 0.003)
const camera = new THREE.PerspectiveCamera(42, 1, 0.3, 900)
const controls = new OrbitControls(camera, renderer.domElement)
Object.assign(controls, { enableDamping: true, dampingFactor: 0.06, minDistance: 4, maxDistance: 95, maxPolarAngle: 1.62, enablePan: false, rotateSpeed: 0.5 })
const sun = new THREE.DirectionalLight('#fff', 5); sun.castShadow = true
sun.shadow.mapSize.set(HI ? 4096 : 2048, HI ? 4096 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 62, bottom: -48, near: 1, far: 330 }); scene.add(sun, sun.target); sun.target.position.set(2, 6, 4)

const mgr = new THREE.LoadingManager(), done = new Promise((r) => { mgr.onLoad = r }), TL = new THREE.TextureLoader(mgr)
const tex = (n, srgb, rep = true) => { const t = TL.load(n); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = HI ? 16 : 6; return t }
const A = '/city/'
const skyT = {}; for (const k of ['gold', 'noon', 'night']) { skyT[k] = tex(A + `sky_${k}.webp`, false, false); skyT[k].wrapS = THREE.RepeatWrapping; skyT[k].wrapT = THREE.ClampToEdgeWrapping; skyT[k].generateMipmaps = false; skyT[k].minFilter = THREE.LinearFilter }
const skyU = { a: { value: skyT.gold }, b: { value: skyT.noon }, n: { value: skyT.night }, w: { value: new THREE.Vector3(1, 0, 0) }, k: { value: new THREE.Vector3(1, 1, 0.16) }, rot: { value: 0 }, grey: { value: 0 }, haze: { value: new THREE.Color() }, flash: { value: 0 } }
const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
  // the pictures cover the sky down to just under the horizon (rows 0-560 of 1024)
  fragmentShader: 'uniform sampler2D a,b,n; uniform vec3 w,k,haze; uniform float rot,grey,flash; varying vec3 d; void main(){ vec3 v=normalize(d); float el=asin(clamp(v.y,-1.,1.)); vec2 u=vec2(atan(v.z,v.x)/6.2831853+.5+rot, 1.-min(.998,(.5-el/3.14159265)*1024./560.)); vec3 x=texture2D(a,u).rgb,y=texture2D(b,u).rgb,z=texture2D(n,u).rgb; vec3 c=(x*x*w.x*k.x+y*y*w.y*k.y+z*z*w.z*k.z)*9.; float l=dot(c,vec3(.3,.55,.15)); vec3 g=mix(vec3(l)*vec3(.95,.98,1.04),haze,.55*(1.-clamp(v.y*1.5,0.,1.))); c=mix(c,g*.9,grey); c+=vec3(.75,.8,1.)*flash; gl_FragColor=vec4(c,1.); }' }))
sky.frustumCulled = false; scene.add(sky)
U.uGrime.value = tex(A + 'grime.webp'); U.uGAO.value = tex(A + 'ground_ao.webp', false, false)

// ---------------------------------------------------------------- surfaces
const COMMON = /* glsl */ `
uniform float uNight, uDay; uniform sampler2D uGrime, uGAO; uniform vec3 uLamps[NL]; varying vec3 vWP; varying float vAo; varying vec3 vWN;
vec3 cityLight(vec3 p, vec3 n){            // street lamps, shop spill and the LED screen, analytic
  vec3 s=vec3(0.);
  for(int i=0;i<NL;i++){ vec3 l=uLamps[i]-p; float d2=dot(l,l); if(d2<520.){ l/=sqrt(d2); float c=max(l.y,0.); s+=vec3(1.,.60,.28)*30.*max(dot(n,l)*.85+.15,0.)*(c*c*.9+.1)*pow(max(1.-d2/520.,0.),1.5)/(d2+3.); } }
  float sd = p.x<0. ? p.z-5. : (p.z<0. ? p.x-5. : length(p.xz)-5.); vec2 g = p.x<0. ? vec2(0.,1.) : (p.z<0. ? vec2(1.,0.) : normalize(p.xz));
  float lo=smoothstep(7.,2.,p.y); s+=vec3(1.,.74,.46)*4.6*lo*exp(-max(sd,0.)*.30)*(max(dot(n,vec3(-g.x,.0,-g.y)),0.)+max(n.y,0.)*.55)*step(-.3,sd)*step(-24.,min(p.x,p.z));
  vec3 L=vec3(4.6,18.,4.6)-p; float d2=dot(L,L); L/=sqrt(d2); s+=vec3(1.,.42,.40)*240.*max(dot(n,L),0.)*max(dot(-L,vec3(.66,-.25,.66)),0.)/(d2+60.);
  return s*uNight;
}`
function dress(m, o = {}) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uWet: U.uWet, uSkyL: U.uSkyL, uGndL: U.uGndL, uNight: U.uNight, uDay: U.uDay, uGrime: U.uGrime, uGAO: U.uGAO, uLamps: U.uLamps })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aux; varying vec3 vWP; varying float vAo; varying vec3 vWN;' + (o.car ? ' varying vec3 vCar; varying vec3 vWN0;' : '') + (o.uvv ? ' varying vec2 vUvv;' : ''))
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vec4 wpp=vec4(transformed,1.); vec3 wnn=objectNormal;
        #ifdef USE_INSTANCING
          wpp=instanceMatrix*wpp; wnn=mat3(instanceMatrix)*wnn;
        #endif
        wpp=modelMatrix*wpp; vWP=wpp.xyz; vWN=mat3(modelMatrix)*wnn; vAo=aux.x; ${o.car ? 'vCar=position; vWN0=normal;' : ''} ${o.uvv ? 'vUvv=uv;' : ''}`)
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 uSkyL, uGndL; uniform float uWet; ${o.car ? 'varying vec3 vCar; varying vec3 vWN0;' : ''} ${o.uvv ? 'varying vec2 vUvv;' : ''}\n${COMMON.replaceAll('NL', String(U.uLamps.value.length))}`)
    f = f.replace('#include <map_fragment>', `#include <map_fragment>
      float bAO=${o.ground ? '1.' : 'vAo'};
      ${o.ground ? 'vec2 gu=(vWP.xz+64.)/128.; if(gu.x>0.&&gu.x<1.&&gu.y>0.&&gu.y<1.){ vec2 e=smoothstep(vec2(.5),vec2(.46),abs(gu-.5)); bAO=mix(.8,texture2D(uGAO,gu).r,e.x*e.y); } else bAO=.8;' : ''}
      ${o.wall ? `{ float along=abs(vWN.x)>abs(vWN.z)?vWP.z:vWP.x; vec3 g=texture2D(uGrime,vec2(along/13.,vWP.y/26.)).rgb; vec3 g2=texture2D(uGrime,vec2(along/47.+.3,vWP.y/60.)).rgb; float up=abs(normalize(vWN).y);
        diffuseColor.rgb*=mix(1.,.60+.62*g.r,${(o.grime ?? 0.7).toFixed(2)}*(1.-up)); diffuseColor.rgb*=.80+.40*g2.b; diffuseColor.rgb*=mix(vec3(1.),vec3(.66,.63,.59),(1.-smoothstep(.0,2.6,vWP.y-g.g*1.6))*.75); diffuseColor.rgb*=mix(vec3(.74,.72,.69),vec3(1.),smoothstep(.05,.6,bAO)); }` : ''}
      ${o.ground ? 'vec3 gg=texture2D(uGrime,vWP.xz/37.).rgb; vec3 gh=texture2D(uGrime,vWP.zx/11.+.37).rgb; diffuseColor.rgb*=(.66+.62*gg.b)*(.86+.28*gh.g); diffuseColor.rgb*=mix(vec3(.62,.58,.54),vec3(1.),smoothstep(.2,.85,bAO));' : ''}
      ${(o.arch ?? []).map(([x, y, r]) => `if(abs(vCar.z)>.3&&length(vCar.xy-vec2(${x.toFixed(3)},${y.toFixed(3)}))<${r.toFixed(3)}) discard;`).join(' ')}
      ${o.head ?? ''}`)
    if (o.leaf) f = f.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal=normalize(vNormal);')
    if (o.ground) f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=clamp(roughnessFactor-.30*smoothstep(.52,.72,gg.g)-.12*(gh.b-.5),.22,1.); { float pud=smoothstep(.50,.66,gg.b*.6+gh.g*.4); roughnessFactor=mix(roughnessFactor,mix(.34,.06,pud),uWet); diffuseColor.rgb*=1.-uWet*mix(.38,.58,pud); }')
    f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 a=diffuseColor.rgb; float ao=clamp(bAO,0.,1.); vec3 mb=max(vec3(ao),((ao*(2.0404*a-.3324)+(-4.7951*a+.6417))*ao+(2.7552*a+.6903))*ao);
        reflectedLight.indirectDiffuse*=mb; reflectedLight.indirectSpecular*=smoothstep(-.1,.8,ao); reflectedLight.directDiffuse*=mix(.55,1.,smoothstep(0.,.45,ao));
        vec3 wn=normalize(inverseTransformDirection(normal,viewMatrix)); vec3 cl=cityLight(vWP,wn)*mix(.35,1.,ao); ${o.car || o.person || o.amb ? 'reflectedLight.indirectDiffuse+=BRDF_Lambert(diffuseColor.rgb)*mix(uGndL,uSkyL,wn.y*.5+.5)*mix(.45,1.,ao);' : ''} reflectedLight.directDiffuse+=cl*BRDF_Lambert(diffuseColor.rgb)*3.14159*.55;
        ${o.spec ? 'vec3 vr=reflect(normalize(vWP-cameraPosition),wn); for(int i=0;i<NLX;i++){ vec3 l=uLamps[i]-vWP; float d=length(l); reflectedLight.directSpecular+=vec3(1.,.62,.30)*uNight*pow(max(dot(vr,l/d),0.),mix(260.,10.,roughnessFactor))*(1.25-roughnessFactor)*.9*step(d,40.)*ao; }'.replace('NLX', String(U.uLamps.value.length)) : ''} }`)
    f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(0.),vec3(isnan(gl_FragColor.rgb))); gl_FragColor.rgb=clamp(gl_FragColor.rgb,0.,40.);')
    s.fragmentShader = f
  }
  m.customProgramCacheKey = () => JSON.stringify([o, U.uLamps.value.length]); return m
}
const std = (p, o) => dress(new THREE.MeshStandardMaterial(p), o)
const map = (n, size, p, o = {}, ns = 1) => { const c = tex(A + n + '_c.webp', true), k = tex(A + n + '_n.webp'); c.repeat.set(1 / size, -1 / size); k.repeat.set(1 / size, -1 / size); return std({ map: c, normalMap: k, normalScale: new THREE.Vector2(ns, ns), ...p }, o) }
const T = {}
function materials() {
  Object.assign(T, {
    stone: map('stone', 3.2, { roughness: 0.82, color: '#dcd8d0' }, { wall: 1, grime: .55 }), brick: map('brick', 2.4, { roughness: 0.88, color: '#c9aa9c' }, { wall: 1, grime: 0.6 }), brick2: map('brick2', 2.4, { roughness: 0.88, color: '#d9cdbd' }, { wall: 1 }),
    stucco: map('stucco', 3, { roughness: 0.9, color: '#d8c8b2' }, { wall: 1, grime: 0.9 }), concrete: map('stucco', 4, { roughness: 0.85, color: '#a8a5a0' }, { wall: 1, grime: 1 }), darkstone: map('stone', 1.6, { roughness: 0.38, color: '#4c4a4c' }, { wall: 1, grime: 0.4 }),
    panel: map('metal', 3, { roughness: 0.5, metalness: 0.35, color: '#4e4a47' }, { wall: 1, grime: 0.5 }), roof: map('roof', 4, { roughness: 0.95 }), metal: map('metal', 1.2, { roughness: 0.5, metalness: 0.45, color: '#c2c6c8' }, { wall: 1, grime: 0.6 }),
    asphalt: map('asphalt', 4, { roughness: 0.86, color: '#a9a8a8' }, { ground: 1, spec: 1 }, 0.55), patch: map('asphalt', 2.6, { roughness: 0.8, color: '#76767a' }, { ground: 1, spec: 1 }, 0.5), sidewalk: map('sidewalk', 3, { roughness: 0.86, color: '#d3cdc4' }, { ground: 1, spec: 1 }), kerb: map('stucco', 1.2, { roughness: 0.85, color: '#9d9890' }, { ground: 1 }),
    whitep: map('asphalt', 4, { roughness: 0.7, color: '#d9d6cc' }, { ground: 1, spec: 1, head: 'float wr=texture2D(uGrime,vWP.xz/2.3).g*.6+texture2D(uGrime,vWP.zx/.7).b*.4; float k=smoothstep(.36,.47,wr); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.60,.58,.53)*(.8+.4*wr),k);' }, 0.7),
    yellowp: map('asphalt', 4, { roughness: 0.7, color: '#c9b27a' }, { ground: 1, spec: 1, head: 'float wr=texture2D(uGrime,vWP.xz/2.3).g*.6+texture2D(uGrime,vWP.zx/.7).b*.4; float k=smoothstep(.36,.47,wr); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.40,.07)*(.8+.4*wr),k);' }, 0.7),
    manhole: std({ color: '#383431', roughness: 0.6, metalness: 0.3 }, { ground: 1, head: 'vec2 q=vMh*9.; vec2 c=abs(fract(q+vec2(step(1.,mod(q.y,2.))*.5,0.))-.5); diffuseColor.rgb*=mix(.45,1.25,step(.17,max(c.x,c.y)));'.replace('vMh', '(vWP.xz)') }),
    dark: std({ color: '#1b1b1d', roughness: 0.55, metalness: 0.5 }), bronze: std({ color: '#3a322b', roughness: 0.38, metalness: 0.75 }), white: std({ color: '#d9d4c8', roughness: 0.6 }, { wall: 1, grime: 0.5 }), chrome: std({ color: '#d9d9d9', roughness: 0.15, metalness: 1 }),
    castiron: std({ color: '#23282a', roughness: 0.45, metalness: 0.6 }), signalbody: std({ color: '#25251f', roughness: 0.5, side: THREE.DoubleSide }), wood: map('bark', 1.1, { roughness: 0.85, color: '#b08663' }),
    redp: std({ color: '#93201b', roughness: 0.42 }), greenp: std({ color: '#22412f', roughness: 0.5 }), bluep: std({ color: '#1d3a63', roughness: 0.45 }), yellowbox: std({ color: '#c88d1c', roughness: 0.5 }),
    stuccoY: map('stucco', 3, { roughness: 0.92, color: '#d3b57e' }, { wall: 1, grime: 1.1 }), stuccoG: map('stucco', 3, { roughness: 0.92, color: '#9fb59b' }, { wall: 1, grime: 1.15 }), stuccoP: map('stucco', 3, { roughness: 0.92, color: '#c99a86' }, { wall: 1, grime: 1.1 }),
    tankp: std({ color: '#16171a', roughness: 0.5 }), rust: map('metal', 0.8, { roughness: 0.85, metalness: 0.3, color: '#8a6a55' }), tin: map('metal', 1.4, { roughness: 0.6, metalness: 0.4, color: '#a9adb0', side: THREE.DoubleSide }, { wall: 1, grime: 0.8 }), pot: std({ color: '#8f4a2c', roughness: 0.9 }), glassc: std({ color: '#c98a4a', roughness: 0.15 }), fr1: std({ color: '#d0701a', roughness: 0.55 }), fr2: std({ color: '#b3231d', roughness: 0.45 }), fr3: std({ color: '#7d9a2c', roughness: 0.55 }),
    cloth1: std({ color: '#b3315c', roughness: 0.95, side: THREE.DoubleSide }), cloth2: std({ color: '#d7d2c4', roughness: 0.95, side: THREE.DoubleSide }), cloth3: std({ color: '#2f6f8f', roughness: 0.95, side: THREE.DoubleSide }), bark2: map('bark', 1.4, { roughness: 0.95, color: '#8d8172' }),
    metalp: std({ color: '#7d8186', roughness: 0.55, metalness: 0.4 }, { amb: 1 }), canvas: std({ color: '#1d1f1e', roughness: 0.9, side: THREE.DoubleSide }), seatc: std({ color: '#33302f', roughness: 0.8 }, { amb: 1 }), seatr: std({ color: '#8d1f2a', roughness: 0.55 }, { amb: 1 }), seatd: std({ color: '#17181a', roughness: 0.6 }), amber: std({ color: '#d9771a', roughness: 0.3 }, { amb: 1 }), dk0: std({ color: '#1d4f9a', roughness: 0.6 }, { amb: 1 }), dkbump: std({ color: '#c9901a', roughness: 0.6 }, { amb: 1 }), sack: std({ color: '#b59a6c', roughness: 0.95 }, { amb: 1 }), sack2: std({ color: '#cfc4a6', roughness: 0.95 }, { amb: 1 }), tarp: std({ color: '#1f5d8f', roughness: 0.7 }, { amb: 1 }), helmet: std({ color: '#1c1e22', roughness: 0.2 }), visor: std({ color: '#050608', roughness: 0.05 }),
    pskin: std({ color: '#7f543a', roughness: 0.7 }, { amb: 1 }), phair: std({ color: '#0f0d0c', roughness: 0.8 }), ptop0: std({ color: '#b9c2cc', roughness: 0.9 }, { amb: 1 }), ptop1: std({ color: '#3f7a5a', roughness: 0.9 }, { amb: 1 }), ptop2: std({ color: '#a5342f', roughness: 0.9 }, { amb: 1 }), ptop3: std({ color: '#c99a35', roughness: 0.9 }, { amb: 1 }), ptop4: std({ color: '#31548f', roughness: 0.9 }, { amb: 1 }), pbot0: std({ color: '#2a2e38', roughness: 0.9 }, { amb: 1 }), pbot1: std({ color: '#5a4f42', roughness: 0.9 }, { amb: 1 }), pbot2: std({ color: '#c9c0ac', roughness: 0.9 }, { amb: 1 }),
    cream: std({ color: '#e6dcc3', roughness: 0.5 }, { amb: 1, wall: 0 }), seam: std({ color: '#2a2826', roughness: 0.9 }), well: std({ color: '#0b0b0c', roughness: 1 }),
    vglass: std({ color: '#0a0f12', roughness: 0.05, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide }), bark: map('bark', 1.0, { roughness: 0.95, color: '#cbb9a2' }), stem: std({ color: '#7d8a45', roughness: 0.6 }),
    leaf: std({ color: '#4c6b2a', roughness: 0.42, side: THREE.DoubleSide }, { head: 'diffuseColor.rgb*=mix(vec3(.75,.85,.7),vec3(1.25,1.15,.85),vAo);' }), leafdry: std({ color: '#8d7246', roughness: 0.8, side: THREE.DoubleSide }),
    awn0: 0, awn1: 0, awn2: 0, awnin: std({ color: '#2a2320', roughness: 0.95 }), carglass: std({ color: '#06090b', roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.58, depthWrite: false }), trim: std({ color: '#111214', roughness: 0.3, metalness: 0.4 }), tire: std({ color: '#1b1b1d', roughness: 0.92 }, { amb: 1 }), rim: std({ color: '#cfd2d6', roughness: 0.32, metalness: 0.35 }, { amb: 1 }), grille: std({ color: '#0b0c0e', roughness: 0.35, metalness: 0.7 }, { head: '' }),
    head: 0, tail: 0,
  })
  const aw = [['#6d1f22', '#d8cfbd'], ['#1f4a3b', '#d8cfbd'], ['#27304a', '#27304a']]
  aw.forEach(([a, b], i) => { T['awn' + i] = std({ color: '#fff', roughness: 0.92, side: THREE.DoubleSide }, { key: i, wall: 0, head: `{ float st=step(.5,fract((abs(vWN.x)>abs(vWN.z)?vWP.z:vWP.x)*1.55)); diffuseColor.rgb=mix(vec3(${new THREE.Color(a).toArray().map((v) => v.toFixed(3))}),vec3(${new THREE.Color(b).toArray().map((v) => v.toFixed(3))}),st)*(.78+.4*texture2D(uGrime,vWP.xz/3.+vWP.y*.2).g); }` }) })
  const dkT = tex(A + 'dhaka.webp', true, false); dkT.flipY = false; T.dk = std({ map: dkT, roughness: 0.6, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3 }, { amb: 1 })
  const lv = tex(A + 'leaves.webp', true, false); lv.flipY = false; T.leaves = std({ map: lv, alphaTest: 0.42, roughness: 0.62, side: THREE.DoubleSide, color: '#fdfff0' }, { leaf: 1, head: 'diffuseColor.rgb*=vec3(.74,.80,.52);' }); T._night = U.uNight
  const signs = tex(A + 'signs.webp', true, false); signs.flipY = false
  const emis = (m, day, night, tint = [1, 1, 1]) => { const x = new THREE.ShaderMaterial({ uniforms: { m: { value: m }, k: U.uNight, a: { value: day }, b: { value: night }, t: { value: new THREE.Vector3(...tint) } }, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform sampler2D m; uniform float k,a,b; uniform vec3 t; varying vec2 v; void main(){ gl_FragColor=vec4(texture2D(m,v).rgb*t*mix(a,b,smoothstep(0.,1.,k)),1.); }' }); return x }
  T.signs = emis(signs, 0.62, .95); T.neon = emis(signs, 1.2, 2.2)
  const glow = (c, d, n) => new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Color(c) }, k: U.uNight, d: { value: d }, n: { value: n } }, vertexShader: 'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform vec3 c; uniform float k,d,n; void main(){ gl_FragColor=vec4(c*mix(d,n,k),1.); }' })
  T.lampglow = glow('#ffc487', 0.4, 6); for (const a of 'AB') { T['sigG' + a] = glow('#17ff8a', 1.6, 3.2); T['sigY' + a] = glow('#ffb020', 1.6, 3.2); T['sigR' + a] = glow('#ff2a1c', 1.6, 3.2) }
  T.head = std({ color: '#ffffff', roughness: 0.10, metalness: 0.25, emissive: '#fff2dc', emissiveIntensity: 0 }, { uvv: 1, amb: 1, head: '{ vec2 q=vUvv; float a=length((q-vec2(.30,.5))*vec2(2.1,1.)), b=length((q-vec2(.70,.5))*vec2(2.1,1.)), l=min(a,b); vec3 c=vec3(.035,.037,.042); c=mix(c,vec3(.80,.83,.88)*(.65+.35*cos(l*46.)),1.-smoothstep(.36,.40,l)); c=mix(c,vec3(.97),1.-smoothstep(.13,.16,l)); float e=min(min(q.x,1.-q.x)*2.,min(q.y,1.-q.y)); diffuseColor.rgb=mix(vec3(.62,.65,.70),c,smoothstep(.02,.05,e)); }' }); T.headr = std({ color: '#ffffff', roughness: 0.10, metalness: 0.2, emissive: '#fff2dc', emissiveIntensity: 0 }, { uvv: 1, amb: 1, head: '{ float l=length(vUvv-.5)*2.; vec3 c=vec3(.78,.81,.86)*(.72+.28*cos(l*30.)); c=mix(c,vec3(.98),1.-smoothstep(.24,.30,l)); diffuseColor.rgb=c*(1.-.6*smoothstep(.86,.98,l)); }' }); T.tail = std({ color: '#ffffff', roughness: 0.14, metalness: 0.0, emissive: '#ff1a14', emissiveIntensity: 0.1 }, { uvv: 1, amb: 1, head: '{ vec2 q=vUvv; vec3 c=vec3(.34,.012,.014)*(.75+.35*step(.5,fract(q.y*9.))); c=mix(c,vec3(.55,.20,.02),step(.80,q.x)*step(.5,q.y)); c=mix(c,vec3(.60,.60,.58),step(.80,q.x)*step(q.y,.42)); float e=min(min(q.x,1.-q.x)*1.6,min(q.y,1.-q.y)); diffuseColor.rgb=mix(vec3(.02),c,smoothstep(.03,.07,e)); }' }); T.plate = std({ color: '#dcdcd2', roughness: 0.5 })
  // --- windows with a real room behind each pane (ray-traced in the shader, no extra geometry)
  T.glass = new THREE.ShaderMaterial({ fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uNight: U.uNight, uLit: U.uLit, uCube: U.uCube, uCubeI: U.uCubeI, uDay: U.uDay, uGrime: U.uGrime },
    vertexShader: `attribute vec2 aux; varying vec2 vU; flat varying vec2 vR; varying vec3 vP,vN; #include <fog_pars_vertex>\nvoid main(){ vU=uv; vR=aux; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition; #include <fog_vertex>\n }`.replaceAll('#include', '\n#include'),
    fragmentShader: `uniform float uNight,uLit,uCubeI,uDay; uniform samplerCube uCube; uniform sampler2D uGrime; varying vec2 vU; flat varying vec2 vR; varying vec3 vP,vN;
#include <fog_pars_fragment>
float h1(float n){ return fract(sin(n*127.1)*43758.5453); } float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
void main(){
  vec3 N=normalize(vN), V=normalize(vP-cameraPosition), Tn=normalize(cross(vec3(0.,1.,0.),N));
  float W=floor(vR.x)/20., rnd=floor(fract(vR.x)*509.)/509., H=floor(vR.y)/20., kind=floor(fract(vR.y)*5.+.001);
  bool shop=kind>1.5; bool resi=kind>.5&&!shop; vec2 p=vec2(vU.x,vU.y); float hv=shop?H:H+.75;
  vec3 d=vec3(dot(V,Tn),V.y,-dot(V,N)); d.z=max(d.z,.02); float dep=shop?5.5:(resi?3.6:6.); vec3 o=vec3(p,0.);
  float r1=h1(rnd*91.+1.),r2=h1(rnd*57.+3.),r3=h1(rnd*33.+7.),r4=h1(rnd*71.+9.);
  float e=shop?0.:.55; float x0=-e,x1=W+e,y0=shop?0.:-.8,y1=hv;
  float tx=((d.x>0.?x1:x0)-o.x)/(abs(d.x)<1e-4?1e-4:d.x), ty=((d.y>0.?y1:y0)-o.y)/(abs(d.y)<1e-4?1e-4:d.y), tz=dep/d.z; float t=min(tx,min(ty,tz)); vec3 q=o+d*t;
  float lit=shop?1.:step(1.-uLit*(resi?.95:1.1),r1); lit=max(lit,0.);
  vec3 wallc=mix(vec3(.62,.54,.43),mix(vec3(.45,.50,.52),vec3(.66,.60,.52),r2),r3); if(shop) wallc=mix(vec3(.72,.66,.56),vec3(.30,.26,.23),step(.6,r2));
  vec3 c; float L=1.;
  if(t==ty){ if(d.y>0.){ c=vec3(.75); vec2 g=abs(fract(vec2(q.x/1.3,q.z/1.6))-.5); L=1.+(shop?3.4:4.6)*step(max(g.x*.55,g.y),.10)*lit; } else { c=shop?vec3(.34,.27,.20)*(.8+.3*step(.5,fract(q.x*.8+floor(q.z*1.4)*.5))):vec3(.16,.13,.11); } }
  else if(t==tx){ c=wallc*.85; if(shop){ float s=fract(q.y*1.9); vec2 id=vec2(floor(q.z*5.),floor(q.y*1.9)); if(q.y<2.6){ c=mix(vec3(.12,.09,.07),.25+.6*vec3(h2(id),h2(id+3.),h2(id+7.)),step(.14,s)*step(s,.45+.45*h2(id+1.))); } } }
  else { c=wallc; if(shop){ vec2 id=vec2(floor(q.x*6.),floor(q.y*2.2)); float s=fract(q.y*2.2); if(q.y<2.7) c=mix(vec3(.13,.10,.08),mix(vec3(.75,.45,.25),.2+.7*vec3(h2(id),h2(id+5.),h2(id+9.)),.6),step(.12,s)*step(s,.40+.5*h2(id+2.))*step(.08,fract(q.x*6.))); }
    else { vec2 f=abs(q.xy-vec2(W*(.25+.5*r4),1.25)); c=mix(c,vec3(r2*.5+.1,.22,r3*.4+.1),step(f.x,.42)*step(f.y,.32)); c*=1.-.6*step(q.y,.7+.5*step(.5,h1(floor(q.x*1.6)+rnd*9.)))*.8; } }
  // furniture / people-height silhouettes standing in the room
  float tm=(shop?1.9:1.5)/d.z; vec3 m=o+d*tm; if(tm<t){ float id=floor(m.x*(shop?1.1:1.4)); float hh=shop?(.75+.5*h1(id+rnd*17.)):(.35+.55*h1(id+rnd*13.)-(resi?0.:.1)); if(m.y<hh&&h1(id*3.+rnd*5.)>.35&&m.x>x0&&m.x<x1){ c=mix(vec3(.09,.07,.06),vec3(.4,.3,.22)*h1(id+4.),.6); q=m; L=1.; } }
  vec3 warm=mix(vec3(1.,.72,.42),vec3(.86,.93,1.),step(.62,r4)*(resi?.35:1.)); if(shop) warm=vec3(1.,.80,.56);
  float fall=1./(1.+q.z*.16); float day=uDay*.55*exp(-q.z*.55);
  vec3 inside=c*(warm*lit*L*mix(.85,1.15,uNight)*(shop?.95:.72)*fall+vec3(.80,.90,1.)*day);
  // blinds and curtains hang just behind the pane
  if(!shop){ float drop=r2>.45?(r3*r3*.95):0.; float yy=vU.y/H; if(yy>1.-drop){ float sl=resi?1.:(.62+.38*smoothstep(.0,.5,fract(vU.y*17.))); vec3 b=mix(vec3(.80,.76,.67),vec3(.55,.52,.48),r4)*sl; inside=b*(uDay*.40+warm*lit*.42*(.5+uNight*.5)); }
    else if(resi&&r3>.45){ float cu=min(vU.x,W-vU.x)/W; float w=.10+.20*r1; if(cu<w){ float fo=.72+.28*sin(vU.x*46.); vec3 b=mix(vec3(.72,.66,.58),vec3(.48,.30,.28),step(.7,r4))*fo; inside=b*(uDay*.36+warm*lit*.40); } } }
  else { float po=step(.80,h1(floor(vU.x/.9)+rnd*31.)); vec2 pq=vec2(fract(vU.x/.9),(vU.y-1.1)/.85); if(po>.5&&pq.x>.2&&pq.x<.8&&pq.y>0.&&pq.y<1.) inside=mix(vec3(.85,.80,.70),vec3(h1(rnd+2.),.35,.3),step(.4,pq.y))*(uDay*.35+.30*lit); }
  // each sheet of glass sits slightly differently, so reflections break up like real windows
  vec2 id=vec2(rnd*61.,floor(vU.x/max(W*.334,.1))); vec3 n2=normalize(N+Tn*(h2(id)-.5)*.034+vec3(0.,1.,0.)*(h2(id+7.)-.5)*.026+(texture2D(uGrime,vU*.21+rnd).rgb-.5)*.012);
  vec3 R=reflect(V,n2); float nv=max(-dot(V,N),0.); float F=(shop?.05:.13)+(shop?.80:.87)*pow(1.-nv,5.); vec3 env=textureLod(uCube,vec3(-R.x,R.y,R.z),1.2).rgb*uCubeI;
  float dirt=texture2D(uGrime,vec2(vU.x*.3+rnd,vU.y*.22)).r; vec3 col=inside*(.86-.18*dirt)*(1.-F)+env*F*vec3(.94,1.,.99); col+=vec3(.5,.47,.42)*dirt*dirt*.045*uDay;
  col=mix(col,vec3(0.),vec3(isnan(col))); gl_FragColor=vec4(clamp(col,0.,40.),1.);
#include <fog_fragment>
}` })
}
// ------------------------------------------------------------------ scene
const ARCH = {"bus": [[1.9200000000000004, 0.48, 0.58], [-2.75, 0.48, 0.58]], "dd": [[2.1700000000000004, 0.48, 0.58], [-3.0, 0.48, 0.58]], "cng": [[-0.78, 0.21, 0.275]], "easy": [[-0.86, 0.23, 0.29]], "truck": [[2.62, 0.48, 0.58]], "leguna": [[1.45, 0.29, 0.36], [-1.28, 0.29, 0.36]]}
// door cut lines: front edge, middle pillar, rear edge, sill and belt heights, wheels (all in metres from the car's centre)
const DOOR = { sedan: { a: 1.0, da: 0.1, b: -0.3, c: -1.2, y0: 0.41, y1: 0.985, ax: -1.38, r: 0.335 }, suv: { a: 0.93, da: 0.12, b: -0.3, c: -1.62, y0: 0.47, y1: 1.06, ax: -1.4, r: 0.37 }, micro: { a: 1.05, da: 0.34, b: 0.605, c: -0.69, y0: 0.43, y1: 1.075, ax: -3, r: 0.1 } }
const PM = {}
function paintMat(k, mesh) {
  const id = k === 'ride' ? 'ride' : mesh; if (PM[id]) return PM[id]; if (k === 'ride') return (PM[id] = std({ color: '#fff', roughness: 0.9 }, { amb: 1 }))
  const D = DOOR[mesh]; if (D) { const f = (v) => v.toFixed(4)
    return (PM[id] = dress(new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.38, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 }), { car: 1, mesh, head: `{ vec2 k=vCar.xy; float sd=step(.55,abs(normalize(vWN0).z)); float w=max(.0042,fwidth(k.x)*.7), v=max(.0042,fwidth(k.y)*.7);
      float xa=${f(D.a)}+${f(D.da)}*smoothstep(.60,.95,k.y), rr=${f(D.r + 0.155)}, h=k.y-${f(D.r)}, xc=max(${f(D.c)}, ${f(D.ax)}+sqrt(max(rr*rr-h*h,0.)));
      float in_y=step(${f(D.y0)},k.y)*step(k.y,${f(D.y1)}); float g=max(max(1.-smoothstep(w*.5,w*1.6,abs(k.x-xa)),1.-smoothstep(w*.5,w*1.6,abs(k.x-(${f(D.b)})))),1.-smoothstep(w*.5,w*1.6,abs(k.x-xc)))*in_y;
      g=max(g,(1.-smoothstep(v*.5,v*1.6,abs(k.y-${f(D.y0)})))*step(xc,k.x)*step(k.x,xa)); diffuseColor.rgb*=1.-.80*g*sd; diffuseColor.rgb*=mix(vec3(.70,.67,.63),vec3(1.),smoothstep(.20,.52,k.y+.10*texture2D(uGrime,k*.6).g)); }` })) }
  return (PM[id] = dress(new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.46, metalness: 0.0, clearcoat: 0.5, clearcoatRoughness: 0.22 }), { car: 2, mesh, arch: ARCH[mesh] ?? [], head: `{ vec3 d1=texture2D(uGrime,vCar.xy*vec2(.21,.33)+.1).rgb; diffuseColor.rgb*=mix(vec3(1.),vec3(.70,.64,.56),smoothstep(1.0,.25,vCar.y+d1.g*.4)*.7); diffuseColor.rgb*=.88+.20*d1.b; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.22,.14,.09),smoothstep(.84,.92,texture2D(uGrime,vCar.xy*.9).b)*.4*smoothstep(1.2,.4,vCar.y)); }` }))
}
const lampPos = []; let live
function prepGeo(geo, mw) { // integer-packed attributes back to plain floats
  const plain = (k) => { const a = geo.getAttribute(k); if (!a) return; const n = a.itemSize, f = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) f[i * n + j] = a.getComponent(i, j); geo.setAttribute(k, new THREE.BufferAttribute(f, n)) }
  ;['position', 'normal', 'uv', 'uv1'].forEach(plain); geo.applyMatrix4(mw); geo.setAttribute('aux', geo.getAttribute('uv1') ?? new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 2).fill(1), 2)); geo.deleteAttribute('uv1')
}
// alpha 8 marks pixels that must keep their exact colour (see the final pass)
const exact = (m, from, to) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace(from, to) }; return m }
const screenMat = exact(createLedMaterial(o.presenter.uniforms), 'gl_FragColor = vec4(col, 1.0);', 'gl_FragColor = vec4(col, 8.0);'), sp = new CornerPath(5.645, 9)
const screen = new THREE.Mesh(ribbonGeometry(sp, 0, sp.length, 14, 22, { arcSegments: 72 }), screenMat)
const tp = new TimerPainter(), tTex = new THREE.CanvasTexture(tp.canvas); tTex.colorSpace = THREE.SRGBColorSpace; tTex.anisotropy = 8
const tPath = new CornerPath(5.76, 9), timerMesh = new THREE.Mesh(ribbonGeometry(tPath, tPath.mid - 6.4, tPath.mid + 6.4, 11.0, 12.99, { arcSegments: 72 }), exact(new THREE.MeshBasicMaterial({ map: tTex, fog: false, toneMapped: false }), '#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.a = 8.0;')); scene.add(screen, timerMesh)
let traffic, crowd, moveVehicles
const sfx = createSound(HI)
async function boot() {
  const place = await (await fetch(A + 'place.json')).json(); if (dead) return
  for (const [x, z, dx, dz] of place.lamps) if (Math.abs(x) < 50 && Math.abs(z) < 50) lampPos.push(new THREE.Vector3(x + dx * 2.35, 7.9, z + dz * 2.35))
  U.uLamps.value = lampPos; materials()
  const gl = new GLTFLoader(mgr); gl.setMeshoptDecoder(MeshoptDecoder); const model = async (n) => (await gl.parseAsync(await unzip(A + n + '.bin'), '')).scene
  const g = await model('corner'); if (dead) return
  const palmParts = [], treeParts = [];
  const addWorld = (g) => { const list = []; g.updateMatrixWorld(true); g.traverse((o) => o.isMesh && list.push(o))
  const prep = prepGeo
  for (const o of list) {
    const geo = o.geometry.clone(); let root = o; while (root.parent && root.parent !== g) root = root.parent; const nm = root.name
    prep(geo, o.matrixWorld)
    let mn = o.material.name.replace(/\.\d+$/, ''); if (mn === 'glass') { const u = geo.getAttribute('uv'), x = geo.getAttribute('aux'); for (let i = 0; i < u.count; i++) { u.setY(i, 1 - u.getY(i)); x.setY(i, 1 - x.getY(i)) } }
    if (nm.startsWith('p_')) { palmParts.push([geo, mn]); continue }
    if (nm.startsWith('t_')) { if (mn === 'leaves') { const P = geo.getAttribute('position'), N = geo.getAttribute('normal'), A2 = geo.getAttribute('aux'), v = new THREE.Vector3(); for (let i = 0; i < P.count; i++) { v.set(P.getX(i), P.getY(i) - 4.6, P.getZ(i)); A2.setX(i, Math.min(1, 0.25 + v.length() * 0.26 + Math.max(0, v.y) * 0.1)); v.y += 0.8; v.normalize(); N.setXYZ(i, v.x, v.y, v.z) } } treeParts.push([geo, mn]); continue }
    if (mn === 'screen') continue // replaced by the live LED screen
    const m = new THREE.Mesh(geo, T[mn] ?? T.dark); m.name = mn; const flat = ['asphalt', 'sidewalk', 'patch', 'whitep', 'yellowp', 'manhole', 'glass', 'signs', 'neon', 'screen', 'lampglow'].includes(mn)
    m.castShadow = !flat; m.receiveShadow = true; if (['whitep', 'yellowp', 'patch', 'manhole'].includes(mn)) { m.material.polygonOffset = true; m.material.polygonOffsetFactor = -2; m.material.polygonOffsetUnits = -4 }
    scene.add(m)
  }
  }
  addWorld(g)
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0)
  for (const [geo, mn] of palmParts) { const im = new THREE.InstancedMesh(geo, T[mn], place.palms.length); place.palms.forEach(([x, y, z, r, s], i) => im.setMatrixAt(i, mt.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(Y, r), new THREE.Vector3(s, s, s)))); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; scene.add(im) }
  for (const [geo, mn] of treeParts) { const im = new THREE.InstancedMesh(geo, T[mn], place.trees.length); place.trees.forEach(([x, y, z, r, s], i) => im.setMatrixAt(i, mt.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(Y, r), new THREE.Vector3(s, s, s)))); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; if (mn === 'leaves') im.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: T.leaves.map, alphaTest: 0.42, side: THREE.DoubleSide }); scene.add(im) }
  const stage2 = async () => {
  const [vs, wheels, people, far] = await Promise.all([model('veh'), fetch(A + 'wheels.json').then((r) => r.json()), loadPeople(A, dress, U, HI, unzip), model('far')]); if (dead) return; addWorld(far); const vg = { scene: vs }; const parts = {}, wp = {}; vg.scene.updateMatrixWorld(true)
  const vl = []; vg.scene.traverse((o) => o.isMesh && vl.push(o)); for (const o of vl) { let r = o; while (r.parent && r.parent !== vg.scene) r = r.parent; o.geometry = o.geometry.clone(); prepGeo(o.geometry, o.matrixWorld); const mn = o.material.name.replace(/\.\d+$/, ''), n = r.name.split('__')[0]; if (n.startsWith('wh_')) (wp[n.slice(3)] ??= []).push([o.geometry, mn]); else (parts[n.replace(/^v_/, '')] ??= []).push([o.geometry, mn]) }
  traffic = new Traffic(!HI || o.reducedMotion); const grp = new THREE.Group(); scene.add(grp); moveVehicles = buildVehicles(parts, wp, wheels, traffic, T, paintMat, grp, HI); crowd = new Crowd(people, traffic, HI ? 26 : 18, grp); live = grp
  for (let i = 0; i < 260; i++) { traffic.step(0.05); crowd.step(0.05, traffic.t) } moveVehicles(0); envKey = ''; applyLook(getDayLook())
  }
  return stage2
}
// ------------------------------------------------------------------ light set-up per time of day
const cubeRT = new THREE.WebGLCubeRenderTarget(HI ? 512 : 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); const cubeCam = new THREE.CubeCamera(0.5, 800, cubeRT); cubeCam.position.set(17, 11, 17); scene.add(cubeCam)
const pm = new THREE.PMREMGenerator(renderer); let envA, envB, comp, bloom, grade
const clamp01 = (x) => Math.min(1, Math.max(0, x)), sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t) }, C1 = new THREE.Color(), C2 = new THREE.Color()
const SKYL = { golden: [1.25, 1.35, 1.75], noon: [2.3, 2.6, 3.0], night: [0.1, 0.11, 0.17] }, GNDL = { golden: [0.85, 0.66, 0.48], noon: [1.3, 1.2, 1.05], night: [0.09, 0.07, 0.05] }, AZ0 = Math.atan2(0.3, 0.95)
let look = null, envKey = '', baseExp = 1
function applyLook(l) {
  look = l; if (dead || !bloom) return; const e = l.elevation, wn = sm(3, -7, e), wd = sm(9, 30, e), wg = Math.max(0, 1 - wn - wd), T3 = [TIMES.golden, TIMES.noon, TIMES.night], W = [wg, wd, wn], mix = (f) => T3.reduce((a, t, i) => a + f(t) * W[i], 0), col = (f, c) => { c.setRGB(0, 0, 0); T3.forEach((t, i) => { C1.set(f(t)); c.r += C1.r * W[i]; c.g += C1.g * W[i]; c.b += C1.b * W[i] }); return c }
  const heavy = clamp01((l.cover - 0.3) / 0.7), day = 1 - wn, storm = Math.min(0.5, 0.2 * heavy + 0.3 * l.rain + 0.3 * l.fogAmount) * day
  U.uNight.value = Math.max(mix((t) => t.night), storm); U.uLit.value = Math.min(0.62, mix((t) => t.lit) + storm * 0.6); U.uDay.value = (wg * 0.7 + wd * 1.1 + wn * 0.03) * (1 - 0.35 * heavy); U.uWet.value = l.wet
  col((t) => t.sun, sun.color); sun.intensity = mix((t) => t.sunI) * (1 - 0.88 * heavy) * (1 - 0.35 * l.fogAmount); const d = new THREE.Vector3(...l.keyDir).normalize(); if (d.y < 0.07) d.setY(0.07).normalize(); sun.position.copy(sun.target.position).addScaledVector(d, 160)
  const grey = Math.min(1, heavy * 0.9 + l.fogAmount * 0.5); col((t) => t.fog[0], scene.fog.color); C2.setRGB(0.52, 0.56, 0.61).multiplyScalar(0.06 + 0.94 * day); scene.fog.color.lerp(C2, Math.min(0.85, l.rain * 0.55 + l.fogAmount * 0.8 + heavy * 0.35)); scene.fog.density = mix((t) => t.fog[1]) * (1 + 1.1 * l.rain + 5 * l.fogAmount + 0.5 * heavy)
  skyU.w.value.set(wg, wd, wn); skyU.k.value.set(1, 1, 0.17); skyU.grey.value = grey; skyU.haze.value.copy(scene.fog.color); skyU.rot.value = wn > 0.95 ? 0 : -(Math.atan2(d.z, d.x) - AZ0) / (2 * Math.PI)
  for (const [u, S] of [[U.uSkyL.value, SKYL], [U.uGndL.value, GNDL]]) { u.setRGB(...[0, 1, 2].map((i) => (S.golden[i] * wg + S.noon[i] * wd + S.night[i] * wn))); const y = (u.r + u.g + u.b) / 3; u.lerp(C1.setRGB(y * 0.96, y, y * 1.05), grey * 0.8).multiplyScalar(1 - 0.12 * heavy) }
  scene.environmentIntensity = mix((t) => t.env) * (1 + 0.3 * heavy * day); baseExp = mix((t) => t.exp) * 1.1 * (1 + 0.1 * heavy * day); renderer.toneMappingExposure = baseExp; bloom.strength = mix((t) => t.bloom); const lamps = U.uNight.value; T.headr.emissiveIntensity = T.head.emissiveIntensity = 4 * lamps ** 0.7 * (lamps > 0.1 ? 1 : 0); T.tail.emissiveIntensity = 0.02 + 2.2 * lamps
  rain.set(l); renderer.shadowMap.needsUpdate = true
  // reflections are re-captured only when the light has really changed
  const key = [Math.round(e / 1.5), Math.round(Math.atan2(d.z, d.x) * 12), Math.round(grey * 8), Math.round(l.wet * 3), live ? 1 : 0].join(); if (key === envKey) return; envKey = key
  const s2 = new THREE.Scene(); s2.add(sky); const oa = envA, ob = envB; envA = pm.fromScene(s2, 0, 0.1, 1000); scene.add(sky); scene.environment = envA.texture
  T.glass.visible = false; const hide = [live, rain.mesh, screen, timerMesh].filter(Boolean), vis = hide.map((h) => h.visible); hide.forEach((h) => (h.visible = false)); renderer.toneMapping = THREE.NoToneMapping; cubeCam.update(renderer, scene); renderer.toneMapping = THREE.AgXToneMapping; hide.forEach((h, i) => (h.visible = vis[i])); T.glass.visible = true; U.uCube.value = cubeRT.texture; envB = pm.fromCubemap(cubeRT.texture)
  scene.traverse((m) => { if (m.isMesh && (m.material.clearcoat || [T.carglass, T.vglass, T.helmet, T.chrome, T.rim].includes(m.material))) { m.material.envMap = envB.texture; m.material.envMapIntensity = 1.2 } }); oa?.dispose(); ob?.dispose()
}
const VIEWS = { ride: { ride: 1 }, site: { p: null }, street: { p: [24.1, 2.1, 29.6], t: [7.5, 4.9, 8], f: 56 }, car: { p: [1.2, 1.9, 24.6], t: [-9, 1.5, 12.5], f: 52 }, roof: { p: [40, 30, 38], t: [2, 14, 4], f: 46 }, shop: { p: [-7.0, 1.8, 6.6], t: [-14, 1.6, 7.6], f: 58 } }
let fly = null
let ride = null, view = 'site'
// always board a rickshaw that is heading for the junction
const pickRide = () => traffic.v.filter((v) => v.kind === 'rick').map((v) => { const to = (16 - v.u) * v.d; return [v, to > 2 ? to : 400 - to] }).sort((a, b) => a[1] - b[1])[0][0]
function setView(k, now) {
  ride = null; controls.enabled = true; if (k === 'ride') { if (!traffic) return; view = k; ride = pickRide(); controls.enabled = false; fly = null; camera.fov = W_() < H_() ? 76 : 60; camera.updateProjectionMatrix(); return }
  view = k; const v = VIEWS[k], a = W_() / H_(); let p, t, f
  if (k === 'site') { const ph = a < 1 ? 97 : 99.5, ds = a < 1 ? 47 : a < 1.4 ? 54 : 51, az = 43 * D; t = new THREE.Vector3(2.35, 17.04, 2.35); p = t.clone().add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(ds, ph * D, az))); f = a < 1 ? 62 : a < 1.4 ? 48 : 42 } else { p = new THREE.Vector3(...v.p); t = new THREE.Vector3(...v.t); f = a < 1 ? v.f + 16 : v.f }
  if (now || o.reducedMotion) { camera.position.copy(p); controls.target.copy(t); camera.fov = f; camera.updateProjectionMatrix(); controls.update(); fly = null } else fly = { a: camera.position.clone(), b: p, c: controls.target.clone(), d: t, f0: camera.fov, f1: f, s: performance.now(), ms: 1600 }
}
function post() {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: HI ? 4 : 2 }); comp = new EffectComposer(renderer, rt); comp.addPass(new RenderPass(scene, camera)); bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.65, 1.0); Object.assign(bloom.blendMaterial ?? bloom.materialCopy, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }) // glow adds light but leaves the alpha marks alone
  comp.addPass(bloom)
  grade = new ShaderPass(new THREE.RawShaderMaterial({ uniforms: { tDiffuse: { value: null }, toneMappingExposure: { value: 1 }, t: { value: 0 }, r: { value: new THREE.Vector2(1, 1) } }, vertexShader: 'precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; uniform sampler2D tDiffuse; uniform float t; uniform vec2 r; varying vec2 v;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+t)*43758.5453); }
    void main(){ vec2 e=1./r; vec4 x=texture2D(tDiffuse,v); float keep=smoothstep(4.,7.,x.a); vec3 s=x.rgb; vec3 b=(min(texture2D(tDiffuse,v+vec2(e.x,0.)).rgb,8.)+min(texture2D(tDiffuse,v-vec2(e.x,0.)).rgb,8.)+min(texture2D(tDiffuse,v+vec2(0.,e.y)).rgb,8.)+min(texture2D(tDiffuse,v-vec2(0.,e.y)).rgb,8.))*.25; s=max(s+clamp((s-b)*.45,-.12*s-.004,.12*s+.004),0.);
      vec3 c=sRGBTransferOETF(vec4(AgXToneMapping(s),1.)).rgb; float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.22); c=clamp(c,0.,1.); c=mix(c,c*c*(3.-2.*c),.55); c+=mix(vec3(-.006,.0,.014),vec3(.012,.003,-.010),smoothstep(.1,.8,l)); c+=(h(v*r)-.5)*.018;
      gl_FragColor=vec4(mix(c,sRGBTransferOETF(vec4(clamp(x.rgb,0.,1.),1.)).rgb,keep),1.); }` })); comp.addPass(grade)
}
function size() { const w = W_(), h = H_(); renderer.setSize(w, h); comp.setPixelRatio(renderer.getPixelRatio()); comp.setSize(w, h); grade.uniforms.r.value.set(w, h).multiplyScalar(renderer.getPixelRatio()); camera.aspect = w / h; camera.updateProjectionMatrix() }
const dirV = new THREE.Vector3(), LENS = ['G', 'Y', 'R']; let crow = 5, call = 4
function simulate(dt, now) {
  if (!traffic || !live) return
  for (const [k, v] of traffic.step(dt)) { if (k === 'horn') sfx.horn(v); else if (k === 'air') sfx.play('X_air', v.x, 0.5, v.z, 0.7); else if (k === 'call') sfx.play('C_0', v.x + 3, 1.6, v.z - 1.4, 0.9) }
  const cam = camera.position; for (const [k, p] of crowd.step(dt, traffic.t)) { const d = Math.hypot(p.x - cam.x, p.z - cam.z, cam.y); if (k === 'step') { if (d < 26) sfx.play('F_' + ((Math.random() * 4) | 0), p.x, 0.1, p.z, 0.55, 0.9 + Math.random() * 0.25, null, 2.6) } else if (d < 45) { const f = ['salwar', 'hijab', 'borka'].includes(p.n); sfx.play('T_' + (f ? 3 + ((Math.random() * 2) | 0) : [0, 1, 2, 5][(Math.random() * 4) | 0]), p.x, 1.5, p.z, 0.5, 0.95 + Math.random() * 0.1, p, 3) } }
  call -= dt; if (call < 0) { call = 9 + Math.random() * 12; const c = [['C_1', -12.6, 9], ['C_3', -27, 8], ['C_3', 31.2, 8.6], ['C_2', 8, 25]][(Math.random() * 4) | 0]; sfx.play(c[0], c[1], 1.6, c[2], 0.75, 1, null, 4.5) } crow -= dt; if (crow < 0 && U.uNight.value < 0.8) { crow = 6 + Math.random() * 14; sfx.play('K_' + ((Math.random() * 2) | 0), -30 + Math.random() * 60, 22, -20 + Math.random() * 50, 0.6, 0.92 + Math.random() * 0.16, null, 12) }
  moveVehicles(now / 1000); for (const [r, x] of [['A', 'a'], ['B', 'b']]) { const g = signal(x, traffic.t); for (const l of LENS) T['sig' + l + r].uniforms.d.value = l === g ? 1.8 : 0.10, T['sig' + l + r].uniforms.n.value = l === g ? 3.4 : 0.06 }
  if (ride && (ride.u - 16) * ride.d > 52) ride = pickRide()
  if (ride) { const c = Math.cos(ride.ry), s = -Math.sin(ride.ry); camera.position.lerp(dirV.set(ride.x - c * 0.35, 1.78 + 0.0, ride.z - s * 0.35 + 0.0), 1); camera.position.y += Math.sin(ride.dist * 1.4) * 0.012; controls.target.set(ride.x + c * 9, 1.45, ride.z + s * 9); camera.lookAt(controls.target) }
  camera.getWorldDirection(dirV); sfx.frame(cam, dirV, traffic.v, dt, look?.rain ?? 0, 0.30 / (1 + Math.max(0, cam.y - 2) * 0.09))
}
let slow = -6, last = performance.now(), frames = 0, fpsT = last, running = false, flashAt = 6, flash = 0, crawl = 0, nextRatio = 0
function frame(now) {
  const gap = Math.max(0, now - last) / 1000, dt = Math.min(0.05, gap), real = Math.min(0.25, gap); last = now // the first frame's timestamp can lie before `last`
  o.presenter.tick(Math.min(real, 0.1))
  const tm = o.timer.current; if (tp.update(tm?.updatedAt ?? null, serverNow(), { connected: tm?.connected ?? false })) tTex.needsUpdate = true
  simulate(dt, now)
  if (fly) { const k = Math.min(1, (now - fly.s) / fly.ms), e = k * k * (3 - 2 * k); camera.position.lerpVectors(fly.a, fly.b, e); controls.target.lerpVectors(fly.c, fly.d, e); camera.fov = fly.f0 + (fly.f1 - fly.f0) * e; camera.updateProjectionMatrix(); if (k >= 1) fly = null }
  if (!ride) controls.update(); if (camera.position.y < 0.6) camera.position.y = 0.6
  if (look?.lightning) { flashAt -= dt; if (flashAt < 0) { flashAt = 5 + Math.random() * 13; flash = 1; const far = Math.random(); setTimeout(() => !dead && sfx.play('X_thunder' + ((Math.random() * 2) | 0), camera.position.x + 60, 60, camera.position.z - 60, 1.5 - far * 0.6, 0.85 + Math.random() * 0.3, null, 60), 300 + far * 2200) } } flash = Math.max(0, flash - dt * 3.2); const fl = flash * (Math.sin(now * 0.05) > -0.3 ? 1 : 0.25); skyU.flash.value = fl * 0.7; renderer.toneMappingExposure = baseExp * (1 + fl * 1.1)
  if (nextRatio) { renderer.setPixelRatio(nextRatio); nextRatio = 0; size() } // resizing clears the canvas: always redraw in the same frame
  rain.step(dt, camera.position); renderer.shadowMap.needsUpdate = HI || renderer.shadowMap.needsUpdate; grade.uniforms.toneMappingExposure.value = renderer.toneMappingExposure; grade.uniforms.t.value = (now % 1000) / 1000; comp.render()
  frames++; if (now - fpsT > 1000) { const f = (frames * 1000) / (now - fpsT); frames = 0; fpsT = now; if (now - fpsT > 3000 || document.hidden) return; slow = f < 27 ? slow + 1 : Math.min(slow, 0); const pr = renderer.getPixelRatio(); if (slow > 3) { if (pr > 0.86) { slow = -3; nextRatio = Math.max(0.85, pr * 0.82) } else if (f < 13 && live && ++crawl > 6) { crawl = -1e9; o.onTooSlow?.() } } }
}
const run = (on) => { if (dead || on === running) return; running = on; last = fpsT = performance.now(); frames = 0; renderer.setAnimationLoop(on ? frame : null) }
// a tap on the LED screen (not a drag) opens the advertiser's link
const ray = new THREE.Raycaster(), hitScreen = (ev) => { const b = renderer.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((ev.clientX - b.left) / b.width) * 2 - 1, 1 - ((ev.clientY - b.top) / b.height) * 2), camera); return ray.intersectObject(screen, false).length > 0 }
let down = null; const cv = renderer.domElement
cv.addEventListener('pointerdown', (ev) => { down = [ev.clientX, ev.clientY]; fly = null; o.onInteract?.() }); cv.addEventListener('pointerup', (ev) => { if (down && Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) < 6 && hitScreen(ev)) o.onScreenClick?.(); down = null }); cv.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' && !ev.buttons) cv.style.cursor = hitScreen(ev) ? 'pointer' : '' }); cv.addEventListener('wheel', () => o.onInteract?.(), { passive: true })
cv.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); if (!dead) o.onError?.(new Error('WebGL context lost')) })
const ro = new ResizeObserver(() => { if (!comp || dead || !host.clientWidth || !host.clientHeight) return; size(); if (view !== 'ride' && !fly) { const d = camera.position.clone().sub(controls.target); setView(view, true); if (d.length() > 1 && moved) camera.position.copy(controls.target).add(d) } if (grade) comp.render() }); let moved = false; controls.addEventListener('start', () => { moved = true })
const poke = () => sfx.poke(), vis = () => sfx.hidden(document.hidden || !running); for (const e of ['pointerup', 'touchend', 'keydown']) addEventListener(e, poke, { passive: true }); document.addEventListener('visibilitychange', vis)
const rain = createRain(HI ? 9000 : 4500); scene.add(rain.mesh); let unsub = null
boot().then(async (stage2) => { if (dead) return; await done; if (dead) return; renderer.shadowMap.autoUpdate = false; post(); size(); unsub = subscribeDayLook(applyLook); setView('site', true)
  if (!o.reducedMotion) { const p = camera.position.clone(), t = controls.target.clone(); camera.position.set(p.x + 12, p.y + 20, p.z + 26); fly = { a: camera.position.clone(), b: p, c: t.clone(), d: t, f0: camera.fov, f1: camera.fov, s: performance.now() + 300, ms: 3200 } }
  applyLook(getDayLook()); ro.observe(host); api.loaded = true; if (!paused) run(true); o.onReady?.(); await stage2(); if (!dead) { api.full = true; o.onFull?.() } }).catch((e) => { if (!dead) { console.error(e); if (!api.loaded) o.onError?.(e) } })
let paused = false
const api = { sfx, loaded: false, full: false, setPaused(p) { paused = p; if (api.loaded) run(!p); sfx.hidden(p || document.hidden) }, setView(k) { moved = false; setView(k) }, get view() { return view },
  dispose() { dead = true; renderer.setAnimationLoop(null); sfx.stop(); unsub?.(); ro.disconnect(); for (const e of ['pointerup', 'touchend', 'keydown']) removeEventListener(e, poke); document.removeEventListener('visibilitychange', vis); controls.dispose(); scene.traverse((m) => { if (m.isMesh || m.isLineSegments) m.geometry.dispose() }); envA?.dispose(); envB?.dispose(); cubeRT.dispose(); comp?.dispose(); renderer.dispose(); renderer.forceContextLoss(); cv.remove() },
  debug: { get comp() { return comp }, scene, camera, controls, renderer, step: simulate, get traffic() { return traffic }, frame, setView, applyLook } }
return api
}
