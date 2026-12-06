import { useAuthStore } from '@/store/useAuthStore'
import { dropLocalSubscription, reconcilePush, usePushStore } from '@/pwa/push'
import { setWantedFor, wantedFor } from '@/pwa/pushStorage'

const RECHECK_MS = 12 * 3600_000

/**
 * The one place that reacts to who is signed in. Whenever the account changes or ends, by any path
 * (sign out, another tab, an ended session, a deleted account), this browser stops receiving the old account's
 * notifications first. When someone is signed in it keeps the registration fresh.
 */
export function startPushReconciler() {
  let previous = useAuthStore.getState().account?.id ?? null
  let last = 0
  const run = () => {
    last = Date.now()
    void reconcilePush()
  }

  useAuthStore.subscribe((state) => {
    const now = state.account?.id ?? null
    if (now === previous) return
    const hadOne = previous !== null
    previous = now
    // Someone else signing in does not inherit the earlier person's choice for this browser.
    if (now && wantedFor() !== null && wantedFor() !== now) setWantedFor(null)
    if (hadOne) {
      usePushStore.setState({ state: 'unknown', error: null })
      void dropLocalSubscription().then(() => {
        if (now) run()
      })
    } else if (now) run()
  })

  if (previous) run()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && useAuthStore.getState().account && Date.now() - last > RECHECK_MS) run()
  })
}
