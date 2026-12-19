// sw.js — Service Worker for background push notifications
const CACHE = 'medtracker-v1';

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => clients.claim());

// Handle push events from Firebase Cloud Messaging (future) or manual pushes
self.addEventListener('push', e => {
  const data = e.data ? e.data.json() : {};
  const title = data.title || '💊 Medication Reminder';
  const options = {
    body: data.body || 'Time to take your medication.',
    icon: data.icon || '/icon-192.png',
    badge: '/icon-72.png',
    tag: data.tag || 'med-reminder',
    requireInteraction: true,
    vibrate: [200, 100, 200],
    data: data.url ? { url: data.url } : {}
  };
  e.waitUntil(self.registration.showNotification(title, options));
});

// Open app when notification is tapped
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      if (list.length > 0) return list[0].focus();
      return clients.openWindow('/');
    })
  );
});
