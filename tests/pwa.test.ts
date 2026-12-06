import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { siteRoutes } from '../scripts/routes.ts'
import { siteHeaders } from '../scripts/siteHeaders.ts'
import { describeCapabilities, platformFamily, type PwaEnv } from '../src/pwa/capabilities'
import { listenForInstall, promptInstall, useInstallStore } from '../src/pwa/install'
import { registerServiceWorker } from '../src/pwa/register'

const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
const sw = readFileSync('public/sw.js', 'utf8')

describe('web app manifest', () => {
  it('is installable and stays relative so a sub-folder deploy (GitHub Pages) works', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.name).toBeTruthy()
    // No id: it falls back to start_url, which includes the base path, so sites on one origin stay distinct.
    expect(manifest).not.toHaveProperty('id')
    for (const key of ['start_url', 'scope']) expect(manifest[key]).toMatch(/^\.\//)
    for (const icon of manifest.icons) expect(icon.src).not.toMatch(/^\/|^https?:/)
  })

  it('lists icons that exist, with the sizes it declares', () => {
    expect(manifest.icons.map((i: { purpose: string }) => i.purpose)).toEqual(['any', 'any', 'maskable'])
    for (const icon of manifest.icons) {
      const file = `public/${icon.src}`
      expect(existsSync(file)).toBe(true)
      const png = readFileSync(file)
      expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes)
    }
    const apple = readFileSync('public/icons/apple-touch-icon.png')
    expect([apple.readUInt32BE(16), apple.readUInt32BE(20)]).toEqual([180, 180])
  })

  it('is linked from the page with the icons, for iOS too', () => {
    const html = readFileSync('index.html', 'utf8')
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"')
    expect(html).toContain('rel="apple-touch-icon" href="/icons/apple-touch-icon.png"')
    expect(html).toContain('apple-mobile-web-app-capable')
  })
})

describe('service worker file', () => {
  type Listener = (event: unknown) => void
  /** Runs sw.js against a stand-in `self` and records what it listens to and does. */
  function run(windows: Array<{ url: string; focus: () => Promise<void>; postMessage?: (m: unknown) => void }> = [], storedTag: string | null = null) {
    const listeners: Record<string, Listener> = {}
    const openWindow = vi.fn(() => Promise.resolve(null))
    const shown: Array<{ title: string; options: { body: string; tag: string; data: { route: string } } }> = []
    const indexedDB = {
      open: () => {
        const open: Record<string, unknown> = {}
        queueMicrotask(() => {
          open.result = {
            createObjectStore: () => {},
            transaction: () => ({ objectStore: () => ({ get: () => { const g: Record<string, unknown> = {}; queueMicrotask(() => { g.result = storedTag ?? undefined; (g.onsuccess as () => void)() }); return g } }) }),
          }
          ;(open.onsuccess as () => void)()
        })
        return open
      },
    }
    const fakeSelf = {
      addEventListener: (type: string, fn: Listener) => void (listeners[type] = fn),
      registration: { scope: 'https://x.test/College-Hub/', showNotification: vi.fn((title: string, options: never) => { shown.push({ title, options }); return Promise.resolve() }) },
      clients: { matchAll: vi.fn(() => Promise.resolve(windows)), openWindow },
      skipWaiting: vi.fn(),
    }
    new Function('self', 'indexedDB', sw)(fakeSelf, indexedDB)
    return { listeners, openWindow, fakeSelf, shown }
  }

  it('parses and listens to push and notification taps only: no fetch, so nothing is cached or intercepted', () => {
    const { listeners, fakeSelf } = run()
    expect(Object.keys(listeners).sort()).toEqual(['notificationclick', 'push'])
    expect(fakeSelf.skipWaiting).not.toHaveBeenCalled()
  })

  it('has no way to reach a cache, the API or other scripts (whole-line comments aside)', () => {
    const code = sw
      .split(/\r?\n/)
      .filter((x) => !x.trim().startsWith('//'))
      .join(' ')
    expect(code).not.toMatch(/\bcaches\b|\bfetch\b|onfetch|skipWaiting|\.claim\b|\/api|importScripts/)
  })

  const message = (over: object = {}) => ({ v: 1, t: 'tagA', tag: 'job-1', cat: 'class', title: 'Algebra at 9:00', body: 'Room 204', route: 'schedule', exp: Math.floor(Date.now() / 1000) + 600, ...over })
  const receive = async (stored: string | null, data: unknown) => {
    const { listeners, shown } = run([], stored)
    let done: Promise<unknown> = Promise.resolve()
    listeners.push!({ data: { json: () => { if (data === 'bad') throw new Error('bad'); return data } }, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
    return shown
  }

  it('shows the message for the account it was written for', async () => {
    const [n] = await receive('tagA', message())
    expect(n).toMatchObject({ title: 'Algebra at 9:00', options: { body: 'Room 204', tag: 'job-1', data: { route: 'schedule' } } })
  })

  it('shows a plain notification, with none of the text, for another account, a signed-out browser, an old message or garbage', async () => {
    for (const [stored, data] of [['tagB', message()], [null, message()], ['tagA', message({ exp: 1 })], ['tagA', 'bad'], ['tagA', { v: 2 }], ['tagA', message({ route: 'https://evil.test' })], ['tagA', null]] as const) {
      const shown = await receive(stored, data)
      expect(shown).toHaveLength(1)
      expect(shown[0]).toMatchObject({ title: 'College Hub', options: { data: { route: 'notifications' } } })
      expect(JSON.stringify(shown[0])).not.toContain('Algebra')
    }
  })

  it('a tap on an open app tells it where to go, from the fixed list only', async () => {
    const postMessage = vi.fn()
    const win = { url: 'https://x.test/College-Hub/', focus: vi.fn(() => Promise.resolve()), postMessage }
    const { listeners } = run([win])
    let done: Promise<unknown> = Promise.resolve()
    listeners.notificationclick!({ notification: { close: vi.fn(), data: { route: 'tasks' } }, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
    expect(postMessage).toHaveBeenCalledWith({ type: 'open-route', route: 'tasks' })
    postMessage.mockClear()
    listeners.notificationclick!({ notification: { close: vi.fn(), data: { route: '//evil.test' } }, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('opens a closed app at a place from the fixed list', async () => {
    const { listeners, openWindow } = run([])
    let done: Promise<unknown> = Promise.resolve()
    listeners.notificationclick!({ notification: { close: vi.fn(), data: { route: 'tasks' } }, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
    expect(openWindow).toHaveBeenCalledWith('https://x.test/College-Hub/?open=tasks')
  })

  it('a tap focuses a window of its own scope, never one of another page on the same host', async () => {
    const own = { url: 'https://x.test/College-Hub/tasks', focus: vi.fn(() => Promise.resolve()) }
    const other = { url: 'https://x.test/Other-Site/', focus: vi.fn(() => Promise.resolve()) }
    const { listeners, openWindow } = run([other, own])
    const close = vi.fn()
    let done: Promise<unknown> = Promise.resolve()
    listeners.notificationclick!({ notification: { close, data: { url: 'https://evil.test' } }, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
    expect(close).toHaveBeenCalled()
    expect(own.focus).toHaveBeenCalled()
    expect(other.focus).not.toHaveBeenCalled()
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('with no window open, a tap opens only its own scope, whatever the message carries', async () => {
    const { listeners, openWindow } = run([{ url: 'https://x.test/Other-Site/', focus: vi.fn() as never }])
    let done: Promise<unknown> = Promise.resolve()
    listeners.notificationclick!({ notification: { close: vi.fn(), data: { url: 'https://evil.test' } }, waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
    expect(openWindow).toHaveBeenCalledExactlyOnceWith('https://x.test/College-Hub/')
  })
})

describe('headers', () => {
  it('allows the worker and the manifest from the site only', () => {
    const csp = siteHeaders('public')['Content-Security-Policy']!
    expect(csp).toContain("worker-src 'self'")
    expect(csp).toContain("manifest-src 'self'")
  })

  it('serves the worker and manifest revalidated, before the file lookup', () => {
    const routes = siteRoutes({ A: 'b' })
    const find = (path: string) => routes.findIndex((r) => r.src && new RegExp(r.src).test(path) && r.headers?.['Cache-Control'])
    expect(routes[find('/sw.js')]?.headers?.['Cache-Control']).toBe('no-cache')
    expect(routes[find('/manifest.webmanifest')]?.headers).toMatchObject({ 'Cache-Control': 'no-cache', 'Content-Type': 'application/manifest+json' })
    expect(find('/sw.js.map')).toBe(-1) // exact paths only
    expect(find('/sw.js')).toBeLessThan(routes.findIndex((r) => r.handle === 'filesystem'))
    expect(routes.find((r) => r.dest === '/api')).toBeTruthy()
  })
})

const env = (over: Partial<PwaEnv>): PwaEnv => ({
  isSecureContext: true,
  hasServiceWorker: true,
  hasPushManager: true,
  notificationPermission: 'default',
  standalone: false,
  hasBadgeApi: false,
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130',
  platform: 'Linux x86_64',
  maxTouchPoints: 0,
  ...over,
})
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1'

describe('capability detection', () => {
  it('desktop and Android browsers with push are ready, and the page never asks by itself', () => {
    expect(describeCapabilities(env({})).pushReadiness).toBe('ready')
    expect(describeCapabilities(env({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile', maxTouchPoints: 5 }))).toMatchObject({
      family: 'android',
      pushReadiness: 'ready',
    })
  })

  it('an iPhone in a Safari tab needs installing first (no push there)', () => {
    const caps = describeCapabilities(env({ userAgent: IPHONE, platform: 'iPhone', hasPushManager: false, notificationPermission: null }))
    expect(caps).toMatchObject({ family: 'ios', pushReadiness: 'installation-required', installed: false })
  })

  it('the installed iPhone app is ready, and a denied permission is reported as denied', () => {
    expect(describeCapabilities(env({ userAgent: IPHONE, standalone: true })).pushReadiness).toBe('ready')
    expect(describeCapabilities(env({ notificationPermission: 'denied' })).pushReadiness).toBe('denied')
  })

  it('an iPad asking for the desktop site is still iOS', () => {
    expect(platformFamily({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ios')
    expect(platformFamily({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe('desktop')
  })

  it('old or insecure browsers are unsupported', () => {
    expect(describeCapabilities(env({ hasServiceWorker: false, hasPushManager: false })).pushReadiness).toBe('unsupported')
    expect(describeCapabilities(env({ isSecureContext: false })).pushReadiness).toBe('unsupported')
    expect(describeCapabilities(env({ notificationPermission: null, hasPushManager: false })).pushReadiness).toBe('unsupported')
  })

  it('never requests notification permission anywhere in the pwa code', () => {
    for (const file of ['capabilities.ts', 'install.ts', 'register.ts', 'InstallSection.tsx']) {
      expect(readFileSync(`src/pwa/${file}`, 'utf8')).not.toContain('requestPermission')
    }
  })
})

describe('registration', () => {
  const register = vi.fn(() => Promise.resolve())
  beforeEach(() => {
    register.mockClear()
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true })
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
  })

  it('does nothing outside the production build', () => {
    registerServiceWorker({ prod: false })
    expect(register).not.toHaveBeenCalled()
  })

  it('registers under the base path, with that scope', () => {
    registerServiceWorker({ prod: true, baseUrl: '/College-Hub/' })
    expect(register).toHaveBeenCalledWith('/College-Hub/sw.js', { scope: '/College-Hub/' })
  })

  it('a failed registration does not break the page', async () => {
    register.mockReturnValueOnce(Promise.reject(new Error('blocked')))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => registerServiceWorker({ prod: true, baseUrl: '/' })).not.toThrow()
    await Promise.resolve()
  })
})

describe('install prompt', () => {
  it('keeps the browser prompt until a tap uses it, once', async () => {
    useInstallStore.setState({ event: null, installed: false })
    const handlers: Record<string, (e: Event) => void> = {}
    listenForInstall({ addEventListener: (type: string, fn: never) => void (handlers[type] = fn) } as never)
    const prompt = vi.fn(() => Promise.resolve())
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })
    handlers.beforeinstallprompt!(event)
    expect(event.defaultPrevented).toBe(true)
    expect(prompt).not.toHaveBeenCalled() // nothing shows until the person taps
    expect(await promptInstall()).toBe('accepted')
    expect(await promptInstall()).toBe('unavailable')
    handlers.appinstalled!(new Event('appinstalled'))
    expect(useInstallStore.getState().installed).toBe(true)
  })
})
