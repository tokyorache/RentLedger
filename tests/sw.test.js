import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ORIGIN = 'https://example.test';
const SCOPE = ORIGIN + '/app/';

const CACHE = 'rg-analytics-shell-v142-mvp';
function loadWorker(network) {
  const stores = new Map(), listeners = {}, calls = { skipWaiting: 0, claim: 0 };
  const makeCache = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    const key = request => typeof request === 'string' ? request : request.url;
    return {
      async addAll(requests) {
        const entries = [];
        for (const request of requests) {
          const response = await network(request);
          if (!response.ok) throw new Error('Failed to cache ' + request.url);
          entries.push([key(request), response]);
        }
        for (const [k,v] of entries) store.set(k,v);
      },
      async put(request, response) { store.set(key(request), response); },
      async match(request) { return store.get(key(request))?.clone(); }
    };
  };
  makeCache(CACHE);
  const caches = {
    async open(name) { return makeCache(name); },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const self = {
    location: { origin: ORIGIN },
    registration: { scope: SCOPE },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    skipWaiting() { calls.skipWaiting++; return Promise.resolve(); },
    clients: { claim() { calls.claim++; return Promise.resolve(); } }
  };
  const context = { self, caches, fetch: network, URL, Request, Response, console };
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), context);
  const lifecycle = event => {
    let task; listeners[event][0]({waitUntil(value){task=value;}});return task;
  };
  const request = (url,mode='navigate') => {
    let task; listeners.fetch[0]({request:{url,mode,method:'GET'},respondWith(value){task=value;}});return task;
  };
  return { store: stores.get(CACHE), stores, caches, listeners, calls, lifecycle, request };
}

test('SW: HTML auth.html не перезаписывает index.html и офлайн открывается по своему URL', async () => {
  let online = true;
  const worker = loadWorker(async request => {
    if (!online) throw new Error('offline');
    return new Response('PAGE ' + request.url, { status: 200, headers: { 'content-type': 'text/html' } });
  });
  const navigate = async target => {
    let result;
    worker.listeners.fetch[0]({
      request: { url: target, mode: 'navigate', method: 'GET' },
      respondWith(value) { result = value; },
      waitUntil() {}
    });
    return result;
  };

  await worker.lifecycle('install');
  assert.equal(await (await navigate(SCOPE)).text(), 'PAGE ' + SCOPE + 'index.html');
  assert.ok(worker.store.has(SCOPE + 'index.html'));
  assert.equal(await (await navigate(SCOPE + 'auth.html')).text(), 'PAGE ' + SCOPE + 'auth.html');
  assert.ok(worker.store.has(SCOPE + 'auth.html'));

  online = false;
  assert.equal(await (await navigate(SCOPE)).text(), 'PAGE ' + SCOPE + 'index.html');
  assert.equal(await (await navigate(SCOPE + 'auth.html')).text(), 'PAGE ' + SCOPE + 'auth.html');
  assert.equal((await navigate(SCOPE + 'missing.html')).type, 'error');
});

test('SW: прототипы «Рынок»/«Окупаемость» и их JSON не перехватываются cache-first', async () => {
  const worker = loadWorker(async request => new Response('NETWORK ' + request.url));
  let responded = false;
  worker.listeners.fetch[0]({
    request: { url: SCOPE + 'prototypes/market/data/steam-prices.json', mode: 'cors', method: 'GET' },
    respondWith() { responded = true; },
    waitUntil() {}
  });
  assert.equal(responded, false);
  responded = false;
  worker.listeners.fetch[0]({
    request: { url: SCOPE + 'prototypes/payback/data/tariffs.json', mode: 'cors', method: 'GET' },
    respondWith() { responded = true; },
    waitUntil() {}
  });
  assert.equal(responded, false);
});

test('SW: офлайн после установки находит shell-файл по query-версии', async () => {
  const worker = loadWorker(async () => { throw new Error('offline'); });
  worker.store.set(SCOPE + 'styles.css', new Response('SHELL CSS', { status: 200 }));
  let result;
  worker.listeners.fetch[0]({
    request: { url: SCOPE + 'styles.css?v=8', mode: 'cors', method: 'GET' },
    respondWith(value) { result = value; },
    waitUntil() {}
  });
  const response = await result;
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'SHELL CSS');
});

test('SW: после установки Graphite, баланс, сводка и ядро доступны без сети', async () => {
  let online = true;
  const worker = loadWorker(async url => {
    if (!online) throw new Error('offline');
    return new Response(url.url);
  });
  let installation;
  worker.listeners.install[0]({ waitUntil(task) { installation = task; } });
  await installation;
  online = false;
  for (const file of ['graphite.css?v=34', 'app.bundle.js', 'metrica-frame.html']) {
    let result;
    worker.listeners.fetch[0]({
      request: { url: SCOPE + file, mode: 'cors', method: 'GET' },
      respondWith(task) { result = task; },
      waitUntil() {}
    });
    assert.equal(await (await result).text(), SCOPE + file.split('?')[0]);
  }
});


test('SW: during update controlled root and query modules stay on one generation even online',async()=>{
 let version='OLD';const worker=loadWorker(async req=>{assert.equal(req.cache,'reload');return new Response(version+' '+req.url);});
 await worker.lifecycle('install');version='NEW';
 assert.equal(await (await worker.request(SCOPE+'?graphite=0')).text(),'OLD '+SCOPE+'index.html');
 assert.equal(await (await worker.request(SCOPE+'app.bundle.js?v=999','cors')).text(),'OLD '+SCOPE+'app.bundle.js');
 assert.equal(worker.calls.skipWaiting,0,'must not force activation while old tabs are open');
});
test('SW: installation failure leaves previous generation and unrelated caches intact',async()=>{
 const worker=loadWorker(async req=>new Response(req.url,{status:req.url.endsWith('app.bundle.js')?404:200}));
 await worker.caches.open('rg-analytics-shell-v92-mvp');await worker.caches.open('unrelated');
 await assert.rejects(worker.lifecycle('install'),/Failed to cache/);
 assert.equal(worker.store.size,0);assert.ok(worker.stores.has('rg-analytics-shell-v92-mvp'));assert.ok(worker.stores.has('unrelated'));assert.equal(worker.calls.claim,0);
});
test('SW: successful activation removes only older app generations and claims clients',async()=>{
 const worker=loadWorker(async req=>new Response(req.url));await worker.caches.open('rg-analytics-shell-v92-mvp');await worker.caches.open('unrelated');
 await worker.lifecycle('install');await worker.lifecycle('activate');
 assert.deepEqual([...worker.stores.keys()],[CACHE,'unrelated']);assert.equal(worker.calls.claim,1);
});
test('SW: missing current shell cannot be supplied by an older cache',async()=>{
 const worker=loadWorker(async()=>{throw new Error('offline');});
 await (await worker.caches.open('rg-analytics-shell-v92-mvp')).put(SCOPE+'app.bundle.js',new Response('old'));
 assert.equal((await worker.request(SCOPE+'app.bundle.js','cors')).type,'error');
});

test('RC4: offline launch returns only the native Graphite shell, including obsolete query URLs',async()=>{
 let online=true;
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const worker=loadWorker(async req=>{
  if(!online)throw new Error('offline');
  return new Response(req.url.endsWith('/index.html')?html:req.url);
 });
 await worker.lifecycle('install');await worker.lifecycle('activate');online=false;
 for(const suffix of ['', 'index.html', '?graphite=0', 'index.html?graphite=1']){
  const response=await worker.request(SCOPE+suffix);
  assert.equal(await response.text(),html,suffix);
 }
 assert.match(html,/<html[^>]+data-graphite=""/);
 assert.doesNotMatch(html,/class="(?:topbar|mobile-tabbar)"|id="graphitePreview"/);
});

test('RC8: Manrope weights and license are available from the offline shell',async()=>{
 let online=true;
 const worker=loadWorker(async req=>{if(!online)throw new Error('offline');return new Response(req.url);});
 await worker.lifecycle('install');
 online=false;
 for(const file of ['Regular.ttf','Medium.ttf','SemiBold.ttf','Bold.ttf','ExtraBold.ttf','LICENSE.txt']){
  const url=SCOPE+'fonts/Manrope-'+file;
  assert.ok(worker.store.has(url),url);
  assert.equal(await (await worker.request(url,'cors')).text(),url);
 }
});

test('SW: server 404 preserves status and content; offline unknown URL is a network error, home works',async()=>{
 let online=true;
 const missing=SCOPE+'nested/missing/';
 const worker=loadWorker(async req=>{
  if(!online)throw new Error('offline');
  if(req.url===missing)return new Response('GRAPHITE 404',{status:404,headers:{'content-type':'text/html'}});
  return new Response('APP '+req.url);
 });
 await worker.lifecycle('install');
 const response=await worker.request(missing);
 assert.equal(response.status,404);
 assert.equal(await response.text(),'GRAPHITE 404');
 assert.equal(worker.store.has(missing),false);
 online=false;
 assert.equal((await worker.request(missing)).type,'error');
 const home=await worker.request(SCOPE);
 assert.equal(home.status,200);
 assert.equal(await home.text(),'APP '+SCOPE+'index.html');
});

test('SW: offline notices use the app generation while retired prototype URLs are never cached',async()=>{
 let online=true;
 const worker=loadWorker(async req=>{if(!online)throw Error('offline');return new Response(req.url);});
 await worker.lifecycle('install');
 assert.ok(worker.store.has(SCOPE+'THIRD-PARTY-NOTICES.txt'));
 assert.equal([...worker.store.keys()].some(url=>url.includes('/prototypes/')),false);
 for(const path of ['prototypes/market/','prototypes/market/data/market.json','prototypes/payback/']){
   assert.equal(worker.request(SCOPE+path),undefined);
   assert.equal(worker.store.has(SCOPE+path),false);
 }
 online=false;
 assert.equal((await worker.request(SCOPE+'THIRD-PARTY-NOTICES.txt','cors')).status,200);
});

test('SEO: robots, sitemap and social cover remain network-only and outside the app precache', async () => {
  const worker = loadWorker(async request => new Response('NETWORK ' + request.url));
  await worker.lifecycle('install');
  for (const file of ['robots.txt', 'sitemap.xml', 'og-cover.png']) {
    assert.equal(worker.store.has(SCOPE + file), false);
    assert.equal(worker.request(SCOPE + file), undefined);
    assert.equal(worker.request(SCOPE + file + '?preview=1', 'no-cors'), undefined);
  }
  assert.ok(worker.store.has(SCOPE + 'index.html'));
});
