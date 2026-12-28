import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {state,loadState,saveHistoryChange,checkRevision,isStorageBlocked,replaceFromBackup} from '../store.js?v=13';
import {backupPayload} from '../views/backup-storage.js?v=3';
import {planBackup,restoreGraphiteBackup} from '../views/backup-model.js?v=3';
import {buildFinanceLedger} from '../views/finance-model.js';
import core from '../core.js';
const WAL='rg-analytics-restore-journal',REV='rg-analytics-revision',SESSIONS='rg-analytics-demo-sessions';
const row=i=>({id:'s'+i,startedAt:new Date(Date.UTC(2026,11,1,0,i*3)).toISOString().slice(0,19).replace('T',' '),duration:15+i%90,account:'demo_'+i%5,game:'Test '+i%13});
const batch=(sessions,finance=[])=>backupPayload({sessions,finance,importLog:[],accountCosts:{}});
function fresh(){
 const map=new Map([[SESSIONS,JSON.stringify([row(0)])],[REV,'v1']]);
 globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
 loadState();return map;
}
test('RC1 · a failed commit marker must restore both the persisted and in-memory revision',()=>{
 const map=fresh(),write=localStorage.setItem;
 localStorage.setItem=(k,v)=>{if(k===WAL&&JSON.parse(v).committed)throw Error('quota');write(k,v);};
 assert.throws(()=>replaceFromBackup(batch([row(1)])),/quota/);
 assert.equal(map.get(REV),'v1');assert.equal(state.revision,'v1');assert.ok(checkRevision());
 assert.deepEqual(state.sessions,[row(0)]);assert.ok(!map.has(WAL));
});
test('RC1 · failed rollback blocks all writes until successful recovery',()=>{
 const map=fresh(),write=localStorage.setItem;let interrupted=false;
 localStorage.setItem=(k,v)=>{
  if(k==='rg-analytics-demo-finance')interrupted=true;
  if(interrupted&&[SESSIONS,'rg-analytics-demo-finance'].includes(k))throw Error('quota');
  write(k,v);
 };
 assert.throws(()=>replaceFromBackup(batch([row(2)])),/откат/);
 assert.ok(map.has(WAL));assert.ok(isStorageBlocked());
 assert.equal(saveHistoryChange('sessions',[row(3)],{kind:'import'}),false);
 localStorage.setItem=write;loadState();assert.ok(!isStorageBlocked());assert.deepEqual(state.sessions,[row(0)]);
});
test('RC1 · an uncleared rollback journal cannot undo later edits on reload',()=>{
 const map=fresh(),write=localStorage.setItem,remove=localStorage.removeItem;
 localStorage.removeItem=k=>{if(k===WAL)throw Error('blocked');remove(k);};
 localStorage.setItem=(k,v)=>{if(k===WAL&&JSON.parse(v).committed)throw Error('quota');write(k,v);};
 assert.throws(()=>replaceFromBackup(batch([row(1)])));
 assert.ok(map.has(WAL));assert.ok(isStorageBlocked());
 localStorage.removeItem=remove;localStorage.setItem=write;loadState();
 assert.equal(state.revision,'v1');assert.ok(!isStorageBlocked());assert.ok(!map.has(WAL));
});
test('RC1 · concurrent change during snapshot prevents commit and preserves the other tab',async()=>{
 const map=fresh();
 const result=await restoreGraphiteBackup({source:batch([row(2)]),mode:'replace',expectedRevision:'v1'},async()=>{
  map.set(REV,'v2');map.set(SESSIONS,JSON.stringify([row(3)]));
 });
 assert.ok(result.stale);assert.ok(!map.has(WAL));loadState();assert.deepEqual(state.sessions,[row(3)]);
});
test('RC1 · replacement preserves source sequence for simultaneous RG balance events',()=>{
 const op=(id,before,after)=>({id,...core.parseFinance('2026-12-24 10:00:00 | Перенос времени. | '+before+' мин. | 1080 мин. | '+after+' мин. | -').records[0]});
 const a=op('a',0,1080),b=op('b',1080,2160);
 const plan=planBackup(batch([],[b,a]),batch([],[a,b]),'replace');
 assert.ok(plan.total>0);assert.deepEqual(plan.next.finance.map(x=>x.id),['a','b']);
 assert.equal(buildFinanceLedger([],plan.next.finance).main,2160);
});
test('RC1 · 10,020 sessions survive import, JSON, replace and reload with the same totals',async()=>{
 const map=fresh();
 const rows=Array.from({length:10020},(_,i)=>row(i));
 assert.ok(saveHistoryChange('sessions',rows,{kind:'import'}));
 const file=JSON.parse(JSON.stringify(backupPayload()));
 assert.ok(core.validateBackup(file).ok);assert.equal(file.sessions.length,10020);
 const before=state.revision;
 const small=await restoreGraphiteBackup({mode:'replace',source:batch([row(0)]),expectedRevision:before},async()=>{});
 assert.ok(small.ok);assert.equal(state.sessions.length,1);
 const result=await restoreGraphiteBackup({mode:'replace',source:file,expectedRevision:state.revision},async()=>{});
 assert.ok(result.ok);loadState();assert.equal(state.sessions.length,10020);assert.equal(state.importLog.length,1);
 assert.equal(buildFinanceLedger(state.sessions,[]).minutes,595290);assert.ok(!map.has(WAL));
});
test('RC1 · bundled shell is installed for offline use and the source graph is complete',()=>{
 const root=new URL('../',import.meta.url),read=url=>readFileSync(url,'utf8');
 const shell=new Set([...read(new URL('sw.js',root)).split('];')[0].matchAll(/'\.\/([^']+)'/g)].map(m=>m[1]));
 assert.ok(shell.has('app.bundle.js'));
 const seen=new Set(),pending=[new URL('app.js',root)];
 while(pending.length){
  const u=pending.pop();if(seen.has(u.href))continue;seen.add(u.href);
  const name=u.pathname.slice(root.pathname.length);assert.ok(!shell.has(name),name+' source must not be published');
  for(const m of read(u).matchAll(/(?:from\s*|import\s*\(\s*|import\s*)['"](\.[^'"]+\.js(?:\?[^'"]*)?)['"]/g))pending.push(new URL(m[1],u));
 }
 assert.ok([...seen].some(x=>x.includes('/graphite-backups.js')));
 assert.equal([...seen].filter(x=>x.includes('/store.js')).length,1);
});
test('RC1 · a restore interrupted in a different tab must not accept a later write with the old revision',()=>{
 const map=fresh();
 const previous={sessions:map.get(SESSIONS),finance:null,log:null,backup:null,revision:'v1'};
 map.set(WAL,JSON.stringify({committed:false,previous}));
 map.set(SESSIONS,JSON.stringify([row(4)]));
 assert.equal(saveHistoryChange('sessions',[row(5)],{kind:'import'}),false);
 assert.ok(map.has(WAL));assert.equal(map.get(REV),'v1');
 loadState();assert.deepEqual(state.sessions,[row(0)]);assert.ok(!map.has(WAL));
});
test('RC1 · a malformed backup cannot reach the snapshot or live database',async()=>{
 const map=fresh(),before=[...map];let calls=0;
 for(const source of [{version:1},batch([row(0),row(0)]),{...batch([]),finance:[{id:'bad'}]}]){
  const result=await restoreGraphiteBackup({source,mode:'replace',expectedRevision:'v1'},async()=>{calls++;});
  assert.ok(result.error);
 }
 assert.equal(calls,0);assert.deepEqual([...map],before);
});
