import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mark as symbol} from '../scripts/brand-geometry.mjs';
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');

test('Graphite: логотип использует выровненные контуры часов и надпись в SVG без зависимости от TTF',()=>{
  const js=read('../index.html');
  assert.equal(js.split(symbol).length,3);
  const mark=js.match(/(<svg class="g-wordmark"[^]*?<\/svg>)/)[1];
  assert.match(mark,/aria-hidden="true"/);
  assert.match(mark,/fill="currentColor"/);
  assert.match(mark,/viewBox="0 0 295\.173387 64"/);
  assert.match(mark,/<path d="M[\d. -]+[LQ]/);
  assert.doesNotMatch(mark,/<text|font-family|\.ttf/);
  assert.match(js,/aria-label="RentLedger — Главная"><svg/);
});

test('Graphite: Manrope остаётся основным шрифтом, свернутая панель скрывает надпись',()=>{
  const css=read('../graphite.css');
  assert.match(css,/--type:Manrope,Inter,system-ui,-apple-system,sans-serif/);
  assert.match(css,/\.g-brand \.g-wordmark \{width:110\.69px;height:24px/);
  assert.match(css,/\.g-fold \.g-side \.g-wordmark \{display:none\}/);
  assert.match(css,/\.g-head:has\(h1:not\(\[data-home\]\)\) \.g-brand \.g-wordmark \{display:none\}/);
});

test('Graphite: центрирование группы логотипа и зазор 7px сохраняются на мобильных',()=>{
  const css=read('../graphite.css');
  assert.match(css,/\.g-side \.g-brand,\[data-graphite\] \.g-head \.g-brand \{[^}]*gap:7px;justify-content:center/);
  assert.match(css,/\.g-brand \.g-wordmark \{width:110\.69px;height:24px;flex-shrink:0;transform:none\}/);
  assert.match(css,/\.g-head \.g-brand \{display:flex;padding:0\}/);
  assert.doesNotMatch(css,/\.g-head \.g-brand \{display:flex;gap:0/);
});
