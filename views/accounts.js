import core from '../core.js?v=5';
import { state, saveAccountCosts } from '../store.js?v=3';
import { money, escapeHtml, emptyState, showToast } from '../ui.js';
import { emitDataChanged } from '../events.js';
import { trackEvent } from '../analytics.js';
import { renderAccountMonthlyChart } from '../charts.js';
import { buildAccountStats, buildAccountPayback } from '../selectors.js?v=3';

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
    const count = Number(stats.count) || 0, minutes = Number(stats.minutes) || 0, income = Number(stats.income) || 0;
    return {
      name, count, minutes, income, games, allGames, payback, rows, lastAt: last?.startedAt || '',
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
function paybackChip(item) {
  const p = item.payback;
  if (p.cost === null) return '';
  const text = p.cost === 0 ? 'Без вложений' : (p.fully ? 'Окупился' : 'Окупаемость ' + paybackPercent(p.percent) + (p.partial ? ' · частично' : ''));
  return '<span class="account-payback-chip' + (p.fully ? ' is-paid' : '') + (p.partial ? ' is-partial' : '') + '">' + text + '</span>';
}
function accountPaybackHtml(item) {
  const p = item.payback;
  const button = '<button class="button button-quiet account-payback-edit" type="button" data-account-costs="' + escapeHtml(item.name) + '" aria-haspopup="dialog" aria-controls="accountCostDialog">' + (p.cost === null ? 'Указать стоимость' : 'Изменить') + '</button>';
  const head = '<div class="account-detail-section-head"><strong>Окупаемость аккаунта <span class="account-payback-period">· за всё время</span></strong>' + button + '</div>';
  if (p.cost === null) {
    return '<div class="account-detail-section account-payback-section">' + head +
      '<div class="account-payback-empty"><p class="sub">Необязательно: укажите стоимость игр, чтобы видеть, сколько вложений уже вернулось. Стоимость здесь — то, что вы заплатили за игры или аккаунт, а не рыночная цена.</p>' +
      '<p class="sub">Начислено за всё время: ' + money(p.allEarned) + '. Стоимость аккаунта и игр пока не указана.</p></div></div>';
  }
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
  const remainingLabel = p.fully ? 'Сверх стоимости' : 'Осталось вернуть';
  const remaining = p.fully ? p.earned - p.cost : p.remaining;
  return '<div class="account-detail-section account-payback-section">' + head +
    '<div class="account-payback-summary">' + (p.cost === 0
      ? '<div class="account-payback-progress"><div class="account-payback-progress-head"><span>Возврат вложений</span><strong>Без вложений</strong></div><p class="sub">Стоимость аккаунта 0 ₽ — окупать нечего, все начисления сверх стоимости.</p></div>'
      : '<div class="account-payback-progress"><div class="account-payback-progress-head"><span>Возврат вложений</span><strong>' + paybackPercent(p.percent) + '</strong></div><div class="account-payback-track" role="progressbar" aria-label="Окупаемость аккаунта" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(Math.max(0, Math.min(100, p.percent))) + '" aria-valuetext="' + escapeHtml(paybackPercent(p.percent)) + '"><span style="width:' + paybackWidth(p.percent) + '%"></span></div>' + (p.fully ? '<span class="account-payback-status">Окупился</span>' : '') + '</div>') +
    '<div class="account-payback-numbers"><div><small>Вложено</small><strong>' + money(p.cost) + '</strong></div><div><small>Вернулось</small><strong>' + money(p.earned) + '</strong></div><div><small>' + remainingLabel + '</small><strong>' + money(remaining) + '</strong></div></div></div>' +
    '<p class="account-payback-source' + (p.partial ? ' is-partial' : '') + '">' + escapeHtml(sourceNote) + '</p>' +
    '<div class="account-payback-games"><div class="account-payback-games-title">По играм</div>' + gamesHtml + '</div></div>';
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
  const games = accountGamesForCosts(canonical);
  if (!games.length) return;
  accountCostsAccountKey = key;
  const data = state.accountCosts?.[key] || {};
  document.getElementById('accountCostSubtitle').textContent = 'Аккаунт: ' + canonical;
  document.getElementById('accountCostTotal').value = data.accountCost === null || data.accountCost === undefined ? '' : accountCostInputValue(data.accountCost);
  document.getElementById('accountCostGamesMeta').textContent = 'Только игры из сессий аккаунта: ' + games.length + '.';
  document.getElementById('accountCostGames').innerHTML = games.map((game, index) => {
    const id = 'accountCostGame' + index;
    const value = data.games?.[game.key];
    return '<div class="account-cost-game">' +
      '<label class="account-cost-game-label" for="' + id + '">' + escapeHtml(game.name) + '<small>начислено за всё время: ' + money(game.income) + '</small></label>' +
      '<span class="account-cost-money"><input class="account-cost-input" id="' + id + '" type="text" inputmode="decimal" autocomplete="off" placeholder="не указана" data-account-cost-game="' + escapeHtml(game.key) + '" data-account-cost-name="' + escapeHtml(game.name) + '" aria-label="Стоимость игры ' + escapeHtml(game.name) + ', рублей" value="' + escapeHtml(accountCostInputValue(value)) + '"><span class="account-cost-currency" aria-hidden="true">₽</span></span>' +
      '</div>';
  }).join('');
  document.getElementById('accountCostError').hidden = true;
  document.getElementById('accountCostError').textContent = '';
  updateAccountCostSummary();
  if (!dialog.open) dialog.showModal();
  document.getElementById('accountCostTotal').focus();
}
function saveAccountCostDialog() {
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
  const next = { ...(state.accountCosts || {}) };
  if (total === null && !Object.keys(games).length) delete next[accountCostsAccountKey];
  else next[accountCostsAccountKey] = { accountCost: total, games };
  if (!saveAccountCosts(next)) { errorNode.textContent = 'Не удалось сохранить стоимость. Попробуйте ещё раз.'; errorNode.hidden = false; return; }
  document.getElementById('accountCostDialog').close();
  showToast(total === null && !Object.keys(games).length ? 'Стоимость игр очищена' : 'Стоимость игр сохранена', undefined, undefined, 'success');
  trackEvent('account-costs-saved');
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
  const shareLabel = 'Доля начислений · ' + detailPeriodLabel;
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

    const detail = expanded ? '<section class="account-detail"><div class="account-detail-head"><strong>Подробная статистика аккаунта</strong><span class="sub">' + periodCap + '</span></div>' +
      '<div class="account-detail-metrics"><div><small>Начислено ' + detailPeriodLabel + '</small><strong>' + money(item.income) + '</strong></div><div><small>Доля начислений</small><strong>' +
      item.share.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%</strong></div><div><small>Средняя продолжительность</small><strong>' +
      item.average.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' мин.</strong></div><div><small>Уникальных игр</small><strong>' +
      item.games.length.toLocaleString('ru-RU') + '</strong></div></div>' + accountPaybackHtml(item) + '<div class="account-detail-section"><strong>Динамика начислений по месяцам</strong><div class="sub">' +
      trendHint + '</div>' + monthlyChart + '</div><div class="account-detail-section"><strong>Статистика игр ' + detailPeriodLabel + '</strong>' +
      (gameRows || '<p class="sub">Нет данных об играх.</p>') + '</div><div class="account-detail-section"><div class="account-detail-section-head"><strong>Последние сессии</strong>' +
      '<button class="link-button" type="button" data-account-sessions="' + escapeHtml(item.name) + '" aria-label="Все сессии аккаунта ' + escapeHtml(item.name) + '">Все сессии аккаунта →</button></div>' +
      sessionsHtml + '</div></section>' : '';

    return '<article class="account-row premium-account-card' + (expanded ? ' expanded' : '') + '" data-account-card="' + escapeHtml(item.name) + '">' +
      '<div class="premium-account-head"><div class="account-identity"><h2>' + escapeHtml(item.name) + '</h2>' + paybackChip(item) + '<span class="sub">Последняя сессия · ' +
      (item.lastAt ? escapeHtml(formatDateTime(item.lastAt)) : 'нет данных') + '</span></div></div>' +
      '<div class="premium-account-primary"><div class="premium-account-stat premium-income"><small>Начислено</small><strong>' + money(item.income) + '</strong></div>' +
      '<div class="premium-account-stat"><small>Сессии</small><strong>' + item.count.toLocaleString('ru-RU') + '</strong></div>' +
      '<div class="premium-account-stat"><small>Минуты</small><strong>' + item.minutes.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '</strong></div></div>' +
      '<div class="premium-account-secondary"><div><small>Среднее за сессию</small><strong>' + money(item.averageIncome) + '</strong></div><div><small>Средняя длительность</small><strong>' +
      item.average.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' мин.</strong></div></div>' +
      '<div class="premium-account-share"><div class="premium-share-track"><span style="width:' + Math.max(0, Math.min(100, item.share)).toFixed(2) + '%"></span></div>' +
      '<div class="premium-share-label"><span>' + shareLabel + '</span><strong>' + item.share.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%</strong></div></div>' +
      '<button class="account-toggle premium-account-toggle" type="button" data-account-toggle="' + escapeHtml(item.name) + '" aria-expanded="' + String(expanded) + '">' +
      (expanded ? 'Скрыть' : 'Подробнее') + ' <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg></button>' + detail + '</article>';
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
