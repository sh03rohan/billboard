import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { MessageWall } from './MessageWall'

/** /wall — the message wall as its own page, for sharing. */
export default function WallPage() {
  useEffect(() => {
    document.title = 'Message Wall · KisuMisu'
  }, [])
  return (
    <main className="min-h-full bg-[radial-gradient(ellipse_at_top,#3a1a2a_0%,#0b0610_60%)] px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-3xl">
        <Link to="/" className="font-display text-3xl tracking-[0.06em] text-white">
          Kisu<span className="text-ember-400">Misu</span>
        </Link>
        <h1 className="mt-6 text-2xl font-extrabold text-white">Message Wall</h1>
        <p className="mb-6 mt-1 text-sm text-white/60">Kind words from people who put their moment on the billboard.</p>
        <MessageWall />
        <p className="mt-8 text-center">
          <Link to="/" className="btn-primary">See the billboard</Link>
        </p>
      </div>
    </main>
  )
}
