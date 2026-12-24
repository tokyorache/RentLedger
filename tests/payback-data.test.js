import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const market = JSON.parse(fs.readFileSync(new URL('../prototypes/market/data/market.json', import.meta.url), 'utf8'));
const steam = JSON.parse(fs.readFileSync(new URL('../prototypes/market/data/steam-prices.json', import.meta.url), 'utf8'));
const numericSteamIds = market.games.filter(game => game.platform === 'steam' && /^\d+$/.test(game.id)).map(game => game.id);

test('payback data: проверенный Steam ID имеет цену или код причины', () => {
  const validReasons = new Set(['no_price', 'unavailable']);
  for (const id of numericSteamIds) {
    const priced = Object.hasOwn(steam.games, id);
    const reason = steam.unpriced?.[id];
    assert.ok(priced !== validReasons.has(reason), `Steam ID ${id}: expected exactly price or reason`);
  }
  assert.equal(steam.checked, numericSteamIds.length);
  assert.equal(steam.priced, Object.keys(steam.games).length);
  assert.equal(steam.priced + Object.keys(steam.unpriced || {}).length, steam.checked);
});

const tariffs = JSON.parse(fs.readFileSync(new URL('../prototypes/market/data/tariffs.json', import.meta.url), 'utf8'));

test('RL-10: версии и базовые схемы всех справочников известны', () => {
  assert.equal(market.version, 1);
  assert.equal(tariffs.version, 1);
  assert.equal(steam.version, 3);
  assert.equal(market.source, 'https://rentalgames.ru/index.php?f=rentalgames');
  assert.equal(tariffs.source, 'https://rentalgames.ru/index.php?f=price');
  assert.ok(Array.isArray(market.games) && Array.isArray(market.days) && Array.isArray(market.avgDurations));
  assert.ok(Array.isArray(tariffs.games) || typeof tariffs.games === 'object');
  assert.ok(steam.games && typeof steam.games === 'object' && steam.unpriced && typeof steam.unpriced === 'object');
});

test('RL-10: каталог рынка — уникальные ID, полные и согласованные снимки по датам', () => {
  const ids = market.games.map(game => game.id);
  assert.equal(new Set(ids).size, ids.length, 'ID каталога не должны повторяться');
  assert.ok(market.games.every(game => typeof game.name === 'string' && game.name.trim() && typeof game.platform === 'string' && game.platform));
  assert.ok(market.days.length >= 2);
  assert.equal(market.avgDurations.length, market.games.length, 'avgDurations должен совпадать с каталогом по длине');
  const dates = market.days.map(day => day.date);
  assert.equal(new Set(dates).size, dates.length, 'даты наблюдений должны быть уникальны');
  assert.deepEqual(dates, [...dates].sort(), 'даты наблюдений должны идти по возрастанию');
  for (const day of market.days) {
    assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(day.counts.length, market.games.length, `${day.date}: counts должен совпадать с каталогом по длине`);
    assert.ok(day.counts.every(value => value === null || (Number.isInteger(value) && value >= 0)), `${day.date}: counts содержит некорректное значение`);
  }
  assert.ok(market.avgDurations.every(value => value === null || (Number.isFinite(value) && value >= 0)));
  const latest = market.days.at(-1), previous = market.days.at(-2);
  const filled = day => day.counts.filter(value => value !== null).length;
  assert.ok(filled(latest) >= market.games.length * 0.95, 'последний снимок потерял больше 5% наблюдений');
  assert.ok(filled(previous) >= market.games.length * 0.95, 'предыдущий снимок потерял больше 5% наблюдений');
  const latestDate = new Date(market.updatedAt);
  assert.ok(Number.isFinite(latestDate.getTime()), 'updatedAt должен быть датой');
  assert.equal(market.updatedAt.slice(0, 10), latest.date, 'updatedAt и последняя дата наблюдений должны совпадать');
  const ageDays = Math.abs(latestDate.getTime() - new Date(steam.fetchedAt).getTime()) / 86400000;
  assert.ok(ageDays <= 2, 'даты обновления рынка и Steam разошлись больше чем на двое суток');
});

test('RL-10: тарифы согласованы с каталогом, а неполные/неизвестные строки не прячутся', () => {
  assert.equal(tariffs.matched, Object.keys(tariffs.games).length);
  assert.ok(Array.isArray(tariffs.unmatched) && tariffs.unmatched.length === tariffs.unmatchedCount);
  assert.equal(tariffs.matched + tariffs.unmatchedCount, Object.keys(tariffs.games).length + tariffs.unmatchedCount);
  for (const id of Object.keys(tariffs.games)) assert.ok(market.games.some(game => game.id === id), `тариф ${id} отсутствует в каталоге`);
  for (const value of Object.values(tariffs.games)) {
    assert.ok(Number.isFinite(value.rate) && value.rate > 0);
    assert.ok(['hour', 'day'].includes(value.billingUnit));
    if (value.billingUnit === 'hour') assert.ok(Number.isFinite(value.coefficient) && value.coefficient > 0);
    else assert.ok(value.coefficient === null || value.coefficient === undefined || (Number.isFinite(value.coefficient) && value.coefficient >= 0));
    assert.ok(typeof value.name === 'string' && value.name.trim());
    assert.ok(!value.validUntil || /^\d{4}-\d{2}-\d{2}$/.test(value.validUntil));
  }
  const stamp = new Date(tariffs.fetchedAt);
  assert.ok(Number.isFinite(stamp.getTime()));
  assert.ok(Math.abs(stamp.getTime() - new Date(market.updatedAt).getTime()) <= 2 * 86400000);
});

test('RL-10: Steam-цены полны, валюты и KZT-пересчёт согласованы', () => {
  for (const [id, value] of Object.entries(steam.games)) {
    assert.ok(market.games.some(game => game.id === id), `Steam ID ${id} отсутствует в каталоге`);
    assert.ok(['RUB', 'KZT'].includes(value.currency), `ID ${id}: неизвестная валюта ${value.currency}`);
    assert.ok(Number.isFinite(value.initial) && value.initial > 0 && Number.isFinite(value.final) && value.final > 0, `ID ${id}: цены должны быть положительными`);
    assert.ok(Number.isInteger(value.discount) && value.discount >= 0 && value.discount <= 100);
    assert.ok(typeof value.region === 'string' && value.region);
    if (value.currency === 'KZT') {
      const rate = steam.exchange.rate;
      assert.ok(Number.isFinite(rate) && rate > 0);
      assert.ok(Number.isFinite(value.finalRub), `ID ${id}: отсутствует finalRub`);
      assert.ok(Number.isFinite(value.initialRub), `ID ${id}: отсутствует initialRub`);
      assert.ok(Math.abs(value.finalRub - Math.round(value.final * rate * 100) / 100) < 0.011, `ID ${id}: finalRub не соответствует курсу`);
      assert.ok(Math.abs(value.initialRub - Math.round(value.initial * rate * 100) / 100) < 0.011, `ID ${id}: initialRub не соответствует курсу`);
    }
  }
  for (const [id, reason] of Object.entries(steam.unpriced)) {
    assert.ok(!Object.hasOwn(steam.games, id), `ID ${id}: одновременно цена и причина отсутствия`);
    assert.ok(['no_price', 'unavailable'].includes(reason), `ID ${id}: неизвестная причина ${reason}`);
  }
  assert.ok(Number.isFinite(steam.exchange.rate) && steam.exchange.rate > 0);
  assert.ok(steam.exchange.nominal > 0 && steam.exchange.value > 0);
  assert.ok(Math.abs(steam.exchange.rate - steam.exchange.value / steam.exchange.nominal) < 1e-9);
});
