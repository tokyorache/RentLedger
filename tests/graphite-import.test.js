import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {analyzeImportSource,repairImportUnit,buildImportReview,importPage,importReviewFingerprint,planUndoImport} from '../views/import-model.js';
import {importRecordMarkup,importReportMarkup} from '../views/graphite-import.js';
import {commitGraphiteImport,undoGraphiteImport,snapshotPayload,saveImportSnapshot} from '../views/import-storage.js';
import {state,loadState,saveSessions,saveFinance,setStorageConflictHandler} from '../store.js?v=13';
import {createManualFinance} from '../views/finance-model.js';
import {buildSessionsCsv} from '../views/sessions.js';

const block=(n=120,account='Alpha',game='Game',date='2026-12-24 09:00:00')=>[date,n,account,game].join('\n');
const finance='2026-12-24 10:00:00 | Перенос времени. | 0 мин. | 1080 мин. | 1080 мин. | -';
const review=(source,options={})=>buildImportReview(source,options);
const record=(id='old',duration=120)=>({id,startedAt:'2026-12-24 09:00:00',duration,account:'Alpha',game:'Game'});
test('Graphite Import: autodetection uses RG exact parsers, accepts multiline and exported CSV',()=>{
 const source=analyzeImportSource(block(12000,'Alpha','Game')+'\n'+block(300,'Beta','Other'));
 assert.equal(source.kind,'session');assert.equal(source.layout,'blocks');assert.equal(source.units.length,2);
 assert.equal(review(source).minutes,12300);
 const csv=buildSessionsCsv([record('x',44),{...record('y',3),game:'=evil',account:"'Alpha"}]);
 const parsed=analyzeImportSource(csv);assert.equal(parsed.layout,'table');assert.equal(parsed.units[1].record.game,'=evil');assert.equal(parsed.units[1].record.account,"'Alpha");
 const f=analyzeImportSource(finance);assert.equal(f.kind,'finance');assert.equal(f.units[0].record.balanceAfter,1080);
 assert.equal(f.units[0].record.sourceTimestamp,'2026-12-24 10:00:00');
});
test('Graphite Import: mixed types and partial double time are never importable',()=>{
 const mixed=analyzeImportSource(block()+'\n'+finance);assert.equal(mixed.kind,'mixed');assert.equal(review(mixed).canApply,false);
 const partial=analyzeImportSource(block()+'\n'+block('20 (30)'));assert.equal(partial.blocked,true);assert.equal(review(partial,{omitted:new Set([4])}).canApply,false);
 const table=analyzeImportSource('2026-12-24 09:00:00;30 (60);A;G');assert.equal(table.blocked,true);
 assert.equal(review(analyzeImportSource('2026-12-24;Возврат комиссии;60','finance')).canApply,false);
});
test('Graphite Import: block repair, explicit skip and restoring correct source position',()=>{
 const source=analyzeImportSource(block(120)+'\n'+block('?','Beta')+'\n'+block('x','Gamma'));
 const initial=review(source);assert.equal(initial.valid.length,1);assert.equal(initial.bad.length,2);assert.equal(initial.canApply,false);
 const fixed=repairImportUnit(source,initial.bad[0],block(50,'Beta'),new Set([8]));
 assert.equal(fixed.error,undefined);
 const after=review(fixed.source,{omitted:fixed.omitted});assert.equal(after.valid.length,2);assert.equal(after.skipped.length,1);assert.equal(after.canApply,true);
 assert.equal(review(fixed.source).bad.length,1);
 const tail=analyzeImportSource(block()+'\n2026-12-25 12:00:00\n40');
 const full=repairImportUnit(tail,review(tail).bad[0],block(40,'Beta','G','2026-12-25 12:00:00'));
 assert.equal(review(full.source).valid.length,2);
 assert.ok(repairImportUnit(source,initial.bad[0],'bad').error);
});
test('Graphite Import: explicit errors for data-shaped invalid dates under CSV headers, valid repair preserves guard',()=>{
 const csv='Дата и время;Минуты;Аккаунт;Игра\nневерно;120;A;G\n2026-12-24 09:00:00;60;B;G';
 const p=analyzeImportSource(csv);assert.equal(review(p).bad.length,1);
 const fixed=repairImportUnit(p,review(p).bad[0],'2026-12-24 10:00:00;120;A;G');
 assert.equal(review(fixed.source).valid.length,2);
});
test('Graphite Import: exact duplicate skip uses normalized semantic key and never imports selected exact duplicates',()=>{
 const src=analyzeImportSource(block(120,' alpha ',' GAME ')+'\n'+block(121)+'\n'+block(121));
 const r=review(src,{sessions:[record()],included:new Set([0,8])});
 assert.equal(r.valid.length,1);assert.equal(r.duplicates.length,2);assert.equal(r.minutes,121);
});
test('Graphite Import: possible overlap with manual finance is excluded unless separately confirmed',()=>{
 const existing=createManualFinance({kind:'card',timestamp:'2026-12-24 15:00:00',amount:'70',id:'gf-manual-1'},new Date(2026,11,26)).row;
 const s=analyzeImportSource('2026-12-24 15:00:00 | Заявка обработана. | - | 1080 мин. | - | 70 руб.');
 const r=review(s,{finance:[existing]});assert.equal(r.possible.length,1);assert.equal(r.duplicates.length,1);assert.equal(r.valid.length,0);
 const selected=review(s,{finance:[existing],included:new Set([0])});assert.equal(selected.valid.length,1);assert.equal(selected.possible[0].separate,true);
});
test('Graphite Import: 15,000 records, paginated preview, no prototype row cap',()=>{
 const csv=Array.from({length:15000},(_,i)=>'2026-12-24 09:00:00;60;account_'+i+';Game').join('\n');
 const s=analyzeImportSource(csv),r=review(s);assert.equal(r.valid.length,15000);assert.equal(r.minutes,900000);
 assert.equal(importPage(r.valid,0).rows.length,4);assert.equal(importPage(r.valid,99999).last,15000);
});
test('Graphite Import: malicious strings escaped, private summary masks financial numbers',()=>{
 const r=review(analyzeImportSource(block(12345,'<img onerror=evil()>','<script>evil()</script>')));
 const markup=importRecordMarkup(r.valid[0],'session',true);
 assert.doesNotMatch(markup,/<script>|<img |12345|12\s345/);assert.match(markup,/&lt;script&gt;/);
 const report=importReportMarkup({kind:'session',rows:[{}],total:1,duplicates:0,possible:0,skipped:0,minutes:12345,income:720.125,logged:true},true);
 assert.doesNotMatch(report,/12345|12\s345|720/);assert.match(report,/••••/);
});
test('Graphite Import: rejects U+FFFD, NUL and absent timestamps without inventing fields',()=>{
 for(const s of ['\uFFFD','\u0000','2026-12-24;Перенос времени.;;;;'])assert.equal(review(analyzeImportSource(s,'finance')).canApply,false);
});
class MemoryStorage {
 constructor(){this.map=new Map();}
 getItem(k){return this.map.has(k)?this.map.get(k):null;}
 setItem(k,v){this.map.set(k,String(v));}
 removeItem(k){this.map.delete(k);}
 get length(){return this.map.size;}
 key(i){return [...this.map.keys()][i]??null;}
}
function fresh(){globalThis.localStorage=new MemoryStorage();setStorageConflictHandler(()=>loadState());loadState();}
function args(input){const source=analyzeImportSource(input),r=review(source,{sessions:state.sessions,finance:state.finance});return {source,omitted:new Set(),included:new Set(),expectedRevision:state.revision,fingerprint:importReviewFingerprint(r)};}
test('Graphite Import: snapshot has backup v1 shape; no IndexedDB means no write',async()=>{
 fresh();const payload=snapshotPayload('before-import',state,new Date('2026-12-24T00:00:00Z'));
 assert.equal(core.validateBackup(payload.backup).ok,true);
 const r=await commitGraphiteImport(args(block()),async()=>{throw new Error('test quota');});
 assert.match(r.error,/снимок/);assert.equal(state.sessions.length,0);assert.equal(state.importLog.length,0);
 await assert.rejects(saveImportSnapshot('before-import',null),/недоступно/);
});
test('Graphite Import: stale review rejects another tab revision and exact fingerprint mismatch',async()=>{
 fresh();const a=args(block());let called=false;
 localStorage.setItem('rg-analytics-revision','other');
 const first=await commitGraphiteImport(a,async()=>{called=true;});assert.equal(first.stale,true);assert.equal(called,false);
 const b=args(block());b.fingerprint='wrong';
 assert.equal((await commitGraphiteImport(b,async()=>{called=true;})).stale,true);assert.equal(called,false);
});
test('Graphite Import: commit/undo take snapshots and affect only imported IDs, preserve later unrelated records',async()=>{
 fresh();state.sessions=[record('original',10)];assert.equal(saveSessions(),true);
 const stages=[],snapshot=async stage=>{stages.push(structuredClone(snapshotPayload(stage)));};
 const batch=await commitGraphiteImport(args(block(20)),snapshot);
 assert.equal(batch.rows.length,1);assert.equal(state.sessions.length,2);assert.equal(stages[0].backup.sessions.length,1);
 assert.equal(state.importLog[0].action,'import');assert.equal(state.importLog[0].added,1);
 state.sessions.push({...record('later',30)});assert.equal(saveSessions(),true);
 const undo=await undoGraphiteImport(batch,snapshot);
 assert.equal(undo.undone,true);assert.deepEqual(state.sessions.map(r=>r.id),['original','later']);
 assert.equal(stages[1].stage,'before-undo');assert.equal(stages[1].backup.sessions.length,3);assert.equal(state.importLog[0].action,'delete');
});
test('Graphite Import: finance commit keeps raw RG fields, undo prevents impossible manual operations',async()=>{
 fresh();const batch=await commitGraphiteImport(args(finance),async()=>{});
 assert.equal(batch.kind,'finance');assert.equal(state.finance[0].balanceAfterRaw,'1080 мин.');assert.equal(state.finance[0].quantity,1080);
 const payout=createManualFinance({kind:'card',timestamp:'2026-12-24 15:00:00',amount:'60',id:'gf-manual-payout'},new Date(2026,11,26)).row;
 state.finance.push(payout);assert.equal(saveFinance(),true);
 assert.match(planUndoImport(batch,state.sessions,state.finance).error,/недостаточно/);
 assert.equal((await undoGraphiteImport(batch,async()=>{})).undone,undefined);
 assert.equal(state.finance.length,2);
});
test('Graphite Import: undo refuses changed imported rows and snapshot failure never deletes data',async()=>{
 fresh();const batch=await commitGraphiteImport(args(block()),async()=>{});
 const denied=await undoGraphiteImport(batch,async()=>{throw new Error('quota');});assert.match(denied.error,/снимок/);assert.equal(state.sessions.length,1);
 state.sessions[0]={...state.sessions[0],duration:100};assert.equal(saveSessions(),true);
 assert.match((await undoGraphiteImport(batch,async()=>{})).error,/изменены/);assert.equal(state.sessions[0].duration,100);
});

test('Graphite Import: a partial block in a table report still blocks the entire report',()=>{
 const input='2026-12-24 09:00:00;60;Alpha;Game\n'+block('20 (30)','Beta');
 const s=analyzeImportSource(input);assert.equal(s.blocked,true);assert.equal(review(s).canApply,false);
});
test('Graphite Import: preview exposes actual RG amounts and projected wallet without substituting facts',()=>{
 const source=analyzeImportSource(finance),r=review(source,{sessions:[record('s',1200)]});
 assert.equal(r.projected.minutes,0);assert.equal(r.projected.mainRub,63);
 assert.match(importRecordMarkup(r.valid[0],'finance'),/До: 0 мин\. · После: 1080 мин\./);
 assert.doesNotMatch(importRecordMarkup(r.valid[0],'finance',true),/1080/);
});

test('Graphite Import: failed live database write after successful snapshot never reports successful import',async()=>{
 fresh();const original=record('original',10);state.sessions=[original];assert.equal(saveSessions(),true);
 const a=args(block(20)),write=localStorage.setItem.bind(localStorage);let savedSnapshot=false;
 localStorage.setItem=(key,value)=>{if(key==='rg-analytics-demo-sessions')throw new Error('test quota');write(key,value);};
 const result=await commitGraphiteImport(a,async()=>{savedSnapshot=true;});
 assert.equal(savedSnapshot,true);assert.match(result.error,/Не удалось сохранить/);assert.deepEqual(state.sessions,[original]);assert.equal(state.importLog.length,0);
});
