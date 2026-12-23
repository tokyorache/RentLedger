import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFinanceSummary } from '../selectors.js';
import core from '../core.js';
import fs from 'node:fs';

test('finance summary: заработано, выведено и накоплено считаются из разных источников', () => {
  const sessions = [{ duration: 60 }, { duration: 180 }, { duration: '30' }];
  const finance = [
    { timestamp: '2026-12-20 10:00:00', description: 'Заявка обработана.', amount: 1000, balanceAfter: null },
    { timestamp: '2026-12-21 12:00:00', description: 'Заявка обработана.', amount: 500, balanceAfter: null },
    { timestamp: '2026-12-22 22:21:05', description: 'Перенос времени.', amount: null, quantity: 2595, balanceAfter: 2597.48 },
    { timestamp: '2026-12-01 09:00:00', description: 'Начальный баланс', amount: null, balanceAfter: 10 },
    { timestamp: '2026-12-22 23:00:00', description: 'Заявка на вывод денег. Пополнение аккаунта: Test (5 $)', amount: null, balanceAfter: null },
  ];
  const s = buildFinanceSummary(sessions, finance);
  assert.ok(Math.abs(s.earnedMinutes - 270) < 1e-9);
  assert.ok(Math.abs(s.earnedRub - 15.75) < 1e-9);
  assert.equal(s.sessionCount, 3);
  assert.equal(s.withdrawnRub, 1500);
  assert.equal(s.withdrawnCount, 2);
  assert.equal(s.lastWithdrawalAt, '2026-12-21 12:00:00');
  assert.equal(s.balanceMinutes, 2597.48);
  assert.ok(Math.abs(s.balanceRub - 2597.48 * core.RUB_PER_MINUTE / 0.9) < 1e-9);
  assert.equal(s.balanceAt, '2026-12-22 22:21:05');
  assert.equal(s.topupUsd, 5);
  assert.equal(s.operationsCount, 5);
});

test('finance summary: 69 940 минут основного счёта дают ≈4 533 ₽ после возврата 10%', () => {
  const s = buildFinanceSummary([], [{ timestamp: '2026-12-22 22:21:05', description: 'Перенос времени.', balanceAfter: 69940 }]);
  assert.ok(Math.abs(s.balanceRub - 4533.15) < 0.01);
});

test('finance summary: при отсутствии данных возвращает нулевые суммы и null для баланса', () => {
  const s = buildFinanceSummary([], []);
  assert.equal(s.earnedRub, 0);
  assert.equal(s.withdrawnRub, 0);
  assert.equal(s.balanceMinutes, null);
  assert.equal(s.balanceRub, null);
  assert.equal(s.lastWithdrawalAt, null);
  assert.equal(s.balanceAt, null);
});


test('finance summary: в разметке три отдельные карточки и пояснение к расчёту', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['financeEarned', 'financeWithdrawn', 'financeBalanceNow']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /Заработано за всё время/);
  assert.match(html, /Выведено на карту/);
  assert.match(html, /Накоплено сейчас/);
  assert.match(html, /не «заработано − выведено»/);
});
