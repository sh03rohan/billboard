import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import './lib/fonts'
import { ViceboardApp } from './ViceboardApp'

const AdminApp = lazy(() => import('./admin/AdminApp'))
const TrackPage = lazy(() => import('./ui/track/TrackPage'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ViceboardApp />} />
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={<div className="grid h-full place-items-center text-white/50">Loading admin…</div>}>
              <AdminApp />
            </Suspense>
          }
        />
        <Route
          path="/track/:id"
          element={
            <Suspense fallback={<div className="grid h-full place-items-center text-white/50">Loading…</div>}>
              <TrackPage />
            </Suspense>
          }
        />
        <Route path="*" element={<ViceboardApp />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
