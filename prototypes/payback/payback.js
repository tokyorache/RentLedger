import { escapeHtml, emptyState, money, pluralRu } from '../../ui.js';
import { buildPurchaseView, steamRubValue } from './payback-math.js?v=3';
import { matchGameList } from './payback-import.js?v=3';
import { trackEvent, trackEventOnce } from '../../analytics.js';

const STORAGE_KEY = 'rg-market-purchase-v1';
const MAX_PRICE = 100000000;
const DEFAULT_PICKER_LIMIT = 10;
const PICKER_STEP = 20;
const $ = id => document.getElementById(id);
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const state = {
  catalog: [], games: new Map(), tariffs: null, steam: null,
  selectedIds: [], priceText: '', query: '', pickerLimit: DEFAULT_PICKER_LIMIT,
};

function num(value) { return numberFormat.format(Math.round(Number(value) || 0)); }
function validatePrice(text) {
  const raw = String(text || '').trim();
  if (!raw) return { value: null, error: '' };
  const cleaned = raw
    .replace(/[\s\u00a0]/g, '')
    .replace(/₽/g, '')
    .replace(/руб(?:\.|лей|ля)?$/i, '')
    .replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return { value: null, error: 'Введите цену числом, например 3 000 ₽.' };
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return { value: null, error: 'Цена должна быть больше нуля.' };
  if (value > MAX_PRICE) return { value: null, error: 'Слишком большая сумма — проверьте цену.' };
  return { value, error: '' };
}
function formatUnits(value, unit) {
  if (value === null) return '—';
  return '≈ ' + value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' ' + (unit === 'day' ? 'дн.' : 'ч');
}
function answerValueHtml(top) {
  return '≈ ' + top.units.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' <span class="purchase-unit">' + (top.tariff.billingUnit === 'day' ? 'дн.' : 'ч') + '</span>';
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
const STEAM_REASON_SHORT = {
  free: 'free-to-play — цены нет',
  unavailable: 'Steam не продаёт в RU/KZ',
  no_price: 'Steam не показывает цену',
};
function steamReasonCode(gameId) { return state.steam?.unpriced?.[gameId] || ''; }
function steamReasonShort(gameId) { return STEAM_REASON_SHORT[steamReasonCode(gameId)] || 'нет цены Steam'; }
function steamReasonSummary(ids) {
  const codes = ids.map(steamReasonCode);
  const unique = [...new Set(codes)];
  if (!unique.length) return 'Steam не вернул цену';
  if (unique.length === 1) {
    if (unique[0] === 'free') return 'выбранные игры бесплатны в Steam';
    if (unique[0] === 'unavailable') return 'Steam не продаёт выбранные игры в RU и KZ';
    if (unique[0] === 'no_price') return 'Steam не показывает цену для выбранных игр в RU и KZ';
    return 'Steam не вернул цену';
  }
  const labels = { free: 'free-to-play', unavailable: 'не продаётся в RU/KZ', no_price: 'нет цены в RU/KZ' };
  return unique.map(code => {
    const count = codes.filter(item => item === code).length;
    return (labels[code] || 'нет данных') + ' — ' + count;
  }).join(' · ');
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

function renderPicker() {
  const selected = new Set(state.selectedIds);
  const query = state.query.trim().toLocaleLowerCase('ru-RU');
  let list = state.catalog;
  if (query) list = list.filter(game => game.name.toLocaleLowerCase('ru-RU').includes(query));
  else list = list.slice().sort((a, b) => (b.accounts || 0) - (a.accounts || 0) || a.name.localeCompare(b.name, 'ru'));
  const total = list.length;
  const limit = query ? Math.max(30, state.pickerLimit) : state.pickerLimit;
  const shown = list.slice(0, limit);
  $('gamePickerMeta').textContent = query
    ? `Найдено: ${num(total)}. Показано: ${num(shown.length)}.`
    : `В каталоге ${num(state.catalog.length)} игр. Показаны первые ${num(shown.length)} по количеству аккаунтов. Введите название, чтобы уточнить.`;
  const more = total > shown.length
    ? `<button type="button" class="link-button purchase-picker-more" data-more-games>Показать ещё ${num(Math.min(total - shown.length, PICKER_STEP))}</button>`
    : '';
  $('gamePickerResults').innerHTML = shown.length ? shown.map(game => {
    const isSelected = selected.has(game.id);
    return `<button class="purchase-pick" type="button" data-pick-game="${escapeHtml(game.id)}" aria-pressed="${isSelected}">
      <span><span class="purchase-pick-name">${escapeHtml(game.name)}</span><small>${escapeHtml(accountsText(game))}</small></span>
      <span class="purchase-pick-state">${isSelected ? 'Выбрано' : 'Выбрать'}</span>
    </button>`;
  }).join('') + more : '<div class="empty">' + emptyState('Ничего не найдено', 'Попробуйте другое название или очистите поиск.') + '</div>';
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
    else if (t.isPremium) badges.push(badge(t.billingUnit === 'day' ? 'временный тариф за сутки' : 'временный тариф', 'is-premium'));
    else badges.push(badge('стандартный тариф', 'is-standard'));
    if (t.risk) badges.push(badge('риск бана', 'is-risk'));
    const until = t.validUntil ? ' · тариф до ' + dateText(t.validUntil) : '';
    const rate = rateText(t.rate, t.billingUnit);
    const ownerRate = rateText(t.rate * t.ownerShare, t.billingUnit);
    const steamFinal = steamRubValue(steam, 'final'), steamInitial = steamRubValue(steam, 'initial');
    const steamUrl = g.platform === 'steam' && /^\d+$/.test(String(g.id)) ? 'https://store.steampowered.com/app/' + g.id + '/' : '';
    const steamLink = steamUrl ? ' · <a class="purchase-steam-link" href="' + steamUrl + '" target="_blank" rel="noopener noreferrer" aria-label="Открыть ' + escapeHtml(g.name) + ' в Steam">Steam ↗</a>' : '';
    const steamBlock = steam
      ? '<strong>' + money(steamFinal) + '</strong><small>' + (steam.region === 'kz' ? 'KZ ' + Number(steam.final).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₸' + (steam.discount > 0 ? ' · −' + num(steam.discount) + '%' : '') : (steam.discount > 0 ? '−' + num(steam.discount) + '% · ' + money(steamInitial) : 'обычная цена')) + '</small>'
      : '<strong>—</strong><small>' + escapeHtml(steamReasonShort(g.id)) + steamLink + '</small>';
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
  const missingIds = view.rows.filter(row => !row.steam).map(row => row.game.id);
  if (!view.steamKnown) { value.textContent = '—'; meta.textContent = 'Причина отсутствия цены: ' + steamReasonSummary(missingIds) + '.'; compare.textContent = ''; compare.className = 'purchase-steam-compare'; return; }
  value.textContent = money(view.steamFinal);
  const discount = view.steamInitial - view.steamFinal;
  meta.textContent = discount > 0 ? 'Без скидок: ' + money(view.steamInitial) + ' · экономия ' + money(discount) : 'Указана обычная цена Steam.';
  if (view.steamKz) meta.textContent += ' · KZ-цены пересчитаны по курсу ЦБ';
  if (missingIds.length) meta.textContent += ' · без цены: ' + steamReasonSummary(missingIds);
  compare.className = 'purchase-steam-compare';
  if (price === null) { compare.textContent = ''; return; }
  const difference = view.steamFinal - price;
  if (Math.abs(difference) < 0.005) { compare.textContent = 'Цена аккаунта совпала с суммой цен Steam.'; return; }
  if (difference > 0) { compare.classList.add('is-cheaper'); compare.textContent = 'Цена аккаунта ниже Steam-суммы на ' + money(difference) + '.'; }
  else { compare.classList.add('is-pricier'); compare.textContent = 'Цена аккаунта выше Steam-суммы на ' + money(Math.abs(difference)) + '.'; }
}

function renderAnswer(view, price, priceError) {
  const answer = $('minimumPayback'), game = $('minimumGame'), detail = $('minimumDetail'), quick = $('quickAnswer');
  const games = state.selectedIds.length;
  if (!games) { answer.textContent = '—'; game.textContent = 'Укажите цену и выберите игры'; detail.textContent = ''; quick.hidden = true; return; }
  if (priceError) { answer.textContent = '—'; game.textContent = 'Проверьте цену аккаунта'; detail.textContent = priceError; quick.hidden = true; return; }
  if (price === null) { answer.textContent = '—'; game.textContent = 'Укажите цену аккаунта'; detail.textContent = 'Тарифы по выбранным играм уже подобраны.'; quick.hidden = true; return; }
  const top = view.best || view.rows.find(row => row.units !== null) || null;
  if (!top) { answer.textContent = '—'; game.textContent = 'Нет данных для расчёта'; detail.textContent = ''; quick.hidden = true; return; }
  answer.innerHTML = answerValueHtml(top);
  game.textContent = 'Лучший вариант по ставке — «' + top.game.name + '»';
  detail.textContent = money(price) + ' ÷ (' + rateText(top.tariff.rate, top.tariff.billingUnit) + ' × ' + Math.round(top.tariff.ownerShare * 100) + '%)';
  if (top.tariff.expired) detail.textContent += ' · временный тариф истёк, применён стандарт';
  else if (top.tariff.isPremium) detail.textContent += ' · временный тариф' + (top.tariff.validUntil ? ' до ' + dateText(top.tariff.validUntil) : '');
  if (top.tariff.risk) detail.textContent += ' · риск бана';
  quick.hidden = false;
  trackEventOnce('payback-calculation');
  $('quickAnswerValue').innerHTML = answerValueHtml(top);
  $('quickAnswerGame').textContent = 'Лучший вариант по ставке — «' + top.game.name + '»';
}

function applyPriceValidation(error) {
  const input = $('accountPrice'), node = $('accountPriceError');
  node.textContent = error;
  node.hidden = !error;
  if (error) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

function bulkResultHtml(result, added, already) {
  let html = '';
  if (result.matches.length) {
    html += `<p><strong>Добавлено: ${added}</strong>${already ? ' · уже выбраны: ' + already : ''} · распознано: ${result.matches.length}.</p>`;
    html += '<ul class="purchase-bulk-list">' + result.matches.map(row => '<li>' + escapeHtml(row.game.name) + '</li>').join('') + '</ul>';
  }
  if (result.unmatched.length) {
    html += `<p><strong>Не найдено: ${result.unmatched.length}</strong></p><ul class="purchase-bulk-list">`;
    html += result.unmatched.map(row => '<li>' + escapeHtml(row.input) + (row.suggestions.length ? ' <span class="purchase-bulk-muted">— возможно, ' + row.suggestions.map(escapeHtml).join(' или ') + '</span>' : '') + '</li>').join('');
    html += '</ul>';
  }
  if (result.ambiguous.length) {
    html += `<p><strong>Неоднозначно: ${result.ambiguous.length}</strong></p><ul class="purchase-bulk-list">`;
    html += result.ambiguous.map(row => '<li>' + escapeHtml(row.input) + ' <span class="purchase-bulk-muted">— уточните: ' + row.candidates.map(escapeHtml).join(' или ') + '</span></li>').join('');
    html += '</ul>';
  }
  if (result.duplicates) html += '<p class="purchase-bulk-muted">Повторяющиеся названия пропущены: ' + result.duplicates + '.</p>';
  return html;
}

function addFromBulkList() {
  const text = $('bulkGamesText').value;
  const result = matchGameList(text, state.catalog);
  if (!result.matches.length && !result.unmatched.length && !result.ambiguous.length) {
    $('bulkGamesResult').innerHTML = '<p class="purchase-bulk-error">Вставьте хотя бы одно название игры.</p>';
    return;
  }
  const existing = new Set(state.selectedIds);
  const newIds = [...new Set(result.matches.map(row => row.game.id).filter(id => !existing.has(id)))];
  state.selectedIds = [...new Set([...state.selectedIds, ...result.matches.map(row => row.game.id)])];
  persist();
  renderAll();
  if(newIds.length) trackEvent('payback-bulk-import');
  $('bulkGamesResult').innerHTML = bulkResultHtml(result, newIds.length, result.matches.length - newIds.length);
  $('liveStatus').textContent = 'Из списка добавлено игр: ' + newIds.length + '.';
}

function renderResults() {
  if (!state.tariffs || !state.steam) return;
  const { value: price, error } = validatePrice(state.priceText);
  applyPriceValidation(error);
  const games = state.selectedIds.map(id => state.games.get(id)).filter(Boolean);
  const view = buildPurchaseView(games, price, state.tariffs, state.steam, new Date());
  renderAnswer(view, price, error);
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
    const more = event.target.closest?.('[data-more-games]');
    if (more) {
      const results = $('gamePickerResults');
      const scroll = results.scrollTop;
      state.pickerLimit += PICKER_STEP;
      renderPicker();
      results.scrollTop = scroll;
      return;
    }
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
  $('gamePickerSearch').addEventListener('input', event => { state.query = event.target.value; state.pickerLimit = DEFAULT_PICKER_LIMIT; renderPicker(); });
  $('clearSelection').addEventListener('click', () => {
    state.selectedIds = []; state.priceText = ''; state.query = ''; state.pickerLimit = DEFAULT_PICKER_LIMIT;
    $('accountPrice').value = ''; $('gamePickerSearch').value = '';
    persist(); renderAll(); $('liveStatus').textContent = 'Расчёт сброшен.';
  });
  const bulkDialog = $('bulkGamesDialog');
  $('bulkOpen').addEventListener('click', () => {
    bulkDialog.showModal();
    $('bulkGamesText').focus();
  });
  bulkDialog.addEventListener('click', event => { if (event.target === bulkDialog) bulkDialog.close(); });
  bulkDialog.querySelectorAll('[data-close-bulk]').forEach(button => button.addEventListener('click', () => bulkDialog.close()));
  $('bulkGamesSubmit').addEventListener('click', addFromBulkList);
}

async function boot() {
  try {
    const [market, tariffs, steam] = await Promise.all([
      fetch('../market/data/market.json?v=3', { cache: 'no-store' }).then(response => { if (!response.ok) throw new Error('market ' + response.status); return response.json(); }),
      fetch('../market/data/tariffs.json?v=3', { cache: 'no-store' }).then(response => { if (!response.ok) throw new Error('tariffs ' + response.status); return response.json(); }),
      fetch('../market/data/steam-prices.json?v=3', { cache: 'no-store' }).then(response => { if (!response.ok) throw new Error('steam ' + response.status); return response.json(); }),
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
