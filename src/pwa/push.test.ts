import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/features/auth/api'
import { notificationsApi } from '@/features/notifications/api'
import { syncTimerAlert, flushTimerAlert } from '@/features/pomodoro/timerAlerts'
import { disablePush, dropLocalSubscription, enablePush, reconcilePush, usePushStore } from '@/pwa/push'
import * as storage from '@/pwa/pushStorage'
import { useAuthStore } from '@/store/useAuthStore'

vi.mock('@/features/notifications/api', async (orig) => {
  const real = await orig<typeof import('@/features/notifications/api')>()
  return { ...real, notificationsApi: { config: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn(), timerSet: vi.fn(), timerCancel: vi.fn() } }
})
vi.mock('@/pwa/pushStorage', async (orig) => {
  const real = await orig<typeof import('@/pwa/pushStorage')>()
  return { ...real, readTagEpoch: vi.fn(() => Promise.resolve(0)), clearAccountTag: vi.fn(() => Promise.resolve()), setAccountTagAt: vi.fn(() => Promise.resolve(true)) }
})
const api = notificationsApi as unknown as Record<'config' | 'subscribe' | 'unsubscribe' | 'timerSet' | 'timerCancel', ReturnType<typeof vi.fn>>
const setTag = storage.setAccountTagAt as unknown as ReturnType<typeof vi.fn>
const clearTag = storage.clearAccountTag as unknown as ReturnType<typeof vi.fn>

const A = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'a@x.test', name: 'A', role: 'user' as const, isActive: true, lastLoginAt: null, createdAt: '', picture: null, hasPassword: true, hasGoogle: false }
const B = { ...A, id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'b@x.test' }
// A real-looking application server key (65 bytes), base64url.
const KEY = 'BP' + 'A'.repeat(85)

function bytesOf(base64url: string): ArrayBuffer {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)).buffer as ArrayBuffer
}

let sub: { endpoint: string; options: { applicationServerKey: ArrayBuffer | null }; toJSON: () => unknown; unsubscribe: ReturnType<typeof vi.fn> } | null
let subscribeCalls: number
/** Every subscription the fake browser made, in order, so a test can check what was let go of. */
let made: Array<{ unsubscribe: ReturnType<typeof vi.fn> }>

function fakeSub(endpoint: string, key: string | null = KEY) {
  const me: NonNullable<typeof sub> = {
    endpoint,
    options: { applicationServerKey: key ? bytesOf(key) : null },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(20) } }),
    // Like a real browser: once unsubscribed, there is no subscription.
    unsubscribe: vi.fn(() => {
      if (sub === me) sub = null
      return Promise.resolve(true)
    }),
  }
  made.push(me)
  return me
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sub = null
  made = []
  subscribeCalls = 0
  usePushStore.setState({ state: 'unknown', error: null })
  useAuthStore.setState({ account: A, guest: false })
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
  Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true })
  Object.defineProperty(window, 'Notification', { value: { permission: 'granted', requestPermission: vi.fn(() => Promise.resolve('granted')) }, configurable: true })
  const pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(sub)),
    subscribe: vi.fn(() => {
      subscribeCalls++
      sub = fakeSub(`https://fcm.googleapis.com/fcm/send/new-${subscribeCalls}`)
      return Promise.resolve(sub)
    }),
  }
  Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ pushManager }), register: vi.fn() }, configurable: true })
  api.config.mockResolvedValue({ enabled: true, deliveryOn: true, publicKey: KEY, optedIn: true, settings: {} })
  api.subscribe.mockResolvedValue({ ok: true, id: 'd1', tag: 'tagA' })
  api.unsubscribe.mockResolvedValue({ ok: true })
})

describe('turning notifications on', () => {
  it('registers for the account that asked, as an explicit enrol, and stores the fingerprint from the answer', async () => {
    expect(await enablePush()).toBe('active')
    expect(api.subscribe).toHaveBeenCalledWith(expect.objectContaining({ forAccount: A.id, intent: 'enroll' }))
    expect(setTag).toHaveBeenCalledWith('tagA', 0)
    expect(storage.cachedEndpoint()).toContain('new-1')
  })

  it('if the account changes while it is under way, it is undone and writes nothing', async () => {
    let release!: (v: unknown) => void
    api.subscribe.mockReturnValueOnce(new Promise((r) => (release = r)))
    const turningOn = enablePush()
    await vi.waitFor(() => expect(api.subscribe).toHaveBeenCalled())
    useAuthStore.setState({ account: B, guest: false })
    release({ ok: true, id: 'd1', tag: 'tagA' })
    expect(await turningOn).toBe('unknown')
    expect(setTag).not.toHaveBeenCalledWith('tagA', 0)
    expect(made[0]!.unsubscribe).toHaveBeenCalled()
    expect(storage.cachedEndpoint()).toBeNull()
  })

  it('a sign-out in the middle does the same, even when the account looks the same afterwards', async () => {
    let release!: (v: unknown) => void
    api.subscribe.mockReturnValueOnce(new Promise((r) => (release = r)))
    const turningOn = enablePush()
    await vi.waitFor(() => expect(api.subscribe).toHaveBeenCalled())
    await dropLocalSubscription() // another tab signed out, then the same person signed in again
    expect(clearTag).toHaveBeenCalled()
    release({ ok: true, id: 'd1', tag: 'tagA' })
    expect(await turningOn).toBe('unknown')
    expect(setTag).not.toHaveBeenCalledWith('tagA', 0)
  })
})

describe('keeping up to date', () => {
  it('only refreshes, and lets go of a device the server says was removed', async () => {
    sub = fakeSub('https://fcm.googleapis.com/fcm/send/old')
    storage.setWantedFor(A.id)
    api.subscribe.mockResolvedValueOnce({ ok: true, removed: true })
    await reconcilePush()
    expect(api.subscribe).toHaveBeenCalledWith(expect.objectContaining({ intent: 'refresh', forAccount: A.id }))
    expect(made[0]!.unsubscribe).toHaveBeenCalled()
    expect(storage.wantedFor()).toBeNull()
    expect(usePushStore.getState().state).toBe('ready')
    expect(subscribeCalls).toBe(0)
  })

  it('a browser that changed its own address carries on as the same device', async () => {
    storage.setWantedFor(A.id)
    storage.setCachedEndpoint('https://fcm.googleapis.com/fcm/send/older-address')
    sub = fakeSub('https://fcm.googleapis.com/fcm/send/rotated')
    api.subscribe.mockResolvedValueOnce({ ok: true, removed: true }).mockResolvedValueOnce({ ok: true, id: 'd2', tag: 'tagA' })
    await reconcilePush()
    expect(api.subscribe).toHaveBeenLastCalledWith(
      expect.objectContaining({ intent: 'rotate', replaces: 'https://fcm.googleapis.com/fcm/send/older-address' }),
    )
    expect(setTag).toHaveBeenCalledWith('tagA', 0)
    expect(storage.cachedEndpoint()).toContain('rotated')
    expect(usePushStore.getState().state).toBe('active')
  })

  it('a removal on the server is respected, even when the address changed', async () => {
    storage.setWantedFor(A.id)
    storage.setCachedEndpoint('https://fcm.googleapis.com/fcm/send/older-address')
    sub = fakeSub('https://fcm.googleapis.com/fcm/send/rotated')
    api.subscribe.mockResolvedValue({ ok: true, removed: true })
    await reconcilePush()
    expect(api.subscribe).toHaveBeenLastCalledWith(expect.objectContaining({ intent: 'rotate' }))
    expect(storage.wantedFor()).toBeNull()
    expect(usePushStore.getState().state).toBe('ready')
  })

  it('does not adopt a subscription that was left by someone else', async () => {
    sub = fakeSub('https://fcm.googleapis.com/fcm/send/left-over')
    storage.setWantedFor(B.id)
    await reconcilePush()
    expect(made[0]!.unsubscribe).toHaveBeenCalled()
    expect(api.subscribe).not.toHaveBeenCalled()
  })

  it('after the server key is rotated, the old subscription is replaced for the same account', async () => {
    sub = fakeSub('https://fcm.googleapis.com/fcm/send/old-key', 'BQ' + 'B'.repeat(85))
    const old = made[0]!
    storage.setWantedFor(A.id)
    await reconcilePush()
    expect(old.unsubscribe).toHaveBeenCalled()
    expect(subscribeCalls).toBe(1)
    expect(api.subscribe).toHaveBeenCalledWith(expect.objectContaining({ intent: 'enroll' }))
    expect(usePushStore.getState().state).toBe('active')
  })

  it('a signed-in browser with a subscription of its own is refreshed, not re-enrolled', async () => {
    sub = fakeSub('https://fcm.googleapis.com/fcm/send/mine')
    storage.setWantedFor(A.id)
    await reconcilePush()
    expect(api.subscribe).toHaveBeenCalledTimes(1)
    expect(api.subscribe).toHaveBeenCalledWith(expect.objectContaining({ intent: 'refresh' }))
    expect(setTag).toHaveBeenCalledWith('tagA', 0)
  })
})

describe('turning off and signing out', () => {
  it('turning off forgets the choice and removes the device', async () => {
    await enablePush()
    await disablePush()
    expect(storage.wantedFor()).toBeNull()
    expect(api.unsubscribe).toHaveBeenCalled()
  })

  it('signing out ends the session at once with the stored address, without waiting for the browser', async () => {
    const logout = vi.spyOn((await import('@/features/auth/api')).accountsApi, 'logout').mockResolvedValue(undefined)
    storage.setCachedEndpoint('https://fcm.googleapis.com/fcm/send/mine')
    // A browser that never answers must not hold the sign-out up.
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: new Promise(() => {}) }, configurable: true })
    useAuthStore.getState().signOut()
    expect(logout).toHaveBeenCalledWith({ endpoint: 'https://fcm.googleapis.com/fcm/send/mine', seq: expect.any(Number) })
    expect(useAuthStore.getState().account).toBeNull()
    logout.mockRestore()
  })
})

describe('the timer alert', () => {
  beforeEach(() => usePushStore.setState({ state: 'active', error: null }))

  it('a pause made offline is kept and sent when the connection returns', async () => {
    api.timerSet.mockResolvedValue({ ok: true, result: 'scheduled' })
    syncTimerAlert(Date.now() + 600_000, 'focus')
    await vi.waitFor(() => expect(api.timerSet).toHaveBeenCalled())
    api.timerCancel.mockRejectedValueOnce(new ApiError(0, 'offline'))
    syncTimerAlert(null, 'focus')
    await vi.waitFor(() => expect(api.timerCancel).toHaveBeenCalledTimes(1))
    // Back online: the stop is sent again, with the same number.
    api.timerCancel.mockResolvedValue({ ok: true })
    await flushTimerAlert()
    expect(api.timerCancel).toHaveBeenCalledTimes(2)
    expect(api.timerCancel.mock.calls[1]![1]).toBe(api.timerCancel.mock.calls[0]![1])
    await flushTimerAlert()
    expect(api.timerCancel).toHaveBeenCalledTimes(2)
  })

  it('sends no cancel when nothing was set, and never sends an old account’s instruction', async () => {
    syncTimerAlert(null, 'focus')
    expect(api.timerCancel).not.toHaveBeenCalled()
    api.timerSet.mockRejectedValue(new ApiError(0, 'offline'))
    syncTimerAlert(Date.now() + 600_000, 'focus')
    await vi.waitFor(() => expect(api.timerSet).toHaveBeenCalledTimes(1))
    useAuthStore.setState({ account: B, guest: false })
    api.timerSet.mockResolvedValue({ ok: true, result: 'scheduled' })
    await flushTimerAlert()
    expect(api.timerSet).toHaveBeenCalledTimes(1)
  })
})
