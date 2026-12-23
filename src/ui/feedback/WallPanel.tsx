import { CloseIcon } from '../icons'
import { MessageWall } from './MessageWall'
import { closeDialog, ModalDialog } from './ModalDialog'

/** The message wall over the city, so the 3D scene does not have to load again. */
export default function WallPanel({ onClose }: { onClose: () => void }) {
  return (
    <ModalDialog labelledBy="wall-title" onClose={onClose} className="m-auto h-dvh max-h-dvh w-full max-w-3xl overflow-y-auto p-5 animate-rise sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:rounded-3xl sm:p-7">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 id="wall-title" className="font-display text-2xl tracking-wide text-white sm:text-3xl">Message Wall</h1>
          <p className="mt-1 text-sm text-white/55">Kind words from people who put their moment on the billboard.</p>
        </div>
        <button type="button" autoFocus onClick={closeDialog} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close">
          <CloseIcon />
        </button>
      </div>
      <MessageWall />
    </ModalDialog>
  )
}
