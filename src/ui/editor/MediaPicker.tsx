import { useRef, useState } from 'react'
import type { PublicSettings } from '../../lib/types'
import { validateMedia } from '../../../supabase/functions/_shared/adRules.ts'
import { MediaError, formatBytes, probeMedia, releaseMedia, type ProbedMedia } from './mediaProbe'
// the video converter (Mediabunny) is only downloaded when a video is picked
const loadOptimizer = () => import('./optimizeVideo')

/** Largest source video accepted when it will be converted in the browser. */
const MAX_SOURCE_MB = 500
import { TrashIcon, UploadIcon } from '../icons'

export function MediaPicker({
  media,
  onChange,
  settings,
  error,
}: {
  media: ProbedMedia | null
  onChange: (m: ProbedMedia | null) => void
  settings: PublicSettings
  error?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)

  const [optimizing, setOptimizing] = useState<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const finishWith = async (file: File, optimizedFrom?: number) => {
    const m = await probeMedia(file)
    m.optimizedFrom = optimizedFrom
    const err = validateMedia({ mime: m.mime, bytes: m.bytes, duration_s: m.duration }, settings)
    if (err) {
      releaseMedia(m)
      setLocalError(err)
      return
    }
    onChange(m)
  }

  const pick = async (file: File | undefined) => {
    if (!file) return
    setLocalError(null)
    const isVideo = /\.(mp4|mov|m4v)$/i.test(file.name) || /^video\//.test(file.type)
    const optimizer = isVideo ? await loadOptimizer().catch(() => null) : null
    const canOpt = !!optimizer && (await optimizer.canOptimizeVideo())
    // a convertible video may be large: it is shrunk before upload
    const maxMb = !isVideo ? settings.max_image_mb : canOpt ? MAX_SOURCE_MB : settings.max_video_mb
    if (file.size > maxMb * 1024 * 1024) {
      setLocalError(`That file is ${formatBytes(file.size)}. The limit is ${maxMb} MB for ${isVideo ? 'videos' : 'images'}.`)
      return
    }
    if (isVideo && !canOpt && !/\.(mp4|m4v)$/i.test(file.name) && file.type !== 'video/mp4') {
      setLocalError('This browser cannot convert MOV files. Please upload an MP4, or use Chrome, Edge or Safari.')
      return
    }
    setBusy(true)
    try {
      if (!canOpt) {
        await finishWith(file)
        return
      }
      // 1) check duration before spending time converting
      const info = await optimizer!.readVideoInfo(file)
      const durErr = validateMedia({ mime: 'video/mp4', bytes: 1, duration_s: info.duration }, settings)
      if (durErr) {
        setLocalError(durErr)
        return
      }
      // 2) convert in the browser
      abortRef.current = new AbortController()
      setOptimizing(0)
      let optimized: File
      let converted = true
      try {
        const r = await optimizer!.optimizeVideo(file, (p) => setOptimizing(p), abortRef.current.signal)
        optimized = r.file
        converted = r.converted
      } catch (e) {
        if (abortRef.current.signal.aborted) {
          setLocalError('Video optimisation cancelled.')
          return
        }
        // conversion failed (unusual codec, low memory…): fall back to the original if it qualifies
        console.warn('[viceboard] optimisation failed, using original', e)
        if (file.size <= settings.max_video_mb * 1024 * 1024 && /\.(mp4|m4v)$/i.test(file.name)) {
          await finishWith(file)
          return
        }
        throw new MediaError((e as Error).message || 'This video could not be converted.')
      } finally {
        setOptimizing(null)
      }
      await finishWith(optimized, converted ? file.size : undefined)
    } catch (e) {
      setLocalError(e instanceof MediaError ? e.message : (e as Error)?.message || 'Could not read this file.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const shownError = localError ?? error
  return (
    <div>
      <span className="label">Image or video *</span>
      {optimizing !== null ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4" aria-live="polite">
          <div className="flex justify-between text-xs font-bold text-white/75">
            <span>Optimising your video for the billboard…</span>
            <span className="tabular-nums">{Math.round(optimizing * 100)}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-ember-300 to-ember-500 transition-[width] duration-200" style={{ width: `${optimizing * 100}%` }} />
          </div>
          <p className="mt-2 text-[0.7rem] text-white/45">Happens on your device: cropped to the billboard shape and compressed, so it uploads and plays faster.</p>
          <button type="button" className="btn-ghost mt-2 !py-1.5 text-xs" onClick={() => abortRef.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : media ? (
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-black">
            <img src={media.kind === 'video' ? media.posterUrl! : media.url} alt="" className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{media.file.name}</p>
            <p className="text-xs text-white/50">
              {media.kind === 'video' ? `MP4 video · ${media.duration!.toFixed(1)}s` : media.mime.replace('image/', '').toUpperCase()} ·{' '}
              {media.width}×{media.height} · {formatBytes(media.bytes)}
            </p>
            {media.optimizedFrom ? (
              <p className="mt-1 text-xs text-emerald-300/90">
                Optimised for the billboard: {formatBytes(media.optimizedFrom)} → {formatBytes(media.bytes)}, cropped to the billboard shape
              </p>
            ) : (
              media.aspectWarning && <p className="mt-1 text-xs text-ember-300/90">{media.aspectWarning}</p>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => input.current?.click()}>
              Replace
            </button>
            <button type="button" className="inline-flex items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs text-white/50 hover:text-rose-300" onClick={() => onChange(null)}>
              <TrashIcon width={13} height={13} /> Remove
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            void pick(e.dataTransfer.files[0])
          }}
          className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-7 text-center transition ${
            drag ? 'border-ember-400 bg-ember-400/10' : 'border-white/20 bg-white/[0.02] hover:border-white/35 hover:bg-white/[0.04]'
          }`}
          aria-describedby="media-help"
        >
          <span className="grid h-10 w-10 place-items-center rounded-full bg-ember-400/15 text-ember-300">
            <UploadIcon />
          </span>
          <span className="text-sm font-bold text-white">{busy ? 'Reading file…' : 'Drop a file or click to upload'}</span>
          <span id="media-help" className="text-xs text-white/45">
            JPG, PNG, WEBP up to {settings.max_image_mb} MB · MP4 or MOV video {settings.min_video_seconds}–{settings.max_video_seconds}s (optimised automatically) · wide 16:9 or wider looks best{settings.billboard_mode === 'rotation' && ` · ads take turns: images show for ${settings.rotation_image_seconds} s, videos for up to ${settings.rotation_video_seconds} s`}
          </span>
        </button>
      )}
      <input
        ref={input}
        type="file"
        className="hidden"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.jpg,.jpeg,.png,.webp,.mp4,.mov,.m4v"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {shownError && (
        <p className="mt-2 text-xs text-rose-300" role="alert">
          {shownError}
        </p>
      )}
    </div>
  )
}
