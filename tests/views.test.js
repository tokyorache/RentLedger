import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, groupSessionsByMonth, sessionMonthLabel } from '../views/sessions.js';

test('SEC-01: CSV-ячейки с опасных символов нейтрализуются и экранируются', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('  +cmd'), '"\'  +cmd"');
  assert.equal(csvCell('-1'), '"\'-1"');
  assert.equal(csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell('2026-12-01'), '"2026-12-01"');
});

test('SESS-MONTH-01: сессии группируются по месяцам, месяцы идут от новых к старым', () => {
 const rows = [
  { id: '1', startedAt: '2026-12-10 10:00:00', duration: 30 },
  { id: '2', startedAt: '2026-11-05 09:00:00', duration: 20 },
  { id: '3', startedAt: '2026-12-01 18:00:00', duration: 70 }
 ];
 const groups = groupSessionsByMonth(rows);
 assert.deepEqual(groups.map(g => g.key), ['2026-12', '2026-11']);
 assert.deepEqual(groups.map(g => g.label), ['Декабрь 2026', 'Ноябрь 2026']);
 assert.deepEqual(groups[0].sessions.map(s => s.id), ['1', '3']);
 assert.equal(groups[0].minutes, 100);
 assert.equal(groups[1].minutes, 20);
});

test('SESS-MONTH-02: записи без даты попадают в отдельную группу и идут последними', () => {
 const rows = [
  { id: 'x', startedAt: 'not-a-date', duration: 10 },
  { id: 'y', startedAt: '2026-01-02 08:00:00', duration: 15 }
 ];
 const groups = groupSessionsByMonth(rows);
 assert.deepEqual(groups.map(g => g.key), ['2026-01', 'no-date']);
 assert.equal(groups[1].label, 'Без даты');
 assert.equal(groups[1].sessions[0].id, 'x');
 assert.equal(sessionMonthLabel('2025-03'), 'Март 2025');
});
