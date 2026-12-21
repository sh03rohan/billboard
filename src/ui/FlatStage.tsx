import { useEffect, useRef } from 'react'
import type { BillboardPresenter } from '../billboard/presenter'
import { TimerPainter } from '../billboard/timerPainter'
import { OVERLAY_H, OVERLAY_W, TIMER_CANVAS_H, TIMER_CANVAS_W } from '../billboard/constants'
import { serverNow } from '../lib/time'
import type { TimerSource } from '../scene/Billboard3D'

/**
 * Flat (unrolled) rendering of the billboard: screen + dedicated timer
 * panel beneath it. Used for the editor live preview and as the fallback
 * when WebGL is not available.
 */
export function FlatStage({
  presenter,
  timer,
  tick = true,
  className = '',
}: {
  presenter: BillboardPresenter
  timer: React.RefObject<TimerSource>
  tick?: boolean
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const timerPainter = new TimerPainter()
    let raf = 0
    let last = performance.now()
    const W = 1600
    const screenH = Math.round((W * OVERLAY_H) / OVERLAY_W)
    const timerW = Math.round(W * 0.42)
    const timerH = Math.round((timerW * TIMER_CANVAS_H) / TIMER_CANVAS_W)
    const gap = 18
    canvas.width = W
    canvas.height = screenH + gap + timerH

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (tick) presenter.tick(dt)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      presenter.drawFlat(ctx, W, screenH)
      const t = timer.current
      timerPainter.update(t?.updatedAt ?? null, serverNow(), { connected: t?.connected ?? false })
      ctx.drawImage(timerPainter.canvas, (W - timerW) / 2, screenH + gap, timerW, timerH)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [presenter, timer, tick])

  return <canvas ref={ref} className={`block h-auto w-full ${className}`} role="img" aria-label="Billboard preview" />
}
