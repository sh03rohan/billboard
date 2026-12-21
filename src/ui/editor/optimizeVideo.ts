import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, Quality, canEncodeVideo } from 'mediabunny'
import { SCREEN_ASPECT } from '../../billboard/constants'

/**
 * Converts an uploaded video into a billboard-ready MP4 in the browser
 * (WebCodecs via Mediabunny), before anything is uploaded:
 *  - cropped to the billboard's 3.2:1 shape (same framing the billboard uses:
 *    horizontally centred, slightly biased to the upper part of the frame)
 *  - at most 1600 px wide, at most 30 fps, about 1.6 Mbit/s H.264
 *  - audio removed (the billboard is always muted)
 *  - a single progressive MP4 with the index at the start ("fast start")
 * Typical result: a 20 MB phone video becomes 4–7 MB with no visible loss on
 * the billboard, and visitors stream far less data.
 */
export const OUTPUT_MAX_WIDTH = 1600
export const OUTPUT_FPS = 30
export const OUTPUT_BITRATE = 1_600_000

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

let support: Promise<boolean> | null = null
/** True when this browser can encode H.264 with WebCodecs. */
export function canOptimizeVideo(): Promise<boolean> {
  if (!support) {
    support =
      typeof window === 'undefined' || typeof (window as Window & { VideoEncoder?: unknown }).VideoEncoder === 'undefined'
        ? Promise.resolve(false)
        : canEncodeVideo('avc', { width: OUTPUT_MAX_WIDTH, height: 496, bitrate: OUTPUT_BITRATE }).catch(() => false)
  }
  return support
}

export interface OptimizeResult {
  file: File
  /** false when the original was kept because conversion would not make it smaller */
  converted: boolean
  originalBytes: number
  width: number
  height: number
}

export interface SourceInfo {
  duration: number
  width: number
  height: number
}

/** Reads duration and dimensions without decoding (works for MP4 and MOV). */
export async function readVideoInfo(file: File): Promise<SourceInfo> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('This file has no video track.')
    const duration = await input.computeDuration()
    return { duration, width: track.displayWidth, height: track.displayHeight }
  } finally {
    input.dispose()
  }
}

export async function optimizeVideo(file: File, onProgress: (p: number) => void, signal?: AbortSignal): Promise<OptimizeResult> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw new Error('This file has no video track.')
  const sw = track.displayWidth
  const sh = track.displayHeight

  // crop to the billboard shape (matches the billboard's own framing)
  let cw = sw
  let ch = sh
  if (sw / sh > SCREEN_ASPECT) cw = Math.round(sh * SCREEN_ASPECT)
  else ch = Math.round(sw / SCREEN_ASPECT)
  const crop = { left: Math.round((sw - cw) / 2), top: Math.round((sh - ch) * 0.44), width: cw, height: ch }

  const width = even(Math.min(OUTPUT_MAX_WIDTH, cw))
  const height = even(width / SCREEN_ASPECT)

  // never raise the frame rate (that would only add duplicate frames)
  const stats = await track.computePacketStats(120).catch(() => null)
  const srcFps = stats?.averagePacketRate ?? OUTPUT_FPS
  const frameRate = Math.min(OUTPUT_FPS, Math.round(srcFps) || OUTPUT_FPS)

  // never encode above the source's own bitrate (light videos would grow)
  const duration = await input.computeDuration().catch(() => 0)
  const sourceBps = duration > 0 ? (file.size * 8) / duration : OUTPUT_BITRATE
  const bitrate = Math.round(Math.min(OUTPUT_BITRATE, Math.max(400_000, sourceBps)))

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const conversion = await Conversion.init({
    input,
    output,
    tracks: 'primary',
    video: { crop, width, height, fit: 'cover', frameRate, codec: 'avc', quality: new Quality({ bitrate, bitrateMode: 'variable' }), keyFrameInterval: 2 },
    audio: { discard: true },
    showWarnings: false,
  })
  if (!conversion.isValid) {
    const reason = conversion.discardedTracks.map((d) => d.reason).join(', ')
    throw new Error(`This video cannot be converted in your browser (${reason || 'unsupported format'}).`)
  }
  conversion.onProgress = (p) => onProgress(Math.min(1, p))
  const abort = () => void conversion.cancel()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    await conversion.execute()
  } finally {
    signal?.removeEventListener('abort', abort)
    input.dispose()
  }
  const buffer = (output.target as BufferTarget).buffer
  if (!buffer) throw new Error('Video conversion produced no output.')
  // an already-light MP4 is kept as it is if conversion would not shrink it
  if (buffer.byteLength >= file.size && /\.(mp4|m4v)$/i.test(file.name)) {
    return { file, converted: false, originalBytes: file.size, width: sw, height: sh }
  }
  const name = file.name.replace(/\.[^.]+$/, '') + '-billboard.mp4'
  return { file: new File([buffer], name, { type: 'video/mp4' }), converted: true, originalBytes: file.size, width, height }
}
