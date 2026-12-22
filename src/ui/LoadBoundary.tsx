import { Component, type ReactNode } from 'react'

/**
 * Keeps a failure in one part of the page (usually a file that could not be
 * downloaded) inside that part, so the rest - EDIT BANNER, the timer - keeps working.
 */
export class LoadBoundary extends Component<{ fallback: ReactNode; onError?: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('Part of the page failed to load:', error)
    this.props.onError?.(error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** Small notice with a reload button, for use as a LoadBoundary fallback. */
export function LoadFailed({ what, className = '' }: { what: string; className?: string }) {
  return (
    <div role="alert" className={`glass mx-auto max-w-sm space-y-3 rounded-2xl p-4 text-center text-sm text-white/75 ${className}`}>
      <p>{what} couldn’t load, probably because the connection was interrupted.</p>
      <button className="btn-primary w-full" onClick={() => window.location.reload()}>
        Retry
      </button>
    </div>
  )
}
