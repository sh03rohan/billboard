import { AMBER, FONT_BODY, FONT_MONO, TIMER_CANVAS_H, TIMER_CANVAS_W } from './constants'
import { elapsedSince, type Elapsed } from '../lib/time'

const W = TIMER_CANVAS_W
const H = TIMER_CANVAS_H
const DIV_X = Math.round(W * 0.27)

/**
 * The persistent "Last Updated" timer panel. It is a separate canvas and a
 * separate mesh from the advertisement content, so no presentation phase
 * (video, transition, reveal, image loop, ad switch) can ever hide it.
 */
export class TimerPainter {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private lastKey = ''

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = W
    this.canvas.height = H
    this.ctx = this.canvas.getContext('2d')!
  }

  /**
   * Repaints if the displayed value or the pulse state changed.
   * Returns true when the canvas was updated.
   */
  update(updatedAt: string | null, now: number, opts: { label?: string; connected?: boolean } = {}): boolean {
    const e = elapsedSince(updatedAt, now)
    const pulse = Math.floor(now / 500) % 2 === 0
    const key = `${e ? `${e.days}:${e.hours}:${e.minutes}:${e.seconds}` : 'none'}|${pulse}|${opts.label}|${opts.connected}`
    if (key === this.lastKey) return false
    this.lastKey = key
    this.paint(e, pulse, opts.label ?? 'LAST UPDATED', opts.connected ?? true)
    return true
  }

  forceRepaint() {
    this.lastKey = ''
  }

  private paint(e: Elapsed | null, pulse: boolean, label: string, connected: boolean) {
    const ctx = this.ctx
    // high-contrast dark panel
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#120a06')
    bg.addColorStop(1, '#070403')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    // warm inner border
    ctx.strokeStyle = 'rgba(255,150,50,0.55)'
    ctx.lineWidth = 4
    ctx.strokeRect(6, 6, W - 12, H - 12)
    // subtle LED rows
    ctx.fillStyle = 'rgba(255,255,255,0.025)'
    for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2)

    const midY = H / 2

    // live indicator + label block (left)
    const dotX = 64
    ctx.beginPath()
    ctx.arc(dotX, midY, H * 0.065, 0, Math.PI * 2)
    ctx.fillStyle = connected ? (pulse ? '#ff3b3b' : '#8a1d1d') : '#555'
    ctx.shadowColor = connected ? 'rgba(255,60,60,0.9)' : 'transparent'
    ctx.shadowBlur = pulse ? 24 : 6
    ctx.fill()
    ctx.shadowBlur = 0

    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    // label on two large lines so it stays legible from the street
    ctx.fillStyle = 'rgba(255,214,170,0.95)'
    ctx.font = `800 ${Math.round(H * 0.23)}px ${FONT_BODY}`
    const [l1, ...rest] = label.split(' ')
    const lines = rest.length ? [l1, rest.join(' ')] : [label]
    lines.forEach((line, i) => {
      let x = dotX + 34
      const y = lines.length === 2 ? midY + (i === 0 ? -H * 0.15 : H * 0.15) : midY
      for (const ch of line) {
        ctx.fillText(ch, x, y)
        x += ctx.measureText(ch).width + 5
      }
    })

    // divider
    ctx.fillStyle = 'rgba(255,150,50,0.35)'
    ctx.fillRect(DIV_X, 26, 3, H - 52)

    // digits (right)
    const parts: [string, string][] = e
      ? [
          [String(e.days).padStart(2, '0'), 'D'],
          [String(e.hours).padStart(2, '0'), 'H'],
          [String(e.minutes).padStart(2, '0'), 'M'],
          [String(e.seconds).padStart(2, '0'), 'S'],
        ]
      : [
          ['--', 'D'],
          ['--', 'H'],
          ['--', 'M'],
          ['--', 'S'],
        ]
    // auto-fit the digit row into the area right of the divider
    const areaW = W - 40 - (DIV_X + 24)
    let scale = 1
    const gap = 14
    let total = 0
    const fonts = (k: number) => ({
      digit: `800 ${Math.round(H * 0.58 * k)}px ${FONT_MONO}`,
      unit: `800 ${Math.round(H * 0.24 * k)}px ${FONT_MONO}`,
      sep: `700 ${Math.round(H * 0.4 * k)}px ${FONT_MONO}`,
    })
    for (let iter = 0; iter < 2; iter++) {
      const f = fonts(scale)
      total = 0
      parts.forEach(([d, u], i) => {
        ctx.font = f.digit
        total += ctx.measureText(d).width + 4
        ctx.font = f.unit
        total += ctx.measureText(u).width + 2
        if (i < parts.length - 1) {
          ctx.font = f.sep
          total += ctx.measureText(':').width + gap * 2
        }
      })
      if (total <= areaW) break
      scale *= areaW / total
    }
    const { digit: digitFont, unit: unitFont, sep: sepFont } = fonts(scale)
    const areaX0 = DIV_X + 24
    const areaX1 = W - 40
    let x = areaX0 + Math.max(0, (areaX1 - areaX0 - total) / 2)
    const baseY = midY + H * 0.03
    parts.forEach(([d, u], i) => {
      ctx.font = digitFont
      ctx.fillStyle = AMBER
      ctx.shadowColor = 'rgba(255,140,30,0.95)'
      ctx.shadowBlur = 26
      ctx.fillText(d, x, baseY)
      ctx.shadowBlur = 0
      // crisp core
      ctx.fillStyle = '#ffd9a0'
      ctx.globalAlpha = 0.35
      ctx.fillText(d, x, baseY)
      ctx.globalAlpha = 1
      x += ctx.measureText(d).width + 4
      ctx.font = unitFont
      ctx.fillStyle = 'rgba(255,173,59,0.8)'
      ctx.fillText(u, x, baseY + H * 0.08)
      x += ctx.measureText(u).width + 2
      if (i < parts.length - 1) {
        ctx.font = sepFont
        ctx.fillStyle = 'rgba(255,173,59,0.45)'
        x += gap
        ctx.fillText(':', x, baseY - 4)
        x += ctx.measureText(':').width + gap
      }
    })
  }
}
