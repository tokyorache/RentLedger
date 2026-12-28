import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import { buildAccountRows } from '../views/accounts.js';

const {getPeriodRange, isInPeriod, isInPreviousPeriod, dayKey} = core;
test('сегодня и вчера на границе года не пересекаются', () => {
  const p = getPeriodRange('today', new Date(2027, 0, 1, 18, 30));
  assert.equal(p.mode, 'today');
  assert.equal(isInPreviousPeriod('2026-12-31 23:59:59', p), true);
  assert.equal(isInPeriod('2026-12-31 23:59:59', p), false);
  assert.equal(isInPreviousPeriod('2027-01-01 00:00:00', p), false);
  assert.equal(isInPeriod('2027-01-01 00:00:00', p), true);
  assert.equal(isInPeriod('2027-01-01 23:59:59', p), true);
  assert.equal(isInPeriod('2027-01-02 00:00:00', p), false);
});

test('7 дней включают сегодня, сравнение идёт с предыдущими семью днями', () => {
  const p = getPeriodRange('7d', new Date(2024, 2, 4));
  assert.equal(p.mode, '7d');
  assert.deepEqual([p.previousStart, p.previousEnd, p.start, p.end].map(dayKey),
    ['2024-02-20', '2024-02-27', '2024-02-27', '2024-03-05']);
  assert.ok(isInPeriod('2024-02-29 12:00:00', p));
  assert.ok(!isInPreviousPeriod('2024-02-19 23:59:59', p));
});

test('календарные границы остаются локальной полуночью при смене времени', () => {
  for (const now of [new Date(2026, 2, 31, 15), new Date(2026, 9, 26, 15)]) {
    const p = getPeriodRange('7d', now);
    for (const d of [p.previousStart, p.previousEnd, p.start, p.end]) assert.equal(d.getHours(), 0);
    assert.deepEqual(p.start, new Date(now.getFullYear(), now.getMonth(), now.getDate()-6));
    assert.deepEqual(p.previousEnd, p.start);
  }
});

test('фильтр аккаунта ограничивает доход периода, сохраняя статистику окупаемости', () => {
  const sessions = ['18','19','25'].map(day => ({startedAt:'2026-12-'+day+' 10:00:00',account:'one',game:'Game',duration:60}));
  for (const [mode, count] of [['today',1],['7d',2],['month',3],['30d',3],['year',3],['all',3]]) {
    const [row] = buildAccountRows(sessions, mode, new Date(2026,11,25,12));
    assert.equal(row.count, count);
    assert.equal(row.income, count * 3.5);
    assert.equal(row.allGames[0].income, 10.5);
  }
});
