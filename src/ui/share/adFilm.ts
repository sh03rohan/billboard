import * as THREE from 'three'
import gsap from 'gsap'
import { ALL_FORMATS, BlobSource, CanvasSink, Input, type WrappedCanvas } from 'mediabunny'
import { BillboardPresenter, imageTexture, loadImage } from '../../billboard/presenter'
import type { BillboardContent } from '../../billboard/constants'
import { ensureFontsFor, fontsReady } from '../../lib/fonts'

/** How much of a video ad goes into the short share video. */
export const SHORT_CLIP = 20

/**
 * One ad playing on its own copy of the LED screen, moved to an exact time
 * instead of running live. The billboard itself is not touched, so the ad can
 * be any ad, also one that has been replaced.
 */
export class AdFilm extends BillboardPresenter {
  /** seconds until the ad's text has been shown completely */
  length = 6.5
  private tl: gsap.core.Timeline | null = null
  private input: Input | null = null
  private sink: CanvasSink | null = null
  private reader: AsyncGenerator<WrappedCanvas | null> | null = null
  private screen = document.createElement('canvas')
  private screenTexture: THREE.CanvasTexture | null = null
  private image: THREE.Texture | null = null
  private clip = 0
  private clipFrom = 0
  private at = -1

  async load(ad: BillboardContent, maxClip = SHORT_CLIP) {
    this.content = ad
    this.overlay.setContent(ad)
    this.uniforms.uHouse.value = ad.house ? 1 : 0
    await fontsReady()
    await ensureFontsFor([ad.title, ad.description, ad.cta_text, ad.contact_info ?? '', ...ad.custom_fields.flatMap((f) => [f.label, f.value])].join(' '))
    this.overlay.relayout()
    let clean = ad.media ? 4.5 : 1.2
    if (ad.media?.type === 'image') {
      const img = await loadImage(ad.media.url)
      this.image = imageTexture(img)
      this.showMedia(this.image, img.naturalWidth / Math.max(1, img.naturalHeight))
    } else if (ad.media) {
      const r = await fetch(ad.media.url)
      if (!r.ok) throw new Error(`ad video ${r.status}`)
      this.input = new Input({ formats: ALL_FORMATS, source: new BlobSource(await r.blob()) })
      const track = await this.input.getPrimaryVideoTrack()
      if (!track || !(await track.canDecode())) throw new Error('this browser cannot read the ad video')
      this.clip = Math.min(maxClip, await this.input.computeDuration())
      this.screen.width = Math.min(1280, track.displayWidth)
      this.screen.height = Math.round((this.screen.width * track.displayHeight) / track.displayWidth)
      this.sink = new CanvasSink(track, { width: this.screen.width, height: this.screen.height, fit: 'fill', poolSize: 3 })
      this.screenTexture = new THREE.CanvasTexture(this.screen)
      this.screenTexture.colorSpace = THREE.SRGBColorSpace
      this.screenTexture.generateMipmaps = false
      this.screenTexture.minFilter = THREE.LinearFilter
      this.showMedia(this.screenTexture, track.displayWidth / track.displayHeight)
      clean = this.clip
    }
    const tl = gsap.timeline({ paused: true })
    const reveal = this.buildReveal(gsap.timeline(), ad.media ? 1 : 0.3)
    const HOLD = 2.4
    if (this.clip && ad.info_position === 'before') {
      tl.add(reveal, 0.6)
      this.clipFrom = 0.6 + reveal.duration() + HOLD
      this.buildOutro(tl, this.clipFrom)
      this.length = this.clipFrom + this.clip
    } else {
      const from = Math.max(0.5, clean - 0.6)
      tl.add(reveal, from)
      this.length = from + reveal.duration() + HOLD
    }
    this.tl = tl
    await this.seek(0)
  }

  /** The decoded video frame for a time; `frames` lists every time that will be asked for, in order. */
  prepare(frames: number[]) {
    this.reader = this.sink?.canvasesAtTimestamps(frames.map((t) => this.mediaTime(t))) ?? null
  }
  private mediaTime(t: number) {
    return Math.min(Math.max(0, t - this.clipFrom), Math.max(0, this.clip - 0.05))
  }

  async seek(t: number) {
    if (this.sink && t !== this.at) {
      const next = this.reader ? (await this.reader.next()).value : await this.sink.getCanvas(this.mediaTime(t))
      if (next) {
        this.screen.getContext('2d')!.drawImage(next.canvas, 0, 0)
        this.screenTexture!.needsUpdate = true
      }
    }
    this.at = t
    if (this.image) this.updateTransform(1 + 0.05 * Math.min(1, t / 12), 0, 0)
    this.tl?.time(Math.min(t, this.tl.duration()), false)
    this.syncFields()
    this.uniforms.uTime.value = t
    this.overlay.paint(this.anim)
    this.overlayTexture.needsUpdate = true
  }

  /** A good moment for a still picture. */
  get stillAt() {
    return this.clip ? this.clipFrom + this.clip * 0.35 : 2
  }

  override dispose() {
    void this.reader?.return(undefined)
    this.tl?.kill()
    this.input?.dispose()
    this.image?.dispose()
    this.screenTexture?.dispose()
    super.dispose()
  }
}
