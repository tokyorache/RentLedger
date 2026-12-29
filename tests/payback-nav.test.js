import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

test('Graphite: deferred prototype links and public files are absent', () => {
  const graphite=fs.readFileSync(new URL('../views/graphite.js',import.meta.url),'utf8');
  const settings=fs.readFileSync(new URL('../views/graphite-settings.js',import.meta.url),'utf8');
  assert.doesNotMatch(graphite+settings,/prototypes\/|icon\('payback'\)/);
  assert.equal(fs.existsSync(new URL('../prototypes/',import.meta.url)),false);
  assert.equal(fs.existsSync(new URL('../.github/workflows/market-collect.yml',import.meta.url)),false);
});

test('payback nav: five Graphite tabs are available on narrow screens', () => {
  const graphite=fs.readFileSync(new URL('../graphite.css',import.meta.url),'utf8');
  const mobile=html.match(/<nav class="g-bottom"[^]*?<\/nav>/)[0];
  assert.equal((mobile.match(/<button /g)||[]).length,5);
  assert.match(mobile,/data-g-action="more"/);
  assert.match(graphite,/\.g-bottom \{[^}]*grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(graphite,/\.g-bottom button span \{max-width:100%;overflow-wrap:anywhere/);
});

test('payback nav: версии ассетов и SW обновлены для уже установленных клиентов', () => {
  assert.match(html, /href="\.\/styles\.css\?v=8"/);
  assert.match(html, /src="\.\/app\.bundle\.js\?v=133"/);
  assert.match(sw, /rg-analytics-shell-v133-mvp/);
});
