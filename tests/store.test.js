import test from 'node:test';
import assert from 'node:assert/strict';
import { state, loadState, saveSessions, setStorageConflictHandler, getQuarantineEntries, replaceFromBackup } from '../store.js';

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
