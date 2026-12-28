import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {state,loadState,saveHistoryChange,saveSessions,saveFinance,TRASH_TTL,historySignature,historyForBackup,expireHistory,isStorageBlocked,setStorageConflictHandler,setStorageProblemHandler,replaceFromBackup,recordImport} from '../store.js?v=13';
import {historyList,historyGroups,planHistoryAction,applyHistoryAction,isTrashed} from '../views/history-model.js';
import {createManualFinance} from '../views/finance-model.js';

const LOG='rg-analytics-import-log',SESSIONS='rg-analytics-demo-sessions';
class MemoryStorage{
 constructor(){this.map=new Map();this.fail=()=>false;}
 getItem(k){return this.map.get(k)??null;}
 setItem(k,v){if(this.fail(k,v))throw Error('quota');this.map.set(k,String(v));}
 removeItem(k){this.map.delete(k);}
 get length(){return this.map.size;}
 key(i){return [...this.map.keys()][i]??null;}
}
function fresh(){globalThis.localStorage=new MemoryStorage();setStorageProblemHandler(()=>{});setStorageConflictHandler(()=>loadState());loadState();}
const row=(id,duration=60,game='Game')=>({id,startedAt:'2026-12-24 09:00:00',duration,account:'A',game});
const add=(...rows)=>saveHistoryChange('sessions',state.sessions.concat(rows),{kind:'import',total:rows.length});
const result=()=>JSON.parse(localStorage.getItem(LOG)||'[]');
test('History: persistent import rollback and bulk restore preserve unrelated rows and exact row IDs',async()=>{
 fresh();const event=add(row('a'),row('b',120));assert.ok(event);
 assert.equal(event.detail.minutes,180);assert.equal(event.detail.added.length,2);
 assert.equal(event.detail.removed.length,0);assert.equal(result()[0].detail.pending,undefined);
 loadState();assert.ok(add(row('later',30)));
 const stages=[];const undo=await applyHistoryAction(event.id,async stage=>{stages.push(stage);});
 assert.equal(undo.event.detail.kind,'rollback');assert.deepEqual(state.sessions.map(r=>r.id),['later']);
 assert.equal(historyList(state.importLog,'bin').length,1);
 loadState();const restore=await applyHistoryAction(undo.event.id,async stage=>stages.push(stage));
 assert.equal(restore.event.detail.kind,'restore');assert.deepEqual(state.sessions.map(r=>r.id),['later','a','b']);
 assert.deepEqual(stages,['before-undo','before-restore']);assert.equal(historyList(state.importLog,'bin').length,0);
 assert.match((await applyHistoryAction(event.id)).error,/уже выполнено/);
 assert.match((await applyHistoryAction(undo.event.id)).error,/уже выполнено/);
});
test('History: edited import cannot be removed; undo edit restores exact original',async()=>{
 fresh();const first=add(row('a'));const edit=saveHistoryChange('sessions',[row('a',90)],{kind:'edit'});
 loadState();assert.match(planHistoryAction(first).error,/изменились/);
 assert.equal(edit.detail.changed[0].before.duration,60);assert.equal(edit.detail.changed[0].after.duration,90);
 assert.ok((await applyHistoryAction(edit.id)).event);assert.equal(state.sessions[0].duration,60);
 assert.ok((await applyHistoryAction(first.id,async()=>{})).event);assert.equal(state.sessions.length,0);
});
test('History: snapshot failure aborts import rollback without writing data',async()=>{
 fresh();const first=add(row('a'));
 const r=await applyHistoryAction(first.id,async()=>{throw Error('quota');});
 assert.match(r.error,/снимок/);assert.equal(state.sessions.length,1);assert.equal(state.importLog.length,1);
});
test('History: restore conflicts with a reimported duplicate or reused ID',async()=>{
 fresh();add(row('a'));const del=saveHistoryChange('sessions',[],{kind:'delete'});loadState();
 add(row('new'));assert.match((await applyHistoryAction(del.id)).error,/похожая запись/);
 state.sessions=[row('a',90)];saveSessions();assert.match(planHistoryAction(del).error,/изменились/);
});
test('History: exactly 30 days, expired payload physically purged but audit counts retained',async()=>{
 fresh();add(row('a'));const del=saveHistoryChange('sessions',[],{kind:'delete'});
 const deadline=Date.parse(del.importedAt)+TRASH_TTL;
 assert.ok(isTrashed(del,state.importLog,deadline-1));assert.equal(isTrashed(del,state.importLog,deadline),false);
 assert.equal(historyForBackup(state.importLog,deadline)[0].detail.removed.length,0);
 assert.equal(expireHistory(deadline),true);assert.equal(result()[0].detail.removed.length,0);assert.equal(result()[0].total,1);
 loadState();assert.match((await applyHistoryAction(del.id)).error,/Срок/);
});
test('History: legacy data is readable but not recoverable; active trash survives more than 100 events',()=>{
 fresh();add(row('a'));const del=saveHistoryChange('sessions',[],{kind:'delete'});
 for(let i=0;i<110;i++)assert.equal(recordImport('Сессия',1,1,0),true);
 loadState();assert.ok(state.importLog.find(e=>e.id===del.id));assert.equal(historyList(state.importLog,'bin').length,1);
 const legacy=state.importLog.find(e=>!e.detail);assert.match(planHistoryAction(legacy).error,/старом журнале/);
 assert.equal(historyGroups(historyList(state.importLog)).reduce((n,g)=>n+g.count,0),state.importLog.length);
});
test('History: failure staging event leaves active data and history untouched',()=>{
 fresh();add(row('a'));localStorage.fail=k=>k===LOG;
 assert.equal(saveHistoryChange('sessions',[],{kind:'delete'}),false);
 assert.equal(state.sessions.length,1);assert.equal(result().length,1);loadState();assert.equal(state.sessions.length,1);
});
test('History: failure writing live data rolls back pending event',()=>{
 fresh();add(row('a'));localStorage.fail=k=>k===SESSIONS;
 assert.equal(saveHistoryChange('sessions',[],{kind:'delete'}),false);
 assert.equal(state.sessions.length,1);assert.equal(result().length,1);assert.equal(result()[0].detail.pending,undefined);
});
test('History: interrupted finalization recovers committed deletion on load',()=>{
 fresh();add(row('a'));let writes=0;localStorage.fail=k=>k===LOG&&++writes===2;
 const del=saveHistoryChange('sessions',[],{kind:'delete'});assert.ok(del);
 assert.equal(isStorageBlocked(),true);assert.ok(result()[0].detail.pending);
 localStorage.fail=()=>false;loadState();assert.equal(isStorageBlocked(),false);assert.equal(result()[0].detail.pending,undefined);
 assert.ok(isTrashed(state.importLog[0],state.importLog));assert.equal(state.sessions.length,0);
});
test('History: interrupted rollback with unchanged live data drops pending event',()=>{
 fresh();add(row('a'));let writes=0;localStorage.fail=k=>k===SESSIONS||k===LOG&&++writes===2;
 assert.equal(saveHistoryChange('sessions',[],{kind:'delete'}),false);assert.ok(result()[0].detail.pending);
 localStorage.fail=()=>false;loadState();assert.equal(isStorageBlocked(),false);assert.equal(state.sessions.length,1);assert.equal(result().length,1);
});
test('History: ambiguous interrupted operation blocks subsequent writes',()=>{
 fresh();add(row('a'));let writes=0;localStorage.fail=k=>k===SESSIONS||k===LOG&&++writes===2;
 saveHistoryChange('sessions',[],{kind:'delete'});localStorage.fail=()=>false;localStorage.setItem(SESSIONS,JSON.stringify([row('unknown')]));
 loadState();assert.equal(isStorageBlocked(),true);assert.equal(saveHistoryChange('sessions',[],{kind:'delete'}),false);
});
test('History: revision conflict can never stage an event',()=>{
 fresh();add(row('a'));localStorage.setItem('rg-analytics-revision','other');
 assert.equal(saveHistoryChange('sessions',[],{kind:'delete'}),false);assert.equal(state.sessions.length,1);assert.equal(result().length,1);
});
test('History: costs undo, finance snapshot undo and restore are durable',async()=>{
 fresh();const costs=saveHistoryChange('accountCosts',{a:{accountCost:100,games:{game:50}}},{kind:'cost'});
 loadState();assert.ok((await applyHistoryAction(costs.id)).event);assert.deepEqual(state.accountCosts,{});
 const snap=createManualFinance({kind:'snapshot',timestamp:'2026-12-24 10:00:00',quantity:'120',id:'gf-manual-snap'},new Date(2026,11,26)).row;
 const e=saveHistoryChange('finance',[snap],{kind:'snap'});assert.ok(e);
 const undo=await applyHistoryAction(e.id);assert.equal(undo.event.detail.kind,'delete');assert.equal(state.finance.length,0);
 loadState();assert.ok((await applyHistoryAction(undo.event.id)).event);assert.equal(state.finance.length,1);
});
test('History: undo of sessions is blocked when dependent manual transfer would become invalid',async()=>{
 fresh();const event=add(row('a',1200));
 const transfer=createManualFinance({kind:'transfer',timestamp:'2026-12-24 10:00:00',id:'gf-manual-transfer'},new Date(2026,11,26)).row;
 state.finance=[transfer];assert.ok(saveFinance());
 const undo=await applyHistoryAction(event.id,async()=>{});
 assert.ok(undo.error);assert.equal(state.sessions.length,1);
});
test('History: v1 backup preserves rich details and checks invalid payloads',async()=>{
 fresh();add(row('a'));const del=saveHistoryChange('sessions',[],{kind:'delete'});
 const backup={format:'rg-analytics-backup',version:1,sessions:state.sessions,finance:state.finance,importLog:state.importLog,accountCosts:state.accountCosts};
 const checked=core.validateBackup(JSON.parse(JSON.stringify(backup)));assert.equal(checked.ok,true);
 fresh();replaceFromBackup(checked.value);loadState();assert.ok((await applyHistoryAction(del.id)).event);
 const damaged=structuredClone(backup);damaged.importLog[0].detail.removed[0].duration=-1;assert.equal(core.validateBackup(damaged).ok,false);
 const pending=structuredClone(backup);pending.importLog[0].detail.pending={before:historySignature([row('a')]),after:historySignature([])};assert.equal(core.validateBackup(pending).ok,false);
});
test('History: a large 12,000-row import keeps checksums instead of duplicating full rows',()=>{
 fresh();const rows=Array.from({length:12000},(_,i)=>row('import-'+i,60,'Example Game '+i));
 const e=add(...rows);assert.ok(e);assert.equal(e.detail.added.length,12000);assert.equal(e.detail.removed.length,0);
 assert.ok(localStorage.getItem(LOG).length<localStorage.getItem(SESSIONS).length);
 loadState();assert.equal(state.sessions.length,12000);assert.equal(planHistoryAction(state.importLog[0]).next.length,0);
});
test('History: invalid kind/domain or duplicate identities are rejected in backup v1',()=>{
 fresh();add(row('a'));const data={format:'rg-analytics-backup',version:1,sessions:state.sessions,finance:[],importLog:state.importLog};
 const invalid=structuredClone(data);invalid.importLog[0].detail.kind='delete';assert.equal(core.validateBackup(invalid).ok,false);
 const duplicate=structuredClone(data);duplicate.importLog[0].detail.added.push(duplicate.importLog[0].detail.added[0]);assert.equal(core.validateBackup(duplicate).ok,false);
});

test('CR-24: history can undo reserved account and game cost edits after reopening',async()=>{
 fresh();
 const keys=['__proto__','constructor','prototype'];
 const costs=Object.fromEntries(keys.map(k=>[k,{accountCost:null,games:{[k]:90}}]));
 const first=saveHistoryChange('accountCosts',costs,{kind:'cost'});
 assert.ok(first.detail.costs.every(c=>c.before===null));
 const edit=saveHistoryChange('accountCosts',{}, {kind:'cost'});
 loadState();
 assert.ok((await applyHistoryAction(edit.id)).event);
 loadState();
 assert.deepEqual(state.accountCosts,costs);
 assert.equal(Object.getPrototypeOf(state.accountCosts),Object.prototype);
});
