import { useEffect, useState } from 'react'
import type { LiveStatus } from '../hooks/useLiveBillboard'
import { ListIcon, MessageIcon, RecenterIcon } from './icons'
import { CityClock } from './CityClock'

export function Hud({
  status,
  connected,
  showHint,
  onRecenter,
  hasSubmissions,
  onOpenSubmissions,
  onOpenWall,
  hidden,
  webgl,
  cityControls = false,
}: {
  status: LiveStatus
  connected: boolean
  showHint: boolean
  onRecenter: () => void
  hasSubmissions: boolean
  onOpenSubmissions: () => void
  onOpenWall: () => void
  hidden: boolean
  webgl: boolean
  /** the Dhaka city shows its own buttons bottom-left: keep the touch hint above them */
  cityControls?: boolean
}) {
  const [touch] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)
  const [hintTimedOut, setHintTimedOut] = useState(false)
  useEffect(() => {
    if (!showHint) return
    const t = setTimeout(() => setHintTimedOut(true), 8000)
    return () => clearTimeout(t)
  }, [showHint])
  const statusLabel =
    status === 'unconfigured'
      ? 'Offline preview'
      : status === 'error'
        ? 'Reconnecting'
        : status === 'loading'
          ? 'Connecting'
          : connected
            ? 'Live'
            : 'Syncing'
  const dot =
    status === 'live' && connected ? 'bg-[#ff3b3b] shadow-[0_0_10px_#ff3b3b]' : status === 'unconfigured' ? 'bg-white/40' : 'bg-ember-400'

  return (
    <div className={`pointer-events-none fixed inset-0 z-20 transition-opacity duration-300 ${hidden ? 'opacity-0' : 'opacity-100'}`}>
      {/* brand */}
      <header
        className="absolute left-0 top-0 flex items-start gap-3 p-4 sm:p-6"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        <div>
          <h1 className="font-display text-[1.65rem] leading-none tracking-[0.06em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)] sm:text-[2rem]">
            Kisu<span className="bg-gradient-to-r from-ember-300 via-ember-500 to-neon-pink bg-clip-text text-transparent">Misu</span>
          </h1>
          <p className="mt-1.5 hidden text-[0.7rem] font-bold uppercase tracking-[0.22em] text-white/60 drop-shadow sm:block">
            Your Moment. Your Billboard.
          </p>
        </div>
      </header>

      {/* status + submissions */}
      <div
        className="pointer-events-auto absolute right-0 top-0 flex items-center gap-1.5 p-4 pr-3 sm:gap-2 sm:p-6"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        {hasSubmissions && (
          <button onClick={onOpenSubmissions} aria-label="My submissions" className="glass flex items-center gap-2 rounded-full px-3 sm:px-3.5 py-2 text-xs font-bold text-white/85 hover:text-white">
            <ListIcon width={14} height={14} /> <span className="hidden sm:inline">My submissions</span>
          </button>
        )}
        {/* phones: on its own line, the first row is full */}
        <button onClick={onOpenWall} aria-label="Message Wall" title="Message Wall" className="glass absolute right-3 top-[calc(100%-0.5rem)] flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold text-white/85 hover:text-white sm:static">
          <MessageIcon width={16} height={16} /> <span className="sm:hidden lg:inline">Message Wall</span>
        </button>
        {webgl && <CityClock />}
        <div className="glass flex items-center gap-2 rounded-full px-3 py-2 text-[0.7rem] sm:px-3.5 font-extrabold uppercase tracking-[0.18em] text-white/80" role="status">
          <span className={`h-2 w-2 rounded-full ${dot} ${status === 'live' && connected ? 'animate-pulse' : ''}`} />
          {statusLabel}
        </div>
      </div>

      {/* bottom-left controls */}
        <div
          className="pointer-events-auto absolute bottom-0 left-0 flex items-center gap-3 p-4 sm:p-6"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          {webgl && <button onClick={onRecenter} className="glass grid h-11 w-11 place-items-center rounded-full text-white/80 hover:text-white" aria-label="Recenter view on the billboard" title="Recenter view">
            <RecenterIcon />
          </button>}
          {webgl && !touch && (
            <p
              className={`hidden text-xs font-semibold text-white/60 transition-opacity duration-700 lg:block ${showHint ? 'opacity-100' : 'opacity-0'}`}
            >
              Drag to look around · Scroll to zoom · Weather: MET Norway
            </p>
          )}
        </div>
      {/* touch screens: centred pill above the bottom controls, gone after the first gesture or 8 s */}
      {webgl && touch && (
        <p
          className={`glass absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold text-white/80 transition-opacity duration-700 ${showHint && !hintTimedOut ? 'opacity-100' : 'opacity-0'}`}
          style={{ bottom: `calc(max(1rem, env(safe-area-inset-bottom)) + ${cityControls ? 10.75 : 4.25}rem)` }}
          aria-hidden={!showHint || hintTimedOut}
        >
          Drag to look around · Pinch to zoom
        </p>
      )}
    </div>
  )
}
