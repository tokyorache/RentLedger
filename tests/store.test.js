import test from 'node:test';
import assert from 'node:assert/strict';
import { state, loadState, saveSessions, setStorageConflictHandler, getQuarantineEntries, replaceFromBackup, recordImport, recordChange, withStorageLock, isStorageBlocked, hasStorageReadErrors, saveAccountCosts } from '../store.js';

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


test('Graphite: редактирование сессии записывается и читается из журнала',()=>{
 const ls=freshStorage();loadState();
 assert.equal(recordChange('edit','Сессия',1),true);
 assert.equal(JSON.parse(ls.getItem('rg-analytics-import-log'))[0].action,'edit');
 loadState();
 assert.equal(state.importLog[0].action,'edit');
});

test('RL-01: withStorageLock не допускает одновременное выполнение задач', async () => {
  let active = 0, maxActive = 0, release;
  const first = withStorageLock(async () => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise(resolve => { release = resolve; });
    active--;
  });
  const second = withStorageLock(async () => {
    active++; maxActive = Math.max(maxActive, active);
    active--;
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(active, 1);
  release();
  await Promise.all([first, second]);
  assert.equal(maxActive, 1);
});

test('RL-01: ошибка записи ревизии отказ не маскирует и состояние памяти откатывает', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  loadState();
  const originalSet = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    if (key === 'rg-analytics-revision') throw new Error('quota');
    originalSet(key, value);
  };
  state.sessions.push({ ...SESSION, id: 'new' });
  assert.equal(saveSessions(), false);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
  assert.equal(state.sessions.length, 1);
  ls.setItem = originalSet;
  state.sessions.push({ ...SESSION, id: 'new' });
  assert.equal(saveSessions(), true);
});

test('RL-01: конфликт ревизии возвращает состояние памяти к сохранённому снимку', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  loadState();
  ls.setItem('rg-analytics-revision', 'from-other-tab');
  setStorageConflictHandler(() => {});
  state.sessions.push({ ...SESSION, id: 'local' });
  assert.equal(saveSessions(), false);
  assert.equal(state.sessions.length, 1);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
});

test('RL-12: после отказа карантина память соответствует сохранённому массиву, а не пустому', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION, { ...SESSION, id: 'bad', duration: -5 }]));
  const originalSet = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    if (key === 'rg-analytics-quarantine-sessions') throw new Error('quota');
    return originalSet(key, value);
  };
  loadState();
  state.sessions = [];
  assert.equal(saveSessions(), false);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].id, SESSION.id);
  ls.setItem = originalSet;
  assert.equal(saveSessions(), true);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
});

test('RL-11: сохранение стоимостей не обходит незаписанный карантин', () => {
  const ls = freshStorage();
  const raw = JSON.stringify({ demo: { accountCost: 100, games: { ok: 10 } }, broken: { games: { bad: -1 } } });
  ls.setItem('rg-analytics-account-costs', raw);
  const originalSet = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    if (key === 'rg-analytics-quarantine-account-costs') throw new Error('quota');
    return originalSet(key, value);
  };
  loadState();
  const before = JSON.stringify(state.accountCosts);
  assert.equal(saveAccountCosts({ demo: { accountCost: 200, games: { ok: 20 } } }), false);
  assert.equal(JSON.stringify(state.accountCosts), before);
  assert.equal(ls.getItem('rg-analytics-account-costs'), raw);
  ls.setItem = originalSet;
  assert.equal(saveAccountCosts({ demo: { accountCost: 200, games: { ok: 20 } } }), true);
  assert.ok(ls.getItem('rg-analytics-quarantine-account-costs'));
});

test('RL-13: ошибка чтения блокирует сохранение и не превращается в пустую базу', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  loadState();
  const originalGet = ls.getItem.bind(ls);
  ls.getItem = key => {
    if (key === 'rg-analytics-demo-sessions') throw new Error('SecurityError');
    return originalGet(key);
  };
  loadState();
  assert.equal(hasStorageReadErrors(), true);
  assert.equal(isStorageBlocked(), true);
  state.sessions = [];
  assert.equal(saveSessions(), false);
  ls.getItem = originalGet;
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
  loadState();
  assert.equal(hasStorageReadErrors(), false);
  assert.equal(state.sessions.length, 1);
  assert.equal(saveSessions(), true);
});

test('RL-02: повреждённый журнал восстановления блокирует запись до ручного решения', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  ls.setItem('rg-analytics-restore-journal', JSON.stringify({ committed: false, previous: {} }));
  const warnings = loadState();
  assert.ok(warnings.some(w => /повреждённый журнал восстановления/.test(w)));
  assert.equal(isStorageBlocked(), true);
  state.sessions = [];
  assert.equal(saveSessions(), false);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
  assert.ok(ls.getItem('rg-analytics-restore-journal'));
});

test('RL-02: неудачный автоматический откат не открывает запись, успешный повтор — открывает', () => {
  const ls = freshStorage();
  ls.setItem('rg-analytics-demo-sessions', JSON.stringify([SESSION]));
  ls.setItem('rg-analytics-restore-journal', JSON.stringify({
    committed: false,
    previous: { sessions: '[]', finance: '[]', log: '[]', accountCosts: null, backup: null }
  }));
  const originalSet = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    if (key === 'rg-analytics-demo-sessions' && value === '[]') throw new Error('quota');
    return originalSet(key, value);
  };
  loadState();
  assert.equal(isStorageBlocked(), true);
  state.sessions.push({ ...SESSION, id: 'later' });
  assert.equal(saveSessions(), false);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 1);
  ls.setItem = originalSet;
  loadState();
  assert.equal(isStorageBlocked(), false);
  assert.equal(JSON.parse(ls.getItem('rg-analytics-demo-sessions')).length, 0);
  assert.equal(ls.getItem('rg-analytics-restore-journal'), null);
  state.sessions.push(SESSION);
  assert.equal(saveSessions(), true);
});
