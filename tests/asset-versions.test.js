import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('asset versions: изменённые app/views подключаются с новыми query-URL', () => {
  const app = read('../app.js');
  assert.match(read('../index.html'), /src="\.\/app\.bundle\.js\?v=131"/);
  assert.match(read('../index.html'), /href="\.\/graphite\.css\?v=31"/);
  assert.match(app, /views\/graphite\.js\?v=24/);
  assert.match(app, /views\/onboarding\.js\?v=2/);
  assert.match(read('../views/graphite.js'), /graphite-help\.js\?v=1/);
  assert.match(read('../views/graphite.js'), /graphite-settings\.js\?v=10/);
  assert.match(app, /preferences\.js\?v=1/);
  assert.match(read('../views/graphite.js'), /graphite-history\.js\?v=4/);
  assert.match(read('../views/graphite-history.js'), /history-model\.js\?v=4/);
  assert.match(read('../views/graphite.js'), /graphite-import\.js\?v=6/);
  assert.match(read('../views/graphite.js'), /graphite-sessions\.js\?v=7/);
  assert.match(read('../views/graphite.js'), /graphite-finance\.js\?v=8/);
  assert.match(read('../views/graphite-finance.js'), /finance-model\.js\?v=4/);
  assert.match(read('../views/graphite.js'), /analytics\.js\?v=7/);
  assert.match(read('../views/analytics.js'), /comparison\.js\?v=5/);
  assert.match(read('../views/analytics.js'), /analytics-chart\.js\?v=2/);
  assert.match(app, /views\/dashboard\.js\?v=21/);
  assert.match(app, /views\/accounts\.js\?v=21/);
  assert.match(app, /views\/sessions\.js\?v=20/);
  assert.match(read('../views/graphite-finance.js'), /finance\.js\?v=20/);
  assert.match(read('../views/graphite.js'), /graphite-legal\.js\?v=3/);
});
