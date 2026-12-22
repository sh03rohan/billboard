import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import './lib/fonts'
import { ViceboardApp } from './ViceboardApp'
import { lazyRetry } from './lib/lazyRetry'
import { LoadBoundary, LoadFailed } from './ui/LoadBoundary'

const AdminApp = lazyRetry(() => import('./admin/AdminApp'))
const TrackPage = lazyRetry(() => import('./ui/track/TrackPage'))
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
        <Route path="*" element={<ViceboardApp />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
