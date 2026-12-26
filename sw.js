'use strict';
const CACHE = 'habit-blob-2';
const FILES = ['./', 'index.html', 'style.css', 'sounds.js', 'app.js', 'reminders.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('habit-blob-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Online: always the newest version. Offline or slow (3s): the saved copy.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    net.catch(() => {});
    const saved = await cache.match(e.request, { ignoreSearch: true });
    if (!saved) return net;
    return Promise.race([net.then(r => r.ok ? r : saved), new Promise(r => setTimeout(r, 3000, saved))]).catch(() => saved);
  })());
});
self.addEventListener('push', e => {
  const h = new Date().getHours(), late = h >= 23 || h < 4;
  e.waitUntil(self.registration.showNotification(late ? 'Last call for today' : 'Feeding time', {
    body: late ? 'Set your habits before the 4am reset.' : 'How did today go? Tap to rate your habits.',
    icon: 'icon-192.png', tag: late ? 'late' : 'evening'
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs[0] ? cs[0].focus() : self.clients.openWindow('./')));
});
