const CACHE_NAME = 'rg-analytics-shell-v28-audit-hardening';
const SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './rg-core.js',
  './core.js',
  './ui.js',
  './events.js',
  './selectors.js',
  './charts.js',
  './store.js',
  './views/dashboard.js',
  './views/accounts.js',
  './views/analytics.js',
  './views/history.js',
  './views/finance.js',
  './views/sessions.js',
  './views/diagnostics.js',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL_FILES.map(path => new URL(path, self.registration.scope))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('rg-analytics-shell-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const indexUrl = new URL('./index.html', self.registration.scope);
      try {
        const response = await fetch(request);
        if (response.ok) {
          const copy = response.clone();
          await caches.open(CACHE_NAME).then(cache => cache.put(indexUrl, copy)).catch(() => {});
        }
        return response;
      } catch (error) {
        return (await caches.match(indexUrl)) || (await caches.match(new URL('./', self.registration.scope))) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        await caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch (error) {
      return Response.error();
    }
  })());
});
