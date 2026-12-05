self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'MJ Esports Alert', message: event.data ? event.data.text() : '' }
  }

  const title = data.title || 'MJ Esports Alert'
  const message = data.message || ''
  const link = data.link || '/'
  const id = data.id

  event.waitUntil(
    self.registration.showNotification(title, {
      body: message,
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      tag: id ? String(id) : 'mj-esports-push',
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: link },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = event.notification.data?.url || '/'
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((list) => {
        for (const client of list) {
          if ('focus' in client) {
            if ('navigate' in client) {
              client.navigate(targetUrl)
            }
            return client.focus()
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl)
        }
        return undefined
      })
  )
})
