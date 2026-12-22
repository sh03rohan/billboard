import { useEffect, useState } from 'react'
import { cityNow, dhakaClock, getDayLook, namedTime, subscribeDayLook } from '../scene/dayCycle'

const ICON: Record<string, string> = { night: '🌙', dawn: '🌅', morning: '☀️', noon: '☀️', afternoon: '☀️', golden: '🌇', dusk: '🌆' }
const NAME: Record<string, string> = { night: 'Night', dawn: 'Dawn', morning: 'Morning', noon: 'Midday', afternoon: 'Afternoon', golden: 'Golden hour', dusk: 'Dusk' }

/** "🌙 Dhaka · 9:40 PM": the city follows Dhaka's real time of day. */
export function CityClock() {
  const [, tick] = useState(0)
  useEffect(() => {
    const unsub = subscribeDayLook(() => tick((n) => n + 1))
    // keep the minutes current between look updates
    const t = setInterval(() => tick((n) => n + 1), 15_000)
    return () => {
      unsub()
      clearInterval(t)
    }
  }, [])
  const phase = getDayLook().phase
  const time = namedTime ? NAME[phase] : dhakaClock(cityNow())
  return (
    <div
      className="glass flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.7rem] font-bold tracking-wide text-white/80"
      title={`${NAME[phase]} in Dhaka. The city follows Dhaka's real time of day.`}
      aria-label={`Dhaka time ${time}, ${NAME[phase]}`}
    >
      <span aria-hidden>{ICON[phase]}</span>
      <span className="hidden sm:inline">Dhaka ·</span>
      <span className="tabular-nums">{time}</span>
    </div>
  )
}
