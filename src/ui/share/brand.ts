const HEAD = 'Anton, Impact, sans-serif'
const BODY = '"Manrope Variable", sans-serif'

/** KisuMisu name and address over the lower part; `end` 0…1 brings in the closing card, `show` 0…1 fades everything in. Keeps clear of the buttons apps draw over stories. */
export function drawBrand(x: CanvasRenderingContext2D, w: number, h: number, host: string, end = 0, show = 1) {
  if (show <= 0) return
  x.save()
  x.globalAlpha = show
  const u = w / 1080
  const base = h - (h / w > 1.6 ? 330 : 80) * u
  const g = x.createLinearGradient(0, h * 0.62, 0, h)
  g.addColorStop(0, 'rgba(11,6,18,0)')
  g.addColorStop(0.55, `rgba(11,6,18,${0.72 + 0.16 * end})`)
  g.addColorStop(1, 'rgba(11,6,18,.95)')
  x.fillStyle = g
  x.fillRect(0, h * 0.62, w, h * 0.38 + 1)
  const name = (size: number, y: number) => {
    x.textAlign = 'left'
    x.font = `400 ${size}px ${HEAD}`
    const a = x.measureText('Kisu').width
    const left = (w - a - x.measureText('Misu').width) / 2
    x.fillStyle = '#fff'
    x.fillText('Kisu', left, y)
    x.fillStyle = '#ff9d2e'
    x.fillText('Misu', left + a, y)
  }
  name((104 + 46 * end) * u, base - (76 + 96 * end) * u)
  x.textAlign = 'center'
  if (end > 0) {
    x.globalAlpha = show * end
    x.fillStyle = '#fff'
    x.font = `800 ${46 * u}px ${BODY}`
    x.fillText('Put your ad on this billboard', w / 2, base - 84 * u)
    x.globalAlpha = show
  }
  x.font = `800 ${(40 + 6 * end) * u}px ${BODY}`
  x.fillStyle = end > 0.5 ? '#ffd08c' : '#fff'
  x.fillText(host, w / 2, base)
  x.restore()
}
