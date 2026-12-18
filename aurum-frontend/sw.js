/* ============================================
   AURUM — Service Worker
   Handles caching for PWA offline support.
============================================ */

const CACHE_NAME = 'aurum-v2';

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

/* ============================================================
   WEB PUSH — Receive notifications while AURUM is closed
============================================================ */

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data = {};

    try {
      data = event.data ? event.data.json() : {};
    } catch {
      data = {};
    }

    const title = data.title || 'AURUM';

    const options = {
      body: data.body || 'You have a new notification.',
      icon: '/favicon-192x192.png',
      badge: '/favicon-32x32.png',
      data: {
        url: data.url || '/app.html',
      },
      tag: 'aurum-' + Date.now(),
      renotify: false,
    };

    await self.registration.showNotification(
      title,
      options,
    );
  })());
});


/* ============================================================
   WEB PUSH — Open the relevant AURUM page when tapped
============================================================ */

self.addEventListener('notificationclick', event => {
  event.notification.close();

  event.waitUntil((async () => {
    let targetUrl;

    try {
      targetUrl = new URL(
        event.notification.data?.url || '/app.html',
        self.location.origin,
      );

      if (targetUrl.origin !== self.location.origin) {
        targetUrl = new URL('/app.html', self.location.origin);
      }
    } catch {
      targetUrl = new URL('/app.html', self.location.origin);
    }

    const clientsList = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });

    for (const client of clientsList) {
      if ('navigate' in client) {
        await client.navigate(targetUrl.href);
        return client.focus();
      }
    }

    return self.clients.openWindow(targetUrl.href);
  })());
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
