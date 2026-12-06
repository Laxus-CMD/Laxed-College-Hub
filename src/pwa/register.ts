import { listenForInstall } from '@/pwa/install'
import { startNotifications } from '@/features/notifications/lifecycle'
import { startPushReconciler } from '@/pwa/pushReconciler'

/** Turn the service worker off for everyone by changing this and publishing a worker that unregisters itself. */
const ENABLED = true

type Options = { prod?: boolean; baseUrl?: string }

/**
 * Registers the service worker after the page has loaded. Never throws: the app works the same without it.
 * Only in the production build, so development and tests are not affected.
 */
export function registerServiceWorker({ prod = import.meta.env.PROD, baseUrl = import.meta.env.BASE_URL }: Options = {}) {
  if (!ENABLED || !prod || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) return
  const register = () => {
    // BASE_URL, not "/": the GitHub Pages demo lives in a sub-folder.
    navigator.serviceWorker.register(`${baseUrl}sw.js`, { scope: baseUrl }).catch((error: unknown) => {
      console.warn('The service worker could not start. College Hub works without it.', error)
    })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

export function startPwa() {
  if (typeof window === 'undefined') return
  listenForInstall()
  registerServiceWorker()
  startPushReconciler()
  startNotifications()
}
