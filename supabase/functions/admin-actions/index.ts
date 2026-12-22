// admin-actions — privileged billboard operations for signed-in administrators.
//
// POST (Authorization: Bearer <admin access token>)
//   { action: "publish", advertisement_id }
//   { action: "remove",  advertisement_id, reason }
//   { action: "reset",   reason }
//
// publish: (paid ads need a verified payment; free ads don't) copies the reviewed media from the private `ad-submissions` bucket
// to the public `ad-live` bucket, then calls publish_advertisement(), which
// atomically swaps the live advertisement, resets billboard_state.updated_at
// and thereby triggers the Realtime broadcast to every visitor.
import { handle, json, readJson, HttpError, assertUuid } from '../_shared/http.ts'
import { serviceClient, userClient, requireAdmin } from '../_shared/supabase.ts'
import { copySubmissionToLive } from '../_shared/live.ts'

const LIVE = 'ad-live'

type Body =
  | { action: 'publish'; advertisement_id: string }
  | { action: 'remove'; advertisement_id: string; reason?: string }
  | { action: 'reset'; reason?: string }

Deno.serve(
  handle(async (req) => {
    const { userId, jwt } = await requireAdmin(req)
    const body = await readJson<Body>(req)
    switch (body.action) {
      case 'publish':
        return json(req, await publish(assertUuid(body.advertisement_id), userId))
      case 'remove':
        return json(req, await remove(jwt, assertUuid(body.advertisement_id), body.reason ?? ''))
      case 'reset':
        return json(req, await reset(jwt, body.reason ?? ''))
      default:
        throw new HttpError(400, 'Unknown action.')
    }
  }),
)

async function publish(adId: string, adminId: string) {
  const db = serviceClient()
  const { data: ad } = await db.from('advertisements').select('*').eq('id', adId).maybeSingle()
  if (!ad) throw new HttpError(404, 'Advertisement not found.')
  if (ad.status !== 'pending_review') throw new HttpError(409, `Advertisement is ${ad.status}, not awaiting review.`)
  if (!ad.free_submission) {
    const { count } = await db
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('advertisement_id', adId)
      .eq('payment_status', 'verified')
    if (!count) throw new HttpError(409, 'Verify the payment before publishing.')
  }

  const copy = await copySubmissionToLive(ad)
  const { data, error } = await db.rpc('publish_advertisement', {
    p_ad_id: adId,
    p_media_url: copy.mediaUrl,
    p_poster_url: copy.posterUrl,
    p_admin: adminId,
  })
  if (error) {
    await copy.undo()
    throw new HttpError(409, error.message)
  }
  return data
}

async function purgeLiveFiles(adId: string) {
  const db = serviceClient()
  const { data } = await db.storage.from(LIVE).list(adId, { limit: 100 })
  if (data?.length) await db.storage.from(LIVE).remove(data.map((f) => `${adId}/${f.name}`))
}

async function remove(jwt: string, adId: string, reason: string) {
  // Runs as the admin so auth.uid() is recorded in the audit log.
  const { data, error } = await userClient(jwt).rpc('admin_remove_advertisement', { p_ad_id: adId, p_reason: reason })
  if (error) throw new HttpError(409, error.message)
  await purgeLiveFiles(adId)
  return data
}

async function reset(jwt: string, reason: string) {
  const db = serviceClient()
  const { data: live } = await db.from('advertisements').select('id').eq('status', 'published').maybeSingle()
  const { data, error } = await userClient(jwt).rpc('admin_emergency_reset', { p_reason: reason })
  if (error) throw new HttpError(409, error.message)
  if (live?.id) await purgeLiveFiles(live.id)
  return data
}
