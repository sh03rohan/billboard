import { useEffect, useState } from 'react'
import { REVEAL_AT, type BillboardPresenter, type Phase } from '../../billboard/presenter'

/**
 * Shows where the preview is in the presentation cycle, so the submitter
 * understands what the billboard does with their content over time.
 */
export function PhaseTimeline({ presenter, infoSeconds }: { presenter: BillboardPresenter; infoSeconds: number }) {
  const [snap, setSnap] = useState<{ phase: Phase; kind: string; time: number; duration: number }>({ phase: 'empty', kind: 'none', time: 0, duration: 0 })
  useEffect(() => {
    const id = setInterval(() => setSnap({ phase: presenter.currentPhase, ...presenter.playback }), 200)
    return () => clearInterval(id)
  }, [presenter])

  const video = snap.kind === 'video'
  const textFirst = presenter.currentContent?.info_position === 'before'
  const steps = video && textFirst
    ? [
        { key: 'reveal', label: 'Reveals your info first' },
        { key: 'hold', label: `Info holds ${infoSeconds}s` },
        { key: 'outro', label: 'Info clears, video starts' },
        { key: 'video', label: 'Video plays, then info again' },
      ]
    : video
    ? [
        { key: 'video', label: 'Video plays full screen' },
        { key: 'reveal', label: 'Dims and reveals your info' },
        { key: 'hold', label: `Info holds ${infoSeconds}s` },
        { key: 'outro', label: 'Restarts from the top' },
      ]
    : [
        { key: 'still', label: snap.kind === 'image' ? 'Image with slow zoom' : 'Background' },
        { key: 'reveal', label: 'Reveals your info' },
        { key: 'hold', label: `Info holds ${infoSeconds}s` },
        { key: 'outro', label: 'Loops' },
      ]
  const active = steps.findIndex((s) => s.key === snap.phase)
  const progress = video && snap.duration > 0 ? Math.min(1, snap.time / snap.duration) : 0

  return (
    <div className="rounded-2xl border border-white/8 bg-white/[0.02] p-4" aria-live="off">
      <p className="mb-3 text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-white/50">Presentation cycle</p>
      <ol className="grid grid-cols-4 gap-2">
        {steps.map((s, i) => (
          <li key={s.key} className={`rounded-xl border px-3 py-2 text-xs transition ${i === active ? 'border-ember-400/60 bg-ember-400/10 text-white' : 'border-white/8 text-white/45'}`}>
            <span className={`mb-1 block text-[0.65rem] font-extrabold ${i === active ? 'text-ember-300' : 'text-white/35'}`}>{i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
      {video && snap.duration > 0 && (
        <div className="mt-3">
          <div className="relative h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-ember-300 to-ember-500" style={{ width: `${progress * 100}%` }} />
            <div className="absolute inset-y-0 w-0.5 bg-white/70" style={{ left: `${REVEAL_AT * 100}%` }} title="Information reveal starts here" />
          </div>
          <div className="mt-1.5 flex justify-between text-[0.68rem] tabular-nums text-white/40">
            <span>{snap.time.toFixed(1)}s / {snap.duration.toFixed(1)}s</span>
            <span>reveal starts at {(snap.duration * REVEAL_AT).toFixed(1)}s</span>
          </div>
        </div>
      )}
    </div>
  )
}
