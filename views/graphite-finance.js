import {saveImportSnapshot} from './backup-storage.js?v=3';
import {applyHistoryAction} from './history-model.js?v=4';
import core from '../core.js?v=12';
import {state,saveHistoryChange,withStorageLock,verifyRevision,isStorageBlocked} from '../store.js?v=13';
import {escapeHtml,money,usdMoney,privateMode,showToast} from '../ui.js?v=2';
import {emitDataChanged} from '../events.js';
import {buildPayoutSummary} from '../selectors.js?v=11';
import {buildAccountRows} from './accounts.js?v=21';
import {bindFinanceJournalEvents} from './finance.js?v=20';
import {buildFinanceLedger,transferChangeIssue,financePeriod,inFinancePeriod,ledgerPage,investmentSummary,createManualFinance,financeKind,isManual,manualOverlap,operationLabels} from './finance-model.js?v=4';
const {RUB_PER_MINUTE,formatDateTime,dayKey,parseFinance,financeKey}=core;
const h=escapeHtml,fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
const mins=n=>n===null||n===undefined?'Нет данных':fmt(n)+' мин';
const cash=n=>n===null||n===undefined?'Нет данных':money(n);
const dollars=n=>n===null||n===undefined?'Нет данных':usdMoney(n);
const pair=(label,value)=>'<div class="gf-kv"><span>'+h(label)+'</span><b>'+h(value)+'</b></div>';
const card=(title,body)=>'<section class="card gf-box"><h2>'+h(title)+'</h2>'+body+'</section>';
const empty=text=>'<p class="gf-empty">'+h(text)+'</p>';
const paths={earned:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',card:'M3 5h18v14H3zM3 10h18',steam:'M8 8h8c3 0 5 4 5 8l-1 2-4-3H8l-4 3-1-2c0-4 2-8 5-8ZM7 10v4m-2-2h4m7 0h.1m3 0h.1',transfer:'M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4',fee:'M5 19 19 5M8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',refund:'M4 10a8 8 0 1 1 3 8M4 4v6h6',other:'M4 4h16v16H4zm4 5h8m-8 5h6',ambiguous:'M12 3 2 21h20ZM12 9v5m0 3h.01',next:'m9 6 6 6-6 6',plus:'M12 4v16M4 12h16',wallet:'M3 6h18v13H3zm12 5h6v5h-6z'};
const icon=kind=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(paths[kind]||paths.other)+'"/></svg>';
const glyph=kind=>'<span class="gf-glyph">'+icon(kind)+'</span>';
const total=(kind,label,v,sub='')=>'<div class="gf-total">'+glyph(kind)+'<div><span>'+h(label)+'</span><strong>'+h(v)+'</strong>'+(sub?'<small>'+h(sub)+'</small>':'')+'</div></div>';
const button=(action,label)=>'<button type="button" data-gf-action="'+action+'">'+label+'</button>';

export function walletMarkup(book,hidden=false){
  if(hidden)return '<div class="gf-wallet-grid"><div><span>Накоплено</span><strong>•••• мин</strong></div><div><span>Баланс RG</span><strong>•••• ₽</strong></div></div>';
  const snapshot=book.snapshot;
  const diff=snapshot&&snapshot.expected!==null?snapshot.value-snapshot.expected:null;
  const status=!snapshot?'Снимок минут не сохранён':diff===null?'Нет расчётного остатка на дату снимка':Math.abs(diff)<.005?'Остаток совпал со снимком':'Расхождение на дату снимка: '+(diff>0?'+':'')+mins(diff);
  return '<div class="gf-wallet-grid"><div><span>'+icon('earned')+' Накоплено</span><strong>'+h(mins(book.minutes))+'</strong><small>'+(book.minutes===null?'Нет подтверждённого остатка':h('≈ '+money(book.minutes*RUB_PER_MINUTE)+' до комиссий'))+'</small></div><div><span>'+icon('wallet')+' Баланс RG</span><strong>'+h(cash(book.mainRub))+'</strong><small>'+(book.mainGrossRub===null?'Остаток основного счёта не известен':h('До возврата 10%; с возвратом: '+money(book.mainGrossRub)))+'</small></div></div>'+
    '<div class="gf-recon"><div><span class="'+(diff!==null&&Math.abs(diff)>.005?'gf-warning':'')+'">'+h(status)+'</span><small>'+h(snapshot?formatDateTime(snapshot.date):'Расчёт по сессиям и операциям')+'</small></div>'+button('snapshot','Сверить')+'</div>'+
    (book.actualAt?'<p class="gf-note">'+(book.mainCalculated?'Расчёт после последнего остатка RG: ':'Последний остаток из RG: ')+h(mins(book.actualMinutes))+' · '+h(formatDateTime(book.actualAt))+'</p>':'<p class="gf-note">Расчётный баланс. Для фактического остатка импортируйте финансовую историю RG.</p>');
}
function payoutTiles(p,hidden){return total('card','На карту',hidden?'•••• ₽':money(p.withdrawnNetRub),'После комиссии')+total('steam','В Steam',hidden?'•••• $':usdMoney(p.withdrawnSteamUsd));}
export function operationMarkup(entry,hidden=false,feeFilter=false){
 if(hidden)return '';
 const r=entry.row,k=entry.kind,q=entry.quantity,desc=r?.description||operationLabels[k],label=operationLabels[k],actual=!!r&&!entry.manual;
 let v='—',sub='',detail='';
 if(k==='earned'){v='+'+mins(q);sub='Из сессий';detail=pair('Сессии',fmt(entry.count))+pair('Начислено',cash(q*RUB_PER_MINUTE));}
 else if(k==='card'){v=feeFilter?'−'+cash(entry.feeRub):cash(entry.net);sub=feeFilter?'Комиссия 3%':'На карту после комиссии';detail=pair('Заявка до комиссии',cash(entry.amount))+pair('Комиссия 3%',cash(entry.feeRub))+pair('На карту',cash(entry.net));}
 else if(k==='steam'){v=dollars(entry.amount);sub=q===null?'Минуты не указаны':'−'+mins(q);detail=pair('Списано минут',mins(q));}
 else if(k==='transfer'){v=feeFilter?(entry.feeMinutes==null?'—':'−'+mins(entry.feeMinutes)):entry.creditMinutes==null?'—':'+'+cash(entry.creditMinutes*RUB_PER_MINUTE);sub=feeFilter?'Комиссия 10% (расчёт)':q===null?'Перенос минут':'−'+mins(q);detail=pair('Переведено до комиссии',mins(q))+pair('Комиссия 10% (расчёт)',mins(entry.feeMinutes))+pair('Зачислено на счёт',entry.creditMinutes==null?'Нет данных':cash(entry.creditMinutes*RUB_PER_MINUTE));}
 else if(k==='fee'||k==='refund'){v=q===null?'—':(k==='fee'?'−':'+')+mins(q);sub='Указано в операции';}
 else {v=r?.amountRaw&&r.amountRaw!=='-'?r.amountRaw:'—';sub=k==='ambiguous'?'Проверьте исходную строку':'Из отчёта RG';}
 if(entry.invalid)sub='Не учтено · требуется сверка';
 if(actual)detail+=pair('Описание RG',desc)+pair('Баланс до',r.balanceBeforeRaw||'—')+pair('Количество',r.quantityRaw||'—')+pair('Баланс после',r.balanceAfterRaw||'—')+pair('Сумма',r.amountRaw||'—');
 detail+=pair('Накоплено после',mins(entry.minutes))+pair('Баланс RG после',entry.main===null?'Нет данных':cash(entry.main*RUB_PER_MINUTE));
 for(const warning of entry.warnings||[])detail+='<p class="gf-warning">'+h(warning)+'</p>';
 if(r)detail+='<div class="gf-row-actions"><button type="button" data-gf-edit="'+h(r.id)+'">Редактировать</button><button type="button" class="gf-danger" data-finance-delete="'+h(r.id)+'" aria-label="Удалить операцию '+h(formatDateTime(entry.date))+'">Удалить</button></div>';
 return '<details class="gf-line"><summary><span class="gf-identity">'+glyph(k)+'<span><b>'+h(k==='other'?desc:label)+'</b><small>'+h(formatDateTime(entry.date))+(entry.manual?' · вручную':'')+'</small></span></span><span class="gf-right"><b>'+h(v)+'</b><small>'+h(sub)+'</small></span>'+icon('next')+'</summary><div class="gf-detail">'+detail+'</div></details>';
}
function payoutMarkup(period){
 const p=period.payouts,rows=period.rows.filter(r=>!r.invalid);
 const sum=(kind,field)=>rows.filter(r=>r.kind===kind&&!r.invalid&&Number.isFinite(r[field])).reduce((n,r)=>n+r[field],0);
 const count=kind=>rows.filter(r=>r.kind===kind).length;
 const known=(kind,field)=>rows.some(r=>r.kind===kind&&Number.isFinite(r[field]));
 const value=(kind,field,format)=>known(kind,field)?format(sum(kind,field)):count(kind)?'Нет данных':format(0);
 return '<div class="gf-equal">'+card('Получено на карту','<strong class="gf-big">'+h(money(p.withdrawnNetRub))+'</strong>'+pair('Заявки до комиссии',money(p.withdrawnRub))+pair('Комиссия за вывод',money(p.withdrawnFeeRub))+pair('Выплаты',fmt(p.withdrawnCardCount)))+
 card('Зачислено в Steam','<strong class="gf-big">'+h(usdMoney(p.withdrawnSteamUsd))+'</strong>'+pair('Списано минут',value('steam','quantity',mins))+pair('Пополнения',fmt(p.withdrawnSteamCount)))+'</div>'+
 card('Переводы и комиссии',pair('Зачислено на счёт RG',value('transfer','creditMinutes',v=>money(v*RUB_PER_MINUTE)))+pair('Комиссия переноса (10%, расчёт)',value('transfer','feeMinutes',mins))+pair('Отдельные удержания',value('fee','quantity',mins))+pair('Возвращено минут',value('refund','quantity',mins))+'<p class="gf-note">Возврат 10% уже включён в обработанные заявки. Комиссия 3% округляется по каждой выплате. Steam показан отдельно.</p>');
}
export function resultMarkup(accounts,payouts,hasFinance,hidden=false){
 if(hidden)return card('Финансовый результат скрыт',empty('Покажите финансовые показатели для просмотра результата.'));
 const s=investmentSummary(accounts,payouts,hasFinance);
 const partialGames=accounts.filter(a=>a.payback.costSource==='games');
 const coverage=s.partial?' · Частичный расчёт'+(partialGames.some(a=>a.payback.partial)
   ?' · учтено '+partialGames.reduce((n,a)=>n+a.payback.covered,0)+' из '+partialGames.reduce((n,a)=>n+a.payback.total,0)+' игр':''):'';
 const meter=s.percent===null?'':'<div class="gf-meter" role="progressbar" aria-label="Окупаемость" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.round(Math.min(100,s.percent))+'"><i style="width:'+Math.min(100,s.percent)+'%"></i></div>';
 const top=s.known===0?'Нет данных':s.cost===0?'Без вложений':fmt(s.percent)+'%';
 const listed=accounts.map(a=>'<button type="button" class="gf-account" data-gf-invest="'+h(a.name)+'"><span><b>'+h(a.name)+'</b><small>Начислено '+h(money(a.payback.allEarned))+'</small></span><span><b>'+h(a.payback.cost===null?'Указать стоимость':money(a.payback.cost))+'</b><small>'+h(a.payback.partial?'Частично':a.payback.cost===null?'Не указана':a.payback.cost===0?'Без вложений':a.payback.fully?'Окупился':fmt(a.payback.percent)+'%')+'</small></span>'+icon('next')+'</button>').join('');
 return '<div class="gf-equal">'+card('Окупаемость','<p class="gf-note">За всё время · аккаунты '+s.known+' из '+s.total+h(coverage)+'</p><strong class="gf-big">'+h(top)+'</strong>'+meter+pair('Указанные вложения',s.known?money(s.cost):'Нет данных')+pair('Начислено по учтённым вложениям',s.known?money(s.earned):'Нет данных')+pair(s.earned>=s.cost?'Сверх вложений':'Осталось окупить',s.known?money(Math.abs(s.earned-s.cost)):'Нет данных'))+
 card('Денежный результат','<p class="gf-note">За всё время · выплаты на карту минус известные затраты</p><strong class="gf-big">'+h(cash(s.net))+'</strong>'+pair('На карту после комиссии',hasFinance?money(payouts.withdrawnNetRub):'Нет данных')+pair('Вложения',s.known?money(s.cost):'Нет данных')+pair('Отдельно в Steam',hasFinance?usdMoney(payouts.withdrawnSteamUsd):'Нет данных')+'<p class="gf-note">'+(s.partial?'Расчёт неполный: укажите недостающие вложения. ':'')+'Остатки и Steam в рублёвый результат не входят.</p>')+'</div>'+card('Вложения по аккаунтам',listed||empty('Импортируйте сессии, чтобы появились аккаунты.'));
}
function mountCurve(holder,points,unit){
 const valid=points.filter(p=>p.value!==null);
 if(!valid.length){holder.innerHTML=empty('Нет данных об остатке за выбранный период.');return;}
 const W=600,H=160,left=8,right=592,base=144,peak=Math.max(1,...valid.map(p=>p.value));
 const coords=points.map((p,i)=>({x:points.length===1?300:left+i*(right-left)/(points.length-1),y:p.value===null?null:base-Math.max(0,p.value)/peak*128,p}));
 const path=coords.map((p,i)=>p.y===null?'':(i===0||coords[i-1].y===null?'M':'L')+p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' ');
 const labels=[...new Set([0,Math.floor((points.length-1)/2),points.length-1])];
 const labelFormat=unit==='year'?{year:'numeric'}:unit==='month'?{month:'short',year:'2-digit'}:{day:'numeric',month:'short'};
 const label=p=>new Date(p.date.slice(0,10)).toLocaleDateString('ru-RU',{...labelFormat,timeZone:'UTC'});
 holder.innerHTML='<div class="gf-reading"><strong></strong><span></span></div><div class="gf-plot"><svg viewBox="0 0 '+W+' '+H+'" aria-hidden="true" preserveAspectRatio="none">'+[16,80,144].map(y=>'<path class="gf-gridline" d="M8 '+y+'H592"/>').join('')+'<path class="gf-curve" d="'+path+'"/><line class="gf-cross" y1="8" y2="144"/><circle class="gf-dot" r="4"/></svg><input type="range" min="0" max="'+(points.length-1)+'" value="'+(points.length-1)+'" aria-label="Остаток минут по точкам графика"></div><div class="gf-scale">'+labels.map(i=>'<span>'+h(label(points[i]))+'</span>').join('')+'</div><p class="gf-note">Расчёт на конец доступных '+(unit==='month'?'месяцев':unit==='year'?'лет':'дней')+' с записями.</p>';
 const slider=holder.querySelector('input'),dot=holder.querySelector('.gf-dot'),cross=holder.querySelector('.gf-cross');
 function pick(i){const c=coords[i],v=mins(c.p.value),d=formatDateTime(c.p.date);holder.querySelector('.gf-reading strong').textContent=v;holder.querySelector('.gf-reading span').textContent=d;slider.value=i;slider.setAttribute('aria-valuetext',d+' · '+v);cross.setAttribute('x1',c.x);cross.setAttribute('x2',c.x);dot.setAttribute('cx',c.x);dot.setAttribute('cy',c.y??base);dot.setAttribute('visibility',c.y===null?'hidden':'visible');}
 slider.addEventListener('input',()=>pick(Number(slider.value)));
 slider.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'){const b=slider.getBoundingClientRect();pick(Math.round(Math.min(1,Math.max(0,(e.clientX-b.left)/b.width))*(points.length-1)));}});
 pick(points.length-1);
}
const localTimestamp=()=>{const d=new Date();return dayKey(d)+'T'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(x=>String(x).padStart(2,'0')).join(':');};

export function mountGraphiteFinance(section,{period,setPeriod,navigate,refreshAccounts,requestImport}){
 const root=document.createElement('div');root.className='gf';
 root.innerHTML='<div class="gf-nav"><div class="gf-tabs" role="group" aria-label="Разделы финансов">'+[['overview','Обзор'],['payouts','Выплаты'],['ledger','Операции'],['result','Результат']].map(([key,title])=>'<button type="button" data-gf-tab="'+key+'" aria-pressed="'+(key==='overview')+'">'+title+'</button>').join('')+'</div><button type="button" class="gf-primary" data-gf-action="add">'+icon('plus')+' Операция</button></div><div class="gf-notice" role="status" hidden></div><section class="gf-editor card" hidden></section><div class="gf-view"><section class="card gf-wallet"></section><div class="gf-period-slot"></div><div class="gf-body"></div></div>';
 section.prepend(root);
 const $=selector=>root.querySelector(selector),editor=$('.gf-editor'),view=$('.gf-view'),body=$('.gf-body'),wallet=$('.gf-wallet'),slot=$('.gf-period-slot');
 const management=document.createElement('details');management.className='gf-management';
 management.innerHTML='<summary>Управление данными</summary><div class="gf-management-actions"><button type="button" class="button" data-gf-action="import">Импорт финансовых операций</button></div>';
 const clearFinance=section.querySelector('#clearFinanceData'),clearConfirm=section.querySelector('#clearFinanceConfirm');
 management.querySelector('.gf-management-actions').append(clearFinance);management.append(clearConfirm);view.append(management);
 bindFinanceJournalEvents(body);
 let tab='overview',filter='all',page=0,lastMode='',book=null;
 const notice=message=>{const el=$('.gf-notice');el.textContent=message;el.hidden=!message;};
 function closeEditor(){editor.hidden=true;editor.replaceChildren();view.hidden=false;}
 function openImport(){requestImport?.();}
 function selectTab(next,reset=true){tab=next;if(reset){filter='all';page=0;}closeEditor();notice('');refresh();}
 function refresh(){
  const hidden=privateMode(),mode=period();if(mode!==lastMode){page=0;lastMode=mode;}
  root.querySelectorAll('[data-gf-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.gfTab===tab)));
  $('.gf-primary').disabled=hidden;
  const clear=management.querySelector('#clearFinanceData');if(clear)clear.disabled=!state.finance.length;
  const count=management.querySelector('#clearFinanceCount');if(count)count.textContent=fmt(state.finance.length);
  if(hidden){closeEditor();notice('');book=null;wallet.hidden=tab!=='overview';wallet.innerHTML=walletMarkup({},true);slot.hidden=tab==='result';body.innerHTML=tab==='overview'?'<div class="gf-split">'+card('Остаток минут',empty('Финансовые показатели скрыты'))+card('Выплаты','<div class="gf-payout-tiles">'+payoutTiles({},true)+'</div>')+'</div>'+card('Последние операции',empty('Финансовые показатели скрыты')):card(tab==='result'?'Финансовый результат скрыт':tab==='payouts'?'Выплаты':'Журнал операций',empty('Финансовые показатели скрыты'));return;}
  book=buildFinanceLedger(state.sessions,state.finance);const selected=financePeriod(book,state.finance,mode),p=selected.payouts;
  wallet.hidden=tab!=='overview';wallet.innerHTML=tab==='overview'?walletMarkup(book):'';slot.hidden=tab==='result';
  if(tab==='result'){const accounts=buildAccountRows(state.sessions,'all',new Date(),state.accountCosts);body.innerHTML=resultMarkup(accounts,buildPayoutSummary(book.confirmed),book.confirmed.some(r=>financeKind(r)!=='snapshot'));return;}
  const issues=book.issues.length?'<p class="gf-note gf-warning" role="status">Записей для сверки: '+new Set(book.issues.map(x=>x.id)).size+'. Фактические остатки из RG не заменяются расчётом.</p>':'';
  const main=tab==='overview'?'<div class="gf-split">'+card('Остаток минут','<div class="gf-chart"></div>')+card('Выплаты','<div class="gf-payout-tiles">'+payoutTiles(p,false)+'</div>'+button('payouts','Подробнее о выплатах '+icon('next')))+'</div>':tab==='payouts'?payoutMarkup(selected):'';
  const list=ledgerPage(selected.rows,tab,filter,page);page=list.page;
  const title=tab==='overview'?'Последние операции':tab==='payouts'?'История выплат':'Журнал операций';
  const tools=tab==='overview'?button('ledger','Все операции '+icon('next')):tab==='ledger'?'<select class="gf-filter" aria-label="Вид операции">'+[['all','Все операции'],['earned','Начисления'],['transfer','Переводы на счёт'],['card','На карту'],['steam','Steam'],['fees','Комиссии'],['ambiguous','Требуют проверки'],['other','Другие операции']].map(([k,v])=>'<option value="'+k+'"'+(k===filter?' selected':'')+'>'+v+'</option>').join('')+'</select>':'';
  const pages=list.last?'<div class="gf-pages"><button type="button" data-gf-action="prev" aria-label="Предыдущая страница" '+(!page?'disabled':'')+'>‹</button><span aria-live="polite">'+(page*list.size+1)+'–'+Math.min((page+1)*list.size,list.total)+' из '+list.total+'</span><button type="button" data-gf-action="next" aria-label="Следующая страница" '+(page===list.last?'disabled':'')+'>›</button></div>':'';
  body.innerHTML=issues+main+'<section class="card gf-box gf-log"><div class="gf-head"><h2>'+title+'</h2>'+tools+'</div>'+ (list.visible.length?list.visible.map(r=>operationMarkup(r,false,filter==='fees')).join(''):empty('За выбранный период операций нет.'))+pages+'</section>';
  if(tab==='overview')mountCurve(body.querySelector('.gf-chart'),selected.points,selected.unit);
 }
 function startEditor(kind='card',row=null){
  if(privateMode())return;
  notice('');editor.hidden=false;view.hidden=true;
  const actual=row&&!isManual(row),snapshot=kind==='snapshot';
  const title=snapshot?'Сверка минут':row?'Редактировать операцию':'Записать операцию';
  const time=row?row.timestamp.replace(' ','T'):localTimestamp();
  editor.innerHTML='<h2>'+title+'</h2><p class="gf-note">'+(snapshot?'Снимок используется только для сравнения. Расчётный баланс не изменится.':actual?'Изменяйте только фактические данные из отчёта RG.':'Локальная запись. Деньги и минуты в RentalGames не перемещаются. Не дублируйте операцию при следующем импорте.')+'</p><form class="gf-form"><div class="gf-fields">'+(actual?'<label>Описание RG<input name="description" required maxlength="500" value="'+h(row.description)+'"></label>':!snapshot?'<label>Операция<select name="kind">'+['card','steam','transfer','fee','refund'].map(k=>'<option value="'+k+'"'+(k===kind?' selected':'')+'>'+operationLabels[k]+'</option>').join('')+'</select></label>':'')+'<label>Дата и время<input name="timestamp" type="datetime-local" step="1" required '+(snapshot?'readonly ':'')+'value="'+h(time)+'" max="'+localTimestamp()+'"></label>'+
  (actual?['balanceBeforeRaw','quantityRaw','balanceAfterRaw','amountRaw'].map((key,i)=>'<label>'+['Баланс до','Количество','Баланс после','Сумма'][i]+'<input name="'+key+'" value="'+h(row[key]||'-')+'" maxlength="80" required></label>').join(''):'<label class="gf-amount-field"><span></span><input name="amount" inputmode="decimal" maxlength="14" placeholder="0,00" value="'+h(row?.amount??'')+'"></label><label class="gf-quantity-field"><span></span><input name="quantity" inputmode="decimal" maxlength="14" placeholder="0" value="'+h(row?.quantity??'')+'"></label>')+'</div><div class="gf-preview" aria-live="polite"></div><p class="gf-error" role="alert"></p><div class="gf-submit">'+button('cancel','Отмена')+'<button type="submit" class="gf-primary">'+(snapshot?'Сохранить снимок':'Сохранить')+'</button></div></form>';
  const form=editor.querySelector('form'),fields=form.elements,preview=editor.querySelector('.gf-preview'),error=editor.querySelector('.gf-error'),submit=form.querySelector('[type=submit]');
  const id=row?.id||'gf-manual-'+crypto.randomUUID();
  let activeKind=fields.kind?.value;
  function candidate(){
   const type=snapshot?'snapshot':fields.kind?.value||kind;
   if(actual){const values=[fields.timestamp.value.replace('T',' '),fields.description.value,fields.balanceBeforeRaw.value,fields.quantityRaw.value,fields.balanceAfterRaw.value,fields.amountRaw.value];if(values.some(v=>/[|\r\n\t]/.test(v)))return {error:'Недопустимый разделитель в поле.'};const p=parseFinance(values.join(' | '));return p.errors.length||p.records.length!==1?{error:'Проверьте дату и значения полей.'}:{row:{...row,...p.records[0],id}};}
   if(fields.kind&&type!==activeKind){fields.amount.value='';fields.quantity.value='';activeKind=type;}
   editor.querySelector('.gf-amount-field').hidden=!['card','steam'].includes(type);
   editor.querySelector('.gf-quantity-field').hidden=!['steam','fee','refund','snapshot'].includes(type);
   editor.querySelector('.gf-amount-field span').textContent=type==='steam'?'Зачислено в Steam, $':'Сумма заявки до комиссии, ₽';
   editor.querySelector('.gf-quantity-field span').textContent=type==='snapshot'?'Минуты по данным RG':type==='refund'?'Возвращено минут':'Списано минут';
   return createManualFinance({kind:type,timestamp:fields.timestamp.value,amount:fields.amount.value,quantity:fields.quantity.value,id});
  }
  function validate(){
   preview.replaceChildren();submit.disabled=true;const c=candidate();if(c.error){error.textContent=c.error;return null;}
   if(row&&!state.finance.some(x=>x.id===row.id&&financeKey(x)===financeKey(row))){error.textContent='Операция изменилась в другой вкладке. Откройте её заново.';return null;}
   if(state.finance.some(x=>x.id!==id&&(financeKey(x)===financeKey(c.row)||manualOverlap(x,c.row)))){error.textContent='Похожая операция уже существует в журнале. Проверьте дубликаты.';return null;}
   const next=row?state.finance.map(x=>x.id===id?c.row:x):[...state.finance,c.row],base=buildFinanceLedger(state.sessions,state.finance),trial=buildFinanceLedger(state.sessions,next);
   const previousInvalid=new Set(base.invalid.map(x=>x.id)),bad=trial.invalid.find(x=>x.id===id||!previousInvalid.has(x.id));
   if(bad){error.textContent=bad.message+(bad.id!==id?' Последующая ручная операция станет некорректной.':'');return null;}
   const issue=transferChangeIssue(base,trial,id);
   if(issue){error.textContent=issue;return null;}
   const entry=trial.rows.find(r=>r.row?.id===id);
   if(entry?.manual&&entry.kind==='transfer'){
     // Freeze the gross quantity shown in the preview using existing v1 fields.
     c.row.quantity=entry.quantity;
     c.row.quantityRaw=entry.quantity+' мин.';
   }
   if(snapshot){const snap=trial.snapshot;preview.innerHTML=pair('По данным RentLedger',mins(snap?.expected))+pair('Расхождение',snap?.expected==null?'Нет данных':mins(snap.value-snap.expected));}
   else if(entry){preview.innerHTML=pair('Накоплено до',mins(entry.beforeMinutes))+pair('Баланс RG до',entry.beforeMain===null?'Нет данных':money(entry.beforeMain*RUB_PER_MINUTE))+(entry.kind==='card'?pair('Комиссия 3%',cash(entry.feeRub))+pair('На карту',cash(entry.net)):entry.kind==='transfer'?pair('Перевод всех минут',mins(entry.quantity))+pair('Комиссия 10% (расчёт)',mins(entry.feeMinutes))+pair('Зачислено на счёт',entry.creditMinutes==null?'Нет данных':money(entry.creditMinutes*RUB_PER_MINUTE)):'')+pair('Накоплено после',mins(entry.minutes))+pair('Баланс RG после',entry.main===null?'Нет данных':money(entry.main*RUB_PER_MINUTE));}
   error.textContent='';submit.disabled=false;return next;
  }
  form.addEventListener('input',validate);form.addEventListener('change',validate);validate();
  form.addEventListener('submit',async e=>{e.preventDefault();if(privateMode())return;const saved=await withStorageLock(async()=>{if(privateMode()||isStorageBlocked()||!await verifyRevision())return false;const next=validate();if(!next)return false;if(row){const rev=state.revision;try{await saveImportSnapshot('before-finance-edit');}catch(error){notice('Не удалось создать снимок. Правка остановлена. '+error.message);return false;}if(state.revision!==rev||!await verifyRevision())return false;}return saveHistoryChange('finance',next,{kind:row?'edit':snapshot?'snap':'manual',type:snapshot?'Сверка минут':'Финансы'});});if(!saved)return;selectTab(snapshot?'overview':'ledger');if(!snapshot){const savedRow=state.finance.find(x=>x.id===id);if(!inFinancePeriod(savedRow.timestamp,core.getPeriodRange(period())))setPeriod('all');const selected=financePeriod(buildFinanceLedger(state.sessions,state.finance),state.finance,period());const index=selected.rows.slice().reverse().findIndex(x=>x.row?.id===id);page=Math.max(0,Math.floor(index/7));}emitDataChanged();notice(snapshot?'Снимок сохранён. Баланс не изменился.':row?'Изменения сохранены.':'Операция записана.');if(row){showToast('Операция изменена','Отменить',async()=>{const result=await applyHistoryAction(saved.id);emitDataChanged();showToast(result.error||'Прежняя запись восстановлена',undefined,undefined,result.error?'warning':'success');});}});
  editor.querySelector('input,select')?.focus();
 }
 root.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b)return;
  if(b.dataset.gfTab){selectTab(b.dataset.gfTab);return;}
  if(b.dataset.gfInvest){navigate('accounts',false,true);refreshAccounts(b.dataset.gfInvest);return;}
  if(b.dataset.gfEdit){const row=state.finance.find(r=>String(r.id)===b.dataset.gfEdit);if(row)startEditor(financeKind(row),row);return;}
  switch(b.dataset.gfAction){case 'import':openImport();break;case 'add':startEditor();break;case 'snapshot':startEditor('snapshot');break;case 'cancel':closeEditor();refresh();break;case 'ledger':selectTab('ledger');break;case 'payouts':selectTab('payouts');break;case 'prev':page--;refresh();body.querySelector('[data-gf-action=prev]')?.focus();break;case 'next':page++;refresh();body.querySelector('[data-gf-action=next]')?.focus();break;}
 });
 root.addEventListener('change',e=>{if(e.target.matches('.gf-filter')){filter=e.target.value;page=0;refresh();body.querySelector('.gf-filter')?.focus();}});
 return {refresh,slot,openImport,showLedger(){selectTab('ledger');setPeriod('all');},leave:()=>{closeEditor();notice('');}};
}
