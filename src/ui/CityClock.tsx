import { useEffect, useState } from 'react'
import { cityNow, dhakaClock, getDayLook, namedTime, subscribeDayLook } from '../scene/dayCycle'

const ICON: Record<string, string> = { night: '🌙', dawn: '🌅', morning: '☀️', noon: '☀️', afternoon: '☀️', golden: '🌇', dusk: '🌆' }
const WEATHER_ICON: Record<string, (night: boolean) => string> = {
  partly: (n) => (n ? '☁️' : '⛅'),
  cloudy: () => '☁️',
  fog: () => '🌫️',
  rain: () => '🌧️',
  thunder: () => '⛈️',
}
const WEATHER_NAME: Record<string, string> = { clear: 'clear', partly: 'partly cloudy', cloudy: 'cloudy', fog: 'fog', rain: 'rain', thunder: 'thunderstorm' }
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
  const l = getDayLook()
  const phase = l.phase
  const time = namedTime ? NAME[phase] : dhakaClock(cityNow())
  const night = phase === 'night' || phase === 'dusk'
  const sky = WEATHER_ICON[l.weather]?.(night) ?? ICON[phase]
  const temp = l.temperatureC == null ? null : `${Math.round(l.temperatureC)}°`
  return (
    <div
      className="glass flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.7rem] font-bold tracking-wide text-white/80"
      title={`${NAME[phase]} · ${WEATHER_NAME[l.weather]} in Dhaka. The city follows Dhaka's real time of day and weather. Weather data: MET Norway (CC BY 4.0).`}
      aria-label={`Dhaka time ${time}, ${NAME[phase]}, ${WEATHER_NAME[l.weather]}${temp ? `, ${temp}C` : ''}`}
    >
      <span aria-hidden>{l.weather === 'clear' ? ICON[phase] : sky}</span>
      <span className="hidden sm:inline">Dhaka ·</span>
      <span className="tabular-nums">{time}</span>
      {temp && <span className="tabular-nums text-white/60">· {temp}</span>}
    </div>
  )
}
