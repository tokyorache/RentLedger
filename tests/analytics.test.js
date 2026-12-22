import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const pages = ['../index.html', '../prototypes/market/index.html', '../prototypes/payback/index.html'];
const analytics = read('../analytics.js');
const countScript = fs.readFileSync(new URL('../goatcounter-count.js', import.meta.url), 'utf8');
const app = read('../app.js');
const sessions = read('../views/sessions.js');
const finance = read('../views/finance.js');
const payback = read('../prototypes/payback/payback.js');

test('analytics: GoatCounter стоит на всех трёх входных страницах', () => {
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /data-goatcounter="https:\/\/rentledger\.goatcounter\.com\/count"/);
    assert.match(html, /src="[^"\n]*goatcounter-count\.js"/);
  }
  assert.match(countScript, /GoatCounter/);
  assert.match(countScript, /ISC license/);
});

test('analytics: события отправляются с event: true и только фиксированными именами', () => {
  assert.match(analytics, /event: true/);
  assert.match(app, /trackEvent\('view-'\+page\)/);
  assert.match(app, /trackEvent\('export-backup'\)/);
  assert.match(app, /trackEvent\('import-backup'\)/);
  assert.match(sessions, /trackEvent\('import-sessions'\)/);
  assert.match(finance, /trackEvent\('import-finance'\)/);
  assert.match(payback, /trackEventOnce\('payback-calculation'\)/);
  assert.match(payback, /trackEvent\('payback-bulk-import'\)/);
});

test('analytics: локальная разработка не отправляет события, а ранние события ждут счётчик', () => {
  assert.match(analytics, /localHosts/);
  assert.match(analytics, /queued\.push\(name\)/);
  assert.match(analytics, /window\.goatcounter\.count/);
});

test('analytics: изменённые app/views/payback подключаются с новыми query-URL', () => {
  const index = read('../index.html');
  const paybackHtml = read('../prototypes/payback/index.html');
  assert.match(index, /src="\.\/app\.js\?v=10"/);
  assert.match(app, /views\/sessions\.js\?v=7/);
  assert.match(app, /views\/finance\.js\?v=5/);
  assert.match(paybackHtml, /src="\.\/payback\.js\?v=4"/);
});
