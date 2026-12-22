// Производные данные и агрегации. Никакого DOM и записи состояния.
import core from './core.js?v=4';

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


/**
 * Optional actual payback for one account, based on all-time sessions.
 * accountCost wins for account-level payback; otherwise the sum of entered game costs is used.
 */
export function buildAccountPayback(allGames, costData = {}) {
  const games = (allGames || []).map(game => {
    const key = game.key || gameKey(game.name);
    const costNumber = Number(costData?.games?.[key]);
    const cost = Number.isFinite(costNumber) && costNumber > 0 ? costNumber : null;
    const income = Number(game.income) || 0;
    return {
      ...game, key, cost, income,
      percent: cost === null ? null : income / cost * 100,
      remaining: cost === null ? null : Math.max(cost - income, 0)
    };
  });
  const gameCostTotal = games.reduce((sum, game) => sum + (game.cost ?? 0), 0);
  const covered = games.filter(game => game.cost !== null).length;
  const rawAccountCost = costData?.accountCost;
  const accountCostNumber = rawAccountCost === null || rawAccountCost === undefined || rawAccountCost === '' ? NaN : Number(rawAccountCost);
  const accountCost = Number.isFinite(accountCostNumber) && accountCostNumber >= 0 ? accountCostNumber : null;
  const costSource = accountCost !== null ? 'account' : (gameCostTotal > 0 ? 'games' : null);
  const counted = costSource === 'account' ? games : games.filter(game => game.cost !== null);
  const earned = counted.reduce((sum, game) => sum + game.income, 0);
  const allEarned = games.reduce((sum, game) => sum + game.income, 0);
  const cost = costSource === 'account' ? accountCost : (costSource === 'games' ? gameCostTotal : null);
  const percent = cost === null || cost === 0 ? null : earned / cost * 100;
  return {
    games, accountCost, gameCostTotal, cost, costSource, earned, allEarned, percent,
    remaining: cost === null ? null : Math.max(cost - earned, 0),
    covered, total: games.length,
    partial: costSource === 'games' && covered < games.length,
    fully: cost !== null && earned >= cost
  };
}
