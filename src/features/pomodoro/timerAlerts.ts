import { notificationsApi } from '@/features/notifications/api'
import { installationId, nextSeq } from '@/pwa/pushStorage'
import { usePushStore } from '@/pwa/push'
import { useAuthStore } from '@/store/useAuthStore'

/**
 * Lets the server send "your focus session is over" while the app is closed. Only when this browser has notifications on and
 * someone is signed in. The server is told how much time is left (not the clock time), and told again to cancel when the
 * timer is paused, reset or done. Failures are ignored: the timer in the app works the same either way, and the alert that
 * plays while the app is open is unchanged.
 */
/** Whether this browser has set an alert that has not been cancelled. A cancel with nothing to cancel is not sent. */
let armed = false

export function syncTimerAlert(endsAt: number | null, phase: 'focus' | 'break', now: number = Date.now()): void {
  if (!useAuthStore.getState().account || usePushStore.getState().state !== 'active') return
  // One timer per browser, named after the browser's installation id.
  if (endsAt === null && !armed) return
  const timerId = `t-${installationId()}`
  const seq = nextSeq()
  armed = endsAt !== null
  const call = endsAt !== null
    ? notificationsApi.timerSet(timerId, { phase, remainingMs: Math.max(0, endsAt - now), seq, installationId: installationId() })
    : notificationsApi.timerCancel(timerId, seq)
  call.catch(() => {})
}
