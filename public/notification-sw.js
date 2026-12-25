// Service worker used only for notifications: Android Chrome does not allow `new Notification()`,
// notifications must be shown through a service worker registration.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Web Push: shown when the admin page is not in the foreground (the open page shows its own realtime notification).
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Building notification', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.some((c) => c.visibilityState === 'visible')) return undefined;
      return self.registration.showNotification(payload.title || 'Building notification', {
        body: payload.body,
        tag: payload.tag,
        requireInteraction: true,
        data: { section: payload.section },
      });
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const section = event.notification.data && event.notification.data.section;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const client = clients[0];
      if (client) {
        client.postMessage({ type: 'notification-click', section });
        return client.focus();
      }
      return self.clients.openWindow('/admin/residents');
    }),
  );
});
