import { escapeHtml, emptyState, money, pluralRu } from '../../ui.js';
import { buildPurchaseView, steamRubValue } from './payback-math.js?v=2';

const STORAGE_KEY = 'rg-market-purchase-v1';
const $ = id => document.getElementById(id);
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const state = {
  catalog: [], games: new Map(), tariffs: null, steam: null,
  selectedIds: [], priceText: '', query: '',
};

function num(value) { return numberFormat.format(Math.round(Number(value) || 0)); }
function inputPrice() {
  const raw = String(state.priceText || '').replace(/[\s\u00a0]/g, '').replace(',', '.');
  const value = Number(raw);
  return raw && Number.isFinite(value) && value > 0 ? value : null;
}
function formatUnits(value, unit) {
  if (value === null) return '—';
  return '≈ ' + value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' ' + (unit === 'day' ? 'дн.' : 'ч');
}
function rateText(value, unit) {
  return money(value).replace(/\u00a0/g, ' ') + (unit === 'day' ? '/сутки' : '/час');
}
function dateText(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU');
}
function accountsText(game) {
  if (game.accounts === null || game.accounts === undefined) return '';
  return num(game.accounts) + ' ' + pluralRu(Number(game.accounts), ['аккаунт', 'аккаунта', 'аккаунтов']);
}
function readStorage() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    if (typeof saved.price === 'string') state.priceText = saved.price;
    if (Array.isArray(saved.ids)) state.selectedIds = saved.ids.filter(id => state.games.has(id));
  } catch (error) {}
}
function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ price: state.priceText, ids: state.selectedIds })); } catch (error) {}
}

function renderPicker(metaOnly = false) {
  const selected = new Set(state.selectedIds);
  const query = state.query.trim().toLocaleLowerCase('ru-RU');
  let list = state.catalog;
  if (query) list = list.filter(game => game.name.toLocaleLowerCase('ru-RU').includes(query));
  else list = list.slice().sort((a, b) => (b.accounts || 0) - (a.accounts || 0) || a.name.localeCompare(b.name, 'ru'));
  const total = list.length;
  const shown = list.slice(0, 30);
  $('gamePickerMeta').textContent = query
    ? `Найдено: ${num(total)}. Показано: ${num(shown.length)}.`
    : `В каталоге ${num(state.catalog.length)} игр. Показаны первые ${num(shown.length)} по количеству аккаунтов. Введите название, чтобы уточнить.`;
  $('gamePickerResults').innerHTML = shown.length ? shown.map(game => {
    const isSelected = selected.has(game.id);
    return `<button class="purchase-pick" type="button" data-pick-game="${escapeHtml(game.id)}" aria-pressed="${isSelected}">
      <span><span class="purchase-pick-name">${escapeHtml(game.name)}</span><small>${escapeHtml(accountsText(game))}</small></span>
      <span class="purchase-pick-state">${isSelected ? 'Выбрано' : 'Выбрать'}</span>
    </button>`;
  }).join('') : '<div class="empty">' + emptyState('Ничего не найдено', 'Попробуйте другое название или очистите поиск.') + '</div>';
}

function badge(text, kind = '') { return '<span class="purchase-badge' + (kind ? ' ' + kind : '') + '">' + escapeHtml(text) + '</span>'; }

function renderGames(view) {
  const games = state.selectedIds.map(id => state.games.get(id)).filter(Boolean);
  $('selectedCount').textContent = 'Выбрано: ' + games.length;
  $('clearSelection').hidden = !games.length;
  $('selectedGamesMeta').textContent = games.length
    ? `${games.length} ${pluralRu(games.length, ['игра', 'игры', 'игр'])} · Steam-цены есть для ${view.steamKnown} из ${games.length}`
    : 'Пока ничего не выбрано';
  if (!games.length) {
    $('purchaseGames').innerHTML = '<div class="empty purchase-empty">' + emptyState('Пока ничего не выбрано', 'Найдите игры в каталоге слева — по ним посчитаем часы окупаемости.') + '</div>';
    return;
  }
  $('purchaseGames').innerHTML = view.rows.map(row => {
    const g = row.game, t = row.tariff, steam = row.steam;
    const isBest = view.best && view.best.game.id === g.id;
    const badges = [];
    if (isBest) badges.push(badge('минимум по ставке', 'is-best'));
    if (t.expired) badges.push(badge('тариф истёк · стандарт'));
    else if (t.isPremium) badges.push(badge(t.billingUnit === 'day' ? 'тариф за сутки' : 'повышенный тариф', 'is-premium'));
    if (t.risk) badges.push(badge('риск бана', 'is-risk'));
    const until = t.validUntil ? ' · тариф до ' + dateText(t.validUntil) : '';
    const rate = rateText(t.rate, t.billingUnit);
    const ownerRate = rateText(t.rate * t.ownerShare, t.billingUnit);
    const steamFinal = steamRubValue(steam, 'final'), steamInitial = steamRubValue(steam, 'initial');
    const steamBlock = steam
      ? '<strong>' + money(steamFinal) + '</strong><small>' + (steam.region === 'kz' ? 'KZ ' + Number(steam.final).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₸' + (steam.discount > 0 ? ' · −' + num(steam.discount) + '%' : '') : (steam.discount > 0 ? '−' + num(steam.discount) + '% · ' + money(steamInitial) : 'обычная цена')) + '</small>'
      : '<strong>—</strong><small>нет цены Steam</small>';
    return `<article class="purchase-game-row${isBest ? ' is-best' : ''}" data-game-row="${escapeHtml(g.id)}">
      <button class="market-remove purchase-remove" type="button" data-remove-game="${escapeHtml(g.id)}" aria-label="Убрать ${escapeHtml(g.name)} из расчёта">×</button>
      <div class="purchase-game-main">
        <div class="purchase-game-name">${escapeHtml(g.name)}${badges.join('')}</div>
        <div class="purchase-game-sub">${escapeHtml(accountsText(g))}${until}</div>
      </div>
      <div class="purchase-cell"><span class="purchase-cell-label">Ставка RG</span><strong>${rate}</strong><small>${t.coefficient === null ? 'оплата за сутки' : 'минут баланса ×' + t.coefficient.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}</small></div>
      <div class="purchase-cell"><span class="purchase-cell-label">Владелец / ${t.billingUnit === 'day' ? 'сутки' : 'час'}</span><strong>${ownerRate}</strong><small>${Math.round(t.ownerShare * 100)}% от ставки</small></div>
      <div class="purchase-cell"><span class="purchase-cell-label">До окупаемости</span><strong class="purchase-payback-value">${formatUnits(row.units, t.billingUnit)}</strong><small>${row.units === null ? 'нужна цена' : 'суммарно аренды'}</small></div>
      <div class="purchase-cell"><span class="purchase-cell-label">Steam</span>${steamBlock}</div>
    </article>`;
  }).join('');
}

function renderSteam(view, price) {
  const selected = state.selectedIds.length;
  const coverage = $('steamCoverage'), value = $('steamValue'), meta = $('steamMeta'), compare = $('steamCompare');
  if (!selected) { coverage.textContent = ''; value.textContent = '—'; meta.textContent = 'Выберите игры — подтянем их цены из Steam.'; compare.textContent = ''; compare.className = 'purchase-steam-compare'; return; }
  coverage.textContent = view.steamKnown + ' из ' + selected;
  if (!view.steamKnown) { value.textContent = '—'; meta.textContent = 'Для выбранных игр цены в Steam не найдены: free-to-play, региональное ограничение или нет страницы.'; compare.textContent = ''; compare.className = 'purchase-steam-compare'; return; }
  value.textContent = money(view.steamFinal);
  const discount = view.steamInitial - view.steamFinal;
  meta.textContent = discount > 0 ? 'Без скидок: ' + money(view.steamInitial) + ' · экономия ' + money(discount) : 'Указана обычная цена Steam.';
  if (view.steamKz) meta.textContent += ' · KZ-цены пересчитаны по курсу ЦБ';
  compare.className = 'purchase-steam-compare';
  if (price === null) { compare.textContent = ''; return; }
  const difference = view.steamFinal - price;
  if (Math.abs(difference) < 0.005) { compare.textContent = 'Цена аккаунта совпала с суммой цен Steam.'; return; }
  if (difference > 0) { compare.classList.add('is-cheaper'); compare.textContent = 'Цена аккаунта ниже Steam-суммы на ' + money(difference) + '.'; }
  else { compare.classList.add('is-pricier'); compare.textContent = 'Цена аккаунта выше Steam-суммы на ' + money(Math.abs(difference)) + '.'; }
}

function renderAnswer(view, price) {
  const answer = $('minimumPayback'), game = $('minimumGame'), detail = $('minimumDetail');
  const games = state.selectedIds.length;
  if (!games) { answer.textContent = '—'; game.textContent = 'Укажите цену и выберите игры'; detail.textContent = ''; return; }
  if (price === null) { answer.textContent = '—'; game.textContent = 'Укажите цену аккаунта'; detail.textContent = 'Тарифы по выбранным играм уже подобраны.'; return; }
  const top = view.best || view.rows.find(row => row.units !== null) || null;
  if (!top) { answer.textContent = '—'; game.textContent = 'Нет данных для расчёта'; detail.textContent = ''; return; }
  answer.innerHTML = '≈ ' + top.units.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' <span class="purchase-unit">' + (top.tariff.billingUnit === 'day' ? 'дн.' : 'ч') + '</span>';
  game.textContent = 'Для игры «' + top.game.name + '»';
  detail.textContent = money(price) + ' ÷ (' + rateText(top.tariff.rate, top.tariff.billingUnit) + ' × ' + Math.round(top.tariff.ownerShare * 100) + '%)';
  if (top.tariff.expired) detail.textContent += ' · временный тариф истёк, применён стандарт';
  if (top.tariff.risk) detail.textContent += ' · риск бана';
}

function renderResults() {
  if (!state.tariffs || !state.steam) return;
  const price = inputPrice();
  const games = state.selectedIds.map(id => state.games.get(id)).filter(Boolean);
  const view = buildPurchaseView(games, price, state.tariffs, state.steam, new Date());
  renderAnswer(view, price);
  renderSteam(view, price);
  renderGames(view);
  $('clearSelection').hidden = !games.length;
}

function renderAll() {
  renderPicker();
  renderResults();
}

function setupChrome() {
  const toggle = $('themeToggle');
  if (toggle) {
    const setTheme = light => {
      document.documentElement.dataset.theme = light ? 'light' : 'dark';
      try { localStorage.setItem('rg-analytics-theme', light ? 'light' : 'dark'); } catch (error) {}
      document.querySelector('meta[name=theme-color]').setAttribute('content', light ? '#f1f7f3' : '#0a1118');
      const label = light ? 'Включить тёмную тему' : 'Включить светлую тему';
      toggle.setAttribute('aria-label', label); toggle.title = label;
      toggle.querySelector('use').setAttribute('href', light ? '#i-moon' : '#i-sun');
    };
    toggle.addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'light'));
    setTheme(document.documentElement.dataset.theme === 'light');
  }
  document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => {
    const target = button.dataset.go;
    if (target === 'market') { window.location.href = '../market/'; return; }
    if (target === 'payback') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    try { localStorage.setItem('rg-analytics-active-page', target); } catch (error) {}
    window.location.href = '../../index.html';
  }));
  document.addEventListener('click', event => {
    const pick = event.target.closest?.('[data-pick-game]');
    if (pick) {
      const id = pick.dataset.pickGame;
      if (!state.games.has(id)) return;
      state.selectedIds = state.selectedIds.includes(id) ? state.selectedIds.filter(x => x !== id) : [...state.selectedIds, id];
      persist(); renderAll();
      const focusAfter = [...document.querySelectorAll('[data-pick-game]')].find(element => element.dataset.pickGame === id);
      focusAfter?.focus({ preventScroll: true });
      return;
    }
    const remove = event.target.closest?.('[data-remove-game]');
    if (remove) {
      state.selectedIds = state.selectedIds.filter(id => id !== remove.dataset.removeGame);
      persist(); renderAll(); $('liveStatus').textContent = 'Игра убрана из расчёта.'; return;
    }
  });
  $('accountPrice').addEventListener('input', event => { state.priceText = event.target.value; persist(); renderResults(); });
  $('gamePickerSearch').addEventListener('input', event => { state.query = event.target.value; renderPicker(); });
  $('clearSelection').addEventListener('click', () => {
    state.selectedIds = []; state.priceText = ''; state.query = '';
    $('accountPrice').value = ''; $('gamePickerSearch').value = '';
    persist(); renderAll(); $('liveStatus').textContent = 'Расчёт сброшен.';
  });
}

async function boot() {
  try {
    const [market, tariffs, steam] = await Promise.all([
      fetch('../market/data/market.json?v=2', { cache: 'no-store' }).then(response => { if (!response.ok) throw new Error('market ' + response.status); return response.json(); }),
      fetch('../market/data/tariffs.json?v=2', { cache: 'no-store' }).then(response => { if (!response.ok) throw new Error('tariffs ' + response.status); return response.json(); }),
      fetch('../market/data/steam-prices.json?v=2', { cache: 'no-store' }).then(response => { if (!response.ok) throw new Error('steam ' + response.status); return response.json(); }),
    ]);
    const latest = market.days[market.days.length - 1];
    state.catalog = market.games.map((game, i) => ({ ...game, accounts: latest?.counts?.[i] })).filter(game => game.accounts !== null && game.accounts !== undefined);
    state.games = new Map(state.catalog.map(game => [game.id, game]));
    state.tariffs = tariffs; state.steam = steam;
    readStorage();
    $('accountPrice').value = state.priceText;
    setupChrome();
    const tariffDate = dateText(tariffs.fetchedAt), steamDate = dateText(steam.fetchedAt);
    $('priceFreshness').textContent = 'тарифы: ' + tariffDate + ' · Steam: ' + steamDate + (steam.exchange ? ' · курс ЦБ: ' + steam.exchange.date : '');
    if (steam.exchange) $('priceFreshness').title = 'KZ-цены пересчитаны в рубли: ' + steam.exchange.nominal + ' KZT = ' + steam.exchange.value + ' RUB, курс ЦБ от ' + steam.exchange.date;
    renderAll();
  } catch (error) {
    console.error(error);
    $('priceFreshness').textContent = 'данные не загружены';
    $('purchaseGames').innerHTML = '<div class="empty purchase-empty">' + emptyState('Не удалось загрузить данные', 'Откройте страницу через локальный сервер или проверьте файлы data/.') + '</div>';
    $('gamePickerResults').innerHTML = '<div class="empty">' + emptyState('Данные недоступны', 'Проверьте tariffs.json, steam-prices.json и market.json.') + '</div>';
  }
}

boot();
