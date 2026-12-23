import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { CloseIcon, CopyIcon } from '../icons'
import { FacebookIcon, InstagramIcon, MessengerIcon, WhatsAppIcon, XIcon } from './brandIcons'
import { isPhone, shareLinks } from './links'
import { cityCamera, sharePicture, type PictureKind } from './sharePicture'
import type { BillboardContent } from '../../billboard/constants'
import { detectTier } from '../../scene/quality'
import type { ShareVideo } from './shareVideo'

/** What is being shared: the billboard as it is now, or (`own`) one particular ad, also after it was replaced. */
export interface ShareSubject {
  ad: BillboardContent | null
  own?: boolean
  wasLive?: boolean
}

const tile = 'flex min-h-[4.6rem] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-1 py-2.5 text-center text-xs font-bold leading-tight text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-45'

/**
 * Public sharing of the billboard. Links open the network's own share page.
 * Websites are not allowed to post straight into Instagram or into stories, so
 * those get a ready picture: phones hand it to the app through their own share
 * menu, computers save it.
 */
export default function SharePanel({ ad, own = false, wasLive = false, onClose }: ShareSubject & { onClose: () => void }) {
  const url = `${window.location.origin}/`
  const title = ad && !ad.house ? ad.title : null
  const text = title ? (wasLive ? `“${title}” was live on the KisuMisu billboard!` : `“${title}” is live on the KisuMisu billboard right now!`) : 'A giant 3D billboard in Dhaka, and anyone can put an ad on it!'
  const phone = isPhone()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const [note, setNote] = useState('')
  const [pics, setPics] = useState<Partial<Record<PictureKind, { file: File; src: string }>>>({})
  const [failed, setFailed] = useState(false)
  // 'no': this device or view cannot make videos, so only pictures are offered
  const [canVideo, setCanVideo] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [video, setVideo] = useState<(ShareVideo & { src: string }) | null>(null)
  const [useVideo, setUseVideo] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const job = useRef<AbortController | null>(null)
  const running = useRef<Promise<unknown> | null>(null)
  const subject = useRef(ad)
  const making = progress !== null
  const [picsDone, setPicsDone] = useState(false)
  const [madeFull, setMadeFull] = useState(false)
  const autoStarted = useRef(false)

  useEffect(() => {
    let gone = false
    if (subject.current && cityCamera.current) void import('./shareVideo').then((m) => m.canMakeVideo()).then((ok) => !gone && setCanVideo(ok)).catch(() => {})
    return () => {
      gone = true
      job.current?.abort()
    }
  }, [])
  // long video ads can be shared whole or as a short version
  const [adSeconds, setAdSeconds] = useState(0)
  useEffect(() => {
    const m = subject.current?.media
    if (m?.type !== 'video') return
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => setAdSeconds(Number.isFinite(v.duration) ? v.duration : 0)
    v.src = m.url
    return () => {
      v.onloadedmetadata = null
      v.removeAttribute('src')
      v.load()
    }
  }, [])
  const src = video?.src
  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src])

  const makeVideo = async (full: boolean) => {
    if (!subject.current) return
    job.current?.abort()
    const mine = (job.current = new AbortController())
    setNote('')
    setProgress(0)
    try {
      const m = await import('./shareVideo')
      await running.current // a cancelled one may still be putting the city back
      if (mine.signal.aborted) return
      const work = m.makeShareVideo(subject.current, { site: url, full, light: isPhone() || detectTier() === 'low', preview: canvas.current, onProgress: (v) => !mine.signal.aborted && setProgress(v), signal: mine.signal })
      running.current = work.catch(() => {})
      const v = await work
      if (mine.signal.aborted) return
      setVideo({ ...v, src: URL.createObjectURL(v.file) })
      setMadeFull(full)
      setUseVideo(true)
      setNote('Your video is ready. Pick where to share it.')
    } catch (e) {
      if (mine.signal.aborted) return
      console.error(e)
      setNote(`The video could not be made. ${e instanceof Error && /city|browser/.test(e.message) ? e.message : 'You can still share the picture.'}`)
    } finally {
      if (!mine.signal.aborted) setProgress(null)
    }
  }
  const cancel = () => {
    job.current?.abort()
    setProgress(null)
    setNote('Video cancelled.')
  }
  // a head start: by the time someone picks an app, much of the video is done
  useEffect(() => {
    if (!picsDone || !canVideo || autoStarted.current) return
    autoStarted.current = true
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
    void makeVideo(false)
  }, [picsDone, canVideo]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation() // may sit on top of another panel: close only this one
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  // made as soon as the panel opens: a phone's share menu must open inside the tap itself
  useEffect(() => {
    let gone = false
    const made: string[] = []
    const t = setTimeout(async () => {
      let film: import('./adFilm').AdFilm | null = null
      try {
        if (own && subject.current && cityCamera.current) {
          film = new (await import('./adFilm')).AdFilm()
          await film.load(subject.current)
          await film.seek(film.stillAt)
        }
        for (const kind of ['story', 'post'] as const) {
          const file = await sharePicture(kind, url, film?.uniforms)
          if (gone) return
          const src = URL.createObjectURL(file)
          made.push(src)
          setPics((p) => ({ ...p, [kind]: { file, src } }))
        }
      } catch (e) {
        console.error(e)
        if (!gone) setFailed(true)
      } finally {
        film?.dispose()
        if (!gone) setPicsDone(true)
      }
    }, 120)
    return () => {
      gone = true
      clearTimeout(t)
      made.forEach((s) => URL.revokeObjectURL(s))
    }
  }, [url, own])

  const copy = async (done: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setNote(done)
    } catch {
      setNote(`Copy this link: ${url}`)
    }
  }

  const messenger = () => {
    if (phone) {
      void copy('Opening Messenger. If it does not open, paste the copied link in your chat.')
      window.location.href = shareLinks.messengerApp(url)
    } else {
      void copy('Link copied. Paste it in your Messenger chat.')
      window.open(shareLinks.messengerWeb, '_blank', 'noopener')
    }
  }

  const picture = (kind: PictureKind, app: 'Instagram' | 'Facebook') => {
    const p = useVideo && video ? video : pics[kind]
    if (!p) return
    const what = useVideo && video ? 'Video' : 'Picture'
    const where = kind === 'story' ? 'Story' : 'Post'
    if (phone && navigator.canShare?.({ files: [p.file] })) {
      void copy(`Choose ${app}, then ${where}. The link is copied${kind === 'story' ? ': add it with a link sticker.' : ' for your caption.'}`)
      navigator.share({ files: [p.file] }).catch((e: Error) => {
        if (e.name !== 'AbortError') setNote('Sharing did not open. Use Save instead.')
      })
      return
    }
    const a = document.createElement('a')
    a.href = p.src
    a.download = p.file.name
    a.click()
    void copy(
      phone
        ? `${what} saved and link copied. Open ${app} and add it to your ${where}.`
        : kind === 'story'
          ? `${what} saved. Stories are added from the ${app} phone app: send the file to your phone, or open this site there.`
          : `${what} saved and link copied. Create a post on ${app} and pick the file.`,
    )
    if (!phone && kind === 'post') window.open('https://www.instagram.com/', '_blank', 'noopener')
  }

  const save = () => {
    const p = useVideo && video ? video : pics.story
    if (!p) return
    const a = document.createElement('a')
    a.href = p.src
    a.download = p.file.name
    a.click()
    setNote(useVideo && video ? 'Video saved.' : 'Picture saved.')
  }
  const more = () => {
    const p = useVideo && video ? video : pics.story
    if (p) navigator.share({ files: [p.file] }).catch(() => {})
  }
  const canMenu = phone && !!(video ?? pics.story) && !!navigator.canShare?.({ files: [(video ?? pics.story)!.file] })

  const out = { target: '_blank', rel: 'noopener noreferrer', className: tile }
  const preview = pics.story ?? pics.post
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/60 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => { e.stopPropagation(); onClose() }} ref={dialogRef} tabIndex={-1}>
      <div className="glass max-h-full w-full max-w-md animate-rise overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 id="share-title" className="font-display text-2xl tracking-wide">Share the billboard</h2>
          <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close">
            <CloseIcon />
          </button>
        </div>

        <h3 className="mb-2 text-xs font-bold text-white/60">Send the link</h3>
        <div className="grid grid-cols-4 gap-2">
          <a {...out} href={shareLinks.facebook(url)}><FacebookIcon /> Facebook</a>
          <a {...out} href={shareLinks.x(url, text)}><XIcon /> X</a>
          <a {...out} href={shareLinks.whatsapp(url, text)}><WhatsAppIcon /> WhatsApp</a>
          <button type="button" className={tile} onClick={messenger}><MessengerIcon /> Messenger</button>
        </div>

        <div className="mb-2 mt-5 flex items-center justify-between">
          <h3 className="text-xs font-bold text-white/60">{canVideo ? 'Share a video or picture' : 'Share a picture'}</h3>
          {video && (
            <div className="flex rounded-full bg-white/[0.07] p-0.5" role="group" aria-label="What to share">
              {([true, false] as const).map((v) => (
                <button key={String(v)} type="button" aria-pressed={useVideo === v} onClick={() => setUseVideo(v)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${useVideo === v ? 'bg-ember-400 text-ink-950' : 'text-white/75 hover:text-white'}`}>
                  {v ? 'Video' : 'Picture'}
                </button>
              ))}
            </div>
          )}
        </div>

        {canVideo && (!video || making) && (
          <div className="mb-3">
            {making ? (
              <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                <div className="flex items-center justify-between gap-3 text-sm font-bold">
                  <span>{progress ? `Making your video… ${Math.round(progress * 100)}%` : 'Getting your ad ready…'}</span>
                  <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={cancel}>Cancel</button>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)} aria-label="Video progress">
                  <div className="h-full rounded-full bg-ember-400" style={{ width: `${(progress ?? 0) * 100}%` }} />
                </div>
                <p className="mt-2 text-xs text-white/60">Keep this page open until it is done. The picture can be shared already.</p>
              </div>
            ) : (
              <div className="flex gap-2">
                <button type="button" className="btn-primary flex-1 !px-3" onClick={() => void makeVideo(false)}>
                  {adSeconds > 22 ? 'Make a short video' : title ? 'Make a video of this ad' : 'Make a video'}
                </button>
                {adSeconds > 22 && (
                  <button type="button" className="btn-ghost flex-1 !px-3" onClick={() => void makeVideo(true)}>
                    Full ad ({Math.round(adSeconds)} s)
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex gap-3">
          <div className="relative grid aspect-[9/16] w-32 shrink-0 place-items-center self-start overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] text-center text-xs text-white/50">
            {useVideo && video ? (
              <video src={video.src} className="h-full w-full object-cover" autoPlay muted loop playsInline controls aria-label="Your video" />
            ) : preview ? (
              <img src={preview.src} alt="The billboard, ready to share" className="h-full w-full object-cover" />
            ) : failed ? (
              'No picture available'
            ) : (
              'Making the picture…'
            )}
            <canvas ref={canvas} width={270} height={480} className={`absolute inset-0 h-full w-full ${making && progress ? '' : 'hidden'}`} />
          </div>
          <div className="grid flex-1 grid-cols-1 gap-2">
            <button type="button" className={tile} disabled={!(useVideo ? video : pics.story)} onClick={() => picture('story', 'Instagram')}><InstagramIcon /> Instagram story</button>
            <button type="button" className={tile} disabled={!(useVideo ? video : pics.post)} onClick={() => picture('post', 'Instagram')}><InstagramIcon /> {useVideo ? 'Instagram post or reel' : 'Instagram post'}</button>
            <button type="button" className={tile} disabled={!(useVideo ? video : pics.story)} onClick={() => picture('story', 'Facebook')}><FacebookIcon /> Facebook story</button>
          </div>
        </div>
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn-ghost flex-1 !py-2 text-xs" disabled={!(useVideo ? video : pics.story)} onClick={save}>{useVideo ? 'Save video' : 'Save picture'}</button>
          {video && !making && !madeFull && adSeconds > 22 && <button type="button" className="btn-ghost flex-1 !py-2 text-xs" onClick={() => { setVideo(null); setUseVideo(false); void makeVideo(true) }}>Full ad ({Math.round(adSeconds)} s)</button>}
          {canMenu && <button type="button" className="btn-ghost flex-1 !py-2 text-xs" onClick={more}>More apps</button>}
        </div>

        <p className="mt-3 min-h-[2.5rem] text-sm text-ember-300" role="status">{note}</p>
        <button type="button" className="btn-ghost w-full" onClick={() => void copy('Link copied.')}>
          <CopyIcon width={15} height={15} /> Copy link
        </button>
      </div>
    </div>,
    document.body,
  )
}
