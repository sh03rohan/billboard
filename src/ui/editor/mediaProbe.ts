import { SCREEN_ASPECT } from '../../billboard/constants'

export interface ProbedMedia {
  file: File
  kind: 'image' | 'video'
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4'
  bytes: number
  width: number
  height: number
  duration: number | null
  url: string // object URL for previews
  poster: Blob | null // first-frame JPEG for videos
  posterUrl: string | null
  aspectWarning: string | null
  /** set when the file was converted in the browser: size of the original */
  optimizedFrom?: number
}

export class MediaError extends Error {}

const EXT_MIME: Record<string, ProbedMedia['mime']> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
}

/** Checks the file's magic bytes, so a renamed file cannot pass as media. */
async function sniff(file: File): Promise<ProbedMedia['mime'] | null> {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const ascii = (s: number, e: number) => String.fromCharCode(...b.slice(s, e))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(4, 8) === 'ftyp') return 'video/mp4'
  return null
}

function aspectNote(w: number, h: number): string | null {
  const a = w / Math.max(1, h)
  if (a < 1) return 'Portrait media will be heavily cropped. Wide media (16:9 or wider) works best — the billboard is about 3.2:1.'
  if (a < 1.6) return 'Top and bottom will be cropped to fit the wide billboard (about 3.2:1). Check the preview.'
  if (a > SCREEN_ASPECT * 1.6) return 'Very wide media: the left and right edges will be cropped.'
  return null
}

export async function probeMedia(file: File): Promise<ProbedMedia> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!EXT_MIME[ext] && !Object.values(EXT_MIME).includes(file.type as ProbedMedia['mime'])) {
    throw new MediaError('Unsupported file type. Use a JPG, PNG, WEBP image or an MP4 video.')
  }
  // the file's actual content decides its type (a renamed file cannot pass)
  const mime = await sniff(file)
  if (!mime) throw new MediaError('This file is not a valid JPG, PNG, WEBP or MP4.')
  const url = URL.createObjectURL(file)

  if (mime.startsWith('image/')) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image()
        i.onload = () => resolve(i)
        i.onerror = () => reject(new MediaError('This image could not be read. It may be corrupted.'))
        i.src = url
      })
      if (img.naturalWidth < 400 || img.naturalHeight < 150)
        throw new MediaError('The image is too small (minimum 400 × 150 pixels). For a crisp billboard use 1920 × 600 or larger.')
      return {
        file,
        kind: 'image',
        mime,
        bytes: file.size,
        width: img.naturalWidth,
        height: img.naturalHeight,
        duration: null,
        url,
        poster: null,
        posterUrl: null,
        aspectWarning: aspectNote(img.naturalWidth, img.naturalHeight),
      }
    } catch (e) {
      URL.revokeObjectURL(url)
      throw e
    }
  }

  // video
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  try {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new MediaError('Timed out reading the video.')), 20000)
      video.onloadeddata = () => {
        clearTimeout(t)
        resolve()
      }
      video.onerror = () => {
        clearTimeout(t)
        reject(new MediaError('This MP4 cannot be played in browsers. Export it as MP4 with H.264 video.'))
      }
    })
    const duration = video.duration
    if (!Number.isFinite(duration) || duration <= 0) throw new MediaError('Could not read the video duration.')
    if (!video.videoWidth || !video.videoHeight) throw new MediaError('The file has no video track.')

    // poster frame: shown while the video buffers and as the image fallback
    const at = Math.min(0.8, duration / 3)
    await new Promise<void>((resolve) => {
      const done = () => resolve()
      video.onseeked = done
      video.currentTime = at
      setTimeout(done, 3000)
    })
    const scale = Math.min(1, 1920 / video.videoWidth)
    const c = document.createElement('canvas')
    c.width = Math.round(video.videoWidth * scale)
    c.height = Math.round(video.videoHeight * scale)
    c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height)
    const poster = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86))
    if (!poster) throw new MediaError('Could not capture a preview frame from the video.')
    return {
      file,
      kind: 'video',
      mime: 'video/mp4',
      bytes: file.size,
      width: video.videoWidth,
      height: video.videoHeight,
      duration,
      url,
      poster,
      posterUrl: URL.createObjectURL(poster),
      aspectWarning: aspectNote(video.videoWidth, video.videoHeight),
    }
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

export function releaseMedia(m: ProbedMedia | null) {
  if (!m) return
  URL.revokeObjectURL(m.url)
  if (m.posterUrl) URL.revokeObjectURL(m.posterUrl)
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
