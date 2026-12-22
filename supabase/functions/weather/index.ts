// weather — keeps the city's weather in step with Dhaka's real weather.
//
// Called every 15 minutes by pg_cron (header x-cleanup-secret). Fetches MET
// Norway's Locationforecast for Dhaka only when the previous answer has
// expired (MET's Expires / If-Modified-Since rules), and stores a small
// summary for visitors (get_weather()). Data: MET Norway, CC BY 4.0.
//
// POST {}               normal run
// POST { "force": true } fetch even if the stored data has not expired
import { handle, json, HttpError, requireEnv } from '../_shared/http.ts'
import { serviceClient } from '../_shared/supabase.ts'
import { summarize } from '../_shared/weatherMap.ts'

const URL_DHAKA = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=23.81&lon=90.41'
// MET requires an identifying User-Agent with a way to reach the owner
const USER_AGENT = Deno.env.get('WEATHER_USER_AGENT') ?? 'viceboard/1.0 (+https://viceboard.vercel.app)'

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(
  handle(async (req) => {
    if (!timingSafeEqual(req.headers.get('x-cleanup-secret') ?? '', requireEnv('CLEANUP_SECRET'))) throw new HttpError(401, 'Unauthorized.')
    const body = await req.json().catch(() => ({}))
    const db = serviceClient()
    const st = await db.rpc('weather_fetch_state')
    if (st.error) throw new Error(st.error.message)
    const state = (st.data ?? {}) as { expires_at?: string | null; last_modified?: string | null }
    if (!body?.force && state.expires_at && new Date(state.expires_at).getTime() > Date.now()) {
      return json(req, { skipped: 'not expired yet', expires_at: state.expires_at })
    }

    const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'application/json' }
    if (state.last_modified && !body?.force) headers['If-Modified-Since'] = state.last_modified
    let res: Response
    try {
      res = await fetch(Deno.env.get('WEATHER_URL') ?? URL_DHAKA, { headers, signal: AbortSignal.timeout(15_000) })
    } catch (e) {
      throw new HttpError(502, `Weather service unreachable: ${(e as Error).message}`)
    }
    const expires = res.headers.get('expires')
    const meta = {
      expires_at: expires ? new Date(expires).toISOString() : new Date(Date.now() + 30 * 60_000).toISOString(),
      last_modified: res.headers.get('last-modified') ?? undefined,
    }
    if (res.status === 304) {
      const r = await db.rpc('record_weather', { p: meta })
      if (r.error) throw new Error(r.error.message)
      return json(req, { unchanged: true, ...meta })
    }
    if (!res.ok) throw new HttpError(502, `Weather service answered ${res.status}`)
    const summary = summarize(await res.json())
    if (!summary) throw new HttpError(502, 'Weather data had no forecast steps.')
    const r = await db.rpc('record_weather', { p: { ...summary, ...meta } })
    if (r.error) throw new Error(r.error.message)
    return json(req, { updated: true, ...summary })
  }),
)
