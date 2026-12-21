// cleanup — removes abandoned submissions and expired media files.
//
// Called hourly by pg_cron (see migration 20261222000100_cleanup_schedule.sql)
// with header `x-cleanup-secret: <CLEANUP_SECRET>`. Not callable by visitors.
//
// POST {}                 -> performs the cleanup
// POST { "dry_run": true } -> reports what it would do, changes nothing
//
// Retention periods live in app_settings (stale_upload_hours, unpaid_days,
// file_retention_days) and are editable in the admin dashboard.
import { handle, json, HttpError, requireEnv } from '../_shared/http.ts'
import { serviceClient } from '../_shared/supabase.ts'

const BUCKETS = ['ad-submissions', 'ad-live'] as const

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Deletes every object under `<adId>/` in both buckets. */
async function removeFiles(adId: string): Promise<number> {
  const db = serviceClient()
  let removed = 0
  for (const bucket of BUCKETS) {
    const { data, error } = await db.storage.from(bucket).list(adId, { limit: 100 })
    if (error) throw new Error(`list ${bucket}/${adId}: ${error.message}`)
    const paths = (data ?? []).filter((f) => f.name).map((f) => `${adId}/${f.name}`)
    if (!paths.length) continue
    const del = await db.storage.from(bucket).remove(paths)
    if (del.error) throw new Error(`remove ${bucket}/${adId}: ${del.error.message}`)
    removed += paths.length
  }
  return removed
}

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.')
    const secret = requireEnv('CLEANUP_SECRET')
    if (!timingSafeEqual(req.headers.get('x-cleanup-secret') ?? '', secret)) throw new HttpError(401, 'Unauthorized.')
    const body = await req.json().catch(() => ({}))
    const dryRun = body?.dry_run === true

    const db = serviceClient()
    const { data: candidates, error } = await db.rpc('cleanup_candidates')
    if (error) throw new HttpError(500, `cleanup_candidates failed: ${error.message}`)
    const list = (candidates ?? []) as { action: 'delete_row' | 'purge_files'; advertisement_id: string; status: string; reference_code: string; age_hours: number }[]

    if (dryRun) return json(req, { dry_run: true, candidates: list })

    const toDelete: string[] = []
    const toMarkPurged: string[] = []
    const failures: { id: string; error: string }[] = []
    let filesRemoved = 0
    for (const c of list) {
      try {
        filesRemoved += await removeFiles(c.advertisement_id)
        if (c.action === 'delete_row') toDelete.push(c.advertisement_id)
        else toMarkPurged.push(c.advertisement_id)
      } catch (e) {
        // keep the row: it will be retried on the next run
        failures.push({ id: c.advertisement_id, error: (e as Error).message })
      }
    }

    const { data: applied, error: applyErr } = await db.rpc('apply_cleanup', { p_delete: toDelete, p_purged: toMarkPurged })
    if (applyErr) throw new HttpError(500, `apply_cleanup failed: ${applyErr.message}`)
    return json(req, { candidates: list.length, files_removed: filesRemoved, applied, failures })
  }),
)
