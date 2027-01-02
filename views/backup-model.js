import {financeIssue} from '../selectors.js?v=11';
import {checkLedgerSize} from '../ledger-db.js?v=1';
import core from '../core.js?v=12';
import {state,historySignature,withStorageLock,verifyRevision,isStorageBlocked,replaceFromBackup} from '../store.js?v=13';
import {orderFinanceRows,orderIssue,buildFinanceLedger,financeKind,manualOverlap,financialChangeIssue,transferChangeIssue,isManual} from './finance-model.js?v=4';
import {backupPayload,prepareSnapshot,settleSnapshot} from './backup-storage.js?v=3';
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b)||historySignature(a)===historySignature(b);
const key=r=>r.id;
const countCosts=c=>Object.values(c||{}).reduce((n,r)=>n+(r.accountCost!=null?1:0)+Object.keys(r.games||{}).length,0);
export {MAX_BACKUP_BYTES,checkBackupSize} from '../ledger-db.js?v=1';
export function planBackup(current,source,mode='merge',{checkLedger=true}={}){
 const incoming=core.validateBackup(source),base=core.validateBackup(current);
 if(!incoming.ok||!base.ok)return {error:'Проверка копии не пройдена: '+(incoming.ok?base.errors:incoming.errors).slice(0,3).join(' ')};
 if(!['merge','replace'].includes(mode))return {error:'Неизвестный способ восстановления.'};
 const a=base.value,b=incoming.value;
 // Separate imports on two devices can create different UUIDs for the same RG
 // row. Do not silently duplicate earnings or collapse legitimately repeated
 // records. Block ambiguous merges; an explicit replacement remains possible.
 let overlap=0;
 if(mode==='merge')for(const [x,y,semanticKey] of [[a.sessions,b.sessions,core.sessionKey],[a.finance,b.finance,core.financeKey]]){
  const currentIds=new Set(x.map(key)),incomingIds=new Set(y.map(key));
  const unmatched=new Set(x.filter(r=>!incomingIds.has(r.id)).map(semanticKey));
  // Compare each added operation with the records that will actually remain,
  // including shared IDs and earlier additions from the same file.
  const byTime=new Map();
  const checkManual=x===a.finance&&(x.some(isManual)||y.some(isManual));
  const remember=r=>{
   const time=core.timestampKey(r.timestamp);
   const group=byTime.get(time)||[];
   group.push(r);byTime.set(time,group);
  };
  if(checkManual)x.forEach(remember);
  for(const r of y)if(!currentIds.has(r.id)){
   if(unmatched.has(semanticKey(r))||(checkManual&&byTime.get(core.timestampKey(r.timestamp))?.some(other=>manualOverlap(other,r))))overlap++;
   if(checkManual)remember(r);
  }
 }
 const stats={added:0,removed:0,changed:0,kept:0},lines=[],details=[];
 const pick=(old,next,label)=>{
  const detail=kind=>{if(details.length<50)details.push({label,kind});};
  if(old===undefined){if(next!==undefined){stats.added++;detail('Добавится');}return next;}
  if(next===undefined){if(mode==='replace'){stats.removed++;detail('Удалится');return undefined;}return old;}
  if(same(old,next))return old;
  if(mode==='merge'){stats.kept++;detail('Останется текущая версия');return old;}
  stats.changed++;detail('Заменится');return next;
 };
 function rows(label,x,y,ordered=false){
  const before=new Map(x.map(r=>[key(r),r])),after=new Map(y.map(r=>[key(r),r]));
  const result=[];
  for(const id of new Set([...before.keys(),...after.keys()])){const record=before.get(id)||after.get(id);const desc=label==='Сессии'?record.account+' · '+record.game+' · '+record.startedAt:record.description+' · '+record.timestamp;const r=pick(before.get(id),after.get(id),desc);if(r!==undefined)result.push(r);}
  lines.push([label,x.length,y.length,result.length]);
  if(mode==='replace'){
   // The ledger uses the source order as a tie-breaker for identical timestamps.
   // Diff by ID, but always restore the original sequence from the selected file.
   const commonBefore=ordered?x.filter(r=>after.has(r.id)):[];
   const commonAfter=ordered?y.filter(r=>before.has(r.id)):[];
   if(commonBefore.some((r,i)=>r.id!==commonAfter[i].id)){
    stats.changed++;
    if(details.length<50)details.push({label:'Порядок финансовых операций',kind:'Как в копии'});
   }
   return y;
  }
  return result;
 }
 const sessions=rows('Сессии',a.sessions,b.sessions);
 const combined=rows('Операции',a.finance,b.finance,true);
 // A shared ID with a changed timestamp is not an anchor at either time.
 const retainedTimes=new Map(combined.map(r=>[r.id,core.timestampKey(r.timestamp)]));
 const incomingOrder=b.finance.filter(r=>retainedTimes.get(r.id)===core.timestampKey(r.timestamp)).map(key);
 const finance=mode==='replace'?combined:orderFinanceRows(combined,a.finance.map(key),incomingOrder);
 if(!finance&&!overlap)return {error:orderIssue};
 if(!finance)return {error:'Найдены совпадающие записи с разными ID. '+orderIssue};
 const accountCosts=Object.create(null);
 for(const account of new Set([...Object.keys(a.accountCosts),...Object.keys(b.accountCosts)])){
  const x=core.ownValue(a.accountCosts,account)||{},y=core.ownValue(b.accountCosts,account)||{},games=Object.create(null);
  const accountCost=pick(x.accountCost??undefined,y.accountCost??undefined,account+' · Стоимость аккаунта')??null;
  for(const g of new Set([...Object.keys(x.games||{}),...Object.keys(y.games||{})])){
   const v=pick(core.ownValue(x.games,g),core.ownValue(y.games,g),account+' · '+g);if(v!==undefined)games[g]=v;
  }
  if(accountCost!==null||Object.keys(games).length)accountCosts[account]={accountCost,games};
 }
 lines.push(['Вложения',countCosts(a.accountCosts),countCosts(b.accountCosts),countCosts(accountCosts)]);
 lines.push(['Снимки минут',a.finance.filter(r=>financeKind(r)==='snapshot').length,b.finance.filter(r=>financeKind(r)==='snapshot').length,finance.filter(r=>financeKind(r)==='snapshot').length]);
 // Keep the current journal (including trash); include missing historical entries
 // from the file. Current versions always win, including expired trash payloads.
 const importLog=a.importLog.slice(),seen=new Set(importLog.map(e=>e.id||historySignature(e)));
 for(const e of b.importLog){const id=e.id||historySignature(e);if(!seen.has(id)){seen.add(id);importLog.push(e);}}
 importLog.sort((x,y)=>Date.parse(y.importedAt)-Date.parse(x.importedAt));
 const next={...current,sessions,finance,accountCosts,importLog};
 const verified=core.validateBackup(next);
 if(!verified.ok)return {error:'Результат не прошёл проверку: '+verified.errors.slice(0,3).join(' ')};
 const historyAdded=importLog.length-a.importLog.length;
 lines.push(['Журнал действий',a.importLog.length,b.importLog.length,importLog.length]);
 let error=overlap?'Найдены совпадающие записи с разными ID ('+overlap+'). Объединение может задвоить доход или операции. Используйте проверенную полную замену либо согласуйте записи отдельно.':'';
 let warning='';
 if(checkLedger&&!error&&(a.finance.some(isManual)||finance.some(isManual))){
  const trial=buildFinanceLedger(sessions,finance);
  const baseBook=buildFinanceLedger(a.sessions,a.finance);
  const issue=financialChangeIssue(baseBook,trial,{compareTransfers:mode==='merge'});
  // Explicit replacement preserves the original evidence. A disputed payout
  // stays visible in the journal and is excluded from all confirmed totals.
  if(mode==='replace'&&trial.invalid.length&&trial.rows.every(e=>!e.invalid||['card','steam'].includes(e.kind))){
    warning='Спорные ручные выплаты ('+trial.invalid.length+') сохранятся для сверки и не войдут в подтверждённые итоги.';
  }else if(issue)error='После восстановления нарушится порядок финансовых операций. '+issue;
  if(!error&&mode==='merge'&&b.finance.some(isManual)){
    error=transferChangeIssue(buildFinanceLedger(b.sessions,b.finance),trial)||'';
  }
 }
 const disputed=finance.filter(financeIssue).length;
 if(disputed)warning+=(warning?' ':'')+'Операций для сверки: '+disputed+'. Исходные записи сохранятся без участия в расчётах.';
 return {next:verified.value,stats,lines,details,total:stats.added+stats.removed+stats.changed,historyAdded,warning,error};
}
export function backupChangeCount(current,baseline){
 const plan=planBackup(baseline,current,'replace',{checkLedger:false});
 return plan.next?(plan.total||plan.historyAdded):null;
}
export function reminderStatus({base,current,stamp,days=7,changes=50,now=Date.now()}){
 const hasData=current.sessions.length||current.finance.length||Object.keys(current.accountCosts||{}).length||current.importLog.length;
 if(!base)return {count:null,warning:!!hasData};
 const count=backupChangeCount(current,base);
 // Compare actual records, not fabricated counts or dates.
 const time=Date.parse(stamp||base.exportedAt);
 return {count,warning:count===null?!!hasData:count>0&&(!Number.isFinite(time)||now-time>=days*86400000||count>=changes)};
}
export async function restoreGraphiteBackup({source,mode,expectedRevision},snapshot=prepareSnapshot){
 return withStorageLock(async()=>{
  if(isStorageBlocked()||state.revision!==expectedRevision||!await verifyRevision())return {error:'Данные изменились. Проверьте копию повторно.',stale:true};
  const plan=planBackup(backupPayload(),source,mode);
  if(plan.error||!(plan.total||plan.historyAdded))return {error:plan.error||'Данные совпадают.'};
  try{checkLedgerSize(backupPayload(plan.next));}catch(error){return {error:error.message};}
  let staged;try{staged=await snapshot('before-recovery');}catch(error){return {error:'Не удалось создать снимок. Восстановление остановлено. '+error.message};}
  if(state.revision!==expectedRevision||!await verifyRevision())return {error:'Данные изменились. Восстановление остановлено.',stale:true};
  try{
   await replaceFromBackup(plan.next,null,{preserveBackup:true,snapshot:staged,expectedRevision});
   if(staged?.token)await settleSnapshot().catch(()=>{});
   return {ok:true,plan};
  }catch(error){return {error:error.message};}
 });
}
