import {
  AMBER,
  AMBER_DEEP,
  FONT_BODY,
  FONT_DISPLAY,
  OVERLAY_H,
  OVERLAY_W,
  type BillboardContent,
} from './constants'

/** Animated values (0 = hidden, 1 = fully revealed) driven by GSAP. */
export interface OverlayAnim {
  accent: number
  title: number
  desc: number
  fields: number[]
  cta: number
  meta: number
}

export function emptyAnim(): OverlayAnim {
  return { accent: 0, title: 0, desc: 0, fields: [0, 0, 0, 0], cta: 0, meta: 0 }
}

interface Layout {
  titleLines: string[]
  titleSize: number
  titleLineH: number
  descLines: string[]
  descSize: number
  eyebrow: string
  fieldSize: number
  meta: string
  ctaWidth: number
  leftX: number
  rightX: number
  rightW: number
  titleY: number
  descY: number
  fieldsY: number
  ctaY: number
  metaY: number
}

const W = OVERLAY_W
const H = OVERLAY_H

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i]
    if (ctx.measureText(test).width <= maxW || !line) {
      line = test
      // a single word wider than the column: hard-break it
      while (ctx.measureText(line).width > maxW && line.length > 1) {
        let cut = line.length - 1
        while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxW) cut--
        lines.push(line.slice(0, cut))
        line = line.slice(cut)
      }
    } else {
      lines.push(line)
      line = words[i]
    }
    if (lines.length >= maxLines) break
  }
  if (line && lines.length < maxLines) lines.push(line)
  // ellipsis if we ran out of lines
  const used = lines.join(' ').replace(/\s+/g, ' ').length
  if (used < text.replace(/\s+/g, ' ').trim().length && lines.length) {
    let last = lines[lines.length - 1]
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1)
    lines[lines.length - 1] = `${last.trimEnd()}…`
  }
  return lines
}

export function displayDomain(url: string | null): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function computeLayout(ctx: CanvasRenderingContext2D, c: BillboardContent): Layout {
  const leftX = Math.round(W * 0.052)
  const leftW = Math.round(W * 0.5)
  const rightX = Math.round(W * 0.635)
  const rightW = Math.round(W * 0.31)
  const hasRight = c.custom_fields.length > 0 || !!c.cta_text || !!c.website_url || !!c.contact_info
  const titleMaxW = hasRight ? leftW : Math.round(W * 0.82)

  // Title: largest size (within limits) that fits in two lines.
  const title = c.title.toUpperCase()
  let titleSize = 168
  let titleLines: string[] = []
  for (; titleSize >= 64; titleSize -= 6) {
    ctx.font = `400 ${titleSize}px ${FONT_DISPLAY}`
    titleLines = wrap(ctx, title, titleMaxW, 2)
    const fits = titleLines.every((l) => ctx.measureText(l).width <= titleMaxW) && !titleLines.some((l) => l.endsWith('…'))
    if (fits) break
  }
  const titleLineH = Math.round(titleSize * 1.0)

  const descSize = 36
  ctx.font = `600 ${descSize}px ${FONT_BODY}`
  const descLines = c.description ? wrap(ctx, c.description, Math.min(titleMaxW, 980), 3) : []

  const eyebrow = c.house ? 'KISUMISU · LIVE BILLBOARD' : displayDomain(c.website_url) || 'NOW SHOWING'

  // vertical rhythm of the left column, centred
  const eyebrowH = 44
  const blockH = eyebrowH + titleLines.length * titleLineH + (descLines.length ? 22 + descLines.length * descSize * 1.38 : 0)
  const top = Math.max(56, Math.round((H - blockH) / 2) - 8)
  const titleY = top + eyebrowH
  const descY = titleY + titleLines.length * titleLineH + 26

  // right column
  const fieldSize = 40
  const fieldBlock = 92
  const n = c.custom_fields.length
  const ctaH = c.cta_text ? 84 : 0
  // the CTA button already opens the website, so the address is only printed when there is no button
  const meta = [c.cta_text ? '' : displayDomain(c.website_url), c.contact_info ?? ''].filter(Boolean).join('   ·   ')
  const metaH = meta ? 46 : 0
  const rightBlock = n * fieldBlock + (ctaH ? (n ? 28 : 0) + ctaH : 0) + (metaH ? 26 + metaH : 0)
  const fieldsY = Math.max(52, Math.round((H - rightBlock) / 2))
  const ctaY = fieldsY + n * fieldBlock + (n ? 28 : 0)
  const metaY = ctaY + ctaH + (ctaH ? 26 : 0)

  ctx.font = `800 34px ${FONT_BODY}`
  const ctaWidth = c.cta_text ? Math.min(rightW, ctx.measureText(c.cta_text.toUpperCase()).width + 150) : 0

  return {
    titleLines,
    titleSize,
    titleLineH,
    descLines,
    descSize,
    eyebrow,
    fieldSize,
    meta,
    ctaWidth,
    leftX,
    rightX,
    rightW,
    titleY,
    descY,
    fieldsY,
    ctaY,
    metaY,
  }
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)

function trackText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  // canvas letterSpacing is not universally supported; draw per glyph
  let cx = x
  for (const ch of text) {
    ctx.fillText(ch, cx, y)
    cx += ctx.measureText(ch).width + spacing
  }
  return cx - x
}

/**
 * Paints the information layer (title, description, custom fields, CTA,
 * website/contact) into a transparent canvas. The media and the darkening
 * gradient are composited underneath by the billboard shader, so this layer
 * only ever contains typography.
 */
export class OverlayPainter {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private layout: Layout | null = null
  private content: BillboardContent | null = null
  reducedMotion = false

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = W
    this.canvas.height = H
    this.ctx = this.canvas.getContext('2d')!
  }

  setContent(c: BillboardContent | null) {
    this.content = c
    this.layout = c ? computeLayout(this.ctx, c) : null
  }

  /** Recompute layout (e.g. after web fonts finish loading). */
  relayout() {
    this.setContent(this.content)
  }

  paint(a: OverlayAnim) {
    const ctx = this.ctx
    ctx.clearRect(0, 0, W, H)
    const c = this.content
    const L = this.layout
    if (!c || !L) return
    const move = this.reducedMotion ? 0 : 1
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    // --- accent bar + eyebrow -------------------------------------------------
    if (a.accent > 0.001) {
      const e = ease(a.accent)
      const barH = (L.titleLines.length * L.titleLineH + 40) * e
      const grad = ctx.createLinearGradient(0, L.titleY - 40, 0, L.titleY - 40 + barH)
      grad.addColorStop(0, AMBER)
      grad.addColorStop(1, AMBER_DEEP)
      ctx.fillStyle = grad
      ctx.shadowColor = 'rgba(255,140,40,0.9)'
      ctx.shadowBlur = 18
      ctx.fillRect(L.leftX - 34, L.titleY - 40, 9, barH)
      ctx.shadowBlur = 0
      ctx.globalAlpha = e
      ctx.font = `800 26px ${FONT_BODY}`
      ctx.fillStyle = AMBER
      trackText(ctx, L.eyebrow.toUpperCase(), L.leftX + 4, L.titleY - 14 + (1 - e) * 10 * move, 4.5)
      ctx.globalAlpha = 1
    }

    // --- title: per-line masked slide-up reveal --------------------------------
    if (a.title > 0.001) {
      ctx.font = `400 ${L.titleSize}px ${FONT_DISPLAY}`
      L.titleLines.forEach((line, i) => {
        const p = ease((a.title - i * 0.18) / 0.82)
        if (p <= 0) return
        const baseline = L.titleY + (i + 1) * L.titleLineH - L.titleLineH * 0.14
        const boxTop = baseline - L.titleLineH * 0.92
        ctx.save()
        ctx.beginPath()
        ctx.rect(L.leftX - 10, boxTop, W - L.leftX, L.titleLineH * 1.05)
        ctx.clip()
        const dy = (1 - p) * L.titleLineH * 0.95 * move
        ctx.globalAlpha = this.reducedMotion ? p : Math.min(1, p * 1.6)
        ctx.shadowColor = 'rgba(0,0,0,0.8)'
        ctx.shadowBlur = 18
        ctx.shadowOffsetY = 3
        ctx.fillStyle = '#ffffff'
        ctx.fillText(line, L.leftX, baseline + dy)
        ctx.restore()
      })
    }

    // --- description -------------------------------------------------------------
    if (a.desc > 0.001 && L.descLines.length) {
      const e = ease(a.desc)
      ctx.globalAlpha = e
      ctx.font = `700 ${L.descSize}px ${FONT_BODY}`
      ctx.fillStyle = '#ffffff'
      ctx.shadowColor = 'rgba(0,0,0,0.9)'
      ctx.shadowBlur = 10
      ctx.shadowOffsetY = 2
      L.descLines.forEach((line, i) => {
        ctx.fillText(line, L.leftX + 2, L.descY + L.descSize + i * L.descSize * 1.38 + (1 - e) * 28 * move)
      })
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1
    }

    // --- custom fields --------------------------------------------------------------
    c.custom_fields.forEach((f, i) => {
      const e = ease(a.fields[i] ?? 0)
      if (e <= 0.001) return
      const y = L.fieldsY + i * 92 + (1 - e) * 22 * move
      ctx.globalAlpha = e
      ctx.fillStyle = 'rgba(255,173,59,0.95)'
      ctx.fillRect(L.rightX, y + 6, 5, 70)
      ctx.font = `800 22px ${FONT_BODY}`
      ctx.fillStyle = AMBER
      trackText(ctx, f.label.toUpperCase(), L.rightX + 24, y + 28, 3)
      ctx.font = `700 ${L.fieldSize}px ${FONT_BODY}`
      ctx.fillStyle = '#ffffff'
      ctx.shadowColor = 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = 10
      let v = f.value
      while (v.length > 1 && ctx.measureText(v).width > L.rightW - 30) v = v.slice(0, -2) + '…'
      ctx.fillText(v, L.rightX + 24, y + 74)
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1
    })

    // --- CTA pill -----------------------------------------------------------------------
    if (c.cta_text && a.cta > 0.001) {
      const e = ease(a.cta)
      const s = this.reducedMotion ? 1 : 0.86 + 0.14 * e
      const w = L.ctaWidth
      const h = 84
      const x = L.rightX
      const y = L.ctaY
      ctx.save()
      ctx.globalAlpha = e
      ctx.translate(x + w / 2, y + h / 2)
      ctx.scale(s, s)
      ctx.translate(-w / 2, -h / 2)
      const g = ctx.createLinearGradient(0, 0, w, h)
      g.addColorStop(0, AMBER)
      g.addColorStop(1, AMBER_DEEP)
      ctx.shadowColor = 'rgba(255,122,26,0.85)'
      ctx.shadowBlur = 30
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.roundRect(0, 0, w, h, h / 2)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.fillStyle = '#160a02'
      ctx.font = `800 34px ${FONT_BODY}`
      let label = c.cta_text.toUpperCase()
      while (label.length > 1 && ctx.measureText(label).width > w - 120) label = label.slice(0, -2) + '…'
      ctx.fillText(label, 42, h / 2 + 12)
      // arrow
      ctx.strokeStyle = '#160a02'
      ctx.lineWidth = 5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(w - 66, h / 2)
      ctx.lineTo(w - 38, h / 2)
      ctx.moveTo(w - 50, h / 2 - 12)
      ctx.lineTo(w - 38, h / 2)
      ctx.lineTo(w - 50, h / 2 + 12)
      ctx.stroke()
      ctx.restore()
    }

    // --- website / contact -------------------------------------------------------------
    if (L.meta && a.meta > 0.001) {
      const e = ease(a.meta)
      ctx.globalAlpha = e
      ctx.font = `700 28px ${FONT_BODY}`
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      let m = L.meta
      while (m.length > 1 && ctx.measureText(m).width > L.rightW) m = m.slice(0, -2) + '…'
      ctx.fillText(m, L.rightX + 2, L.metaY + 30 + (1 - e) * 12 * move)
      ctx.globalAlpha = 1
    }
  }
}
