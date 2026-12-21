import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('UI-01: цветовые роли и статусные пары определены, уведомления используют их', () => {
  for (const role of ['bg', 'surface', 'surface-muted', 'surface-subtle', 'text', 'text-muted', 'border', 'accent', 'accent-fill', 'accent-soft', 'accent-solid', 'on-accent', 'success', 'warning', 'danger', 'focus']) {
    assert.match(css, new RegExp(`--color-${role}:`), `нет --color-${role}`);
  }
  assert.match(css, /--color-warning-soft:/);
  assert.match(css, /--color-danger-soft:/);
  assert.match(css, /\.import-notice-error\{[^}]*color-danger/);
  assert.match(css, /\.import-notice-warning\{[^}]*color-warning/);
  assert.match(css, /\.import-notice-success\{[^}]*color-success/);
});

test('UI-02: типографика идёт по шкале --font-*, без ad-hoc font-size', () => {
  for (const [name, value] of Object.entries({
    '2xs': '10px', xs: '11px', sm: '12px', md: '13px', base: '14px',
    lg: '16px', xl: '18px', '2xl': '22px', '3xl': '28px', '4xl': '35px',
  })) assert.match(css, new RegExp(`--font-${name}:${value}`));
  for (const name of ['display', 'metric', 'stat-sm', 'stat-md', 'stat-lg', 'stat-xl', 'stat-sm-mobile', 'account-title']) {
    assert.match(css, new RegExp(`--font-${name}:clamp\\(`), `нет fluid-токена --font-${name}`);
  }
  assert.doesNotMatch(css, /font-size:\s*(?:\d|\.|clamp\()/, 'в CSS остались числовые font-size');
  assert.match(css, /\.heading h1\{[^}]*font-size:var\(--font-display\)/);
  assert.match(css, /--leading-tight:1\.1/);
  assert.match(css, /--leading-snug:1\.25/);
  assert.match(css, /--leading-body:1\.5/);
});

test('UI-04: карточки используют единые радиусы/паддинги и три варианта', () => {
  for (const token of ['--radius-card:', '--radius-card-compact:', '--radius-card-featured:', '--card-padding:', '--card-padding-compact:', '--card-padding-featured:', '--card-gap:']) {
    assert.ok(css.includes(token), `нет ${token}`);
  }
  assert.match(css, /\.card,\.account-card\{[^}]*padding:var\(--card-padding\)[^}]*border-radius:var\(--radius-card\)/);
  assert.match(css, /\.account-row\{[^}]*padding:var\(--card-padding-compact\)[^}]*border-radius:var\(--radius-card-compact\)/);
  assert.match(css, /\.premium-account-card\{[^}]*padding:var\(--card-padding-featured\)[^}]*border-radius:var\(--radius-card-featured\)/);
  assert.match(css, /@media\(max-width:680px\)\{:root\{--card-padding:15px/);
});
