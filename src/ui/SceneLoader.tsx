import { useEffect, useState } from 'react'

/** Black title card that fades into the city once WebGL is ready. */
export function SceneLoader({ ready }: { ready: boolean }) {
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!ready) return
    const t = setTimeout(() => setGone(true), 1200)
    return () => clearTimeout(t)
  }, [ready])
  if (gone) return null
  return (
    <div
      className={`fixed inset-0 z-50 grid place-items-center bg-ink-950 transition-opacity duration-[1100ms] ${ready ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
      aria-hidden={ready}
    >
      <div className="text-center">
        <div className="font-display text-5xl tracking-[0.08em] text-white sm:text-6xl">
          VICE<span className="text-ember-400">BOARD</span>
        </div>
        <div className="mx-auto mt-5 h-[2px] w-40 overflow-hidden rounded bg-white/10">
          <div className="h-full w-1/2 animate-[loader_1.1s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-ember-400 to-transparent" />
        </div>
        <p className="mt-4 text-[0.7rem] font-bold uppercase tracking-[0.3em] text-white/45">Entering the city</p>
      </div>
      <style>{`@keyframes loader{0%{transform:translateX(-100%)}100%{transform:translateX(200%)}}`}</style>
    </div>
  )
}
