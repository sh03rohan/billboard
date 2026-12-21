import * as THREE from 'three'

/**
 * Procedurally generated textures. Every surface in the city is original
 * and generated at runtime from code, so the scene ships no third-party
 * artwork and needs no large downloads.
 */

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export { rng }

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

function tex(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

const cache = new Map<string, unknown>()
function memo<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key) as T
}

export type FacadeStyle = 'glass' | 'deco' | 'resi' | 'tower' | 'storefront'

export interface FacadeTextures {
  map: THREE.Texture
  emissiveMap: THREE.Texture
  roughnessMap: THREE.Texture
  /** world size (m) of one texture tile: [width, height] */
  tile: [number, number]
}

/**
 * Facade module: a grid of window bays. Returns colour, emissive (lit
 * windows) and roughness maps that tile seamlessly.
 */
export function facadeTextures(style: FacadeStyle, seed = 1): FacadeTextures {
  return memo(`facade:${style}:${seed}`, () => {
    const r = rng(seed * 977 + style.length * 31)
    const cols = style === 'storefront' ? 2 : 4
    const rows = style === 'storefront' ? 1 : 4
    const W = 512
    const H = style === 'storefront' ? 256 : 512
    const [c, ctx] = canvas(W, H)
    const [e, ectx] = canvas(W, H)
    const [rr, rctx] = canvas(W, H)
    const bw = W / cols
    const bh = H / rows

    const palettes: Record<FacadeStyle, { wall: string; glass: [string, string]; frame: string; lit: number }> = {
      glass: { wall: '#3a4a58', glass: ['#5b8aa0', '#173040'], frame: '#16222b', lit: 0.3 },
      tower: { wall: '#e6ded6', glass: ['#6e86ad', '#1c2a45'], frame: '#f3eee9', lit: 0.34 },
      deco: { wall: ['#e8b9b0', '#b9e0d2', '#f2d2a6', '#d9c3e8'][seed % 4], glass: ['#3c4a5e', '#1e2433'], frame: '#f5efe6', lit: 0.45 },
      resi: { wall: ['#cfc4b5', '#b8b0a8', '#d8cbb8'][seed % 3], glass: ['#33404f', '#1a2029'], frame: '#8d8579', lit: 0.4 },
      storefront: { wall: '#1a1418', glass: ['#3a2a22', '#1c1410'], frame: '#0c0a0b', lit: 0.95 },
    }
    const p = palettes[style]

    ctx.fillStyle = p.wall
    ctx.fillRect(0, 0, W, H)
    ectx.fillStyle = '#000'
    ectx.fillRect(0, 0, W, H)
    rctx.fillStyle = '#c8c8c8' // rough walls
    rctx.fillRect(0, 0, W, H)

    // subtle wall grain
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.025)`
      ctx.fillRect(r() * W, r() * H, 2, 2)
    }

    const warmTones = ['#ffd59a', '#ffc27a', '#ffe7c4', '#ffb36b', '#f6d1ff', '#bfe6ff']
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const isGlassy = style === 'glass'
        const isTower = style === 'tower'
        const px = x * bw + (isGlassy ? 3 : isTower ? 4 : bw * 0.16)
        const py = y * bh + (isGlassy ? 3 : isTower ? bh * 0.24 : style === 'storefront' ? bh * 0.12 : bh * 0.2)
        const pw = isGlassy ? bw - 6 : isTower ? bw - 8 : bw * 0.68
        const ph = isGlassy ? bh - 10 : isTower ? bh * 0.72 : style === 'storefront' ? bh * 0.8 : bh * 0.58
        // glass with sky reflection gradient
        const g = ctx.createLinearGradient(px, py, px + pw * 0.3, py + ph)
        g.addColorStop(0, p.glass[0])
        g.addColorStop(1, p.glass[1])
        ctx.fillStyle = g
        ctx.fillRect(px, py, pw, ph)
        rctx.fillStyle = '#1c1c1c' // glass is glossy
        rctx.fillRect(px, py, pw, ph)
        // frame
        ctx.strokeStyle = p.frame
        ctx.lineWidth = isGlassy ? 4 : 6
        ctx.strokeRect(px, py, pw, ph)
        if (isGlassy || isTower) {
          // mullion
          ctx.fillStyle = p.frame
          ctx.fillRect(px + pw / 2 - 1.5, py, 3, ph)
        }
        // lit interior
        if (r() < p.lit) {
          const tone = warmTones[Math.floor(r() * (style === 'storefront' ? 4 : warmTones.length))]
          const intensity = style === 'storefront' ? 0.9 : 0.35 + r() * 0.55
          ectx.globalAlpha = intensity
          const eg = ectx.createLinearGradient(0, py, 0, py + ph)
          eg.addColorStop(0, tone)
          eg.addColorStop(1, '#000')
          ectx.fillStyle = eg
          ectx.fillRect(px + 3, py + 3, pw - 6, ph - 6)
          // blinds / silhouettes
          if (style !== 'storefront' && r() < 0.5) {
            ectx.globalAlpha = 1
            ectx.fillStyle = 'rgba(0,0,0,0.55)'
            const bh2 = ph * (0.2 + r() * 0.4)
            ectx.fillRect(px + 3, py + 3, pw - 6, bh2)
          }
          if (style === 'storefront') {
            ectx.globalAlpha = 0.6
            ectx.fillStyle = '#000'
            for (let k = 0; k < 4; k++) ectx.fillRect(px + pw * (0.15 + k * 0.22), py + ph * 0.55, pw * 0.1, ph * 0.45)
          }
          ectx.globalAlpha = 1
          ctx.fillStyle = 'rgba(255,200,140,0.25)'
          ctx.fillRect(px + 3, py + 3, pw - 6, ph - 6)
        }
      }
      // floor slab line
      if (style !== 'storefront') {
        ctx.fillStyle = style === 'deco' || style === 'tower' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)'
        ctx.fillRect(0, y * bh, W, style === 'deco' ? 7 : 4)
      }
    }

    const map = tex(c)
    const emissiveMap = tex(e)
    const roughnessMap = tex(rr, false)
    const tile: [number, number] =
      style === 'storefront' ? [8, 5.5] : style === 'glass' || style === 'tower' ? [12, 14] : [14, 13]
    return { map, emissiveMap, roughnessMap, tile }
  })
}

/** Asphalt with fine aggregate noise. Tiles every 8 m. */
export function asphaltTexture(): { map: THREE.Texture; roughnessMap: THREE.Texture } {
  return memo('asphalt', () => {
    const r = rng(42)
    const S = 512
    const [c, ctx] = canvas(S, S)
    const [rc, rctx] = canvas(S, S)
    ctx.fillStyle = '#2b2a2f'
    ctx.fillRect(0, 0, S, S)
    rctx.fillStyle = '#b4b4b4'
    rctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 26000; i++) {
      const v = Math.floor(30 + r() * 40)
      ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.35 + r() * 0.4})`
      const s = r() < 0.9 ? 1.5 : 3
      ctx.fillRect(r() * S, r() * S, s, s)
    }
    // patches / wet sheen
    for (let i = 0; i < 14; i++) {
      const x = r() * S
      const y = r() * S
      const rad = 20 + r() * 70
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
      g.addColorStop(0, 'rgba(10,10,14,0.35)')
      g.addColorStop(1, 'rgba(10,10,14,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      const rg = rctx.createRadialGradient(x, y, 0, x, y, rad)
      rg.addColorStop(0, 'rgba(60,60,60,0.6)')
      rg.addColorStop(1, 'rgba(60,60,60,0)')
      rctx.fillStyle = rg
      rctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
    }
    return { map: tex(c), roughnessMap: tex(rc, false) }
  })
}

/** Concrete sidewalk paving slabs. Tiles every 3 m. */
export function pavingTexture(): THREE.Texture {
  return memo('paving', () => {
    const r = rng(7)
    const S = 256
    const [c, ctx] = canvas(S, S)
    ctx.fillStyle = '#8f8580'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 5000; i++) {
      const v = 110 + Math.floor(r() * 50)
      ctx.fillStyle = `rgba(${v},${v - 6},${v - 10},0.25)`
      ctx.fillRect(r() * S, r() * S, 2, 2)
    }
    ctx.strokeStyle = 'rgba(40,34,32,0.6)'
    ctx.lineWidth = 3
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath()
      ctx.moveTo(0, (i * S) / 2)
      ctx.lineTo(S, (i * S) / 2)
      ctx.moveTo((i * S) / 2, 0)
      ctx.lineTo((i * S) / 2, S)
      ctx.stroke()
    }
    return tex(c)
  })
}

/** Plaza tiles in a warm terrazzo pattern. */
export function plazaTexture(): THREE.Texture {
  return memo('plaza', () => {
    const r = rng(9)
    const S = 512
    const [c, ctx] = canvas(S, S)
    ctx.fillStyle = '#b79c8f'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 9000; i++) {
      const colors = ['#d9c2b4', '#8f7468', '#c9a89a', '#e8d6c8', '#7b6a70']
      ctx.fillStyle = colors[Math.floor(r() * colors.length)]
      ctx.globalAlpha = 0.5
      ctx.fillRect(r() * S, r() * S, 2 + r() * 3, 2 + r() * 3)
    }
    ctx.globalAlpha = 1
    ctx.strokeStyle = 'rgba(90,70,64,0.7)'
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, S - 4, S - 4)
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(S, S)
    ctx.moveTo(S, 0)
    ctx.lineTo(0, S)
    ctx.globalAlpha = 0.35
    ctx.stroke()
    return tex(c)
  })
}

/** Palm frond with leaflets, alpha-tested. */
export function frondTexture(): THREE.Texture {
  return memo('frond', () => {
    const r = rng(3)
    const W = 256
    const H = 1024
    const [c, ctx] = canvas(W, H)
    ctx.clearRect(0, 0, W, H)
    // rib along v (y)
    for (let y = 40; y < H - 10; y += 9) {
      const t = y / H
      const len = Math.sin(t * Math.PI) * (W * 0.48) * (0.85 + r() * 0.25)
      const droop = 26 + r() * 10
      for (const side of [-1, 1]) {
        const g = ctx.createLinearGradient(W / 2, y, W / 2 + side * len, y + droop)
        g.addColorStop(0, '#2f5a2a')
        g.addColorStop(0.6, '#4d7a35')
        g.addColorStop(1, '#8a8f3c')
        ctx.strokeStyle = g
        ctx.lineWidth = 5 + r() * 2
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(W / 2, y)
        ctx.quadraticCurveTo(W / 2 + side * len * 0.5, y + 2, W / 2 + side * len, y + droop)
        ctx.stroke()
      }
    }
    ctx.strokeStyle = '#5b4a2a'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(W / 2, 0)
    ctx.lineTo(W / 2, H)
    ctx.stroke()
    const t = tex(c, true, false)
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
    return t
  })
}

/** Palm trunk rings. */
export function trunkTexture(): THREE.Texture {
  return memo('trunk', () => {
    const r = rng(5)
    const [c, ctx] = canvas(128, 512)
    ctx.fillStyle = '#7d6a55'
    ctx.fillRect(0, 0, 128, 512)
    for (let y = 0; y < 512; y += 14 + r() * 6) {
      ctx.fillStyle = `rgba(40,30,20,${0.35 + r() * 0.3})`
      ctx.fillRect(0, y, 128, 3 + r() * 3)
      ctx.fillStyle = 'rgba(200,180,150,0.15)'
      ctx.fillRect(0, y + 4, 128, 3)
    }
    return tex(c)
  })
}

/** Neon sign text rendered for an emissive material. */
export function neonSignTexture(text: string, color: string, font = `italic 900 120px 'Manrope Variable', sans-serif`) {
  return memo(`neon:${text}:${color}:${font}`, () => {
    const [c, ctx] = canvas(1024, 256)
    ctx.clearRect(0, 0, 1024, 256)
    ctx.font = font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = color
    ctx.shadowBlur = 28
    ctx.lineWidth = 10
    ctx.strokeStyle = color
    ctx.strokeText(text, 512, 132)
    ctx.shadowBlur = 8
    ctx.lineWidth = 3
    ctx.strokeStyle = '#fff'
    ctx.strokeText(text, 512, 132)
    const t = tex(c, true, false)
    return t
  })
}

/** Soft radial gradient used for light pools and glows. */
export function glowTexture(): THREE.Texture {
  return memo('glow', () => {
    const [c, ctx] = canvas(128, 128)
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    return tex(c, true, false)
  })
}

/** Road surface markings (lane dashes, edge lines) for one road tile. */
export function roadMarkingsTexture(): THREE.Texture {
  return memo('roadmarks', () => {
    // 14 m wide road, 16 m long tile → canvas 448 x 512 (32 px / m)
    const [c, ctx] = canvas(448, 512)
    ctx.clearRect(0, 0, 448, 512)
    const m = 32
    ctx.fillStyle = 'rgba(240,236,224,0.85)'
    // edge lines
    ctx.fillRect(0.5 * m, 0, 0.15 * m, 512)
    ctx.fillRect(13.35 * m, 0, 0.15 * m, 512)
    // double yellow centre
    ctx.fillStyle = 'rgba(245,190,60,0.9)'
    ctx.fillRect(6.85 * m, 0, 0.12 * m, 512)
    ctx.fillRect(7.03 * m, 0, 0.12 * m, 512)
    // lane dashes
    ctx.fillStyle = 'rgba(240,236,224,0.8)'
    for (const x of [3.75, 10.25]) {
      ctx.fillRect(x * m - 2, 2 * m, 0.13 * m, 6 * m)
    }
    const t = tex(c, true, false)
    t.wrapT = THREE.RepeatWrapping
    return t
  })
}

/** Zebra crossing stripes. */
export function crosswalkTexture(): THREE.Texture {
  return memo('crosswalk', () => {
    const [c, ctx] = canvas(512, 128)
    ctx.clearRect(0, 0, 512, 128)
    ctx.fillStyle = 'rgba(240,236,226,0.85)'
    for (let x = 6; x < 512; x += 36) ctx.fillRect(x, 0, 20, 128)
    return tex(c, true, false)
  })
}
