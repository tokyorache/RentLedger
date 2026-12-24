// Производные данные и агрегации. Никакого DOM и записи состояния.
import core from './core.js?v=7';

const { RUB_PER_MINUTE, accountKey, gameKey, normalizeAccount, financeKey, parseDateTime, accountTopupUsd } = core;
const TRANSFER_FEE = 0.10;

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


/** USD paid out to a Steam balance. Both wording variants are withdrawals, not top-ups. */
export function steamWithdrawalUsd(row) {
  const description = String(row?.description || '');
  const fromDescription = accountTopupUsd(description);
  if (fromDescription) return fromDescription;
  if (!/пополнение\s+(?:баланса\s+)?steam/i.test(description)) return null;
  const amounts = [...description.matchAll(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$)/g)]
    .map(match => Number(String(match[1] || match[2]).replace(',', '.'))).filter(Number.isFinite);
  if (amounts.length) return amounts.reduce((sum, amount) => sum + amount, 0);
  if (/\$|usd/i.test(String(row?.amountRaw || ''))) {
    const amount = Number(row?.amount);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  return null;
}

function amountCurrency(raw) {
  const text = String(raw ?? '').replace(/\s/g, '').toLowerCase();
  if (!text || text === '-') return null;
  if (text.includes('$') || text.includes('usd') || text.includes('долл')) return 'USD';
  if (text.includes('₽') || text.includes('руб') || text.includes('rub')) return 'RUB';
  return '';
}

/**
 * One row is one financial operation. A Steam phrase takes precedence over the
 * generic payout wording; a card payout with a dollar amount is ambiguous and
 * must not silently become 10 ₽.
 */
export function classifyFinanceOperation(row) {
  const amount = Number(row?.amount);
  const usd = steamWithdrawalUsd(row);
  if (usd !== null && usd > 0) return { kind: 'steam', amount: usd };
  const description = String(row?.description || '').replace(/\s+/g, ' ').trim();
  if (/^заявка\s+обработана\.?$/i.test(description) && Number.isFinite(amount) && amount > 0) {
    if (amountCurrency(row?.amountRaw) === 'USD') return { kind: 'ambiguous', amount: null };
    return { kind: 'card', amount };
  }
  if (/заявка\s+обработана/i.test(description) || /пополнение\s+(?:аккаунта|(?:баланса\s+)?steam)/i.test(description)) {
    return { kind: 'ambiguous', amount: null };
  }
  return { kind: 'other', amount: null };
}

/**
 * All-time finance totals for the Finance page. It is independent from any period filter.
 * Balance is the last known "balance after" on the main account, in minutes; its ruble
 * equivalent includes the 10% transfer fee refund that happens at card withdrawal.
 */
export function buildFinanceSummary(sessions = [], finance = []) {
  const sessionRows = Array.isArray(sessions) ? sessions : [];
  const financeRows = Array.isArray(finance) ? finance : [];
  const time = value => {
    const date = parseDateTime(value);
    return date ? date.getTime() : null;
  };
  const latest = rows => rows.map((row, index) => ({ row, index, at: time(row.timestamp) }))
    .sort((a, b) => (a.at === null ? -Infinity : a.at) - (b.at === null ? -Infinity : b.at) || a.index - b.index)
    .slice(-1)[0]?.row || null;

  const earnedMinutes = sessionRows.reduce((sum, row) => {
    const minutes = Number(row?.duration);
    return sum + (Number.isFinite(minutes) && minutes > 0 ? minutes : 0);
  }, 0);
  const operations = financeRows.map(row => ({ row, operation: classifyFinanceOperation(row) }));
  const withdrawalRows = operations.filter(item => item.operation.kind === 'card');
  const withdrawnRub = withdrawalRows.reduce((sum, item) => sum + item.operation.amount, 0);
  const steamRows = operations.filter(item => item.operation.kind === 'steam');
  const withdrawnSteamUsd = steamRows.reduce((sum, item) => sum + item.operation.amount, 0);
  const ambiguousCount = operations.filter(item => item.operation.kind === 'ambiguous').length;
  const allWithdrawals = withdrawalRows.concat(steamRows).map(item => item.row);
  const lastWithdrawal = latest(allWithdrawals);
  const balanceRows = financeRows.filter(row => row?.balanceAfter !== null && row?.balanceAfter !== undefined && Number.isFinite(Number(row.balanceAfter)));
  const lastBalance = latest(balanceRows);
  const balanceMinutes = lastBalance ? Number(lastBalance.balanceAfter) : null;

  return {
    earnedMinutes,
    earnedRub: earnedMinutes * RUB_PER_MINUTE,
    sessionCount: sessionRows.length,
    withdrawnRub,
    withdrawnCount: allWithdrawals.length,
    withdrawnCardCount: withdrawalRows.length,
    withdrawnSteamUsd,
    withdrawnSteamCount: steamRows.length,
    ambiguousCount,
    lastWithdrawalAt: lastWithdrawal?.timestamp || null,
    balanceMinutes,
    balanceRub: balanceMinutes === null ? null : balanceMinutes * RUB_PER_MINUTE / (1 - TRANSFER_FEE),
    balanceAt: lastBalance?.timestamp || null,
    operationsCount: financeRows.length,
  };
}
