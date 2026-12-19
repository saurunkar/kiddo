/* Mama Educator PWA Service Worker
 * Strict allowlist caching ONLY static shell & immutable evergreen catalog.
 * NEVER caches /v1/*, /internal/*, or /a2a/* API traffic or any child PII.
 */

const SHELL_CACHE = 'mama-shell-v1.1.0';
const CATALOG_CACHE = 'mama-evergreen-v1.1.0';
const ACTIVE_CACHES = [SHELL_CACHE, CATALOG_CACHE];

const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/mama-icon.svg',
  '/icons/mama-icon-192.svg',
  '/icons/mama-icon-512.svg',
  '/icons/mama-maskable.svg',
  '/catalog/evergreen_v1/manifest.json',
  '/catalog/evergreen_v1/packs_540.jsonl.gz',
];

function isNeverCacheApiPath(pathname) {
  return (
    pathname === '/v1' ||
    pathname.startsWith('/v1/') ||
    pathname === '/internal' ||
    pathname.startsWith('/internal/') ||
    pathname === '/a2a' ||
    pathname.startsWith('/a2a/') ||
    pathname === '/healthz'
  );
}

function resolveAllowedCacheName(pathname) {
  if (isNeverCacheApiPath(pathname)) {
    return null;
  }
  if (pathname.startsWith('/catalog/evergreen_v1/')) {
    return CATALOG_CACHE;
  }
  if (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/icons/')
  ) {
    return SHELL_CACHE;
  }
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      const catalogCache = await caches.open(CATALOG_CACHE);
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          const targetCache = url.startsWith('/catalog/evergreen_v1/')
            ? catalogCache
            : shellCache;
          const req = new Request(url, { cache: 'reload' });
          const res = await fetch(req);
          if (res.ok) {
            await targetCache.put(url, res);
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const existing = await caches.keys();
      await Promise.all(
        existing
          .filter((name) => !ACTIVE_CACHES.includes(name))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Strict network-only bypass for all API, internal, and A2A routes.
  if (isNeverCacheApiPath(url.pathname)) {
    return;
  }

  // SPA navigation fallback to cached '/' when offline (never for API paths).
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok && url.pathname === '/') {
            const cache = await caches.open(SHELL_CACHE);
            cache.put('/', networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const cachedRoot = (await cache.match('/')) || (await cache.match('/index.html'));
          if (cachedRoot) {
            return cachedRoot;
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  const cacheName = resolveAllowedCacheName(url.pathname);
  if (!cacheName) {
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(request);
      if (cached) {
        return cached;
      }
      const response = await fetch(request);
      if (response && response.status === 200 && response.type === 'basic') {
        await cache.put(request, response.clone());
      }
      return response;
    })()
  );
});
