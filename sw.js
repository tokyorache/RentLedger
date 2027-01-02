const CACHE_NAME = 'rg-analytics-shell-v152-mvp';
const SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './graphite.css',
  './app.bundle.js',
  './metrica-frame.html',
  './fonts/InterVariable.woff2',
  './fonts/Inter-LICENSE.txt',
  './THIRD-PARTY-NOTICES.txt',
  './fonts/RAISKY-Black.ttf',
  './fonts/RAISKY-LICENSE.txt',
  './fonts/Manrope-Regular.ttf',
  './fonts/Manrope-Medium.ttf',
  './fonts/Manrope-SemiBold.ttf',
  './fonts/Manrope-Bold.ttf',
  './fonts/Manrope-ExtraBold.ttf',
  './fonts/Manrope-LICENSE.txt',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './favicon.ico',
  './apple-touch-icon.png'
];

// Один набор ресурсов на версию. SW не смешивает HTML и JS из разных
// поколений кеша, в том числе когда запрос содержит ?v=.
const scopeUrl = new URL('./', self.registration.scope);
const indexUrl = new URL('./index.html', self.registration.scope);
const seoPaths = new Set(['./robots.txt', './sitemap.xml', './og-cover.png'].map(path => new URL(path, scopeUrl).pathname));
const shellPaths = new Set(SHELL_FILES.map(path => new URL(path, scopeUrl).pathname));

self.addEventListener('install', event => {
  // Получаем свежую статику, даже если браузер сохранил старые HTTP-ответы.
  // Не активируем обновление принудительно: старые открытые страницы должны
  // завершить работу с прежней версией. Первичная установка активируется сама.
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(
    SHELL_FILES.map(path => new Request(new URL(path, scopeUrl), { cache: 'reload' }))
  )));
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

  // Старые URL отложенных прототипов не подменяем кэшем или оболочкой.
  // В публичной поставке этих ресурсов нет: сервер возвращает 404.
  if (url.pathname.includes('/prototypes/')) return;

  // SEO-ресурсы — сетевые публичные документы, не часть офлайн-оболочки.
  if (seoPaths.has(url.pathname)) return;

  const isRoot = url.pathname === scopeUrl.pathname || url.pathname === scopeUrl.pathname.replace(/\/$/, '') || url.pathname === indexUrl.pathname;
  if (request.mode === 'navigate' && isRoot) {
    event.respondWith(fromShell(indexUrl.href, request));
    return;
  }
  if (shellPaths.has(url.pathname)) {
    // Query-запросы модулей относятся к текущему поколению. Канонический
    // URL уже точно входит в атомарный precache; HTTP-ответы не подмешиваем.
    event.respondWith(fromShell(url.origin + url.pathname, request));
    return;
  }
  if (request.mode === 'navigate') event.respondWith(handleOtherNavigation(request));
});

async function fromShell(key, request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(key);
  // При вытеснении кеша браузером позволяем открыть приложение по сети.
  // Не записываем этот ответ в кеш поколения и не ищем в старых кешах.
  if (cached) return cached;
  try { return await fetch(request); } catch { return Response.error(); }
}

// Другие документы не подменяют оболочку и не перезаписывают её кеш.
// Серверный 404 возвращается с исходным статусом и не кешируется.
// При отсутствии сети неизвестный адрес остаётся сетевой ошибкой (не 404).
async function handleOtherNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (error) {
    return (await cache.match(request)) || Response.error();
  }
}
