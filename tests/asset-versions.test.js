import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('asset versions: изменённые app/views/payback подключаются с новыми query-URL', () => {
  const app = read('../app.js');
  assert.match(read('../index.html'), /src="\.\/app\.js\?v=15"/);
  assert.match(app, /views\/accounts\.js\?v=9/);
  assert.match(app, /views\/sessions\.js\?v=11/);
  assert.match(app, /views\/finance\.js\?v=10/);
  assert.match(read('../prototypes/payback/index.html'), /src="\.\/payback\.js\?v=5"/);
});
