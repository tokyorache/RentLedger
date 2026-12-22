import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

test('payback nav: «Окупаемость» видна в верхней и нижней навигации и ведёт на отдельную страницу', () => {
  assert.equal((html.match(/<button[^>]*data-href="\.\/prototypes\/payback\/"/g) || []).length, 2);
  assert.match(app, /querySelectorAll\('\[data-href\]'\)/);
  assert.ok(fs.existsSync(new URL('../prototypes/payback/index.html', import.meta.url)));
});

test('payback nav: пятая вкладка поддерживается пятью колонками и не клипается на узких экранах', () => {
  const mobileRules = css.split('\n').filter(line => line.includes('.mobile-tabbar') && line.includes('repeat(4,') && !line.includes(') auto}'));
  assert.deepEqual(mobileRules, []);
  assert.match(css, /@media\(max-width:365px\)\{\n \.mobile-tabbar\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\) auto\}/);
});

test('payback nav: версии ассетов и SW обновлены для уже установленных клиентов', () => {
  assert.match(html, /href="\.\/styles\.css\?v=7"/);
  assert.match(html, /src="\.\/app\.js\?v=10"/);
  assert.match(sw, /rg-analytics-shell-v68-mvp/);
});
