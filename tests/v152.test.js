import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import core from '../core.js?v=12';
import * as store from '../store.js?v=13';
import {planBackup} from '../views/backup-model.js';
import {backupPayload} from '../views/backup-storage.js?v=3';
import {planHistoryAction} from '../views/history-model.js';
import {analyzeImportSource,buildImportReview} from '../views/import-model.js';
import {buildFinanceLedger,buildPayoutSummary} from '../selectors.js';
import {createMetrica,CONSENT_KEY} from '../metrica.js';
const stamp='2026-01-02 12:00:00';
const op=(id,desc)=>({id,...core.parseFinance(stamp+';'+desc).records[0]});
const A=op('A','Прочее;0;1000;1000;-'), B=op('B','Прочее;1000;-100;900;-');
const pack=finance=>backupPayload({finance,accountCosts:{},sessions:[],importLog:[]});
const review=text=>buildImportReview(analyzeImportSource(text));
function reset(){
 const m=new Map();
 globalThis.localStorage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 store.loadState();
}
test('RL150-01 отмена после сериализации журнала сохраняет порядок',async()=>{
 reset();
 assert.ok(await store.saveHistoryChange('finance',[A,B],{kind:'import'}));
 const e=await store.saveHistoryChange('finance',[B],{kind:'delete'});
 store.loadState();
 const saved=core.validateBackup(JSON.parse(JSON.stringify(backupPayload()))).value;
 const event=saved.importLog.find(x=>x.id===e.id);
 const p=planHistoryAction(event,saved);
 assert.deepEqual(p.next,[A,B]);
 assert.equal(buildFinanceLedger([],p.next).main,900);
});
test('RL150-01 merge respects common anchors and blocks ambiguity',()=>{
 const C=op('C','Прочее;900;1;901;-');
 assert.deepEqual(planBackup(pack([B]),pack([A,B])).next.finance,[A,B]);
 assert.deepEqual(planBackup(pack([A,C]),pack([A,B,C])).next.finance,[A,B,C]);
 assert.ok(planBackup(pack([A]),pack([B])).error);
 assert.ok(planBackup(pack([B,A]),pack([A,B])).error);
 assert.deepEqual(planBackup(pack([B,A]),pack([A,B]),'replace').next.finance,[A,B]);
});
for(const field of ['sessions','finance'])test('RL150-02 stale confirmation '+field,async()=>{
 const nodes={},toasts=[],document={getElementById(id){return nodes[id]??={disabled:false,setAttribute(){},addEventListener(k,f){this[k]=f},showModal(){this.open=true},close(){this.open=false},focus(){}}}};
 const code=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const state={sessions:[{id:'a'}],finance:[A],revision:'first'};
 const env={document,state,sessionMutationIssue:()=>null,emitDataChanged(){},showToast:m=>toasts.push(m),
  withStorageLock:fn=>fn(),verifyRevision:async()=>true,saveHistoryChange:(k,v)=>{state[k]=v;return {id:'z'}}};
 vm.runInNewContext(code.slice(code.indexOf('const clearFinanceButton='),code.indexOf("document.getElementById('globalPeriod').addEventListener")),env);
 const finance=field==='finance',start=nodes[finance?'clearFinanceData':'clearSessions'],yes=nodes[finance?'clearFinanceYes':'clearSessionsYes'];
 start.click();state.revision='second';state[field]=[B];await yes.click();
 assert.deepEqual(state[field],[B]);assert.match(toasts.join(' '),/изменил|повтор/i);
 start.click();await yes.click();assert.equal(state[field].length,0);
});
test('RL150-03 shifted CSV, invalid headers, exact TSV and CSV schema',()=>{
 for(const s of [stamp+',12,5,alpha,Game',stamp+';12;alpha;Game;extra',
  'Дата;Минуты;Аккаунт;Игра;Игра\n'+stamp+';12;alpha;Game;other',
  'Дата;Минуты;Аккаунт;Игра\n'+stamp+';12;alpha;Game;other']){
  const p=review(s);assert.equal(p.canApply,false,s);
  assert.match([...p.globalErrors,...p.bad.flatMap(x=>x.errors)].join(' '),/колон|заголов|столб/i);
 }
 for(const s of [stamp+',"12,5",alpha,"Game, One"',stamp+';12,5;alpha;Game',stamp+'\t12,5\talpha\tGame']){
  const p=review(s);assert(p.canApply);assert.equal(p.minutes,12.5);
 }
});
for(const tail of ['Заявка обработана;-;-;-;50 мин.','Перенос времени;0 ₽;900 ₽;900 ₽;-','Перенос времени;1000;-900;100;-']){
 test('RL150-04 review and preserve suspect operation '+tail,()=>{
  const row=op('bad',tail),raw=JSON.stringify(row);
  const p=review(stamp+';'+tail);
  assert(p.bad.length||p.warnings.some(w=>/сверк|единиц/i.test(w)));
  const book=buildFinanceLedger([], [row]);
  assert.equal(book.rows[0].kind,'ambiguous');assert.equal(book.main,null);
  assert.equal(buildPayoutSummary([row]).withdrawnNetRub,0);
  const plan=planBackup(pack([]),pack([row]),'replace');
  assert.match(plan.warning,/сверк/i);assert.equal(JSON.stringify(plan.next.finance[0]),raw);
 });
}
test('RL150-10 queued load must observe denial before storage callback',()=>{
 const map=new Map(),posts=[],frames=[],handlers={};
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const win={location:{origin:'https://rentledger.ru'},navigator:{onLine:true},addEventListener:(k,fn)=>handlers[k]=fn};
 const doc={createElement:()=>({setAttribute(){},addEventListener(k,fn){this[k]=fn},remove(){this.closed=true},contentWindow:{postMessage:v=>posts.push(v.page)}}),body:{append:f=>frames.push(f)}};
 const c=createMetrica(storage,win,doc);
 c.choose(true);c.visit('finance');storage.setItem(CONSENT_KEY,'no');frames[0].load();
 assert.deepEqual(posts,[]);assert.ok(frames[0].closed);handlers.storage({key:CONSENT_KEY});
 c.choose(true);const second=frames.at(-1);storage.setItem(CONSENT_KEY,'no');handlers.storage({key:CONSENT_KEY});second.load();
 win.navigator.onLine=false;handlers.offline?.();c.choose(false);win.navigator.onLine=true;handlers.online?.();
 assert.deepEqual(posts,[]);c.choose(true);frames.at(-1).load();assert.deepEqual(posts,['finance']);
});

test('RL150-01 legacy trash cannot guess tie, changed timestamp is not an anchor',async()=>{
 reset();
 await store.saveHistoryChange('finance',[A,B],{kind:'import'});
 const event=await store.saveHistoryChange('finance',[B],{kind:'delete'});
 const legacy=structuredClone(event);delete legacy.detail.financeOrder;
 assert.match(planHistoryAction(legacy).error,/порядок/i);
 const later={...B,timestamp:'2026-01-03 12:00:00'};
 assert.match(planBackup(pack([B]),pack([A,later])).error,/порядок/i);
});
test('RL150-03 headers, TSV edge columns, quotes, duplicates',()=>{
 const line=stamp+';12,5;alpha;Start';
 assert.equal(review(line+'\n'+line).duplicates.length,1);
 assert.equal(review(stamp+',"2,5","a","A ""B"", C"').valid[0].record.game,'A "B", C');
 assert.equal(review(stamp+'\t12\talpha\tGame\t').canApply,false);
 assert.equal(review('Дата;Операция;Сумма;Количество;После;До\n'+stamp+';Заявка обработана;-;-;-;50').canApply,false);
 const t='Дата;Минуты;Аккаунт;Игра;Пользователь\n'+line+';tester';
 assert.equal(review(t).minutes,12.5);
 assert.equal(review(t+';extra').canApply,false);
});
test('RL150-04 валюты и знаки, отчёт RG и ручные строки',()=>{
 const card=op('c','Заявка обработана;-;-;-;50 RUB'),steam=op('s','Пополнение Steam;1200;500;700;5 USD');
 assert.equal(buildPayoutSummary([card,steam]).withdrawnSteamUsd,5);
 assert.equal(buildPayoutSummary([card,steam]).withdrawnNetRub,48.5);
 const ok=op('t','Перенос времени;0;900;900;-');
 for(const line of ['Заявка обработана;-;-;-;50 USD','Заявка обработана;-;-;-;-50 ₽',
 'Возврат комиссии;800;-10;790;-','Удержание комиссии;800;10;810;-',
 'Перенос времени;2000;900;1100;-','Пополнение Steam;800;10;810;5 $',
 'Перенос времени;0;900;900;10 руб.','Пополнение Steam;800;100;700;5 RUB']){
  const r=op('d',line);
  for(const id of ['d','gf-manual-d']){
   const book=buildFinanceLedger([],[ok,{...r,id}]);
   assert.equal(book.rows.at(-1).kind,'ambiguous',line);assert.equal(book.main,900);
   assert.equal(buildPayoutSummary(book.confirmed).withdrawnCount,0);
  }
 }
});
test('RL150-10 прекращает отправку между двумя сообщениями очереди',()=>{
 let consent,load,closed=false;
 const posts=[],storage={getItem:()=>consent,setItem:(k,v)=>{consent=v}};
 const win={location:{origin:'https://rentledger.ru'},navigator:{onLine:true},addEventListener(){}};
 const doc={createElement:()=>({setAttribute(){},addEventListener(k,f){load=f},remove(){closed=true},
 contentWindow:{postMessage({page}){posts.push(page);consent='no'}}}),body:{append(){}}};
 const c=createMetrica(storage,win,doc);
 c.choose(true);c.visit('finance');c.visit('sessions');load();
 assert.deepEqual(posts,['finance']);assert(closed);assert(!c.allowed);
});
test('RL150-10 offline, revoke, online and fresh opt-in with local counter',()=>{
 const handlers={},posts=[],loads=[];let consent;
 const win={location:{origin:'https://rentledger.ru'},navigator:{onLine:true},addEventListener:(k,f)=>handlers[k]=f};
 const doc={createElement:()=>({setAttribute(){},addEventListener(k,f){loads.push(f)},remove(){},
 contentWindow:{postMessage({page}){posts.push(page)}}}),body:{append(){}}};
 const c=createMetrica({getItem:()=>consent,setItem:(k,v)=>{consent=v}},win,doc);
 c.choose(true);c.visit('sessions');win.navigator.onLine=false;handlers.offline();
 c.visit('accounts');consent='no';handlers.storage({key:CONSENT_KEY});loads[0]();
 win.navigator.onLine=true;handlers.online();assert.deepEqual(posts,[]);
 c.visit('dashboard');c.choose(true);loads[1]();assert.deepEqual(posts,['dashboard']);
});
