import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import { buildFinanceSummary, classifyFinanceOperation } from '../selectors.js';
import { buildFinanceTrend } from '../views/finance.js';
import { mergeStoredGameCosts, mergeEditedGameCosts } from '../views/accounts.js';

const day = (n, month = 12, year = 2026) => `${year}-${String(month).padStart(2, '0')}-${String(n).padStart(2, '0')} 12:00:00`;

test('RL-03: ключи с разделителем в полях и валютой не склеивают разные операции', () => {
  const base = { startedAt: '2026-12-01 10:00:00', duration: 15 };
  assert.notEqual(core.sessionKey({ ...base, account: 'A|B', game: 'C' }), core.sessionKey({ ...base, account: 'A', game: 'B|C' }));
  const f = { timestamp: '2026-12-01 10:00:00', description: 'Пополнение Steam', balanceBeforeRaw: '-', quantityRaw: '-', balanceAfterRaw: '-', amountRaw: '7 руб.' };
  assert.notEqual(core.financeKey(f), core.financeKey({ ...f, amountRaw: '7 $' }));
});

test('RL-17: одна операция классифицируется один раз; валютная борьба даёт ambiguous', () => {
  const ambiguous = { description: 'Заявка обработана.', amount: 10, amountRaw: '10 $' };
  const card = { description: 'Заявка обработана.', amount: 10, amountRaw: '10 руб.' };
  const spaced = { description: 'Заявка  обработана.', amount: 7, amountRaw: '7 руб.' };
  const mixedSteam = { description: 'Заявка обработана. Пополнение Steam', amount: 10, amountRaw: '10 $' };
  const accountSteam = { description: 'Заявка на вывод. Пополнение аккаунта: test (5 $)', amount: null, amountRaw: '-' };
  assert.equal(classifyFinanceOperation(ambiguous).kind, 'ambiguous');
  assert.equal(classifyFinanceOperation(card).kind, 'card');
  assert.equal(classifyFinanceOperation(spaced).kind, 'card');
  assert.equal(classifyFinanceOperation(mixedSteam).kind, 'steam');
  assert.equal(classifyFinanceOperation(accountSteam).kind, 'steam');
  const s = buildFinanceSummary([], [ambiguous, card, spaced, mixedSteam, accountSteam]);
  assert.equal(s.withdrawnRub, 17);
  assert.equal(s.withdrawnCardCount, 2);
  assert.equal(s.withdrawnSteamUsd, 15);
  assert.equal(s.withdrawnSteamCount, 2);
  assert.equal(s.withdrawnCount, 4);
  assert.equal(s.ambiguousCount, 1);
});

test('RL-18: дневная сводка считает все 30 дней, хотя на графике последние 24 точки', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ ...(i < 30 ? { timestamp: day(i + 1), amount: 10 } : {}) }));
  const trend = buildFinanceTrend(rows, 'day');
  assert.equal(trend.allSeries.length, 30);
  assert.equal(trend.series.length, 24);
  assert.equal(trend.total, 300);
  assert.equal(trend.average, 10);
  assert.equal(trend.options.total, 300);
  assert.match(trend.options.averageLabel, /день/);
  assert.match(trend.options.bestLabel, /день/);
  assert.match(trend.options.periodLabel, /30 дней/);
  assert.match(trend.options.note, /последние 24/);
});

test('RL-18: месячная сводка не обрезается до 24 месяцев, подписи соответствуют месяцу', () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ timestamp: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-15 12:00:00`, amount: 10 }));
  const trend = buildFinanceTrend(rows, 'month');
  assert.equal(trend.allSeries.length, 25);
  assert.equal(trend.series.length, 24);
  assert.equal(trend.total, 250);
  assert.match(trend.options.averageLabel, /месяц/);
  assert.match(trend.options.periodLabel, /25 месяцев/);
  assert.match(trend.options.note, /последние 24/);
  const week = buildFinanceTrend(rows, 'week');
  assert.match(week.options.periodLabel, /недел/);
  assert.match(week.options.averageLabel, /недел/);
});

test('RL-22: «Пополнение баланса Steam» с пробелами не принимается за заголовок', () => {
  const text = [
    'Дата и время Операция Баланс до Количество Баланс после Сумма',
    '2024-03-31 10:00:00 Пополнение баланса Steam - - - 7 $',
    '2024-03-31 11:00:00 Заявка обработана. - 1 мин. - 10 руб.'
  ].join('\n');
  const parsed = core.parseFinance(text);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].description, 'Пополнение баланса Steam');
  assert.equal(parsed.records[0].amount, 7);
  assert.equal(parsed.records[1].amount, 10);
});

test('RL-23: v1 без числовых полей восстанавливает числа из raw, противоречие отклоняется', () => {
  const record = { id: 'f1', timestamp: '2026-12-01 10:00:00', description: 'Заявка обработана.', balanceBeforeRaw: '-', quantityRaw: '-', balanceAfterRaw: '540 мин.', amountRaw: '105 ₽' };
  const check = core.validateBackup({ format: 'rg-analytics-backup', version: 1, sessions: [], finance: [record], importLog: [], exportedAt: 'x' });
  assert.equal(check.ok, true);
  assert.equal(check.value.finance[0].amount, 105);
  assert.equal(check.value.finance[0].balanceAfter, 540);
  const bad = core.validateBackup({ format: 'rg-analytics-backup', version: 1, sessions: [], finance: [{ ...record, amount: 99 }], importLog: [] });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some(error => /противоречит/.test(error)));
});

test('RL-09: скрытая сохранённая стоимость остаётся в диалоге и при редактировании другой игры', () => {
  const games = mergeStoredGameCosts([{ key: 'g', name: 'G', income: 7 }], { g: 7, h: 14 });
  assert.deepEqual(games.map(game => [game.key, game.storedOnly === true]), [['g', false], ['h', true]]);
  assert.deepEqual(mergeEditedGameCosts({ g: 8 }, { g: 7, h: 14 }), { g: 8, h: 14 });
  assert.equal(core.validateAccountCosts({ demo: { games: { G: 20, ' g ': 40 } } }).ok, false);
});

test('RL-26: маркированный CSV RentLedger обратим для логинов с формульными префиксами', async () => {
  const { buildSessionsCsv } = await import('../views/sessions.js');
  const rows = [
    { startedAt: '2026-12-01 10:00:00', account: '@Alpha', game: '=Game', duration: 60 },
    { startedAt: '2026-12-01 11:00:00', account: '=SUM', game: 'G', duration: 30 },
    { startedAt: '2026-12-01 12:00:00', account: "'=Literal", game: 'G', duration: 20 },
    { startedAt: '2026-12-01 13:00:00', account: "'Note", game: 'G', duration: 10 },
  ];
  const parsed = core.parseBulk(buildSessionsCsv(rows));
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.records.map(record => [record.account, record.game]), rows.map(row => [row.account, row.game]));
  const legacy = 'Дата и время;Аккаунт;Игра;Минуты\n2026-12-01 10:00:00;\'@Alpha;G;60';
  assert.equal(core.parseBulk(legacy).records[0].account, "'@Alpha");
});

test('RL-28: U+FFFD после неверного декодирования не даёт молча импортировать записи', () => {
  const bad = '2026-12-01 10:00:00\n60\n\uFFFD\nGame\n2026-12-01 11:00:00\n60\n\uFFFD\nGame';
  const result = core.parseBulk(bad);
  assert.equal(result.records.length, 0);
  assert.ok(result.errors.some(error => /UTF-8/.test(error)));
  const f = core.parseFinance('2026-12-01 10:00:00\n\uFFFD\n-\n-\n-\n10 руб.');
  assert.equal(f.records.length, 0);
  assert.ok(f.errors.some(error => /UTF-8/.test(error)));
});

test('RL-25: переход из аккаунта оставляет только точное совпадение логина', async () => {
  const { sessionsForExactAccount } = await import('../views/sessions.js');
  const rows = [
    { id: '1', account: 'Alpha', game: 'G', duration: 60 },
    { id: '2', account: 'Alpha2', game: 'H', duration: 60 },
    { id: '3', account: 'Beta', game: 'Alpha Game', duration: 60 },
  ];
  assert.deepEqual(sessionsForExactAccount(rows, 'Alpha').map(row => row.id), ['1']);
  assert.deepEqual(sessionsForExactAccount(rows, '  alpha ').map(row => row.id), ['1']);
});

test('RL-04: остаток при одинаковом времени следует порядку массива; возврат на место сохраняет сумму', () => {
  const a = { timestamp: '2026-12-01 10:00:00', description: 'A', balanceAfter: 540 };
  const b = { timestamp: '2026-12-01 10:00:00', description: 'B', balanceAfter: 1080 };
  const before = buildFinanceSummary([], [a, b]);
  const rows = [a, b];
  const index = 0;
  const [removed] = rows.splice(index, 1);
  rows.splice(index, 0, removed);
  const after = buildFinanceSummary([], rows);
  assert.equal(before.balanceMinutes, 1080);
  assert.equal(after.balanceMinutes, before.balanceMinutes);
  assert.equal(buildFinanceSummary([], [b, a]).balanceMinutes, 540);
});
