// Производные данные и агрегации. Никакого DOM и записи состояния.
import core from './core.js';

const { RUB_PER_MINUTE, accountKey, gameKey, normalizeAccount, financeKey } = core;

export function groupBy(list, keyFn) {
  const map = new Map();
  list.forEach(item => { const key = keyFn(item); if (!map.has(key)) map.set(key, []); map.get(key).push(item); });
  return map;
}

export function displayMap(list, keyFn, displayFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (key && !map.has(key)) map.set(key, displayFn(item));
  }
  return map;
}

export function buildAccountStats(sessions) {
  const accounts = groupBy(sessions, x => accountKey(x.account));
  const accountDisplay = displayMap(sessions, x => accountKey(x.account), x => normalizeAccount(x.account));
  return [...accounts].map(([key, rows]) => {
    const minutes = rows.reduce((s, x) => s + Number(x.duration || 0), 0);
    const games = new Set(rows.map(x => gameKey(x.game))).size;
    return [accountDisplay.get(key) || normalizeAccount(rows[0]?.account || key), {
      count: rows.length, minutes, income: minutes * RUB_PER_MINUTE, games
    }];
  }).sort((a, b) => b[1].minutes - a[1].minutes);
}

export function countFinanceDuplicates(finance) {
  const counts = groupBy(finance, financeKey);
  return [...counts.values()].reduce((n, rows) => n + Math.max(0, rows.length - 1), 0);
}

