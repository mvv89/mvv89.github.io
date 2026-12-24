self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {};
  try {
    m = e.data.json();
  } catch { /* показываем общий текст */ }
  e.waitUntil(self.registration.showNotification(m.t || 'Agua en su colonia', {
    body: m.b || 'Toque para ver la próxima fecha.',
    icon: 'icon-192.png',
    badge: 'badge.png',
    lang: 'es',
    tag: `agua-${m.z || 0}`,
    renotify: true,
    data: m.z,
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(e.notification.data ? `./?c=${e.notification.data}&s=push` : './'));
});
