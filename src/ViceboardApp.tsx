import { useLocation, useNavigate } from 'react-router-dom'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePresenter } from './hooks/usePresenter'
import { adToContent, houseContent } from './billboard/content'
import type { TimerSource } from './scene/Billboard3D'
import { detectTier, prefersReducedMotion, qualitySettings, webglAvailable } from './scene/quality'
import { wantsDhaka } from './dhaka/support'
import { useFeedbackPrompt, useMyPublishedAd } from './hooks/useFeedbackPrompt'
import { useAccount } from './lib/account'
import { useCityView } from './hooks/useCityView'
import { useOnAir } from './hooks/useOnAir'
import { useLiveBillboard } from './hooks/useLiveBillboard'
import { fetchPublicSettings, loadStoredSubmissions } from './lib/api'
import { DEFAULT_SETTINGS, type BillboardAd, type PublicSettings } from './lib/types'
import { BACKEND_CONFIGURED } from './lib/env'
import { Hud } from './ui/Hud'
import { MainActions } from './ui/EditButton'
import type { ShareSubject } from './ui/share/SharePanel'
import { cityCamera } from './ui/share/sharePicture'
import { SceneLoader } from './ui/SceneLoader'
import { getDayLook } from './scene/dayCycle'
import { PaymentReturnBanner } from './ui/PaymentReturnBanner'
import { FlatBillboard } from './ui/FlatBillboard'
import { AccessibleBillboard } from './ui/AccessibleBillboard'
import { displayDomain } from './billboard/overlayPainter'
import { ExternalIcon, CloseIcon } from './ui/icons'
import { lazyRetry } from './lib/lazyRetry'
import { LoadBoundary, LoadFailed } from './ui/LoadBoundary'

const CityScene = lazyRetry(() => import('./scene/CityScene').then((m) => ({ default: m.CityScene })))
// models start downloading together with the engine's code, not after it
const DhakaScene = lazyRetry(() => {
  void import('./dhaka/load.js').then((m) => m.prefetch()).catch(() => {})
  return import('./dhaka/DhakaScene').then((m) => ({ default: m.DhakaScene }))
})
const EditorPanel = lazyRetry(() => import('./ui/editor/EditorPanel'))
const SharePanel = lazyRetry(() => import('./ui/share/SharePanel'))
const SubmissionsPanel = lazyRetry(() => import('./ui/SubmissionsPanel'))
const FeedbackPopup = lazyRetry(() => import('./ui/feedback/FeedbackPopup'))
const WallPanel = lazyRetry(() => import('./ui/feedback/WallPanel'))

export function ViceboardApp() {
  const reducedMotion = useMemo(prefersReducedMotion, [])
  const quality = useMemo(() => qualitySettings(detectTier()), [])
  const hasWebGL = useMemo(webglAvailable, [])
  const presenter = usePresenter(reducedMotion)
  // the realistic Dhaka street, or the lighter classic city where that can't run
  const [dhaka, setDhaka] = useState(() => hasWebGL && wantsDhaka(quality.tier))

  const [poster] = useState(() => {
    const e = getDayLook().elevation
    return `/city/poster_${e < -3 ? 'night' : e < 20 ? 'gold' : 'noon'}.webp?v=3`
  })

  const { live, status, connected } = useLiveBillboard()
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS)
  const [settingsReady, setSettingsReady] = useState(false)
  // again when an admin switches the billboard mode
  const mode = live?.mode
  useEffect(() => {
    fetchPublicSettings().then((s) => {
      setSettings(s)
      setSettingsReady(true)
    })
  }, [mode])

  // Timer source is a ref so the 1 Hz timer never re-renders React.
  const timer = useRef<TimerSource>({ updatedAt: null, connected: false })
  useEffect(() => {
    timer.current.updatedAt = live?.updated_at ?? null
    timer.current.connected = connected
  }, [live?.updated_at, connected])

  const { view, ad: resumeId, open, close } = useCityView()
  // the back button must not throw away an upload that is under way
  const [uploading, setUploading] = useState(false)
  useEffect(() => {
    if (uploading && view !== 'create') open('create')
  }, [uploading, view, open])
  const editorOpen = view === 'create' || uploading
  const submissionsOpen = view === 'submissions' && !uploading
  const wallOpen = view === 'wall' && !uploading
  // the open editor only shows its "live!" screen (nothing left to type or pay)
  const [editorDone, setEditorDone] = useState(false)
  const [submitted, setSubmitted] = useState(0)
  const account = useAccount()
  const [share, setShare] = useState<ShareSubject | null>(null)
  const [resetSignal, setResetSignal] = useState(0)
  const [interacted, setInteracted] = useState(false)
  const [sceneReady, setSceneReady] = useState(!hasWebGL)
  // the ad that was tapped: the billboard may move on while the link is shown
  const [visitChip, setVisitChip] = useState<BillboardAd | null>(null)
  const [hasSubmissions, setHasSubmissions] = useState(() => loadStoredSubmissions().length > 0)

  // the city stands still behind the editor and while it is filmed: so does the line
  const { ad, turn, next } = useOnAir(live, editorOpen || !!share)

  // Push live content into the billboard presenter.
  useEffect(() => {
    if (status === 'loading' || !presenter) return
    if (ad) presenter.setContent(adToContent(ad), turn && { start: turn.start, seconds: (turn.end - turn.start) / 1000 })
    else presenter.setContent(houseContent(settings.price_bdt, BACKEND_CONFIGURED && status !== 'error', settings.payments_enabled === false))
  }, [ad, turn, status, presenter, settings.price_bdt, settings.payments_enabled])
  // the next ad downloads while this one plays (only that one, to save data)
  useEffect(() => {
    if (!next || !presenter || editorOpen || share) return
    const t = setTimeout(() => presenter.warm(adToContent(next.ad)), 1500)
    return () => clearTimeout(t)
  }, [next, presenter, editorOpen, share])

  const openEditor = useCallback(() => {
    setEditorDone(false)
    open('create')
  }, [open])

  const closeShare = useCallback(() => setShare(null), [])

  // arriving from the tracking page with an ad to share: wait until the city is there
  const { state: arrival } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const subject = (arrival as { share?: ShareSubject } | null)?.share
    if (!subject || !sceneReady) return
    setShare(subject)
    void navigate('.', { replace: true, state: null })
  }, [arrival, sceneReady, navigate])

  const onScreenClick = useCallback(() => {
    if (ad?.website_url) setVisitChip(ad)
    else if (!ad) openEditor()
  }, [ad, openEditor])

  useEffect(() => {
    if (!visitChip) return
    const t = setTimeout(() => setVisitChip(null), 7000)
    return () => clearTimeout(t)
  }, [visitChip])

  const liveIds = useMemo(() => live?.rotation?.ads.map((a) => a.id) ?? (live?.advertisement ? [live.advertisement.id] : []), [live])
  const myAd = useMyPublishedAd(liveIds, submitted)
  const { feedbackFor, closeFeedback } = useFeedbackPrompt(
    myAd,
    !sceneReady || !!share || submissionsOpen || wallOpen || (editorOpen && !editorDone),
    mode === 'rotation',
  )

  const modalOpen = editorOpen || submissionsOpen || wallOpen || !!share

  return (
    <main className="relative h-full w-full overflow-hidden bg-ink-950">
      {!presenter ? null : hasWebGL ? (
        <LoadBoundary
          onError={() => setSceneReady(true)}
          fallback={
            <>
              <FlatBillboard presenter={presenter} timer={timer} note="The live billboard is shown in 2D until the 3D city loads." />
              <LoadFailed what="The 3D city" className="absolute inset-x-4 top-24 z-20" />
            </>
          }
        >
        <Suspense fallback={null}>
          {dhaka ? (
            <DhakaScene
              presenter={presenter}
              timer={timer}
              quality={quality}
              reducedMotion={reducedMotion}
              paused={editorOpen || !!share}
              resetSignal={resetSignal}
              onScreenClick={onScreenClick}
              onInteract={() => setInteracted(true)}
              onReady={() => setTimeout(() => setSceneReady(true), 350)}
              onFallback={() => setDhaka(false)}
              camera={cityCamera}
            />
          ) : (
            <CityScene
              presenter={presenter}
              timer={timer}
              quality={quality}
              reducedMotion={reducedMotion}
              paused={editorOpen || !!share}
              resetSignal={resetSignal}
              onScreenClick={onScreenClick}
              onInteract={() => setInteracted(true)}
              onReady={() => setTimeout(() => setSceneReady(true), 350)}
            />
          )}
        </Suspense>
        </LoadBoundary>
      ) : (
        <FlatBillboard presenter={presenter} timer={timer} />
      )}

      {/* cinematic vignette (kept subtle so the scene stays the hero) */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(7,4,10,0.55)_100%)]" />

      <AccessibleBillboard ad={ad} updatedAt={live?.updated_at ?? null} quiet={!!turn} />

      <Hud
        status={status}
        connected={connected}
        showHint={!interacted && sceneReady && hasWebGL}
        onRecenter={() => setResetSignal((n) => n + 1)}
        // with accounts, a new phone or computer has no ads of its own yet
        hasSubmissions={hasSubmissions || !!account || !!settings.login_required}
        onOpenSubmissions={() => open('submissions')}
        onOpenWall={() => open('wall')}
        hidden={modalOpen}
        webgl={hasWebGL}
        cityControls={dhaka}
      />

      {visitChip?.website_url && (
        <div className="fixed bottom-24 left-1/2 z-30 -translate-x-1/2 animate-rise">
          <div className="glass flex items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5">
            <span className="max-w-[46vw] truncate text-sm text-white/80">{visitChip.title}</span>
            <a
              href={visitChip.website_url}
              target="_blank"
              rel="noopener noreferrer nofollow ugc"
              className="btn-primary !px-4 !py-2"
              onClick={() => setVisitChip(null)}
            >
              Visit {displayDomain(visitChip.website_url)} <ExternalIcon width={14} height={14} />
            </a>
            <button className="rounded-full p-2 text-white/60 hover:text-white" onClick={() => setVisitChip(null)} aria-label="Dismiss">
              <CloseIcon width={16} height={16} />
            </button>
          </div>
        </div>
      )}

      <MainActions onShare={() => setShare({ ad: presenter?.currentContent ?? null })} onEdit={openEditor} free={settings.payments_enabled === false} />

      <PaymentReturnBanner
        onTrack={() => {
          setHasSubmissions(true)
          open('submissions')
        }}
      />

      {hasWebGL && <SceneLoader ready={sceneReady} poster={dhaka ? poster : undefined} />}

      <LoadBoundary fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/75 p-4"><LoadFailed what="The editor" /></div>}>
      <Suspense fallback={null}>
        {/* opened by a refresh or a link, it waits for the real settings */}
        {editorOpen && settingsReady && (
          <EditorPanel
            settings={settings}
            resumeId={resumeId}
            onClose={() => {
              close()
              setHasSubmissions(loadStoredSubmissions().length > 0)
            }}
            onUploading={setUploading}
            onOutcome={(id) => open('create', id)}
            onSubmitted={(published) => {
              setHasSubmissions(true)
              setEditorDone(published)
              setSubmitted((n) => n + 1)
            }}
          />
        )}
        {share && <SharePanel {...share} onClose={closeShare} />}
        {submissionsOpen && (
          <SubmissionsPanel
            googleClientId={settings.login_required ? (settings.google_client_id ?? null) : null}
            onClose={() => {
              close()
              setHasSubmissions(loadStoredSubmissions().length > 0)
            }}
            onResume={(id) => {
              setEditorDone(false)
              open('create', id)
            }}
          />
        )}
      </Suspense>
      </LoadBoundary>

      {/* extras: if one of these can't load, nothing else is affected */}
      <LoadBoundary fallback={null}>
        <Suspense fallback={null}>
          {wallOpen && <WallPanel onClose={close} />}
          {feedbackFor && (
            <FeedbackPopup
              key={feedbackFor.id}
              subject={feedbackFor}
              onClose={closeFeedback}
              wallLink={
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    closeFeedback()
                    open('wall')
                  }}
                >
                  See the Message Wall
                </button>
              }
            />
          )}
        </Suspense>
      </LoadBoundary>
    </main>
  )
}
