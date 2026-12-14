import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ErrorBoundary, RootFallback } from '@/app/ErrorScreens'
import { startPwa } from '@/pwa/register'

startPwa()

const root = createRoot(document.getElementById('root')!)

// The app loads behind a net: if its code cannot start at all, or breaks while running, the recovery
// screen still shows (it only needs the styles and a couple of small components).
// Development only: #/lab shows every loading and recovery state. Removed from production builds.
const entry = import.meta.env.DEV && window.location.hash.startsWith('#/lab') ? import('@/dev/StateLab') : import('@/app/App')

entry
  .then(({ default: App }) =>
    root.render(
      <StrictMode>
        <ErrorBoundary fallback={() => <RootFallback />}>
          <App />
        </ErrorBoundary>
      </StrictMode>,
    ),
  )
  .catch(() => root.render(<RootFallback />))
