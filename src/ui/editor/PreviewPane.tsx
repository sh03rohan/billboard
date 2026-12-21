import { Suspense, lazy, useState } from 'react'
import type { BillboardPresenter } from '../../billboard/presenter'
import type { TimerSource } from '../../scene/Billboard3D'
import { FlatStage } from '../FlatStage'
import { ReplayIcon } from '../icons'

const Preview3D = lazy(() => import('./Preview3D'))

export function PreviewPane({
  presenter,
  timer,
  canUse3D,
}: {
  presenter: BillboardPresenter
  timer: React.RefObject<TimerSource>
  canUse3D: boolean
}) {
  const [mode, setMode] = useState<'flat' | '3d'>('flat')
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-ember-300">Live preview</p>
          <p className="text-xs text-white/45">Exactly what the billboard will play, including the reveal cycle.</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => presenter.restart()} title="Restart the presentation">
            <ReplayIcon width={13} height={13} /> Replay
          </button>
          <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => presenter.jumpToReveal()} title="Jump to the information reveal">
            Reveal
          </button>
          {canUse3D && (
            <div className="ml-1 flex rounded-full border border-white/12 p-0.5 text-xs font-bold" role="tablist" aria-label="Preview mode">
              {(['flat', '3d'] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={`rounded-full px-3 py-1 transition ${mode === m ? 'bg-ember-400 text-[#1d0c02]' : 'text-white/65 hover:text-white'}`}
                >
                  {m === 'flat' ? 'Flat' : '3D'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="relative flex-1 overflow-hidden rounded-2xl border border-white/10 bg-black/70">
        {mode === 'flat' ? (
          <div className="flex h-full items-center justify-center p-3 sm:p-5">
            <div className="w-full">
              <FlatStage presenter={presenter} timer={timer} />
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 min-h-[240px]">
            <Suspense fallback={<div className="grid h-full place-items-center text-xs text-white/40">Loading 3D preview…</div>}>
              <Preview3D presenter={presenter} timer={timer} />
            </Suspense>
          </div>
        )}
      </div>
      <p className="mt-2 text-[0.7rem] text-white/40">
        The amber <span className="text-ember-300">Last Updated</span> timer is always visible and restarts at 00 the moment your ad goes live.
      </p>
    </div>
  )
}
