import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import './lib/fonts'
import { inject } from '@vercel/analytics'
import { ViceboardApp } from './ViceboardApp'
import { lazyRetry } from './lib/lazyRetry'
import { LoadBoundary, LoadFailed } from './ui/LoadBoundary'

// Visitor counts (Vercel Web Analytics, no cookies). The owner's admin visits are
// left out, and private tracking ids and query strings never leave the browser.
if (import.meta.env.PROD) {
  inject({
    beforeSend: (event) => {
      const url = new URL(event.url)
      if (url.pathname.startsWith('/admin')) return null
      if (url.pathname.startsWith('/track/')) url.pathname = '/track/id'
      return { ...event, url: url.origin + url.pathname }
    },
  })
}

const AdminApp = lazyRetry(() => import('./admin/AdminApp'))
const TrackPage = lazyRetry(() => import('./ui/track/TrackPage'))
const WallPage = lazyRetry(() => import('./ui/feedback/WallPage'))
const PrivacyPage = lazyRetry(() => import('./ui/PrivacyPage'))
const failed = (what: string) => <div className="grid h-full place-items-center p-4"><LoadFailed what={what} /></div>

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ViceboardApp />} />
        <Route
          path="/admin/*"
          element={
            <LoadBoundary fallback={failed('The admin dashboard')}>
              <Suspense fallback={<div className="grid h-full place-items-center text-white/50">Loading admin…</div>}>
                <AdminApp />
              </Suspense>
            </LoadBoundary>
          }
        />
        <Route
          path="/track/:id"
          element={
            <LoadBoundary fallback={failed('This page')}>
              <Suspense fallback={<div className="grid h-full place-items-center text-white/50">Loading…</div>}>
                <TrackPage />
              </Suspense>
            </LoadBoundary>
          }
        />
        <Route
          path="/wall"
          element={
            <LoadBoundary fallback={failed('The message wall')}>
              <Suspense fallback={<div className="grid h-full place-items-center text-white/50">Loading…</div>}>
                <WallPage />
              </Suspense>
            </LoadBoundary>
          }
        />
        <Route
          path="/privacy"
          element={
            <LoadBoundary fallback={failed('This page')}>
              <Suspense fallback={<div className="grid h-full place-items-center text-white/50">Loading…</div>}>
                <PrivacyPage />
              </Suspense>
            </LoadBoundary>
          }
        />
        <Route path="*" element={<ViceboardApp />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
