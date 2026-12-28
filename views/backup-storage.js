// IndexedDB snapshots: atomic FIFO retention, separate from the live database.
import core from '../core.js?v=12';
import {state,historyForBackup,isStorageBlocked} from '../store.js?v=13';
const DB='rentledger-import-snapshots', STORE='timeline', MANUAL='manual';
export const SNAPSHOT_LIMIT=5;
export const SNAPSHOT_NAMES={'before-import':'Перед импортом','before-undo':'Перед отменой импорта','before-restore':'Перед возвратом записей','before-recovery':'Перед восстановлением','before-delete':'Перед удалением сессии','before-finance-edit':'Перед правкой операции'};
export function backupPayload(source=state,now=new Date()){
 return {format:'rg-analytics-backup',version:1,exportedAt:now.toISOString(),sessions:source.sessions,finance:source.finance,importLog:historyForBackup(source.importLog,now.getTime()),accountCosts:source.accountCosts};
}
export function snapshotPayload(stage,source=state,now=new Date()){
 if(!Object.hasOwn(SNAPSHOT_NAMES,stage))throw new Error('Неизвестный вид снимка.');
 return {stage,createdAt:now.toISOString(),backup:backupPayload(source,now)};
}
async function database(factory=globalThis.indexedDB){
 if(!factory)throw new Error('В браузере недоступно локальное хранилище снимков.');
 return new Promise((resolve,reject)=>{
  const req=factory.open(DB,2);let interrupted=false;
  req.onupgradeneeded=()=>{
   const db=req.result,tx=req.transaction;
   const dest=db.createObjectStore(STORE,{keyPath:'id',autoIncrement:true});
   db.createObjectStore(MANUAL);
   if(db.objectStoreNames.contains('snapshots')){
    const old=tx.objectStore('snapshots').getAll();
    old.onsuccess=()=>{for(const entry of old.result.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)))dest.add(entry);db.deleteObjectStore('snapshots');};
   }
  };
  req.onsuccess=()=>{if(interrupted)req.result.close();else{req.result.onversionchange=()=>req.result.close();resolve(req.result);}};
  req.onerror=()=>reject(req.error||new Error('Не удалось открыть хранилище снимков.'));
  req.onblocked=()=>{interrupted=true;reject(new Error('Хранилище снимков занято другой вкладкой.'));};
 });
}
async function transaction(store,mode,operation,factory){
 const db=await database(factory);
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(store,mode);let value;
  tx.oncomplete=()=>resolve(value);
  tx.onabort=()=>reject(tx.error||new Error('Транзакция снимка прервана.'));
  tx.onerror=()=>reject(tx.error||new Error('Не удалось прочитать или сохранить снимок.'));
  try{operation(tx.objectStore(store),v=>{value=v;});}catch(error){tx.abort();reject(error);}
 });}finally{db.close();}
}
export async function saveImportSnapshot(stage,factory=globalThis.indexedDB){
 if(isStorageBlocked())throw new Error('Локальные данные прочитаны не полностью.');
 const entry=snapshotPayload(stage);
 if(!core.validateBackup(entry.backup).ok)throw new Error('Исходные данные не прошли проверку снимка.');
 return transaction(STORE,'readwrite',(store,done)=>{
  const req=store.add(entry);
  req.onsuccess=()=>{
   const keys=store.getAllKeys();
   keys.onsuccess=()=>{for(const key of keys.result.slice(0,-SNAPSHOT_LIMIT))store.delete(key);done(req.result);};
  };
 },factory);
}
// Keep at most one snapshot payload in memory while building the list.
export function snapshotSummaries(factory=globalThis.indexedDB){
 return transaction(STORE,'readonly',(store,done)=>{
  const items=[],req=store.openCursor(null,'prev');
  req.onsuccess=()=>{
   const cursor=req.result;
   if(!cursor)return done(items);
   const {id,stage,createdAt,backup}=cursor.value;
   items.push({id,stage,createdAt,sessions:backup?.sessions?.length||0,finance:backup?.finance?.length||0});
   cursor.continue();
  };
 },factory);
}
export function listSnapshots(factory=globalThis.indexedDB){
 return transaction(STORE,'readonly',(store,done)=>{const req=store.getAll();req.onsuccess=()=>done(req.result.reverse());},factory);
}
export function readSnapshot(id,factory=globalThis.indexedDB){
 return transaction(STORE,'readonly',(store,done)=>{const req=store.get(Number(id));req.onsuccess=()=>done(req.result||null);},factory);
}
export async function readImportSnapshot(stage,factory=globalThis.indexedDB){
 if(!Object.hasOwn(SNAPSHOT_NAMES,stage))throw new Error('Неизвестный вид снимка.');
 return (await listSnapshots(factory)).find(x=>x.stage===stage)||null;
}
export function readManualBackup(factory=globalThis.indexedDB){
 return transaction(MANUAL,'readonly',(store,done)=>{const req=store.get('latest');req.onsuccess=()=>done(req.result||null);},factory);
}
export function saveManualBackup(backup,factory=globalThis.indexedDB){
 return transaction(MANUAL,'readwrite',store=>store.put(backup,'latest'),factory);
}
