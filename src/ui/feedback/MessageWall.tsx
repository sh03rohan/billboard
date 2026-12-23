import { useEffect, useState } from 'react'
import { fetchMessageWall, ratingOf, type WallMessage } from '../../lib/feedback'

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** Approved messages from advertisers, newest first. */
export function MessageWall() {
  const [items, setItems] = useState<WallMessage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stop = false
    setFailed(false)
    fetchMessageWall()
      .then((m) => !stop && setItems(m))
      .catch(() => !stop && setFailed(true))
    return () => {
      stop = true
    }
  }, [attempt])

  if (failed)
    return (
      <div className="py-10 text-center text-sm text-white/65" role="alert">
        <p>The messages couldn’t load.</p>
        <button type="button" className="btn-ghost mt-3" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
      </div>
    )
  if (!items) return <p className="py-10 text-center text-sm text-white/50" role="status">Loading messages…</p>
  if (!items.length)
    return (
      <div className="py-12 text-center">
        <p className="text-4xl" aria-hidden="true">💬</p>
        <p className="mt-3 font-bold text-white">No messages yet</p>
        <p className="mx-auto mt-1 max-w-xs text-sm text-white/55">Put your moment on the billboard and be the first to leave one.</p>
      </div>
    )
  return (
    <ul className="gap-3 sm:columns-2 sm:gap-4">
      {items.map((m) => {
        const r = ratingOf(m.rating)
        return (
          <li key={m.id} className="mb-3 break-inside-avoid rounded-2xl border border-white/10 bg-white/[0.04] p-4 sm:mb-4">
            <p className="text-xs font-bold text-ember-300">
              <span aria-hidden="true" className="mr-1.5 text-base">{r.emoji}</span>
              {r.label}
            </p>
            <p className="mt-2 whitespace-pre-line text-[0.95rem] leading-relaxed text-white/90 [overflow-wrap:anywhere]">{m.message}</p>
            <p className="mt-3 text-xs text-white/50 [overflow-wrap:anywhere]">
              <span className="font-bold text-white/70">{m.name || 'Anonymous'}</span> · {day(m.date)}
            </p>
          </li>
        )
      })}
    </ul>
  )
}
