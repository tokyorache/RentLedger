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
