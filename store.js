// Слой хранения: единственное место, которое знает про localStorage, карантин и снимки состояния.
import core from './core.js?v=6';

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
// Если карантин не записался (например, из-за квоты), исходник храним в памяти
// и блокируем перезапись этого вида данных до успешного сохранения карантина.
const pendingQuarantine = new Map();

export function setStorageProblemHandler(handler) { reportStorageProblem = handler; }
export function setStorageConflictHandler(handler) { reportStorageConflict = handler; }

function safeGet(key, warnings) {
  try { return localStorage.getItem(key); }
  catch (error) {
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
  return results.every(Boolean);
}

/** Завершает или откатывает восстановление, прерванное в другой вкладке/при сбое. */
function recoverInterruptedRestore(warnings) {
  const raw = safeGet(RESTORE_JOURNAL_KEY, warnings);
  if (!raw) return;
  let journal;
  try { journal = JSON.parse(raw); } catch (error) { warnings.push('Найден повреждённый журнал восстановления — проверьте данные'); return; }
  if (!journal || (journal.committed !== true && !journal.previous)) { warnings.push('Найден повреждённый журнал восстановления — проверьте данные'); return; }
  if (journal.committed === true) {
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {}
    warnings.push('Восстановление из копии было завершено, журнал очищен');
    return;
  }
  if (restoreAll(journal.previous)) {
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {}
    warnings.push('Обнаружено прерванное восстановление — данные возвращены к предыдущему состоянию');
  } else {
    warnings.push('Не удалось автоматически откатить прерванное восстановление — проверьте данные');
  }
}

/** Читает всё состояние из localStorage. Вызывается при старте и при событиях storage из других вкладок. */
export function loadState() {
  const warnings = [];
  recoverInterruptedRestore(warnings);
  state.importLog = loadStoredImportLog(warnings);
  state.accountCosts = loadStoredAccountCosts(warnings);
  let finance = loadStoredArray(FINANCE_STORAGE_KEY, 'Финансовые операции', financeRecordError, warnings, 'finance');
  let sessions = loadStoredArray(STORAGE_KEY, 'Сессии', sessionRecordError, warnings, 'sessions');
  finance = dedupeById(finance, 'Финансовые операции', warnings, safeGet(FINANCE_STORAGE_KEY, warnings), 'finance');
  sessions = dedupeById(sessions, 'Сессии', warnings, safeGet(STORAGE_KEY, warnings), 'sessions');
  state.finance = finance;
  state.sessions = sessions;
  state.storageWarnings = warnings;
  state.revision = safeGet(REVISION_KEY, warnings) || '0';
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
  return warnings;
}

function currentRevision() {
  try { return localStorage.getItem(REVISION_KEY) || '0'; }
  catch (error) { return state.revision; }
}
function bumpRevision() {
  state.revision = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try { localStorage.setItem(REVISION_KEY, state.revision); } catch (error) {}
}
function checkRevision() {
  if (state.revision === currentRevision()) return true;
  if (reportStorageConflict) reportStorageConflict();
  else reportStorageProblem('Данные изменены в другой вкладке — обновите страницу.');
  return false;
}

export function saveSessions() {
  if (!flushPendingQuarantine('sessions')) return false;
  if (!checkRevision()) return false;
  const json = JSON.stringify(state.sessions);
  try { localStorage.setItem(STORAGE_KEY, json); savedSessionsSnapshot = json; bumpRevision(); return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить сессии: ' + (error.message || error));
    try { state.sessions = JSON.parse(savedSessionsSnapshot); } catch (e) {}
    return false;
  }
}

export function saveFinance() {
  if (!flushPendingQuarantine('finance')) return false;
  if (!checkRevision()) return false;
  const json = JSON.stringify(state.finance);
  try { localStorage.setItem(FINANCE_STORAGE_KEY, json); savedFinanceSnapshot = json; bumpRevision(); return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить финансовые операции: ' + (error.message || error));
    try { state.finance = JSON.parse(savedFinanceSnapshot); } catch (e) {}
    return false;
  }
}

export function saveAccountCosts(next) {
  if (!checkRevision()) return false;
  const previous = state.accountCosts;
  const json = JSON.stringify(next);
  if (!writeRaw(ACCOUNT_COSTS_KEY, json)) { state.accountCosts = previous; return false; }
  state.accountCosts = next;
  bumpRevision();
  return true;
}

function appendLogEntry(entry) {
  if (!flushPendingQuarantine('import-log')) return false;
  if (!checkRevision()) return false;
  const previousLog = state.importLog;
  state.importLog = [entry, ...state.importLog].slice(0, 100);
  if (!writeRaw(IMPORT_LOG_KEY, JSON.stringify(state.importLog))) { state.importLog = previousLog; return false; }
  bumpRevision();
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
      backup: localStorage.getItem(LAST_BACKUP_KEY)
    };
  } catch (error) { throw new Error('Нет доступа к локальному хранилищу: ' + (error.message || error)); }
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
  bumpRevision();
}

export function getLastBackupStamp() {
  try { return localStorage.getItem(LAST_BACKUP_KEY); }
  catch (error) { return null; }
}
export function markBackupExported() {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (e) {}
}
