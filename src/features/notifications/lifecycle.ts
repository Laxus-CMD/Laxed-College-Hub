import { flushTimerAlert } from '@/features/pomodoro/timerAlerts'
import { listenForOpenRequests, openFromAddress } from '@/features/notifications/openRoute'
import { useNotificationStore } from '@/features/notifications/store'
import { useAuthStore } from '@/store/useAuthStore'

const REFRESH_MS = 2 * 60_000
const MIN_GAP_MS = 20_000

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }

/** The app icon's number, taken from the unread count the server reports, never counted up by itself. Where unsupported, nothing happens. */
export function setBadge(count: number): void {
  const nav = navigator as BadgeNavigator
  try {
    if (count > 0) void nav.setAppBadge?.(count)?.catch(() => {})
    else void nav.clearAppBadge?.()?.catch(() => {})
  } catch {
    /* not supported here */
  }
}

/**
 * Keeps the inbox, the bell and the app badge in step with the account. The inbox is fetched when an account is signed in, when the app
 * comes back to the foreground or goes back online, every couple of minutes while it is open, and when the service worker says a
 * notification arrived. Signing out or switching account empties it and clears the badge, so nothing of one account shows for another.
 */
export function startNotifications(): void {
  if (typeof window === 'undefined') return
  listenForOpenRequests()
  openFromAddress()

  let last = 0
  const refresh = (force = false) => {
    if (!useAuthStore.getState().account) return
    if (!force && Date.now() - last < MIN_GAP_MS) return
    last = Date.now()
    void useNotificationStore.getState().load()
  }

  let current = useAuthStore.getState().account?.id ?? null
  if (current) refresh(true)
  useAuthStore.subscribe((state) => {
    const next = state.account?.id ?? null
    if (next === current) return
    current = next
    useNotificationStore.getState().reset()
    setBadge(0)
    if (next) refresh(true)
  })

  let previousUnread = useNotificationStore.getState().unread
  useNotificationStore.subscribe((state) => {
    if (state.unread === previousUnread) return
    previousUnread = state.unread
    if (useAuthStore.getState().account) setBadge(state.unread)
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refresh()
      void flushTimerAlert()
    }
  })
  window.addEventListener('online', () => {
    refresh()
    void flushTimerAlert()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refresh()
  }, REFRESH_MS)
}
