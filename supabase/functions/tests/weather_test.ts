import { assertEquals } from 'jsr:@std/assert@1'
import { classifySymbol, summarize } from '../_shared/weatherMap.ts'

Deno.test('MET symbols map to the city weather kinds', () => {
  const k = (s: string) => { const c = classifySymbol(s); return `${c.kind}:${c.rain}` }
  assertEquals(k('clearsky_day'), 'clear:0')
  assertEquals(k('fair_night'), 'partly:0')
  assertEquals(k('partlycloudy_day'), 'partly:0')
  assertEquals(k('cloudy'), 'cloudy:0')
  assertEquals(k('fog'), 'fog:0')
  assertEquals(k('lightrain'), 'rain:0.35')
  assertEquals(k('rainshowers_day'), 'rain:0.65')
  assertEquals(k('heavyrain'), 'rain:1')
  assertEquals(k('lightrainandthunder'), 'thunder:0.5')
  assertEquals(k('heavyrainshowersandthunder_night'), 'thunder:1')
})

Deno.test('summarize picks the step covering now and refines cover', () => {
  const json = {
    properties: {
      timeseries: [
        { time: '2026-12-22T12:00:00Z', data: { instant: { details: { air_temperature: 24.1, cloud_area_fraction: 10, wind_speed: 2 } }, next_1_hours: { summary: { symbol_code: 'clearsky_day' }, details: { precipitation_amount: 0 } } } },
        { time: '2026-12-22T13:00:00Z', data: { instant: { details: { air_temperature: 23.5, cloud_area_fraction: 30, wind_speed: 3 } }, next_1_hours: { summary: { symbol_code: 'lightrain' }, details: { precipitation_amount: 0.4 } } } },
        { time: '2026-12-22T14:00:00Z', data: { instant: { details: { air_temperature: 22 } }, next_1_hours: { summary: { symbol_code: 'cloudy' } } } },
      ],
    },
  }
  const s = summarize(json, new Date('2026-12-22T13:20:00Z'))!
  assertEquals([s.kind, s.rain, s.cover, s.temperature_c, s.precip_mm, s.valid_at], ['rain', 0.35, 0.75, 23.5, 0.4, '2026-12-22T13:00:00Z'])
  assertEquals(summarize({}), null)
  // MET can report 98 % cloud for a "partly cloudy" hour (thin high cloud): keep it partly cloudy
  const hazy = { properties: { timeseries: [{ time: '2026-12-23T05:00:00Z', data: { instant: { details: { cloud_area_fraction: 98 } }, next_1_hours: { summary: { symbol_code: 'partlycloudy_day' } } } }] } }
  assertEquals(summarize(hazy, new Date('2026-12-23T05:10:00Z'))!.cover, 0.6)
})
