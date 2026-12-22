import test from 'node:test';
import assert from 'node:assert/strict';

test('selectors: buildAccountStats нормализует аккаунты и игры', async () => {
  const { buildAccountStats } = await import('../selectors.js');
  const sessions = [
    { account: 'Ivan', game: 'Dota 2', duration: 30 },
    { account: 'ivan', game: 'dota 2', duration: 90 },
    { account: 'Anna', game: 'CS2', duration: 60 }
  ];
  const stats = buildAccountStats(sessions);
  assert.equal(stats.length, 2);
  assert.equal(stats[0][0], 'Ivan');
  assert.equal(stats[0][1].count, 2);
  assert.equal(stats[0][1].minutes, 120);
  assert.equal(stats[0][1].games, 1);
  assert.equal(stats[1][0], 'Anna');
});

test('selectors: displayMap выбирает первое написание, countFinanceDuplicates считает повторы', async () => {
  const { displayMap, countFinanceDuplicates } = await import('../selectors.js');
  const core = (await import('../core.js')).default;
  const map = displayMap([{ account: 'ivan' }, { account: 'Ivan' }], x => core.accountKey(x.account), x => x.account);
  assert.equal(map.get('ivan'), 'ivan');

  const f = { timestamp: '2026-05-14 11:37:19', description: 'Заявка обработана.', balanceBeforeRaw: '-', quantityRaw: '-', balanceAfterRaw: '-', amountRaw: '100 руб.' };
  assert.equal(countFinanceDuplicates([f, { ...f }]), 1);
  assert.equal(countFinanceDuplicates([f, { ...f, description: 'другое' }]), 0);
});

test('accounts: сводки и доля считаются за выбранный период, а не за всё время', async () => {
  const { buildAccountRows } = await import('../views/accounts.js');
  const now = new Date(2026, 11, 22, 12, 0, 0);
  const sessions = [
    { account: 'Ivan', game: 'Dota 2', duration: 60, startedAt: '2026-12-05 10:00:00' },
    { account: 'Ivan', game: 'CS2', duration: 120, startedAt: '2026-10-01 10:00:00' },
    { account: 'Anna', game: 'CS2', duration: 30, startedAt: '2026-12-06 10:00:00' },
    { account: 'Boris', game: 'CS2', duration: 30, startedAt: '2026-09-01 10:00:00' }
  ];
  const month = buildAccountRows(sessions, 'month', now);
  const ivanMonth = month.find(row => row.name === 'Ivan');
  const annaMonth = month.find(row => row.name === 'Anna');
  const borisMonth = month.find(row => row.name === 'Boris');
  assert.equal(ivanMonth.count, 1);
  assert.equal(ivanMonth.minutes, 60);
  assert.ok(Math.abs(ivanMonth.income - 3.15) < 1e-9);
  assert.ok(Math.abs(ivanMonth.share - 66.6666667) < 0.001);
  assert.equal(annaMonth.count, 1);
  assert.equal(borisMonth.count, 0);
  assert.equal(borisMonth.income, 0);

  const all = buildAccountRows(sessions, 'all', now);
  const ivanAll = all.find(row => row.name === 'Ivan');
  assert.equal(ivanAll.count, 2);
  assert.equal(ivanAll.minutes, 180);
  assert.ok(Math.abs(ivanAll.income - 9.45) < 1e-9);
  assert.equal(month[0].name, 'Ivan');
});
