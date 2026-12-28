import core from '../core.js?v=12';
import {state} from '../store.js?v=13';
import {buildAccountStats,buildAccountPayback,groupBy} from '../selectors.js?v=11';
import {renderGraphiteAccounts,resetGraphiteAccount,selectGraphiteAccount} from './graphite-accounts.js?v=9';
const {RUB_PER_MINUTE,accountKey,normalizeGame,gameKey,parseDateTime,getPeriodRange,isInPeriod,monthKey,buildMonthWindow}=core;

// Period-scoped account rows. Every all-time account stays in the list (with zeroes when idle),
// so account↔sessions links still find the account while the global period is narrow.
export function buildAccountRows(sessions, periodMode = '30d', now = new Date(), accountCosts = {}) {
  const period = getPeriodRange(periodMode, now);
  const periodRows = sessions.filter(row => isInPeriod(row.startedAt, period));
  const periodTotals = periodRows.reduce((sum, row) => sum + Number(row.duration || 0) * RUB_PER_MINUTE, 0);
  const periodStats = new Map(buildAccountStats(periodRows).map(([name, stats]) => [accountKey(name), stats]));
  const allByAccount=groupBy(sessions,row=>accountKey(row.account));
  const periodByAccount=groupBy(periodRows,row=>accountKey(row.account));
  const gameDisplay = new Map();
  for (const session of sessions) {
    const key = gameKey(session.game);
    if (key && !gameDisplay.has(key)) gameDisplay.set(key, normalizeGame(session.game));
  }
  const names = new Map(buildAccountStats(sessions).map(([name])=>[accountKey(name),name]));
  for (const key of Object.keys(accountCosts || {})) if (!names.has(key)) names.set(key,key);
  return [...names.values()].map(name => {
    const key = accountKey(name);
    const stats = periodStats.get(key) || { count: 0, minutes: 0, income: 0 };
    const rows = (periodByAccount.get(key)||[]).slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const allRows = allByAccount.get(key)||[];
    const last = allRows.slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    const gameMap = new Map();
    rows.forEach(row => {
      const gameMapKey = gameKey(row.game);
      const current = gameMap.get(gameMapKey) || {
        name: gameDisplay.get(gameMapKey) || normalizeGame(row.game) || 'Без названия', count: 0, minutes: 0, income: 0
      };
      current.count++;
      current.minutes += Number(row.duration || 0);
      current.income += Number(row.duration || 0) * RUB_PER_MINUTE;
      gameMap.set(gameMapKey, current);
    });
    const games = [...gameMap.values()].sort((a, b) => b.income - a.income);
    const allGameMap = new Map();
    allRows.forEach(row => {
      const gameMapKey = gameKey(row.game);
      const current = allGameMap.get(gameMapKey) || {
        key: gameMapKey, name: gameDisplay.get(gameMapKey) || normalizeGame(row.game) || 'Без названия', count: 0, minutes: 0, income: 0
      };
      current.count++;
      current.minutes += Number(row.duration || 0);
      current.income += Number(row.duration || 0) * RUB_PER_MINUTE;
      allGameMap.set(gameMapKey, current);
    });
    const allGames = [...allGameMap.values()].sort((a, b) => b.income - a.income || a.name.localeCompare(b.name, 'ru'));
    const costs = core.ownValue(accountCosts,key);
    const payback = buildAccountPayback(mergeStoredGameCosts(allGames, costs?.games), costs);
    const activeDays = new Set(rows.map(row => String(row.startedAt || '').slice(0, 10)).filter(Boolean)).size;
    const count = Number(stats.count) || 0, minutes = Number(stats.minutes) || 0, income = Number(stats.income) || 0;
    return {
      name, count, minutes, income, games, allGames, payback, rows, activeDays, lastAt: last?.startedAt || '',
      average: count ? minutes / count : 0,
      averageIncome: count ? income / count : 0,
      share: periodTotals ? income / periodTotals * 100 : 0,
    };
  }).sort((a, b) => b.income - a.income || b.minutes - a.minutes || a.name.localeCompare(b.name, 'ru'));
}

export function mergeStoredGameCosts(sessionGames, savedGames = {}) {
  const games = (sessionGames || []).slice();
  const known = new Set(games.map(game => game.key));
  Object.keys(savedGames || {}).forEach(gameId => {
    if (!known.has(gameId)) games.push({ key: gameId, name: gameId, income: 0, storedOnly: true });
  });
  return games;
}

export function mergeEditedGameCosts(editedGames, previousGames = {}) {
  return { ...previousGames, ...editedGames };
}

export function renderAccounts(now = new Date()) {
 const periodMode=document.getElementById('globalPeriod')?.value||'30d';
 const accountRows=buildAccountRows(state.sessions,periodMode,now,state.accountCosts);
 renderGraphiteAccounts(document.getElementById('accountsContent'),accountRows,periodMode,now,renderAccounts);
}
export function clearExpandedAccounts(){resetGraphiteAccount();}
export function expandAccount(name,section='summary'){
 const match=buildAccountStats(state.sessions).find(([account])=>accountKey(account)===accountKey(name));
 const key=accountKey(name);
 const target=match?.[0]??(Object.hasOwn(state.accountCosts,key)?key:null);
 if(!target)return null;
 selectGraphiteAccount(target,section);return target;
}
