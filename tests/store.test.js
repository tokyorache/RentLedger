import test from 'node:test';
import assert from 'node:assert/strict';
import { state, loadState, saveSessions, setStorageConflictHandler, getQuarantineEntries, replaceFromBackup, recordImport, recordChange } from '../store.js';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
  clear() { this.map.clear(); }
  get length() { return this.map.size; }
  key(index) { return [...this.map.keys()][index] ?? null; }
}

function freshStorage() { globalThis.localStorage = new MemoryStorage(); return globalThis.localStorage; }
const SESSION = { id: 'ok', startedAt: '2026-12-01 10:00:00', duration: 30, account: 'A', game: 'G' };

test('D-01: повреждённая запись сохраняется в карантине, а не исчезает после сохранения', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION, { ...SESSION, id: 'bad', duration: -5 }]));
  const warnings = loadState();
  assert.equal(state.sessions.length, 1);
  assert.ok(warnings.some(w => /пропущено/.test(w)));
  const quarantine = getQuarantineEntries();
  assert.equal(quarantine.sessions.length, 1);
  assert.equal(JSON.parse(quarantine.sessions[0].raw).length, 2);
  assert.equal(saveSessions(), true);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
  assert.ok(ls.getItem('rg-analytics-quarantine-sessions'));
});

test('D-02: при загрузке дубли id удаляются, исходные данные попадают в карантин', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION, { ...SESSION }, { ...SESSION, id: 'next' }]));
  const warnings = loadState();
  assert.equal(state.sessions.length, 2);
  assert.ok(warnings.some(w => /повторяющимся id/.test(w)));
  assert.ok(ls.getItem('rg-analytics-quarantine-sessions'));
});

test('D-03: устаревшая ревизия не перезаписывает данные из другой вкладки', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  loadState();
  state.sessions.push({ ...SESSION, id: 'second' });
  ls.setItem('rg-analytics-revision', 'changed-by-other-tab');
  let conflicts = 0;
  setStorageConflictHandler(() => conflicts++);
  assert.equal(saveSessions(), false);
  assert.equal(conflicts, 1);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
});

test('BK-02: ошибка записи восстанавливает предыдущие значения и не оставляет журнал', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  ls.setItem('rg-analytics-last-backup', 'old-stamp');
  loadState();
  const original = ls.setItem.bind(ls);
  let failed = false;
  ls.setItem = (key, value) => {
    if (key === 'rg-analytics-demo-finance' && !failed) { failed = true; throw new Error('quota'); }
    original(key, value);
  };
  const next = { sessions: [{ ...SESSION, id: 'restored' }], finance: [], importLog: [], exportedAt: 'new-stamp' };
  assert.throws(() => replaceFromBackup(next, 'new-stamp'), /Не удалось сохранить/);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions'))[0].id, 'ok');
  assert.equal(ls.getItem('rg-analytics-last-backup'), 'old-stamp');
  assert.equal(ls.getItem('rg-analytics-restore-journal'), null);
});

test('BK-02: незавершённый журнал восстановления откатывает прерванную замену при загрузке', () => {
  const ls = freshStorage();
  const previous = { sessions: JSON.stringify([SESSION]), finance: '[]', log: '[]', backup: 'old' };
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([{ ...SESSION, id: 'partial' }]));
  ls.setItem('rg-analytics-restore-journal', JSON.stringify({ previous, committed: false }));
  const warnings = loadState();
  assert.equal(state.sessions[0].id, 'ok');
  assert.equal(ls.getItem('rg-analytics-restore-journal'), null);
  assert.ok(warnings.some(w => /прерванное восстановление/.test(w)));
});

test('BK-01/BK-02: корректный бэкап версии 1 восстанавливается и оставляет новую ревизию', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  loadState();
  const next = { sessions: [{ ...SESSION, id: 'restored' }], finance: [], importLog: [], exportedAt: 'stamp-new' };
  replaceFromBackup(next, 'stamp-new');
  assert.equal(state.sessions[0].id, 'restored');
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions'))[0].id, 'restored');
  assert.equal(ls.getItem('rg-analytics-restore-journal'), null);
  assert.equal(ls.getItem('rg-analytics-last-backup'), 'stamp-new');
  assert.notEqual(state.revision, '0');
});


test('BK-02: при отказе одного ключа отката остальные всё равно восстанавливаются, журнал остаётся', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  ls.setItem('rg-analytics-demo-finance', '[]');
  ls.setItem('rg-analytics-import-log', '[]');
  ls.setItem('rg-analytics-last-backup', 'old-stamp');
  loadState();
  const original = ls.setItem.bind(ls);
  let broke = false, denied = false; const attempted = [];
  ls.setItem = (key, value) => {
    if (!broke && key === 'rg-analytics-demo-finance' && value.includes('new-finance')) { broke = true; throw new Error('quota'); }
    if (broke) {
      attempted.push(key);
      if (key === 'rg-analytics-demo-sessions' && !denied) { denied = true; throw new Error('rollback denied'); }
    }
    original(key, value);
  };
  const next = { sessions: [{ ...SESSION, id: 'new-session' }], finance: [{ id: 'new-finance' }], importLog: [], exportedAt: 'new-stamp' };
  assert.throws(() => replaceFromBackup(next, 'new-stamp'), /откат тоже/);
  assert.deepEqual(attempted, ['rg-analytics-demo-sessions', 'rg-analytics-demo-finance', 'rg-analytics-import-log', 'rg-analytics-last-backup']);
  assert.ok(ls.getItem('rg-analytics-restore-journal'));
});

test('D-01: если карантин не записался, перезапись исходного массива блокируется', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION, { ...SESSION, id: 'bad', duration: -5 }]));
  const original = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    if (key === 'rg-analytics-quarantine-sessions') throw new Error('quota');
    return original(key, value);
  };
  const warnings = loadState();
  assert.ok(warnings.some(w => /карантин/.test(w)));
  assert.equal(saveSessions(), false);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 2);
  ls.setItem = original;
  assert.equal(saveSessions(), true);
  assert.ok(ls.getItem('rg-analytics-quarantine-sessions'));
});

test('D-03: recordImport участвует в ревизии и не пишет журнал при конфликте', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-import-log', '[]');
  loadState();
  assert.equal(recordImport('Сессия', 1, 1, 0), true);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-import-log')).length, 1);
  const rev = state.revision;
  assert.notEqual(rev, '0');
  ls.setItem('rg-analytics-revision', 'changed-by-other-tab');
  let conflicts = 0;
  setStorageConflictHandler(() => conflicts++);
  assert.equal(recordImport('Сессия', 1, 1, 0), false);
  assert.equal(conflicts, 1);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-import-log')).length, 1);
});

test('localStorage.getItem может бросать: loadState не падает и сообщает о недоступности', () => {
  const ls = freshStorage();
  const original = ls.getItem.bind(ls);
  ls.getItem = () => { throw new Error('SecurityError'); };
  assert.doesNotThrow(() => loadState());
  assert.ok(state.storageWarnings.some(w => /Нет доступа к локальному хранилищу/.test(w)));
  assert.equal(state.sessions.length, 0);
  ls.getItem = original;
});


test('D-04: recordChange пишет удаление и восстановление в журнал изменений', () => {
 const ls = freshStorage();
 ls.setItem('rg-analytics-import-log', '[]');
 loadState();
 assert.equal(recordChange('delete', 'Сессия', 2), true);
 let log = JSON.parse(ls.getItem('rg-analytics-import-log'));
 assert.equal(log.length, 1);
 assert.equal(log[0].action, 'delete');
 assert.equal(log[0].type, 'Сессия');
 assert.equal(log[0].total, 2);
 assert.equal(recordChange('restore', 'Финансы', 1), true);
 log = JSON.parse(ls.getItem('rg-analytics-import-log'));
 assert.equal(log.length, 2);
 assert.equal(log[0].action, 'restore');
 assert.equal(log[0].type, 'Финансы');
 assert.equal(recordChange('oops', 'Сессия', 1), false);
 assert.equal(JSON.parse(ls.getItem('rg-analytics-import-log')).length, 2);
});
