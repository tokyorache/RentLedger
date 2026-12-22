import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('import UX: пример сессий не содержит данных пользователя', () => {
  assert.ok(!html.includes('yaroslavdem'));
  assert.match(html, /<textarea id="bulkInput"[^>]*placeholder="2026-01-26 14:09:28&#10;1&#10;demo_account/);
  assert.match(html, /demo@example\.com/);
  assert.match(html, /Grand Theft Auto V \(Epic\)/);
});

test('import UX: подсказка объясняет вставку «Подробного отчета» и двойное время', () => {
  assert.match(html, /Скопируйте «Подробный отчет» из RentalGames целиком/);
  assert.match(html, /20 \(30\)/);
  assert.match(html, /не импортируется/);
  assert.match(html, /включающий сессии целиком/);
});

test('import UX: кнопки импорта финансов и сессий разложены по сетке с gap', () => {
  assert.match(css, /#financeImportCard \.import-controls\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/);
  assert.match(css, /#bulkImportCard \.import-controls\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
  assert.match(css, /#bulkImportCard \.import-controls,#financeImportCard \.import-controls\{display:grid;gap:8px/);
});
