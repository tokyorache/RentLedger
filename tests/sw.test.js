import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ORIGIN = 'https://example.test';
const SCOPE = ORIGIN + '/app/';

function loadWorker(network) {
  const store = new Map();
  const cache = {
    async put(request, response) {
      const key = typeof request === 'string' ? request : request.url;
      store.set(key, response);
    },
    async match(request, options = {}) {
      const key = typeof request === 'string' ? request : request.url;
      if (store.has(key)) return store.get(key);
      if (options.ignoreSearch) {
        const base = new URL(key).origin + new URL(key).pathname;
        for (const [storedKey, response] of store) {
          const parsed = new URL(storedKey);
          if (parsed.origin + parsed.pathname === base) return response;
        }
      }
      return undefined;
    }
  };
  const caches = {
    async open() { return cache; },
    async match(request, options) { return cache.match(request, options); },
    async keys() { return [...store.keys()]; },
    async delete() { return true; }
  };
  const listeners = {};
  const self = {
    location: { origin: ORIGIN },
    registration: { scope: SCOPE },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    skipWaiting() { return Promise.resolve(); },
    clients: { claim() { return Promise.resolve(); } }
  };
  const context = { self, caches, fetch: network, URL, Response, console };
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), context);
  return { store, listeners };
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

  assert.equal(await (await navigate(SCOPE)).text(), 'PAGE ' + SCOPE);
  assert.ok(worker.store.has(SCOPE + 'index.html'));
  assert.equal(await (await navigate(SCOPE + 'auth.html')).text(), 'PAGE ' + SCOPE + 'auth.html');
  assert.ok(worker.store.has(SCOPE + 'auth.html'));

  online = false;
  assert.equal(await (await navigate(SCOPE)).text(), 'PAGE ' + SCOPE);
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
    request: { url: SCOPE + 'styles.css?v=7', mode: 'cors', method: 'GET' },
    respondWith(value) { result = value; },
    waitUntil() {}
  });
  const response = await result;
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'SHELL CSS');
});
