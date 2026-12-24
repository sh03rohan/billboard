import * as THREE from 'three'
import gsap from 'gsap'
import { OVERLAY_H, OVERLAY_W, SCREEN_ASPECT, type BillboardContent } from './constants'
import { OverlayPainter, emptyAnim, type OverlayAnim } from './overlayPainter'
import { createLedUniforms, type LedUniforms } from './ledMaterial'
import { serverNow } from '../lib/time'
import { ensureFontsFor, fontsReady } from '../lib/fonts'

export type Phase = 'empty' | 'loading' | 'video' | 'reveal' | 'hold' | 'outro' | 'still'

interface LoadedMedia {
  kind: 'image' | 'video'
  /** Element drawable by canvas 2D (used by the flat preview). */
  source: HTMLImageElement | HTMLVideoElement
  texture: THREE.Texture
  aspect: number
  video?: HTMLVideoElement
  poster?: { image: HTMLImageElement; texture: THREE.Texture; aspect: number }
}

/** One turn in rotation mode: the ad is on from `start` (server clock, ms) for `seconds`. */
export interface PresenterTurn {
  start: number
  seconds: number
}
/** how long the information takes to appear and be read at the end (or start) of a turn */
const TURN_INFO_S = 5

/** Fraction of the video after which the information reveal begins. */
export const REVEAL_AT = 0.87

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`image failed: ${url}`))
    img.src = url
  })
}

function makeVideo(url: string): HTMLVideoElement {
  const video = document.createElement('video')
  video.crossOrigin = 'anonymous'
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.setAttribute('playsinline', '')
  video.setAttribute('webkit-playsinline', '')
  video.preload = 'auto'
  video.loop = false
  video.src = url
  return video
}

export function imageTexture(img: HTMLImageElement): THREE.Texture {
  const t = new THREE.Texture(img)
  t.colorSpace = THREE.SRGBColorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 8
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/**
 * Drives everything shown on the LED surface: media playback, the
 * video → transition → information-reveal cycle, image presentation, and
 * content switches. Owns the shader uniforms, so any number of meshes (the
 * city billboard, the editor's 3D preview) can display the same presenter.
 */
export class BillboardPresenter {
  readonly uniforms: LedUniforms
  readonly overlay: OverlayPainter
  readonly overlayTexture: THREE.CanvasTexture
  readonly reducedMotion: boolean

  protected content: BillboardContent | null = null
  private media: LoadedMedia | null = null
  private phase: Phase = 'empty'
  protected anim: OverlayAnim = emptyAnim()
  protected fieldProxies = [{ v: 0 }, { v: 0 }, { v: 0 }, { v: 0 }]
  private timeline: gsap.core.Timeline | null = null
  private switchTween: gsap.core.Tween | null = null
  protected dirty = true
  private loadToken = 0
  private startedAt = 0
  private clock = 0
  private disposed = false
  private revealStarted = false
  private turn: PresenterTurn | null = null
  /** the next ad's media, already downloading */
  private warmed: { key: string; video: HTMLVideoElement | null; images: Promise<unknown>[] } | null = null
  private unlockHandler: (() => void) | null = null
  private listeners = new Set<() => void>()

  constructor(opts: { reducedMotion?: boolean } = {}) {
    this.reducedMotion = !!opts.reducedMotion
    this.uniforms = createLedUniforms()
    this.overlay = new OverlayPainter()
    this.overlay.reducedMotion = this.reducedMotion
    this.overlayTexture = new THREE.CanvasTexture(this.overlay.canvas)
    this.overlayTexture.colorSpace = THREE.SRGBColorSpace
    this.overlayTexture.anisotropy = 8
    this.overlayTexture.minFilter = THREE.LinearMipmapLinearFilter
    this.uniforms.uOverlay.value = this.overlayTexture
    this.uniforms.uMap.value = this.overlayTexture // valid placeholder sampler
    fontsReady().then(() => {
      if (this.disposed) return
      this.overlay.relayout()
      this.dirty = true
    })
  }

  /** Subscribe to phase/media changes (used by UI that mirrors state). */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }

  get currentPhase(): Phase {
    return this.phase
  }

  /** Read-only playback snapshot for UI (editor timeline). */
  get playback(): { kind: 'image' | 'video' | 'none'; time: number; duration: number } {
    const v = this.media?.video
    if (v) return { kind: 'video', time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0 }
    return { kind: this.media ? 'image' : 'none', time: 0, duration: 0 }
  }

  get currentContent(): BillboardContent | null {
    return this.content
  }

  get video(): HTMLVideoElement | null {
    return this.media?.video ?? null
  }

  // ---------------------------------------------------------------------------
  // Content
  // ---------------------------------------------------------------------------
  /** `turn`: play it once within this turn, instead of repeating until something else comes. */
  setContent(next: BillboardContent | null, turn: PresenterTurn | null = null) {
    if (this.disposed) return
    if (next === null && this.content === null) return
    const sameTurn = turn?.start === this.turn?.start
    this.turn = turn
    if (sameTurn && next?.key === this.content?.key && next?.key !== undefined) {
      // same media, maybe edited text (editor live preview)
      if (next && this.content && JSON.stringify(next) !== JSON.stringify(this.content)) {
        this.content = next
        this.overlay.setContent(next)
        this.loadScriptFonts(next)
        this.dirty = true
      }
      return
    }
    const hadSomething = this.content !== null
    const token = ++this.loadToken
    this.switchTween?.kill()
    if (hadSomething && !this.reducedMotion) {
      this.switchTween = gsap.to(this.uniforms.uSwitch, {
        value: 1,
        duration: 0.55,
        ease: 'power2.in',
        onComplete: () => {
          if (token === this.loadToken) void this.apply(next, token)
        },
      })
    } else {
      void this.apply(next, token)
    }
  }

  /** Starts downloading what comes next, so the change is instant. */
  warm(next: BillboardContent) {
    if (this.disposed || !next.media || next.key === this.content?.key || next.key === this.warmed?.key) return
    this.dropWarmed()
    const m = next.media
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    const still = m.type === 'image' ? m.url : m.posterUrl
    let video: HTMLVideoElement | null = null
    if (m.type === 'video' && !saveData) {
      video = makeVideo(m.url)
      video.load()
    }
    this.warmed = { key: next.key, video, images: still ? [loadImage(still).catch(() => {})] : [] }
  }

  private dropWarmed() {
    const v = this.warmed?.video
    this.warmed = null
    if (!v) return
    v.removeAttribute('src')
    v.load()
  }

  /** Restarts the presentation of the current content from the beginning. */
  restart() {
    if (!this.content) return
    const c = this.content
    this.content = null
    void this.apply(c, ++this.loadToken)
  }

  /** Skips straight to the information reveal (editor preview helper). */
  jumpToReveal() {
    const v = this.media?.video
    if (v && Number.isFinite(v.duration)) {
      if (this.phase !== 'video') return
      v.currentTime = Math.max(0, v.duration * REVEAL_AT - 0.4)
      return
    }
    if (this.phase === 'still') this.startStillCycle(0)
  }

  private loadScriptFonts(c: BillboardContent) {
    const text = [c.title, c.description, c.cta_text, c.contact_info ?? '', ...c.custom_fields.flatMap((f) => [f.label, f.value])].join(' ')
    void ensureFontsFor(text).then((loaded) => {
      if (!loaded || this.disposed || this.content !== c) return
      this.overlay.relayout()
      this.dirty = true
    })
  }

  /** Updates text/fields of the current content without reloading media. */
  updateText(next: BillboardContent) {
    if (!this.content) return this.setContent(next)
    this.content = { ...next, media: this.content.media, key: this.content.key }
    this.overlay.setContent(this.content)
    this.loadScriptFonts(this.content)
    this.dirty = true
  }

  private async apply(next: BillboardContent | null, token: number) {
    this.stopCycle()
    this.releaseMedia()
    this.content = next
    this.overlay.setContent(next)
    if (next) this.loadScriptFonts(next)
    this.resetAnim()
    this.uniforms.uHasMedia.value = 0
    this.uniforms.uHouse.value = next?.house ? 1 : 0
    this.uniforms.uMap.value = this.overlayTexture
    this.revealStarted = false

    if (!next) {
      this.phase = 'empty'
      this.fadeSwitchIn()
      this.emit()
      return
    }

    this.phase = 'loading'
    this.emit()

    if (!next.media) {
      this.fadeSwitchIn()
      this.startStillCycle(next.house ? 1.2 : 2.5)
      return
    }

    try {
      if (next.media.type === 'image') {
        const img = await loadImage(next.media.url)
        if (token !== this.loadToken) return
        this.media = {
          kind: 'image',
          source: img,
          texture: imageTexture(img),
          aspect: img.naturalWidth / Math.max(1, img.naturalHeight),
        }
        this.showMedia(this.media.texture, this.media.aspect)
        this.fadeSwitchIn()
        this.startStillCycle(3.5)
      } else {
        await this.loadVideo(next, token)
      }
    } catch (err) {
      if (token !== this.loadToken) return
      console.warn('[billboard] media failed, showing fallback', err)
      this.fadeSwitchIn()
      this.startStillCycle(1.5)
    }
    this.emit()
  }

  private async loadVideo(next: BillboardContent, token: number) {
    const m = next.media!
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    if (conn?.saveData && m.posterUrl && /^https?:/i.test(m.url)) {
      // Data Saver is on: show the poster with the normal reveal cycle and skip
      // the video download entirely.
      const img = await loadImage(m.posterUrl)
      if (token !== this.loadToken) return
      this.media = { kind: 'image', source: img, texture: imageTexture(img), aspect: img.naturalWidth / Math.max(1, img.naturalHeight) }
      this.showMedia(this.media.texture, this.media.aspect)
      this.fadeSwitchIn()
      this.startStillCycle(3.5)
      return
    }
    // Poster first, so the screen is never black while the video buffers.
    let poster: LoadedMedia['poster']
    if (m.posterUrl) {
      try {
        const img = await loadImage(m.posterUrl)
        if (token !== this.loadToken) return
        poster = { image: img, texture: imageTexture(img), aspect: img.naturalWidth / Math.max(1, img.naturalHeight) }
        this.showMedia(poster.texture, poster.aspect)
        this.fadeSwitchIn()
      } catch {
        /* poster optional */
      }
    }

    const ready = this.warmed?.key === next.key && this.warmed.video && !this.warmed.video.error ? this.warmed.video : null
    if (ready) this.warmed = null
    const video = ready ?? makeVideo(m.url)

    const texture = new THREE.VideoTexture(video)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = false

    this.media = { kind: 'video', source: video, video, texture, aspect: 16 / 9, poster }

    await new Promise<void>((resolve, reject) => {
      const ok = () => {
        cleanup()
        resolve()
      }
      const fail = () => {
        cleanup()
        reject(new Error('video failed to load'))
      }
      const cleanup = () => {
        video.removeEventListener('loadeddata', ok)
        video.removeEventListener('error', fail)
      }
      video.addEventListener('loadeddata', ok)
      video.addEventListener('error', fail)
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) ok()
      else if (!ready) video.load()
    }).catch((err) => {
      if (token !== this.loadToken) return
      // Video failed: fall back to the poster image presentation.
      if (poster) {
        texture.dispose()
        this.media = { kind: 'image', source: poster.image, texture: poster.texture, aspect: poster.aspect }
        this.startStillCycle(3.5)
        return
      }
      throw err
    })
    if (token !== this.loadToken || this.media?.kind !== 'video') return

    this.media.aspect = video.videoWidth / Math.max(1, video.videoHeight)
    this.showMedia(texture, this.media.aspect)
    this.fadeSwitchIn()
    video.addEventListener('error', this.onVideoError)
    this.startedAt = this.clock
    if (this.turn) {
      this.startTurn(video)
      this.emit()
      return
    }
    video.addEventListener('ended', this.onVideoEnded)
    if (next.info_position === 'before') {
      // Text first: hold the first frame behind the information screen, then play.
      texture.needsUpdate = true
      this.startInfoFirst(video)
      return
    }
    this.phase = 'video'
    this.play(video)
    this.emit()
  }

  /**
   * "Text first" video ads: reveal the information over the paused first frame,
   * hold it, then start the video as the text clears. From then on the cycle
   * is the usual video → information → video.
   */
  private startInfoFirst(video: HTMLVideoElement) {
    this.stopCycle()
    this.revealStarted = true
    this.phase = 'reveal'
    const hold = this.content?.info_display_seconds ?? 6
    const tl = this.buildReveal(gsap.timeline(), 1)
    tl.call(() => {
      this.phase = 'hold'
      this.emit()
    }, undefined, '>')
    tl.to({}, { duration: hold })
    tl.call(() => {
      this.phase = 'outro'
      // from here the normal end-of-video reveal must be able to start, even
      // on a device slow enough that the video ends before this outro does
      this.revealStarted = false
      this.play(video)
      this.emit()
    })
    this.buildOutro(tl, '>')
    tl.call(
      () => {
        if (this.phase !== 'outro') return
        this.phase = 'video'
        this.emit()
      },
      undefined,
      '>',
    )
    this.timeline = tl
    this.emit()
  }

  /**
   * One turn in rotation mode: the media, then the information until the next
   * ad comes on (or the information first, for "text first" videos). Someone who
   * arrives in the middle joins at that point.
   */
  private startTurn(video: HTMLVideoElement | null = null) {
    this.stopCycle()
    this.revealStarted = true // the end-of-video reveal of the normal cycle stays off
    this.startedAt = this.clock
    const seconds = this.turn!.seconds
    const elapsed = Math.max(0, (serverNow() - this.turn!.start) / 1000)
    const infoFirst = !!video && this.content?.info_position === 'before'
    const videoFrom = infoFirst ? elapsed - TURN_INFO_S : elapsed
    if (video && videoFrom > 1 && videoFrom < video.duration) video.currentTime = videoFrom
    this.phase = video ? 'video' : 'still'
    const tl = gsap.timeline()
    if (infoFirst && elapsed < TURN_INFO_S - 2) {
      this.phase = 'reveal'
      this.buildReveal(tl, 1)
      const out = TURN_INFO_S - elapsed
      tl.call(() => {
        this.phase = 'video'
        this.play(video!)
      }, undefined, out)
      // whatever is still appearing at that moment has to make way
      const leave = gsap.timeline()
      this.buildOutro(leave, 0)
      tl.add(leave, Math.max(out, tl.duration()))
    } else {
      if (video) this.play(video)
      if (!infoFirst) {
        const reveal = gsap.timeline()
        reveal.call(() => {
          this.phase = 'reveal'
        }, undefined, 0)
        this.buildReveal(reveal, this.uniforms.uHasMedia.value ? 1 : 0.3)
        tl.add(reveal, Math.max(0, seconds - TURN_INFO_S - elapsed))
      }
    }
    this.timeline = tl
  }

  private play(video: HTMLVideoElement) {
    video.play().catch(() => {
      // Autoplay blocked (e.g. iOS low-power mode): retry on first interaction.
      if (this.unlockHandler) return
      this.unlockHandler = () => {
        this.unlockHandler = null
        if (this.media?.video === video) video.play().catch(() => {})
      }
      window.addEventListener('pointerdown', this.unlockHandler, { once: true })
      window.addEventListener('keydown', this.unlockHandler, { once: true })
    })
  }

  private onVideoError = () => {
    const poster = this.media?.poster
    if (!poster || !this.media?.video) return
    const v = this.media.video
    v.removeEventListener('ended', this.onVideoEnded)
    v.removeEventListener('error', this.onVideoError)
    this.media.texture.dispose()
    this.media = { kind: 'image', source: poster.image, texture: poster.texture, aspect: poster.aspect }
    this.showMedia(poster.texture, poster.aspect)
    this.stopCycle()
    this.startStillCycle(2)
  }

  protected showMedia(texture: THREE.Texture, aspect: number) {
    this.uniforms.uMapIsVideo.value = texture instanceof THREE.VideoTexture ? 1 : 0
    this.uniforms.uMap.value = texture
    this.uniforms.uHasMedia.value = 1
    this.mediaAspect = aspect
    this.updateTransform(1, 0, 0)
  }

  private mediaAspect = SCREEN_ASPECT

  /**
   * Cover-crop the media to the billboard's aspect ratio ("smart crop": keeps
   * the horizontal centre and biases vertical crops slightly upward, where
   * faces and headlines usually are), with optional Ken Burns zoom/pan.
   */
  protected updateTransform(zoom: number, panX: number, panY: number) {
    const ma = this.mediaAspect
    let sx = 1
    let sy = 1
    if (ma > SCREEN_ASPECT) sx = SCREEN_ASPECT / ma
    else sy = ma / SCREEN_ASPECT
    sx /= zoom
    sy /= zoom
    const ox = (1 - sx) * (0.5 + panX * 0.5)
    const oy = (1 - sy) * (0.56 + panY * 0.4)
    this.uniforms.uMapXform.value.set(sx, sy, Math.min(1 - sx, Math.max(0, ox)), Math.min(1 - sy, Math.max(0, oy)))
  }

  private fadeSwitchIn() {
    this.switchTween?.kill()
    if (this.uniforms.uSwitch.value <= 0) return
    this.switchTween = gsap.to(this.uniforms.uSwitch, { value: 0, duration: 0.7, ease: 'power2.out' })
  }

  // ---------------------------------------------------------------------------
  // Presentation cycle
  // ---------------------------------------------------------------------------
  private resetAnim() {
    this.anim = emptyAnim()
    this.fieldProxies.forEach((p) => (p.v = 0))
    this.uniforms.uDim.value = 0
    this.uniforms.uGrad.value = 0
    this.dirty = true
  }

  private stopCycle() {
    this.timeline?.kill()
    this.timeline = null
  }

  private markDirty = () => {
    this.dirty = true
  }

  /** Builds the information-reveal sequence onto a timeline. */
  protected buildReveal(tl: gsap.core.Timeline, dimTo: number) {
    const rm = this.reducedMotion
    const k = rm ? 0.5 : 1
    const n = this.content?.custom_fields.length ?? 0
    tl.to(this.uniforms.uDim, { value: dimTo, duration: 1.3 * k, ease: 'power2.inOut' }, 0)
      .to(this.uniforms.uGrad, { value: 1, duration: 1.3 * k, ease: 'power2.inOut' }, 0)
      .to(this.anim, { accent: 1, duration: 0.7 * k, ease: 'power3.out', onUpdate: this.markDirty }, 0.35 * k)
      .to(this.anim, { title: 1, duration: 1.1 * k, ease: 'none', onUpdate: this.markDirty }, 0.45 * k)
      .to(this.anim, { desc: 1, duration: 0.8 * k, ease: 'none', onUpdate: this.markDirty }, 1.0 * k)
    for (let i = 0; i < n; i++) {
      tl.to(this.fieldProxies[i], { v: 1, duration: 0.6 * k, ease: 'none', onUpdate: this.syncFields }, (1.3 + i * 0.14) * k)
    }
    const ctaAt = (1.3 + n * 0.14 + 0.1) * k
    tl.to(this.anim, { cta: 1, duration: 0.6 * k, ease: 'none', onUpdate: this.markDirty }, ctaAt)
    tl.to(this.anim, { meta: 1, duration: 0.6 * k, ease: 'none', onUpdate: this.markDirty }, ctaAt + 0.25 * k)
    return tl
  }

  protected buildOutro(tl: gsap.core.Timeline, at: number | string) {
    const k = this.reducedMotion ? 0.6 : 1
    tl.to(
      this.anim,
      { accent: 0, title: 0, desc: 0, cta: 0, meta: 0, duration: 0.6 * k, ease: 'power2.in', onUpdate: this.markDirty },
      at,
    )
    tl.to(this.fieldProxies, { v: 0, duration: 0.5 * k, ease: 'power2.in', onUpdate: this.syncFields }, at)
    tl.to(this.uniforms.uDim, { value: 0, duration: 0.9 * k, ease: 'power2.inOut' }, `${at}+=0.2`)
    tl.to(this.uniforms.uGrad, { value: 0, duration: 0.9 * k, ease: 'power2.inOut' }, `${at}+=0.2`)
    return tl
  }

  protected syncFields = () => {
    this.fieldProxies.forEach((p, i) => (this.anim.fields[i] = p.v))
    this.dirty = true
  }

  /** Image / house cycle: clean media → reveal → hold → outro → repeat. */
  private startStillCycle(cleanSeconds: number) {
    if (this.turn) return this.startTurn()
    this.stopCycle()
    this.phase = 'still'
    this.startedAt = this.clock
    const hold = this.content?.info_display_seconds ?? 6
    const tl = gsap.timeline({ delay: cleanSeconds, onComplete: () => this.startStillCycle(cleanSeconds) })
    tl.call(() => (this.phase = 'reveal'))
    this.buildReveal(tl, this.uniforms.uHasMedia.value ? 1 : 0.3)
    tl.call(() => (this.phase = 'hold'), undefined, '>')
    tl.to({}, { duration: hold + 1 })
    tl.call(() => (this.phase = 'outro'))
    this.buildOutro(tl, '>')
    tl.call(() => (this.phase = 'still'), undefined, '>')
    this.timeline = tl
  }

  private startVideoReveal() {
    if (this.revealStarted) return
    this.revealStarted = true
    this.stopCycle()
    this.phase = 'reveal'
    this.timeline = this.buildReveal(gsap.timeline(), 1)
    this.emit()
  }

  private onVideoEnded = () => {
    const video = this.media?.video
    if (!video) return
    this.startVideoReveal()
    this.phase = 'hold'
    const hold = this.content?.info_display_seconds ?? 6
    // let the reveal finish, then hold the information screen
    const prev = this.timeline
    const remaining = prev ? Math.max(0, prev.duration() - prev.time()) : 0
    const tl = gsap.timeline({ delay: remaining + hold })
    tl.call(() => {
      this.phase = 'outro'
      video.currentTime = 0
      this.play(video)
    })
    this.buildOutro(tl, '>')
    tl.call(
      () => {
        this.phase = 'video'
        this.revealStarted = false
        this.emit()
      },
      undefined,
      '>',
    )
    this.timeline = tl
    this.emit()
  }

  // ---------------------------------------------------------------------------
  // Frame update
  // ---------------------------------------------------------------------------
  /** Call once per rendered frame. Returns true if the overlay repainted. */
  tick(dt: number): boolean {
    this.clock += dt
    this.uniforms.uTime.value = this.clock

    const m = this.media
    if (m?.kind === 'video' && m.video && (this.phase === 'video' || (this.phase === 'outro' && !this.revealStarted))) {
      const v = m.video
      if (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration * REVEAL_AT) {
        this.startVideoReveal()
      }
    }

    // Ken Burns drift for still images
    if (m?.kind === 'image' && !this.reducedMotion) {
      const t = this.clock - this.startedAt
      const zoom = 1.0 + 0.06 * (0.5 - 0.5 * Math.cos((t * Math.PI * 2) / 36))
      this.updateTransform(zoom, Math.sin(t * 0.07) * 0.6, Math.cos(t * 0.05) * 0.3)
    }

    if (this.dirty) {
      this.dirty = false
      this.overlay.paint(this.anim)
      this.overlayTexture.needsUpdate = true
      return true
    }
    return false
  }

  /**
   * Flat 2D rendition of the screen for the editor preview and the no-WebGL
   * fallback. Mirrors the shader composite.
   */
  drawFlat(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const u = this.uniforms
    ctx.save()
    ctx.fillStyle = '#12061a'
    ctx.fillRect(0, 0, w, h)
    const m = this.media
    const src =
      m?.kind === 'video' && m.video && m.video.readyState >= 2 ? m.video : m?.kind === 'video' ? m.poster?.image : m?.source
    if (src && u.uHasMedia.value > 0) {
      const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth
      const sh = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight
      const x = u.uMapXform.value
      // uv → source rect (v is bottom-up in the shader)
      const sx = x.z * sw
      const sWidth = x.x * sw
      const sHeight = x.y * sh
      const sy = (1 - x.w - x.y) * sh
      try {
        ctx.drawImage(src, sx, sy, sWidth, sHeight, 0, 0, w, h)
      } catch {
        /* frame not ready */
      }
    } else {
      const t = u.uTime.value * 0.12
      const g = ctx.createLinearGradient(0, 0, w, h)
      g.addColorStop(0, '#2b0634')
      g.addColorStop(0.5 + Math.sin(t) * 0.2, '#7a0f4c')
      g.addColorStop(1, '#a8460c')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }
    // dim + gradients
    const dim = u.uDim.value * 0.6
    if (dim > 0.001) {
      ctx.fillStyle = `rgba(0,0,0,${dim})`
      ctx.fillRect(0, 0, w, h)
    }
    const gr = u.uGrad.value
    if (gr > 0.001) {
      const lg = ctx.createLinearGradient(0, 0, w, 0)
      lg.addColorStop(0, `rgba(0,0,0,${0.7 * gr})`)
      lg.addColorStop(0.72, 'rgba(0,0,0,0)')
      ctx.fillStyle = lg
      ctx.fillRect(0, 0, w, h)
      const rg = ctx.createLinearGradient(w * 0.56, 0, w, 0)
      rg.addColorStop(0, 'rgba(0,0,0,0)')
      rg.addColorStop(1, `rgba(0,0,0,${0.55 * gr})`)
      ctx.fillStyle = rg
      ctx.fillRect(0, 0, w, h)
    }
    ctx.drawImage(this.overlay.canvas, 0, 0, OVERLAY_W, OVERLAY_H, 0, 0, w, h)
    if (u.uSwitch.value > 0.001) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.97, u.uSwitch.value * 1.6)})`
      ctx.fillRect(0, 0, w, h)
    }
    ctx.restore()
  }

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------
  private releaseMedia() {
    const m = this.media
    this.media = null
    if (!m) return
    if (m.video) {
      const v = m.video
      v.removeEventListener('ended', this.onVideoEnded)
      v.removeEventListener('error', this.onVideoError)
      v.pause()
      v.removeAttribute('src')
      v.load()
    }
    m.texture.dispose()
    m.poster?.texture.dispose()
  }

  dispose() {
    this.disposed = true
    this.loadToken++
    this.stopCycle()
    this.switchTween?.kill()
    if (this.unlockHandler) {
      window.removeEventListener('pointerdown', this.unlockHandler)
      window.removeEventListener('keydown', this.unlockHandler)
    }
    this.releaseMedia()
    this.dropWarmed()
    this.overlayTexture.dispose()
    this.listeners.clear()
  }
}
