import { create } from 'zustand'
import { notificationsApi } from '@/features/notifications/api'
import { describeCapabilities, readEnv, type PushReadiness } from '@/pwa/capabilities'
import { useAuthStore } from '@/store/useAuthStore'
import { installationId, nextSeq, setAccountTag, setWantedFor, wantedFor } from '@/pwa/pushStorage'

/** Where this browser stands with notifications. Per device, not per account. */
export type PushState =
  | 'unknown' // not checked yet
  | 'unavailable' // no server notifications for this account (off, or this is the GitHub Pages demo)
  | PushReadiness // unsupported | installation-required | denied | ready
  | 'subscribing'
  | 'active'
  | 'error'

interface PushStore {
  state: PushState
  error: string | null
}
export const usePushStore = create<PushStore>(() => ({ state: 'unknown', error: null }))
const set = (state: PushState, error: string | null = null) => usePushStore.setState({ state, error })

function urlBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replaceAll('-', '+').replaceAll('_', '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  // Waits for the worker to be ready, but never for ever: a browser that never started it should not hang the page.
  return (await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 5000))])) ?? null
}

async function currentSubscription(): Promise<PushSubscription | null> {
  try {
    return (await (await registration())?.pushManager.getSubscription()) ?? null
  } catch {
    return null
  }
}

/** Works out the state without asking for anything. Call when the settings are opened and when the app starts. */
export async function refreshPushState(): Promise<PushState> {
  const config = await notificationsApi.config()
  if (!config?.enabled || !config.publicKey) {
    set('unavailable')
    return 'unavailable'
  }
  const caps = describeCapabilities(readEnv())
  if (caps.pushReadiness !== 'ready' && caps.pushReadiness !== 'denied') {
    set(caps.pushReadiness)
    return caps.pushReadiness
  }
  const sub = await currentSubscription()
  const state: PushState = caps.pushReadiness === 'denied' ? 'denied' : sub ? 'active' : 'ready'
  set(state)
  return state
}

/** Turns notifications on for this browser. Only call it from a tap: this is where the browser asks for permission. */
export async function enablePush(label?: string): Promise<PushState> {
  // Whose choice this is: the account when it was asked for, not whoever is signed in when the browser's prompt is answered.
  const asked = useAuthStore.getState().account?.id ?? null
  try {
    const config = await notificationsApi.config()
    if (!config?.enabled || !config.publicKey) return (set('unavailable'), 'unavailable')
    const caps = describeCapabilities(readEnv())
    if (caps.pushReadiness === 'unsupported' || caps.pushReadiness === 'installation-required') return (set(caps.pushReadiness), caps.pushReadiness)
    set('subscribing')
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return (set(permission === 'denied' ? 'denied' : 'ready'), permission === 'denied' ? 'denied' : 'ready')
    const reg = await registration()
    if (!reg) return (set('error', 'The app could not start its notification helper. Reload and try again.'), 'error')
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(config.publicKey) }))
    const json = sub.toJSON() as { endpoint?: string; expirationTime?: number | null; keys?: { p256dh?: string; auth?: string } }
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('The browser gave an incomplete subscription.')
    const res = await notificationsApi.subscribe({
      subscription: { endpoint: json.endpoint, expirationTime: json.expirationTime ?? null, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
      installationId: installationId(),
      platform: caps.family,
      ...(label ? { label } : {}),
      seq: nextSeq(),
    })
    // The fingerprint comes from the server's answer for the session that made the request, never from this page's saved copy of who is signed in.
    if (res.tag) await setAccountTag(res.tag)
    if (useAuthStore.getState().account?.id === asked) setWantedFor(asked)
    set('active')
    return 'active'
  } catch (e) {
    set('error', e instanceof Error ? e.message : 'Notifications could not be turned on.')
    return 'error'
  }
}

/** Turns notifications off for this browser. The browser side comes first, so it works offline too. */
export async function disablePush(): Promise<void> {
  setWantedFor(null)
  const endpoint = await dropLocalSubscription()
  if (endpoint) await notificationsApi.unsubscribe({ endpoint, seq: nextSeq() }).catch(() => {})
  set('ready')
}

/**
 * Stops this browser receiving notifications right now, without any network: forgets whose they are and
 * unsubscribes at the browser's push service, so anything still on its way is refused. Returns the endpoint,
 * so the server can be told too.
 */
let recent: { endpoint: string; at: number } | null = null

export async function dropLocalSubscription(): Promise<string | null> {
  await setAccountTag(null)
  const sub = await currentSubscription()
  if (!sub) {
    // Sign-out reaches this from two places at nearly the same moment. The second one still learns which endpoint went.
    return recent && Date.now() - recent.at < 10_000 ? recent.endpoint : null
  }
  const endpoint = sub.endpoint
  recent = { endpoint, at: Date.now() }
  await sub.unsubscribe().catch(() => {})
  return endpoint
}

/**
 * Called on every launch while signed in: tells the server this browser is still here (so it is not treated as
 * forgotten), refreshes the account fingerprint, and repairs a subscription the browser lost or changed.
 */
export async function reconcilePush(): Promise<void> {
  try {
    let state = await refreshPushState()
    // The same person signing back in on a browser they turned notifications on for: no new prompt, the permission already stands.
    const account = useAuthStore.getState().account?.id ?? null
    if (state === 'ready' && account && wantedFor() === account && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      state = await enablePush()
    }
    if (state !== 'active') return
    // A subscription left from someone else (a sign-out that did not finish) is not carried over to this account.
    const chosen = wantedFor()
    if (account && chosen !== null && chosen !== account) {
      await dropLocalSubscription()
      set('ready')
      return
    }
    if (account && chosen === null) setWantedFor(account)
    const sub = await currentSubscription()
    const json = sub?.toJSON() as { endpoint?: string; expirationTime?: number | null; keys?: { p256dh?: string; auth?: string } } | undefined
    if (!json?.endpoint || !json.keys?.p256dh || !json.keys.auth) return
    const res = await notificationsApi.subscribe({
      subscription: { endpoint: json.endpoint, expirationTime: json.expirationTime ?? null, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
      installationId: installationId(),
      platform: describeCapabilities(readEnv()).family,
      seq: nextSeq(),
    })
    if (res.tag) await setAccountTag(res.tag)
  } catch {
    /* Offline or the server is busy: the next launch tries again. */
  }
}
