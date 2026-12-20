// Слой хранения: единственное место, которое знает про localStorage, карантин и снимки состояния.
import core from './core.js';

const { validateImportLog, sessionRecordError, financeRecordError } = core;

// Исторические имена ключей оставлены для совместимости с уже сохранёнными данными.
const STORAGE_KEY = 'rg-analytics-demo-sessions';
const FINANCE_STORAGE_KEY = 'rg-analytics-demo-finance';
const IMPORT_LOG_KEY = 'rg-analytics-import-log';
const LAST_BACKUP_KEY = 'rg-analytics-last-backup';
const REVISION_KEY = 'rg-analytics-revision';
const RESTORE_JOURNAL_KEY = 'rg-analytics-restore-journal';
const QUARANTINE_PREFIX = 'rg-analytics-quarantine-';
const QUARANTINE_KINDS = ['sessions', 'finance', 'import-log'];

export const ACCOUNT_STORAGE_KEYS = [STORAGE_KEY, FINANCE_STORAGE_KEY, IMPORT_LOG_KEY, REVISION_KEY];

export const state = {
  sessions: [],
  finance: [],
  importLog: [],
  storageWarnings: [],
  revision: '0'
};

let savedSessionsSnapshot = '[]';
let savedFinanceSnapshot = '[]';
let reportStorageProblem = message => console.error(message);
let reportStorageConflict = null;

export function setStorageProblemHandler(handler) { reportStorageProblem = handler; }
export function setStorageConflictHandler(handler) { reportStorageConflict = handler; }

function readQuarantine(kind) {
  try {
    const raw = localStorage.getItem(QUARANTINE_PREFIX + kind);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) { return []; }
}

function quarantineRaw(kind, raw) {
  if (raw === null || raw === undefined) return;
  try {
    const entries = readQuarantine(kind);
    entries.push({ savedAt: new Date().toISOString(), raw: String(raw) });
    if (entries.length > 20) entries.splice(0, entries.length - 20);
    localStorage.setItem(QUARANTINE_PREFIX + kind, JSON.stringify(entries));
  } catch (error) { /* карантин — лучшая попытка; не ломаем загрузку из-за него */ }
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
  const raw = localStorage.getItem(IMPORT_LOG_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    const check = validateImportLog(parsed);
    if (!check.ok) { warnings.push('Журнал импорта: повреждённые записи исключены'); quarantineRaw('import-log', raw); return check.value || []; }
    return check.value;
  } catch (error) { warnings.push('Журнал импорта: повреждённый JSON'); quarantineRaw('import-log', raw); return []; }
}

function loadStoredArray(key, label, validator, warnings, kind) {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch (error) { warnings.push(label + ': повреждённый JSON, данные не загружены'); quarantineRaw(kind, raw); return []; }
  if (!Array.isArray(parsed)) { warnings.push(label + ': ожидался массив, данные не загружены'); quarantineRaw(kind, raw); return []; }
  const good = []; let skipped = 0;
  for (const item of parsed) {
    if (validator(item)) skipped++; else good.push(item);
  }
  if (skipped) { warnings.push(label + ': пропущено некорректных записей — ' + skipped); quarantineRaw(kind, raw); }
  return good;
}

function dedupeById(records, label, warnings, raw, kind) {
  const seen = new Set(), result = []; let dropped = 0;
  for (const record of records) {
    const id = String(record.id);
    if (seen.has(id)) { dropped++; continue; }
    seen.add(id); result.push(record);
  }
  if (dropped) { warnings.push(label + ': пропущено записей с повторяющимся id — ' + dropped); quarantineRaw(kind, raw); }
  return result;
}

function restoreValue(key, value) {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); return true; }
  catch (error) { return false; }
}

/** Завершает или откатывает восстановление, прерванное в другой вкладке/при сбое. */
function recoverInterruptedRestore(warnings) {
  let raw;
  try { raw = localStorage.getItem(RESTORE_JOURNAL_KEY); } catch (error) { return; }
  if (!raw) return;
  let journal;
  try { journal = JSON.parse(raw); } catch (error) { warnings.push('Найден повреждённый журнал восстановления — проверьте данные'); return; }
  if (!journal || (journal.committed !== true && !journal.previous)) { warnings.push('Найден повреждённый журнал восстановления — проверьте данные'); return; }
  if (journal.committed === true) {
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {}
    warnings.push('Восстановление из копии было завершено, журнал очищен');
    return;
  }
  const prev = journal.previous;
  const ok = restoreValue(STORAGE_KEY, prev.sessions) && restoreValue(FINANCE_STORAGE_KEY, prev.finance)
    && restoreValue(IMPORT_LOG_KEY, prev.log) && restoreValue(LAST_BACKUP_KEY, prev.backup);
  if (ok) {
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
  let finance = loadStoredArray(FINANCE_STORAGE_KEY, 'Финансовые операции', financeRecordError, warnings, 'finance');
  let sessions = loadStoredArray(STORAGE_KEY, 'Сессии', sessionRecordError, warnings, 'sessions');
  finance = dedupeById(finance, 'Финансовые операции', warnings, localStorage.getItem(FINANCE_STORAGE_KEY), 'finance');
  sessions = dedupeById(sessions, 'Сессии', warnings, localStorage.getItem(STORAGE_KEY), 'sessions');
  state.finance = finance;
  state.sessions = sessions;
  state.storageWarnings = warnings;
  state.revision = localStorage.getItem(REVISION_KEY) || '0';
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
  return warnings;
}

function currentRevision() { return localStorage.getItem(REVISION_KEY) || '0'; }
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
  if (!checkRevision()) return false;
  const json = JSON.stringify(state.finance);
  try { localStorage.setItem(FINANCE_STORAGE_KEY, json); savedFinanceSnapshot = json; bumpRevision(); return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить финансовые операции: ' + (error.message || error));
    try { state.finance = JSON.parse(savedFinanceSnapshot); } catch (e) {}
    return false;
  }
}

export function recordImport(type, total, added, duplicates, errors = 0) {
  state.importLog.unshift({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    type, importedAt: new Date().toISOString(), total, added, duplicates, errors
  });
  state.importLog = state.importLog.slice(0, 100);
  writeRaw(IMPORT_LOG_KEY, JSON.stringify(state.importLog));
}

/**
 * Заменяет всё состояние уже провалидированным бэкапом.
 * Использует журнал транзакции: при обрыве или ошибке загрузки данные откатываются.
 */
export function replaceFromBackup(next, exportedAt) {
  const previous = {
    sessions: localStorage.getItem(STORAGE_KEY),
    finance: localStorage.getItem(FINANCE_STORAGE_KEY),
    log: localStorage.getItem(IMPORT_LOG_KEY),
    backup: localStorage.getItem(LAST_BACKUP_KEY)
  };
  try {
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: false }));
  } catch (error) {
    throw new Error('Не удалось начать восстановление: ' + (error.message || error));
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.sessions));
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(next.finance));
    localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify(next.importLog));
    localStorage.setItem(LAST_BACKUP_KEY, exportedAt || new Date().toISOString());
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: true }));
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {}
  } catch (error) {
    const restored = restoreValue(STORAGE_KEY, previous.sessions)
      && restoreValue(FINANCE_STORAGE_KEY, previous.finance)
      && restoreValue(IMPORT_LOG_KEY, previous.log)
      && restoreValue(LAST_BACKUP_KEY, previous.backup);
    if (restored) {
      try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (e) {}
      throw new Error('Не удалось сохранить восстановленные данные: ' + (error.message || error));
    }
    throw new Error('Восстановление не удалось, и автоматический откат тоже. Проверьте данные вручную.');
  }
  state.sessions = next.sessions;
  state.finance = next.finance;
  state.importLog = next.importLog;
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
  bumpRevision();
}

export function getLastBackupStamp() { return localStorage.getItem(LAST_BACKUP_KEY); }
export function markBackupExported() {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (e) {}
}
