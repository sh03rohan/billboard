import { useState } from 'react'
import { CATEGORY_LABELS, screenText } from '../../supabase/functions/_shared/contentRules.ts'
import { RATINGS, ratingOf } from '../lib/feedback'
import { useAdminDialog } from './AdminDialog'
import { deleteFeedback, reviewFeedback, type AdminFeedback } from './adminApi'

type Filter = 'all' | 'waiting' | 'wall' | 'hidden' | 'private'

const place = (f: AdminFeedback): Exclude<Filter, 'all'> =>
  !f.allow_public ? 'private' : f.wall_status === 'approved' ? 'wall' : f.wall_status === 'hidden' ? 'hidden' : 'waiting'

const CHIP: Record<Exclude<Filter, 'all'>, { text: string; tone: string }> = {
  waiting: { text: 'Waiting for approval', tone: 'bg-neon-violet/25 text-[#cdb4ff]' },
  wall: { text: 'On the wall', tone: 'bg-emerald-400/20 text-emerald-300' },
  hidden: { text: 'Not shown', tone: 'bg-white/10 text-white/60' },
  private: { text: 'Private', tone: 'bg-white/10 text-white/60' },
}
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'wall', label: 'On the wall' },
  { key: 'hidden', label: 'Not shown' },
  { key: 'private', label: 'Private' },
]

/** Visitor feedback: read it, and choose what appears on the public message wall. */
export function FeedbackPanel({ items, run }: { items: AdminFeedback[]; run: (label: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const dialog = useAdminDialog()
  const [filter, setFilter] = useState<Filter>('all')
  const shown = items.filter((f) => filter === 'all' || place(f) === filter)

  return (
    <section className="space-y-4">
      <div className="glass flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl p-5 text-sm">
        {RATINGS.map((r) => (
          <span key={r.value} className="text-white/65">
            <span aria-hidden="true">{r.emoji}</span> {r.label} <b className="tabular-nums text-white">{items.filter((f) => f.rating === r.value).length}</b>
          </span>
        ))}
        <a href="/wall" target="_blank" rel="noopener" className="font-bold text-ember-300 underline-offset-4 hover:underline sm:ml-auto">Open the Message Wall</a>
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label="Filter feedback">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${filter === f.key ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/8 hover:text-white'}`}
          >
            {f.label} <span className="tabular-nums opacity-70">{f.key === 'all' ? items.length : items.filter((x) => place(x) === f.key).length}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 && <p className="glass rounded-2xl p-5 text-center text-sm text-white/50">{items.length ? 'Nothing here.' : 'No feedback yet.'}</p>}

      {shown.map((f) => {
        const where = place(f)
        const r = ratingOf(f.rating)
        const flagged = f.allow_public ? [...new Set(screenText({ message: f.liked, name: f.display_name }).map((x) => CATEGORY_LABELS[x.category].en))] : []
        return (
          <article key={f.id} className="glass rounded-2xl p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="font-bold text-white"><span aria-hidden="true">{r.emoji}</span> {r.label}</h3>
              <span className={`rounded-full px-2 py-0.5 text-[0.68rem] font-extrabold uppercase tracking-wider ${CHIP[where].tone}`}>{CHIP[where].text}</span>
              <span className="text-xs text-white/45 [overflow-wrap:anywhere]">
                {new Date(f.submitted_at).toLocaleString()}
                {f.advertisements && <> · {f.advertisements.title} ({f.advertisements.reference_code})</>}
              </span>
            </div>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <Answer label={f.allow_public ? `Liked · shown as ${f.display_name || 'Anonymous'}` : 'Liked · private'} text={f.liked} />
              <Answer label="To improve · always private" text={f.improve} />
            </dl>
            {flagged.length > 0 && <p className="mt-3 text-xs text-amber-200">Check the wording before approving: {flagged.join(', ')}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              {f.allow_public && where !== 'wall' && (
                <button type="button" className="btn-primary !px-4 !py-1.5 !text-xs" onClick={() => void run('Shown on the Message Wall', () => reviewFeedback(f.id, 'approved'))}>Approve for the wall</button>
              )}
              {(where === 'wall' || where === 'waiting') && (
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => void run('Not shown on the wall', () => reviewFeedback(f.id, 'hidden'))}>{where === 'wall' ? 'Take off the wall' : 'Don’t show'}</button>
              )}
              <button
                type="button"
                className="btn-ghost !py-1.5 text-xs !text-rose-300"
                onClick={async () => {
                  if (await dialog.confirm({ title: 'Delete this feedback?', message: 'Its text and rating are erased for good, also from the Message Wall.', confirmLabel: 'Delete', danger: true }))
                    void run('Feedback deleted', () => deleteFeedback(f.id))
                }}
              >
                Delete
              </button>
            </div>
          </article>
        )
      })}
    </section>
  )
}

function Answer({ label, text }: { label: string; text: string | null }) {
  return (
    <div>
      <dt className="text-xs font-bold text-white/45">{label}</dt>
      <dd className={`mt-1 whitespace-pre-line [overflow-wrap:anywhere] ${text ? 'text-white/85' : 'text-white/35'}`}>{text ?? 'No answer'}</dd>
    </div>
  )
}
