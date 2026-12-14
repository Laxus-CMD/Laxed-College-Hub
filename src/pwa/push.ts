import { create } from 'zustand'
import { notificationsApi } from '@/features/notifications/api'
import { describeCapabilities, readEnv, type PushReadiness } from '@/pwa/capabilities'
import { useAuthStore } from '@/store/useAuthStore'
import { cachedEndpoint, clearAccountTag, installationId, nextSeq, readTagEpoch, setAccountTagAt, setCachedEndpoint, setWantedFor, wantedFor } from '@/pwa/pushStorage'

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

/**
 * Counts every time who this browser's notifications belong to changes (a sign-out, a switch). Work that started before
 * a change and finishes after it must not write anything: it was for someone else.
 */
let generation = 0

/** One push change at a time, across tabs where the browser has Web Locks. */
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: { request: <R>(name: string, cb: () => Promise<R>) => Promise<R> } }).locks
  return locks ? locks.request('college-hub-push', work) : work()
}

function subscriptionJson(sub: PushSubscription) {
  const json = sub.toJSON() as { endpoint?: string; expirationTime?: number | null; keys?: { p256dh?: string; auth?: string } }
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return null
  return { endpoint: json.endpoint, expirationTime: json.expirationTime ?? null, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }
}

/** Turns notifications on for this browser. Only call it from a tap: this is where the browser asks for permission. */
export function enablePush(label?: string): Promise<PushState> {
  // Whose choice this is: the account when it was asked for, not whoever is signed in when the browser's prompt is answered.
  const asked = useAuthStore.getState().account?.id ?? null
  const gen = generation
  return (async () => {
    // The browser's own question comes before the lock: an unanswered prompt must not hold up a sign-out in another tab.
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission().catch(() => 'default')
    return exclusive(() => doEnable(label, asked, gen))
  })()
}

async function doEnable(label: string | undefined, asked: string | null, gen: number): Promise<PushState> {
  {
    const stillMine = () => gen === generation && useAuthStore.getState().account?.id === asked
    try {
      if (!asked) return (set('unavailable'), 'unavailable' as PushState)
      const config = await notificationsApi.config()
      if (!config?.enabled || !config.publicKey) return (set('unavailable'), 'unavailable' as PushState)
      const caps = describeCapabilities(readEnv())
      if (caps.pushReadiness === 'unsupported' || caps.pushReadiness === 'installation-required') return (set(caps.pushReadiness), caps.pushReadiness as PushState)
      set('subscribing')
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') return (set(permission === 'denied' ? 'denied' : 'ready'), (permission === 'denied' ? 'denied' : 'ready') as PushState)
      if (!stillMine()) return (set('unknown'), 'unknown' as PushState)
      const reg = await registration()
      if (!reg) return (set('error', 'The app could not start its notification helper. Reload and try again.'), 'error' as PushState)
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(config.publicKey) }))
      const json = subscriptionJson(sub)
      if (!json) throw new Error('The browser gave an incomplete subscription.')
      const epoch = await readTagEpoch()
      const res = await notificationsApi.subscribe({ subscription: json, installationId: installationId(), platform: caps.family, ...(label ? { label } : {}), seq: nextSeq(), forAccount: asked, intent: 'enroll' })
      // Who is signed in changed while this was under way: what it set up is for someone else, so it is undone and writes nothing.
      // The fingerprint is only written if it was not cleared since this started, checked together with the write.
      // Checked before the write as well, so a sign-in as someone else in the meantime is never given this fingerprint.
      const stored = stillMine() && res.tag ? await setAccountTagAt(res.tag, epoch) : true
      if (!stillMine() || !stored) {
        await sub.unsubscribe().catch(() => {})
        setCachedEndpoint(null)
        return (set('unknown'), 'unknown' as PushState)
      }
      // The fingerprint comes from the server's answer for the session that made the request, never from this page's saved copy of who is signed in.
      setCachedEndpoint(json.endpoint)
      setWantedFor(asked)
      set('active')
      return 'active' as PushState
    } catch (e) {
      // Who is signed in changed meanwhile (the server refused the request for that reason): not an error to show anyone.
      if (!stillMine()) return (set('unknown'), 'unknown' as PushState)
      set('error', e instanceof Error ? e.message : 'Notifications could not be turned on.')
      return 'error' as PushState
    }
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

export function dropLocalSubscription(): Promise<string | null> {
  // Anything started for the earlier account is now stale, even if it is waiting for the lock.
  generation++
  // The worker stops trusting the earlier account right now: this does not wait for the lock, which a stalled request may be holding.
  const cleared = clearAccountTag()
  return exclusive(async () => {
    await cleared
    return doDrop()
  })
}

async function doDrop(): Promise<string | null> {
  await clearAccountTag()
  const sub = await currentSubscription()
  setCachedEndpoint(null)
  if (!sub) {
    // Sign-out reaches this from two places at nearly the same moment. The second one still learns which endpoint went.
    return recent && Date.now() - recent.at < 10_000 ? recent.endpoint : null
  }
  const endpoint = sub.endpoint
  recent = { endpoint, at: Date.now() }
  await sub.unsubscribe().catch(() => {})
  return endpoint
}

/** Does the browser's subscription use the key the server signs with now? After a key rotation it does not. */
function usesKey(sub: PushSubscription, publicKey: string): boolean {
  const have = sub.options?.applicationServerKey
  if (!have) return true // cannot tell
  const a = new Uint8Array(have)
  const b = urlBase64ToBytes(publicKey)
  return a.length === b.length && a.every((v, i) => v === b[i])
}

/**
 * Called on every launch while signed in: tells the server this browser is still here (so it is not treated as
 * forgotten), refreshes the account fingerprint, and repairs a subscription the browser lost or changed. It only
 * ever refreshes: a device that was removed, or that belongs to someone else, is dropped here, never brought back.
 */
export function reconcilePush(): Promise<void> {
  const account = useAuthStore.getState().account?.id ?? null
  const gen = generation
  return exclusive(async () => {
    const stillMine = () => gen === generation && useAuthStore.getState().account?.id === account
    // This run's own cleanup is not a change of account, so it does not count as one.
    const letGo = async () => {
      await doDrop()
    }
    try {
      if (!account) return
      let state = await refreshPushState()
      // The same person signing back in on a browser they turned notifications on for: no new prompt, the permission already stands.
      if (state === 'ready' && wantedFor() === account && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        state = await doEnable(undefined, account, gen)
      }
      if (state !== 'active' || !stillMine()) return
      // A subscription left from someone else (a sign-out that did not finish) is not carried over to this account.
      const chosen = wantedFor()
      if (chosen !== null && chosen !== account) {
        await letGo()
        set('ready')
        return
      }
      const config = await notificationsApi.config()
      const sub = await currentSubscription()
      if (!sub || !config?.publicKey) return
      // The server's key changed (an operator rotated it): the old subscription can no longer be sent to. Replace it, for this account only.
      if (!usesKey(sub, config.publicKey)) {
        const old = sub.endpoint
        await letGo()
        // The old address is of no use to anyone now: the server is told, so it does not count as a device.
        void notificationsApi.unsubscribe({ endpoint: old, seq: nextSeq() }).catch(() => {})
        if (chosen === account && stillMine()) await doEnable(undefined, account, gen)
        else set('ready')
        return
      }
      const json = subscriptionJson(sub)
      if (!json) return
      const epoch = await readTagEpoch()
      const res = await notificationsApi.subscribe({ subscription: json, installationId: installationId(), platform: describeCapabilities(readEnv()).family, seq: nextSeq(), forAccount: account, intent: 'refresh' })
      if (!stillMine()) return
      if (res.removed) {
        const before = cachedEndpoint()
        // The browser's own address changed since it was set up (browsers do rotate them): that is the same device carrying on, so it is enrolled again.
        if (before !== null && before !== json.endpoint && chosen === account) {
          // Only the server can say whether the old address is still a device of this account: a removed one is not replaced.
          const rot = await notificationsApi.subscribe({ subscription: json, installationId: installationId(), platform: describeCapabilities(readEnv()).family, seq: nextSeq(), forAccount: account, intent: 'rotate', replaces: before })
          if (!stillMine()) return
          if (!rot.removed) {
            if (rot.tag && !(await setAccountTagAt(rot.tag, epoch))) return
            setCachedEndpoint(json.endpoint)
            setWantedFor(account)
            set('active')
            return
          }
        }
        // Otherwise it was removed on the server (from the device list, or it moved): this browser lets go of it and does not ask again by itself.
        setWantedFor(null)
        await letGo()
        set('ready')
        return
      }
      if (res.tag && !(await setAccountTagAt(res.tag, epoch))) return
      if (chosen === null) setWantedFor(account)
      setCachedEndpoint(json.endpoint)
    } catch {
      /* Offline or the server is busy: the next launch tries again. */
    }
  })
}
