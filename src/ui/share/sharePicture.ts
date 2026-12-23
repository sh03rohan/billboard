export type PictureKind = 'story' | 'post'
export type Snapshot = (width: number, height: number) => HTMLCanvasElement | null

/** Set while the 3D city is on screen, so any share button can take a picture of it. */
export const citySnapshot: { current: Snapshot | null } = { current: null }
const takeSnapshot: Snapshot = (w, h) => citySnapshot.current?.(w, h) ?? null

const SIZE: Record<PictureKind, [number, number]> = { story: [1080, 1920], post: [1080, 1350] }

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image()
    i.onload = () => ok(i)
    i.onerror = () => no(new Error('picture not available'))
    i.src = src
  })

/** The billboard as it looks right now, with the site's name and address, sized for a story or a post. */
export async function sharePicture(kind: PictureKind, site: string): Promise<File> {
  const [w, h] = SIZE[kind]
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d')
  if (!x) throw new Error('no canvas')
  const shot = takeSnapshot(w, h)
  if (shot) x.drawImage(shot, 0, 0)
  else {
    // classic city, 2D view or tracking page: use the ready-made picture
    const i = await loadImage('/share.jpg')
    const s = Math.max(w / i.width, h / i.height)
    x.drawImage(i, (w - i.width * s) / 2, (h - i.height * s) / 2, i.width * s, i.height * s)
  }
  const g = x.createLinearGradient(0, h * 0.66, 0, h)
  g.addColorStop(0, 'rgba(11,6,18,0)')
  g.addColorStop(0.6, 'rgba(11,6,18,.82)')
  g.addColorStop(1, 'rgba(11,6,18,.95)')
  x.fillStyle = g
  x.fillRect(0, h * 0.66, w, h * 0.34)
  // apps cover the last part of a story with their own buttons
  const base = h - (kind === 'story' ? 300 : 80)
  await Promise.all([document.fonts.load('400 100px "Anton"'), document.fonts.load('800 40px "Manrope Variable"')]).catch(() => [])
  x.textAlign = 'left'
  x.font = '400 120px Anton, Impact, sans-serif'
  const a = x.measureText('Kisu').width
  const left = (w - a - x.measureText('Misu').width) / 2
  x.fillStyle = '#fff'
  x.fillText('Kisu', left, base - 78)
  x.fillStyle = '#ff9d2e'
  x.fillText('Misu', left + a, base - 78)
  x.textAlign = 'center'
  x.font = '800 42px "Manrope Variable", sans-serif'
  x.fillStyle = '#fff'
  x.fillText(new URL(site).host, w / 2, base)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9))
  if (!blob) throw new Error('could not save the picture')
  return new File([blob], `kisumisu-${kind}.jpg`, { type: 'image/jpeg' })
}
