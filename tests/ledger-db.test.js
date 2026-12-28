import test from 'node:test';
import assert from 'node:assert/strict';
import {ledgerDatabase, RevisionConflict} from '../ledger-db.js';

// Deterministic request queue for fault injection. Real IndexedDB is exercised
// separately by the loopback browser fixture, including competing connections.
function memoryFactory() {
  const factory = {
    values:new Map(), failAt:null, failCompletion:false,
    open() {
      const request = {result:{close(){},transaction}};
      queueMicrotask(() => request.onsuccess());
      return request;
    }
  };
  function transaction(_, mode) {
    const next = new Map(factory.values), requests = [];
    let aborted = false;
    function enqueue(operation) {
      const request = {};
      requests.push(() => {
        request.result = operation();
        request.onsuccess?.();
      });
      return request;
    }
    const tx = {
      abort() { aborted = true; },
      objectStore() {
        return {
          count:() => enqueue(() => next.size),
          get:key => enqueue(() => structuredClone(next.get(key))),
          put:(value,key) => enqueue(() => {
            if (factory.failAt === key) throw new DOMException('quota','QuotaExceededError');
            next.set(key,structuredClone(value));
          })
        };
      }
    };
    queueMicrotask(() => {
      try {
        while (!aborted && requests.length) requests.shift()();
        if (mode === 'readwrite' && factory.failCompletion) throw new Error('late abort');
      } catch (error) { tx.error = error; aborted = true; }
      if (aborted) tx.onabort();
      else {
        if (mode === 'readwrite') factory.values = next;
        tx.oncomplete();
      }
    });
    return tx;
  }
  return factory;
}

const row = id => ({id,account:'demo',game:'Game',duration:60,startedAt:'2026-01-02 12:00:00'});
const initial = {schema:1,originId:'qa',legacyRevision:'0',revision:'0'};
const data = {sessions:[row('a')],finance:[],accountCosts:{},importLog:[]};
const fresh = async () => {
  const factory = memoryFactory();
  const map = new Map([['rg-analytics-demo-sessions', JSON.stringify(data.sessions)],['rg-analytics-revision','rc8']]);
  globalThis.localStorage = {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
  const store = await import('../store.js?case='+Math.random());
  store.setStorageProblemHandler(()=>{});
  return {factory,map,store,db:ledgerDatabase(factory)};
};

test('RC9: all fields and revision roll back together at every failed write and late abort',async()=>{
  const factory=memoryFactory(),db=ledgerDatabase(factory);
  await db.write(null,initial,data);
  for (const key of ['sessions','finance','importLog','accountCosts','head',null]) {
    factory.failAt=key;
    factory.failCompletion=key===null;
    await assert.rejects(db.write(initial,{...initial,revision:'next'},{...data,sessions:[row('b')]}));
    assert.deepEqual(await db.read(),{head:initial,data});
  }
});

test('RC9: migration and updates reject stale revisions and preserve collection order',async()=>{
  const db=ledgerDatabase(memoryFactory()),next={...initial,revision:'rev2'};
  await db.write(null,initial,data);
  await assert.rejects(db.write(null,initial,data),RevisionConflict);
  await db.write(initial,next,{sessions:[row('z'),row('a')]});
  await assert.rejects(db.write(initial,{...initial,revision:'rev3'},data),RevisionConflict);
  assert.deepEqual((await db.read()).data.sessions.map(r=>r.id),['z','a']);
  assert.deepEqual(await db.revision(),next);
});

test('RC9: migrate once, persist rich history atomically and leave RC8 values unchanged',async()=>{
  const {factory,store,map,db}=await fresh();
  assert.deepEqual(await store.loadState(factory),[]);
  assert.equal(store.state.revision,'rc8');
  assert.deepEqual(store.state.sessions,data.sessions);
  const event=await store.saveHistoryChange('sessions',[row('a'),row('b')],{kind:'import'});
  assert.equal(event.detail.pending,undefined);
  assert.deepEqual((await db.read()).data.importLog,[event]);
  assert.deepEqual(JSON.parse(map.get('rg-analytics-demo-sessions')),data.sessions);
  assert.equal(map.get('rg-analytics-revision'),'rc8');
  assert.equal(map.has('rg-analytics-import-log'),false);
  assert.equal(map.has('rg-analytics-restore-journal'),false);
  await store.loadState(factory);
  assert.equal(store.state.sessions.length,2);
  assert.deepEqual(store.state.importLog,[event]);
  assert.ok(await store.verifyRevision());
});

test('RC9: failed migration never marks success and can be retried from the intact source',async()=>{
  const {factory,store,map,db}=await fresh();
  factory.failAt='finance';
  assert.ok((await store.loadState(factory)).length);
  assert.equal(store.isStorageBlocked(),true);
  assert.equal(map.has('rl-ledger-origin-v1'),false);
  assert.equal(await db.read(),null);
  assert.equal(await store.saveHistoryChange('sessions',[],{kind:'delete'}),false);
  factory.failAt=null;
  assert.deepEqual(await store.loadState(factory),[]);
  assert.deepEqual((await db.read()).data.sessions,data.sessions);
});

test('RC9: losing or damaging the live DB cannot re-import stale legacy rows',async()=>{
  for (const damage of ['missing','partial','invalid','wrong-origin']) {
    const {factory,store,map}=await fresh();
    await store.loadState(factory);
    if (damage==='missing')factory.values.clear();
    if (damage==='partial')factory.values.delete('finance');
    if (damage==='invalid')factory.values.set('sessions','[{}]');
    if (damage==='wrong-origin')map.set('rl-ledger-origin-v1','another');
    const before=structuredClone(factory.values);
    assert.ok((await store.loadState(factory)).length);
    assert.equal(store.isStorageBlocked(),true);
    assert.deepEqual(factory.values,before);
    assert.equal(await store.saveHistoryChange('sessions',[],{kind:'delete'}),false);
  }
});

test('RC9: failed import and full replacement change neither RAM nor durable history or backup stamp',async()=>{
  const {factory,store,db,map}=await fresh();
  await store.loadState(factory);
  const before=await db.read(),ram=structuredClone(store.state);
  factory.failAt='importLog';
  assert.equal(await store.saveHistoryChange('sessions',[row('b')],{kind:'edit'}),false);
  assert.equal(await store.saveHistoryChange('sessions',[row('a'),row('b')],{kind:'import'}),false);
  await assert.rejects(store.replaceFromBackup({...data,sessions:[row('c')]},'2030-01-01'));
  assert.deepEqual(await db.read(),before);
  assert.deepEqual(store.state,ram);
  assert.equal(map.has('rg-analytics-last-backup'),false);
  factory.failAt=null;
  await store.replaceFromBackup({...data,sessions:[row('c')]},null,{preserveBackup:true});
  assert.deepEqual((await db.read()).data.sessions,[row('c')]);
  assert.deepEqual(store.state.sessions,[row('c')]);
});

test('RC9: another writer invalidates an export and a stale save even without a storage signal',async()=>{
  const {factory,store,db}=await fresh();
  await store.loadState(factory);
  const before=await db.read();
  await db.write(before.head,{...before.head,revision:'other'},{sessions:[row('other')]});
  assert.equal(await store.verifyRevision(),false);
  assert.equal(await store.saveHistoryChange('sessions',[],{kind:'delete'}),false);
  assert.deepEqual((await db.read()).data.sessions,[row('other')]);
});

test('RC9: unfinished legacy restore completes before migration, malformed journals block migration',async()=>{
  for (const malformed of [false,true]) {
    const {factory,store,map,db}=await fresh();
    map.set('rg-analytics-restore-journal',malformed?'{}':JSON.stringify({committed:false,previous:{
      sessions:JSON.stringify([row('previous')]),finance:null,log:null,backup:null,revision:'previous'
    }}));
    await store.loadState(factory);
    assert.equal(store.isStorageBlocked(),malformed);
    if(malformed)assert.equal(await db.read(),null);
    else assert.deepEqual((await db.read()).data.sessions,[row('previous')]);
  }
});

test('RC9: denied IndexedDB access blocks writes and never switches to legacy storage',async()=>{
  const {store,map}=await fresh(),before=structuredClone(map);
  const blocked={open(){throw new DOMException('denied','SecurityError');}};
  assert.ok((await store.loadState(blocked)).length);
  assert.equal(store.isStorageBlocked(),true);
  assert.equal(await store.saveHistoryChange('sessions',[],{kind:'delete'}),false);
  assert.deepEqual(map,before);
});

test('RC9: retry after marker quota failure uses the committed copy and does not migrate twice',async()=>{
  const {factory,store,map,db}=await fresh();
  const set=localStorage.setItem;
  localStorage.setItem=(key,value)=>{
    if(key==='rl-ledger-origin-v1')throw new DOMException('quota','QuotaExceededError');
    set(key,value);
  };
  assert.ok((await store.loadState(factory)).length);
  assert.equal(store.isStorageBlocked(),true);
  const committed=await db.read();
  assert.deepEqual(committed.data.sessions,data.sessions);
  localStorage.setItem=set;
  assert.deepEqual(await store.loadState(factory),[]);
  assert.equal(map.get('rl-ledger-origin-v1'),committed.head.originId);
  assert.deepEqual(await db.read(),committed);
});

test('RC9: divergent RC8 writes or a restore journal prevent overwriting either database',async()=>{
  for(const key of ['rg-analytics-revision','rg-analytics-restore-journal']){
    const {factory,store,map,db}=await fresh();
    await store.loadState(factory);
    const before=await db.read();
    map.set(key,'changed');
    assert.equal(await store.verifyRevision(),false);
    assert.ok((await store.loadState(factory)).length);
    assert.equal(store.isStorageBlocked(),true);
    assert.equal(map.get(key),'changed');
    assert.deepEqual(await db.read(),before);
  }
});

test('CR-09 Raw-only legacy finance normalizes on migration and IndexedDB reopen without changing source',async()=>{
 const {store,map,factory,db}=await fresh();
 const {buildFinanceSummary}=await import('../selectors.js');
 const row={id:'f',timestamp:'2026-01-03 10:00:00',description:'Заявка обработана.',amountRaw:'2 676 руб.',quantityRaw:'41 295 мин.',balanceBeforeRaw:'-',balanceAfterRaw:'-'};
 const raw=JSON.stringify([row]);
 map.set('rg-analytics-demo-finance',raw);
 await store.loadState(factory);
 assert.equal(store.isStorageBlocked(),false);
 assert.equal(store.state.finance[0].amount,2676);
 assert.equal((await db.read()).data.finance[0].quantity,41295);
 assert.equal(buildFinanceSummary([],store.state.finance).withdrawnNetRub,2595.72);
 assert.equal(map.get('rg-analytics-demo-finance'),raw);
 factory.values.set('finance',raw);
 await store.loadState(factory);
 assert.equal(store.state.finance[0].amount,2676);
 assert.equal(store.state.finance[0].amountRaw,row.amountRaw);
 assert.equal(map.get('rg-analytics-demo-finance'),raw);
});

test('CR-12: missing migration marker allows read-only recovery of verified IDB after restart',async()=>{
 const {store,map,factory,db}=await fresh();
 const set=localStorage.setItem;
 localStorage.setItem=(k,v)=>{if(k==='rl-ledger-origin-v1')throw new DOMException('quota','QuotaExceededError');set(k,v);};
 await store.loadState(factory);
 const record=await db.read();
 assert.deepEqual(record.data.sessions,data.sessions);
 const next=await import('../store.js?restart='+Math.random());
 await next.loadState(factory);
 assert.ok(next.isStorageBlocked());
 const before=new Map(map);
 assert.equal(typeof next.readRecoveryLedger,'function');
 assert.deepEqual((await next.readRecoveryLedger()).sessions,data.sessions);
 assert.equal(await next.saveHistoryChange('sessions',[],{kind:'delete'}),false);
 assert.deepEqual(await db.read(),record);
 assert.deepEqual(map,before);
 map.set('rg-analytics-revision','different');
 await next.loadState(factory);
 assert.deepEqual((await next.readRecoveryLedger()).sessions,data.sessions);
 assert.equal(map.get('rg-analytics-revision'),'different');
 factory.values.set('finance','[{}]');
 await assert.rejects(next.readRecoveryLedger());
});

test('CR-06: partial writes include unchanged history and UTF-8 bytes before committing a revision',async()=>{
 const factory=memoryFactory(),db=ledgerDatabase(factory);
 // 96 MiB of UTF-8 in the history and another 33 MiB in the incoming field.
 const chunk='я'.repeat(512*1024);
 await db.write(null,initial,{...data,importLog:Array(96).fill(chunk)});
 const before=factory.values;
 await assert.rejects(db.write(initial,{...initial,revision:'next'},{sessions:Array(33).fill(chunk)}),/128 МиБ/);
 assert.equal(factory.values,before);
 assert.deepEqual(await db.revision(),initial);
});
