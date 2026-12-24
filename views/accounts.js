import core from '../core.js?v=8';
import { state, saveAccountCosts, withStorageLock } from '../store.js?v=6';
import { money, escapeHtml, emptyState, showToast } from '../ui.js';
import { emitDataChanged } from '../events.js';
import { renderAccountMonthlyChart } from '../charts.js?v=3';
import { buildAccountStats, buildAccountPayback } from '../selectors.js?v=7';

const {
  RUB_PER_MINUTE, accountKey, normalizeGame, gameKey, parseDateTime, formatDateTime,
  getPeriodRange, isInPeriod, monthKey, buildMonthWindow
} = core;

const expandedAccounts = new Set();

// Period-scoped account rows. Every all-time account stays in the list (with zeroes when idle),
// so account↔sessions links still find the account while the global period is narrow.
export function buildAccountRows(sessions, periodMode = '30d', now = new Date(), accountCosts = {}) {
  const period = getPeriodRange(periodMode, now);
  const periodRows = sessions.filter(row => isInPeriod(row.startedAt, period));
  const periodTotals = periodRows.reduce((sum, row) => sum + Number(row.duration || 0) * RUB_PER_MINUTE, 0);
  const periodStats = new Map(buildAccountStats(periodRows).map(([name, stats]) => [accountKey(name), stats]));
  const gameDisplay = new Map();
  for (const session of sessions) {
    const key = gameKey(session.game);
    if (key && !gameDisplay.has(key)) gameDisplay.set(key, normalizeGame(session.game));
  }
  return buildAccountStats(sessions).map(([name]) => {
    const key = accountKey(name);
    const stats = periodStats.get(key) || { count: 0, minutes: 0, income: 0 };
    const rows = periodRows.filter(row => accountKey(row.account) === key).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const allRows = sessions.filter(row => accountKey(row.account) === key);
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
    const payback = buildAccountPayback(allGames, accountCosts?.[key]);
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

function paybackPercent(value) {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';
}
function paybackWidth(value) {
  return Math.max(0, Math.min(100, Number(value) || 0)).toFixed(2);
}
function accountPaybackPreview(item) {
  const p = item.payback;
  const button = '<button class="link-button account-payback-preview-edit" type="button" data-account-costs="' + escapeHtml(item.name) + '" aria-haspopup="dialog" aria-controls="accountCostDialog">' + (p.cost === null ? 'Указать стоимость' : 'Изменить') + ' →</button>';
  if (p.cost === null) {
    return '<div class="account-payback-preview is-empty">' +
      '<div class="account-payback-preview-head"><span class="account-payback-preview-label">Окупаемость аккаунта</span><span class="sub">стоимость не указана</span></div>' +
      '<div class="account-payback-preview-foot"><span class="sub">Начислено за всё время: ' + money(p.allEarned) + '</span>' + button + '</div></div>';
  }
  const isFree = p.cost === 0;
  const state = p.partial ? '<span class="account-payback-preview-state">частично</span>' : (p.fully && !isFree ? '<span class="account-payback-preview-state is-paid">Окупился</span>' : '');
  const value = isFree ? 'Без вложений' : paybackPercent(p.percent);
  const track = isFree ? '' : '<div class="account-payback-track" role="progressbar" aria-label="Окупаемость аккаунта" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(Math.max(0, Math.min(100, p.percent))) + '" aria-valuetext="' + escapeHtml(paybackPercent(p.percent)) + '"><span style="width:' + paybackWidth(p.percent) + '%"></span></div>';
  const remaining = p.fully ? 'Сверх стоимости ' + money(p.earned - p.cost) : 'Осталось ' + money(p.remaining);
  return '<div class="account-payback-preview' + (p.partial ? ' is-partial' : '') + (isFree ? ' is-free' : '') + '">' +
    '<div class="account-payback-preview-head"><span class="account-payback-preview-label">Окупаемость аккаунта <span class="account-payback-period">· за всё время</span></span><span class="account-payback-preview-value">' + value + ' ' + state + '</span></div>' +
    track +
    '<div class="account-payback-preview-meta">Вложено ' + money(p.cost) + ' · вернулось ' + money(p.earned) + ' · ' + remaining + '</div>' +
    '<div class="account-payback-preview-foot">' + button + '</div></div>';
}
function accountPaybackDetailHtml(item) {
  const p = item.payback;
  if (p.cost === null) return '';
  let sourceNote;
  if (p.costSource === 'account') sourceNote = p.cost === 0 ? 'Общая стоимость аккаунта: 0 ₽ — вложений нет. Начисления учтены по всем сессиям аккаунта за всё время.' : 'Общая стоимость аккаунта: ' + money(p.cost) + '. Начисления учтены по всем сессиям аккаунта за всё время.';
  else if (p.partial) sourceNote = 'Стоимость — сумма по заполненным играм: учтено ' + p.covered + ' из ' + p.total + '. Расчёт неполный: начисления также только по этим играм.';
  else sourceNote = 'Стоимость — сумма по играм. Начисления учтены за всё время.';
  const gamesHtml = p.games.map(game => {
    const filled = game.cost !== null;
    return '<div class="account-payback-game' + (filled ? '' : ' is-empty') + (filled && game.income >= game.cost ? ' is-paid' : '') + '">' +
      '<div class="account-payback-game-head"><span class="account-payback-game-name">' + escapeHtml(game.name) + '</span><strong>' + (filled ? paybackPercent(game.percent) : '—') + '</strong></div>' +
      '<div class="account-payback-game-meta">' + (filled ? 'Вложено ' + money(game.cost) + ' · начислено ' + money(game.income) : 'Стоимость не указана · начислено ' + money(game.income)) + '</div>' +
      (filled ? '<div class="account-payback-bar"><span style="width:' + paybackWidth(game.percent) + '%"></span></div>' : '') +
      '</div>';
  }).join('');
  return '<div class="account-detail-section account-payback-detail">' +
    '<div class="account-detail-section-head"><strong>Окупаемость по играм</strong><span class="sub">за всё время</span></div>' +
    '<p class="account-payback-source' + (p.partial ? ' is-partial' : '') + '">' + escapeHtml(sourceNote) + '</p>' +
    '<div class="account-payback-games">' + gamesHtml + '</div></div>';
}

function accountGamesForCosts(accountName) {
  const key = accountKey(accountName);
  const map = new Map();
  state.sessions.forEach(row => {
    if (accountKey(row.account) !== key) return;
    const gameId = gameKey(row.game);
    if (!gameId) return;
    const current = map.get(gameId) || { key: gameId, name: normalizeGame(row.game), income: 0 };
    current.income += Number(row.duration || 0) * RUB_PER_MINUTE;
    map.set(gameId, current);
  });
  return [...map.values()].sort((a, b) => b.income - a.income || a.name.localeCompare(b.name, 'ru'));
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
  const games = { ...(editedGames || {}) };
  Object.entries(previousGames || {}).forEach(([gameId, cost]) => {
    if (!Object.hasOwn(games, gameId)) games[gameId] = cost;
  });
  return games;
}

let accountCostsAccountKey = '';
let accountCostsDialogReady = false;

function parseAccountCostRaw(raw, allowZero = false) {
  const value = String(raw ?? '').replace(/\u00a0/g, ' ').trim();
  if (!value) return null;
  const normalized = value.replace(/\s/g, '').replace(/₽/g, '').replace(/руб(?:\.|лей|ля)?$/i, '').replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return NaN;
  const number = Number(normalized);
  return Number.isFinite(number) && (allowZero ? number >= 0 : number > 0) ? Math.round(number * 100) / 100 : NaN;
}
function accountCostInputValue(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? String(number).replace('.', ',') : '';
}
function updateAccountCostSummary() {
  const total = parseAccountCostRaw(document.getElementById('accountCostTotal').value, true);
  const inputs = [...document.querySelectorAll('#accountCostGames [data-account-cost-game]')];
  let sum = 0, filled = 0, invalid = 0;
  inputs.forEach(input => {
    const cost = parseAccountCostRaw(input.value);
    if (Number.isNaN(cost)) invalid++;
    else if (cost !== null) { sum += cost; filled++; }
  });
  let text = 'Сумма по играм: ' + money(sum) + ' · заполнено ' + filled + ' из ' + inputs.length;
  if (Number.isNaN(total)) text += ' · общая стоимость — проверьте число';
  else if (total !== null) text += ' · для аккаунта используется общая стоимость ' + money(total);
  else if (filled === inputs.length && filled > 0) text += ' · это и будет стоимостью аккаунта';
  if (invalid) text += ' · в заполненных полях есть ошибки';
  document.getElementById('accountCostSummary').textContent = text;
}
function bindAccountCostDialog() {
  if (accountCostsDialogReady || typeof document === 'undefined') return;
  const dialog = document.getElementById('accountCostDialog');
  if (!dialog) return;
  accountCostsDialogReady = true;
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  document.getElementById('accountCostClose').addEventListener('click', () => dialog.close());
  document.getElementById('accountCostCancel').addEventListener('click', () => dialog.close());
  document.getElementById('accountCostSave').addEventListener('click', saveAccountCostDialog);
  document.getElementById('accountCostClear').addEventListener('click', () => {
    document.getElementById('accountCostTotal').value = '';
    document.querySelectorAll('#accountCostGames [data-account-cost-game]').forEach(input => { input.value = ''; });
    document.getElementById('accountCostError').hidden = true;
    updateAccountCostSummary();
  });
  dialog.addEventListener('input', () => {
    document.getElementById('accountCostError').hidden = true;
    updateAccountCostSummary();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); saveAccountCostDialog(); }
  });
}
function openAccountCostDialog(accountName) {
  bindAccountCostDialog();
  const dialog = document.getElementById('accountCostDialog');
  if (!dialog) return;
  const key = accountKey(accountName);
  const canonical = state.sessions.find(row => accountKey(row.account) === key)?.account || accountName;
  const data = state.accountCosts?.[key] || {};
  const games = mergeStoredGameCosts(accountGamesForCosts(canonical), data.games);
  if (!games.length) return;
  accountCostsAccountKey = key;
  document.getElementById('accountCostSubtitle').textContent = 'Аккаунт: ' + canonical;
  document.getElementById('accountCostTotal').value = data.accountCost === null || data.accountCost === undefined ? '' : accountCostInputValue(data.accountCost);
  document.getElementById('accountCostGamesMeta').textContent = 'Игры и сохранённые стоимости: ' + games.length + '.';
  document.getElementById('accountCostGames').innerHTML = games.map((game, index) => {
    const id = 'accountCostGame' + index;
    const value = data.games?.[game.key];
    return '<div class="account-cost-game">' +
      '<label class="account-cost-game-label" for="' + id + '">' + escapeHtml(game.name) + '<small>' + (game.storedOnly ? 'сохранённая стоимость · сессий сейчас нет' : 'начислено за всё время: ' + money(game.income)) + '</small></label>' +
      '<span class="account-cost-money"><input class="account-cost-input" id="' + id + '" type="text" inputmode="decimal" autocomplete="off" placeholder="не указана" data-account-cost-game="' + escapeHtml(game.key) + '" data-account-cost-name="' + escapeHtml(game.name) + '" aria-label="Стоимость игры ' + escapeHtml(game.name) + ', рублей" value="' + escapeHtml(accountCostInputValue(value)) + '"><span class="account-cost-currency" aria-hidden="true">₽</span></span>' +
      '</div>';
  }).join('');
  document.getElementById('accountCostError').hidden = true;
  document.getElementById('accountCostError').textContent = '';
  updateAccountCostSummary();
  if (!dialog.open) dialog.showModal();
  document.getElementById('accountCostTotal').focus();
}
async function saveAccountCostDialog() {
  if (!accountCostsAccountKey) return;
  const errors = [];
  const total = parseAccountCostRaw(document.getElementById('accountCostTotal').value, true);
  if (Number.isNaN(total)) errors.push('Общая стоимость аккаунта: введите число 0 или больше либо оставьте поле пустым.');
  const games = {};
  document.querySelectorAll('#accountCostGames [data-account-cost-game]').forEach(input => {
    const cost = parseAccountCostRaw(input.value);
    if (Number.isNaN(cost)) errors.push('Стоимость игры «' + (input.dataset.accountCostName || '') + '»: введите число больше нуля или оставьте поле пустым.');
    else if (cost !== null) games[input.dataset.accountCostGame] = cost;
  });
  const errorNode = document.getElementById('accountCostError');
  if (errors.length) { errorNode.textContent = errors.slice(0, 3).join(' '); errorNode.hidden = false; return; }
  const previous = state.accountCosts?.[accountCostsAccountKey]?.games || {};
  const mergedGames = mergeEditedGameCosts(games, previous);
  const next = { ...(state.accountCosts || {}) };
  if (total === null && !Object.keys(mergedGames).length) delete next[accountCostsAccountKey];
  else next[accountCostsAccountKey] = { accountCost: total, games: mergedGames };
  const saved = await withStorageLock(() => saveAccountCosts(next));
  if (!saved) { errorNode.textContent = 'Не удалось сохранить стоимость. Попробуйте ещё раз.'; errorNode.hidden = false; return; }
  document.getElementById('accountCostDialog').close();
  showToast(total === null && !Object.keys(games).length ? 'Стоимость игр очищена' : 'Стоимость игр сохранена', undefined, undefined, 'success');
  emitDataChanged();
}

export function renderAccounts(now = new Date()) {
  const periodMode = document.getElementById('globalPeriod')?.value || '30d';
  const accountRows = buildAccountRows(state.sessions, periodMode, now, state.accountCosts);
  const holder = document.getElementById('accountsContent');
  if (!accountRows.length) {
    holder.innerHTML = '<div class="card empty">' + emptyState('Пока нет аккаунтов', 'Импортируйте сессии на вкладке «Сессии» — они появятся здесь автоматически.') + '</div>';
    return;
  }

  const periodCap = periodMode === 'all' ? 'За всё время' : 'За выбранный период';
  const detailPeriodLabel = periodMode === 'all' ? 'за всё время' : 'за выбранный период';
  const trendHint = periodMode === 'all' ? 'Последние 12 месяцев с данными · начислено' : 'По месяцам за выбранный период · начислено';

  holder.innerHTML = '<div class="account-list">' + accountRows.map((item, accountIndex) => {
    const expanded = expandedAccounts.has(item.name);
    const gameRows = item.games.slice(0, 8).map(game =>
      '<div class="account-game-row"><span>' + escapeHtml(game.name) + '</span><strong>' +
      game.count.toLocaleString('ru-RU') + ' сесс. · ' + game.minutes.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' мин. · ' + money(game.income) + '</strong></div>'
    ).join('');
    const monthTotals = new Map();
    item.rows.forEach(row => {
      const date = parseDateTime(row.startedAt);
      if (date) {
        const key = monthKey(date);
        monthTotals.set(key, (monthTotals.get(key) || 0) + Number(row.duration || 0) * RUB_PER_MINUTE);
      }
    });
    const monthKeys = [...monthTotals.keys()].sort();
    const monthlyTrend = buildMonthWindow(monthKeys).map(key => {
      const [year, month] = key.split('-').map(Number);
      const date = new Date(year, month - 1, 1);
      return { label: date.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' }), value: monthTotals.get(key) || 0 };
    });
    const monthlyChart = monthlyTrend.length
      ? renderAccountMonthlyChart(monthlyTrend, 'accountTrend' + accountIndex)
      : '<div class="empty trend-empty">' + emptyState('Нет данных за выбранный период', 'Измените период или импортируйте сессии.') + '</div>';
    const sessionsHtml = item.rows.length
      ? '<div class="tablewrap desktop-account-history" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Игра</th><th>Мин.</th><th>Начислено</th></tr></thead><tbody>' +
        item.rows.slice(0, 20).map(row => '<tr><td>' + escapeHtml(formatDateTime(row.startedAt)) + '</td><td>' + escapeHtml(row.game) + '</td><td>' +
          Number(row.duration).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '</td><td>' + money(Number(row.duration) * RUB_PER_MINUTE) + '</td></tr>').join('') +
        '</tbody></table></div><div class="mobile-account-history">' +
        item.rows.slice(0, 20).map(row => '<article class="mobile-record-card"><div class="mobile-record-date">' + escapeHtml(formatDateTime(row.startedAt)) +
          '</div><div class="mobile-record-field"><span>Игра</span><strong>' + escapeHtml(row.game) + '</strong></div><div class="mobile-record-stats"><span><small>Минуты</small><strong>' +
          Number(row.duration).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '</strong></span><span><small>Начислено</small><strong>' +
          money(Number(row.duration) * RUB_PER_MINUTE) + '</strong></span></div></article>').join('') + '</div>' +
          (item.rows.length > 20 ? '<div class="sub">Показаны последние 20 из ' + item.rows.length + ' записей.</div>' : '')
      : '<p class="sub">Нет сессий ' + detailPeriodLabel + '.</p>';

    const activeDays = new Set(item.rows.map(row => String(row.startedAt || '').slice(0, 10)).filter(Boolean)).size;
    const detail = expanded ? '<section class="account-detail"><div class="account-detail-head"><strong>Детали аккаунта</strong><span class="sub">' + periodCap + '</span></div>' +
      '<div class="account-detail-metrics"><div><small>Дней с сессиями</small><strong>' + activeDays.toLocaleString('ru-RU') + '</strong></div><div><small>Среднее за сессию</small><strong>' + money(item.averageIncome) + '</strong></div><div><small>Средняя продолжительность</small><strong>' +
      item.average.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' мин.</strong></div><div><small>Уникальных игр</small><strong>' +
      item.games.length.toLocaleString('ru-RU') + '</strong></div></div>' + accountPaybackDetailHtml(item) + '<div class="account-detail-section"><strong>Динамика начислений по месяцам</strong><div class="sub">' +
      trendHint + '</div>' + monthlyChart + '</div><div class="account-detail-section"><strong>Статистика игр ' + detailPeriodLabel + '</strong>' +
      (gameRows || '<p class="sub">Нет данных об играх.</p>') + '</div><div class="account-detail-section"><div class="account-detail-section-head"><strong>Последние сессии</strong>' +
      '<button class="link-button" type="button" data-account-sessions="' + escapeHtml(item.name) + '" aria-label="Все сессии аккаунта ' + escapeHtml(item.name) + '">Все сессии аккаунта →</button></div>' +
      sessionsHtml + '</div></section>' : '';

    const toggle = '<button class="account-card-v2-toggle" type="button" data-account-toggle="' + escapeHtml(item.name) + '" aria-expanded="' + String(expanded) + '" aria-label="' + (expanded ? 'Свернуть' : 'Подробнее') + ' об аккаунте ' + escapeHtml(item.name) + '">' + (expanded ? 'Свернуть' : 'Подробнее') + ' <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg></button>';
    return '<article class="account-row premium-account-card account-card-v2' + (expanded ? ' expanded' : '') + '" data-account-card="' + escapeHtml(item.name) + '">' +
      '<div class="premium-account-head"><div class="account-identity"><h2>' + escapeHtml(item.name) + '</h2><span class="sub">Последняя сессия · ' +
      (item.lastAt ? escapeHtml(formatDateTime(item.lastAt)) : 'нет данных') + '</span></div>' + toggle + '</div>' +
      '<div class="premium-account-primary account-card-v2-metrics"><div class="premium-account-stat premium-income"><small>Начислено</small><strong>' + money(item.income) + '</strong></div>' +
      '<div class="premium-account-stat"><small>Сессии</small><strong>' + item.count.toLocaleString('ru-RU') + '</strong></div>' +
      '<div class="premium-account-stat"><small>Минуты</small><strong>' + item.minutes.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '</strong></div>' +
      '<div class="premium-account-stat"><small>Доля начислений</small><strong>' + item.share.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%</strong></div></div>' +
      accountPaybackPreview(item) + detail + '</article>';
  }).join('') + '</div>';

  holder.querySelectorAll('[data-account-toggle]').forEach(button => button.addEventListener('click', () => {
    const name = button.getAttribute('data-account-toggle');
    if (expandedAccounts.has(name)) expandedAccounts.delete(name); else expandedAccounts.add(name);
    renderAccounts();
  }));
  holder.querySelectorAll('[data-account-costs]').forEach(button => button.addEventListener('click', () => openAccountCostDialog(button.getAttribute('data-account-costs'))));
}

export function clearExpandedAccounts() { expandedAccounts.clear(); }

export function expandAccount(name) {
  const match = buildAccountStats(state.sessions).find(([account]) => accountKey(account) === accountKey(name));
  if (!match) return null;
  expandedAccounts.clear(); expandedAccounts.add(match[0]); return match[0];
}
