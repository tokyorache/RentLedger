import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from '../views/sessions.js';

test('SEC-01: CSV-ячейки с опасных символов нейтрализуются и экранируются', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('  +cmd'), '"\'  +cmd"');
  assert.equal(csvCell('-1'), '"\'-1"');
  assert.equal(csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell('2026-12-01'), '"2026-12-01"');
});
