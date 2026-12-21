import { Suspense, lazy, useState } from 'react'
import type { BillboardPresenter } from '../../billboard/presenter'
import type { TimerSource } from '../../scene/Billboard3D'
import { FlatStage } from '../FlatStage'
import { ReplayIcon } from '../icons'
import { PhaseTimeline } from './PhaseTimeline'

const Preview3D = lazy(() => import('./Preview3D'))

export function PreviewPane({
  presenter,
  timer,
  canUse3D,
  infoSeconds,
}: {
  presenter: BillboardPresenter
  timer: React.RefObject<TimerSource>
  canUse3D: boolean
  infoSeconds: number
}) {
  const [mode, setMode] = useState<'flat' | '3d'>('flat')
  return (
    <div className="flex flex-col lg:h-full">
      <div className="mb-2 flex items-center justify-between gap-2 sm:mb-3 sm:flex-wrap">
        <div>
          <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-ember-300">Live preview</p>
          <p className="hidden text-xs text-white/45 sm:block">Exactly what the billboard will play, including the reveal cycle.</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs sm:!px-3" onClick={() => presenter.restart()} title="Restart the presentation" aria-label="Replay">
            <ReplayIcon width={13} height={13} /> <span className="hidden sm:inline">Replay</span>
          </button>
          <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs sm:!px-3" onClick={() => presenter.jumpToReveal()} title="Jump to the information reveal">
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
      {mode === 'flat' ? (
        <>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-black/70 p-1.5 sm:rounded-2xl sm:p-4">
            <FlatStage presenter={presenter} timer={timer} />
          </div>
          {/* uses the room under the preview on desktop; hidden on phones to keep the sticky preview compact */}
          <div className="mt-4 hidden lg:block">
            <PhaseTimeline presenter={presenter} infoSeconds={infoSeconds} />
          </div>
        </>
      ) : (
        <div className="relative h-[230px] overflow-hidden rounded-2xl border border-white/10 bg-black/70 sm:h-[320px] lg:h-auto lg:min-h-[320px] lg:flex-1">
          <div className="absolute inset-0">
            <Suspense fallback={<div className="grid h-full place-items-center text-xs text-white/40">Loading 3D preview…</div>}>
              <Preview3D presenter={presenter} timer={timer} />
            </Suspense>
          </div>
        </div>
      )}
      <p className="mt-2 hidden text-[0.7rem] text-white/40 sm:block">
        The amber <span className="text-ember-300">Last Updated</span> timer is always visible and restarts at 00 the moment your ad goes live.
      </p>
    </div>
  )
}
