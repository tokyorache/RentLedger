import { escapeHtml, emptyState } from '../../ui.js';

const PERIODS = {
  '7d': { days: 7, label: '7 дней', change: 'за 7 дней' },
  '30d': { days: 30, label: '30 дней', change: 'за 30 дней' },
  '90d': { days: 90, label: '90 дней', change: 'за 90 дней' },
  'year': { days: 365, label: 'год', change: 'за год' },
  'all': { days: null, label: 'всё время', change: 'за всё время' },
};
const PERIOD_ORDER = ['7d', '30d', '90d', 'year', 'all'];
const WATCHLIST_KEY = 'rg-market-watchlist-v1';
const DEFAULT_WATCH_NAMES = [
  'Counter-Strike 2 Prime Status', 'Rust', 'Grand Theft Auto V',
  'Counter-Strike 2', 'Dota 2', 'Hogwarts Legacy',
];
const DAY = 86400000;
const numberFormat = new Intl.NumberFormat('ru-RU');
const moneyFormat = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 2 });
const state = {
  period: 'year', filter: 'all', sort: 'watch', search: '', addQuery: '',
  catalog: [], games: new Map(), gameIndex: new Map(), days: [], own: null, ownLower: {},
  watch: [], asOfDate: '', history: new Map(), detailId: null,
};
const $ = id => document.getElementById(id);

function num(value) {
  return numberFormat.format(Math.round(Number(value) || 0));
}
function signed(value) {
  const n = Math.round(Number(value) || 0);
  return (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
}
function pct(value, base) {
  if (!Number.isFinite(value) || !Number.isFinite(base) || base <= 0) return null;
  const n = value / base * 100;
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
}
function isoDate(ms) { return new Date(ms).toISOString().slice(0, 10); }
function displayDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU');
}

// Real history: one aligned counts array per collected day (see data/market.json).
function historyFor(game) {
  if (state.history.has(game.id)) return state.history.get(game.id);
  const index = state.gameIndex.get(game.id);
  const out = index === undefined ? [] : state.days
    .map(day => { const value = day.counts[index]; return value === null || value === undefined ? null : { date: day.date, value }; })
    .filter(Boolean);
  state.history.set(game.id, out);
  return out;
}
function cutoffDate(days) {
  if (days === null) return null;
  return new Date(Date.parse(state.asOfDate + 'T00:00:00Z') - days * DAY).toISOString().slice(0, 10);
}
function pointsFor(game) {
  const history = historyFor(game);
  const days = PERIODS[state.period].days;
  if (days === null) return history;
  const cutoff = cutoffDate(days);
  return history.filter(point => point.date >= cutoff);
}
function deltaFor(points) {
  if (points.length < 2) return null;
  const first = points[0].value, last = points[points.length - 1].value;
  const abs = last - first;
  return { abs, pct: first ? abs / first * 100 : null };
}
function ownFor(name) {
  return state.ownLower[state.period]?.get(String(name).trim().toLocaleLowerCase('ru-RU')) || null;
}
function fmtOwn(own) {
  if (!own || !own.minutes) return 'У нас (тест): —';
  return 'У нас (тест): <strong>' + num(own.minutes) + ' мин</strong> · ' + moneyFormat.format(own.income);
}
function readWatchlist() {
  try {
    const raw = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || 'null');
    if (Array.isArray(raw)) return raw.filter(id => state.games.has(id));
  } catch (e) {}
  const found = [];
  for (const name of DEFAULT_WATCH_NAMES) {
    const game = state.catalog.find(x => x.name.toLocaleLowerCase('ru-RU') === name.toLocaleLowerCase('ru-RU'));
    if (game && !found.includes(game.id)) found.push(game.id);
  }
  return found;
}
function persistWatchlist() {
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify(state.watch)); } catch (e) {}
}
function rowsAll() {
  return state.watch.map(id => {
    const game = state.games.get(id);
    if (!game) return null;
    const points = pointsFor(game);
    return { game, points, delta: deltaFor(points), own: ownFor(game.name) };
  }).filter(Boolean);
}
function rowsVisible(rows) {
  let visible = rows.slice();
  if (state.filter === 'mine') visible = visible.filter(r => r.own && r.own.minutes > 0);
  if (state.filter === 'up') visible = visible.filter(r => r.delta && r.delta.abs > 0);
  if (state.filter === 'down') visible = visible.filter(r => r.delta && r.delta.abs < 0);
  if (state.search) {
    const q = state.search.toLocaleLowerCase('ru-RU');
    visible = visible.filter(r => r.game.name.toLocaleLowerCase('ru-RU').includes(q));
  }
  const sort = state.sort;
  if (sort === 'delta') visible.sort((a, b) => (b.delta ? b.delta.abs : -Infinity) - (a.delta ? a.delta.abs : -Infinity));
  else if (sort === 'accounts') visible.sort((a, b) => b.game.accounts - a.game.accounts);
  else if (sort === 'name') visible.sort((a, b) => a.game.name.localeCompare(b.game.name, 'ru'));
  return visible;
}
function ariaDelta(row) {
  if (!row.delta) return `недостаточно истории ${PERIODS[state.period].change}`;
  const sign = row.delta.abs > 0 ? 'рост' : row.delta.abs < 0 ? 'снижение' : 'без изменений';
  return `${sign} ${signed(row.delta.abs)} аккаунтов ${PERIODS[state.period].change}`;
}
function sparkline(points, uid, label) {
  if (points.length < 2) return '<div class="market-spark-empty">История копится — для графика нужен ещё один срез.</div>';
  const W = 640, H = 140, X = 4, Y = 10;
  const values = points.map(p => p.value), min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const x = i => X + i / Math.max(1, points.length - 1) * (W - 2 * X);
  const y = v => Y + (1 - (v - min) / span) * (H - 2 * Y);
  const coords = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`);
  const d = 'M ' + coords.join(' L ');
  const area = d + ` L ${x(points.length - 1).toFixed(1)} ${H} L ${x(0).toFixed(1)} ${H} Z`;
  return `<svg class="market-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(label)}"><defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--color-accent)" stop-opacity=".22"></stop><stop offset="100%" stop-color="var(--color-accent)" stop-opacity="0"></stop></linearGradient></defs><path class="market-spark-area" d="${area}" fill="url(#${uid})"></path><path class="market-spark-line" d="${d}"></path></svg>`;
}
function detailChart(points, label) {
  const W = 760, H = 290, L = 58, R = 18, T = 18, B = 38;
  const values = points.map(p => p.value), min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const x = i => L + i / Math.max(1, points.length - 1) * (W - L - R);
  const y = v => T + (1 - (v - min) / span) * (H - T - B);
  const coords = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`);
  const line = 'M ' + coords.join(' L ');
  const area = line + ` L ${x(points.length - 1).toFixed(1)} ${H - B} L ${x(0).toFixed(1)} ${H - B} Z`;
  const fmtAxis = v => v >= 1000 ? (v / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' тыс.' : num(v);
  let grid = '';
  for (let i = 0; i <= 3; i++) {
    const value = min + (max - min) * i / 3, yy = y(value);
    grid += `<line class="market-chart-gridline" x1="${L}" y1="${yy.toFixed(1)}" x2="${W - R}" y2="${yy.toFixed(1)}"></line><text class="market-chart-axis" x="${L - 9}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${fmtAxis(value)}</text>`;
  }
  let labels = '';
  const chosen = new Set([0, Math.round((points.length - 1) / 2), points.length - 1]);
  for (const i of chosen) {
    const p = points[i];
    labels += `<text class="market-chart-axis" x="${x(i).toFixed(1)}" y="${H - 14}" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}">${escapeHtml(p.date.slice(8) + '.' + p.date.slice(5, 7))}</text>`;
  }
  const uid = 'market-detail-' + state.detailId;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(label)}"><title>${escapeHtml(label)}</title><defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--color-accent)" stop-opacity=".20"></stop><stop offset="100%" stop-color="var(--color-accent)" stop-opacity="0"></stop></linearGradient></defs>${grid}<path d="${area}" fill="url(#${uid})"></path><path class="market-chart-line" d="${line}"></path>${labels}</svg>`;
}
function rowCard(row) {
  const g = row.game, d = row.delta;
  const cls = d ? (d.abs > 0 ? 'is-up' : d.abs < 0 ? 'is-down' : '') : '';
  const uid = 'spark-' + g.id.replace(/[^a-z0-9]/gi, '-') + '-' + state.period;
  const chart = sparkline(row.points, uid, `${g.name}: ${ariaDelta(row)}`);
  const pctText = d ? pct(d.abs, row.points[0].value) : null;
  return `<article class="card market-card" data-game-card="${escapeHtml(g.id)}">
   <div class="market-card-head"><div class="market-card-title"><h2>${escapeHtml(g.name)}</h2>${g.platform ? `<span class="market-platform">${escapeHtml(g.platform)}</span>` : ''}</div><button class="market-remove" type="button" data-remove-game="${escapeHtml(g.id)}" aria-label="Убрать ${escapeHtml(g.name)} из наблюдения">×</button></div>
   <div class="market-figures">
    <div class="market-figure"><span class="metric-label">Аккаунтов сейчас</span><strong>${num(g.accounts)}</strong></div>
    <div class="market-figure"><span class="metric-label">${escapeHtml(PERIODS[state.period].change)}</span><strong class="market-delta ${cls}">${d ? signed(d.abs) + (pctText ? `<small>${pctText}</small>` : '') : '—'}</strong></div>
    <div class="market-figure"><span class="metric-label">Средняя продолжительность</span><strong>${g.avgDuration === null || g.avgDuration === undefined ? '—' : num(g.avgDuration) + ' мин'}</strong></div>
   </div>
   ${chart}
   <div class="market-card-foot"><span class="market-own">${fmtOwn(row.own)}</span><button class="link-button market-link-button" type="button" data-open-game="${escapeHtml(g.id)}">График →</button></div>
  </article>`;
}
function renderSummary(rows) {
  $('summaryGames').textContent = num(rows.length);
  $('summaryAccounts').textContent = num(rows.reduce((s, r) => s + (r.game.accounts || 0), 0));
  const measured = rows.filter(r => r.delta);
  const delta = measured.reduce((s, r) => s + r.delta.abs, 0);
  const deltaEl = $('summaryDelta');
  deltaEl.textContent = measured.length ? signed(delta) : '—';
  deltaEl.className = 'market-stat-value ' + (measured.length && delta > 0 ? 'is-up' : measured.length && delta < 0 ? 'is-down' : '');
  $('summaryDeltaLabel').textContent = 'Изменение ' + PERIODS[state.period].change;
  $('summaryDeltaHint').textContent = measured.length ? `по ${measured.length} из ${rows.length} игр с историей` : 'истории за период ещё нет';
  $('summaryBreadth').textContent = measured.length ? measured.filter(r => r.delta.abs > 0).length + ' / ' + measured.filter(r => r.delta.abs < 0).length : '—';
}
function render() {
  for (const button of document.querySelectorAll('[data-period]')) button.setAttribute('aria-pressed', String(button.dataset.period === state.period));
  for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
  const rows = rowsAll();
  renderSummary(rows);
  const visible = rowsVisible(rows);
  const grid = $('marketGrid');
  if (!visible.length) {
    const title = !rows.length ? 'Наблюдение пустое' : 'Ничего не найдено';
    const copy = !rows.length ? 'Нажмите «Добавить игру» — выберите игру из каталога RentalGames.' : 'Измените фильтр, сортировку или поисковый запрос.';
    grid.innerHTML = '<div class="empty market-empty">' + emptyState(title, copy) + '</div>';
  } else {
    grid.innerHTML = visible.map(rowCard).join('');
  }
  const filterName = { all: 'все', mine: 'наши игры', up: 'растущие', down: 'падающие' }[state.filter];
  $('marketCount').textContent = `Показано ${visible.length} из ${rows.length} в наблюдении` + (state.filter !== 'all' ? ` · фильтр: ${filterName}` : '');
}
function renderAddResults() {
  const q = state.addQuery.trim().toLocaleLowerCase('ru-RU');
  let list = state.catalog;
  if (q) list = list.filter(g => g.name.toLocaleLowerCase('ru-RU').includes(q));
  else list = list.slice().sort((a, b) => b.accounts - a.accounts);
  const total = list.length, limit = 80, shown = list.slice(0, limit);
  $('addGameMeta').textContent = q ? `Найдено: ${num(total)}. Показано: ${num(Math.min(total, limit))}.` : `В каталоге ${num(state.catalog.length)} игр. Показаны первые ${num(limit)}; введите название для поиска.`;
  $('addGameResults').innerHTML = shown.length ? shown.map(g => {
    const added = state.watch.includes(g.id);
    return `<button class="market-result" type="button" data-add-game="${escapeHtml(g.id)}" ${added ? 'disabled' : ''} aria-label="${added ? 'Уже в наблюдении: ' : 'Добавить в наблюдение: '}${escapeHtml(g.name)}"><span><strong>${escapeHtml(g.name)}</strong><small>${g.accounts === null || g.accounts === undefined ? '—' : num(g.accounts)} аккаунтов · средняя продолжительность ${g.avgDuration === null || g.avgDuration === undefined ? '—' : num(g.avgDuration) + ' мин'}</small></span><span class="market-result-state">${added ? 'В наблюдении' : 'Добавить'}</span></button>`;
  }).join('') : '<div class="empty">' + emptyState('Ничего не найдено', 'Попробуйте другое название или очистите поиск.') + '</div>';
}
function openDetails(id) {
  const game = state.games.get(id); if (!game) return;
  state.detailId = id;
  const points = pointsFor(game), d = deltaFor(points), own = ownFor(game.name);
  $('gameDialogTitle').textContent = game.name;
  $('gameDialogMeta').textContent = `${num(game.accounts)} аккаунтов сейчас · средняя продолжительность ${game.avgDuration === null || game.avgDuration === undefined ? '—' : num(game.avgDuration) + ' мин'}`;
  const pctText = d ? pct(d.abs, points[0].value) : null;
  $('gameDialogStats').innerHTML = [
    ['Аккаунтов сейчас', num(game.accounts)],
    ['Изменение ' + PERIODS[state.period].change, d ? signed(d.abs) + (pctText ? ' · ' + pctText : '') : '—'],
    ['Средняя продолжительность', game.avgDuration === null || game.avgDuration === undefined ? '—' : num(game.avgDuration) + ' мин'],
  ].map(([label, value]) => `<div class="market-detail-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
  $('gameDialogChart').innerHTML = points.length < 2 ? '<div class="empty">' + emptyState('Недостаточно истории за этот период', 'Оставьте игру в наблюдении — следующая точка появится после следующего сбора.') + '</div>' : detailChart(points, `${game.name}: динамика ${PERIODS[state.period].label}`);
  $('gameDialogOwn').innerHTML = 'Наши данные (тест) ' + PERIODS[state.period].change + ': ' + (own && own.minutes ? `<strong>${num(own.minutes)} мин</strong> · ${moneyFormat.format(own.income)}` : '—') + ' · <span class="sub">тестовые значения прототипа</span>';
  if (!$('gameDialog').open) $('gameDialog').showModal();
}
function addToWatchlist(id) {
  if (!state.games.has(id) || state.watch.includes(id)) return;
  state.watch.push(id); persistWatchlist(); render(); renderAddResults(); $('liveStatus').textContent = state.games.get(id).name + ' добавлена в наблюдение.';
}
function removeFromWatchlist(id) {
  state.watch = state.watch.filter(x => x !== id); persistWatchlist(); render();
  if ($('gameDialog').open && state.detailId === id) $('gameDialog').close();
  $('liveStatus').textContent = 'Игра убрана из наблюдения.';
}
function setupControls() {
  document.addEventListener('click', event => {
    const period = event.target.closest?.('[data-period]');
    if (period) { state.period = period.dataset.period; if ($('gameDialog').open) $('gameDialog').close(); render(); return; }
    const filter = event.target.closest?.('[data-filter]');
    if (filter) { state.filter = filter.dataset.filter; render(); return; }
    const add = event.target.closest?.('[data-add-game]');
    if (add) { addToWatchlist(add.dataset.addGame); return; }
    const open = event.target.closest?.('[data-open-game]');
    if (open) { openDetails(open.dataset.openGame); return; }
    const remove = event.target.closest?.('[data-remove-game]');
    if (remove) { removeFromWatchlist(remove.dataset.removeGame); return; }
    const close = event.target.closest?.('[data-close-dialog]');
    if (close) { close.closest('dialog')?.close(); return; }
    const go = event.target.closest?.('[data-go]');
    if (go) {
      const target = go.dataset.go;
      if (target === 'market') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (target === 'payback') { window.location.href = '../payback/'; return; }
      try { localStorage.setItem('rg-analytics-active-page', target); } catch (e) {}
      window.location.href = '../../index.html';
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { if ($('gameDialog').open) $('gameDialog').close(); if ($('addGameDialog').open) $('addGameDialog').close(); }
  });
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  }
  $('marketSearch').addEventListener('input', event => { state.search = event.target.value; render(); });
  $('marketSort').addEventListener('change', event => { state.sort = event.target.value; render(); });
  $('openAdd').addEventListener('click', () => {
    state.addQuery = ''; $('addGameSearch').value = ''; renderAddResults(); $('addGameDialog').showModal(); $('addGameSearch').focus();
  });
  $('addGameSearch').addEventListener('input', event => { state.addQuery = event.target.value; renderAddResults(); });
  $('themeToggle').addEventListener('click', () => {
    const light = document.documentElement.dataset.theme !== 'light';
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    try { localStorage.setItem('rg-analytics-theme', light ? 'light' : 'dark'); } catch (e) {}
    document.querySelector('meta[name=theme-color]').setAttribute('content', light ? '#f1f7f3' : '#0a1118');
    const toggle = $('themeToggle'), label = light ? 'Включить тёмную тему' : 'Включить светлую тему';
    toggle.setAttribute('aria-label', label); toggle.title = label;
    toggle.querySelector('use').setAttribute('href', light ? '#i-moon' : '#i-sun');
  });
  const light = document.documentElement.dataset.theme === 'light';
  $('themeToggle').querySelector('use').setAttribute('href', light ? '#i-moon' : '#i-sun');
  $('themeToggle').setAttribute('aria-label', light ? 'Включить тёмную тему' : 'Включить светлую тему');
}
async function boot() {
  try {
    const [market, own] = await Promise.all([
      fetch('data/market.json?v=2', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('market ' + r.status); return r.json(); }),
      fetch('data/own-stats.json?v=2', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('own-stats ' + r.status); return r.json(); }),
    ]);
    state.days = market.days || []; state.own = own;
    const latest = state.days[state.days.length - 1];
    state.asOfDate = latest.date; state.ownLower = {};
    state.catalog = market.games.map((game, i) => ({ ...game, accounts: latest.counts[i], avgDuration: (market.avgDurations || [])[i] }));
    state.games = new Map(state.catalog.map(g => [g.id, g]));
    state.gameIndex = new Map(market.games.map((g, i) => [g.id, i]));
    for (const [period, stats] of Object.entries(own.periods || {})) {
      state.ownLower[period] = new Map(Object.entries(stats).map(([name, value]) => [name.trim().toLocaleLowerCase('ru-RU'), value]));
    }
    state.watch = readWatchlist();
    $('snapshotDate').textContent = displayDate(latest.date); $('snapshotDate').dateTime = latest.date;
    if ($('historyCoverage')) $('historyCoverage').textContent = `реальных срезов: ${num(state.days.length)}`;
    setupControls(); render();
  } catch (error) {
    console.error(error);
    $('marketGrid').innerHTML = '<div class="empty market-empty">' + emptyState('Не удалось загрузить данные', 'Запустите prototype через локальный HTTP-сервер (см. prototypes/market/README.md).') + '</div>';
  }
}
boot();
