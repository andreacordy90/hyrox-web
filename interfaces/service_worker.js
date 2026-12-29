const CACHE_NAME = 'coach-hq-v3';
const ASSETS_TO_CACHE = [
  './athlete_portal.html',
  './coach_dashboard.html',
  './manifest.json',
  './manifest-athlete.json',
  './assets/tailwind.min.css',
  './assets/theme.css',
  './assets/ui-feedback.css',
  './assets/ui-feedback.js',
  './assets/portal-common.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) {
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // La chiave di cache non contiene mai la query: i link magici portano il token.
  const cacheKey = url.origin + url.pathname;
  const fallback = url.pathname.includes('coach') ? './coach_dashboard.html' : './athlete_portal.html';

  // Network-First ovunque: dopo un deploy non si servono HTML o asset vecchi; la cache serve solo offline.
  event.respondWith(
    fetch(req)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => {});
        }
        return networkResponse;
      })
      .catch(() => caches.match(cacheKey).then((cached) => cached || (req.mode === 'navigate' ? caches.match(fallback) : Response.error())))
  );
});
