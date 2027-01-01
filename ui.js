// Общие UI-примитивы: форматирование, экранные сообщения, сворачивание импорта.

export const money = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(value);
export const usdMoney = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD' }).format(value);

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

const feedbackPaths = {
  info:'M12 11v6m0-10h.01',
  success:'m7 12 3 3 7-7',
  warning:'M12 7v6m0 4h.01',
  error:'m8 8 8 8m0-8-8 8'
};
export function feedbackIcon(kind='info') {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="'+(feedbackPaths[kind]||feedbackPaths.info)+'"/></svg>';
}

// The native dialog supplies keyboard trapping, Escape and modal semantics.
export function confirmAction({title, description='', confirmLabel='Подтвердить', destructive=false}) {
  const opener=document.activeElement;
  const dialog=document.createElement('dialog');
  dialog.className='g-dialog g-confirm';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<form method="dialog"><h2></h2><p></p><div class="g-confirm-actions"><button value="cancel" autofocus>Отмена</button><button value="confirm"></button></div></form>';
  dialog.querySelector('h2').textContent=title;
  const copy=dialog.querySelector('p');copy.textContent=description;copy.hidden=!description;
  if(description){copy.id='g-confirm-description';dialog.setAttribute('aria-describedby',copy.id);}
  const yes=dialog.querySelector('[value=confirm]');yes.textContent=confirmLabel;yes.classList.toggle('destructive-confirm',destructive);
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      const approved=dialog.returnValue==='confirm';
      dialog.remove();
      if(opener?.isConnected)opener.focus({preventScroll:true});
      resolve(approved);
    },{once:true});
    dialog.showModal();
  });
}

const TOAST_MS = 10000;
let toastTimer = null, toastDeadline = 0, toastRemaining = 0, toastActive = false;
const getToast = () => document.getElementById('toast');
function hideToast(){
  const toast=getToast(); if(!toast)return;
  clearTimeout(toastTimer); toastTimer=null; toastActive=false; toastRemaining=0;
  toast.classList.remove('show');
  toast.inert=true;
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
  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.innerHTML = feedbackIcon(level);
  const copy = document.createElement('span');
  copy.className = 'toast-message';
  copy.textContent = message;
  toast.inert=false;
  toast.replaceChildren(icon, copy);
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
  toastElement.addEventListener('focusout',event=>{ if(!toastElement.contains(event.relatedTarget))queueMicrotask(resumeToast); });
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
