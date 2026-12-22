import { useEffect, useState } from 'react'
import { getDayLook, subscribeDayLook, type DayLook } from './dayCycle'

/** The city's current time-of-day look; re-renders when it changes (about every 20 s). */
export function useDayLook(): DayLook {
  const [l, setL] = useState(getDayLook)
  useEffect(() => subscribeDayLook(setL), [])
  return l
}

/** Runs `fn` now and on every time-of-day update, without re-rendering. */
export function useDayLookEffect(fn: (l: DayLook) => void, deps: unknown[] = []) {
  useEffect(() => {
    fn(getDayLook())
    return subscribeDayLook(fn)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
