// College Hub service worker. Deliberately small.
//
// - It has NO fetch handler and NO cache, so it can never serve or store a page, a file or any
//   private account data. Pages and the API always come from the network, as they did before.
// - It never takes over a tab on its own (no activation shortcuts), so an update never touches a tab
//   that is being used. A new version simply waits until the old one is no longer in use.
// - It keeps exactly one small thing of its own: a short fingerprint of the signed-in account (set by
//   the page, from the server's answer), so a notification meant for someone else is shown as a plain
//   one instead of its text. It holds no academic data.
// To retire it, publish a sw.js that calls self.registration.unregister(), and turn off
// registration in src/pwa/register.ts.

const ROUTES = ['overview', 'schedule', 'tasks', 'notifications']
const GENERIC = { title: 'College Hub', body: 'You have an update in College Hub.' }

/** The account fingerprint the page stored, or null (nothing stored, or storage unavailable). */
function readAccountTag() {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open('college-hub-push', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('kv')
      open.onerror = () => resolve(null)
      open.onsuccess = () => {
        try {
          const get = open.result.transaction('kv').objectStore('kv').get('tag')
          get.onsuccess = () => resolve(typeof get.result === 'string' ? get.result : null)
          get.onerror = () => resolve(null)
        } catch {
          resolve(null)
        }
      }
    } catch {
      resolve(null)
    }
  })
}

/** What the push message says, if it has the shape we send. Anything else is treated as unreadable. */
function readMessage(event) {
  try {
    const p = event.data ? event.data.json() : null
    const ok =
      p && p.v === 1 && typeof p.t === 'string' && typeof p.tag === 'string' && typeof p.title === 'string' &&
      typeof p.body === 'string' && ROUTES.includes(p.route) && Number.isFinite(p.exp)
    return ok ? p : null
  } catch {
    return null
  }
}

async function show(event) {
  const message = readMessage(event)
  const mine = message && (await readAccountTag()) === message.t && message.exp * 1000 > Date.now()
  // A browser that is asked to show push messages must show one every time, so anything that is not
  // clearly for this account, and still current, becomes the plain one.
  const view = mine ? { title: message.title, body: message.body, route: message.route, tag: message.tag } : { ...GENERIC, route: 'notifications', tag: 'college-hub' }
  await self.registration.showNotification(view.title, {
    body: view.body,
    tag: view.tag,
    icon: self.registration.scope + 'icons/icon-192.png',
    data: { route: view.route },
  })
  // An open copy of the app refreshes its list. It is only told that something arrived, nothing about what.
  const windows = await self.clients.matchAll({ type: 'window' })
  for (const w of windows) if (typeof w.postMessage === 'function') w.postMessage({ type: 'inbox-changed' })
}

self.addEventListener('push', (event) => {
  event.waitUntil(show(event))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // Only the app's own address, and only a place from the fixed list. Nothing a message carries picks where this goes.
  const route = event.notification.data && ROUTES.includes(event.notification.data.route) ? event.notification.data.route : null
  const target = self.registration.scope + (route ? '?open=' + route : '')
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const own = windows.find((w) => w.url.startsWith(self.registration.scope))
      if (own) {
        // The page opens the place itself, from the same fixed list.
        if (route) own.postMessage({ type: 'open-route', route })
        return own.focus()
      }
      return self.clients.openWindow(target)
    }),
  )
})
