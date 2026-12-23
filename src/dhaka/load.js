import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
// Downloads begin the moment this file runs, side by side with the 3D engine's own code.
// Files are cached for a year (vercel.json): change V whenever anything in public/city changes.
// NEW: files that changed on their own, so visitors do not fetch the whole city again.
const V = '3', NEW = { 'veh.bin': '4' }, A = '/city/', cache = new Map()
const once = (k, f) => { if (!cache.has(k)) { const p = f(); p.catch(() => cache.delete(k)); cache.set(k, p) } return cache.get(k) }
const get = async (n, hi) => { const r = await fetch(`${A}${n}?v=${NEW[n] ?? V}`, hi ? { priority: hi } : undefined); if (!r.ok) throw new Error(`${n} ${r.status}`); return r }
export const unzip = (n, pr) => once(n, async () => new Response((await get(n, pr)).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
export const json = (n) => once(n, async () => (await get(n)).json())
export const image = (n, pr) => once(n, async () => { const b = await (await get(n, pr)).blob(); return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(b)) })
export const cityFile = (n) => `${A}${n}?v=${NEW[n] ?? V}`
/** Geometry chunks: decoded off the main thread, returned as ready-made typed arrays. */
export const chunks = (n, pr) => once(n + '#', async () => { const buf = await unzip(n, pr); await MeshoptDecoder.ready; const hl = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), o = 4 + hl, at = ([p, l]) => new Uint8Array(buf, o + p, l)
  return Promise.all(H.map(async (h) => { const s = (d) => MeshoptDecoder.decodeGltfBufferAsync(h.v, d[2], at(d), 'ATTRIBUTES'); const [P, N, X, D, I] = await Promise.all([s(h.A), s(h.N), s(h.X), s(h.D), MeshoptDecoder.decodeGltfBufferAsync(h.i, h.w, at(h.I), 'TRIANGLES')]); return { ...h, P: new Int16Array(P.buffer, P.byteOffset, h.v * 4), N: new Int8Array(N.buffer, N.byteOffset, h.v * 4), X: h.k === 's' || h.k === 't' ? new Uint8Array(X.buffer, X.byteOffset, h.v * 4) : new Uint16Array(X.buffer, X.byteOffset, h.v * 2), D: new Uint8Array(D.buffer, D.byteOffset, h.v * 4), I: h.w === 2 ? new Uint16Array(I.buffer, I.byteOffset, h.i) : new Uint32Array(I.buffer, I.byteOffset, h.i) } })) })
let started = false
export function prefetch() {
  if (started) return; started = true; const q = () => {}
  const workers = MeshoptDecoder.useWorkers
  try { workers?.call(MeshoptDecoder, 2) } catch { /* decodes on the main thread instead */ }
  chunks('near.bin', 'high').catch(q); for (const n of ['surf_c', 'signs', 'grime', 'ground_ao', 'leaves', 'sky_gold', 'sky_noon', 'sky_night']) image(n + '.webp', 'high').catch(q); json('place.json').catch(q)
}
