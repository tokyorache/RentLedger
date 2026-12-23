import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../404.html', import.meta.url), 'utf8');

test('404: автономная страница с темой, иллюстрацией и полезными действиями', () => {
  assert.match(html, /<title>Страница не найдена — RentLedger<\/title>/);
  assert.match(html, /<meta name="robots" content="noindex,follow">/);
  assert.match(html, /class="not-found-code">404</);
  assert.match(html, /href="\.\/index\.html"[^>]*data-section-link="dashboard"/);
  assert.match(html, /id="notFoundTheme"/);
  assert.match(html, /id="missingPath"/);
  assert.match(html, /id="notFoundBack"/);
  assert.match(html, /@media\(max-width:680px\)/);
  assert.match(html, /prefers-reduced-motion/);
});

test('404: ссылки возвращают в приложение и не зависят от вложенности адреса', () => {
  assert.match(html, /data-section-link="accounts"/);
  assert.match(html, /data-section-link="sessions"/);
  assert.match(html, /data-section-link="finance"/);
  assert.match(html, /data-section-link="diagnostics"/);
  assert.match(html, /href="\.\/prototypes\/payback\/"/);
  assert.match(html, /createElement\('base'\)/);
  assert.match(html, /inProject\?['"]\/RentLedger\/['"]/);
  assert.match(html, /rg-analytics-active-page/);
});

test('404: страница не подключает основное приложение и фиксирует предпросмотр', () => {
  assert.doesNotMatch(html, /<script[^>]+src=/);
  assert.match(html, /\/\\\/404\\\.html\$\//);
  assert.match(html, /notFoundPreview/);
  assert.match(html, /style="position:absolute;width:0;height:0;overflow:hidden"/);
});
