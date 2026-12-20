// sw.js — Service Worker with Firebase Cloud Messaging support
// Handles background push notifications even when app is closed

importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-messaging-compat.js');

const CACHE = 'medtracker-v13';
const APP_URL = 'https://i304296.github.io/med-tracker/';

// Firebase config must be hardcoded here — SW has no access to window.*
firebase.initializeApp({
  apiKey: "AIzaSyDWrCw3haJ8MV5Z6hP0JFhURCAkddmxQP8",
  authDomain: "med-tracker-a7886.firebaseapp.com",
  projectId: "med-tracker-a7886",
  storageBucket: "med-tracker-a7886.firebasestorage.app",
  messagingSenderId: "611243717565",
  appId: "1:611243717565:web:f8bb18bf455834221b58d4"
});

const messaging = firebase.messaging();

// ── Install / Activate ────────────────────────────────────────
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));

// ── Background FCM messages ───────────────────────────────────
messaging.onBackgroundMessage(payload => {
  const { title = '💊 Medication Reminder', body = 'Time to take your medication.' } = payload.notification || payload.data || {};
  const tag = (payload.data && payload.data.tag) || 'med-reminder';
  return self.registration.showNotification(title, {
    body,
    icon: '',
    badge: '',
    tag,
    requireInteraction: true,
    vibrate: [300, 100, 300],
    data: { url: APP_URL }
  });
});

// ── Manual push events (from check() interval) ────────────────
self.addEventListener('push', e => {
  if (!e.data) return;
  let data = {};
  try { data = e.data.json(); } catch { data = { title: e.data.text() }; }
  const title = data.title || '💊 Medication Reminder';
  const body  = data.body  || 'Time to take your medication.';
  const tag   = data.tag   || 'med-reminder';
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '',
      badge: '',
      tag,
      requireInteraction: true,
      vibrate: [300, 100, 300],
      data: { url: data.url || APP_URL }
    })
  );
});

// ── Notification tap → open/focus app ────────────────────────
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || APP_URL;
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const existing = list.find(c => c.url.startsWith(APP_URL));
      if (existing) return existing.focus();
      return clients.openWindow(target);
    })
  );
});
