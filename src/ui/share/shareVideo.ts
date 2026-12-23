import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeAudio, canEncodeVideo } from 'mediabunny'
import type { BillboardContent } from '../../billboard/constants'
import type { FilmPose } from '../../dhaka/engine.js'
import { getDayLook } from '../../scene/dayCycle'
import { citySound, loadCitySound } from './citySound'
import { AdFilm, SHORT_CLIP } from './adFilm'
import { drawBrand } from './brand'
import { cityCamera } from './sharePicture'

const FPS = 24
const END_CARD = 2.6

const SIZES = [
  { w: 1080, h: 1920, bitrate: 7_000_000 },
  { w: 720, h: 1280, bitrate: 3_800_000 },
]
const quality = (bitrate: number) => new Quality({ bitrate, bitrateMode: 'variable' })

async function pickSize(light: boolean) {
  if (!('VideoEncoder' in window)) return null
  for (const s of light ? SIZES.slice(1) : SIZES) if (await canEncodeVideo('avc', { width: s.w, height: s.h, quality: quality(s.bitrate) }).catch(() => false)) return s
  return null
}

let can: Promise<boolean> | null = null
export const canMakeVideo = () => (can ??= pickSize(true).then((s) => !!s))

const ease = (a: number, b: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return k * k * (3 - 2 * k)
}
/** The same arrival as when the site opens, then slowly closer to the screen, and there it stays. */
const START = { az: 57, po: 82, d: 57.3, f: 62 }
const SITE = { az: 43, po: 94, d: 47, f: 62 }
const CLOSE = { az: 46, po: 95, d: 36, f: 58 }
const ARRIVED = 6.4
function pose(t: number): FilmPose {
  const [a, b, k] = t < 2.6 ? [START, SITE, ease(0, 2.6, t)] : [SITE, CLOSE, ease(2.6, ARRIVED, t)]
  const mix = (x: keyof FilmPose) => a[x] + (b[x] - a[x]) * k
  return { az: mix('az'), po: mix('po'), d: mix('d'), f: mix('f') }
}

export interface ShareVideo {
  file: File
  seconds: number
  sound: boolean
}

// opening the panel again gives the same video at once
let last: { key: string; at: number; video: ShareVideo } | null = null
const KEEP = 15 * 60_000

/** Renders the ad on the billboard as a vertical MP4, entirely on this device. */
export async function makeShareVideo(ad: BillboardContent, opts: { site: string; full: boolean; light: boolean; preview: HTMLCanvasElement | null; onProgress: (p: number) => void; signal: AbortSignal }): Promise<ShareVideo> {
  const stop = () => {
    if (opts.signal.aborted) throw new DOMException('cancelled', 'AbortError')
  }
  const key = JSON.stringify([ad.title, ad.description, ad.media?.url, opts.full])
  if (last?.key === key && Date.now() - last.at < KEEP) return last.video
  const size = await pickSize(opts.light)
  if (!size) throw new Error('This browser cannot make videos.')
  const film = new AdFilm()
  let shot: ReturnType<NonNullable<typeof cityCamera.current>['film']> = null
  let output: Output | null = null
  let done = false
  try {
    // sound is a bonus: the video is still made when it cannot be added
    const encoder = canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, quality: quality(128_000) })
      .catch(() => false)
      .then(async (ok) => ok || (await import('@mediabunny/aac-encoder')).registerAacEncoder())
    const parts = loadCitySound()
    void parts.catch(() => {})
    void encoder.catch(() => {})
    await film.load(ad, opts.full ? Infinity : SHORT_CLIP)
    stop()
    const total = film.length + END_CARD
    const sounding = Promise.all([parts, encoder])
      .then(([p]) => citySound(p, total, getDayLook().rain))
      .catch((e) => (console.warn('[share video] no sound', e), null))
    const n = Math.round(total * FPS)
    film.prepare(Array.from({ length: n }, (_, i) => i / FPS))

    const canvas = document.createElement('canvas')
    canvas.width = size.w
    canvas.height = size.h
    const x = canvas.getContext('2d', { alpha: false })!
    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
    const video = new CanvasSource(canvas, { codec: 'avc', quality: quality(size.bitrate), keyFrameInterval: 2 })
    output.addVideoTrack(video, { frameRate: FPS })

    const sound = await sounding
    const audio = sound ? new AudioBufferSource({ codec: 'aac', quality: quality(128_000) }) : null
    if (audio) output.addAudioTrack(audio)
    stop()

    // opened right after the page: the streets may still be arriving
    for (let i = 0; i < 150 && cityCamera.current && !cityCamera.current.full; i++) {
      stop()
      await new Promise((r) => setTimeout(r, 200))
    }
    stop()
    shot = cityCamera.current?.film(size.w, size.h, film.uniforms) ?? null
    if (!shot) throw new Error('The city is still loading. Please try again in a moment.')
    await output.start()
    const sounded = audio && sound ? audio.add(sound).then(() => audio.close()) : Promise.resolve()
    const small = opts.preview?.getContext('2d')
    for (let i = 0; i < n; i++) {
      stop()
      const t = i / FPS
      await film.seek(t)
      // draw and copy without a pause in between: the browser may clear the 3D picture afterwards
      x.drawImage(shot.frame(1 / FPS, pose(t)), 0, 0, size.w, size.h)
      drawBrand(x, size.w, size.h, new URL(opts.site).host, ease(film.length - 0.3, film.length + 0.5, t), ease(1.6, 2.6, t))
      if (small && opts.preview && i % 6 === 0) small.drawImage(canvas, 0, 0, opts.preview.width, opts.preview.height)
      await video.add(t, 1 / FPS)
      if (i % 6 === 0) {
        opts.onProgress(i / n)
        await new Promise((r) => setTimeout(r)) // keep the Cancel button alive
      }
    }
    await sounded
    video.close()
    await output.finalize()
    done = true
    opts.onProgress(1)
    const buffer = (output.target as BufferTarget).buffer
    if (!buffer) throw new Error('The video came out empty.')
    const video_: ShareVideo = { file: new File([buffer], 'kisumisu-video.mp4', { type: 'video/mp4' }), seconds: total, sound: !!sound }
    last = { key, at: Date.now(), video: video_ }
    return video_
  } finally {
    shot?.end()
    if (output && !done) await output.cancel().catch(() => {})
    film.dispose()
  }
}
