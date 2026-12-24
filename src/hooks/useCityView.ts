import { useCallback, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export type CityView = 'city' | 'create' | 'submissions' | 'wall'
const PATHS: Record<CityView, string> = { city: '/', create: '/create', submissions: '/submissions', wall: '/wall' }
const HOME_TITLE = document.title
const TITLES: Record<CityView, string> = {
  city: HOME_TITLE,
  create: 'Create your ad · KisuMisu',
  submissions: 'My submissions · KisuMisu',
  wall: 'Message Wall · KisuMisu',
}

/** Kept in the history entry, so it also survives a refresh. */
export interface CityState {
  /** shown over the 3D city */
  city?: boolean
  /** the entry before this one is the city itself */
  back?: boolean
}

/** Address of a view; options such as ?quality=low stay, one-time ones don't. */
function address(view: CityView, ad?: string | null) {
  const q = new URLSearchParams(window.location.search)
  for (const k of ['ad', 'payment']) q.delete(k)
  if (ad) q.set('ad', ad)
  return { pathname: PATHS[view], search: q.size ? `?${q}` : '' }
}

/**
 * What is open over the city, taken from the address: every view has its own,
 * so refresh, back and sharing a link do what people expect.
 */
export function useCityView() {
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const path = pathname.replace(/\/+$/, '') || '/'
  const view = (Object.keys(PATHS) as CityView[]).find((v) => PATHS[v] === path) ?? 'city'
  const back = !!(state as CityState | null)?.back

  useEffect(() => {
    document.title = TITLES[view]
  }, [view])

  /** From the city: a new entry. From another view: takes its place, so closing always leads to the city. */
  const open = useCallback(
    (to: CityView, ad?: string | null) => {
      const next: CityState = { city: true, back: view === 'city' || back }
      void navigate(address(to, ad), { replace: view !== 'city', state: next })
    },
    [navigate, view, back],
  )
  const close = useCallback(() => {
    if (view === 'city') return
    if (back) void navigate(-1)
    else void navigate(address('city'), { replace: true })
  }, [navigate, view, back])

  return { view, ad: view === 'create' ? new URLSearchParams(search).get('ad') : null, open, close }
}
