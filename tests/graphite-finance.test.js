import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import { buildFinanceSummary } from '../selectors.js';

function parse(line) {
  const { records, errors } = core.parseFinance(line);
  assert.deepEqual(errors, []);
  assert.equal(records.length, 1);
  return Object.freeze(records[0]);
}
const transfer = parse('2026-05-13 11:37:19 | Перенос времени. | 0 мин. | 10800 мин. | 10800 мин. | -');
const card = parse('2026-05-14 11:37:19 | Заявка обработана. | - | 41295 мин. | - | 2676 руб.');

test('баланс в рублях возвращает 10% один раз, оценка на карту учитывает 3%', () => {
  const s = buildFinanceSummary([{ duration: 12000 }], [transfer]);
  assert.equal(s.earnedRub, 700);
  assert.equal(s.balanceMinutes, 10800);
  assert.equal(s.balanceRub, 700);
  assert.equal(s.balanceFeeRub, 21);
  assert.equal(s.balanceNetRub, 679);
  assert.equal(s.withdrawnRub, 0);
});

test('приоритет у суммы заявки, а не у эквивалента списанных минут', () => {
  const s = buildFinanceSummary([], [transfer, card]);
  assert.equal(s.withdrawnRub, 2676);
  assert.equal(s.withdrawnFeeRub, 80.28);
  assert.equal(s.withdrawnNetRub, 2595.72);
  assert.equal(s.balanceAt, transfer.timestamp);
  assert.equal(s.balanceRub, 700);
  assert.equal(card.amountRaw, '2676 руб.');
});

test('комиссия округляется до копеек для каждой заявки до суммирования', () => {
  const rows = [1, 2].map(day => ({...card, timestamp: '2026-05-0'+day+' 10:00:00', amount: 10.50, amountRaw: '10,50 ₽'}));
  const s = buildFinanceSummary([], rows);
  assert.equal(s.withdrawnRub, 21);
  assert.equal(s.withdrawnFeeRub, 0.64);
  assert.equal(s.withdrawnNetRub, 20.36);
});

test('Steam и спорная валюта не меняют выплаты на карту', () => {
  const s = buildFinanceSummary([], [
    {...card, amount: 1000, amountRaw: '1000 ₽'},
    {...card, amount: 5, amountRaw: '5 $', description: 'Пополнение Steam'},
    {...card, amount: 20, amountRaw: '20 $'}
  ]);
  assert.equal(s.withdrawnFeeRub, 30);
  assert.equal(s.withdrawnNetRub, 970);
  assert.equal(s.withdrawnSteamUsd, 5);
  assert.equal(s.ambiguousCount, 1);
});

test('неизвестный баланс отличается от нулевого, включая комиссию и выплату', () => {
  for (const [rows, expected] of [[[card], null], [[{...transfer, balanceAfter: 0}], 0]]) {
    const s = buildFinanceSummary([{duration: 60}], rows);
    for (const key of ['balanceMinutes', 'balanceRub', 'balanceFeeRub', 'balanceNetRub']) assert.equal(s[key], expected, key);
  }
});

test('период меняет итоги выплат, сохраняя рублёвый баланс и дату отчёта', async () => {
  const { buildPayoutSummary, buildBalance } = await import('../selectors.js');
  const rows = [transfer, card, {...card, timestamp: '2026-04-04 11:37:19', amount: 700, amountRaw: '700 руб.'}];
  const initial = buildBalance(rows);
  for (const [mode, net] of [['today', 0], ['7d', 2595.72], ['all', 3274.72]]) {
    const range = core.getPeriodRange(mode, new Date(2026, 4, 15, 12));
    const selected = rows.filter(row => core.isInPeriod(row.timestamp, range));
    assert.equal(buildPayoutSummary(selected).withdrawnNetRub, net);
    assert.deepEqual(buildBalance(rows), initial);
  }
  assert.equal(initial.balanceAt, transfer.timestamp);
  assert.equal(initial.balanceRub, 700);
});
