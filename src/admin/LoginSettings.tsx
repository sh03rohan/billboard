import { useEffect, useState } from 'react'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/env'
import type { PublicSettings } from '../lib/types'

/** Google login: the client ID, and whether visitors must sign in to publish. */
export function LoginSettings({ s, onChange }: { s: PublicSettings; onChange: (p: Partial<PublicSettings>) => void }) {
  // Supabase has to accept Google too, or nobody could publish
  const [accepted, setAccepted] = useState<boolean | null>(null)
  useEffect(() => {
    fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY } })
      .then((r) => r.json())
      .then((v) => setAccepted(v?.external?.google === true && v?.disable_signup === false))
      .catch(() => setAccepted(null))
  }, [])
  const ready = !!s.google_client_id && accepted === true
  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:col-span-2">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={!!s.login_required}
          disabled={!ready && !s.login_required}
          onChange={(e) => onChange({ login_required: e.target.checked })}
          className="mt-0.5 h-4 w-4 accent-[#ff9a2e]"
        />
        <span>
          <b className="text-white">Visitors sign in with Google to publish</b>
          <span className="block text-xs text-white/50">
            They design first and sign in when they publish. The limit then counts per account, and My submissions works on every device. Off = nobody has to sign in.
          </span>
          {!ready && (
            <span className="mt-1 block text-xs text-amber-200">
              {accepted === null ? 'Checking whether Google sign-in is ready…' : !s.google_client_id ? 'Not ready: the Google client ID is missing.' : 'Not ready: Google sign-in is not enabled in Supabase yet.'}
            </span>
          )}
        </span>
      </label>
      <div>
        <label className="label" htmlFor="gcid">Google client ID</label>
        <input
          id="gcid"
          className="field font-mono text-xs"
          placeholder="1234567890-abc.apps.googleusercontent.com"
          pattern="\s*[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com\s*"
          title="It ends in .apps.googleusercontent.com. Never put the client secret here."
          value={s.google_client_id ?? ''}
          onChange={(e) => onChange({ google_client_id: e.target.value })}
        />
      </div>
    </div>
  )
}
