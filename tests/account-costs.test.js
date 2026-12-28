import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import core from '../core.js';
import { buildAccountPayback } from '../selectors.js';
import { state, loadState, saveAccountCosts, replaceFromBackup } from '../store.js';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
  clear() { this.map.clear(); }
}
function freshStorage() { globalThis.localStorage = new MemoryStorage(); return globalThis.localStorage; }

test('account costs: validateAccountCosts нормализует ключи и значения', () => {
  const check = core.validateAccountCosts({
    'Demo Account': { accountCost: '3000', games: { 'Dota 2': '500', 'Stardew Valley': 250 } },
    Empty: { games: {} },
  });
  assert.equal(check.ok, true);
  assert.deepEqual(check.value['demo account'], { accountCost: 3000, games: { 'dota 2': 500, 'stardew valley': 250 } });
  assert.equal(Object.hasOwn(check.value, 'empty'), false);
  const bad = core.validateAccountCosts({ demo: { games: { 'Dota 2': -1 } } });
  assert.equal(bad.ok, false);
});

test('account costs: нулевая общая стоимость аккаунта разрешена и означает «без вложений»', () => {
  const check = core.validateAccountCosts({ Demo: { accountCost: 0, games: { 'Dota 2': 100 } } });
  assert.equal(check.ok, true);
  assert.equal(check.value.demo.accountCost, 0);
  const p = buildAccountPayback([{ key: 'dota 2', name: 'Dota 2', income: 100 }], { accountCost: 0, games: { 'dota 2': 100 } });
  assert.equal(p.costSource, 'account');
  assert.equal(p.cost, 0);
  assert.equal(p.earned, 100);
  assert.equal(p.percent, null);
  assert.equal(p.fully, true);
});

test('account costs: buildAccountPayback — общая стоимость аккаунта приоритетнее суммы по играм', () => {
  const games = [
    { key: 'dota 2', name: 'Dota 2', income: 100 },
    { key: 'cs2', name: 'CS2', income: 50 },
  ];
  const p = buildAccountPayback(games, { accountCost: 500, games: { 'dota 2': 200 } });
  assert.equal(p.costSource, 'account');
  assert.equal(p.cost, 500);
  assert.equal(p.earned, 150);
  assert.equal(p.percent, 30);
  assert.equal(p.covered, 1);
  assert.equal(p.total, 2);
  assert.equal(p.partial, false);
  assert.equal(p.games.find(game => game.key === 'dota 2').percent, 50);
  assert.equal(p.games.find(game => game.key === 'cs2').cost, null);
});

test('account costs: buildAccountPayback — сумма по играм и частичное покрытие', () => {
  const games = [
    { key: 'dota 2', name: 'Dota 2', income: 100 },
    { key: 'cs2', name: 'CS2', income: 50 },
  ];
  const one = buildAccountPayback(games, { games: { 'dota 2': 200 } });
  assert.equal(one.costSource, 'games');
  assert.equal(one.cost, 200);
  assert.equal(one.earned, 100);
  assert.equal(one.percent, 50);
  assert.equal(one.partial, true);
  assert.equal(one.covered, 1);
  assert.equal(one.total, 2);
  assert.equal(one.fully, false);

  const all = buildAccountPayback(games, { games: { 'dota 2': 200, cs2: 50 } });
  assert.equal(all.cost, 250);
  assert.equal(all.earned, 150);
  assert.equal(all.percent, 60);
  assert.equal(all.partial, false);
  assert.equal(all.fully, false);
});

test('account costs: buildAccountPayback — без стоимости возвращает пустой расчёт', () => {
  const p = buildAccountPayback([{ key: 'dota 2', name: 'Dota 2', income: 100 }], {});
  assert.equal(p.cost, null);
  assert.equal(p.percent, null);
  assert.equal(p.earned, 0);
  assert.equal(p.allEarned, 100);
});

test('account costs: старая резервная копия без accountCosts принимается, новая — сохраняет стоимости', () => {
  const old = { format: 'rg-analytics-backup', version: 1, sessions: [], finance: [], importLog: [], exportedAt: 'x' };
  const oldCheck = core.validateBackup(old);
  assert.equal(oldCheck.ok, true);
  assert.deepEqual(oldCheck.value.accountCosts, {});

  const next = { ...old, accountCosts: { demo: { accountCost: 1000, games: { 'dota 2': 500 } } } };
  const check = core.validateBackup(next);
  assert.equal(check.ok, true);
  assert.equal(check.value.accountCosts.demo.accountCost, 1000);
});

test('account costs: сохранение, загрузка и восстановление из резервной копии', () => {
  freshStorage();
  loadState();
  assert.equal(saveAccountCosts({ demo: { accountCost: 1000, games: { 'dota 2': 500 } } }), true);
  assert.ok(globalThis.localStorage.getItem('rg-analytics-account-costs'));
  loadState();
  assert.equal(state.accountCosts.demo.accountCost, 1000);
  assert.equal(state.accountCosts.demo.games['dota 2'], 500);

  replaceFromBackup({ sessions: [], finance: [], importLog: [], accountCosts: { demo: { accountCost: 2000, games: {} } } }, 'stamp');
  assert.equal(state.accountCosts.demo.accountCost, 2000);
  assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('rg-analytics-account-costs')).demo, { accountCost: 2000, games: {} });
});

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('account costs: Graphite uses the native investment form, not the retired dialog', () => {
  const accounts = fs.readFileSync(new URL('../views/graphite-accounts.js', import.meta.url), 'utf8');
  assert.match(accounts, /Общая стоимость аккаунта/);
  assert.match(accounts, /<form class="card gac-panel gac-form">/);
  assert.match(accounts, /aria-label="Стоимость, ₽"/);
  assert.match(accounts, /editOneAccountCost\(state\.accountCosts,account,target,raw\)/);
  assert.doesNotMatch(html, /id="accountCostDialog"/);
});

test('account costs: история игр и окупаемость не зависят от выбранного периода', async () => {
  const { buildAccountRows } = await import('../views/accounts.js');
  const now = new Date(2026, 11, 22, 12, 0, 0);
  const sessions = [
    { account: 'Ivan', game: 'Dota 2', duration: 600, startedAt: '2026-12-05 10:00:00' },
    { account: 'Ivan', game: 'Dota 2', duration: 600, startedAt: '2026-10-01 10:00:00' },
    { account: 'Ivan', game: 'CS2', duration: 600, startedAt: '2026-10-01 11:00:00' },
  ];
  const month = buildAccountRows(sessions, 'month', now, { ivan: { accountCost: 1000, games: { 'dota 2': 200 } } });
  const row = month.find(item => item.name === 'Ivan');
  assert.equal(row.allGames.length, 2);
  assert.equal(row.games.length, 1);
  assert.equal(row.payback.costSource, 'account');
  assert.equal(row.payback.cost, 1000);
  assert.equal(row.payback.earned, 105);
});
