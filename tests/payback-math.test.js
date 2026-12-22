import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTariff, paybackUnits, buildPurchaseView, localDateISO, steamRubValue } from '../prototypes/payback/payback-math.js';

const now = new Date(2026, 11, 22, 12, 0, 0);
const tariffs = {
  standardHourly: 7,
  ownerShare: 0.5,
  games: {
    premium: { rate: 11.2, billingUnit: 'hour', risk: false, validUntil: '2027-11-23' },
    expired: { rate: 21, billingUnit: 'hour', risk: false, validUntil: '2026-01-01' },
    day: { rate: 21.12, billingUnit: 'day', risk: true, validUntil: '2027-12-21' }
  }
};

test('purchase: стандартный тариф, коэффициент и половина владельца дают часы окупаемости', () => {
  const game = { id: 'standard', name: 'Standard' };
  const tariff = resolveTariff(game, tariffs, now);
  assert.equal(tariff.rate, 7);
  assert.equal(tariff.coefficient, 1);
  assert.equal(tariff.ownerShare, 0.5);
  assert.equal(paybackUnits(3000, tariff), 3000 / 3.5);
});

test('purchase: повышенный тариф даёт коэффициент X/7 и меньше часов до окупаемости', () => {
  const tariff = resolveTariff({ id: 'premium' }, tariffs, now);
  assert.equal(tariff.rate, 11.2);
  assert.ok(Math.abs(tariff.coefficient - 1.6) < 1e-9);
  assert.equal(tariff.isPremium, true);
  assert.ok(Math.abs(paybackUnits(3000, tariff) - 3000 / 5.6) < 1e-9);
});

test('purchase: истёкший временный тариф откатывается к стандарту', () => {
  const tariff = resolveTariff({ id: 'expired' }, tariffs, now);
  assert.equal(tariff.rate, 7);
  assert.equal(tariff.expired, true);
  assert.equal(tariff.isPremium, false);
});

test('purchase: посуточная игра считается в днях, без коэффициента минут', () => {
  const tariff = resolveTariff({ id: 'day' }, tariffs, now);
  assert.equal(tariff.billingUnit, 'day');
  assert.equal(tariff.coefficient, null);
  assert.equal(tariff.risk, true);
  assert.ok(Math.abs(paybackUnits(3000, tariff) - 3000 / 10.56) < 1e-9);
});

test('purchase: лучший вариант только среди почасовых игр, Steam-цены справочные', () => {
  const view = buildPurchaseView(
    [{ id: 'premium' }, { id: 'standard' }, { id: 'day' }],
    3000,
    tariffs,
    { games: { premium: { initial: 1000, final: 500, discount: 50 }, standard: { initial: 2000, final: 1500, discount: 25 } } },
    now
  );
  assert.equal(view.best.game.id, 'premium');
  assert.equal(view.steamKnown, 2);
  assert.equal(view.steamInitial, 3000);
  assert.equal(view.steamFinal, 2000);
  assert.equal(localDateISO(now), '2026-12-22');
});

test('purchase: KZ Steam-цены пересчитываются в рубли и не ломают Steam-итог', () => {
  const view = buildPurchaseView(
    [{ id: 'standard' }],
    3000,
    tariffs,
    { games: { standard: { initial: 700, final: 100, discount: 50, currency: 'KZT', region: 'kz', initialRub: 125.8, finalRub: 17.97 } } },
    now
  );
  assert.equal(steamRubValue(view.rows[0].steam, 'initial'), 125.8);
  assert.equal(view.steamFinal, 17.97);
  assert.equal(view.steamKz, 1);
});
