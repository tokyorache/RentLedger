import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyState } from '../ui.js';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const graphite = readFileSync(new URL('../graphite.css',import.meta.url),'utf8');
const ui = readFileSync(new URL('../ui.js', import.meta.url), 'utf8');
const accounts = readFileSync(new URL('../views/graphite-accounts.js', import.meta.url), 'utf8');
const sessions = readFileSync(new URL('../views/graphite-sessions.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('DS-02: единый emptyState экранирует текст и даёт title + copy', () => {
  assert.match(emptyState('Пока нет сессий', 'Вставьте список.'), /^<span class="empty-title">Пока нет сессий<\/span><span class="empty-copy">Вставьте список\.<\/span>$/);
  assert.match(emptyState('<b>', 'a & b'), /&lt;b&gt;/);
  assert.match(emptyState('<b>', 'a & b'), /a &amp; b/);
  assert.equal(emptyState('Только заголовок'), '<span class="empty-title">Только заголовок</span>');
  assert.match(css, /\.empty-title\{[^}]*font-size:var\(--font-md\)/);
  assert.match(css, /\.empty-copy\{[^}]*font-size:var\(--font-sm\)/);
});

test('UI-05: disabled и aria-disabled имеют единый стиль и не поднимаются на hover', () => {
  assert.match(css, /button:disabled,button\[aria-disabled="true"\]\{[^}]*cursor:not-allowed;opacity:var\(--control-disabled-opacity\)/);
  assert.match(css, /\.button:disabled:hover,[\s\S]*?transform:none;border-color:var\(--color-border\);background:var\(--color-surface\)/);
  assert.match(css, /\.button-quiet:disabled:hover\{background:transparent\}/);
  assert.match(css, /\.button-primary:disabled:hover\{background:var\(--color-accent-solid\)/);
  assert.match(css, /\.link-button\{[^}]*min-height:24px/);
  assert.match(css, /@media\(max-width:900px\)\{\.link-button\{min-height:44px\}\}/);
});

test('DS-03/UX-06: showToast принимает kind, ошибки идут через alert-live, alert() не используется', () => {
  assert.match(ui, /showToast\(message, actionLabel, action, kind = 'info'\)/);
  assert.match(ui, /toast\.dataset\.kind = level/);
  assert.match(ui, /level === 'error' \? 'alert' : 'status'/);
  assert.match(ui, /level === 'error' \? 'assertive' : 'polite'/);
  assert.match(graphite, /\.toast\[data-kind="error"\] \.toast-icon\{color:var\(--red\)\}/);
  assert.match(graphite, /\.toast\[data-kind="success"\] \.toast-icon\{color:var\(--green\)\}/);
  assert.match(graphite, /\.toast\[data-kind="warning"\] \.toast-icon\{color:var\(--amber\)\}/);
  assert.match(html, /id="toast"[^>]*aria-atomic="true"/);
  assert.doesNotMatch(app, /\balert\(/);
  assert.match(app,/graphite\.backupView\.fileError\(err\.message\)/);
  const backups=readFileSync(new URL('../views/graphite-backups.js', import.meta.url),'utf8');
  assert.match(backups,/function fileError\(error\).*setMessage\(error,true\)/);
});

test('UX-02: переходы аккаунт ↔ сессии подключены с двух сторон', () => {
  assert.match(accounts, /data-account-sessions="/);
  assert.match(sessions, /data-account-link="/);
  assert.match(app, /function showSessionsForAccount\(account\)/);
  assert.match(app, /function showAccountFromSessions\(account\)/);
  assert.match(app, /document\.addEventListener\('click'/);
});

test('RESP-04: safe-area токены покрывают края, viewport-fit=cover присутствует', () => {
  for (const side of ['top', 'right', 'bottom', 'left']) {
    assert.match(css, new RegExp(`--safe-${side}:env\\(safe-area-inset-${side},0px\\)`));
    assert.ok(css.includes(`var(--safe-${side})`));
  }
  assert.match(html, /name="viewport"[^>]*viewport-fit=cover/);
  assert.match(css, /\.topbar\{padding-left:calc\(clamp\(20px,3vw,44px\) \+ var\(--safe-left\)\)/);
  assert.match(css, /\.mobile-tabbar\{padding-left:calc\(7px \+ var\(--safe-left\)\)/);
  assert.match(css, /\.toast\{right:calc\(22px \+ var\(--safe-right\)\);bottom:calc\(22px \+ var\(--safe-bottom\)\)\}/);
});
