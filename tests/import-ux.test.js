import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('import UX: пример сессий не содержит данных пользователя', () => {
  assert.ok(!html.includes('yaroslavdem'));
  assert.match(html, /<textarea id="bulkInput"[^>]*placeholder="Подробный отчет/);
  assert.match(html, /demo_account/);
  assert.match(html, /20 \(27\)/);
});

test('import UX: подсказка объясняет вставку «Подробного отчета» и двойное время', () => {
  assert.match(html, /Вставьте «Подробный отчет» из RentalGames целиком/);
  assert.match(html, /24 \(30\)/);
  assert.match(html, /первое значение/);
});

test('import UX: кнопки импорта финансов и сессий разложены по сетке с gap', () => {
  assert.match(css, /#financeImportCard \.import-controls\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/);
  assert.match(css, /#bulkImportCard \.import-controls\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
  assert.match(css, /#bulkImportCard \.import-controls,#financeImportCard \.import-controls\{display:grid;gap:8px/);
});
