import core from '../core.js?v=8';
import { state, saveFinance, recordImport, recordChange, withStorageLock } from '../store.js?v=6';
import { money, usdMoney, escapeHtml, pluralRu, showToast, setImportCollapsed, importStatsText, importNotice, emptyState } from '../ui.js';
import { renderAccountMonthlyChart } from '../charts.js?v=3';
import { buildFinanceSummary, steamWithdrawalUsd, classifyFinanceOperation } from '../selectors.js?v=7';
import { emitDataChanged } from '../events.js';

const {
  financeKey, parseFinance, parseDateTime, formatDateTime,
  getPeriodRange, isInPeriod, classifyBatch
} = core;

const financeDeleteLabel=x=>'Удалить финансовую операцию '+formatDateTime(x.timestamp||'')+(x.description?', '+x.description:'');
const steamUsd = x => steamWithdrawalUsd(x) || 0;

let parsedFinanceBatch=[];
let checkedFinanceText=null;

export function checkFinance() {
  const sourceText=document.getElementById('financeInput').value;
  const result=parseFinance(sourceText); parsedFinanceBatch=result.records; checkedFinanceText=sourceText;
  const known=new Set(state.finance.map(financeKey));
  const cls=classifyBatch(parsedFinanceBatch,financeKey,known);
  const newCount=cls.newCount, duplicateCount=cls.duplicateCount, duplicateFlags=cls.duplicateFlags;
  const box=document.getElementById('financePreview'), status=document.getElementById('financeStatus');
  status.textContent=importStatsText({recognized:parsedFinanceBatch.length,fresh:newCount,duplicates:duplicateCount,errors:result.errors.length});
  let html='';
  if(result.errors.length) html+=importNotice('error','Ошибки проверки','<ul>'+result.errors.map(escapeHtml).map(x=>`<li>${x}</li>`).join('')+'</ul>');
  if(duplicateCount) html+=importNotice('warning','Возможные дубликаты','<p>Они не будут импортированы, если не включить параметр ниже.</p>');
  const balanceWarnings=parsedFinanceBatch.filter(x=>x.balanceBefore!==null&&x.quantity!==null&&x.balanceAfter!==null&&Math.abs((x.balanceBefore+x.quantity)-x.balanceAfter)>0.01);
  if(balanceWarnings.length) html+=importNotice('warning','Проверьте остатки','<p>В '+balanceWarnings.length+' строках баланс до + количество не совпадает с балансом после. Импорт не блокируется, значения не исправляются автоматически.</p>');
  if(parsedFinanceBatch.length) {
    html+='<div class="sub">Предпросмотр финансовых операций</div><div class="tablewrap" tabindex="0"><table class="preview-table"><thead><tr><th>Дата и время</th><th>Операция</th><th>Баланс до</th><th>Количество</th><th>Баланс после</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>';
    html+=parsedFinanceBatch.slice(0,100).map((x,i)=>{const d=duplicateFlags[i];return `<tr><td>${escapeHtml(x.timestamp)}</td><td>${escapeHtml(x.description)}</td><td>${escapeHtml(x.balanceBeforeRaw)}</td><td>${escapeHtml(x.quantityRaw)}</td><td>${escapeHtml(x.balanceAfterRaw)}</td><td>${escapeHtml(x.amountRaw)}</td><td class="${d?'warning':'status-good'}">${d?'Возможный дубликат':'Новая запись'}</td></tr>`;}).join('')+'</tbody></table></div>';
    if(parsedFinanceBatch.length>100) html+=`<p class="sub">Показаны первые 100 из ${parsedFinanceBatch.length} строк.</p>`;
  }
  if(parsedFinanceBatch.length){
    if(result.errors.length)html+=importNotice('warning','Строки с ошибками','<p>Они будут пропущены. Импортируются только корректные записи.</p>');
    html+='<div class="import-controls"><label style="display:flex;gap:8px;align-items:center;color:var(--color-text);font-size:var(--font-md)"><input type="checkbox" id="includeFinanceDuplicates"> Импортировать также возможные дубликаты</label><button class="button button-primary" id="confirmFinance" type="button"></button></div>';
  }else if(result.errors.length)html+='<p class="sub">Исправьте строки с ошибками и проверьте данные повторно.</p>';
  box.innerHTML=html;box.style.display='block';box.scrollIntoView?.({block:'nearest'});
  const btn=document.getElementById('confirmFinance');
  if(btn){
    const checkbox=document.getElementById('includeFinanceDuplicates');
    const updateLabel=()=>{const n=checkbox.checked?parsedFinanceBatch.length:newCount;btn.disabled=n===0;btn.textContent=n===0?'Новых записей нет':'Импортировать '+n+' '+pluralRu(n,['запись','записи','записей']);};
    checkbox.addEventListener('change',updateLabel);updateLabel();
    btn.addEventListener('click',()=>withStorageLock(()=>{
      if(document.getElementById('financeInput').value!==checkedFinanceText){ showToast('Текст изменился после проверки — проверьте данные повторно.', undefined, undefined, 'warning'); return; }
      const include=checkbox.checked, existing=new Set(state.finance.map(financeKey)), batch=new Set();
      const add=parsedFinanceBatch.filter(x=>{const k=financeKey(x), d=existing.has(k)||batch.has(k);batch.add(k);return include||!d;});
      if(!add.length){ status.textContent='Новых записей нет — импортировать нечего.'; return; }
      add.forEach(x=>state.finance.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),...x}));
      if(!saveFinance()){ status.textContent='Не удалось сохранить финансовые операции.'; emitDataChanged(); return; }
      if(!recordImport('Финансы',parsedFinanceBatch.length+result.errors.length,add.length,duplicateCount,result.errors.length)){ resetFinanceImportState('Финансовые операции сохранены, но журнал изменений записать не удалось. Повторный импорт не нужен.'); emitDataChanged(); return; }
      status.textContent='Импорт завершён: добавлено '+add.length+'; строк с ошибками пропущено: '+result.errors.length+'.';
      box.innerHTML=importNotice('success','Импорт завершён','<p>Добавлено записей: '+add.length+'. Строк с ошибками пропущено: '+result.errors.length+'.</p>');
      document.getElementById('financeInput').value='';
      parsedFinanceBatch=[];checkedFinanceText=null;
      showToast('Импорт завершён: добавлено '+add.length+'; строк с ошибками пропущено: '+result.errors.length+'.', undefined, undefined, 'success');
      setImportCollapsed('financeImportCard',true);
      emitDataChanged();
    }));
  }
}
let financeJournalBound=false;
async function onFinanceJournalClick(event){
 const target=event.target;
 if(!(target instanceof Element)) return;
 const btn=target.closest('[data-finance-delete]');
 if(!btn) return;
 const id=btn.dataset.financeDelete;
 const removedIndex=state.finance.findIndex(x=>String(x.id)===id);
 if(removedIndex<0)return;
 const removed=state.finance[removedIndex];
 const saved=await withStorageLock(()=>{state.finance=state.finance.filter(x=>String(x.id)!==id);if(!saveFinance())return false;recordChange('delete','Финансы',1);return true;});
 if(!saved){emitDataChanged();return;}
 emitDataChanged();
 showToast('Операция удалена','Отменить',async()=>{const restored=await withStorageLock(()=>{state.finance.splice(Math.min(removedIndex,state.finance.length),0,removed);if(!saveFinance())return false;recordChange('restore','Финансы',1);return true;});if(restored){emitDataChanged();showToast('Операция восстановлена', undefined, undefined, 'success');}else emitDataChanged();});
}
function bindFinanceJournalEvents(){
 const holder=document.getElementById('financeJournal');
 if(!holder||financeJournalBound)return;
 financeJournalBound=true;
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

export function renderFinance(){
 const sorted=state.finance.slice().sort((a,b)=>String(a.timestamp||'').localeCompare(String(b.timestamp||'')));
  const mode=document.getElementById('financePeriod')?.value||'30d',now=new Date();
  const period=getPeriodRange(mode,now);
  const currentRows=mode==='all'?sorted:sorted.filter(x=>isInPeriod(x.timestamp,period));
  const currentPayouts=currentRows.filter(x=>classifyFinanceOperation(x).kind==='card');

 const summary=buildFinanceSummary(state.sessions,state.finance);
 const earnedMetric=document.getElementById('financeEarned');if(earnedMetric)earnedMetric.textContent=summary.sessionCount?money(summary.earnedRub):'Нет данных';
 const earnedHint=document.getElementById('financeEarnedHint');if(earnedHint)earnedHint.textContent=summary.sessionCount?summary.sessionCount.toLocaleString('ru-RU')+' '+pluralRu(summary.sessionCount,['сессия','сессии','сессий'])+' · '+summary.earnedMinutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин':'Нет импортированных сессий';
 const withdrawnParts=[];if(summary.withdrawnCardCount)withdrawnParts.push(money(summary.withdrawnRub));if(summary.withdrawnSteamCount)withdrawnParts.push(usdMoney(summary.withdrawnSteamUsd));
 const withdrawnMetric=document.getElementById('financeWithdrawn');if(withdrawnMetric)withdrawnMetric.textContent=withdrawnParts.length?withdrawnParts.join(' + '):(summary.operationsCount?money(0):'Нет данных');
 const withdrawnHintParts=[];if(summary.withdrawnCardCount)withdrawnHintParts.push(summary.withdrawnCardCount.toLocaleString('ru-RU')+' '+pluralRu(summary.withdrawnCardCount,['выплата','выплаты','выплат'])+' на карту');if(summary.withdrawnSteamCount)withdrawnHintParts.push(summary.withdrawnSteamCount.toLocaleString('ru-RU')+' '+pluralRu(summary.withdrawnSteamCount,['выплата','выплаты','выплат'])+' на Steam-баланс');
 const withdrawnHint=document.getElementById('financeWithdrawnHint');if(withdrawnHint)withdrawnHint.textContent=withdrawnHintParts.length?withdrawnHintParts.join(' · ')+(summary.lastWithdrawalAt?' · последняя '+formatDateTime(summary.lastWithdrawalAt):''):(summary.operationsCount?'Обработанных заявок пока нет':'Нет импортированных операций');
 const balanceMetric=document.getElementById('financeBalanceNow');if(balanceMetric)balanceMetric.textContent=summary.balanceRub===null?'Нет данных':money(summary.balanceRub);
 const balanceHint=document.getElementById('financeBalanceHint');if(balanceHint)balanceHint.textContent=summary.balanceRub===null?(summary.operationsCount?'Нет строк с «баланс после»':'Нет импортированных операций'):summary.balanceMinutes.toLocaleString('ru-RU',{maximumFractionDigits:2})+' мин · возврат 10% учтён · по балансу от '+formatDateTime(summary.balanceAt||'');
 const countMetric=document.getElementById('financeCount');if(countMetric)countMetric.textContent='Операций: '+state.finance.length.toLocaleString('ru-RU')+(summary.ambiguousCount?' · '+summary.ambiguousCount+' требуют проверки':'');
 const clearFinanceButton=document.getElementById('clearFinanceData');if(clearFinanceButton)clearFinanceButton.disabled=state.finance.length===0;
 const clearFinanceCount=document.getElementById('clearFinanceCount');if(clearFinanceCount)clearFinanceCount.textContent=state.finance.length.toLocaleString('ru-RU');
 const table=rows=>{
  if(!rows.length)return '<div class="empty">'+emptyState('Финансовая история ещё не импортирована','Вставьте таблицу выше и нажмите «Проверить финансовые данные».')+'</div>';
  const desktop='<div class="tablewrap finance-journal-desktop" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Операция</th><th>Баланс до</th><th>Количество</th><th>Баланс после</th><th>Сумма</th><th><span class="sr-only">Действия</span></th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+escapeHtml(formatDateTime(x.timestamp||''))+'</td><td>'+escapeHtml(x.description||'')+'</td><td>'+escapeHtml(x.balanceBeforeRaw||'—')+'</td><td>'+escapeHtml(x.quantityRaw||'—')+'</td><td>'+escapeHtml(x.balanceAfterRaw||'—')+'</td><td>'+escapeHtml(x.amountRaw==='-'&&steamUsd(x)?usdMoney(steamUsd(x)):(x.amountRaw||'—'))+'</td><td><button class="delete-session" data-finance-delete="'+escapeHtml(x.id)+'" type="button" aria-label="'+escapeHtml(financeDeleteLabel(x))+'">Удалить</button></td></tr>').join('')+'</tbody></table></div>';
  const mobile='<div class="finance-journal-cards">'+rows.map(x=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.timestamp||''))+'</div><div class="mobile-record-field"><span>Операция</span><strong>'+escapeHtml(x.description||'')+'</strong></div><div class="mobile-record-stats"><span><small>Баланс до</small><strong>'+escapeHtml(x.balanceBeforeRaw||'—')+'</strong></span><span><small>Количество</small><strong>'+escapeHtml(x.quantityRaw||'—')+'</strong></span></div><div class="mobile-record-stats"><span><small>Баланс после</small><strong>'+escapeHtml(x.balanceAfterRaw||'—')+'</strong></span><span><small>Сумма</small><strong>'+escapeHtml(x.amountRaw==='-'&&steamUsd(x)?usdMoney(steamUsd(x)):(x.amountRaw||'—'))+'</strong></span><button class="delete-session" data-finance-delete="'+escapeHtml(x.id)+'" type="button" aria-label="'+escapeHtml(financeDeleteLabel(x))+'">Удалить</button></div></article>').join('')+'</div>';
  return desktop+mobile;
 };
 const journal=document.getElementById('financeJournal');if(journal){journal.className='';journal.innerHTML=table(sorted.slice().reverse());bindFinanceJournalEvents();}
 const trendNode=document.getElementById('financeActivityTrend'),granularity=document.getElementById('financeTrendGranularity')?.value||'month';
 if(trendNode){
  const trend=buildFinanceTrend(currentPayouts,granularity);
  trendNode.classList.toggle('is-empty',!trend.series.length);
  trendNode.innerHTML=trend.series.length?renderAccountMonthlyChart(trend.series,'financeActivityTrendChart',trend.options):'<div class="empty finance-trend-empty">'+emptyState('Нет обработанных выплат за выбранный период','Измените период или гранулярность графика.')+'</div>';
 }
}

export function resetFinanceImportState(message = 'Данные пока не проверены') {
  parsedFinanceBatch = [];
  checkedFinanceText = null;
  const preview = document.getElementById('financePreview'); if (preview) preview.style.display = 'none';
  const status = document.getElementById('financeStatus'); if (status) status.textContent = message;
}
