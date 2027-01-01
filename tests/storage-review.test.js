import test from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
import core from '../core.js';
import {planBackup,checkBackupSize} from '../views/backup-model.js';
import {backupPayload} from '../views/backup-storage.js';
import {mountGraphiteBackups} from '../views/graphite-backups.js';
import {analyzeImportSource,buildImportReview} from '../views/import-model.js';
import {editOneAccountCost} from '../views/graphite-accounts.js';

const empty=()=>({format:'rg-analytics-backup',version:1,sessions:[],finance:[],importLog:[],accountCosts:{}});
const wire=obj=>JSON.parse(JSON.stringify(obj));
test('CR-06: 50k long sessions and two retained deletion batches export and restore as v1',()=>{
 const game='g'.repeat(190),account='a'.repeat(190);
 const input=Array.from({length:50000},(_,i)=>new Date(Date.UTC(2026,0,1)+i*1000).toISOString().slice(0,19).replace('T',' ')+';60;'+account+';'+game).join('\n');
 assert.equal(Buffer.byteLength(input),20249999);
 const sessions=core.parseBulk(input).records;
 assert.equal(sessions.length,50000);
 sessions.forEach((s,i)=>s.id='00000000-0000-4000-8000-'+String(i).padStart(12,'0'));
 const now=new Date('2026-12-28T11:00:00Z');
 const importLog=['delete1','delete2'].map(id=>({id,importedAt:now.toISOString(),type:'Сессия',action:'delete',total:sessions.length,added:0,errors:0,duplicates:0,
   detail:{field:'sessions',kind:'delete',removed:sessions,added:[],changed:[],costs:[]}}));
 const copy=backupPayload({...empty(),sessions,importLog},now);
 assert.ok(core.validateBackup(copy).ok);
 const json=JSON.stringify(copy),size=Buffer.byteLength(json);
 assert.ok(size>64*1024*1024);
 assert.doesNotThrow(()=>checkBackupSize(size));
 const plan=planBackup(empty(),JSON.parse(json),'replace');
 assert.equal(plan.error,'');
 assert.equal(plan.next.sessions.length,50000);
 assert.deepEqual(plan.next.importLog.map(e=>e.detail.removed.length),[50000,50000]);
 assert.ok(isDeepStrictEqual(backupPayload(plan.next,now),copy));
});

test('CR-15: reject 100k short rows before creating preview units or accepting data',()=>{
 const source=analyzeImportSource('2026-01-01 01:02:03;1;a;b\n'.repeat(100000));
 assert.equal(source.blocked,true);
 assert.match(source.globalErrors.join(' '),/50.?000/);
 assert.equal(source.units.length,0);
 assert.equal(buildImportReview(source).canApply,false);
});

test('CR-22: private preview and confirmation omit filename, descriptions, accounts and game labels',async()=>{
 const nodes=new Map(),events={},el=()=>({dataset:{},classList:{toggle(){}},querySelector:find,addEventListener:(k,fn)=>events[k]=fn,
  children:[],ownText:'',append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;this.ownText='';},
  setAttribute(){},get lastElementChild(){return this.children.at(-1);},get textContent(){return this.ownText+this.children.map(c=>c.textContent||'').join('');},
  set textContent(value){this.ownText=value;this.children=[];},focus(){}});
 function find(key){if(!nodes.has(key))nodes.set(key,el());return nodes.get(key);}
 const orig=globalThis.document;
 globalThis.document={createElement:el,querySelector:()=>null};
 try{
  const ui=mountGraphiteBackups(el(),{}),main=find('.bk-main');
  const source={...empty(),finance:[{id:'p',...core.parseFinance('2026-01-03 10:00:00 | Пополнение аккаунта: SecretLogin (5 $) | - | 60 мин. | - | 5 $').records[0]}],
    sessions:[{id:'s',account:'SecretAccount',game:'SecretGame',duration:60,startedAt:'2026-01-01 00:00:00'}]};
  const click=bk=>events.click({target:{closest:()=>({dataset:{bk}})}});
  ui.preview(source,'SecretFile.json');
  for(const action of ['preview','replace','confirm']){
   await click(action);
   assert.doesNotMatch(main.innerHTML,/Secret|5 \$/i);
  }
  const details=find('.bk-details');
  details.open=true;details.ontoggle();assert.match(find('div').innerHTML,/SecretLogin/);
  details.open=false;details.ontoggle();assert.equal(find('div').innerHTML,'');
  ui.fileError('SecretFile.json · SecretLogin');
  assert.doesNotMatch(find('.bk-status').textContent,/Secret/);
 }finally{globalThis.document=orig;}
});

test('CR-24: reserved names survive v1 validation, edit, merge and replace as own properties',()=>{
 const keys=['__proto__','constructor','prototype'];
 const costs=Object.fromEntries(keys.map(k=>[k,{accountCost:null,games:Object.fromEntries(keys.map((g,i)=>[g,i+1]))}]));
 const source=wire({...empty(),accountCosts:costs});
 const checked=core.validateBackup(source);
 assert.equal(checked.ok,true,checked.errors.join(' '));
 for(const mode of ['merge','replace']){
  const plan=planBackup(empty(),source,mode);
  assert.equal(plan.error,'');
  assert.deepEqual(wire(plan.next.accountCosts),costs);
 }
 for(const k of keys){
  const edited=editOneAccountCost({},k,k,'250');
  assert.equal(edited.ok,true);
  assert.ok(Object.hasOwn(edited.value,k)&&Object.hasOwn(edited.value[k].games,k));
  assert.equal(edited.value[k].games[k],250);
  assert.equal(Object.getPrototypeOf(edited.value),Object.prototype);
  assert.equal(Object.getPrototypeOf(edited.value[k].games),Object.prototype);
 }
 assert.equal(Object.hasOwn(Object.prototype,'accountCost'),false);
 assert.equal(core.validateAccountCosts({constructor:costs.prototype,Constructor:costs.prototype}).ok,false);
});

test('CR-15: retain 50k records with report metadata and bound both table and four-line imports',()=>{
 const row='2026-01-02 01:02:03;1;a;b\n';
 const full='* время в отчете UTC+4\nДата;Минуты;Аккаунт;Игра\n'+row.repeat(50000);
 assert.equal(analyzeImportSource(full).units.length,50000);
 assert.equal(analyzeImportSource(full+row).blocked,true);
 const block=row.replaceAll(';','\n');
 assert.equal(analyzeImportSource(block.repeat(50000)).units.length,50000);
 assert.equal(analyzeImportSource(block.repeat(50001)).blocked,true);
 assert.equal(analyzeImportSource('\n'.repeat(250000)).blocked,true);
});
