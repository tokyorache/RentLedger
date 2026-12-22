// Anonymous usage events for the static RentLedger site. Only fixed event names are sent;
// never pass user-entered values (amounts, accounts, game lists) to this helper.
const EVENT_TITLES = {
  'view-dashboard': 'Открыл раздел «Обзор»',
  'view-accounts': 'Открыл раздел «Аккаунты»',
  'view-sessions': 'Открыл раздел «Сессии»',
  'view-finance': 'Открыл раздел «Финансы»',
  'view-diagnostics': 'Открыл раздел «Сервис»',
  'import-sessions': 'Импортировал сессии',
  'import-finance': 'Импортировал финансы',
  'import-backup': 'Восстановил резервную копию',
  'export-backup': 'Скачал резервную копию',
  'payback-calculation': 'Получил расчёт окупаемости',
  'payback-bulk-import': 'Добавил игры списком',
  'account-costs-saved': 'Сохранил стоимости аккаунта',
};
const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
function disabled() {
  return typeof window === 'undefined' || typeof location === 'undefined'
    || location.protocol === 'file:' || localHosts.has(location.hostname);
}
const queued = [];
const seenOnce = new Set();
let flushTimer = null;

function send(name) {
  if (disabled() || !/^[a-z0-9-]+$/.test(name)) return;
  try {
    window.goatcounter.count({ path: name, title: EVENT_TITLES[name] || name, event: true });
  } catch (error) {}
}
function scheduleFlush() {
  if (flushTimer) return;
  let tries = 0;
  flushTimer = setInterval(() => {
    if (typeof window.goatcounter?.count === 'function') {
      clearInterval(flushTimer); flushTimer = null;
      const pending = queued.splice(0);
      for (const name of pending) send(name);
    } else if (++tries >= 50) {
      clearInterval(flushTimer); flushTimer = null; queued.length = 0;
    }
  }, 200);
}

export function trackEvent(name) {
  if (disabled() || !name) return;
  if (typeof window.goatcounter?.count === 'function') send(name);
  else { queued.push(name); scheduleFlush(); }
}
export function trackEventOnce(name) {
  if (seenOnce.has(name)) return;
  seenOnce.add(name);
  trackEvent(name);
}
