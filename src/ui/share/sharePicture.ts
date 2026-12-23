import type { LedUniforms } from '../../billboard/ledMaterial'
import type { CityApi } from '../../dhaka/engine.js'
import { drawBrand } from './brand'

export type PictureKind = 'story' | 'post'

/** Set while the 3D city is on screen, so any share button can take pictures and videos of it. */
export const cityCamera: { current: Pick<CityApi, 'snapshot' | 'film' | 'full'> | null } = { current: null }

const SIZE: Record<PictureKind, [number, number]> = { story: [1080, 1920], post: [1080, 1350] }

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image()
    i.onload = () => ok(i)
    i.onerror = () => no(new Error('picture not available'))
    i.src = src
  })

/** The billboard as it looks right now (or with the ad on `led`), with the site's name and address, sized for a story or a post. */
export async function sharePicture(kind: PictureKind, site: string, led?: LedUniforms): Promise<File> {
  const [w, h] = SIZE[kind]
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d')
  if (!x) throw new Error('no canvas')
  const shot = cityCamera.current?.snapshot(w, h, led)
  if (shot) x.drawImage(shot, 0, 0)
  else {
    // classic city, 2D view or tracking page: use the ready-made picture
    const i = await loadImage('/share.jpg')
    const s = Math.max(w / i.width, h / i.height)
    x.drawImage(i, (w - i.width * s) / 2, (h - i.height * s) / 2, i.width * s, i.height * s)
  }
  await Promise.all([document.fonts.load('400 100px "Anton"'), document.fonts.load('800 40px "Manrope Variable"')]).catch(() => [])
  drawBrand(x, w, h, new URL(site).host)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9))
  if (!blob) throw new Error('could not save the picture')
  return new File([blob], `kisumisu-${kind}.jpg`, { type: 'image/jpeg' })
}
