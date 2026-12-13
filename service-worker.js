// service-worker.js — caches the app shell so it works offline after the first load, and
// makes the app eligible for "Install" in Chrome/Edge (a real window, its own icon, no
// address bar — the closest a plain web app gets to feeling like native software).

const CACHE_NAME = 'reload-log-v9';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './vendor/chart.umd.min.js',
  './js/units.js',
  './js/db.js',
  './js/startup.js',
  './js/datapane.js',
  './js/boot.js',
  './js/ux.js',
  './js/settings.js',
  './js/ammo.js',
  './js/components.js',
  './js/charts.js',
  './js/labels.js',
  './js/testTypes.js',
  './js/stats.js',
  './js/groupAnalysis.js',
  './js/app.js',
  './manifest.json',
  './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch((err) => console.warn('Service worker: some app-shell files failed to precache', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
    ))
  );
  self.clients.claim();
});

// Cache-first for the app's own files (instant load, works offline); for everything else
// try the network first but fall back to a cached copy —
// and cache whatever we do fetch, so charts keep working offline after the first load too.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Never cache or intercept the data API: stale data from a cache would be dangerous.
  if (new URL(req.url).pathname.startsWith('/api/')) return;

  const isOwnFile = req.url.startsWith(self.location.origin);

  if (isOwnFile) {
    event.respondWith(
      // Network-first so edits and updates show up right away; the cache is the offline fallback.
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req))
    );
  } else {
    event.respondWith(
      fetch(req)
        .then((networkResponse) => {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          return networkResponse;
        })
        .catch(() => caches.match(req))
    );
  }
});
