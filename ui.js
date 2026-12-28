// Общие UI-примитивы: форматирование, экранные сообщения, сворачивание импорта.

export const privateMode = () => globalThis.document?.documentElement?.hasAttribute?.('data-private') === true;
export const money = value => privateMode() ? '•••• ₽' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(value);
export const usdMoney = value => privateMode() ? '•••• $' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD' }).format(value);

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

export function importStatsText({ recognized = 0, fresh = 0, duplicates = 0, errors = 0 } = {}) {
  return `Распознано: ${recognized} · Новых: ${fresh} · Возможных дубликатов: ${duplicates} · Ошибок: ${errors}`;
}
export function importNotice(kind, title, body) {
  const role=kind==='error'?' role="alert"':kind==='success'?' role="status"':'';
  return '<div class="import-notice import-notice-'+kind+'"'+role+'><strong>'+escapeHtml(title)+'</strong>'+body+'</div>';
}

export function emptyState(title, description = '') {
  return '<span class="empty-title">' + escapeHtml(title) + '</span>' + (description ? '<span class="empty-copy">' + escapeHtml(description) + '</span>' : '');
}

export function pluralRu(n, forms) {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}

const TOAST_MS = 10000;
let toastTimer = null, toastDeadline = 0, toastRemaining = 0, toastActive = false;
const getToast = () => document.getElementById('toast');
function hideToast(){
  const toast=getToast(); if(!toast)return;
  clearTimeout(toastTimer); toastTimer=null; toastActive=false; toastRemaining=0;
  toast.classList.remove('show');
}
function toastPaused(toast){ return toast.matches(':hover') || toast.contains(document.activeElement); }
function pauseToast(){
  if(!toastActive||!toastTimer)return;
  clearTimeout(toastTimer); toastTimer=null;
  toastRemaining=Math.max(0,toastDeadline-Date.now());
}
function resumeToast(){
  const toast=getToast(); if(!toast||!toastActive||toastTimer||toastRemaining<=0||toastPaused(toast))return;
  toastDeadline=Date.now()+toastRemaining; toastTimer=setTimeout(hideToast,toastRemaining);
}
function startToastTimer(ms){
  clearTimeout(toastTimer); toastRemaining=ms; toastDeadline=Date.now()+ms; toastTimer=setTimeout(hideToast,ms);
}
export function showToast(message, actionLabel, action, kind = 'info') {
  const toast = document.getElementById('toast');
  const level = ['info', 'success', 'warning', 'error'].includes(kind) ? kind : 'info';
  toast.dataset.kind = level;
  toast.setAttribute('role', level === 'error' ? 'alert' : 'status');
  toast.setAttribute('aria-live', level === 'error' ? 'assertive' : 'polite');
  toast.replaceChildren(document.createTextNode(message));
  if (actionLabel && action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => { hideToast(); action(); }, { once: true });
    toast.appendChild(btn);
  }
  toast.classList.add('show'); toastActive=true;
  startToastTimer(actionLabel && action ? TOAST_MS : level === 'error' ? 9000 : 6000);
  if(toastPaused(toast))pauseToast();
}
const toastElement=typeof document === 'undefined' ? null : getToast();
if(toastElement){
  toastElement.addEventListener('mouseenter',pauseToast);
  toastElement.addEventListener('mouseleave',resumeToast);
  toastElement.addEventListener('focusin',pauseToast);
  toastElement.addEventListener('focusout',event=>{ if(!toastElement.contains(event.relatedTarget))resumeToast(); });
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
