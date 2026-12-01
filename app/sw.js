// Offline support: keep a copy of the app's own files so it opens without the
// internet (the Standards themselves are in the device's storage, not here).
// Bump VERSION with every release so devices pick up the new files.
const VERSION = 'bcc-web-0.1.5';
const FILES = ['./', './index.html', './api.js', './store.js', './licence.js', './pdf.min.mjs', './pdf.worker.min.mjs',
  './amendment_notes.json', './sponsors.js', './sponsors.json', './nsw_variations.json', './manifest.webmanifest',
  './icon-180.png', './icon-192.png', './icon-512.png',
  '../engine/pdfsource.js', '../engine/build.js', '../engine/compare.js', '../engine/notes.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// The app's files: use the saved copy, refresh it in the background when online.
// Anything else (the licence server) goes straight to the network.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || fresh;
  }));
});
