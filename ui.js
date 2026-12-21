// Общие UI-примитивы: форматирование, экранные сообщения, сворачивание импорта.

export const money = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(value);
export const usdMoney = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD' }).format(value);

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

export function pluralRu(n, forms) {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}

let toastTimer;
export function showToast(message, actionLabel, action) {
  const toast = document.getElementById('toast');
  toast.replaceChildren(document.createTextNode(message));
  if (actionLabel && action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => { toast.classList.remove('show'); action(); }, { once: true });
    toast.appendChild(btn);
  }
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4200);
}

export function setImportCollapsed(cardId, collapsed) {
  const card = document.getElementById(cardId); if (!card) return;
  card.classList.toggle('is-collapsed', collapsed);
  const btn = card.querySelector('.import-toggle');
  if (btn) { btn.textContent = collapsed ? 'Развернуть' : 'Свернуть'; btn.setAttribute('aria-expanded', String(!collapsed)); }
}

export function initImportCards(sessionsCount, financeCount) {
  for (const [cardId, hasData] of [['bulkImportCard', sessionsCount > 0], ['financeImportCard', financeCount > 0]]) {
    const card = document.getElementById(cardId); if (!card) continue;
    setImportCollapsed(cardId, hasData);
    card.querySelector('.import-toggle')?.addEventListener('click', () => setImportCollapsed(cardId, !card.classList.contains('is-collapsed')));
  }
}
