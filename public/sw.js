// College Hub service worker. Deliberately small.
//
// - It has NO fetch handler and NO cache, so it can never serve or store a page, a file or any
//   private account data. Pages and the API always come from the network, as they did before.
// - It never takes over a tab on its own (no activation shortcuts), so an update never touches a tab
//   that is being used. A new version simply waits until the old one is no longer in use.
// - Phase 2 adds push display. Until then a push message is ignored.
// To retire it, publish a sw.js that calls self.registration.unregister(), and turn off
// registration in src/pwa/register.ts.

self.addEventListener('push', () => {
  // Nothing subscribes yet. Phase 2 shows validated notifications here.
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // Always the app's own start page. Nothing a message carries picks where this goes.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const own = windows.find((w) => w.url.startsWith(self.registration.scope))
      return own ? own.focus() : self.clients.openWindow(self.registration.scope)
    }),
  )
})
