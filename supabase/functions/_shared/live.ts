// Copies a submission's media from the private `ad-submissions` bucket to the
// public `ad-live` bucket under versioned names (so CDN caches never serve a
// previous advertisement). Used by admin publishing and automatic free publishing.
import { HttpError } from './http.ts'
import { stripMetadata } from './stripMetadata.ts'
import { serviceClient } from './supabase.ts'

const SRC = 'ad-submissions'
const LIVE = 'ad-live'

async function withoutMetadata(blob: Blob, type: string): Promise<Blob> {
  try {
    return new Blob([stripMetadata(new Uint8Array(await blob.arrayBuffer())) as BlobPart], { type })
  } catch (e) {
    console.error('metadata', e)
    throw new HttpError(422, 'This file is damaged. Please save it again and upload the new copy.')
  }
}

async function copyToLive(srcPath: string, destPath: string, contentType: string): Promise<string> {
  const db = serviceClient()
  const { data: blob, error } = await db.storage.from(SRC).download(srcPath)
  if (error || !blob) throw new HttpError(409, `Submitted file is missing: ${srcPath}`)
  const up = await db.storage.from(LIVE).upload(destPath, await withoutMetadata(blob, contentType), { contentType, upsert: true, cacheControl: '31536000' })
  if (up.error) throw new HttpError(500, 'Could not copy media to the live bucket.')
  return db.storage.from(LIVE).getPublicUrl(destPath).data.publicUrl
}

export interface LiveCopy {
  mediaUrl: string
  posterUrl: string | null
  /** removes the copies again (when publishing fails) */
  undo: () => Promise<void>
}

export async function copySubmissionToLive(ad: {
  id: string
  submission_media_path: string
  submission_poster_path: string | null
  media_mime: string
}): Promise<LiveCopy> {
  const stamp = Date.now().toString(36)
  const ext = ad.submission_media_path.split('.').pop()
  const mediaDest = `${ad.id}/${stamp}.${ext}`
  const posterDest = ad.submission_poster_path ? `${ad.id}/${stamp}-poster.jpg` : null
  const mediaUrl = await copyToLive(ad.submission_media_path, mediaDest, ad.media_mime)
  const posterUrl = posterDest ? await copyToLive(ad.submission_poster_path!, posterDest, 'image/jpeg') : null
  return {
    mediaUrl,
    posterUrl,
    undo: async () => {
      await serviceClient().storage.from(LIVE).remove([mediaDest, ...(posterDest ? [posterDest] : [])])
    },
  }
}
