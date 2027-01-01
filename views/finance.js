import core from '../core.js?v=12';
import {state,saveHistoryChange,withStorageLock,historySignature} from '../store.js?v=13';
import {showToast,pluralRu,confirmAction} from '../ui.js?v=2';
import {emitDataChanged} from '../events.js';
import {applyHistoryAction,financeHistoryIssue} from './history-model.js?v=4';
const {parseDateTime}=core;

const financeJournalBound=new WeakSet();
async function onFinanceJournalClick(event){
 const target=event.target;
 if(!(target instanceof Element)) return;
 const btn=target.closest('[data-finance-delete]');
 if(!btn) return;
 const id=btn.dataset.financeDelete;
 const removedIndex=state.finance.findIndex(x=>String(x.id)===id);
 if(removedIndex<0)return;
 const removed=state.finance[removedIndex];
 if(!await confirmAction({title:"Удалить операцию?",description:"Действие можно отменить в уведомлении или через историю.",confirmLabel:"Удалить операцию",destructive:true}))return;
 const saved=await withStorageLock(()=>{if(!state.finance.some(x=>x.id===id&&historySignature(x)===historySignature(removed)))return false;const next=state.finance.filter(x=>String(x.id)!==id),issue=financeHistoryIssue(state.sessions,state.finance,next);if(issue){showToast(issue,undefined,undefined,'warning');return false;}return saveHistoryChange('finance',next,{kind:'delete'});});
 if(!saved){emitDataChanged();return;}
 emitDataChanged();
 showToast('Операция удалена','Отменить',async()=>{const result=await applyHistoryAction(saved.id);emitDataChanged();showToast(result.error||'Операция восстановлена',undefined,undefined,result.error?'warning':'success');});
}
export function bindFinanceJournalEvents(holder){
 if(!holder||financeJournalBound.has(holder))return;
 financeJournalBound.add(holder);
 holder.addEventListener('click',onFinanceJournalClick);
}

export function buildFinanceTrend(rows,granularity='month'){
 const buckets=new Map();
 rows.forEach(row=>{const d=parseDateTime(row.timestamp);if(!d)return;let key,label;
  if(granularity==='day'){key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');label=d.toLocaleDateString('ru-RU',{day:'2-digit',month:'short'});}
  else if(granularity==='week'){const day=(d.getDay()+6)%7,weekStart=new Date(d.getFullYear(),d.getMonth(),d.getDate()-day);key=weekStart.getFullYear()+'-'+String(weekStart.getMonth()+1).padStart(2,'0')+'-'+String(weekStart.getDate()).padStart(2,'0');label='Нед. '+weekStart.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'});}
  else{key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');label=d.toLocaleDateString('ru-RU',{month:'short',year:'2-digit'});}
  const cur=buckets.get(key)||{label,value:0};cur.value+=Number(row.amount)||0;buckets.set(key,cur);
 });
 const allSeries=[...buckets.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(x=>x[1]);
 const series=allSeries.slice(-24);
 const grain=granularity==='day'?{legend:'Выведено за день',aria:'Динамика выплат по дням',avg:'В среднем за день',best:'Лучший день',words:['день','дня','дней']}:granularity==='week'?{legend:'Выведено за неделю',aria:'Динамика выплат по неделям',avg:'В среднем за неделю',best:'Лучшая неделя',words:['неделя','недели','недель']}:{legend:'Выведено за месяц',aria:'Динамика выплат по месяцам',avg:'В среднем за месяц',best:'Лучший месяц',words:['месяц','месяца','месяцев']};
 const total=allSeries.reduce((sum,item)=>sum+item.value,0);
 const best=allSeries.reduce((top,item)=>item.value>top.value?item:top,{label:'—',value:0});
 const average=allSeries.length?total/allSeries.length:0;
 const note=series.length<allSeries.length?'На графике — последние 24 группы. Сводка — за весь выбранный период.':'';
 const options={legendLabel:grain.legend,ariaLabel:grain.aria,averageLabel:grain.avg,bestLabel:grain.best,periodLabel:allSeries.length.toLocaleString('ru-RU')+' '+pluralRu(allSeries.length,grain.words),total,average,best,note};
 return {allSeries,series,total,average,best,options};
}
