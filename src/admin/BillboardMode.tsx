import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { upcomingTurns } from '../lib/rotation'
import { serverNow } from '../lib/time'
import type { BillboardMode, LiveBillboard, PublicSettings } from '../lib/types'
import { useAdminDialog } from './AdminDialog'
import { removeAd, setBillboardMode, type AdminAd } from './adminApi'

type Run = (label: string, fn: () => Promise<unknown>) => Promise<void>

const plural = (n: number) => (n === 1 ? '1 ad' : `${n} ads`)
export const isPaused = (ad: AdminAd, live: LiveBillboard | null) =>
  live?.mode !== 'rotation' && ad.status === 'published' && !!ad.slot_remaining && ad.id !== live?.advertisement?.id

/** Switches between "new ad replaces the live one" and "live ads take turns". */
export function ModeSwitch({ settings, live, ads, run, onChanged }: { settings: PublicSettings; live: LiveBillboard | null; ads: AdminAd[]; run: Run; onChanged: (s: PublicSettings) => void }) {
  const dialog = useAdminDialog()
  const mode: BillboardMode = settings.billboard_mode ?? 'single'
  const inLine = ads.filter((a) => a.status === 'published').length
  const paused = ads.filter((a) => isPaused(a, live)).length

  const change = async (to: BillboardMode) => {
    if (to === mode) return
    const ok = await dialog.confirm(
      to === 'rotation'
        ? {
            title: 'Switch to rotation?',
            message: (
              <>
                From now on new ads join the line instead of replacing the live one.{' '}
                {live?.advertisement ? <>“{live.advertisement.title}” starts the line. </> : null}
                {paused ? <>{plural(paused)} paused earlier continue with the time they had left. </> : null}
                Ads that were already replaced do not come back. Visitors see the change without reloading.
              </>
            ),
            confirmLabel: 'Switch to rotation',
          }
        : {
            title: 'Switch to single ad?',
            message: (
              <>
                Only the newest ad stays on the billboard, until a new one replaces it.{' '}
                {inLine > 1 ? <>The other {plural(inLine - 1)} are paused, not deleted, and their time stands still until you switch back. </> : null}
                Visitors see the change without reloading.
              </>
            ),
            confirmLabel: 'Switch to single',
          },
    )
    if (ok) void run(to === 'rotation' ? 'Rotation is on' : 'Single ad mode is on', async () => onChanged(await setBillboardMode(to)))
  }

  const option = (value: BillboardMode, title: string, text: string) => (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 text-sm transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ember-400 ${
        mode === value ? 'border-ember-400 bg-ember-400/15' : 'border-white/10 bg-white/[0.03] hover:border-white/25'
      }`}
    >
      <input type="radio" name="billboard-mode" value={value} checked={mode === value} onChange={() => void change(value)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#ff9a2e]" />
      <span>
        <b className="text-white">{title}</b>
        <span className="mt-0.5 block text-xs text-white/60">{text}</span>
      </span>
    </label>
  )
  return (
    <fieldset className="glass mb-4 rounded-2xl p-5">
      <legend className="float-left mb-3 w-full font-bold text-white">Billboard mode</legend>
      <div className="clear-both grid gap-3 sm:grid-cols-2">
        {option('single', 'Single ad', 'A new ad replaces the live one, which stays until then.')}
        {option('rotation', 'Rotation', `Live ads take turns, person by person. Each stays in line for ${settings.rotation_hours ?? 24} hours.`)}
      </div>
      {paused > 0 && <p className="mt-3 text-xs text-white/60">{plural(paused)} from the last rotation {paused === 1 ? 'is' : 'are'} paused. They continue when rotation is on again.</p>}
    </fieldset>
  )
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Rotation mode: every ad in line, in the order they come up. */
export function LinePanel({ live, session, run }: { live: LiveBillboard; session: Session; run: Run }) {
  const dialog = useAdminDialog()
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const line = live.rotation
  if (!line?.ads.length) return <p className="glass rounded-2xl p-5 text-center text-sm text-white/50">No ads in line. The billboard shows the “This space is yours” screen.</p>
  const now = serverNow()
  const seen = new Set<string>()
  const turns = upcomingTurns(line, now).filter((t) => !seen.has(t.ad.id) && seen.add(t.ad.id))
  const loopSeconds = line.loop.reduce((n, [, s]) => n + s, 0)
  return (
    <section className="glass rounded-2xl p-5">
      <h3 className="font-bold text-white">{plural(line.ads.length)} in line</h3>
      <p className="mt-1 text-xs text-white/55">One full round takes {clock(loopSeconds * 1000)}. Everyone gets the same number of turns, however many ads they have.</p>
      <ol className="mt-3 divide-y divide-white/8">
        {turns.map((t) => (
          <li key={t.ad.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <img src={(t.ad.media_type === 'video' ? t.ad.poster_url : t.ad.media_url) ?? undefined} alt="" loading="lazy" className="aspect-[3.2/1] w-28 shrink-0 rounded-lg bg-black object-cover" />
            <div className="min-w-0 flex-1 basis-40">
              <p className="truncate text-sm font-bold text-white">{t.ad.title}</p>
              <p className="text-xs text-white/55">
                {t.ad.seconds} s per turn{t.ad.until ? ` · until ${new Date(t.ad.until).toLocaleString()}` : ''}
              </p>
            </div>
            <p className={`w-24 text-right text-xs font-bold tabular-nums ${t.start <= now ? 'text-emerald-300' : 'text-white/70'}`}>{t.start <= now || line.ads.length === 1 ? 'On now' : `in ${clock(t.start - now)}`}</p>
            <button
              type="button"
              className="btn-ghost !py-1.5 text-xs !text-rose-300"
              aria-label={`Remove ${t.ad.title}`}
              onClick={async () => {
                const reason = await dialog.ask({
                  title: 'Remove this ad from the line?',
                  message: <>“{t.ad.title}” is taken down and its public files are deleted. The other ads carry on.</>,
                  input: { label: 'Reason (shown to the submitter)', required: true, multiline: true },
                  confirmLabel: 'Remove',
                  danger: true,
                })
                if (reason !== null) void run('Ad removed from the line', () => removeAd(session, t.ad.id, reason))
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
