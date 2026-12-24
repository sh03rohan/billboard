import { useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useState } from 'react'
import { CATEGORY_LABELS, FIELD_LABELS, type ScreenCategory } from '../../supabase/functions/_shared/contentRules.ts'
import type { Session } from '@supabase/supabase-js'
import { getSupabase } from '../lib/supabase'
import { AdminDialogProvider, useAdminDialog } from './AdminDialog'
import { isPaused, LinePanel, ModeSwitch } from './BillboardMode'
import { CodeStep, TwoStepSettings } from './TwoStep'
import { LoginSettings } from './LoginSettings'
import { FeedbackPanel } from './FeedbackPanel'
import { BACKEND_CONFIGURED } from '../lib/env'
import { formatElapsed, elapsedSince } from '../lib/time'
import type { AdStatus, LiveBillboard, PublicSettings } from '../lib/types'
import {
  emailStatus,
  emergencyReset,
  getLive,
  getSettings,
  isAdmin,
  listAds,
  listAudit,
  listFeedback,
  listPayments,
  publishAd,
  rejectAd,
  removeAd,
  retryEmails,
  reviewPayment,
  saveSettings,
  signedMediaUrl,
  type AdminAd,
  type AdminFeedback,
  type AdminPayment,
  type AuditEntry,
  type EmailStatusRow,
} from './adminApi'

const TAB_KEYS = ['queue', 'payments', 'live', 'history', 'feedback', 'settings'] as const
type Tab = (typeof TAB_KEYS)[number]

export default function AdminApp() {
  const sb = getSupabase()
  const [session, setSession] = useState<Session | null>(null)
  const [checked, setChecked] = useState(false)
  const [admin, setAdmin] = useState<boolean | null>(null)
  // two-step sign-in: the authenticator app whose code is still needed
  const [factor, setFactor] = useState<string | null>(null)

  useEffect(() => {
    document.title = 'KisuMisu · Admin'
    if (!sb) return
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setChecked(true)
    })
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [sb])

  useEffect(() => {
    if (!session) {
      setAdmin(null)
      return
    }
    let stale = false
    void (async () => {
      const level = await sb!.auth.mfa.getAuthenticatorAssuranceLevel()
      const need = level.data?.nextLevel === 'aal2' && level.data.currentLevel !== 'aal2'
      const id = need ? (session.user.factors?.find((f) => f.status === 'verified')?.id ?? null) : null
      const ok = id ? null : await isAdmin()
      if (stale) return
      setFactor(id)
      setAdmin(ok)
    })()
    return () => {
      stale = true
    }
  }, [session, sb])

  if (!BACKEND_CONFIGURED || !sb)
    return (
      <Shell>
        <Card>
          <h2 className="text-lg font-bold">Backend not configured</h2>
          <p className="mt-2 text-sm text-white/60">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to use the admin dashboard.</p>
        </Card>
      </Shell>
    )
  if (!checked) return <Shell><p className="text-white/50">Loading…</p></Shell>
  if (!session) return <Shell><Login /></Shell>
  if (factor) return <Shell><Card><CodeStep factorId={factor} /></Card></Shell>
  if (admin === null) return <Shell><p className="text-white/50">Checking permissions…</p></Shell>
  if (!admin)
    return (
      <Shell>
        <Card>
          <h2 className="text-lg font-bold">Not authorized</h2>
          <p className="mt-2 text-sm text-white/60">This account is not listed as a KisuMisu administrator.</p>
          <button className="btn-ghost mt-4" onClick={() => sb.auth.signOut()}>Sign out</button>
        </Card>
      </Shell>
    )
  return (
    <AdminDialogProvider>
      <Dashboard session={session} onSignOut={() => sb.auth.signOut()} />
    </AdminDialogProvider>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-full bg-[radial-gradient(ellipse_at_top,#2a1030_0%,#0b0610_60%)] px-4 py-10">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-center font-display text-3xl tracking-[0.06em]">
          Kisu<span className="text-ember-400">Misu</span> <span className="text-white/40">ADMIN</span>
        </h1>
        {children}
      </div>
    </div>
  )
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`glass rounded-2xl p-5 ${className}`}>{children}</div>
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          const { error } = await getSupabase()!.auth.signInWithPassword({ email, password })
          if (error) setError(error.message)
          setBusy(false)
        }}
      >
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete="current-password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </Card>
  )
}

// ---------------------------------------------------------------------------
function Dashboard({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const dialog = useAdminDialog()
  // every tab has its own address: /admin, /admin/live, /admin/settings…
  const navigate = useNavigate()
  const slug = useLocation().pathname.split('/')[2] as Tab | undefined
  const tab: Tab = slug && TAB_KEYS.includes(slug) ? slug : 'queue'
  const [ads, setAds] = useState<AdminAd[]>([])
  const [emails, setEmails] = useState<EmailStatusRow[]>([])
  const [payments, setPayments] = useState<AdminPayment[]>([])
  const [live, setLive] = useState<LiveBillboard | null>(null)
  const [feedback, setFeedback] = useState<AdminFeedback[]>([])
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [a, p, l, au] = await Promise.all([
        listAds(['awaiting_media', 'pending_payment', 'pending_review', 'published', 'superseded', 'rejected', 'removed'], 300),
        listPayments(),
        getLive(),
        listAudit(),
      ])
      setAds(a)
      setEmails(await emailStatus(a.map((x) => x.id)).catch(() => []))
      setPayments(p)
      setLive(l)
      setAudit(au)
      setError(null)
      // last and on its own, so a problem here never hides the review queue
      setFeedback(await listFeedback())
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(load, 20_000)
    return () => clearInterval(t)
  }, [load])

  const run = async (label: string, fn: () => Promise<unknown>) => {
    try {
      await fn()
      setToast(label)
      setTimeout(() => setToast(null), 3000)
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
  }

  const paymentsFor = (adId: string) => payments.filter((p) => p.advertisement_id === adId)
  const emailsFor = (adId: string) => emails.filter((e) => e.advertisement_id === adId)
  const retry = (adId: string) => run('Failed emails queued again', () => retryEmails(adId))
  const queue = ads.filter((a) => a.status === 'pending_review' || a.status === 'pending_payment')
  const history = ads.filter((a) => ['published', 'superseded', 'removed', 'rejected'].includes(a.status))
  const pendingPayments = payments.filter((p) => p.payment_status === 'pending').length

  const tabs: { key: Tab; label: string; badge?: number }[] = [
    { key: 'queue', label: 'Review queue', badge: ads.filter((a) => a.status === 'pending_review').length },
    { key: 'payments', label: 'Payments', badge: pendingPayments },
    { key: 'live', label: 'Live billboard' },
    { key: 'history', label: 'History' },
    { key: 'feedback', label: 'Feedback', badge: feedback.filter((f) => f.allow_public && f.wall_status === 'pending').length },
    { key: 'settings', label: 'Settings' },
  ]

  return (
    <div className="min-h-full bg-[radial-gradient(ellipse_at_top,#22102a_0%,#0a0610_55%)]">
      <header className="sticky top-0 z-10 border-b border-white/8 bg-ink-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
          <h1 className="font-display text-2xl tracking-[0.06em]">
            Kisu<span className="text-ember-400">Misu</span> <span className="text-white/40">ADMIN</span>
          </h1>
          <nav className="flex flex-1 flex-wrap gap-1">
            {tabs.map((t) => (
              <button
                key={t.key}
                aria-current={tab === t.key ? 'page' : undefined}
                onClick={() => void navigate(t.key === 'queue' ? '/admin' : `/admin/${t.key}`)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-bold transition ${tab === t.key ? 'bg-ember-400 text-black' : 'text-white/65 hover:bg-white/8 hover:text-white'}`}
              >
                {t.label}
                {!!t.badge && <span className="ml-1.5 rounded-full bg-black/25 px-1.5 text-xs">{t.badge}</span>}
              </button>
            ))}
          </nav>
          <span className="hidden text-xs text-white/45 sm:inline">{session.user.email}</span>
          <button className="btn-ghost !py-1.5 text-xs" onClick={() => void load()}>Refresh</button>
          <button className="btn-ghost !py-1.5 text-xs" onClick={onSignOut}>Sign out</button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {error && (
          <p className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200" role="alert">
            {error} <button className="ml-2 underline" onClick={() => setError(null)}>dismiss</button>
          </p>
        )}
        {toast && <p className="fixed bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold text-black shadow-lg">{toast}</p>}

        {tab === 'queue' && (
          <section className="space-y-4">
            {queue.length === 0 && <Empty text="Nothing waiting for review." />}
            {queue.map((ad) => (
              <AdCard key={ad.id} ad={ad} payments={paymentsFor(ad.id)} emails={emailsFor(ad.id)} onRetryEmails={retry}>
                <AdActions ad={ad} payments={paymentsFor(ad.id)} session={session} run={run} rotation={live?.mode === 'rotation'} />
              </AdCard>
            ))}
          </section>
        )}

        {tab === 'payments' && <PaymentsTable payments={payments} ads={ads} run={run} />}

        {tab === 'live' && <LivePanel live={live} session={session} run={run} />}

        {tab === 'history' && (
          <section className="space-y-4">
            {history.length === 0 && <Empty text="No published advertisements yet." />}
            {history.map((ad) => (
              <AdCard key={ad.id} ad={ad} payments={paymentsFor(ad.id)} emails={emailsFor(ad.id)} onRetryEmails={retry} compact paused={isPaused(ad, live)}>
                {(ad.status === 'published' || ad.status === 'superseded') && (
                  <button
                    className="btn-ghost !py-1.5 text-xs !text-rose-300"
                    onClick={async () => {
                      const reason = await dialog.ask({
                        title: 'Remove this advertisement?',
                        message: <>“{ad.title}” is taken down{ad.status === 'published' && !isPaused(ad, live) ? ' from the live billboard immediately' : ''}. Its public files are deleted.</>,
                        input: { label: 'Reason (shown to the submitter)', required: true, multiline: true },
                        confirmLabel: 'Remove',
                        danger: true,
                      })
                      if (reason !== null) void run('Advertisement removed', () => removeAd(session, ad.id, reason))
                    }}
                  >
                    Remove content
                  </button>
                )}
              </AdCard>
            ))}
            <AuditList audit={audit} />
          </section>
        )}

        {tab === 'feedback' && <FeedbackPanel items={feedback} run={run} />}

        {tab === 'settings' && (
          <>
            <TwoStepSettings />
            <SettingsPanel run={run} live={live} ads={ads} />
          </>
        )}
      </main>
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <Card><p className="text-center text-sm text-white/50">{text}</p></Card>
}

const STATUS_TONE: Record<AdStatus, string> = {
  awaiting_media: 'bg-white/10 text-white/60',
  pending_payment: 'bg-ember-400/20 text-ember-300',
  pending_review: 'bg-neon-violet/25 text-[#cdb4ff]',
  published: 'bg-emerald-400/20 text-emerald-300',
  superseded: 'bg-white/10 text-white/60',
  rejected: 'bg-rose-500/20 text-rose-300',
  removed: 'bg-rose-500/20 text-rose-300',
}

function StatusChip({ s }: { s: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-[0.68rem] font-extrabold uppercase tracking-wider ${STATUS_TONE[s as AdStatus] ?? 'bg-white/10'}`}>{s.replace('_', ' ')}</span>
}

function MediaPreview({ ad }: { ad: AdminAd }) {
  const [url, setUrl] = useState<string | null>(ad.media_url)
  useEffect(() => {
    if (ad.media_url || ad.files_purged_at) return
    void signedMediaUrl(ad.submission_media_path).then(setUrl)
  }, [ad.media_url, ad.submission_media_path])
  if (ad.files_purged_at)
    return (
      <div className="grid aspect-[3.2/1] place-items-center rounded-xl bg-black/60 px-4 text-center text-xs text-white/45">
        Media deleted by automatic cleanup on {new Date(ad.files_purged_at).toLocaleDateString()} (retention period ended)
      </div>
    )
  if (!url) return <div className="grid aspect-[3.2/1] place-items-center rounded-xl bg-black/60 text-xs text-white/40">No media</div>
  return ad.media_type === 'video' ? (
    <video src={url} controls muted playsInline className="aspect-[3.2/1] w-full rounded-xl bg-black object-cover" />
  ) : (
    <img src={url} alt="" className="aspect-[3.2/1] w-full rounded-xl bg-black object-cover" />
  )
}

const EMAIL_LABEL: Record<string, string> = {
  received: 'received',
  payment_verified: 'payment ok',
  payment_rejected: 'payment rejected',
  published: 'live',
  rejected: 'rejected',
  removed: 'removed',
  superseded: 'replaced',
}

/** Masked notification address and what was emailed (no address = submitter opted out). */
function EmailLine({ rows, onRetry }: { rows: EmailStatusRow[]; onRetry: () => void }) {
  if (!rows.length) return null
  const sent = rows.filter((r) => r.kind)
  const failed = sent.filter((r) => r.status === 'failed')
  return (
    <div className="text-xs text-white/60">
      Email updates to <b className="font-mono text-white/80">{rows[0].email_masked}</b>
      {sent.length === 0 && ' · nothing sent yet'}
      {sent.map((r, i) => (
        <span
          key={i}
          title={r.last_error ?? (r.sent_at ? `sent ${new Date(r.sent_at).toLocaleString()}` : undefined)}
          className={`ml-1.5 inline-block rounded-full px-1.5 py-0.5 text-[0.65rem] font-bold ${
            r.status === 'sent' ? 'bg-emerald-500/15 text-emerald-300' : r.status === 'failed' ? 'bg-rose-500/15 text-rose-300' : 'bg-white/8 text-white/55'
          }`}
        >
          {EMAIL_LABEL[r.kind!] ?? r.kind} {r.status === 'sent' ? '✓' : r.status === 'failed' ? '✕' : '…'}
        </span>
      ))}
      {failed.length > 0 && (
        <>
          <span className="ml-2 text-rose-200/80">{failed[failed.length - 1].last_error}</span>
          <button className="ml-2 underline" onClick={onRetry}>
            Send failed emails again
          </button>
        </>
      )}
    </div>
  )
}

function AdCard({
  ad,
  payments,
  emails = [],
  onRetryEmails,
  children,
  compact,
  paused = false,
}: {
  ad: AdminAd
  payments: AdminPayment[]
  emails?: EmailStatusRow[]
  onRetryEmails?: (adId: string) => void
  children?: React.ReactNode
  compact?: boolean
  /** a rotation ad waiting for rotation to be switched on again */
  paused?: boolean
}) {
  return (
    <Card className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div>{!compact || ad.media_url ? <MediaPreview ad={ad} /> : null}</div>
      <div className="min-w-0 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip s={paused ? 'paused' : ad.status} />
          <span className="font-mono text-xs text-white/50">{ad.reference_code}</span>
          {ad.free_submission && <span className="rounded-full bg-sky-400/15 px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider text-sky-300">Free</span>}
          {ad.review_reasons?.length > 0 && (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider text-amber-300">Flagged words</span>
          )}
          <span className="text-xs text-white/40">{new Date(ad.created_at).toLocaleString()}</span>
        </div>
        <h3 className="text-lg font-extrabold text-white">{ad.title}</h3>
        {ad.description && <p className="text-white/70">{ad.description}</p>}
        {ad.custom_fields.length > 0 && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
            {ad.custom_fields.map((f, i) => (
              <div key={i}>
                <dt className="font-bold uppercase tracking-wider text-ember-300/80">{f.label}</dt>
                <dd className="text-white/80">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="text-xs text-white/55">
          CTA: <b className="text-white/80">{ad.cta_text || '—'}</b> · URL:{' '}
          {ad.website_url ? <a className="text-ember-300 underline" href={ad.website_url} target="_blank" rel="noopener noreferrer nofollow">{ad.website_url}</a> : '—'}
          {' '}· Contact: {ad.contact_info || '—'}
        </p>
        <p className="text-xs text-white/40">
          {ad.media_type.toUpperCase()} · {ad.media_mime} · {(ad.media_bytes / 1024 / 1024).toFixed(1)} MB
          {ad.media_duration_s ? ` · ${Number(ad.media_duration_s).toFixed(1)}s` : ''}
          {ad.media_kbps ? ` · ${(ad.media_kbps / 1000).toFixed(1)} Mbit/s` : ''}
          {ad.media_codec ? ` · ${ad.media_codec}` : ''}
          {ad.media_optimized ? ' · optimised in browser' : ''} · info {ad.info_display_seconds}s{ad.media_type === 'video' ? (ad.info_position === 'before' ? ' · text first' : ' · video first') : ''}
        </p>
        {payments.map((p) => (
          <p key={p.id} className="text-xs text-white/60">
            Payment <StatusChip s={p.payment_status} /> {p.provider === 'bkash_api' ? 'bKash API' : 'bKash manual'} · TrxID{' '}
            <b className="font-mono text-white/85">{p.transaction_id ?? '—'}</b>
            {p.sender_number ? ` · from ${p.sender_number}` : ''} · ৳{p.amount}
          </p>
        ))}
        {ad.review_reasons?.length > 0 && (
          <p className="rounded-lg border border-amber-300/20 bg-amber-400/10 p-2 text-xs text-amber-100">
            Word check found:{' '}
            {ad.review_reasons.map((r, i) => (
              <span key={i} className="mr-2 inline-block">
                <b>{CATEGORY_LABELS[r.category as ScreenCategory]?.en ?? r.category}</b> “<span className="font-mono">{r.term}</span>” in {FIELD_LABELS[r.field] ?? r.field}
              </span>
            ))}
          </p>
        )}
        {ad.moderation_note && <p className="text-xs text-rose-200/80">Note: {ad.moderation_note}</p>}
        <EmailLine rows={emails} onRetry={() => onRetryEmails?.(ad.id)} />
        {children && <div className="flex flex-wrap gap-2 pt-2">{children}</div>}
      </div>
    </Card>
  )
}

function AdActions({
  ad,
  payments,
  session,
  run,
  rotation,
}: {
  ad: AdminAd
  payments: AdminPayment[]
  session: Session
  run: (label: string, fn: () => Promise<unknown>) => Promise<void>
  rotation: boolean
}) {
  const dialog = useAdminDialog()
  const pending = payments.find((p) => p.payment_status === 'pending')
  const verified = payments.some((p) => p.payment_status === 'verified')
  return (
    <>
      {pending && (
        <>
          <button
            className="btn-ghost !py-1.5 text-xs !text-emerald-300"
            onClick={async () => {
              const ok = await dialog.confirm({
                title: 'Verify this payment?',
                message: (
                  <>
                    Only confirm after you have found TrxID <b className="font-mono text-white">{pending.transaction_id}</b> in your bKash statement for{' '}
                    <b className="text-white">৳20</b>
                    {pending.sender_number ? <> from <b className="font-mono text-white">{pending.sender_number}</b></> : null}, with reference{' '}
                    <b className="font-mono text-white">{ad.reference_code}</b>.
                  </>
                ),
                confirmLabel: 'Payment received',
              })
              if (ok) void run('Payment verified', () => reviewPayment(pending.id, true, ''))
            }}
          >
            Verify payment
          </button>
          <button
            className="btn-ghost !py-1.5 text-xs !text-rose-300"
            onClick={async () => {
              const note = await dialog.ask({
                title: 'Reject this payment?',
                message: 'The submitter can then send a corrected Transaction ID.',
                input: { label: 'Reason (shown to the submitter)', required: true, placeholder: 'e.g. TrxID not found in the statement' },
                confirmLabel: 'Reject payment',
                danger: true,
              })
              if (note !== null) void run('Payment rejected', () => reviewPayment(pending.id, false, note))
            }}
          >
            Reject payment
          </button>
        </>
      )}
      <button
        className="btn-primary !py-1.5 text-xs"
        disabled={ad.status !== 'pending_review' || (!verified && !ad.free_submission)}
        title={!verified && !ad.free_submission ? 'Verify the payment first' : undefined}
        onClick={async () => {
          const ok = await dialog.confirm({
            title: 'Publish to the billboard?',
            message: <>“{ad.title}” {rotation ? 'joins the line and gets one of the next turns' : 'replaces the live advertisement for every visitor right away'}, and the Last Updated timer restarts at 00.</>,
            confirmLabel: 'Publish now',
          })
          if (ok) void run('Published to the billboard', () => publishAd(session, ad.id))
        }}
      >
        Approve & publish
      </button>
      <button
        className="btn-ghost !py-1.5 text-xs !text-rose-300"
        onClick={async () => {
          const reason = await dialog.ask({
            title: 'Reject this advertisement?',
            message: <>“{ad.title}” will never go live.</>,
            input: { label: 'Reason (shown to the submitter)', required: true, multiline: true },
            confirmLabel: 'Reject ad',
            danger: true,
          })
          if (reason !== null) void run('Advertisement rejected', () => rejectAd(ad.id, reason))
        }}
      >
        Reject ad
      </button>
    </>
  )
}

function PaymentsTable({
  payments,
  ads,
  run,
}: {
  payments: AdminPayment[]
  ads: AdminAd[]
  run: (label: string, fn: () => Promise<unknown>) => Promise<void>
}) {
  const dialog = useAdminDialog()
  const [filter, setFilter] = useState<'all' | AdminPayment['payment_status']>('pending')
  const rows = payments.filter((p) => filter === 'all' || p.payment_status === filter)
  const ref = (id: string) => ads.find((a) => a.id === id)
  return (
    <Card className="overflow-x-auto">
      <div className="mb-3 flex gap-1">
        {(['pending', 'verified', 'rejected', 'failed', 'all'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${filter === f ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white'}`}>
            {f}
          </button>
        ))}
      </div>
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-white/45">
          <tr>
            <th className="py-2">Created</th>
            <th>Ad</th>
            <th>Provider</th>
            <th>TrxID</th>
            <th>Sender</th>
            <th>Amount</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-t border-white/6">
              <td className="py-2 text-xs text-white/60">{new Date(p.created_at).toLocaleString()}</td>
              <td className="font-mono text-xs">{ref(p.advertisement_id)?.reference_code ?? p.advertisement_id.slice(0, 8)}</td>
              <td className="text-xs">{p.provider === 'bkash_api' ? 'bKash API' : 'Manual'}</td>
              <td className="font-mono">{p.transaction_id ?? '—'}</td>
              <td className="font-mono text-xs">{p.sender_number ?? '—'}</td>
              <td>৳{p.amount}</td>
              <td><StatusChip s={p.payment_status} /></td>
              <td className="space-x-1 whitespace-nowrap text-right">
                {p.payment_status === 'pending' && p.provider === 'bkash_manual' && (
                  <>
                    <button className="btn-ghost !px-2.5 !py-1 text-xs !text-emerald-300" onClick={async () => {
                        const ok = await dialog.confirm({
                          title: 'Verify this payment?',
                          message: <>Only confirm after you have found TrxID <b className="font-mono text-white">{p.transaction_id}</b> for <b className="text-white">৳20</b>{p.sender_number ? <> from <b className="font-mono text-white">{p.sender_number}</b></> : null} in your bKash statement.</>,
                          confirmLabel: 'Payment received',
                        })
                        if (ok) void run('Payment verified', () => reviewPayment(p.id, true, ''))
                      }}>
                      Verify
                    </button>
                    <button
                      className="btn-ghost !px-2.5 !py-1 text-xs !text-rose-300"
                      onClick={async () => {
                        const note = await dialog.ask({
                          title: 'Reject this payment?',
                          input: { label: 'Reason (shown to the submitter)', required: true },
                          confirmLabel: 'Reject payment',
                          danger: true,
                        })
                        if (note !== null) void run('Payment rejected', () => reviewPayment(p.id, false, note))
                      }}
                    >
                      Reject
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={8} className="py-6 text-center text-white/45">No payments.</td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  )
}

function LivePanel({
  live,
  session,
  run,
}: {
  live: LiveBillboard | null
  session: Session
  run: (label: string, fn: () => Promise<unknown>) => Promise<void>
}) {
  const dialog = useAdminDialog()
  const [, force] = useState(0)
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  if (!live) return <Empty text="Loading…" />
  const ad = live.advertisement
  return (
    <div className="space-y-4">
      <Card>
        <p className="label">Last updated</p>
        <p className="font-mono text-3xl font-bold text-ember-400">{formatElapsed(elapsedSince(live.updated_at, Date.now()))}</p>
        <p className="text-xs text-white/45">{new Date(live.updated_at).toLocaleString()} · state version {live.version}</p>
      </Card>
      {live.mode === 'rotation' ? (
        <LinePanel live={live} session={session} run={run} />
      ) : ad ? (
        <Card className="space-y-3">
          {ad.media_type === 'video' ? (
            <video src={ad.media_url ?? undefined} poster={ad.poster_url ?? undefined} muted autoPlay loop playsInline className="aspect-[3.2/1] w-full rounded-xl bg-black object-cover" />
          ) : (
            <img src={ad.media_url ?? undefined} alt="" className="aspect-[3.2/1] w-full rounded-xl bg-black object-cover" />
          )}
          <h3 className="text-xl font-extrabold">{ad.title}</h3>
          <p className="text-sm text-white/65">{ad.description}</p>
          <button
            className="btn-ghost !text-rose-300"
            onClick={async () => {
              const reason = await dialog.ask({
                title: 'Remove the live advertisement?',
                message: <>“{ad.title}” disappears for every visitor immediately, the billboard shows “This space is yours” and the timer restarts.</>,
                input: { label: 'Reason (shown to the submitter)', required: true, multiline: true },
                confirmLabel: 'Remove now',
                danger: true,
              })
              if (reason !== null) void run('Live advertisement removed', () => removeAd(session, ad.id, reason))
            }}
          >
            Remove live advertisement
          </button>
        </Card>
      ) : (
        <Empty text="No advertisement is live. The billboard shows the 'This space is yours' screen." />
      )}
      <Card className="border-rose-500/30">
        <h3 className="font-bold text-rose-200">Emergency reset</h3>
        <p className="mt-1 text-sm text-white/55">{live.mode === 'rotation' ? 'Immediately takes every ad in the line down' : 'Immediately takes the live advertisement down'} for every visitor and restarts the timer.</p>
        <button
          className="btn-ghost mt-3 !border-rose-400/40 !text-rose-300"
          onClick={async () => {
            const reason = await dialog.ask({
              title: 'Emergency billboard reset',
              message:
                live.mode === 'rotation'
                  ? `All ${live.rotation?.ads.length ?? 0} ads in the line are taken down for every visitor immediately and their public files are deleted. They do not come back.`
                  : 'The live advertisement is taken down for every visitor immediately and its public files are deleted. The timer restarts.',
              input: { label: 'Reason (for the audit log)', required: true },
              typeToConfirm: 'RESET',
              confirmLabel: 'Reset billboard',
              danger: true,
            })
            if (reason !== null) void run('Billboard reset', () => emergencyReset(session, reason))
          }}
        >
          Emergency billboard reset
        </button>
      </Card>
    </div>
  )
}

function SettingsPanel({ run, live, ads }: { run: (label: string, fn: () => Promise<unknown>) => Promise<void>; live: LiveBillboard | null; ads: AdminAd[] }) {
  const [s, setS] = useState<PublicSettings | null>(null)
  useEffect(() => {
    void getSettings().then(setS)
  }, [])
  if (!s) return <Empty text="Loading…" />
  const num = (k: keyof PublicSettings, label: string, step = 1, suffix = '') => (
    <div>
      <label className="label" htmlFor={k}>{label}</label>
      <div className="flex items-center gap-2">
        <input id={k} type="number" step={step} className="field" value={String(s[k] ?? '')} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
        {suffix && <span className="text-xs text-white/45">{suffix}</span>}
      </div>
    </div>
  )
  return (
    <>
    <ModeSwitch settings={s} live={live} ads={ads} run={run} onChanged={(n) => setS({ ...s, billboard_mode: n.billboard_mode })} />
    <Card>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          void run('Settings saved', async () => setS(await saveSettings(s)))
        }}
      >
        <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:col-span-2">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={s.payments_enabled !== false}
              onChange={(e) => setS({ ...s, payments_enabled: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[#ff9a2e]"
            />
            <span>
              <b className="text-white">Payments on (৳20 per ad)</b>
              <span className="block text-xs text-white/50">
                Off = ads are free. A free ad whose text passes the word check goes live right away, with no admin; flagged ones wait in the
                Review queue. Ads already submitted keep the mode they were submitted in.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={!!s.review_all_free}
              onChange={(e) => setS({ ...s, review_all_free: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[#ff9a2e]"
            />
            <span>
              <b className="text-white">Review every free ad before it goes live</b>
              <span className="block text-xs text-white/50">
                The word check only reads text; images and videos are not checked automatically. Turn this on if someone abuses free mode.
              </span>
            </span>
          </label>
        </div>
        <LoginSettings s={s} onChange={(p) => setS({ ...s, ...p })} />
        <div>
          <label className="label" htmlFor="mode">Payment mode</label>
          <select id="mode" className="field" value={s.payment_mode} onChange={(e) => setS({ ...s, payment_mode: e.target.value as PublicSettings['payment_mode'] })}>
            <option value="manual">Manual bKash TrxID verification</option>
            <option value="bkash_api">Official bKash Tokenized Checkout (needs merchant credentials)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="bkn">bKash number (manual mode)</label>
          <input id="bkn" className="field font-mono" placeholder="01XXXXXXXXX" value={s.bkash_number ?? ''} onChange={(e) => setS({ ...s, bkash_number: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="bkt">bKash account type</label>
          <select id="bkt" className="field" value={s.bkash_account_type} onChange={(e) => setS({ ...s, bkash_account_type: e.target.value as PublicSettings['bkash_account_type'] })}>
            <option value="personal">Personal (Send Money)</option>
            <option value="merchant">Merchant (Payment)</option>
            <option value="agent">Agent</option>
          </select>
        </div>
        <div className="flex items-end">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.submissions_open} onChange={(e) => setS({ ...s, submissions_open: e.target.checked })} className="h-4 w-4 accent-[#ff9a2e]" />
            Accept new submissions
          </label>
        </div>
        {num('max_image_mb', 'Max image size', 0.5, 'MB')}
        {num('max_video_mb', 'Max video size', 1, 'MB')}
        {num('min_video_seconds', 'Min video duration', 1, 's')}
        {num('max_video_seconds', 'Max video duration', 1, 's')}
        {num('max_video_kbps', 'Max video bitrate (checked on the server)', 100, 'kbit/s')}
        {num('default_info_seconds', 'Default info screen duration', 1, 's')}
        <p className="pt-2 text-xs font-extrabold uppercase tracking-[0.18em] text-white/45 sm:col-span-2">Rotation (used while rotation mode is on)</p>
        {num('rotation_image_seconds', 'One turn of an image (6–30)', 1, 's')}
        {num('rotation_video_seconds', 'One turn of a video, at most (6–60)', 1, 's')}
        {num('rotation_hours', 'New ads stay in line for', 1, 'hours')}
        {num('rotation_max_per_person', 'Ads one person can have at a time', 1, 'ads')}
        <p className="pt-2 text-xs font-extrabold uppercase tracking-[0.18em] text-white/45 sm:col-span-2">Automatic cleanup (runs hourly)</p>
        {num('stale_upload_hours', 'Delete unfinished uploads after', 1, 'hours')}
        {num('unpaid_days', 'Delete unpaid submissions after', 1, 'days')}
        {num('file_retention_days', 'Delete media of rejected / replaced / removed ads after', 1, 'days')}
        <div className="flex items-end sm:col-span-2">
          <button className="btn-primary">Save settings</button>
        </div>
      </form>
      <p className="mt-4 text-xs text-white/40">Price is fixed at ৳20 by a database constraint.</p>
    </Card>
    </>
  )
}

function AuditList({ audit }: { audit: AuditEntry[] }) {
  return (
    <Card>
      <h3 className="mb-3 font-bold">Activity log</h3>
      <ul className="space-y-1.5 text-xs">
        {audit.map((a) => (
          <li key={a.id} className="flex gap-3 text-white/65">
            <span className="w-40 shrink-0 text-white/40">{new Date(a.created_at).toLocaleString()}</span>
            <span className="font-mono text-ember-300/90">{a.action}</span>
            <span className="truncate">{a.target_id?.slice(0, 8)}</span>
          </li>
        ))}
        {audit.length === 0 && <li className="text-white/45">No activity yet.</li>}
      </ul>
    </Card>
  )
}
