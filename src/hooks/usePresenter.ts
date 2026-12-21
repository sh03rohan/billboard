import { useEffect, useState } from 'react'
import { BillboardPresenter } from '../billboard/presenter'

/**
 * Owns a BillboardPresenter for the lifetime of a component. Created inside
 * an effect (not useMemo) so React StrictMode's mount → unmount → mount
 * cycle can never leave the component holding a disposed presenter.
 */
export function usePresenter(reducedMotion: boolean): BillboardPresenter | null {
  const [presenter, setPresenter] = useState<BillboardPresenter | null>(null)
  useEffect(() => {
    const p = new BillboardPresenter({ reducedMotion })
    setPresenter(p)
    if (import.meta.env.DEV) (window as unknown as { __vbPresenters?: BillboardPresenter[] }).__vbPresenters = [
      ...((window as unknown as { __vbPresenters?: BillboardPresenter[] }).__vbPresenters ?? []).filter((x) => x !== p),
      p,
    ]
    return () => {
      p.dispose()
      setPresenter((cur) => (cur === p ? null : cur))
    }
  }, [reducedMotion])
  return presenter
}
