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
/** Per-building colour, applied as a material tint over the shared textures. */
export function buildingTint(style: FacadeStyle, seed: number): string {
  if (style === 'deco') return ['#ffd0c4', '#cdeedf', '#ffe2bc', '#e4d4f4'][seed % 4]
  if (style === 'resi') return ['#ffffff', '#f1e7dc', '#fff3e3'][seed % 3]
  if (style === 'glass') return ['#ffffff', '#e4eef8', '#f2eef8'][seed % 3]
  return '#ffffff'
}

export function facadeTextures(style: FacadeStyle, seed = 1): FacadeTextures {
  // Buildings share 2 texture variants per style (keeps GPU memory bounded);
  // per-building colour comes from a material tint (see buildingTint).
  const variant = style === 'storefront' ? 0 : seed % 2
  return memo(`facade:${style}:${variant}`, () => drawFacade(style, variant))
}

const PALETTES: Record<FacadeStyle, { walls: string[]; glass: [string, string]; frame: string; trim: string; lit: number }> = {
  glass: { walls: ['#3d4c5a', '#44505e'], glass: ['#8fb4cc', '#1d3446'], frame: '#1a242c', trim: '#2a3640', lit: 0.28 },
  tower: { walls: ['#e9e1d9'], glass: ['#9fb6d2', '#24324c'], frame: '#f6f1ec', trim: '#cfc5bb', lit: 0.3 },
  deco: { walls: ['#f6eee8', '#f2ece4'], glass: ['#6d8aa6', '#1f2a3a'], frame: '#fbf6ef', trim: '#ffffff', lit: 0.36 },
  resi: { walls: ['#d6cbbb', '#c8beb2'], glass: ['#5f7488', '#1a222c'], frame: '#8f877c', trim: '#ece4d8', lit: 0.36 },
  storefront: { walls: ['#1a1418'], glass: ['#3a2a22', '#1c1410'], frame: '#0c0a0b', trim: '#2a2224', lit: 0.95 },
}

/**
 * Procedural facade module with architectural detail: window frames and
 * mullions, sills and lintels, floor ledges, weathering streaks, AC units and
 * balconies (residential), eyebrow ledges (art deco), spandrel bands (glass).
 * Colour map is drawn at 1024 px; the lit-window and roughness maps at lower
 * resolution, since they carry no fine detail.
 */
function drawFacade(style: FacadeStyle, variant: number): FacadeTextures {
  const r = rng(variant * 977 + style.length * 31 + 7)
  const P = PALETTES[style]
  const storefront = style === 'storefront'
  const cols = storefront ? 2 : 6
  const rows = storefront ? 1 : 5
  const W = 1024
  const H = storefront ? 512 : 1024
  const ES = 512 / W // emissive / roughness maps at half resolution
  const [c, ctx] = canvas(W, H)
  const [e, ectx] = canvas(W * ES, H * ES)
  const [rr, rctx] = canvas(256, (256 * H) / W)
  ectx.scale(ES, ES)
  rctx.scale(256 / W, 256 / W)
  const bw = W / cols
  const bh = H / rows
  const wall = P.walls[variant % P.walls.length]

  // --- wall with large-scale tonal variation and fine grain -----------------
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, W, H)
  const tone = ctx.createLinearGradient(0, 0, W, H)
  tone.addColorStop(0, 'rgba(255,255,255,0.05)')
  tone.addColorStop(1, 'rgba(0,0,0,0.07)')
  ctx.fillStyle = tone
  ctx.fillRect(0, 0, W, H)
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)'
    ctx.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2)
  }
  ectx.fillStyle = '#000'
  ectx.fillRect(0, 0, W, H)
  rctx.fillStyle = style === 'glass' ? '#9a9a9a' : '#cfcfcf'
  rctx.fillRect(0, 0, W, H)

  // panel joints (concrete / render)
  if (style === 'tower' || style === 'resi') {
    ctx.strokeStyle = 'rgba(0,0,0,0.06)'
    ctx.lineWidth = 1
    for (let x = 0; x <= W; x += bw / 2) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
      ctx.stroke()
    }
  }

  const warm = ['#ffd9a0', '#ffc884', '#ffe9c8', '#ffb877', '#f5d4ff', '#c4e8ff']
  for (let y = 0; y < rows; y++) {
    const balconyRow = style === 'resi' && y % 2 === 1
    for (let x = 0; x < cols; x++) {
      const glassy = style === 'glass'
      const px = x * bw + (glassy ? 4 : storefront ? 10 : style === 'tower' ? 8 : bw * 0.2)
      const py = y * bh + (glassy ? 14 : storefront ? bh * 0.12 : style === 'tower' ? bh * 0.22 : bh * 0.24)
      const pw = glassy ? bw - 8 : storefront ? bw - 20 : style === 'tower' ? bw - 16 : bw * 0.6
      const ph = glassy ? bh - 28 : storefront ? bh * 0.8 : style === 'tower' ? bh * 0.62 : bh * 0.5

      // recess shadow around the opening (gives depth)
      if (!glassy) {
        ctx.fillStyle = 'rgba(0,0,0,0.22)'
        ctx.fillRect(px - 4, py - 4, pw + 8, ph + 8)
      }
      // glass: sky reflection, warm at the top (golden light), darker below
      const g = ctx.createLinearGradient(px, py, px + pw * 0.4, py + ph)
      g.addColorStop(0, P.glass[0])
      g.addColorStop(0.55, P.glass[1])
      g.addColorStop(1, P.glass[1])
      ctx.fillStyle = g
      ctx.fillRect(px, py, pw, ph)
      // diagonal reflection streak
      if (r() < 0.6) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(px, py, pw, ph)
        ctx.clip()
        ctx.fillStyle = 'rgba(255,240,220,0.13)'
        const sx = px + r() * pw
        ctx.beginPath()
        ctx.moveTo(sx, py)
        ctx.lineTo(sx + pw * 0.18, py)
        ctx.lineTo(sx - pw * 0.25, py + ph)
        ctx.lineTo(sx - pw * 0.43, py + ph)
        ctx.fill()
        ctx.restore()
      }
      rctx.fillStyle = '#1a1a1a'
      rctx.fillRect(px, py, pw, ph)

      // lit interior (dimmer by day: emissive scaled by the active look)
      const lit = r() < P.lit
      if (lit) {
        const tone2 = warm[Math.floor(r() * (storefront ? 4 : warm.length))]
        ectx.globalAlpha = storefront ? 0.9 : 0.35 + r() * 0.55
        const eg = ectx.createLinearGradient(0, py, 0, py + ph)
        eg.addColorStop(0, tone2)
        eg.addColorStop(1, '#000')
        ectx.fillStyle = eg
        ectx.fillRect(px + 3, py + 3, pw - 6, ph - 6)
        ectx.globalAlpha = 1
        // blinds / curtains / silhouettes
        const k = r()
        ectx.fillStyle = 'rgba(0,0,0,0.6)'
        if (!storefront && k < 0.35) ectx.fillRect(px + 3, py + 3, pw - 6, ph * (0.2 + r() * 0.35))
        else if (!storefront && k < 0.55) {
          ectx.fillRect(px + 3, py + 3, pw * 0.22, ph - 6)
          ectx.fillRect(px + pw * 0.78 - 3, py + 3, pw * 0.22, ph - 6)
        } else if (storefront) {
          ectx.globalAlpha = 0.6
          for (let m = 0; m < 5; m++) ectx.fillRect(px + pw * (0.08 + m * 0.18), py + ph * (0.5 + r() * 0.1), pw * 0.07, ph * 0.5)
          ectx.globalAlpha = 1
        }
        ctx.fillStyle = 'rgba(255,205,150,0.18)'
        ctx.fillRect(px + 3, py + 3, pw - 6, ph - 6)
      } else if (!glassy && !storefront && r() < 0.5) {
        // closed curtains on dark windows
        ctx.fillStyle = 'rgba(230,220,205,0.22)'
        ctx.fillRect(px + 3, py + 3, pw - 6, ph - 6)
      }

      // frame + mullions
      ctx.strokeStyle = P.frame
      ctx.lineWidth = glassy ? 5 : 7
      ctx.strokeRect(px, py, pw, ph)
      ctx.fillStyle = P.frame
      const mullions = glassy || style === 'tower' ? 2 : 1
      for (let m = 1; m <= mullions; m++) ctx.fillRect(px + (pw * m) / (mullions + 1) - 2, py, 4, ph)
      if (!glassy && !storefront) ctx.fillRect(px, py + ph * 0.3, pw, 3) // transom

      if (!glassy && !storefront) {
        // sill (lit from above) and lintel shadow
        ctx.fillStyle = P.trim
        ctx.fillRect(px - 10, py + ph + 4, pw + 20, 9)
        ctx.fillStyle = 'rgba(0,0,0,0.28)'
        ctx.fillRect(px - 10, py + ph + 13, pw + 20, 5)
        ctx.fillStyle = 'rgba(0,0,0,0.16)'
        ctx.fillRect(px - 4, py - 10, pw + 8, 6)
        // weathering streak under the sill
        if (r() < 0.55) {
          const sg = ctx.createLinearGradient(0, py + ph + 18, 0, py + ph + 18 + bh * 0.35)
          sg.addColorStop(0, 'rgba(40,30,25,0.16)')
          sg.addColorStop(1, 'rgba(40,30,25,0)')
          ctx.fillStyle = sg
          const sx = px + r() * pw * 0.8
          ctx.fillRect(sx, py + ph + 18, 6 + r() * 14, bh * 0.35)
        }
      }

      // residential extras: AC units and balconies
      if (style === 'resi' && !balconyRow && r() < 0.3) {
        const ax = px + pw * (0.1 + r() * 0.5)
        const ay = py + ph + 22
        ctx.fillStyle = '#e6e2da'
        ctx.fillRect(ax, ay, 46, 30)
        ctx.fillStyle = 'rgba(0,0,0,0.25)'
        ctx.fillRect(ax, ay + 30, 46, 5)
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(ax + 30, ay + 15, 10, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    if (balconyRow) {
      // continuous balcony slab with railing across the row
      const by = y * bh + bh * 0.8
      ctx.fillStyle = 'rgba(0,0,0,0.3)'
      ctx.fillRect(0, by + 14, W, 10)
      ctx.fillStyle = P.trim
      ctx.fillRect(0, by, W, 14)
      ctx.fillStyle = 'rgba(60,55,50,0.85)'
      ctx.fillRect(0, by - 40, W, 4)
      for (let x = 0; x < W; x += 12) ctx.fillRect(x, by - 40, 3, 40)
    }

    // floor ledges / spandrels
    if (style === 'deco') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      ctx.fillRect(0, y * bh + bh * 0.12, W, 12) // eyebrow ledge
      ctx.fillStyle = 'rgba(0,0,0,0.22)'
      ctx.fillRect(0, y * bh + bh * 0.12 + 12, W, 10)
    } else if (style === 'glass') {
      ctx.fillStyle = P.trim
      ctx.fillRect(0, y * bh, W, 12)
      ctx.fillStyle = 'rgba(0,0,0,0.3)'
      ctx.fillRect(0, y * bh + 12, W, 3)
    } else if (style === 'tower') {
      ctx.fillStyle = 'rgba(255,255,255,0.5)'
      ctx.fillRect(0, y * bh, W, 6)
      ctx.fillStyle = 'rgba(0,0,0,0.12)'
      ctx.fillRect(0, y * bh + 6, W, 4)
    } else if (style === 'resi') {
      ctx.fillStyle = 'rgba(0,0,0,0.1)'
      ctx.fillRect(0, y * bh, W, 4)
    }
  }
  if (style === 'deco') {
    // fluted pilasters at the tile edges
    for (const x of [0, W - 18]) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)'
      ctx.fillRect(x, 0, 18, H)
      ctx.fillStyle = 'rgba(0,0,0,0.12)'
      ctx.fillRect(x + 6, 0, 3, H)
      ctx.fillRect(x + 12, 0, 3, H)
    }
  }

  const map = tex(c)
  const emissiveMap = tex(e)
  const roughnessMap = tex(rr, false)
  const tile: [number, number] = storefront ? [8, 5.5] : style === 'glass' || style === 'tower' ? [18, 17.5] : [20, 16.5]
  return { map, emissiveMap, roughnessMap, tile }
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
