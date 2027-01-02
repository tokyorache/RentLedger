// Graphite: the imported RG journal is authoritative; manual records describe
// local operations, not money transfers on RG. No duplicate storage or schema migration.
import core from '../core.js?v=12';
import {buildPayoutSummary, classifyFinanceOperation, cardPayout, buildFinanceLedger, financeKind, isManual, minuteQty, MANUAL_PREFIX, SNAPSHOT} from '../selectors.js?v=11';

export {buildFinanceLedger, financeKind, isManual, MANUAL_PREFIX, SNAPSHOT};

const {timestampKey,dayKey,getPeriodRange,parseFinance}=core;
// Merge two ordered lists per report timestamp. Between consecutive shared
// anchors only one side may introduce rows. Otherwise no unique order exists.
export const orderIssue='Неясен порядок операций с одинаковым временем. Сверьте строки с отчётом RG или выберите проверенную полную копию.';
export function orderFinanceRows(rows, currentIds, sourceIds){
  const index=new Map(),groups=new Map();
  for(const [i,row] of rows.entries()){
    const time=timestampKey(row.timestamp);
    if(!groups.has(time))groups.set(time,{slots:[],left:[],right:[]});
    const group=groups.get(time);
    group.slots.push(i);
    index.set(row.id,{group,row});
  }
  for(const id of currentIds)index.get(id)?.group.left.push(id);
  for(const id of sourceIds)index.get(id)?.group.right.push(id);
  const merged=rows.slice();
  for(const {slots,left,right} of groups.values()){
    if(slots.length<2)continue;
    const a=new Set(left),b=new Set(right);
    let i=0,j=0;
    for(const slot of slots){
      const x=left[i],y=right[j];
      let id;
      if(x!==undefined&&x===y){id=x;i++;j++;}
      else if(x!==undefined&&!b.has(x)&&(y===undefined||a.has(y))){id=x;i++;}
      else if(y!==undefined&&!a.has(y)&&(x===undefined||b.has(x))){id=y;j++;}
      else return null;
      merged[slot]=index.get(id).row;
    }
  }
  return merged;
}
const descriptions={transfer:'Перенос времени.',card:'Заявка обработана.',steam:'Пополнение Steam',fee:'Удержание комиссии.',refund:'Возврат комиссии.',snapshot:SNAPSHOT};
export const operationLabels={earned:'Начисления',transfer:'Перевод на счёт RG',card:'Вывод на карту',steam:'Пополнение Steam',fee:'Удержание комиссии',refund:'Возврат комиссии',ambiguous:'Требует проверки',other:'Операция RG',snapshot:'Сверка минут'};
// An exact timestamp + semantic identity is a possible duplicate only if one
// side is manual. Never merge independent RG rows based on estimated amounts.
export function manualOverlap(a,b){
  if(!isManual(a)&&!isManual(b))return false;
  const time=timestampKey(a.timestamp);
  if(!time||time!==timestampKey(b.timestamp))return false;
  const kind=financeKind(a);
  if(kind!==financeKind(b)||['other','ambiguous','snapshot'].includes(kind))return false;
  if(kind==='transfer')return true;
  if(kind==='card'||kind==='steam')return classifyFinanceOperation(a).amount===classifyFinanceOperation(b).amount;
  return minuteQty(a)!==null&&minuteQty(a)===minuteQty(b);
}
// The index and the pairwise comparison must agree on minute-only v1 labels.
export function manualOverlapCheck(existing){
  const manual=new Map();
  for(const row of existing)if(isManual(row)){
    const time=timestampKey(row.timestamp);
    if(!manual.has(time))manual.set(time,[]);
    manual.get(time).push(row);
  }
  return row=>manual.size>0&&!!manual.get(timestampKey(row.timestamp))?.some(saved=>manualOverlap(saved,row));
}
export function classifyFinanceImportBatch(records,existing){
  const exact=core.classifyBatch(records,core.financeKey,new Set(existing.map(core.financeKey)));
  const overlaps=manualOverlapCheck(existing);
  const manualFlags=records.map(overlaps);
  const duplicateFlags=exact.duplicateFlags.map((flag,i)=>flag||manualFlags[i]);
  const duplicateCount=duplicateFlags.filter(Boolean).length;
  return {duplicateFlags,duplicateCount,newCount:records.length-duplicateCount,manualCount:manualFlags.filter(Boolean).length};
}
export function createManualFinance({kind,timestamp,amount='',quantity='',id},now=new Date()){
  const date=timestampKey(timestamp),current=dayKey(now)+' '+now.toTimeString().slice(0,8);
  if(!Object.hasOwn(descriptions,kind)||!date||date>current)return {error:'Укажите существующую дату и время, не позднее текущего момента.'};
  const parse=(v,decimals,max)=>{
    const s=String(v).trim().replace(/\s/g,'').replace(',','.');
    const pattern=decimals?/^\d{1,9}(?:\.\d{1,2})?$/:/^\d{1,9}$/;
    return pattern.test(s)&&Number(s)<=max?Number(s):null;
  };
  const cash=parse(amount,true,999999999),mins=parse(quantity,true,999999999);
  if(['card','steam'].includes(kind)&&!(cash>0))return {error:'Укажите положительную сумму с точностью до двух знаков.'};
  if(['steam','fee','refund'].includes(kind)&&!(mins>0))return {error:'Укажите положительное количество минут.'};
  if(kind==='snapshot'&&mins===null)return {error:'Укажите остаток минут: ноль или положительное число.'};
  const q=['steam','fee','refund','snapshot'].includes(kind)?mins+' мин.':'-';
  const sum=kind==='card'?cash+' руб.':kind==='steam'?cash+' $':'-';
  const result=parseFinance([String(timestamp).replace('T',' '),descriptions[kind],'-',q,'-',sum].join(' | '));
  if(result.errors.length||result.records.length!==1)return {error:'Не удалось распознать операцию.'};
  return {row:{...result.records[0],id:id||MANUAL_PREFIX+crypto.randomUUID()}};
}

// Legacy transfers without a recorded quantity may only change by explicit
// editing. Compare the same operation before and after each history mutation.
export function transferChangeIssue(before,after,editingId){
  const amounts=new Map(before.rows.filter(e=>e.manual&&e.kind==='transfer'&&!e.invalid&&e.row.id!==editingId)
    .map(e=>[e.row.id,e.creditMinutes]));
  const changed=after.rows.find(e=>e.kind==='transfer'&&amounts.has(e.row.id)&&
    (e.invalid||Math.abs(amounts.get(e.row.id)-e.creditMinutes)>1e-7));
  return changed?'Изменится сумма проведённого перевода от '+core.formatDateTime(changed.row.timestamp,true)+'. Сверьте перевод с RG перед изменением истории.':null;
}

export function financialChangeIssue(before,after,{compareTransfers=true}={}){
  const key=x=>JSON.stringify([x.id,x.message]);
  const existing=new Set(before.invalid.map(key));
  const introduced=after.invalid.find(x=>!existing.has(key(x)));
  return introduced?introduced.message+' Проверьте связанные операции в финансах.':compareTransfers?transferChangeIssue(before,after):null;
}

export function sessionMutationIssue(before,after,finance){
  if(!finance.some(isManual))return null;
  return financialChangeIssue(buildFinanceLedger(before,finance),buildFinanceLedger(after,finance));
}

export function graphiteBalance(sessions,finance,book=buildFinanceLedger(sessions,finance)){
  if(book.mainAt===null||book.main===null)return {balanceMinutes:null,balanceRub:null,balanceAt:null,balanceFeeRub:null,balanceNetRub:null};
  const rub=book.mainGrossRub,payout=cardPayout(rub);
  return {balanceMinutes:book.main,balanceRub:rub,balanceAt:book.mainAt,
    balanceFeeRub:payout?payout.feeKop/100:null,balanceNetRub:payout?payout.netKop/100:null,calculated:book.mainCalculated};
}
export function inFinancePeriod(timestamp,range){
  const day=timestampKey(timestamp)?.slice(0,10);
  return !!day&&(!range.start||(day>=dayKey(range.start)&&day<dayKey(range.end)));
}
export function financePeriod(ledger,finance,mode,now=new Date()){
  const range=getPeriodRange(mode,now);
  const rows=ledger.rows.filter(r=>inFinancePeriod(r.date,range));
  const payouts=buildPayoutSummary(ledger.confirmed.filter(r=>inFinancePeriod(r.timestamp,range)));
  const points=ledger.daily.filter(p=>inFinancePeriod(p.date,range));
  // Calendar days only. ISO date-only parsing is independent of device DST.
  const day=p=>Date.parse(p.date.slice(0,10));
  const span=points.length?day(points.at(-1))-day(points[0]):0;
  const unit=span>3653*86400000?'year':span>90*86400000?'month':'day';
  const buckets=new Map(),length=unit==='year'?4:unit==='month'?7:10;
  for(const p of points)buckets.set(p.date.slice(0,length),p);
  return {rows,payouts,points:[...buckets.values()],unit};
}
export function ledgerPage(rows,tab,filter,page,size=7){
  let list=rows.slice().reverse();
  if(tab==='overview'){const operations=list.filter(r=>r.kind!=='earned');list=(operations.length?operations:list).slice(0,3);}
  else if(tab==='payouts')list=list.filter(r=>['card','steam'].includes(r.kind));
  else if(filter!=='all')list=list.filter(r=>filter==='fees'?['fee','refund','card','transfer'].includes(r.kind):filter==='ambiguous'?r.kind==='ambiguous'||!!r.warnings?.length:r.kind===filter);
  const last=Math.max(0,Math.ceil(list.length/size)-1),index=Math.max(0,Math.min(last,page));
  return {visible:list.slice(index*size,(index+1)*size),total:list.length,page:index,last,size};
}
export function investmentSummary(accounts,payouts,hasFinance){
  const known=accounts.filter(a=>a.payback.cost!==null),cost=known.reduce((n,a)=>n+a.payback.cost,0),earned=known.reduce((n,a)=>n+a.payback.earned,0);
  return {known:known.length,total:accounts.length,cost,earned,percent:cost>0?earned/cost*100:null,
    partial:known.length<accounts.length||known.some(a=>a.payback.partial),net:known.length&&hasFinance?payouts.withdrawnNetRub-cost:null};
}
