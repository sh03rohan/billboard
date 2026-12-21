import { useRef, useState } from 'react'
import type { PublicSettings } from '../../lib/types'
import { validateMedia } from '../../../supabase/functions/_shared/adRules.ts'
import { MediaError, formatBytes, probeMedia, type ProbedMedia } from './mediaProbe'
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

  const pick = async (file: File | undefined) => {
    if (!file) return
    setLocalError(null)
    // quick size gate before reading anything
    const isVideo = /\.mp4$/i.test(file.name) || file.type === 'video/mp4'
    const maxMb = isVideo ? settings.max_video_mb : settings.max_image_mb
    if (file.size > maxMb * 1024 * 1024) {
      setLocalError(`That file is ${formatBytes(file.size)}. The limit is ${maxMb} MB for ${isVideo ? 'videos' : 'images'}.`)
      return
    }
    setBusy(true)
    try {
      const m = await probeMedia(file)
      const err = validateMedia({ mime: m.mime, bytes: m.bytes, duration_s: m.duration }, settings)
      if (err) {
        URL.revokeObjectURL(m.url)
        if (m.posterUrl) URL.revokeObjectURL(m.posterUrl)
        setLocalError(err)
        return
      }
      onChange(m)
    } catch (e) {
      setLocalError(e instanceof MediaError ? e.message : 'Could not read this file.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const shownError = localError ?? error
  return (
    <div>
      <span className="label">Image or video *</span>
      {media ? (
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
            {media.aspectWarning && <p className="mt-1 text-xs text-ember-300/90">{media.aspectWarning}</p>}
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
            JPG, PNG, WEBP up to {settings.max_image_mb} MB · MP4 (H.264) {settings.min_video_seconds}–{settings.max_video_seconds}s up to{' '}
            {settings.max_video_mb} MB · wide 16:9 or wider looks best
          </span>
        </button>
      )}
      <input
        ref={input}
        type="file"
        className="hidden"
        accept="image/jpeg,image/png,image/webp,video/mp4,.jpg,.jpeg,.png,.webp,.mp4"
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
