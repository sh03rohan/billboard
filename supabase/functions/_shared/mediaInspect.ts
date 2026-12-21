// Server-side inspection of uploaded media. The browser's own claims
// (type, duration, size) are never trusted: this reads the actual bytes.
import { createFile } from 'npm:mp4box@2.6.0'

export interface VideoFacts {
  durationS: number
  width: number
  height: number
  codec: string
  kbps: number
  fragmented: boolean
  encrypted: boolean
}

/** First bytes → real type, regardless of the declared mime or file name. */
export function sniffType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | null {
  const a = (s: number, e: number) => String.fromCharCode(...bytes.slice(s, e))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && a(1, 4) === 'PNG') return 'image/png'
  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WEBP') return 'image/webp'
  if (a(4, 8) === 'ftyp') return 'video/mp4'
  return null
}

/** Parses an MP4 (progressive or fragmented) and returns its video facts. */
export function inspectMp4(data: ArrayBuffer): VideoFacts | null {
  const file = createFile()
  // deno-lint-ignore no-explicit-any
  let info: any = null
  file.onReady = (i: unknown) => (info = i)
  file.onError = () => {}
  const buf = data as ArrayBuffer & { fileStart: number }
  buf.fileStart = 0
  try {
    file.appendBuffer(buf)
    file.flush()
  } catch {
    return null
  }
  if (!info) return null
  const v = info.videoTracks?.[0]
  if (!v) return null
  const fragDur = info.fragment_duration ? Number(info.fragment_duration.num) / Number(info.fragment_duration.den) : 0
  const durationS = info.duration > 0 ? info.duration / info.timescale : v.duration > 0 ? v.duration / v.timescale : fragDur
  const kbps = v.bitrate > 0 ? v.bitrate / 1000 : durationS > 0 ? (data.byteLength * 8) / durationS / 1000 : 0
  return {
    durationS,
    width: v.video?.width ?? v.track_width ?? 0,
    height: v.video?.height ?? v.track_height ?? 0,
    codec: String(v.codec ?? ''),
    kbps: Math.round(kbps),
    fragmented: !!info.isFragmented,
    encrypted: !!info.isEncrypted || /^(encv|enca)/.test(String(v.codec ?? '')),
  }
}

export interface VideoLimits {
  min_video_seconds: number
  max_video_seconds: number
  max_video_kbps: number
}

/** Returns a user-facing problem description, or null when the video is acceptable. */
export function videoProblem(f: VideoFacts | null, limits: VideoLimits): string | null {
  if (!f) return 'The video file could not be read. Please export it as MP4 (H.264).'
  if (f.encrypted) return 'Protected (DRM) videos cannot be shown on the billboard.'
  if (!/^avc[13]/.test(f.codec)) return 'The video must use H.264 (AVC) so it plays on every phone. Please re-export it as MP4 (H.264).'
  if (!(f.durationS > 0)) return 'Could not read the video duration.'
  if (f.durationS < limits.min_video_seconds) return `The video must be at least ${limits.min_video_seconds} seconds long.`
  if (f.durationS > limits.max_video_seconds + 0.5) return `The video must be ${limits.max_video_seconds} seconds or shorter.`
  if (f.width > 4096 || f.height > 4096) return 'The video resolution is too large (maximum 4096 pixels).'
  if (f.kbps > limits.max_video_kbps)
    return `The video bitrate is too high (${(f.kbps / 1000).toFixed(1)} Mbit/s, maximum ${(limits.max_video_kbps / 1000).toFixed(1)} Mbit/s). Please export at a lower quality or use a browser that can optimise it automatically (Chrome, Edge or Safari).`
  return null
}
