// Service worker used only for notifications: Android Chrome does not allow `new Notification()`,
// notifications must be shown through a service worker registration.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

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
