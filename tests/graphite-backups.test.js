import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {state,loadState,saveHistoryChange,getLastBackupStamp} from '../store.js?v=13';
import {backupPayload,snapshotPayload,SNAPSHOT_LIMIT,SNAPSHOT_NAMES,saveImportSnapshot} from '../views/backup-storage.js';
import {MAX_BACKUP_BYTES,checkBackupSize,planBackup,backupChangeCount,reminderStatus,restoreGraphiteBackup} from '../views/backup-model.js';
import {readReminderConfig} from '../views/graphite-backups.js';
const date=new Date('2026-12-24T09:00:00Z');
const row=(id,duration=60)=>({id,startedAt:'2026-12-24 09:00:00',duration,account:'Alpha',game:'Game'});
const data=(sessions=[],accountCosts={},importLog=[])=>backupPayload({sessions,finance:[],accountCosts,importLog},date);
const log={id:'old-log',type:'Сессия',action:'import',importedAt:date.toISOString(),total:1,added:1,duplicates:0,errors:0};
function fresh(){
 const map=new Map();
 globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
 loadState();
 return map;
}
test('Backups: v1 payload includes all data; five automatic snapshots with actual reason',()=>{
 assert.equal(SNAPSHOT_LIMIT,5);assert.equal(Object.keys(SNAPSHOT_NAMES).length,6);
 assert.equal(core.validateBackup(snapshotPayload('before-recovery',{sessions:[row('a')],finance:[],importLog:[log],accountCosts:{}},date).backup).ok,true);
});
test('Backups: merge preserves existing IDs and fills only missing fields and records',()=>{
 const a=data([row('a'),{...row('b'),startedAt:'2026-12-24 10:00:00'}],{alpha:{accountCost:100,games:{game:20}}},[log]);
 const b=data([row('a',90),{...row('c'),startedAt:'2026-12-24 11:00:00'}],{alpha:{accountCost:200,games:{other:50}}});
 const p=planBackup(a,b);
 assert.equal(p.error,'');assert.deepEqual(p.next.sessions.map(x=>[x.id,x.duration]),[['a',60],['b',60],['c',60]]);
 assert.equal(p.next.accountCosts.alpha.accountCost,100);assert.deepEqual(p.next.accountCosts.alpha.games,{game:20,other:50});
 assert.equal(p.next.importLog.length,1);assert.deepEqual(p.stats,{added:2,removed:0,changed:0,kept:2});
});
test('Backups: replace removes absent rows, changes conflicts, preserves current journal',()=>{
 const a=data([row('a'),{...row('b'),startedAt:'2026-12-24 10:00:00'}],{alpha:{accountCost:100,games:{game:20}}},[log]);
 const b=data([row('a',90),{...row('c'),startedAt:'2026-12-24 11:00:00'}],{alpha:{accountCost:200,games:{other:50}}});
 const p=planBackup(a,b,'replace');
 assert.equal(p.error,'');assert.deepEqual(p.next.sessions.map(x=>[x.id,x.duration]),[['a',90],['c',60]]);
 assert.deepEqual(p.next.accountCosts.alpha,{accountCost:200,games:{other:50}});assert.equal(p.next.importLog.length,1);
 assert.deepEqual(p.stats,{added:2,removed:2,changed:2,kept:0});
 assert.equal(p.details.length,6);assert.equal(backupChangeCount(b,a),6);
});
test('Backups: reject duplicate ID and malformed source; no change for identical files',()=>{
 const a=data([row('a')]);assert.ok(planBackup(a,{version:1}).error);assert.ok(planBackup(a,data([row('x'),row('x')])).error);assert.equal(planBackup(a,a,'replace').total,0);
});
test('Backups: reminders use actual count and threshold, not elapsed time alone',()=>{
 const base=data([row('a')]),current=data([row('a'),{...row('b'),startedAt:'2026-12-24 10:00:00'}]),now=date.getTime()+8*86400000;
 assert.deepEqual(reminderStatus({base,current:base,now}),{count:0,warning:false});
 assert.deepEqual(reminderStatus({base,current,now}),{count:1,warning:true});
 assert.equal(reminderStatus({base,current,now:date.getTime(),changes:1}).warning,true);
 assert.equal(reminderStatus({base:null,current:data(),now}).warning,false);
 assert.equal(reminderStatus({base:null,current,now}).warning,true);
});
test('Backups: reminder preferences default and reject unsupported values',()=>{
 assert.deepEqual(readReminderConfig({getItem:()=>null}),{days:7,changes:50});
 assert.deepEqual(readReminderConfig({getItem:k=>k.endsWith('days')?'14':'25'}),{days:14,changes:25});
});
test('Backups: restore snapshots exact prior state, retains journal and last export stamp',async()=>{
 fresh();saveHistoryChange('sessions',[row('a')],{kind:'import'});localStorage.setItem('rg-analytics-last-backup','old-stamp');
 const oldLog=state.importLog[0],source=data([row('b')]),stages=[];
 const result=await restoreGraphiteBackup({source,mode:'replace',expectedRevision:state.revision},async stage=>{stages.push(structuredClone(snapshotPayload(stage)));});
 assert.equal(result.ok,true);assert.equal(stages[0].stage,'before-recovery');assert.equal(stages[0].backup.sessions[0].id,'a');assert.equal(state.sessions[0].id,'b');assert.equal(state.importLog[0].id,oldLog.id);assert.equal(getLastBackupStamp(),'old-stamp');
});
test('Backups: failed snapshot, stale preview and quota failure never replace live rows',async()=>{
 const map=fresh();saveHistoryChange('sessions',[row('a')],{kind:'import'});const revision=state.revision,source=data([row('b')]);
 assert.ok((await restoreGraphiteBackup({source,mode:'replace',expectedRevision:revision},async()=>{throw Error('quota');})).error);
 assert.equal(state.sessions[0].id,'a');
 assert.equal((await restoreGraphiteBackup({source,mode:'replace',expectedRevision:'stale'},async()=>{})).stale,true);
 const set=localStorage.setItem;let fail=true;localStorage.setItem=(k,v)=>{if(k==='rg-analytics-demo-finance'&&fail){fail=false;throw Error('quota');}set(k,v);};
 const result=await restoreGraphiteBackup({source,mode:'replace',expectedRevision:revision},async()=>{});
 assert.ok(result.error);assert.equal(state.sessions[0].id,'a');assert.equal(JSON.parse(map.get('rg-analytics-demo-sessions'))[0].id,'a');
});
test('Backups: missing IndexedDB never pretends that a snapshot was saved',async()=>{
 fresh();await assert.rejects(saveImportSnapshot('before-delete',null),/недоступно/);
});

test('Backups: cross-device semantic duplicates with different IDs block merge, not explicit replace',()=>{
 const a=data([row('device-a')]),b=data([row('device-b')]);
 assert.match(planBackup(a,b,'merge').error,/разными ID/);
 assert.equal(planBackup(a,b,'replace').error,'');
});

test('RC9: v1 backup size guard accepts 50k with undo/restore history and enforces a finite cap',()=>{
 assert.doesNotThrow(()=>checkBackupSize(27825611));
 assert.equal(MAX_BACKUP_BYTES,128*1024*1024);
 assert.doesNotThrow(()=>checkBackupSize(MAX_BACKUP_BYTES));
 assert.throws(()=>checkBackupSize(MAX_BACKUP_BYTES+1),/128 МиБ/);
});

test('CR-06: two individually valid backups exceeding the combined budget do not rotate a snapshot',async()=>{
 fresh();
 const game='x'.repeat(1024*1024);
 const rows=prefix=>Array.from({length:65},(_,i)=>({...row(prefix+i),account:prefix,game}));
 const left=rows('current'),source=data(rows('incoming'));
 const revision=state.revision;
 let snapshots=0;
 state.sessions=left;
 try{
  const result=await restoreGraphiteBackup({source,mode:'merge',expectedRevision:revision},async()=>snapshots++);
  assert.match(result.error,/128 МиБ/);
  assert.equal(snapshots,0);
  assert.equal(state.sessions,left);
  assert.equal(state.revision,revision);
 }finally{fresh();}
});
