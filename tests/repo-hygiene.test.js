import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlFiles = ['index.html', 'prototypes/payback/index.html', 'prototypes/market/index.html'];
const skip = ref => !ref || ref.startsWith('#') || ref.startsWith('data:') || ref.startsWith('mailto:') || /^[a-z]+:/i.test(ref);
const localPath = (from, ref) => path.resolve(path.dirname(path.join(ROOT, from)), ref.split('#')[0].split('?')[0]);

test('repo hygiene: относительные ссылки в HTML указывают на существующие файлы', () => {
  const missing = [];
  for (const file of htmlFiles) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const match of source.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      const ref = match[1];
      if (skip(ref) || ref.startsWith('//')) continue;
      if (!fs.existsSync(localPath(file, ref))) missing.push(`${file} → ${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('repo hygiene: ES-импорты приложения указывают на существующие файлы', () => {
  const missing = [];
  const queue = ['app.js', 'core.js', 'store.js', 'selectors.js', 'charts.js', 'ui.js', 'events.js', 'analytics.js',
    'views/accounts.js', 'views/sessions.js', 'views/finance.js', 'views/dashboard.js', 'views/diagnostics.js'];
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const match of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const ref = match[1];
      const target = localPath(file, ref);
      if (!fs.existsSync(target)) missing.push(`${file} → ${ref}`);
      const relative = path.relative(ROOT, target).split(path.sep).join('/');
      if (relative.startsWith('views/') || relative === 'core.js' || relative === 'store.js') queue.push(relative);
    }
  }
  assert.deepEqual(missing, []);
});

test('repo hygiene: относительные Markdown-ссылки и id в HTML не сломаны', () => {
  const missing = [];
  for (const file of [...htmlFiles, ...['README.md', 'CONTRIBUTING.md', 'docs/design-system.md', 'prototypes/payback/README.md', 'prototypes/market/README.md']]) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (file.endsWith('.md')) {
      for (const match of source.matchAll(/\]\(([^)]+)\)/g)) {
        const ref = match[1];
        if (skip(ref) || ref.startsWith('//')) continue;
        if (!fs.existsSync(localPath(file, ref))) missing.push(`${file} → ${ref}`);
      }
    }
  }
  assert.deepEqual(missing, []);
  for (const file of htmlFiles) {
    const ids = [...fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
    assert.equal(duplicate, undefined, `${file}: дублирующийся id ${duplicate}`);
  }
});
