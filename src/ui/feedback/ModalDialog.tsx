import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'

/** For buttons inside the dialog: closing natively gives focus back to where it was. */
// eslint-disable-next-line react/only-export-components
export const closeDialog = (e: MouseEvent<HTMLElement>) => e.currentTarget.closest('dialog')?.close()

/** Native modal: the browser handles focus, Esc / back gesture and stacking above other panels. */
export function ModalDialog({ labelledBy, className, onCancel, onClose, children }: {
  labelledBy: string
  className: string
  /** return true to keep the dialog open */
  onCancel?: () => boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      className={`glass modal text-[#f4ecf3] ${className}`}
      // panels underneath listen for Esc and Tab on the page
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        if (onCancel?.()) e.preventDefault()
      }}
      onClose={onClose}
    >
      {children}
    </dialog>
  )
}
