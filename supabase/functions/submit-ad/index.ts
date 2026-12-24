// submit-ad — creates a pending advertisement and issues signed upload URLs.
//
// POST { action: "create", content: {...}, media: { mime, bytes, duration_s, width, height } }
//   -> { advertisement_id, submission_token, reference_code, uploads: { media, poster? } }
// POST { action: "finalize", advertisement_id, submission_token }
//   -> { status: "pending_payment", payment: { mode, amount, bkash_number, ... } }
//
// The submission is NOT published by this function. It only becomes visible
// after payment verification + admin approval (see admin-actions).
import { handle, json, readJson, HttpError, randomToken, sha256Hex, clientIp, assertUuid } from '../_shared/http.ts'
import { serviceClient, loadSettings, loadOwnedSubmission, visitorId, type Settings } from '../_shared/supabase.ts'
import { adTextFields, screenText } from '../_shared/contentRules.ts'
import { copySubmissionToLive } from '../_shared/live.ts'
import { isValidEmail, normalizeEmail, validateContent, validateMedia, mediaKind, type AdContentInput, type MediaInput } from '../_shared/adRules.ts'
import { inspectMp4, sniffType, videoProblem } from '../_shared/mediaInspect.ts'
import { requireHuman } from '../_shared/turnstile.ts'

const BUCKET = 'ad-submissions'
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' }
const MAX_SUBMISSIONS_PER_HOUR = Number(Deno.env.get('MAX_SUBMISSIONS_PER_HOUR') ?? '6')
// in rotation mode one person may have several ads in line, and people share networks
const MAX_SUBMISSIONS_PER_HOUR_ROTATION = Number(Deno.env.get('MAX_SUBMISSIONS_PER_HOUR_ROTATION') ?? '60')

interface CreateBody {
  action: 'create'
  content: Partial<AdContentInput>
  media: MediaInput & { optimized?: boolean }
  turnstile_token?: string
  /** optional: email updates about this submission */
  notify_email?: string
  /** random id kept in the browser: groups one person's ads (stored only as a hash) */
  device_id?: string
}
interface FinalizeBody {
  action: 'finalize'
  advertisement_id: string
  submission_token: string
}

Deno.serve(
  handle(async (req) => {
    const body = await readJson<CreateBody | FinalizeBody>(req)
    if (body.action === 'create') return json(req, await create(req, body))
    if (body.action === 'finalize') return json(req, await finalize(body))
    throw new HttpError(400, 'Unknown action.')
  }),
)

async function create(req: Request, body: CreateBody) {
  const settings = await loadSettings()
  if (!settings.submissions_open) throw new HttpError(503, 'Submissions are temporarily closed.')
  const userId = await visitorId(req)
  if (settings.login_required && !userId) throw new HttpError(401, 'Please sign in with Google to publish.', { login: 'required' })
  // bot protection (no-op until TURNSTILE_SECRET_KEY is configured)
  await requireHuman(body.turnstile_token, clientIp(req))

  const { value, errors } = validateContent(body.content ?? {}, settings.default_info_seconds)
  // word-list screening (no AI): a hit sends the ad to an admin instead of straight to the billboard
  const reviewReasons = screenText(adTextFields(value))
  const free = !settings.payments_enabled
  const notifyEmail = normalizeEmail(body.notify_email)
  if (notifyEmail && !isValidEmail(notifyEmail)) errors.notify_email = 'Please enter a valid email address, or leave it empty.'
  if (Object.keys(errors).length) throw new HttpError(422, 'Please fix the highlighted fields.', errors)

  const media: MediaInput = {
    mime: String(body.media?.mime ?? ''),
    bytes: Number(body.media?.bytes),
    duration_s: body.media?.duration_s == null ? null : Number(body.media.duration_s),
    width: body.media?.width == null ? null : Math.round(Number(body.media.width)) || null,
    height: body.media?.height == null ? null : Math.round(Number(body.media.height)) || null,
  }
  const mediaError = validateMedia(media, settings)
  if (mediaError) throw new HttpError(422, mediaError, { media: mediaError })
  const kind = mediaKind(media.mime)!

  // Basic abuse protection: limit submissions per client IP per hour.
  const db = serviceClient()
  const salt = Deno.env.get('IP_HASH_SALT') ?? Deno.env.get('SUPABASE_URL') ?? ''
  const ipHash = await sha256Hex(`${salt}:${clientIp(req)}`)
  const since = new Date(Date.now() - 3600_000).toISOString()
  const recent = async (column: 'submitter_ip_hash' | 'user_id', value: string) => {
    const { count, error } = await db.from('advertisements').select('id', { count: 'exact', head: true }).eq(column, value).gte('created_at', since)
    if (error) throw new HttpError(500, 'Could not check your recent submissions.')
    return count ?? 0
  }
  const perPerson = settings.billboard_mode === 'rotation' ? MAX_SUBMISSIONS_PER_HOUR_ROTATION : MAX_SUBMISSIONS_PER_HOUR
  // signed-in people are told apart, so those who share a network don't block each other
  if ((await recent('submitter_ip_hash', ipHash)) >= (userId ? MAX_SUBMISSIONS_PER_HOUR_ROTATION : perPerson)) {
    throw new HttpError(429, 'Too many submissions from your network. Please try again later.')
  }
  if (userId && (await recent('user_id', userId)) >= perPerson) {
    throw new HttpError(429, 'Too many submissions from your account. Please try again later.')
  }
  const device = typeof body.device_id === 'string' && /^[\w-]{16,64}$/.test(body.device_id) ? body.device_id : null
  const ownerKey = userId ? `user:${userId}` : device ? await sha256Hex(`${salt}:device:${device}`) : `ip:${ipHash}`
  await requireRoomInLine(settings, ownerKey)

  const id = crypto.randomUUID()
  const token = randomToken()
  const mediaPath = `${id}/media.${EXT[media.mime]}`
  const posterPath = kind === 'video' ? `${id}/poster.jpg` : null

  const { data: ad, error } = await db
    .from('advertisements')
    .insert({
      id,
      ...value,
      website_url: value.website_url || null,
      contact_info: value.contact_info || null,
      media_type: kind,
      submission_media_path: mediaPath,
      submission_poster_path: posterPath,
      media_mime: media.mime,
      media_bytes: media.bytes,
      media_duration_s: kind === 'video' ? media.duration_s : null,
      media_width: media.width,
      media_height: media.height,
      media_optimized: body.media?.optimized === true,
      free_submission: free,
      review_reasons: reviewReasons,
      status: 'awaiting_media',
      submitter_token_hash: await sha256Hex(token),
      submitter_ip_hash: ipHash,
      owner_key: ownerKey,
      user_id: userId,
    })
    .select('id, reference_code')
    .single()
  if (error || !ad) {
    console.error(error)
    throw new HttpError(500, 'Could not create the submission.')
  }

  if (notifyEmail) {
    // The private tracking link is only known now (the database keeps a hash of
    // the token), so the "received" email is queued with it here and becomes
    // due once the upload is finalized. Its payload is wiped once it is sent.
    const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '')
    const contact = await db.from('ad_contacts').insert({ advertisement_id: ad.id, email: notifyEmail })
    const queued = contact.error
      ? contact
      : await db.from('email_outbox').insert({
          advertisement_id: ad.id,
          kind: 'received',
          dedupe: 'received',
          status: 'waiting',
          payload: { ...(site ? { tracking_url: `${site}/track/${ad.id}#${token}` } : {}), free },
        })
    if (queued.error) {
      console.error(queued.error)
      await db.from('advertisements').delete().eq('id', ad.id)
      throw new HttpError(500, 'Could not save your email address. Please try again.')
    }
  }

  const storage = db.storage.from(BUCKET)
  const mediaUpload = await storage.createSignedUploadUrl(mediaPath)
  if (mediaUpload.error) throw new HttpError(500, 'Could not prepare the upload.')
  let posterUpload = null
  if (posterPath) {
    const p = await storage.createSignedUploadUrl(posterPath)
    if (p.error) throw new HttpError(500, 'Could not prepare the upload.')
    posterUpload = { path: posterPath, token: p.data.token, signed_url: p.data.signedUrl }
  }

  return {
    advertisement_id: ad.id,
    reference_code: ad.reference_code,
    submission_token: token,
    uploads: {
      bucket: BUCKET,
      media: { path: mediaPath, token: mediaUpload.data.token, signed_url: mediaUpload.data.signedUrl },
      poster: posterUpload,
    },
  }
}

/** Rotation mode: one person can only have so many ads on the billboard at once. */
async function requireRoomInLine(settings: Settings, ownerKey: string | null) {
  if (settings.billboard_mode !== 'rotation' || !ownerKey) return
  const { data, error } = await serviceClient().rpc('active_ads_of', { p_owner_key: ownerKey })
  if (error) throw new HttpError(500, 'Could not check your other ads.')
  const max = settings.rotation_max_per_person
  if (Number(data) >= max) {
    throw new HttpError(429, `You already have ${data} ads on the billboard, and ${max} is the most one person can have at a time. You can add another when one of them is over.`)
  }
}

async function finalize(body: FinalizeBody) {
  const adId = assertUuid(body.advertisement_id, 'advertisement id')
  const ad = await loadOwnedSubmission(adId, body.submission_token)
  const settings = await loadSettings()
  const db = serviceClient()

  if (ad.status !== 'awaiting_media') {
    // repeated finalize (e.g. a retry after a lost response): report where it stands
    if (['pending_payment', 'pending_review', 'published'].includes(ad.status)) return outcome(ad, settings)
    throw new HttpError(409, `Submission is already ${ad.status}.`)
  }

  // Verify the uploaded objects really exist and match what was declared.
  const { data: files, error } = await db.storage.from(BUCKET).list(adId, { limit: 10 })
  if (error) throw new HttpError(500, 'Could not verify the upload.')
  const byName = new Map((files ?? []).map((f) => [f.name, f]))
  const mediaFile = byName.get(ad.submission_media_path.split('/').pop()!)
  if (!mediaFile) throw new HttpError(409, 'The media file has not been uploaded yet.')
  const size = Number(mediaFile.metadata?.size ?? 0)
  const mime = String(mediaFile.metadata?.mimetype ?? '')
  const limitMb = ad.media_type === 'image' ? settings.max_image_mb : settings.max_video_mb
  if (size <= 0 || size > limitMb * 1024 * 1024 || (mime && mime !== ad.media_mime)) {
    await db.storage.from(BUCKET).remove([ad.submission_media_path])
    throw new HttpError(422, 'The uploaded file does not match the declared media.')
  }
  if (ad.submission_poster_path && !byName.get('poster.jpg')) {
    throw new HttpError(409, 'The video poster frame has not been uploaded yet.')
  }

  // Inspect the actual bytes: the browser's claims about type, duration and
  // bitrate are not trusted.
  const reject = async (message: string) => {
    await db.storage.from(BUCKET).remove([ad.submission_media_path, ...(ad.submission_poster_path ? [ad.submission_poster_path] : [])])
    throw new HttpError(422, message, { media: message })
  }
  const { data: blob, error: dlErr } = await db.storage.from(BUCKET).download(ad.submission_media_path)
  if (dlErr || !blob) throw new HttpError(500, 'Could not read the uploaded file.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const realType = sniffType(bytes.subarray(0, 16))
  if (realType !== ad.media_mime) await reject('The uploaded file is not the type it claims to be.')

  const measured: Record<string, unknown> = { media_bytes: size }
  if (ad.media_type === 'video') {
    const facts = inspectMp4(bytes.buffer)
    const problem = videoProblem(facts, settings)
    if (problem) await reject(problem)
    Object.assign(measured, {
      media_duration_s: Math.round(facts!.durationS * 1000) / 1000,
      media_width: facts!.width,
      media_height: facts!.height,
      media_codec: facts!.codec,
      media_kbps: facts!.kbps,
    })
    if (ad.submission_poster_path) {
      const { data: poster } = await db.storage.from(BUCKET).download(ad.submission_poster_path)
      const head = poster ? new Uint8Array(await poster.slice(0, 16).arrayBuffer()) : new Uint8Array()
      if (sniffType(head) !== 'image/jpeg') await reject('The video preview frame is not a valid image.')
    }
  }

  const { error: upErr } = await db
    .from('advertisements')
    .update({ status: ad.free_submission ? 'pending_review' : 'pending_payment', ...measured })
    .eq('id', adId)
    .eq('status', 'awaiting_media')
  // several uploads can be started at the same time: the database has the last word
  if (upErr?.message.includes('line_full')) await requireRoomInLine(settings, ad.owner_key)
  if (upErr) throw new HttpError(500, 'Could not finalize the submission.')

  // Free and clean: straight onto the billboard (unless admins review every free ad)
  const reasons = (ad.review_reasons ?? []) as unknown[]
  if (ad.free_submission && reasons.length === 0 && !settings.review_all_free) {
    const copy = await copySubmissionToLive(ad)
    const { error: pubErr } = await db.rpc('publish_free_advertisement', {
      p_ad_id: adId,
      p_media_url: copy.mediaUrl,
      p_poster_url: copy.posterUrl,
    })
    if (pubErr) {
      // e.g. an admin switched on manual review a moment ago: the ad simply waits for review
      console.warn('auto-publish skipped', adId, pubErr.message)
      await copy.undo()
      return outcome({ ...ad, status: 'pending_review' }, settings, true)
    }
    return outcome({ ...ad, status: 'published' }, settings)
  }
  return outcome({ ...ad, status: ad.free_submission ? 'pending_review' : 'pending_payment' }, settings)
}

/** What the editor shows next: payment, "live!", or "waiting for review" with the reasons. */
function outcome(
  ad: { id: string; reference_code: string; status: string; free_submission?: boolean; review_reasons?: unknown },
  settings: Awaited<ReturnType<typeof loadSettings>>,
  manualOverride = false,
) {
  const reasons = ((ad.review_reasons ?? []) as { category: string; field: string }[]).map((r) => ({ category: r.category, field: r.field }))
  const review =
    ad.status === 'pending_review' || (ad.status === 'pending_payment' && reasons.length)
      ? { reasons, manual_review: reasons.length === 0 && (settings.review_all_free || manualOverride) }
      : null
  if (ad.status === 'pending_payment') return { ...paymentInfo(ad, settings), free: false, review }
  return { advertisement_id: ad.id, status: ad.status, reference_code: ad.reference_code, free: !!ad.free_submission, payment: null, review }
}

function paymentInfo(ad: { id: string; reference_code: string; status: string }, settings: Awaited<ReturnType<typeof loadSettings>>) {
  return {
    advertisement_id: ad.id,
    status: ad.status,
    reference_code: ad.reference_code,
    payment: {
      mode: settings.payment_mode,
      amount: 20,
      currency: 'BDT',
      bkash_number: settings.payment_mode === 'manual' ? settings.bkash_number : null,
      bkash_account_type: settings.bkash_account_type,
    },
  }
}
