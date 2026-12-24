// Слой хранения: единственное место, которое знает про localStorage, карантин и снимки состояния.
import core from './core.js?v=7';

const { validateImportLog, validateAccountCosts, sessionRecordError, financeRecordError } = core;

// Исторические имена ключей оставлены для совместимости с уже сохранёнными данными.
const STORAGE_KEY = 'rg-analytics-demo-sessions';
const FINANCE_STORAGE_KEY = 'rg-analytics-demo-finance';
const IMPORT_LOG_KEY = 'rg-analytics-import-log';
const ACCOUNT_COSTS_KEY = 'rg-analytics-account-costs';
const LAST_BACKUP_KEY = 'rg-analytics-last-backup';
const REVISION_KEY = 'rg-analytics-revision';
const RESTORE_JOURNAL_KEY = 'rg-analytics-restore-journal';
const QUARANTINE_PREFIX = 'rg-analytics-quarantine-';
const QUARANTINE_KINDS = ['sessions', 'finance', 'import-log', 'account-costs'];
const QUARANTINE_LABELS = { sessions: 'Сессии', finance: 'Финансовые операции', 'import-log': 'Журнал изменений', 'account-costs': 'Стоимость игр' };

export const ACCOUNT_STORAGE_KEYS = [STORAGE_KEY, FINANCE_STORAGE_KEY, IMPORT_LOG_KEY, ACCOUNT_COSTS_KEY, REVISION_KEY];

export const state = {
  sessions: [],
  finance: [],
  importLog: [],
  accountCosts: {},
  storageWarnings: [],
  revision: '0'
};

let savedSessionsSnapshot = '[]';
let savedFinanceSnapshot = '[]';
let reportStorageProblem = message => console.error(message);
let reportStorageConflict = null;
const readFailureKeys = new Set();
let storageBlocked = false;
let localLockQueue = Promise.resolve();
const LOCK_KEY = 'rg-analytics-storage-lock';
// Если карантин не записался (например, из-за квоты), исходник храним в памяти
// и блокируем перезапись этого вида данных до успешного сохранения карантина.
const pendingQuarantine = new Map();

export function setStorageProblemHandler(handler) { reportStorageProblem = handler; }
export function setStorageConflictHandler(handler) { reportStorageConflict = handler; }

/**
 * Сериализует изменяющие операции между вкладками. Web Locks доступен во всех
 * современных браузерах; в Node/старом окружении остаётся очередью этого модуля.
 */
function pause(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function withLocalStorageLease(task) {
  const owner = Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  for (;;) {
    let current = null;
    try { current = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null'); } catch (error) {}
    if (!current || !Number.isFinite(Number(current.expires)) || Number(current.expires) < Date.now()) {
      try { localStorage.setItem(LOCK_KEY, JSON.stringify({ owner, expires: Date.now() + 5000 })); } catch (error) {}
      await pause(12 + Math.random() * 15);
      let confirmed = null;
      try { confirmed = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null'); } catch (error) {}
      if (confirmed && confirmed.owner === owner) {
        try { return await task(); }
        finally {
          try {
            const latestLease = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null');
            if (latestLease && latestLease.owner === owner) localStorage.removeItem(LOCK_KEY);
          } catch (error) {}
        }
      }
    }
    await pause(20 + Math.random() * 25);
  }
}

export function withStorageLock(task) {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request('rg-analytics-storage', task);
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof localStorage !== 'undefined') {
    return withLocalStorageLease(task);
  }
  const run = localLockQueue.then(task, task);
  localLockQueue = run.catch(() => {});
  return run;
}

/** После ошибки чтения нельзя сохранять или экспортировать неполную картину. */
export function hasStorageReadErrors() { return readFailureKeys.size > 0; }
export function isStorageBlocked() { return storageBlocked || readFailureKeys.size > 0; }

function safeGet(key, warnings) {
  try { return localStorage.getItem(key); }
  catch (error) {
    readFailureKeys.add(key);
    const message = 'Нет доступа к локальному хранилищу: ' + (error.message || error);
    if (Array.isArray(warnings)) { if (!warnings.includes(message)) warnings.push(message); }
    else reportStorageProblem(message);
    return null;
  }
}

function readQuarantine(kind) {
  try {
    const raw = localStorage.getItem(QUARANTINE_PREFIX + kind);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) { return []; }
}

function quarantineRaw(kind, raw, warnings) {
  if (raw === null || raw === undefined) return true;
  try {
    const entries = readQuarantine(kind);
    entries.push({ savedAt: new Date().toISOString(), raw: String(raw) });
    if (entries.length > 20) entries.splice(0, entries.length - 20);
    localStorage.setItem(QUARANTINE_PREFIX + kind, JSON.stringify(entries));
    pendingQuarantine.delete(kind);
    return true;
  } catch (error) {
    pendingQuarantine.set(kind, String(raw));
    const message = QUARANTINE_LABELS[kind] + ': не удалось сохранить исходные данные в карантин. ' +
      'Обычное сохранение этих данных остановлено — освободите место в браузере или скачайте резервную копию.';
    if (Array.isArray(warnings)) { if (!warnings.includes(message)) warnings.push(message); }
    else reportStorageProblem(message);
    return false;
  }
}

function flushPendingQuarantine(kind) {
  const raw = pendingQuarantine.get(kind);
  if (raw === undefined) return true;
  return quarantineRaw(kind, raw);
}

export function getQuarantineEntries() {
  const result = {};
  for (const kind of QUARANTINE_KINDS) {
    const entries = readQuarantine(kind);
    if (entries.length) result[kind] = entries;
  }
  return result;
}

function writeRaw(key, value) {
  try { localStorage.setItem(key, value); return true; }
  catch (error) { reportStorageProblem('Не удалось сохранить данные: ' + (error.message || error)); return false; }
}

function loadStoredImportLog(warnings) {
  const raw = safeGet(IMPORT_LOG_KEY, warnings);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    const check = validateImportLog(parsed);
    if (!check.ok) { warnings.push('Журнал изменений: повреждённые записи исключены'); quarantineRaw('import-log', raw, warnings); return check.value || []; }
    return check.value;
  } catch (error) { warnings.push('Журнал изменений: повреждённый JSON'); quarantineRaw('import-log', raw, warnings); return []; }
}

function loadStoredAccountCosts(warnings) {
  const raw = safeGet(ACCOUNT_COSTS_KEY, warnings);
  if (raw === null) return {};
  try {
    const check = validateAccountCosts(JSON.parse(raw));
    if (!check.ok) {
      warnings.push('Стоимость игр: некорректные записи исключены');
      quarantineRaw('account-costs', raw, warnings);
    }
    return check.value;
  } catch (error) {
    warnings.push('Стоимость игр: повреждённый JSON, данные не загружены');
    quarantineRaw('account-costs', raw, warnings);
    return {};
  }
}

function loadStoredArray(key, label, validator, warnings, kind) {
  const raw = safeGet(key, warnings);
  if (raw === null) return [];
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch (error) { warnings.push(label + ': повреждённый JSON, данные не загружены'); quarantineRaw(kind, raw, warnings); return []; }
  if (!Array.isArray(parsed)) { warnings.push(label + ': ожидался массив, данные не загружены'); quarantineRaw(kind, raw, warnings); return []; }
  const good = []; let skipped = 0;
  for (const item of parsed) {
    if (validator(item)) skipped++; else good.push(item);
  }
  if (skipped) { warnings.push(label + ': пропущено некорректных записей — ' + skipped); quarantineRaw(kind, raw, warnings); }
  return good;
}

function dedupeById(records, label, warnings, raw, kind) {
  const seen = new Set(), result = []; let dropped = 0;
  for (const record of records) {
    const id = String(record.id);
    if (seen.has(id)) { dropped++; continue; }
    seen.add(id); result.push(record);
  }
  if (dropped) { warnings.push(label + ': пропущено записей с повторяющимся id — ' + dropped); quarantineRaw(kind, raw, warnings); }
  return result;
}

function restoreValue(key, value) {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); return true; }
  catch (error) { return false; }
}

// Все ключи восстанавливаются независимо: ошибка одного не отменяет попытки для остальных.
function restoreAll(previous) {
  const results = [
    restoreValue(STORAGE_KEY, previous.sessions),
    restoreValue(FINANCE_STORAGE_KEY, previous.finance),
    restoreValue(IMPORT_LOG_KEY, previous.log),
    restoreValue(ACCOUNT_COSTS_KEY, previous.accountCosts ?? null),
    restoreValue(LAST_BACKUP_KEY, previous.backup)
  ];
  if (Object.hasOwn(previous, 'revision')) results.push(restoreValue(REVISION_KEY, previous.revision));
  return results.every(Boolean);
}

function validRestoreJournal(journal) {
  if (!journal || typeof journal !== 'object' || typeof journal.committed !== 'boolean') return false;
  if (journal.committed === true) return true;
  const previous = journal.previous;
  if (!previous || typeof previous !== 'object') return false;
  for (const field of ['sessions', 'finance', 'log', 'backup']) {
    if (!(previous[field] === null || typeof previous[field] === 'string')) return false;
  }
  for (const field of ['accountCosts', 'revision']) {
    if (previous[field] !== undefined && previous[field] !== null && typeof previous[field] !== 'string') return false;
  }
  return true;
}

/** Завершает или откатывает восстановление, прерванное в другой вкладке/при сбое. */
function recoverInterruptedRestore(warnings) {
  const raw = safeGet(RESTORE_JOURNAL_KEY, warnings);
  if (!raw) return readFailureKeys.has(RESTORE_JOURNAL_KEY) ? 'blocked' : 'ok';
  let journal;
  try { journal = JSON.parse(raw); } catch (error) { warnings.push('Найден повреждённый журнал восстановления — проверьте данные'); return 'blocked'; }
  if (!validRestoreJournal(journal)) { warnings.push('Найден повреждённый журнал восстановления — проверьте данные'); return 'blocked'; }
  if (journal.committed === true) {
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {
      warnings.push('Не удалось очистить журнал восстановления — изменение данных остановлено до перезагрузки');
      return 'blocked';
    }
    warnings.push('Восстановление из копии было завершено, журнал очищен');
    return 'ok';
  }
  if (restoreAll(journal.previous)) {
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {
      warnings.push('Не удалось очистить журнал отката — изменение данных остановлено до перезагрузки');
      return 'blocked';
    }
    warnings.push('Обнаружено прерванное восстановление — данные возвращены к предыдущему состоянию');
    return 'ok';
  } else {
    warnings.push('Не удалось автоматически откатить прерванное восстановление — проверьте данные');
    return 'blocked';
  }
}

/** Читает всё состояние из localStorage. Вызывается при старте и при событиях storage из других вкладок. */
export function loadState() {
  const warnings = [];
  readFailureKeys.clear();
  storageBlocked = false;
  pendingQuarantine.clear();
  const restoreStatus = recoverInterruptedRestore(warnings);
  state.importLog = loadStoredImportLog(warnings);
  state.accountCosts = loadStoredAccountCosts(warnings);
  let finance = loadStoredArray(FINANCE_STORAGE_KEY, 'Финансовые операции', financeRecordError, warnings, 'finance');
  let sessions = loadStoredArray(STORAGE_KEY, 'Сессии', sessionRecordError, warnings, 'sessions');
  if (!readFailureKeys.has(FINANCE_STORAGE_KEY)) finance = dedupeById(finance, 'Финансовые операции', warnings, safeGet(FINANCE_STORAGE_KEY, warnings), 'finance');
  if (!readFailureKeys.has(STORAGE_KEY)) sessions = dedupeById(sessions, 'Сессии', warnings, safeGet(STORAGE_KEY, warnings), 'sessions');
  state.finance = finance;
  state.sessions = sessions;
  const revision = safeGet(REVISION_KEY, warnings);
  if (revision !== null) state.revision = revision;
  const blocked = restoreStatus === 'blocked' || readFailureKeys.size > 0;
  storageBlocked = blocked;
  if (!blocked) {
    state.revision = revision || '0';
    savedSessionsSnapshot = JSON.stringify(state.sessions);
    savedFinanceSnapshot = JSON.stringify(state.finance);
  } else {
    warnings.push('Локальные данные прочитаны не полностью. Сохранение и экспорт остановлены до успешной перезагрузки.');
  }
  state.storageWarnings = warnings;
  return warnings;
}

function currentRevision() {
  try { return localStorage.getItem(REVISION_KEY) || '0'; }
  catch (error) {
    reportStorageProblem('Не удалось проверить ревизию локальных данных: ' + (error.message || error));
    return null;
  }
}
function bumpRevision() {
  const next = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try { localStorage.setItem(REVISION_KEY, next); state.revision = next; return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить ревизию локальных данных: ' + (error.message || error));
    return false;
  }
}
function checkRevision() {
  const current = currentRevision();
  if (current !== null && state.revision === current) return true;
  if (reportStorageConflict) reportStorageConflict();
  else reportStorageProblem('Данные изменены в другой вкладке — обновите страницу.');
  return false;
}

export function saveSessions() {
  const restore = () => { try { state.sessions = JSON.parse(savedSessionsSnapshot); } catch (error) {} };
  if (isStorageBlocked()) { reportStorageProblem('Сохранение сессий остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.'); restore(); return false; }
  if (!flushPendingQuarantine('sessions')) { restore(); return false; }
  if (!checkRevision()) { restore(); return false; }
  if (!bumpRevision()) { restore(); return false; }
  const json = JSON.stringify(state.sessions);
  try { localStorage.setItem(STORAGE_KEY, json); savedSessionsSnapshot = json; return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить сессии: ' + (error.message || error));
    restore();
    return false;
  }
}

export function saveFinance() {
  const restore = () => { try { state.finance = JSON.parse(savedFinanceSnapshot); } catch (error) {} };
  if (isStorageBlocked()) { reportStorageProblem('Сохранение финансов остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.'); restore(); return false; }
  if (!flushPendingQuarantine('finance')) { restore(); return false; }
  if (!checkRevision()) { restore(); return false; }
  if (!bumpRevision()) { restore(); return false; }
  const json = JSON.stringify(state.finance);
  try { localStorage.setItem(FINANCE_STORAGE_KEY, json); savedFinanceSnapshot = json; return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить финансовые операции: ' + (error.message || error));
    restore();
    return false;
  }
}

export function saveAccountCosts(next) {
  if (isStorageBlocked()) { reportStorageProblem('Сохранение стоимости остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.'); return false; }
  if (!flushPendingQuarantine('account-costs')) return false;
  if (!checkRevision()) return false;
  const json = JSON.stringify(next);
  if (!bumpRevision()) return false;
  if (!writeRaw(ACCOUNT_COSTS_KEY, json)) return false;
  state.accountCosts = next;
  return true;
}

function appendLogEntry(entry) {
  if (isStorageBlocked()) { reportStorageProblem('Сохранение журнала изменений остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.'); return false; }
  if (!flushPendingQuarantine('import-log')) return false;
  if (!checkRevision()) return false;
  const nextLog = [entry, ...state.importLog].slice(0, 100);
  if (!bumpRevision()) return false;
  if (!writeRaw(IMPORT_LOG_KEY, JSON.stringify(nextLog))) return false;
  state.importLog = nextLog;
  return true;
}

export function recordImport(type, total, added, duplicates, errors = 0) {
  return appendLogEntry({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    type, importedAt: new Date().toISOString(), action: 'import', total, added, duplicates, errors
  });
}

export function recordChange(action, type, count = 1) {
  if (action !== 'delete' && action !== 'restore') return false;
  const total = Number(count);
  if (!type || !Number.isFinite(total) || total < 1) return false;
  return appendLogEntry({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    type, importedAt: new Date().toISOString(), action, total, added: 0, duplicates: 0, errors: 0
  });
}

/**
 * Заменяет всё состояние уже провалидированным бэкапом.
 * Использует журнал транзакции: при обрыве или ошибке загрузки данные откатываются.
 */
export function replaceFromBackup(next, exportedAt) {
  if (isStorageBlocked()) throw new Error('Локальные данные прочитаны не полностью — восстановление отменено. Перезагрузите страницу.');
  for (const kind of QUARANTINE_KINDS) {
    if (!flushPendingQuarantine(kind)) throw new Error('Не удалось сохранить карантин исходных данных — восстановление отменено.');
  }
  let previous;
  try {
    previous = {
      sessions: localStorage.getItem(STORAGE_KEY),
      finance: localStorage.getItem(FINANCE_STORAGE_KEY),
      log: localStorage.getItem(IMPORT_LOG_KEY),
      accountCosts: localStorage.getItem(ACCOUNT_COSTS_KEY),
      backup: localStorage.getItem(LAST_BACKUP_KEY),
      revision: localStorage.getItem(REVISION_KEY)
    };
  } catch (error) { throw new Error('Нет доступа к локальному хранилищу: ' + (error.message || error)); }
  if (!checkRevision()) throw new Error('Данные изменены в другой вкладке — восстановление отменено.');
  try {
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: false }));
  } catch (error) {
    throw new Error('Не удалось начать восстановление: ' + (error.message || error));
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.sessions));
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(next.finance));
    localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify(next.importLog));
    localStorage.setItem(ACCOUNT_COSTS_KEY, JSON.stringify(next.accountCosts || {}));
    localStorage.setItem(LAST_BACKUP_KEY, exportedAt || new Date().toISOString());
    if (!bumpRevision()) throw new Error('Не удалось сохранить ревизию восстановленных данных.');
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: true }));
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {}
  } catch (error) {
    if (restoreAll(previous)) {
      try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (e) {}
      throw new Error('Не удалось сохранить восстановленные данные: ' + (error.message || error));
    }
    throw new Error('Восстановление не удалось, и автоматический откат тоже. Проверьте данные вручную.');
  }
  state.sessions = next.sessions;
  state.finance = next.finance;
  state.importLog = next.importLog;
  state.accountCosts = next.accountCosts || {};
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
}

export function getLastBackupStamp() {
  try { return localStorage.getItem(LAST_BACKUP_KEY); }
  catch (error) { return null; }
}
export function markBackupExported() {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (e) {}
}
