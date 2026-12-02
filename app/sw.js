// Offline support: keep a copy of the app's own files so it opens without the
// internet (the Standards themselves are in the device's storage, not here).
// Bump VERSION with every release so devices pick up the new files.
//
// Each release is one complete, fixed set of files in its own cache. The saved
// copy is always used as it is and never topped up piecemeal, so a device can
// never run a mix of old and new files (that happened on Matt's iPad 2026-12-01).
// A new release arrives as a whole: this file changes, the new set downloads,
// then the page is told to reload (see "update ready" in index.html).
const VERSION = 'bcc-web-0.1.12';
const FILES = ['./', './index.html', './api.js', './store.js', './licence.js', './sponsors.js',
  './pdf.min.mjs', './pdf.worker.min.mjs', './amendment_notes.json', './nsw_variations.json',
  './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png',
  '../engine/pdfsource.js', '../engine/build.js', '../engine/compare.js', '../engine/notes.js'];

self.addEventListener('install', (e) => {
  // cache: 'reload' = straight from the server, never the browser's own short-term
  // copy, which could still hold the previous release's files
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// The app's own files come from the saved set (addresses carry a ?v= stamp, so the
// query is ignored). Anything else on this site goes to the network; other sites
// (the licence server, the sponsor list) are not touched at all.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(e.request); }
    catch (err) {
      if (e.request.mode === 'navigate') { const page = await c.match('./index.html'); if (page) return page; }
      throw err;
    }
  }));
});
