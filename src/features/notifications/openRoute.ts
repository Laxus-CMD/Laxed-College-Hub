import { navigate, type Route } from '@/lib/route'
import { useNotificationStore } from '@/features/notifications/store'
import { useUiStore } from '@/store/useUiStore'

/**
 * Where a notification may take the student. This is the only mapping, and anything not in it is ignored:
 * neither the address nor a message can send the app somewhere else.
 */
const PLACES: Record<string, () => void> = {
  overview: () => navigate('overview'),
  schedule: () => navigate('schedule'),
  tasks: () => navigate('assignments' satisfies Route),
  notifications: () => navigate('notifications'),
}

export const isPlace = (route: unknown): route is keyof typeof PLACES => typeof route === 'string' && Object.hasOwn(PLACES, route)

export function openPlace(route: unknown): boolean {
  if (!isPlace(route)) return false
  useUiStore.getState().closeDialog()
  PLACES[route]!()
  return true
}

/** Opens the place named by `?open=` (a tapped notification that had to start the app), then removes it from the address. */
export function openFromAddress(): void {
  const url = new URL(window.location.href)
  const open = url.searchParams.get('open')
  if (open === null) return
  url.searchParams.delete('open')
  window.history.replaceState(null, '', url)
  openPlace(open)
}

/** Listens for the service worker telling an open app where a tapped notification points. */
export function listenForOpenRequests(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: unknown; route?: unknown } | null
    // Only the worker of this site can post here, and only a place from the fixed list is followed.
    if (data && data.type === 'open-route') openPlace(data.route)
    // Something arrived: the inbox is fetched again. The message carries nothing to show.
    if (data && data.type === 'inbox-changed') void useNotificationStore.getState().load()
  })
}
