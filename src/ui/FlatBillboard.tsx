import type { BillboardPresenter } from '../billboard/presenter'
import type { TimerSource } from '../scene/Billboard3D'
import { FlatStage } from './FlatStage'

/** Graceful fallback when WebGL is unavailable: the billboard in 2D. */
export function FlatBillboard({ presenter, timer, note }: { presenter: BillboardPresenter; timer: React.RefObject<TimerSource>; note?: string }) {
  return (
    <div className="fixed inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_80%,#5a1f4a_0%,#1a0b1f_45%,#07040a_100%)] px-4">
      <div className="w-full max-w-5xl">
        <div className="rounded-xl border border-white/10 bg-black/60 p-2 shadow-[0_0_80px_-10px_rgba(255,122,26,0.45)] sm:p-3">
          <FlatStage presenter={presenter} timer={timer} />
        </div>
        <p className="mt-4 text-center text-xs text-white/50">
          {note ?? 'Your browser does not support WebGL, so the 3D city is not available. The live billboard is shown in 2D.'}
        </p>
      </div>
    </div>
  )
}
