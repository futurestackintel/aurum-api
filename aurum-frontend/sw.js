/* ============================================
   AURUM — Service Worker
   Handles caching for PWA offline support.
============================================ */

const CACHE_NAME = 'aurum-v1';

const STATIC_ASSETS = [
  '/',
  '/app.html',
  '/index.html',
  '/css/tokens.css',
  '/css/base.css',
  '/css/components.css',
  '/css/landing.css',
  '/js/api.js',
  '/js/auth.js',
  '/js/router.js',
  '/js/pages/ledger.js',
  '/js/pages/arena.js',
  '/js/pages/profile.js',
  '/js/pages/leaderboard.js',
  '/js/pages/elite-rooms.js'
];

/* --- Install: cache static assets --- */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

/* --- Activate: clear old caches --- */
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

/* --- Fetch: network first, cache fallback --- */
self.addEventListener('fetch', event => {
  const requestUrl = new URL(event.request.url);

  // Only cache normal HTTP/HTTPS GET requests.
  // Ignore browser extensions, unsupported schemes and API requests.
  if (
    event.request.method !== 'GET' ||
    !['http:', 'https:'].includes(requestUrl.protocol) ||
    requestUrl.hostname === 'aurum-api.futurestack001.workers.dev' ||
    requestUrl.hostname === 'api.tryaurum.store' ||
    requestUrl.hostname.includes('clerk')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();

          caches.open(CACHE_NAME)
            .then(cache => cache.put(event.request, clone))
            .catch(error => {
              console.warn('Cache update skipped:', error);
            });
        }

        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
