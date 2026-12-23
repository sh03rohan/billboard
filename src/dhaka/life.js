import * as THREE from 'three'
// ------------------------------------------------------------------ signals (left-hand traffic, as in Bangladesh)
export const CYCLE = 44
export const signal = (ax, t) => { const p = ((t % CYCLE) + CYCLE + (ax === 'a' ? 0 : CYCLE / 2)) % CYCLE; return p < 17 ? 'G' : p < 19.5 ? 'Y' : 'R' }
export const walkOK = (ax, t) => { const p = ((t % CYCLE) + CYCLE + (ax === 'a' ? 0 : CYCLE / 2)) % CYCLE; return p > 21.5 && p < 34 } // time left to finish crossing road `ax`
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646 })()
const R = (a, b) => a + (b - a) * rnd(), pick = (a) => a[Math.floor(rnd() * a.length)]
export const SPEC = { // length, width, top speed m/s, acceleration, mesh
  bus: [9.9, 2.5, 7.5, 1.0], dd: [10.3, 2.6, 6.8, 0.8], truck: [7.4, 2.4, 6.6, 0.8], leguna: [4.6, 1.7, 7.8, 1.3], cng: [2.8, 1.35, 8, 1.6], bike: [2.1, 0.8, 9.5, 2.4], sedan: [4.9, 1.95, 9, 1.7], suv: [4.8, 2, 9, 1.6], micro: [4.7, 1.9, 8.4, 1.4], easy: [2.9, 1.2, 5.4, 1.0], rick: [2.6, 1.2, 3.5, 0.7],
}
const PAINT = { bus: ['#1f6fa8', '#8e1f2c', '#1d7048', '#c9621b'], dd: ['#b3141b'], truck: ['#d29a14', '#1b58a6'], leguna: ['#156b46', '#a3263a'], cng: ['#0a6a34', '#0b7038', '#08612f'], bike: ['#b0151b', '#121417', '#173f94', '#121417'], sedan: ['#dfe2e2', '#9fa5ab', '#0f1114', '#560c16', '#13264c', '#b6a98e'], suv: ['#e6e8e7', '#101215', '#5d646b', '#3a1016'], micro: ['#e9ebea', '#aeb4b9'], easy: ['#1557ad', '#b01f2a', '#13804f'], rick: ['#b01a2c', '#1757ad', '#127a45', '#5f2590'] }
const LANE = [ // road, fixed coordinate, direction, vehicles front to back; kerb lanes carry the slow traffic
  ['a', 10.7, 1, ['rick', 'cng', 'bus', 'rick', 'easy']], ['a', 13.9, 1, ['sedan', 'bike', 'dd', 'cng']], ['a', 21.3, -1, ['cng', 'rick', 'leguna', 'rick']], ['a', 18.1, -1, ['suv', 'bike', 'truck', 'sedan']],
  ['b', 21.3, 1, ['rick', 'easy', 'cng', 'rick']], ['b', 18.1, 1, ['micro', 'bus', 'bike', 'sedan']], ['b', 10.7, -1, ['cng', 'rick', 'cng']], ['b', 13.9, -1, ['sedan', 'leguna', 'bike', 'suv']],
]
const LO = -92, HI_ = 74, SPAN = HI_ - LO
export class Traffic {
  constructor(half) {
    this.v = []; this.t = 6; this.ev = []; let rk = 0; const n = {}
    LANE.forEach(([ax, c, d, list], li) => { const L = half ? list.slice(0, 3) : list; let u = d > 0 ? -2 : 34; L.forEach((kind, i) => { const [len, w, vm, ac] = SPEC[kind]; u -= d * (i ? len / 2 + R(2.5, i > 1 ? 22 : 7) : len / 2 + R(0, 3)); this.v.push({ kind, mesh: kind === 'rick' ? 'rick' + (rk++ % 4) : kind, ax, c, d, li, u, len, w, vmax: vm * R(0.88, 1.08), ac, s: 0, a: 0, dist: R(0, 9), wait: 0, cool: R(1, 9), bias: R(-0.3, 0.3), ph: R(0, 6), pitch: R(0.94, 1.07), col: PAINT[kind][(n[kind] = (n[kind] ?? -1) + 1) % PAINT[kind].length], flash: 0, stop: 0, stopped: false, x: 0, z: 0, ry: 0 }); u -= d * len / 2 }) })
    this.lanes = LANE.map((_, i) => this.v.filter((v) => v.li === i)); this.place()
  }
  place() { for (const v of this.v) { const wob = v.bias + Math.sin(v.dist * (v.kind === 'rick' ? 0.42 : 0.16) + v.ph) * (v.kind === 'rick' || v.kind === 'bike' ? 0.28 : 0.1), k = v.c + wob; if (v.ax === 'a') { v.x = v.u; v.z = k; v.ry = v.d > 0 ? 0 : Math.PI } else { v.x = k; v.z = v.u; v.ry = v.d > 0 ? -Math.PI / 2 : Math.PI / 2 } } }
  step(dt) {
    this.t += dt; this.ev.length = 0; const t = this.t
    for (const L of this.lanes) for (const v of L) {
      const sig = signal(v.ax, t); let gap = 1e3, ls = v.vmax, lead = null
      for (const o of L) if (o !== v) { let g = (o.u - v.u) * v.d; if (g < 0) g += SPAN; g -= (o.len + v.len) / 2; if (g < gap) { gap = g; ls = o.s; lead = o } }
      const line = v.d > 0 ? 3.2 : 28.8, ds = (line - v.u) * v.d - v.len / 2; let atLine = false
      if (sig !== 'G' && ds > -0.8 && ds < 60 && !(sig === 'Y' && ds < v.s * 1.1)) if (ds < gap) { gap = Math.max(0.01, ds); ls = 0; atLine = true }
      // box junction: do not enter unless there is room on the far side
      if (sig === 'G' && ds > -0.5 && ds < 5 && lead) { const far = v.d > 0 ? 29.4 : 2.6; if ((lead.u - far) * v.d > -2 && (lead.u - lead.d * lead.len / 2 - far) * v.d < v.len + 1.2 && lead.s < 1.2 && ds < gap) { gap = Math.max(0.01, ds); ls = 0 } }
      if (v.kind === 'bus' && v.ax === 'a' && v.d > 0) { const bs = -20 - v.u - v.len / 2; if (!v.stopped && bs > -0.4 && bs < gap) { gap = Math.max(0.02, bs); ls = 0; if (bs < 1.6 && v.s < 0.15) { if (!v.stop) this.ev.push(['air', v], ['call', v]); v.stop += dt; if (v.stop > 6) { v.stopped = true; v.stop = 0 } } } if (v.u < -60) v.stopped = false }
      const s0 = v.kind === 'rick' || v.kind === 'bike' || v.kind === 'cng' ? 0.9 : 1.5, want = s0 + Math.max(0, v.s * 1.05 + v.s * (v.s - ls) / (2 * Math.sqrt(v.ac * 2.6))), a = v.ac * (1 - (v.s / v.vmax) ** 4 - (want / Math.max(gap, 0.05)) ** 2)
      v.a = Math.max(-5, Math.min(v.ac, a)); const ns = Math.max(0, v.s + v.a * dt); if (gap < 0.25) v.s = Math.min(ns, ls); else v.s = ns; v.u += v.d * v.s * dt; v.dist += v.s * dt; if ((v.u - HI_) * v.d > 0 && v.d > 0) v.u -= SPAN; if (v.d < 0 && v.u < LO) v.u += SPAN
      // Dhaka manners: horns when held up, when the light turns, and before the junction; bells from rickshaws
      v.cool -= dt; v.flash = Math.max(0, v.flash - dt); const held = v.s < 0.6 && !atLine && lead && gap < 6 && !v.stop; v.wait = held ? v.wait + dt : 0; let honk = false
      if (v.cool < 0) { if (held && sig === 'G' && v.wait > 1.2) honk = Math.random() < dt * 0.9; else if (held) honk = Math.random() < dt * 0.09; else if (v.s > 2 && lead && gap < v.s * 1.5 && ls < v.s * 0.7) honk = Math.random() < dt * 1.3; else if (v.s > 2.5 && ds > 2 && ds < 20) honk = Math.random() < dt * 0.35; else if (v.s > 1) honk = Math.random() < dt * 0.02 }
      if (honk) { v.cool = R(2.5, 8); v.flash = 0.35; this.ev.push(['horn', v]) }
    }
    this.place(); return this.ev
  }
}
// ------------------------------------------------------------------ pedestrians
const NAMES = ['shirt', 'tee', 'polo', 'panjabi', 'lungi', 'salwar', 'hijab', 'borka']
const TOPS = { shirt: ['#8fb0cf', '#e6e2d6', '#5b7f6a', '#b98a8a', '#d6d9de', '#3f5877'], tee: ['#a5302c', '#2f5d8a', '#e0b23a', '#2b2d31', '#4d7a52'], polo: ['#2a5a44', '#7a2230', '#d8d3c4', '#35507c'], panjabi: ['#ece7da', '#dfe6ea', '#8fa9a0', '#c9b48a', '#6e2b34'], lungi: ['#d9d3c3', '#8a9aa6', '#b56a3c', '#e4e0d4'], salwar: ['#b3315c', '#2a7f86', '#d07a2c', '#6a3b8a', '#3a7f45'], hijab: ['#6b4a78', '#2f6b73', '#a5486a', '#8c7a5a'], borka: ['#15161a', '#1d2330', '#2a1f2c'] }
const BOTS = { shirt: ['#23262e', '#3a352e', '#2b3646'], tee: ['#27364f', '#3b4b66', '#1f2126'], polo: ['#2c2b2a', '#454036'], panjabi: ['#e6e1d3', '#d8d8d8'], lungi: ['#2b5f7a', '#6e2a35', '#2f6a48', '#4a3f77'], salwar: ['#e8dfd0', '#2b2b30', '#c9a24a'], hijab: ['#2a2a30', '#d9d0c0'], borka: ['#15161a'] }
const SKINS = ['#7a4f35', '#8f6143', '#6a432c', '#a07050', '#7f543a', '#5a3825']
export async function loadPeople(A, dress, U, hi, unzip) {
  const [J, B] = await Promise.all([fetch(A + 'people.json').then((r) => r.json()), unzip(A + 'people.bin')]); const rows = J._rows, h = new Uint16Array(B, J._m[0], J._m[1]), tx = new Uint16Array(17 * 3 * rows * 4)
  tx.set(h); const tex = new THREE.DataTexture(tx, 51, rows, THREE.RGBAFormat, THREE.HalfFloatType); tex.needsUpdate = true
  const SK = `attribute vec4 bi; attribute vec4 bw; attribute vec4 iClip; uniform sampler2D uBones; mat4 bone(float b,float r){ int x=int(b+.5)*3,y=int(r+.5); vec4 p=texelFetch(uBones,ivec2(x,y),0),q=texelFetch(uBones,ivec2(x+1,y),0),s=texelFetch(uBones,ivec2(x+2,y),0); return mat4(p.x,q.x,s.x,0.,p.y,q.y,s.y,0.,p.z,q.z,s.z,0.,p.w,q.w,s.w,1.); }
  mat4 rowm(float r){ return bone(bi.x,r)*bw.x+bone(bi.y,r)*bw.y+bone(bi.z,r)*bw.z+bone(bi.w,r)*bw.w; } mat4 skinm(){ float f=fract(iClip.z)*iClip.y,a=floor(f); float n=mod(a+1.,iClip.y); return rowm(iClip.x+a)*(1.-(f-a))+rowm(iClip.x+n)*(f-a); }`
  const mat = dress(new THREE.MeshStandardMaterial({ roughness: 0.78 }), { person: 1 }), base = mat.onBeforeCompile; mat.onBeforeCompile = (s, r) => { base(s, r); s.uniforms.uBones = { value: tex }
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SK}\nattribute float part; attribute vec3 iTop,iBot,iSkin; varying vec3 vPC; varying vec3 vRP; varying float vPart;`).replace('#include <beginnormal_vertex>', 'mat4 SM=skinm(); vec3 objectNormal=normalize(mat3(SM)*normal);')
      .replace('#include <begin_vertex>', `vec3 transformed=(SM*vec4(position,1.)).xyz; vRP=position; vPart=part; int k=int(part+.5); vPC=k==0||k==9?iSkin:(k==1||k==10?vec3(.012,.010,.009):(k==2?iTop:(k==3?iBot:(k==4?vec3(.022,.018,.016):(k==5?vec3(.62,.58,.54):(k==6?vec3(.02,.012,.008):(k==7?iSkin*vec3(.92,.62,.60):mix(iBot,iTop,.35)))))))); if(k==9) vPC*=.32;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPC; varying vec3 vRP; varying float vPart;').replace('#include <map_fragment>', `diffuseColor.rgb=vPC;\n#include <map_fragment>`) }
  mat.customProgramCacheKey = () => 'person'
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = (s) => { s.uniforms.uBones = { value: tex }; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SK}`).replace('#include <begin_vertex>', 'vec3 transformed=(skinm()*vec4(position,1.)).xyz;') }
  const G = {}
  for (const n of NAMES) { const e = J[n], g = new THREE.BufferGeometry(), v = e.v, p = new Int16Array(B, e.pos[0], e.pos[1]), P = new Float32Array(p.length); for (let i = 0; i < p.length; i++) P[i] = p[i] / 8000
    const nn = new Int8Array(B, e.nor[0], e.nor[1]), Nn = new Float32Array(nn.length); for (let i = 0; i < nn.length; i++) Nn[i] = nn[i] / 127; g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(v * 2), 2))
    const au = new Float32Array(v * 2); for (let i = 0; i < v; i++) au[i * 2] = 0.72 + 0.28 * Math.max(0, Nn[i * 3 + 1] * 0.5 + 0.5); g.setAttribute('aux', new THREE.BufferAttribute(au, 2)); g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(new Uint8Array(B, e.part[0], e.part[1])), 1)); g.setAttribute('bi', new THREE.BufferAttribute(new Float32Array(new Uint8Array(B, e.bi[0], e.bi[1])), 4)); g.setAttribute('bw', new THREE.BufferAttribute(new Uint8Array(B, e.bw[0], e.bw[1]).slice(), 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(B, e.idx[0], e.idx[1]).slice(), 1)); G[n] = g }
  return { J, G, mat, depth, hi }
}
const PATH = [ // pavement walks: axis, fixed coordinate, from, to (against the buildings, clear of poles and stalls)
  ['x', 6.35, -70, 4.4], ['z', 6.35, -62, 4.4], ['x', 25.4, -64, 4.2], ['z', 25.5, -56, 4.2], ['x', 25.6, 28.4, 62], ['z', 25.6, 28.4, 58]]
export class Crowd {
  constructor(P, traffic, count, group) {
    this.P = P; this.list = []; this.tr = traffic; const add = (o) => { const n = o.n, T = TOPS[n], B = BOTS[n]; this.list.push({ s: 0, ph: rnd(), top: pick(T), bot: pick(B), skin: pick(SKINS), sc: R(0.95, 1.05), clip: 'walk', talk: 0, foot: 0, ...o }) }
    for (let i = 0; i < count; i++) { const n = NAMES[i % 8], k = i % 7 === 6 ? 5 : i % PATH.length, p = PATH[k]; add({ n, mode: 'path', p, u: R(p[2], p[3]), d: rnd() < 0.5 ? 1 : -1, off: R(-0.95, 0.95), v: R(1.05, 1.45) }) }
    // people who cross at the zebra when the road is stopped
    for (let i = 0; i < Math.round(count * 0.36); i++) { const far = rnd() < 0.5; add({ n: NAMES[(i * 3 + 1) % 8], mode: 'cross', ax: i % 2 ? 'b' : 'a', side: far ? 1 : 0, lat: R(4.9, 7.3), v: R(1.25, 1.6), prog: 0, st: 'wait', back: R(0.1, 1.3), clip: 'idle' }) }
    // tea stall regulars, a chat on the corner, the fruit seller
    for (const [n, x, z, ry] of [['lungi', -12.6, 7.15, 0.1], ['shirt', -11.2, 6.7, -0.6], ['polo', -13.9, 6.75, 0.5], ['panjabi', -12.4, 9.0, Math.PI], ['tee', 4.9, 4.9 + 1.2, 2.2], ['hijab', 5.9, 5.6, -1.2], ['lungi', 31.2, 8.55, Math.PI], ['salwar', 30.6, 6.6, 0.2], ['shirt', 26.4, 27.2, -2.2], ['polo', 25.7, 26.2, 0.9]]) add({ n, mode: 'stand', x, z, ry, clip: 'idle' })
    this.mesh = {}; this.at = {}; const by = {}; for (const p of this.list) (by[p.n] ??= []).push(p); this.riders = []
    traffic.v.forEach((v, i) => { if (v.kind === 'rick') { const p = { n: ['lungi', 'polo', 'tee'][i % 3], mode: 'ride', v2: v, clip: 'pedal', top: pick(TOPS.lungi), bot: pick(BOTS.lungi), skin: pick(SKINS), sc: 1, ph: rnd() }; this.riders.push(p); (by[p.n] ??= []).push(p) } }); this.by = by
    const c = new THREE.Color(); for (const [n, L] of Object.entries(by)) { const g = P.G[n].clone(), m = new THREE.InstancedMesh(g, P.mat, L.length), cl = new THREE.InstancedBufferAttribute(new Float32Array(L.length * 4), 4); cl.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iClip', cl); for (const [a, k] of [['iTop', 'top'], ['iBot', 'bot'], ['iSkin', 'skin']]) { const f = new Float32Array(L.length * 3); L.forEach((p, i) => { c.set(p[k]).toArray(f, i * 3) }); g.setAttribute(a, new THREE.InstancedBufferAttribute(f, 3)) } m.frustumCulled = false; m.receiveShadow = true; m.castShadow = P.hi; m.customDepthMaterial = P.depth; group.add(m); this.mesh[n] = m }
    this.ev = []
  }
  step(dt, t) {
    this.ev.length = 0
    for (const p of this.list) {
      let vx = 0, vz = 0, moving = false
      if (p.mode === 'path') { const [ax, c, a, b] = p.p; p.u += p.d * p.v * dt; if (p.u > b) { p.u = b; p.d = -1 } if (p.u < a) { p.u = a; p.d = 1 } const k = c + p.off + Math.sin(p.u * 0.23 + p.v * 9) * 0.18; if (ax === 'x') { p.x = p.u; p.z = k; vx = p.d } else { p.z = p.u; p.x = k; vz = p.d } moving = true }
      else if (p.mode === 'cross') { const A0 = 8.2 - p.back, A1 = 23.8 + p.back, L = A1 - A0; if (p.st === 'wait') { p.clip = 'idle'; p.w = (p.w ?? R(0, 9)) - dt; if (p.w < 0 && walkOK(p.ax, t)) { p.st = 'go'; p.prog = 0 } } else { p.prog += p.v * dt; moving = true; if (p.prog >= L) { p.prog = 0; p.side = 1 - p.side; p.st = 'wait'; p.w = R(4, 16); moving = false } } const f = p.side ? A1 - p.prog : A0 + p.prog, s = p.side ? -1 : 1; if (p.ax === 'a') { p.x = p.lat; p.z = f; vz = s } else { p.z = p.lat; p.x = f; vx = s } }
      if (moving) { p.clip = 'walk'; const st = this.P.J[p.n].stride * p.sc, o = p.ph; p.ph = (p.ph + (p.v * dt) / st) % 1; const hit = (o < 0.5) !== (p.ph < 0.5); if (hit) this.ev.push(['step', p]); p.want = Math.atan2(vx, vz) } else { p.ph = (p.ph + dt * 0.22) % 1; if (p.mode !== 'stand') p.want = Math.atan2(vx, vz) }
      if (p.want !== undefined) { let d = p.want - (p.ry ?? p.want); d = Math.atan2(Math.sin(d), Math.cos(d)); p.ry = (p.ry ?? p.want) + d * Math.min(1, dt * 7) }
      p.y = p.mode === 'cross' && p.st === 'go' ? 0.16 * (1 - Math.min(1, Math.max(0, Math.min((p.ax === 'a' ? p.z : p.x) - 9.0, 23.0 - (p.ax === 'a' ? p.z : p.x)) / 0.25 + 0.2))) : 0.16
      p.tk = (p.tk ?? R(2, 14)) - dt; if (p.tk < 0) { p.tk = R(9, 26); if (p.clip === 'idle' || rnd() < 0.35) this.ev.push(['talk', p]) }
    }
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), O = new THREE.Vector3(), J = this.P.J
    for (const [n, L] of Object.entries(this.by)) { const m = this.mesh[n], c = m.geometry.getAttribute('iClip'); L.forEach((p, i) => { const e = J[n].clips[p.clip] ?? J[n].clips.idle
      if (p.mode === 'ride') { const v = p.v2, a = v.ry + Math.PI / 2, f = 0.23; O.set(v.x + Math.cos(v.ry) * f, 0, v.z - Math.sin(v.ry) * f); q.setFromAxisAngle(Y, a); p.ph = (v.dist / 4.6) % 1 } else { O.set(p.x, p.y, p.z); q.setFromAxisAngle(Y, p.ry ?? 0) }
      m.setMatrixAt(i, M.compose(O, q, S.setScalar(p.sc))); c.setXYZW(i, e[0], e[1], p.ph, 0) }); m.instanceMatrix.needsUpdate = true; c.needsUpdate = true }
    return this.ev
  }
}
// ------------------------------------------------------------------ vehicle meshes
export function buildVehicles(parts, wheelParts, wheels, traffic, T, paintMat, group, hi) {
  const types = {}, V = []; for (const v of traffic.v) (types[v.mesh] ??= []).push(v); const c = new THREE.Color()
  for (const [mesh, L] of Object.entries(types)) for (const [geo, mn] of parts[mesh] ?? []) { const pm = mn === 'paint' || mn === 'ride', im = new THREE.InstancedMesh(geo, pm ? paintMat(mn, mesh) : (T[mn] ?? T.dark), L.length); if (pm) L.forEach((v, i) => im.setColorAt(i, c.set(mn === 'ride' ? pick(TOPS.tee) : v.col))); im.frustumCulled = false; im.castShadow = hi && !/glass/.test(mn); im.receiveShadow = true; if (/vglass|carglass/.test(mn)) im.renderOrder = 3; group.add(im); V.push([im, L]) }
  const W = {}; for (const [mesh, L] of Object.entries(types)) for (const v of L) for (const [x, y, z, k] of wheels[mesh] ?? []) (W[k] ??= []).push([v, x, y, z]); const WM = []; for (const [k, L] of Object.entries(W)) for (const [geo, mn] of wheelParts[k]) { const im = new THREE.InstancedMesh(geo, T[mn] ?? T.dark, L.length); im.frustumCulled = false; im.castShadow = hi; im.receiveShadow = true; group.add(im); WM.push([im, L]) }
  // contact shadows and headlight pools
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), vs = 'varying vec2 v; void main(){ v=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }'
  const sh = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -6, vertexShader: vs, fragmentShader: 'varying vec2 v; void main(){ vec2 a=1.-smoothstep(vec2(.62,.50),vec2(1.),abs(v)); gl_FragColor=vec4(.0,.0,.004,a.x*a.y*.80); }' }), traffic.v.length)
  const lt = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -8, uniforms: { k: T._night }, vertexShader: vs, fragmentShader: 'uniform float k; varying vec2 v; void main(){ float u=v.x*.5+.5; float w=.22+u*.75; float a=smoothstep(w,w*.25,abs(v.y))*smoothstep(0.,.12,u)*pow(1.-u,1.4); gl_FragColor=vec4(vec3(1.,.86,.62)*a*.30*k,1.); }' }), traffic.v.length); for (const m of [sh, lt]) { m.frustumCulled = false; m.renderOrder = 1; group.add(m) }
  const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), O = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), MV = new Map()
  return (time) => {
    for (const v of traffic.v) { const heavy = v.len > 7, idle = v.s < 0.3 && v.kind !== 'rick' && v.kind !== 'easy' ? 0.0022 : 0; O.set(v.x, Math.sin(v.dist * 2.3 + v.ph) * Math.min(1, v.s / 4) * (heavy ? 0.012 : 0.009) + Math.sin(time * 55 + v.ph) * idle, v.z); e.set(Math.sin(v.dist * 1.1 + v.ph) * 0.006 * Math.min(1, v.s / 3) + (v.kind === 'rick' ? Math.sin(v.dist * 1.37) * 0.012 : 0), v.ry, v.a * (heavy ? 0.0045 : 0.007)); q.setFromEuler(e); let m = MV.get(v); if (!m) MV.set(v, (m = new THREE.Matrix4())); m.compose(O, q, S.set(1, 1, 1)) }
    for (const [im, L] of V) { L.forEach((v, i) => im.setMatrixAt(i, MV.get(v))); im.instanceMatrix.needsUpdate = true }
    for (const [im, L] of WM) { L.forEach(([v, x, y, z], i) => { e.set(0, 0, -v.dist / y); M2.compose(O.set(x, y, z), q.setFromEuler(e), S.set(1, 1, 1)); im.setMatrixAt(i, M.multiplyMatrices(MV.get(v), M2)) }); im.instanceMatrix.needsUpdate = true }
    traffic.v.forEach((v, i) => { q.setFromAxisAngle(O.set(0, 1, 0), v.ry); sh.setMatrixAt(i, M.compose(O.set(v.x, 0.02, v.z), q, S.set(v.len * 1.12, 1, v.w * 1.35))); const on = v.kind === 'rick' ? 0.001 : 1, r = v.len / 2 + 4.6; lt.setMatrixAt(i, M.compose(O.set(v.x + Math.cos(v.ry) * r, 0.03, v.z - Math.sin(v.ry) * r), q, S.set(9.2 * on, 1, 5.4 * on))) }); sh.instanceMatrix.needsUpdate = lt.instanceMatrix.needsUpdate = true
  }
}
