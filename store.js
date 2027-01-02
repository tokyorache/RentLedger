// Состояние приложения, миграция из localStorage, карантин и запись через IndexedDB.
import core from './core.js?v=12';
import {ledgerDatabase, RevisionConflict} from './ledger-db.js?v=1';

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
      try { localStorage.setItem(LOCK_KEY, JSON.stringify({ owner, expires: Date.now() + 5000 })); }
      catch { return localQueue(task); }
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
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    return withLocalStorageLease(task);
  }
  return localQueue(task);
}

function localQueue(task) {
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
function loadLegacyState() {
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
    recoverHistory(warnings);
  } else {
    warnings.push('Локальные данные прочитаны не полностью. Сохранение и экспорт остановлены до успешной перезагрузки.');
  }
  state.storageWarnings = warnings;
  return warnings;
}

// RC9 uses IndexedDB for live data. The old synchronous writer remains for
// legacy recovery and compatibility tests. A failed open never enables it.
let ledger = null;
let head = null;
const MIGRATION_KEY = 'rl-ledger-origin-v1';
const SIGNAL_KEY = 'rl-ledger-change-v1';
ACCOUNT_STORAGE_KEYS.push(MIGRATION_KEY, SIGNAL_KEY);
const newRevision = () => globalThis.crypto?.randomUUID?.() ||
  Date.now().toString(36) + Math.random().toString(36).slice(2);
const storageMessage = error => error?.name === 'QuotaExceededError'
  ? 'Недостаточно места в хранилище браузера. Изменения не сохранены.'
  : (error?.message || 'Ошибка локального хранилища.');

function blockStorage(error) {
  storageBlocked = true;
  const message = storageMessage(error) + ' Запись остановлена. В резервных копиях можно проверить IndexedDB и скачать её данные отдельно.';
  state.storageWarnings = [message];
  return state.storageWarnings;
}

function validateLedger(data) {
  if (!Array.isArray(data.importLog) || !data.accountCosts || Array.isArray(data.accountCosts) || typeof data.accountCosts !== 'object') {
    throw new Error('Не найдены журнал или данные о затратах.');
  }
  const check = core.validateBackup({...data, format:'rg-analytics-backup', version:1});
  if (!check.ok) throw new Error('Проверка данных не пройдена. ' + check.errors.slice(0, 2).join(' '));
  // Keep the source text and history intact. Only fill the numeric counterparts
  // validated by the v1 reader, never substitute normalized costs or sessions.
  data.finance = check.value.finance;
}

// Never export the in-memory fallback or combine divergent legacy/IDB sources.
// A single read transaction captures a complete committed generation.
export async function readRecoveryLedger() {
  if (!ledger || !isStorageBlocked()) throw new Error('Аварийный экспорт недоступен.');
  const record = await ledger.read();
  if (!record) throw new Error('Сохранённая база IndexedDB не найдена.');
  validateLedger(record.data);
  const current = await ledger.revision();
  if (current.originId !== record.head.originId || current.revision !== record.head.revision) {
    throw new RevisionConflict();
  }
  return record.data;
}

function legacyUnchanged(meta) {
  return (localStorage.getItem(REVISION_KEY) || '0') === meta.legacyRevision &&
    localStorage.getItem(RESTORE_JOURNAL_KEY) === null;
}

async function loadLedger(factory) {
  storageBlocked = true;
  try {
    ledger = ledgerDatabase(factory);
    let record = await ledger.read();
    const marker = localStorage.getItem(MIGRATION_KEY);
    let warnings = [];
    if (!record) {
      // Losing IndexedDB must not silently resurrect an obsolete RC8 copy.
      if (marker !== null || head) throw new Error('Основная база IndexedDB не найдена. Старая копия не загружена.');
      warnings = loadLegacyState();
      if (isStorageBlocked() || pendingQuarantine.size) {
        return blockStorage(new Error(warnings.join(' ') || 'Не удалось прочитать исходную базу.'));
      }
      storageBlocked = true;
      const {sessions, finance, importLog, accountCosts, revision} = state;
      const data = {sessions, finance, importLog, accountCosts};
      validateLedger(data);
      const initial = {schema:1, originId:newRevision(), legacyRevision:revision, revision};
      try { await ledger.write(null, initial, data); }
      catch (error) {
        if (!(error instanceof RevisionConflict)) throw error;
        // A second tab may have completed the same migration first.
      }
      record = await ledger.read();
      if (!record) throw new Error('Не удалось проверить перенос в IndexedDB.');
    }
    const {head:meta, data} = record;
    if (marker !== null && marker !== meta.originId) throw new Error('Открыта другая база IndexedDB.');
    validateLedger(data);
    if (!legacyUnchanged(meta)) throw new Error('Данные изменены в старой версии RentLedger. Закройте её и проверьте копии обеих версий.');
    // Only mark a migration after reading its committed contents back.
    // The source is frozen in place, never used as a fallback on IDB errors.
    if (marker === null) localStorage.setItem(MIGRATION_KEY, meta.originId);
    head = meta;
    readFailureKeys.clear();
    pendingQuarantine.clear();
    Object.assign(state, data, {revision:meta.revision, storageWarnings:warnings});
    savedSessionsSnapshot = savedFinanceSnapshot = '[]';
    storageBlocked = false;
    await expireHistory();
    return state.storageWarnings;
  } catch (error) { return blockStorage(error); }
}

export function loadState(factory) {
  return typeof window !== 'undefined' || factory || ledger ? loadLedger(factory) : loadLegacyState();
}

function conflict() {
  if (reportStorageConflict) reportStorageConflict();
  else reportStorageProblem('Данные изменены в другой вкладке — обновите страницу.');
  return false;
}

// Compare the durable head before expensive snapshots/exports. The write
// transaction repeats this check atomically, including after any await.
export async function verifyRevision() {
  if (!checkRevision()) return false;
  if (!ledger) return true;
  try {
    const current = await ledger.revision();
    return current.originId === head.originId && current.revision === state.revision || conflict();
  } catch (error) {
    reportStorageProblem(blockStorage(error)[0]);
    return false;
  }
}

async function commitLedger(changes,expectedRevision=state.revision,snapshot) {
  if (isStorageBlocked() || !checkRevision()) throw new Error('Сохранение недоступно. Проверьте актуальные данные.');
  const next = {...head, revision:newRevision()};
  // Retain a receipt across unrelated edits until another snapshot supersedes it.
  if(snapshot?.token){
    next.snapshotToken=snapshot.token;
    next.snapshotStage=snapshot.stage;
  }
  // The original dialog revision is compared with the durable head inside readwrite.
  try { await ledger.write({...head,revision:expectedRevision}, next, changes); }
  catch (error) {
    if (error instanceof RevisionConflict) conflict();
    throw error;
  }
  head = next;
  Object.assign(state, changes, {revision:next.revision});
  // Best effort only. The authoritative revision lives in the same transaction.
  try { localStorage.setItem(SIGNAL_KEY, next.revision); } catch {}
  return true;
}

async function saveLedgerChange(changes, result, expectedRevision,snapshot) {
  try {
    await commitLedger(changes,expectedRevision,snapshot);
    return result;
  } catch (error) {
    reportStorageProblem(storageMessage(error));
    return false;
  }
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
export function checkRevision() {
  if (ledger) {
    if (isStorageBlocked() || !head) return false;
    try {
      if (localStorage.getItem(MIGRATION_KEY) !== head.originId || !legacyUnchanged(head)) {
        throw new Error('Изменилась исходная база. Проверьте данные в других окнах RentLedger.');
      }
      return true;
    } catch (error) {
      reportStorageProblem(blockStorage(error)[0]);
      return false;
    }
  }
  // A crashed tab can leave a partly restored database with the old revision.
  // Never overwrite the recovery journal before loadState has processed it.
  if (safeGet(RESTORE_JOURNAL_KEY) !== null || readFailureKeys.has(RESTORE_JOURNAL_KEY)) {
    storageBlocked = true;
    reportStorageProblem('Не завершено восстановление данных. Перезагрузите страницу перед продолжением.');
    return false;
  }
  const current = currentRevision();
  if (current !== null && state.revision === current) return true;
  if (reportStorageConflict) reportStorageConflict();
  else reportStorageProblem('Данные изменены в другой вкладке — обновите страницу.');
  return false;
}

export function saveSessions() {
  if (ledger) throw new Error('Для IndexedDB требуется запись вместе с журналом.');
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
  if (ledger) throw new Error('Для IndexedDB требуется запись вместе с журналом.');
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
  if (ledger) throw new Error('Для IndexedDB требуется запись вместе с журналом.');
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
  if (ledger) throw new Error('Для IndexedDB требуется запись вместе с журналом.');
  if (isStorageBlocked()) { reportStorageProblem('Сохранение журнала изменений остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.'); return false; }
  if (!flushPendingQuarantine('import-log')) return false;
  if (!checkRevision()) return false;
  const nextLog = retainHistory([entry, ...state.importLog]);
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
  if (!['delete', 'restore', 'edit'].includes(action)) return false;
  const total = Number(count);
  if (!type || !Number.isFinite(total) || total < 1) return false;
  return appendLogEntry({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    type, importedAt: new Date().toISOString(), action, total, added: 0, duplicates: 0, errors: 0
  });
}

// A compact, deterministic content checksum (not a cryptographic security
// boundary). Sorted keys make it independent of JSON property order.
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
    .filter(k => value[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
export function historySignature(value) {
  const raw = canonical(value);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < raw.length; i++) {
    a = Math.imul(a ^ raw.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ raw.charCodeAt(i);
  }
  return raw.length + ':' + (a >>> 0).toString(16) + ':' + (b >>> 0).toString(16);
}
export const TRASH_TTL = 30 * 24 * 60 * 60 * 1000;
const retainHistory = log => { let legacy = 0; return log.filter(e => e.detail || ++legacy <= 100); };
const isTrash = e => ['delete','rollback'].includes(e.detail?.kind);
function pruneHistory(log, now) {
  return log.map(e => isTrash(e) && !e.detail.pending && !e.detail.expired &&
    now >= Date.parse(e.importedAt) + TRASH_TTL
    ? {...e, detail:{...e.detail, removed:[], financeOrder:undefined, expired:true}} : e);
}
export function historyForBackup(log=state.importLog,now=Date.now()) { return pruneHistory(log,now); }
function persistHistory(log) {
  if (!flushPendingQuarantine('import-log') || !writeRaw(IMPORT_LOG_KEY, JSON.stringify(log))) return false;
  state.importLog = log;
  return true;
}
export function expireHistory(now = Date.now()) {
  if (isStorageBlocked() || !checkRevision()) return false;
  const next = pruneHistory(state.importLog, now);
  if (next.every((e,i) => e === state.importLog[i])) return true;
  if (ledger) return saveLedgerChange({importLog:next}, true);
  return bumpRevision() && persistHistory(next);
}
// The pending record is written before the data. A crash can therefore be
// resolved against the before/after checksums, without copying the database.
function recoverHistory(warnings) {
  if (pendingQuarantine.has('import-log')) return;
  const pending = state.importLog.filter(e => e.detail?.pending);
  if (pending.length > 1 || (pending.length && warnings.length)) {
    storageBlocked = true; warnings.push('Не удалось проверить прерванное изменение. Сохранение остановлено.'); return;
  }
  let next = state.importLog;
  if (pending.length) {
    const e = pending[0], d = e.detail, actual = historySignature(state[d.field]);
    if (actual === d.pending.after) {
      const {pending:_, ...detail} = d;
      next = next.map(x => x === e ? {...e,detail} : x);
    } else if (actual === d.pending.before) next = next.filter(x => x !== e);
    else { storageBlocked = true; warnings.push('Прерванное изменение не совпадает с текущими данными. Сохранение остановлено.'); return; }
    warnings.push('Журнал прерванного изменения восстановлен.');
  }
  next = pruneHistory(next, Date.now());
  if (next.length !== state.importLog.length || !next.every((e,i) => e === state.importLog[i])) {
    if (!bumpRevision() || !persistHistory(next)) {
      storageBlocked = true; warnings.push('Не удалось завершить восстановление журнала. Перезагрузите страницу.');
    }
  }
}

/** Call within withStorageLock. Returns the durable event or false.
 * Only changed/removed rows and compact checksums for new rows are retained.
 * If writing the pending event fails, no data is changed.
 */
export function saveHistoryChange(field, next, options = {}) {
  if (!['sessions','finance','accountCosts'].includes(field) || isStorageBlocked() || !checkRevision()) return false;
  if(options.expectedRevision!==undefined&&options.expectedRevision!==state.revision)return conflict();
  const before = state[field], kind = options.kind;
  if (options.ref && (state.importLog.some(e=>e.detail?.ref===options.ref) || !state.importLog.some(e=>e.id===options.ref && !e.detail?.pending && !e.detail?.expired && (!isTrash(e) || Date.now()<Date.parse(e.importedAt)+TRASH_TTL)))) return false;
  const beforeSig = historySignature(before), afterSig = historySignature(next);
  if (beforeSig === afterSig) return field === 'accountCosts' ? {noop:true} : false;
  const added = [], removed = [], changed = [], costs = [];
  if (field === 'accountCosts') {
    if (!validateAccountCosts(next).ok) return false;
    for (const account of new Set([...Object.keys(before),...Object.keys(next)])) {
      const a = core.ownValue(before,account) ?? null, b = core.ownValue(next,account) ?? null;
      if (historySignature(a) !== historySignature(b)) costs.push({account,before:a,after:b});
    }
  } else {
    const old = new Map(before.map(r=>[r.id,r])), newer = new Map(next.map(r=>[r.id,r]));
    if (newer.size !== next.length) return false;
    for (const r of next) {
      if (!old.has(r.id)) {
        if ((field==='sessions'?sessionRecordError:financeRecordError)(r)) return false;
        added.push({id:r.id,sig:historySignature(r)});
      }
      else if (historySignature(old.get(r.id)) !== historySignature(r)) changed.push({before:old.get(r.id),after:r,sig:historySignature(r)});
    }
    for (const r of before) if (!newer.has(r.id)) removed.push(r);
  }
  const action = ['import','snap','manual'].includes(kind)?'import':['delete','rollback'].includes(kind)?'delete':kind==='restore'?'restore':'edit';
  const count = added.length + removed.length + changed.length + costs.length;
  const beforeIds=new Set(field==='sessions'?before.map(r=>r.id):[]);
  const minutes = field==='sessions' && ['import','delete','rollback'].includes(kind) ? (kind==='import'?next.filter(r=>!beforeIds.has(r.id)):removed).reduce((n,r)=>n+Number(r.duration),0) : null;
  // v1 extension: keep ID order only for affected groups with timestamp ties.
  const order={};
  if(field==='finance'&&removed.length){
    const affected=new Set(removed.map(r=>core.timestampKey(r.timestamp)));
    const groups=new Map();
    for(const row of before){
      const time=core.timestampKey(row.timestamp);
      if(!affected.has(time))continue;
      if(!groups.has(time))groups.set(time,[]);
      groups.get(time).push(row.id);
    }
    const ties=[...groups.values()].filter(ids=>ids.length>1).flat();
    if(ties.length)order.financeOrder=ties;
  }
  const entry = {
    id:globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2),
    type:options.type || (field==='sessions'?'Сессия':field==='finance'?'Финансы':'Стоимость игр'),
    importedAt:new Date().toISOString(),action,total:options.total??count,added:added.length,
    duplicates:options.duplicates??0,errors:options.errors??0,
    detail:{field,kind,added,removed,changed,costs,...order,...(minutes===null?{}:{minutes}),...(options.ref?{ref:options.ref}:{}),pending:{before:beforeSig,after:afterSig}}
  };
  if (!validateImportLog([entry]).ok) return false;
  const previous = pruneHistory(state.importLog,Date.now());
  if (ledger) {
    const {pending:_, ...detail} = entry.detail;
    const committed = {...entry,detail};
    return saveLedgerChange({[field]:next, importLog:retainHistory([committed,...previous])}, committed, options.expectedRevision,options.snapshot);
  }
  if (!bumpRevision() || !persistHistory(retainHistory([entry,...previous]))) return false;
  let saved;
  if (field === 'accountCosts') saved = saveAccountCosts(next);
  else {
    state[field] = next;
    saved = field === 'sessions' ? saveSessions() : saveFinance();
  }
  if (!saved) {
    if (state.importLog[0]?.id===entry.id && checkRevision() && !persistHistory(previous)) storageBlocked = true;
    return false;
  }
  const {pending:_, ...detail} = entry.detail, committed = {...entry,detail};
  if (!persistHistory([committed,...state.importLog.slice(1)])) {
    storageBlocked = true;
    reportStorageProblem('Данные сохранены. Для завершения журнала перезагрузите страницу.');
  }
  return committed;
}

/**
 * Заменяет всё состояние уже провалидированным бэкапом.
 * Использует журнал транзакции: при обрыве или ошибке загрузки данные откатываются.
 */
export function replaceFromBackup(next, exportedAt, {preserveBackup=false,snapshot,expectedRevision}={}) {
  const nextLog=pruneHistory(next.importLog,Date.now());
  if (isStorageBlocked()) throw new Error('Локальные данные прочитаны не полностью — восстановление отменено. Перезагрузите страницу.');
  if (ledger) {
    const data = {sessions:next.sessions, finance:next.finance, importLog:nextLog, accountCosts:next.accountCosts || {}};
    validateLedger(data);
    return commitLedger(data,expectedRevision,snapshot).then(() => {
      if (!preserveBackup && !markBackupExported(exportedAt || new Date().toISOString())) {
        reportStorageProblem('Копия восстановлена, но не удалось обновить отметку времени.');
      }
    });
  }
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
    localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify(nextLog));
    localStorage.setItem(ACCOUNT_COSTS_KEY, JSON.stringify(next.accountCosts || {}));
    if (!preserveBackup) localStorage.setItem(LAST_BACKUP_KEY, exportedAt || new Date().toISOString());
    for (const [key,value] of [[STORAGE_KEY,next.sessions],[FINANCE_STORAGE_KEY,next.finance],[IMPORT_LOG_KEY,nextLog],[ACCOUNT_COSTS_KEY,next.accountCosts||{}]]) {
      if (localStorage.getItem(key)!==JSON.stringify(value)) throw new Error('Проверка сохранённых данных не пройдена.');
    }
    if (!bumpRevision()) throw new Error('Не удалось сохранить ревизию восстановленных данных.');
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: true }));
    try { localStorage.removeItem(RESTORE_JOURNAL_KEY); } catch (error) {}
  } catch (error) {
    if (restoreAll(previous)) {
      state.revision = previous.revision || '0';
      try { localStorage.removeItem(RESTORE_JOURNAL_KEY); }
      catch {
        storageBlocked = true;
        throw new Error('Данные возвращены, но журнал отката остался. Перезагрузите страницу перед продолжением.');
      }
      throw new Error('Не удалось сохранить восстановленные данные: ' + (error.message || error));
    }
    storageBlocked = true;
    throw new Error('Восстановление не удалось, и автоматический откат тоже. Сохранение остановлено до перезагрузки.');
  }
  state.sessions = next.sessions;
  state.finance = next.finance;
  state.importLog = nextLog;
  state.accountCosts = next.accountCosts || {};
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
}

export function getLastBackupStamp() {
  try { return localStorage.getItem(LAST_BACKUP_KEY); }
  catch (error) { return null; }
}
export function markBackupExported(stamp=new Date().toISOString()) {
  try { localStorage.setItem(LAST_BACKUP_KEY, stamp); return true; } catch (e) { return false; }
}
