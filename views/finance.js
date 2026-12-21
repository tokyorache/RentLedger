import core from '../core.js';
import { state, saveFinance, recordImport, recordChange } from '../store.js';
import { money, usdMoney, escapeHtml, pluralRu, showToast, setImportCollapsed } from '../ui.js';
import { renderTrendSvg, renderAccountMonthlyChart } from '../charts.js';
import { emitDataChanged } from '../events.js';

const {
  RUB_PER_MINUTE, financeKey, parseFinance, parseDateTime, formatDateTime,
  getPeriodRange, isInPeriod, isInPreviousPeriod, monthKey, classifyBatch, accountTopupUsd
} = core;

const topupUsd = x => accountTopupUsd(x.description) || 0;
const sumTopupUsd = rows => rows.reduce((sum,x)=>sum+topupUsd(x),0);
function payoutValue(rub,usd,empty='Нет данных'){
 const parts=[];
 if(rub) parts.push(money(rub));
 if(usd) parts.push(usdMoney(usd));
 return parts.length?parts.join(' + '):empty;
}

let parsedFinanceBatch=[];
let checkedFinanceText=null;

export function checkFinance() {
  const sourceText=document.getElementById('financeInput').value;
  const result=parseFinance(sourceText); parsedFinanceBatch=result.records; checkedFinanceText=sourceText;
  const known=new Set(state.finance.map(financeKey));
  const cls=classifyBatch(parsedFinanceBatch,financeKey,known);
  const newCount=cls.newCount, duplicateCount=cls.duplicateCount, duplicateFlags=cls.duplicateFlags;
  const box=document.getElementById('financePreview'), status=document.getElementById('financeStatus');
  status.textContent=`Распознано: ${parsedFinanceBatch.length} · Новых: ${newCount} · Возможных дубликатов: ${duplicateCount} · Ошибок: ${result.errors.length}`;
  let html='';
  if(result.errors.length) html+='<div class="error"><strong>Ошибки проверки</strong><ul>'+result.errors.map(escapeHtml).map(x=>`<li>${x}</li>`).join('')+'</ul></div>';
  if(duplicateCount) html+='<p class="warning">Найдены возможные дубликаты. По умолчанию они не будут добавлены.</p>';
  const balanceWarnings=parsedFinanceBatch.filter(x=>x.balanceBefore!==null&&x.quantity!==null&&x.balanceAfter!==null&&Math.abs((x.balanceBefore+x.quantity)-x.balanceAfter)>0.01);
  if(balanceWarnings.length) html+='<p class="warning"><strong>Проверьте остатки:</strong> в '+balanceWarnings.length+' строках баланс до + количество не совпадает с балансом после. Это предупреждение, а не автоматическое исправление.</p>';
  if(parsedFinanceBatch.length) {
    html+='<div class="sub">Предпросмотр финансовых операций</div><div class="tablewrap" tabindex="0"><table class="preview-table"><thead><tr><th>Дата и время</th><th>Операция</th><th>Баланс до</th><th>Количество</th><th>Баланс после</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>';
    html+=parsedFinanceBatch.slice(0,100).map((x,i)=>{const d=duplicateFlags[i];return `<tr><td>${escapeHtml(x.timestamp)}</td><td>${escapeHtml(x.description)}</td><td>${escapeHtml(x.balanceBeforeRaw)}</td><td>${escapeHtml(x.quantityRaw)}</td><td>${escapeHtml(x.balanceAfterRaw)}</td><td>${escapeHtml(x.amountRaw)}</td><td class="${d?'warning':'status-good'}">${d?'Возможный дубликат':'Новая запись'}</td></tr>`;}).join('')+'</tbody></table></div>';
    if(parsedFinanceBatch.length>100) html+=`<p class="sub">Показаны первые 100 из ${parsedFinanceBatch.length} строк.</p>`;
  }
  if(parsedFinanceBatch.length){
    if(result.errors.length)html+='<p class="warning">Строки с ошибками будут пропущены. Импортируются только корректные финансовые записи.</p>';
    html+='<div class="import-controls"><label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:13px"><input type="checkbox" id="includeFinanceDuplicates"> Импортировать также возможные дубликаты</label><button class="button button-primary" id="confirmFinance" type="button"></button></div>';
  }else if(result.errors.length)html+='<p class="sub">Исправьте строки с ошибками и проверьте данные повторно.</p>';
  box.innerHTML=html;box.style.display='block';
  const btn=document.getElementById('confirmFinance');
  if(btn){
    const checkbox=document.getElementById('includeFinanceDuplicates');
    const updateLabel=()=>{const n=checkbox.checked?parsedFinanceBatch.length:newCount;btn.textContent='Импортировать '+n+' '+pluralRu(n,['запись','записи','записей']);};
    checkbox.addEventListener('change',updateLabel);updateLabel();
    btn.addEventListener('click',()=>{
      if(document.getElementById('financeInput').value!==checkedFinanceText){ alert('Исходный текст изменился после проверки. Проверьте данные повторно.'); return; }
      const include=checkbox.checked, existing=new Set(state.finance.map(financeKey)), batch=new Set();
      const add=parsedFinanceBatch.filter(x=>{const k=financeKey(x), d=existing.has(k)||batch.has(k);batch.add(k);return include||!d;});
      if(!add.length){ status.textContent='Новых финансовых операций нет — импортировать нечего.'; return; }
      add.forEach(x=>state.finance.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),...x}));
      if(!saveFinance()){ status.textContent='Не удалось сохранить финансовые операции.'; emitDataChanged(); return; }
      if(!recordImport('Финансы',parsedFinanceBatch.length+result.errors.length,add.length,duplicateCount,result.errors.length)){ resetFinanceImportState('Финансовые операции сохранены, но журнал изменений записать не удалось. Повторный импорт не нужен.'); emitDataChanged(); return; }
      status.textContent=`Импорт завершён: добавлено ${add.length} операций.`;
      box.innerHTML=`<p class="status-good"><strong>Импорт завершён.</strong> Добавлено операций: ${add.length}.</p>`;
      document.getElementById('financeInput').value='';
      parsedFinanceBatch=[];checkedFinanceText=null;
      showToast('Импорт финансов: добавлено '+add.length+' '+pluralRu(add.length,['операция','операции','операций'])+(result.errors.length?', пропущено строк: '+result.errors.length:'')+'.');
      setImportCollapsed('financeImportCard',true);
      emitDataChanged();
    });
  }
}
let financeJournalBound=false;
function onFinanceJournalClick(event){
 const target=event.target;
 if(!(target instanceof Element)) return;
 const btn=target.closest('[data-finance-delete]');
 if(!btn) return;
 const id=btn.dataset.financeDelete;
 const removed=state.finance.find(x=>String(x.id)===id);
 if(!removed)return;
 state.finance=state.finance.filter(x=>String(x.id)!==id);
 if(!saveFinance()){emitDataChanged();return;}
 recordChange('delete','Финансы',1);
 emitDataChanged();
 showToast('Операция удалена','Отменить',()=>{state.finance.push(removed);if(saveFinance()){recordChange('restore','Финансы',1);emitDataChanged();showToast('Операция восстановлена');}else emitDataChanged();});
}
function bindFinanceJournalEvents(){
 const holder=document.getElementById('financeJournal');
 if(!holder||financeJournalBound)return;
 financeJournalBound=true;
 holder.addEventListener('click',onFinanceJournalClick);
}

export function renderFinance(){
 const sorted=state.finance.slice().sort((a,b)=>String(a.timestamp||'').localeCompare(String(b.timestamp||'')));
  const mode=document.getElementById('globalPeriod')?.value||'30d',now=new Date();
  const period=getPeriodRange(mode,now);
  const caption=mode==='month'?'Текущий месяц · сравнение с аналогичным периодом прошлого месяца':mode==='30d'?'Последние 30 дней · сравнение с предыдущими 30 днями':mode==='year'?'Последние 12 месяцев · сравнение с предыдущими 12 месяцами':'За всё время';
  const currentRows=mode==='all'?sorted:sorted.filter(x=>isInPeriod(x.timestamp,period));
  const previousRows=period.compare?sorted.filter(x=>isInPreviousPeriod(x.timestamp,period)):[];
  const currentPayouts=currentRows.filter(x=>/заявка обработана/i.test(x.description||'')&&Number(x.amount)>0),previousPayouts=previousRows.filter(x=>/заявка обработана/i.test(x.description||'')&&Number(x.amount)>0);
  const sumRows=rows=>rows.reduce((sum,x)=>sum+Number(x.amount||0),0),currentSum=sumRows(currentPayouts),previousSum=sumRows(previousPayouts);
 const currentTopupUsd=sumTopupUsd(currentRows),previousTopupUsd=sumTopupUsd(previousRows);
  const deltaText=(current,previous,unit='')=>{if(!period.compare)return 'Сравнение периодов отключено';if(!previous)return current?'Нет данных в предыдущем периоде':'Без изменений';const pct=(current-previous)/previous*100;return (pct>0?'+':'')+pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'% к предыдущему периоду';};
  const setText=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  setText('financePeriodCaption',caption);
  setText('financePeriodPayouts',payoutValue(currentSum,currentTopupUsd,'0 ₽'));
  setText('financePeriodPayoutsDelta',(currentTopupUsd||previousTopupUsd?'рубли: ':'')+deltaText(currentSum,previousSum));
  setText('financePeriodCount',currentRows.length.toLocaleString('ru-RU'));
  setText('financePeriodCountDelta',deltaText(currentRows.length,previousRows.length));
  const periodBalances=currentRows.filter(x=>x.balanceAfter!==null&&x.balanceAfter!==undefined&&Number.isFinite(Number(x.balanceAfter))).sort((a,b)=>String(a.timestamp).localeCompare(String(b.timestamp)));
  const balanceChange=periodBalances.length>1?Number(periodBalances[periodBalances.length-1].balanceAfter)-Number(periodBalances[0].balanceAfter):null;
  setText('financePeriodBalanceChange',balanceChange===null?'Недостаточно данных':(balanceChange>0?'+':'')+balanceChange.toLocaleString('ru-RU',{maximumFractionDigits:2})+' мин.');

 const balanceRows=sorted.filter(x=>x.balanceAfter!==null&&x.balanceAfter!==undefined&&Number.isFinite(Number(x.balanceAfter))),latestBalance=balanceRows.length?Number(balanceRows[balanceRows.length-1].balanceAfter):null;
 const payoutRows=sorted.filter(x=>/заявка обработана/i.test(x.description||'')&&Number.isFinite(Number(x.amount))&&Number(x.amount)>0),payouts=payoutRows.reduce((s,x)=>s+Number(x.amount),0),topupTotal=sumTopupUsd(sorted);
 const payoutAmounts=payoutRows.map(x=>Number(x.amount)).filter(Number.isFinite),maxPayout=payoutRows.slice().sort((a,b)=>Number(b.amount)-Number(a.amount))[0],latestPayout=payoutRows.slice().sort((a,b)=>String(b.timestamp||'').localeCompare(String(a.timestamp||'')))[0];
 const setPayoutText=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 setPayoutText('payoutInsightCount',payoutRows.length.toLocaleString('ru-RU'));
 setPayoutText('payoutInsightAverage',payoutAmounts.length?money(payouts/payoutAmounts.length):'Нет данных');
 setPayoutText('payoutInsightMaximum',maxPayout?money(Number(maxPayout.amount)):'Нет данных');
 setPayoutText('payoutInsightMaximumDate',maxPayout?formatDateTime(maxPayout.timestamp||''):'Нет данных');
 setPayoutText('payoutInsightLatest',latestPayout?'Последняя обработанная выплата: '+formatDateTime(latestPayout.timestamp||'')+' · '+money(Number(latestPayout.amount)):'Последняя обработанная выплата: нет данных');
 const walletMetric=document.getElementById('financeWallet');if(walletMetric)walletMetric.textContent=latestBalance===null?'Нет данных':latestBalance.toLocaleString('ru-RU',{maximumFractionDigits:2})+' мин.';
 const payoutMetric=document.getElementById('financePayouts');if(payoutMetric)payoutMetric.textContent=(payoutRows.length||topupTotal)?payoutValue(payouts,topupTotal):'Нет данных';
 const countMetric=document.getElementById('financeCount');if(countMetric)countMetric.textContent=state.finance.length.toLocaleString('ru-RU');
 const table=rows=>{
  if(!rows.length)return '<div class="empty">Финансовая история ещё не импортирована.</div>';
  const desktop='<div class="tablewrap finance-journal-desktop" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Операция</th><th>Баланс до</th><th>Количество</th><th>Баланс после</th><th>Сумма</th><th></th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+escapeHtml(formatDateTime(x.timestamp||''))+'</td><td>'+escapeHtml(x.description||'')+'</td><td>'+escapeHtml(x.balanceBeforeRaw||'—')+'</td><td>'+escapeHtml(x.quantityRaw||'—')+'</td><td>'+escapeHtml(x.balanceAfterRaw||'—')+'</td><td>'+escapeHtml(x.amountRaw==='-'&&topupUsd(x)?usdMoney(topupUsd(x)):(x.amountRaw||'—'))+'</td><td><button class="delete-session" data-finance-delete="'+escapeHtml(x.id)+'" type="button">Удалить</button></td></tr>').join('')+'</tbody></table></div>';
  const mobile='<div class="finance-journal-cards">'+rows.map(x=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.timestamp||''))+'</div><div class="mobile-record-field"><span>Операция</span><strong>'+escapeHtml(x.description||'')+'</strong></div><div class="mobile-record-stats"><span><small>Баланс до</small><strong>'+escapeHtml(x.balanceBeforeRaw||'—')+'</strong></span><span><small>Количество</small><strong>'+escapeHtml(x.quantityRaw||'—')+'</strong></span></div><div class="mobile-record-stats"><span><small>Баланс после</small><strong>'+escapeHtml(x.balanceAfterRaw||'—')+'</strong></span><span><small>Сумма</small><strong>'+escapeHtml(x.amountRaw==='-'&&topupUsd(x)?usdMoney(topupUsd(x)):(x.amountRaw||'—'))+'</strong></span><button class="delete-session" data-finance-delete="'+escapeHtml(x.id)+'" type="button">Удалить</button></div></article>').join('')+'</div>';
  return desktop+mobile;
 };
 const journal=document.getElementById('financeJournal');if(journal){journal.className='';journal.innerHTML=table(sorted.slice().reverse());bindFinanceJournalEvents();}
 const byMonth=(rows,valueFn,keepLast)=>{
  const map=new Map();rows.forEach(x=>{const d=parseDateTime(x.timestamp);if(!d)return;const key=monthKey(d),v=valueFn(x);if(v===null||!Number.isFinite(Number(v)))return;if(keepLast||!map.has(key))map.set(key,Number(v));else map.set(key,map.get(key)+Number(v));});
  return [...map.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([key,value])=>({label:key.slice(5,7)+'.'+key.slice(2,4),value}));
 };
 const balanceChart=document.getElementById('financeBalanceChart'),payoutChart=document.getElementById('financePayoutChart');
 if(balanceChart)balanceChart.innerHTML=renderTrendSvg(byMonth(balanceRows,x=>Number(x.balanceAfter),true),'Остаток минут по месяцам','financeBalanceFill','balance');
 if(payoutChart)payoutChart.innerHTML=renderTrendSvg(byMonth(payoutRows,x=>Number(x.amount),false),'Обработанные выплаты по месяцам','financePayoutFill','payout');
 const trendNode=document.getElementById('financeActivityTrend'),granularity=document.getElementById('financeTrendGranularity')?.value||'month';
 if(trendNode){
  const buckets=new Map();
  currentPayouts.forEach(row=>{const d=parseDateTime(row.timestamp);if(!d)return;let key,label;
   if(granularity==='day'){key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');label=d.toLocaleDateString('ru-RU',{day:'2-digit',month:'short'});}
   else if(granularity==='week'){const day=(d.getDay()+6)%7,weekStart=new Date(d.getFullYear(),d.getMonth(),d.getDate()-day);key=weekStart.getFullYear()+'-'+String(weekStart.getMonth()+1).padStart(2,'0')+'-'+String(weekStart.getDate()).padStart(2,'0');label='Нед. '+weekStart.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'});}
   else{key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');label=d.toLocaleDateString('ru-RU',{month:'short',year:'2-digit'});}
   const cur=buckets.get(key)||{label,value:0};cur.value+=Number(row.amount)||0;buckets.set(key,cur);
  });
  const series=[...buckets.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(x=>x[1]).slice(-24);
  trendNode.innerHTML=series.length?renderAccountMonthlyChart(series,'financeActivityTrendChart',{legendLabel:'Выплачено за месяц',ariaLabel:'Помесячная динамика выплат'}):'<div class="empty">Нет обработанных выплат за выбранный период.</div>';
 }
}

export function resetFinanceImportState(message = 'Данные пока не проверены') {
  parsedFinanceBatch = [];
  checkedFinanceText = null;
  const preview = document.getElementById('financePreview'); if (preview) preview.style.display = 'none';
  const status = document.getElementById('financeStatus'); if (status) status.textContent = message;
}
