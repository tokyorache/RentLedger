import core from '../core.js?v=12';
import {state,historySignature,TRASH_TTL,saveHistoryChange,withStorageLock,isStorageBlocked,verifyRevision,expireHistory} from '../store.js?v=13';
import {orderFinanceRows,orderIssue,buildFinanceLedger,financialChangeIssue,isManual,manualOverlap} from './finance-model.js?v=4';
import {prepareSnapshot,settleSnapshot} from './backup-storage.js?v=3';

const deletion=e=>['delete','rollback'].includes(e.detail?.kind);
export const historyKind=e=>e.detail?.kind||e.action;
export const historyResolved=(e,log)=>log.some(x=>!x.detail?.pending&&x.detail?.ref===e.id);
export const trashDeadline=e=>Date.parse(e.importedAt)+TRASH_TTL;
export function isTrashed(e,log,now=Date.now()){
 return deletion(e)&&!e.detail.pending&&!e.detail.expired&&e.detail.removed.length>0&&now<trashDeadline(e)&&!historyResolved(e,log);
}
export function historyList(log,tab='all',now=Date.now()){
 const resolved=new Set(log.filter(e=>!e.detail?.pending&&e.detail?.ref).map(e=>e.detail.ref));
 return log.filter(e=>!e.detail?.pending&&(tab==='bin'?deletion(e)&&!e.detail.expired&&e.detail.removed.length>0&&now<trashDeadline(e)&&!resolved.has(e.id):tab==='imports'?['import','rollback'].includes(historyKind(e)):true))
  .sort((a,b)=>Date.parse(b.importedAt)-Date.parse(a.importedAt));
}
export function historyGroups(entries){
 const groups=new Map();
 for(const e of entries){
  const at=new Date(e.importedAt),month=at.getFullYear()+'-'+String(at.getMonth()+1).padStart(2,'0'),day=month+'-'+String(at.getDate()).padStart(2,'0');
  if(!groups.has(month))groups.set(month,{key:month,at,count:0,days:new Map()});
  const group=groups.get(month);group.count++;
  if(!group.days.has(day))group.days.set(day,{key:day,at,entries:[]});
  group.days.get(day).entries.push(e);
 }
 return [...groups.values()].map(g=>({...g,days:[...g.days.values()]}));
}
const error=message=>({error:message});
const later=()=>error('После этой операции данные изменились. Сначала проверьте более поздние изменения.');
const sig=historySignature;
export function financeHistoryIssue(sessions,before,after,nextSessions=sessions){
 if(!before.some(isManual)&&!after.some(isManual))return null;
 return financialChangeIssue(buildFinanceLedger(sessions,before),buildFinanceLedger(nextSessions,after));
}
export function planHistoryAction(entry,source=state,now=Date.now()){
 const {importLog:log,sessions,finance}=source,d=entry?.detail;
 if(!d)return error('В старом журнале сохранено только количество записей. Отмена недоступна.');
 if(d.pending)return error('Изменение не завершено. Перезагрузите страницу.');
 if(historyResolved(entry,log))return error('Действие уже выполнено.');
 if(!['import','edit','cost','snap','manual','delete','rollback'].includes(d.kind))return error('Для этого события повторная отмена недоступна.');
 if(deletion(entry)&&!isTrashed(entry,log,now))return error('Срок восстановления истёк.');
 const current=source[d.field];let next;
 if(d.field==='accountCosts'){
  if(!d.costs.length||d.costs.some(c=>sig(core.ownValue(current,c.account)??null)!==sig(c.after)))return later();
  next={...current};
  for(const c of d.costs)c.before===null?delete next[c.account]:Object.defineProperty(next,c.account,{value:c.before,enumerable:true,writable:true,configurable:true});
 }else{
  const byId=new Map(current.map(r=>[r.id,r]));
  if(d.added.some(r=>!byId.has(r.id)||sig(byId.get(r.id))!==r.sig)||
    d.changed.some(r=>!byId.has(r.before.id)||sig(byId.get(r.before.id))!==r.sig)||
    d.removed.some(r=>byId.has(r.id)))return later();
  const added=new Set(d.added.map(r=>r.id)),changed=new Map(d.changed.map(r=>[r.before.id,r.before]));
  next=current.filter(r=>!added.has(r.id)).map(r=>changed.get(r.id)||r).concat(d.removed);
  // Don't restore a row on top of a later re-import of the same RG record.
  const key=d.field==='sessions'?core.sessionKey:core.financeKey;
  const unaffected=current.filter(r=>!added.has(r.id)&&!changed.has(r.id));
  const keys=new Set(unaffected.map(key));
  const returning=[...d.removed,...d.changed.map(r=>r.before)];
  if(returning.some(r=>keys.has(key(r))||d.field==='finance'&&unaffected.some(x=>manualOverlap(x,r))))return error('В журнале уже есть похожая запись. Проверьте дубликаты перед восстановлением.');
  if(d.field==='finance'&&d.removed.length){
    // Older v1 journals carry the order of removed rows only. A tie with a
    // surviving row needs a shared anchor, never an arbitrary append.
    const ids=d.financeOrder||[];
    const known=new Set(ids);
    const order=ids.concat(d.removed.filter(r=>!known.has(r.id)).map(r=>r.id));
    next=orderFinanceRows(next,current.map(r=>r.id),order);
    if(!next)return error(orderIssue);
  }
  const issue=financeHistoryIssue(sessions,finance,d.field==='finance'?next:finance,d.field==='sessions'?next:sessions);
  if(issue)return error(issue);
 }
 const kind=deletion(entry)?'restore':d.kind==='import'?'rollback':['snap','manual'].includes(d.kind)?'delete':'undo';
 return {field:d.field,next,kind,ref:entry.id};
}
export async function applyHistoryAction(id,snapshot=prepareSnapshot){
 return withStorageLock(async()=>{
  if(isStorageBlocked()||!await verifyRevision())return error('Данные недоступны или изменились в другой вкладке. Перезагрузите страницу.');
  if(!await expireHistory())return error('Не удалось проверить срок хранения записей.');
  const entry=state.importLog.find(e=>e.id===id);
  if(!entry)return error('Запись больше недоступна.');
  const plan=planHistoryAction(entry);
  if(plan.error)return plan;
  const revision=state.revision;
  let staged;
  if(plan.kind==='rollback'||(plan.kind==='restore'&&entry.detail.kind==='rollback')){
   try{staged=await snapshot(plan.kind==='rollback'?'before-undo':'before-restore');}catch(e){return error('Не удалось создать снимок. Отмена остановлена. '+(e.message||''));}
   if(revision!==state.revision||!await verifyRevision())return later();
  }
  const event=await saveHistoryChange(plan.field,plan.next,{kind:plan.kind,ref:plan.ref,snapshot:staged,expectedRevision:revision});
  if(event&&staged?.token)await settleSnapshot().catch(()=>{});
  return event?{event}:error('Не удалось сохранить изменение и журнал.');
 });
}
