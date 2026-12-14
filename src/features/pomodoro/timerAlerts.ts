import { notificationsApi } from '@/features/notifications/api'
import { usePushStore } from '@/pwa/push'
import { installationId, nextSeq } from '@/pwa/pushStorage'
import { useAuthStore } from '@/store/useAuthStore'

/**
 * Lets the server send "your focus session is over" while the app is closed. Only when this browser has notifications on and
 * someone is signed in. The server is told how much time is left (not the clock time), and told again to cancel when the
 * timer is paused, reset or done. The latest instruction is kept on this device until the server has it, so a pause made
 * offline is still delivered when the connection comes back. The timer in the app works the same either way.
 */
const KEY = 'college-hub.pomodoro.alert'

/** `sent`: the server has the set. It stays until the timer is stopped, so the stop knows there is something to cancel. */
type Pending = { op: 'set'; phase: 'focus' | 'break'; endsAt: number; seq: number; account: string; sent?: boolean } | { op: 'cancel'; seq: number; account: string }

function read(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null
    return p && (p.op === 'set' || p.op === 'cancel') && typeof p.seq === 'number' && typeof p.account === 'string' ? p : null
  } catch {
    return null
  }
}

function write(p: Pending | null): void {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p))
    else localStorage.removeItem(KEY)
  } catch {
    /* storage unavailable: the alert is simply not guaranteed */
  }
}

/** Sends what is waiting, if this browser may. Safe to call at any time and as often as you like. */
export async function flushTimerAlert(now: number = Date.now()): Promise<void> {
  const account = useAuthStore.getState().account?.id
  const p = read()
  if (!p || !account || usePushStore.getState().state !== 'active') return
  // Whatever was left by someone else is not sent under this account.
  if (p.account !== account) return write(null)
  if (p.op === 'set' && p.sent) return
  const timerId = `t-${installationId()}`
  try {
    if (p.op === 'set') {
      if (p.endsAt <= now) return write(null) // already over: nothing to alert about later
      await notificationsApi.timerSet(timerId, { phase: p.phase, remainingMs: p.endsAt - now, seq: p.seq, installationId: installationId() })
    } else {
      await notificationsApi.timerCancel(timerId, p.seq)
    }
    // Only if nothing newer was recorded while this was on its way.
    if (read()?.seq === p.seq) write(p.op === 'set' ? { ...p, sent: true } : null)
  } catch {
    /* kept: tried again when the connection or the app comes back */
  }
}

export function syncTimerAlert(endsAt: number | null, phase: 'focus' | 'break'): void {
  const account = useAuthStore.getState().account?.id
  if (!account || usePushStore.getState().state !== 'active') return
  const before = read()
  // A cancel with nothing to cancel is not worth sending.
  if (endsAt === null && (!before || before.op === 'cancel')) return
  write(endsAt !== null ? { op: 'set', phase, endsAt, seq: nextSeq(), account } : { op: 'cancel', seq: nextSeq(), account })
  void flushTimerAlert()
}
