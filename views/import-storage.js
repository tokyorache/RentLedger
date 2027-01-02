// Shared safety snapshots and import transactions.
import {state,saveHistoryChange,withStorageLock,isStorageBlocked,verifyRevision} from '../store.js?v=13';
import {analyzeImportSource,buildImportReview,importReviewFingerprint,planUndoImport} from './import-model.js?v=2';
import {prepareSnapshot,settleSnapshot} from './backup-storage.js?v=3';
export {snapshotPayload,saveImportSnapshot,readImportSnapshot} from './backup-storage.js?v=3';
const uuid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const makeRows=(valid,existing)=>{
 const ids=new Set(existing.map(r=>r.id));
 return valid.map(u=>{let id;do{id=uuid();}while(ids.has(id));ids.add(id);return {...u.record,id};});
};
const stale=()=>({error:'Данные изменились после проверки. Проверьте обновлённый список и подтвердите импорт снова.',stale:true});
export async function commitGraphiteImport({source,omitted,included,expectedRevision,fingerprint},snapshot=prepareSnapshot){
 return withStorageLock(async()=>{
  if(isStorageBlocked())return {error:'Локальные данные прочитаны не полностью. Импорт остановлен.'};
  if(state.revision!==expectedRevision||!await verifyRevision())return stale();
  const reparsed=analyzeImportSource(source.lines.join('\n'),source.kind);
  const review=buildImportReview(reparsed,{sessions:state.sessions,finance:state.finance,omitted,included});
  if(!review.canApply||importReviewFingerprint(review)!==fingerprint)return stale();
  let staged;try{staged=await snapshot('before-import');}catch(error){return {error:'Не удалось создать снимок. Импорт остановлен. '+(error.message||'')};}
  if(state.revision!==expectedRevision||!await verifyRevision())return stale();
  const isSession=review.kind==='session',field=isSession?'sessions':'finance',type=isSession?'Сессия':'Финансы';
  const rows=makeRows(review.valid,state[field]);
  const event=await saveHistoryChange(field,state[field].concat(rows),{kind:'import',snapshot:staged,expectedRevision,type,total:review.total,duplicates:review.duplicates.length,errors:review.skipped.length});
  if(!event)return {error:'Не удалось сохранить данные и журнал. Импорт не подтверждён.'};
  if(staged?.token)await settleSnapshot().catch(()=>{});
  const logged=true;
  return {historyId:event.id,kind:review.kind,rows:rows.map(r=>({...r})),total:review.total,duplicates:review.duplicates.length,possible:review.duplicates.filter(u=>u.separate===false).length,skipped:review.skipped.length,minutes:review.minutes,income:review.income,logged,undone:false};
 });
}
export async function undoGraphiteImport(batch,snapshot=prepareSnapshot){
 return withStorageLock(async()=>{
  if(batch.undone||isStorageBlocked())return {error:'Отмена недоступна.'};
  if(!await verifyRevision())return {error:'Данные изменились в другой вкладке. Проверьте их и повторите отмену.'};
  const revision=state.revision,plan=planUndoImport(batch,state.sessions,state.finance);
  if(plan.error)return plan;
  let staged;try{staged=await snapshot('before-undo');}catch(error){return {error:'Не удалось создать снимок. Отмена остановлена. '+(error.message||'')};}
  if(state.revision!==revision||!await verifyRevision())return {error:'Данные изменились. Отмена остановлена.'};
  const isSession=batch.kind==='session',field=isSession?'sessions':'finance';
  const event=await saveHistoryChange(field,plan.next,{kind:'rollback',snapshot:staged,expectedRevision:revision,ref:batch.historyId});
  if(!event)return {error:'Не удалось сохранить отмену.'};
  if(staged?.token)await settleSnapshot().catch(()=>{});
  const logged=true;
  return {...batch,undone:true,undoLogged:logged};
 });
}
