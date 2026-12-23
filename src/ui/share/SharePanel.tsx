import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { CloseIcon, CopyIcon } from '../icons'
import { FacebookIcon, InstagramIcon, MessengerIcon, WhatsAppIcon, XIcon } from './brandIcons'
import { isPhone, shareLinks } from './links'
import { sharePicture, type PictureKind } from './sharePicture'

const tile = 'flex min-h-[4.6rem] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.05] px-1 py-2.5 text-center text-xs font-bold leading-tight text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-45'

/**
 * Public sharing of the billboard. Links open the network's own share page.
 * Websites are not allowed to post straight into Instagram or into stories, so
 * those get a ready picture: phones hand it to the app through their own share
 * menu, computers save it.
 */
export default function SharePanel({ title, wasLive = false, onClose }: { title: string | null; /** the ad has since been replaced */ wasLive?: boolean; onClose: () => void }) {
  const url = `${window.location.origin}/`
  const text = title ? (wasLive ? `“${title}” was live on the KisuMisu billboard!` : `“${title}” is live on the KisuMisu billboard right now!`) : 'A giant 3D billboard in Dhaka, and anyone can put an ad on it!'
  const phone = isPhone()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const [note, setNote] = useState('')
  const [pics, setPics] = useState<Partial<Record<PictureKind, { file: File; src: string }>>>({})
  const [failed, setFailed] = useState(false)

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
      try {
        for (const kind of ['story', 'post'] as const) {
          const file = await sharePicture(kind, url)
          if (gone) return
          const src = URL.createObjectURL(file)
          made.push(src)
          setPics((p) => ({ ...p, [kind]: { file, src } }))
        }
      } catch (e) {
        console.error(e)
        if (!gone) setFailed(true)
      }
    }, 120)
    return () => {
      gone = true
      clearTimeout(t)
      made.forEach((s) => URL.revokeObjectURL(s))
    }
  }, [url])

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
    const p = pics[kind]
    if (!p) return
    const where = kind === 'story' ? 'Story' : 'Post'
    if (phone && navigator.canShare?.({ files: [p.file] })) {
      void copy(`Choose ${app}, then ${where}. The link is copied${kind === 'story' ? ': add it with a link sticker.' : ' for your caption.'}`)
      navigator.share({ files: [p.file] }).catch((e: Error) => {
        if (e.name !== 'AbortError') setNote('Sharing did not open. Press and hold the picture above to save it.')
      })
      return
    }
    const a = document.createElement('a')
    a.href = p.src
    a.download = p.file.name
    a.click()
    void copy(
      phone
        ? `Picture saved and link copied. Open ${app} and add it to your ${where}. If it was not saved, press and hold the picture above.`
        : kind === 'story'
          ? `Picture saved. Stories are added from the ${app} phone app: send the picture to your phone, or open this site there.`
          : `Picture saved and link copied. Create a post on ${app} and pick the picture.`,
    )
    if (!phone && kind === 'post') window.open('https://www.instagram.com/', '_blank', 'noopener')
  }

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

        <h3 className="mb-2 mt-5 text-xs font-bold text-white/60">Share a picture</h3>
        <div className="flex gap-3">
          <div className="grid aspect-[9/16] w-28 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] text-center text-xs text-white/50">
            {preview ? <img src={preview.src} alt="The billboard right now, ready to share" className="h-full w-full object-cover" /> : failed ? 'No picture available' : 'Making the picture…'}
          </div>
          <div className="grid flex-1 grid-cols-1 gap-2">
            <button type="button" className={tile} disabled={!pics.story} onClick={() => picture('story', 'Instagram')}><InstagramIcon /> Instagram story</button>
            <button type="button" className={tile} disabled={!pics.post} onClick={() => picture('post', 'Instagram')}><InstagramIcon /> Instagram post</button>
            <button type="button" className={tile} disabled={!pics.story} onClick={() => picture('story', 'Facebook')}><FacebookIcon /> Facebook story</button>
          </div>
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
