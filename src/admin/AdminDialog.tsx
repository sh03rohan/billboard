import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'

interface DialogOptions {
  title: string
  message?: ReactNode
  confirmLabel?: string
  danger?: boolean
  /** Ask for text (a reason / note). */
  input?: { label: string; placeholder?: string; required?: boolean; multiline?: boolean }
  /** Require the user to type this exact word to enable the confirm button. */
  typeToConfirm?: string
}

type Resolver = (value: string | null) => void

interface DialogApi {
  /** Resolves true when confirmed, false when cancelled. */
  confirm: (o: DialogOptions) => Promise<boolean>
  /** Resolves the entered text, or null when cancelled. */
  ask: (o: DialogOptions & { input: NonNullable<DialogOptions['input']> }) => Promise<string | null>
}

const Ctx = createContext<DialogApi | null>(null)

export function useAdminDialog(): DialogApi {
  const api = useContext(Ctx)
  if (!api) throw new Error('useAdminDialog must be used inside <AdminDialogProvider>')
  return api
}

/** Styled, accessible replacement for window.prompt / window.confirm. */
export function AdminDialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ opts: DialogOptions; resolve: Resolver } | null>(null)

  const open = useCallback((opts: DialogOptions) => new Promise<string | null>((resolve) => setState({ opts, resolve })), [])
  const api: DialogApi = {
    confirm: async (o) => (await open(o)) !== null,
    ask: (o) => open(o),
  }

  const close = (value: string | null) => {
    state?.resolve(value)
    setState(null)
  }

  return (
    <Ctx.Provider value={api}>
      {children}
      {state && <DialogView opts={state.opts} onClose={close} />}
    </Ctx.Provider>
  )
}

function DialogView({ opts, onClose }: { opts: DialogOptions; onClose: (v: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, opts.input ? '#admin-dialog-input' : opts.typeToConfirm ? '#admin-dialog-word' : undefined)
  const [text, setText] = useState('')
  const [word, setWord] = useState('')
  const textOk = !opts.input?.required || text.trim().length > 0
  const wordOk = !opts.typeToConfirm || word === opts.typeToConfirm
  const ok = textOk && wordOk
  const submit = () => ok && onClose(opts.input ? text.trim() : 'ok')

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-ink-950/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose(null)}
      onKeyDown={(e) => e.key === 'Escape' && onClose(null)}
    >
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="admin-dialog-title" tabIndex={-1} className="glass w-full max-w-md rounded-2xl p-5 animate-rise">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <h2 id="admin-dialog-title" className={`text-lg font-extrabold ${opts.danger ? 'text-rose-200' : 'text-white'}`}>
            {opts.title}
          </h2>
          {opts.message && <div className="mt-2 text-sm text-white/65">{opts.message}</div>}
          {opts.input && (
            <div className="mt-4">
              <label className="label" htmlFor="admin-dialog-input">
                {opts.input.label}
                {opts.input.required ? ' *' : ''}
              </label>
              {opts.input.multiline ? (
                <textarea id="admin-dialog-input" rows={3} className="field resize-none" placeholder={opts.input.placeholder} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
              ) : (
                <input id="admin-dialog-input" className="field" placeholder={opts.input.placeholder} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
              )}
            </div>
          )}
          {opts.typeToConfirm && (
            <div className="mt-4">
              <label className="label" htmlFor="admin-dialog-word">
                Type {opts.typeToConfirm} to confirm
              </label>
              <input id="admin-dialog-word" className="field font-mono" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
            </div>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => onClose(null)}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!ok}
              className={opts.danger ? 'btn-ghost !border-rose-400/50 !bg-rose-500/15 !text-rose-200 disabled:opacity-40' : 'btn-primary'}
            >
              {opts.confirmLabel ?? 'Confirm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
