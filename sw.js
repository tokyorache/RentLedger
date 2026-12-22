const CACHE_NAME = 'rg-analytics-shell-v68-mvp';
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
  './views/finance.js',
  './views/sessions.js',
  './views/diagnostics.js',
  './app.js',
  './analytics.js',
  './goatcounter-count.js',
  './version.js',
  './fonts/InterVariable.woff2',
  './fonts/Inter-LICENSE.txt',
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

  // Публичные прототипы («Рынок», «Окупаемость») и их JSON обновляются расписанием GitHub Actions.
  // Не перехватываем их cache-first: иначе первый загруженный снимок остаётся навсегда.
  if (url.pathname.includes('/prototypes/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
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
      // После установки свежий SW уже содержит версии без query, а страница
      // запрашивает модули с ?v=. Офлайн сначала ищем точный URL, затем shell-файл
      // по тому же пути — иначе первый офлайн-запуск остался без стилей и JS.
      const shellFallback = await caches.match(request, { ignoreSearch: true });
      return shellFallback || Response.error();
    }
  })());
});

// Навигация: сеть → кэш фактического документа. Под index.html попадает только
// корневая страница приложения, чтобы посторонние HTML-документы не подменяли её.
async function handleNavigation(request) {
  const scopeUrl = new URL('./', self.registration.scope);
  const indexUrl = new URL('./index.html', self.registration.scope);
  const url = new URL(request.url);
  const scopePath = scopeUrl.pathname, rootPath = scopePath.replace(/\/$/, '');
  const isRoot = url.pathname === scopePath || url.pathname === rootPath || url.pathname === indexUrl.pathname;
  const cacheKey = isRoot ? indexUrl.href : request.url;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      await caches.open(CACHE_NAME).then(cache => cache.put(cacheKey, copy)).catch(() => {});
    }
    return response;
  } catch (error) {
    const cached = await caches.match(cacheKey);
    if (cached) return cached;
    if (isRoot) return (await caches.match(scopeUrl.href)) || (await caches.match(indexUrl.href)) || Response.error();
    return Response.error();
  }
}
