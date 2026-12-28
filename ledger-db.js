// One atomic unit for the live ledger. Independent of the five safety snapshots.
// Store strings per collection to preserve the v1 JSON semantics and row order.
const DB_NAME = 'rentledger-ledger';
const STORE = 'current';
const FIELDS = ['sessions', 'finance', 'importLog', 'accountCosts'];

// Compact v1 envelope plus the four collection strings. Count UTF-8 bytes,
// including the retained deletion history, before changing the live ledger.
export const MAX_BACKUP_BYTES = 128 * 1024 * 1024;
export function checkBackupSize(bytes) {
  if (bytes > MAX_BACKUP_BYTES) throw new Error('Размер копии превышает ' + MAX_BACKUP_BYTES / (1024*1024) + ' МиБ. Данные не изменены.');
}
const envelopeBytes = JSON.stringify({format:'rg-analytics-backup',version:1,
  exportedAt:'2000-01-01T00:00:00.000Z',sessions:0,finance:0,importLog:0,accountCosts:0}).length - FIELDS.length;
function checkEncoded(strings) {
  // At most three UTF-8 bytes per UTF-16 code unit. Avoid encoding small ledgers twice.
  if (envelopeBytes + strings.reduce((n,s)=>n + s.length * 3, 0) <= MAX_BACKUP_BYTES) return;
  const length = envelopeBytes + strings.reduce((n,s)=>n + s.length, 0);
  checkBackupSize(length); // UTF-8 cannot be shorter. Avoid allocating an oversized blob.
  checkBackupSize(envelopeBytes + new Blob(strings).size);
}

// A restore also retains local history. Check the combined result before
// rotating a safety snapshot, then enforce it again in the write transaction.
export function checkLedgerSize(data) {
  checkEncoded(FIELDS.map(field => JSON.stringify(data[field])));
}

export class RevisionConflict extends Error {
  constructor() { super('Данные изменились в другой вкладке. Повторите действие после обновления.'); }
}

function open(factory) {
  return new Promise((resolve, reject) => {
    if (!factory) throw new Error('В браузере недоступна IndexedDB.');
    const request = factory.open(DB_NAME, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Закройте другие окна RentLedger и повторите открытие.'));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// Never resolve a write on request.success. Quota errors can still abort the
// transaction after all individual requests have reported success.
async function transact(factory, mode, run) {
  const db = await open(factory);
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result, failure;
      const abort = error => {
        failure = error;
        tx.abort();
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('Запись в IndexedDB прервана.'));
      try { run(tx.objectStore(STORE), value => { result = value; }, abort); }
      catch (error) { abort(error); }
    });
  } finally { db.close(); }
}

function validHead(head) {
  return head && head.schema === 1 && typeof head.revision === 'string' && head.revision &&
    typeof head.originId === 'string' && head.originId && typeof head.legacyRevision === 'string';
}

export function ledgerDatabase(factory = globalThis.indexedDB) {
  return {
    read() {
      return transact(factory, 'readonly', (store, done, abort) => {
        const head = store.get('head');
        const parts = FIELDS.map(field => store.get(field));
        const count = store.count();
        count.onsuccess = () => {
          if (!count.result) return done(null);
          try {
            if (!validHead(head.result) || parts.some(p => typeof p.result !== 'string')) {
              throw new Error('База IndexedDB прочитана не полностью.');
            }
            const data = Object.fromEntries(FIELDS.map((field, i) => [field, JSON.parse(parts[i].result)]));
            done({head: head.result, data});
          } catch (error) { abort(error); }
        };
      });
    },
    revision() {
      return transact(factory, 'readonly', (store, done, abort) => {
        const req = store.get('head');
        req.onsuccess = () => validHead(req.result) ? done(req.result) :
          abort(new Error('Не найдена ревизия базы IndexedDB.'));
      });
    },
    // expected === null is valid only for a completely empty database.
    write(expected, head, changes) {
      if (!validHead(head)) throw new Error('Неверная ревизия.');
      const fields = FIELDS.filter(field => Object.hasOwn(changes, field));
      if (!fields.length || (!expected && fields.length !== FIELDS.length)) throw new Error('Неполная запись.');
      const encoded = fields.map(field => [field, JSON.stringify(changes[field])]);
      const missing = FIELDS.filter(field => !Object.hasOwn(changes, field));
      return transact(factory, 'readwrite', (store, done, abort) => {
        const unchanged = missing.map(field => store.get(field));
        const req = expected ? store.get('head') : store.count();
        req.onsuccess = () => {
          const old = req.result;
          if (expected ? !validHead(old) || old.revision !== expected.revision ||
              old.originId !== expected.originId || head.originId !== old.originId : old !== 0) {
            return abort(new RevisionConflict());
          }
          try {
            checkEncoded([...encoded.map(([,json])=>json), ...unchanged.map(r=>r.result)]);
            for (const [field, json] of encoded) store.put(json, field);
            store.put(head, 'head');
            // Verify the exact stored payload while rollback is still possible.
            for (const [field, json] of encoded) {
              const check = store.get(field);
              check.onsuccess = () => {
                if (check.result !== json) abort(new Error('Данные не прошли проверку после записи.'));
              };
            }
            done(head);
          } catch (error) { abort(error); }
        };
      });
    }
  };
}
