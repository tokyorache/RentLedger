// Слой хранения: единственное место, которое знает про localStorage и снимки состояния.
import core from './core.js';

const { validateImportLog, sessionRecordError, financeRecordError } = core;

// Исторические имена ключей оставлены для совместимости с уже сохранёнными данными.
const STORAGE_KEY = 'rg-analytics-demo-sessions';
const FINANCE_STORAGE_KEY = 'rg-analytics-demo-finance';
const IMPORT_LOG_KEY = 'rg-analytics-import-log';
const LAST_BACKUP_KEY = 'rg-analytics-last-backup';

export const state = {
  sessions: [],
  finance: [],
  importLog: [],
  storageWarnings: []
};

let savedSessionsSnapshot = '[]';
let savedFinanceSnapshot = '[]';
let reportStorageProblem = message => console.error(message);

export function setStorageProblemHandler(handler) { reportStorageProblem = handler; }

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
    if (!check.ok) { warnings.push('Журнал импорта: повреждённые записи исключены'); return check.value || []; }
    return check.value;
  } catch (error) { warnings.push('Журнал импорта: повреждённый JSON'); return []; }
}

function loadStoredArray(key, label, validator, warnings) {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch (error) { warnings.push(label + ': повреждённый JSON, данные не загружены'); return []; }
  if (!Array.isArray(parsed)) { warnings.push(label + ': ожидался массив, данные не загружены'); return []; }
  const good = []; let skipped = 0;
  for (const item of parsed) {
    if (validator(item)) skipped++; else good.push(item);
  }
  if (skipped) warnings.push(label + ': пропущено некорректных записей — ' + skipped);
  return good;
}

/** Читает всё состояние из localStorage. Вызывается один раз при старте приложения. */
export function loadState() {
  const warnings = [];
  state.importLog = loadStoredImportLog(warnings);
  state.finance = loadStoredArray(FINANCE_STORAGE_KEY, 'Финансовые операции', financeRecordError, warnings);
  state.sessions = loadStoredArray(STORAGE_KEY, 'Сессии', sessionRecordError, warnings);
  state.storageWarnings = warnings;
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
  return warnings;
}

export function saveSessions() {
  const json = JSON.stringify(state.sessions);
  try { localStorage.setItem(STORAGE_KEY, json); savedSessionsSnapshot = json; return true; }
  catch (error) {
    reportStorageProblem('Не удалось сохранить сессии: ' + (error.message || error));
    try { state.sessions = JSON.parse(savedSessionsSnapshot); } catch (e) {}
    return false;
  }
}

export function saveFinance() {
  const json = JSON.stringify(state.finance);
  try { localStorage.setItem(FINANCE_STORAGE_KEY, json); savedFinanceSnapshot = json; return true; }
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
 * Атомарно заменяет всё состояние данными уже провалидированного бэкапа.
 * При ошибке записи возвращает localStorage в исходное состояние и выбрасывает Error.
 */
export function replaceFromBackup(next, exportedAt) {
  const previous = {
    sessions: localStorage.getItem(STORAGE_KEY),
    finance: localStorage.getItem(FINANCE_STORAGE_KEY),
    log: localStorage.getItem(IMPORT_LOG_KEY),
    backup: localStorage.getItem(LAST_BACKUP_KEY)
  };
  const restoreValue = (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch (e) {} };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.sessions));
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(next.finance));
    localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify(next.importLog));
    localStorage.setItem(LAST_BACKUP_KEY, exportedAt || new Date().toISOString());
  } catch (error) {
    restoreValue(STORAGE_KEY, previous.sessions);
    restoreValue(FINANCE_STORAGE_KEY, previous.finance);
    restoreValue(IMPORT_LOG_KEY, previous.log);
    restoreValue(LAST_BACKUP_KEY, previous.backup);
    throw new Error('Не удалось сохранить восстановленные данные: ' + (error.message || error));
  }
  state.sessions = next.sessions;
  state.finance = next.finance;
  state.importLog = next.importLog;
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
}

export function getLastBackupStamp() { return localStorage.getItem(LAST_BACKUP_KEY); }
export function markBackupExported() {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (e) {}
}
