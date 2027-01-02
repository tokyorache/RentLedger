import {financeIssue} from '../selectors.js?v=11';
import {prepareSnapshot,settleSnapshot} from './backup-storage.js?v=3';
import {applyHistoryAction} from './history-model.js?v=4';
import core from '../core.js?v=12';
import {state,saveHistoryChange,withStorageLock,verifyRevision,isStorageBlocked} from '../store.js?v=13';
import {escapeHtml,money,usdMoney,showToast} from '../ui.js?v=2';
import {emitDataChanged} from '../events.js';
import {buildPayoutSummary} from '../selectors.js?v=11';
import {bindFinanceJournalEvents} from './finance.js?v=20';
import {buildFinanceLedger,transferChangeIssue,financePeriod,inFinancePeriod,ledgerPage,graphiteBalance,investmentSummary,createManualFinance,financeKind,isManual,manualOverlap,operationLabels} from './finance-model.js?v=4';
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
const button=(action,label)=>'<button type="button" data-gf-action="'+action+'">'+label+'</button>';

const note=text=>'<p class="gf-note">'+h(text)+'</p>';
const big=value=>'<strong class="gf-big">'+h(value)+'</strong>';
const source=book=>!book.mainAt?'Нет данных о счёте':book.mainCalculated?'расчётный остаток':'остаток из RG';
export function walletMarkup(book){

  const main=book.mainAt?mins(book.main)+' · '+source(book):source(book);
  const pending=book.minutes==null?'Нет данных о накоплениях':'≈ '+money(book.minutes*RUB_PER_MINUTE)+' · ещё не перенесено';
  return `<div class="gf-wallet-grid">
    <div><span>${icon('wallet')} На счёте RG</span><strong>${h(cash(book.mainAt?book.mainRub:null))}</strong><small>${h(main)}</small></div>
    <div><span>${icon('earned')} Накоплено</span><strong>${book.minutes==null?'Нет данных':fmt(book.minutes)+' <small>мин</small>'}</strong><small>${h(pending)}</small></div>
  </div>`+button('balance','Подробнее о балансе'+icon('next'));
}
export function balanceDetails(book){
  const b=graphiteBalance([],[],book);
  if(b.balanceNetRub===null)return empty('Для расчёта выплаты нужен остаток счёта RG. Импортируйте финансовую историю.');
  return note('Ориентировочно на карту')+big(cash(b.balanceNetRub))+
    pair('Остаток счёта RG',cash(book.mainRub))+pair('Возврат 10% при выводе','+'+cash(b.balanceRub-book.mainRub))+
    pair('До комиссии за вывод',cash(b.balanceRub))+pair('Комиссия 3%','−'+cash(b.balanceFeeRub))+
    note('Основа расчёта — '+source(book)+' на '+formatDateTime(book.mainAt)+'. Неперенесённые минуты сюда не входят. Фактическая сумма зависит от условий заявки.');
}
export function reconciliation(book){
  const snap=book.snapshot,diff=snap?.expected!=null?snap.value-snap.expected:null;
  const count=book.rows.filter(r=>r.invalid||r.warnings?.length||r.kind==='ambiguous').length;
  const mismatch=diff!==null&&Math.abs(diff)>=.005;
  const status=mismatch?'Расхождение со снимком':!snap?'Снимок минут не сохранён':diff===null?'Нечего сравнить со снимком':'Остаток совпал со снимком';
  return {count,diff,mismatch,status,summary:[count?'Требуют проверки · '+count:'',mismatch||!count?status:''].filter(Boolean).join(' · ')};
}
function reconcileDetails(book){
  const {count,diff,status}=reconciliation(book),snap=book.snapshot;
  return (book.actualAt?pair('Последний остаток из RG',mins(book.actualMinutes))+note(formatDateTime(book.actualAt)):note('Нет подтверждённого остатка RG.'))+
    pair('Накоплено сейчас',mins(book.minutes))+
    (snap?pair('Снимок · '+formatDateTime(snap.date),mins(snap.value))+pair('Расчёт на дату снимка',mins(snap.expected))+pair('Расхождение',mins(diff)):'')+
    note(status+'. Снимок нужен только для сравнения и не меняет остатки.')+
    (count?button('review','Записи для проверки · '+count+icon('next')):'')+button('snapshot','Сохранить снимок минут');
}
function payoutAmount(p,kind){
  if(kind==='card')return p.withdrawnCardCount?cash(p.withdrawnNetRub):'Нет выплат';
  return p.withdrawnSteamCount?dollars(p.withdrawnSteamUsd):'Нет пополнений';
}
export function payoutDetails(book,kind){
  const p=buildPayoutSummary(book.confirmed);
  if(!(kind==='card'?p.withdrawnCardCount:p.withdrawnSteamCount)){
    return empty(payoutAmount(p,kind))+button(kind+'-log','Показать операции'+icon('next'));
  }
  const steam=book.rows.filter(r=>r.kind==='steam'&&!r.invalid);
  const quantity=steam.length&&steam.every(r=>Number.isFinite(r.quantity))?steam.reduce((sum,r)=>sum+r.quantity,0):null;
  return big(payoutAmount(p,kind))+(kind==='card'?
    pair('Заявки до комиссии',cash(p.withdrawnRub))+pair('Комиссия за вывод',cash(p.withdrawnFeeRub))+pair('Выплаты',fmt(p.withdrawnCardCount))+
    note('Возврат 10% уже учтён в обработанных заявках. Комиссия 3% округляется по каждой выплате.'):
    pair('Списано минут',mins(quantity))+pair('Пополнения',fmt(p.withdrawnSteamCount)))+
    button(kind+'-log','Показать операции'+icon('next'));
}
function overview(book){
  const p=buildPayoutSummary(book.confirmed);
  const tile=(kind,title,sub)=>`<button type="button" class="gf-total" data-gf-action="${kind}" ${''}>
    ${glyph(kind)}<span><span>${title}</span><strong>${h(payoutAmount(p,kind))}</strong><small>${sub}</small></span>${icon('next')}</button>`;
  const status=reconciliation(book);
  const check=`<button type="button" class="card gf-check" data-gf-action="reconcile">
    ${glyph(status.count||status.mismatch?'ambiguous':'earned')}<span><b>Сверка данных</b>
    <small class="${status.count||status.mismatch?'gf-warning':''}">${h(status.summary)}</small></span>${icon('next')}</button>`;
  return '<div class="gf-overview">'+card('Средства в RentalGames',walletMarkup(book))+
    card('Получено за всё время',tile('card','На карту','После комиссии')+tile('steam','В Steam','Зачислено в кошелёк'))+check+'</div>'+
    (book?.actualAt?note('Последний остаток из RG · '+formatDateTime(book.actualAt)):'');
}
export function journalPage(rows,filter,page){
  const movements=filter==='all'?rows.filter(r=>r.kind!=='earned'):rows;
  return ledgerPage(movements,'ledger',filter,page);
}
export function operationMarkup(entry,feeFilter=false){

 const r=entry.row,k=entry.kind,q=entry.quantity,desc=r?.description||operationLabels[k],label=operationLabels[k],actual=!!r&&!entry.manual;
 let v='—',sub='',detail='';
 if(k==='earned'){v='+'+mins(q);sub='Из сессий';detail=pair('Сессии',fmt(entry.count))+pair('Начислено',cash(q*RUB_PER_MINUTE));}
 else if(k==='card'){v=feeFilter?'−'+cash(entry.feeRub):cash(entry.net);sub=feeFilter?'Комиссия 3%':'После комиссии';detail=pair('Заявка до комиссии',cash(entry.amount))+pair('Комиссия 3%',cash(entry.feeRub))+pair('На карту',cash(entry.net));}
 else if(k==='steam'){v=dollars(entry.amount);sub=q===null?'Минуты не указаны':'−'+mins(q);detail=pair('Списано минут',mins(q));}
 else if(k==='transfer'){v=feeFilter?(entry.feeMinutes==null?'—':'−'+mins(entry.feeMinutes)):entry.creditMinutes==null?'—':'+'+cash(entry.creditMinutes*RUB_PER_MINUTE);sub=feeFilter?'Комиссия 10% (расчёт)':q===null?'Перенос минут':'−'+mins(q);detail=pair('Переведено до комиссии',mins(q))+pair('Комиссия 10% (расчёт)',mins(entry.feeMinutes))+pair('Зачислено на счёт',entry.creditMinutes==null?'Нет данных':cash(entry.creditMinutes*RUB_PER_MINUTE));}
 else if(k==='fee'||k==='refund'){v=q===null?'—':(k==='fee'?'−':'+')+mins(q);sub='Указано в операции';}
 else {v=r?.amountRaw&&r.amountRaw!=='-'?r.amountRaw:'—';sub=k==='ambiguous'?'Проверьте исходную строку':'Из отчёта RG';}
 if(entry.invalid)sub='Не учтено · требуется сверка';
 if(actual||k==='ambiguous')detail+=pair('Описание RG',desc)+pair('Баланс до',r.balanceBeforeRaw||'—')+pair('Количество',r.quantityRaw||'—')+pair('Баланс после',r.balanceAfterRaw||'—')+pair('Сумма',r.amountRaw||'—');
 detail+=pair('Накоплено после',mins(entry.minutes))+pair('Баланс RG после',entry.main===null?'Нет данных':cash(entry.main*RUB_PER_MINUTE));
 for(const warning of entry.warnings||[])detail+='<p class="gf-warning">'+h(warning)+'</p>';
 if(r)detail+='<div class="gf-row-actions"><button type="button" data-gf-edit="'+h(r.id)+'">Редактировать</button><button type="button" class="gf-danger" data-finance-delete="'+h(r.id)+'" aria-label="Удалить операцию '+h(formatDateTime(entry.date))+'">Удалить</button></div>';
 return '<details class="gf-line"><summary><span class="gf-identity">'+glyph(k)+'<span><b>'+h(k==='other'?desc:label)+'</b><small>'+h(formatDateTime(entry.date))+(entry.manual?' · вручную':'')+'</small></span></span><span class="gf-date">'+h(formatDateTime(entry.date))+(entry.manual?' · вручную':'')+'</span><span class="gf-right"><b>'+h(v)+'</b><small>'+h(sub)+'</small></span>'+icon('next')+'</summary><div class="gf-detail">'+detail+'</div></details>';
}
export function resultMarkup(accounts,payouts,hasFinance){

 const s=investmentSummary(accounts,payouts,hasFinance);
 const partialGames=accounts.filter(a=>a.payback.costSource==='games');
 const coverage=s.partial?' · Частичный расчёт'+(partialGames.some(a=>a.payback.partial)
   ?' · учтено '+partialGames.reduce((n,a)=>n+a.payback.covered,0)+' из '+partialGames.reduce((n,a)=>n+a.payback.total,0)+' игр':''):'';
 const meter=s.percent===null?'':'<div class="gf-meter" role="progressbar" aria-label="Окупаемость" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.round(Math.min(100,s.percent))+'"><i style="width:'+Math.min(100,s.percent)+'%"></i></div>';
 const top=s.known===0?'Нет данных':s.cost===0?'Без вложений':fmt(s.percent)+'%';
 const listed=accounts.map(a=>'<button type="button" class="gf-account" data-gf-invest="'+h(a.name)+'"><span><b>'+h(a.name)+'</b><small>Начислено '+h(money(a.payback.allEarned))+'</small></span><span><b>'+h(a.payback.cost===null?'Указать стоимость':money(a.payback.cost))+'</b><small>'+h(a.payback.partial?'Частично':a.payback.cost===null?'Не указана':a.payback.cost===0?'Без вложений':a.payback.fully?'Окупился':fmt(a.payback.percent)+'%')+'</small></span>'+icon('next')+'</button>').join('');
 return '<div class="gf-equal">'+card('Окупаемость','<p class="gf-note">За всё время · аккаунты '+s.known+' из '+s.total+h(coverage)+'</p><strong class="gf-big">'+h(top)+'</strong>'+meter+pair('Указанные вложения',s.known?money(s.cost):'Нет данных')+pair('Начислено по учтённым вложениям',s.known?money(s.earned):'Нет данных')+pair(s.earned>=s.cost?'Сверх вложений':'Осталось окупить',s.known?money(Math.abs(s.earned-s.cost)):'Нет данных'))+
 card('Денежный результат','<p class="gf-note">За всё время · выплаты на карту минус известные затраты</p><strong class="gf-big">'+h(cash(s.net))+'</strong>'+pair('После комиссии',hasFinance?money(payouts.withdrawnNetRub):'Нет данных')+pair('Вложения',s.known?money(s.cost):'Нет данных')+pair('Отдельно в Steam',hasFinance?usdMoney(payouts.withdrawnSteamUsd):'Нет данных')+'<p class="gf-note">'+(s.partial?'Расчёт неполный: укажите недостающие вложения. ':'')+'Остатки и Steam в рублёвый результат не входят.</p>')+'</div>'+card('Вложения по аккаунтам',listed||empty('Импортируйте сессии, чтобы появились аккаунты.'));
}
const localTimestamp=()=>{const d=new Date();return dayKey(d)+'T'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(x=>String(x).padStart(2,'0')).join(':');};

export function mountGraphiteFinance(section,{period,setPeriod,navigate,refreshAccounts,requestImport}){
 const root=document.createElement('div');root.className='gf';
 root.innerHTML='<div class="gf-nav"><div class="gf-tabs" role="group" aria-label="Разделы финансов">'+[['overview','Обзор'],['ledger','Операции']].map(([key,title])=>'<button type="button" data-gf-tab="'+key+'" aria-pressed="'+(key==='overview')+'">'+title+'</button>').join('')+'</div></div><div class="gf-notice" role="status" hidden></div><section class="gf-editor card" hidden></section><div class="gf-view"><div class="gf-period-slot" hidden></div><div class="gf-body"></div></div><dialog class="g-dialog gf-sheet" aria-labelledby="gf-title"></dialog>';
 section.prepend(root);
 const $=selector=>root.querySelector(selector),editor=$('.gf-editor'),view=$('.gf-view'),body=$('.gf-body'),sheet=$('.gf-sheet'),slot=$('.gf-period-slot');
 const management=document.createElement('details');management.className='gf-management';
 management.innerHTML='<summary>Управление данными</summary><div class="gf-management-actions"><button type="button" class="button" data-gf-action="import">Импорт финансовых операций</button></div>';
 const clearFinance=section.querySelector('#clearFinanceData'),clearConfirm=section.querySelector('#clearFinanceConfirm');
 management.querySelector('.gf-management-actions').append(clearFinance);management.append(clearConfirm);view.append(management);
 bindFinanceJournalEvents(body);
 bindFinanceJournalEvents(sheet);
 const choices=document.querySelector('.g-period .g-choices').cloneNode(true);
 const picker=document.createElement('div');
 picker.className='g-period';picker.setAttribute('role','group');picker.setAttribute('aria-label','Период операций');
 const tools=document.createElement('div'),typeFilter=document.createElement('select');
 tools.className='gf-tools';
 typeFilter.className='gf-filter';typeFilter.setAttribute('aria-label','Вид операции');
 const options=[['all','Все операции'],['earned','Начисления'],['transfer','Переводы на счёт'],['card','На карту'],['steam','Steam'],['fees','Комиссии'],['fee','Удержания'],['refund','Возвраты'],['ambiguous','Требуют проверки'],['other','Другие операции']];
 for(const [key,label] of options)typeFilter.add(new Option(label,key));
 picker.append(choices);tools.append(picker,typeFilter);view.insertBefore(tools,body);
 let mode='all';
 picker.onclick=e=>{const b=e.target.closest('[data-range]');if(!b)return;mode=b.dataset.range;page=0;refresh();};
 function dismiss(){if(sheet.open)sheet.close();sheet.replaceChildren();}
 function details(title,content){

   sheet.innerHTML='<div class="g-dialog-head"><h2 id="gf-title">'+h(title)+'</h2><button type="button" aria-label="Закрыть" data-gf-action="close">×</button></div>'+content;
   sheet.showModal();sheet.scrollTop=0;
 }
 body.addEventListener('click',e=>{
   const summary=e.target.closest('.gf-line summary');
   if(!summary||!matchMedia('(max-width:700px)').matches)return;
   e.preventDefault();
   details(summary.querySelector('b').textContent,note(summary.querySelector('small').textContent)+big(summary.querySelector('.gf-right b').textContent)+summary.nextElementSibling.innerHTML);
 });

 let tab='overview',filter='all',page=0,book=null;
 const notice=message=>{const el=$('.gf-notice');el.textContent=message;el.hidden=!message;};
 function closeEditor(){dismiss();editor.hidden=true;editor.replaceChildren();view.hidden=false;}
 function openImport(){requestImport?.();}
 function selectTab(next,reset=true){tab=next;if(reset){filter='all';page=0;}closeEditor();notice('');refresh();}
 function refresh(){

  dismiss();
  root.querySelectorAll('[data-gf-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.gfTab===tab)));
  choices.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.range===mode)));
  management.hidden=tab!=='ledger';
  tools.hidden=tab!=='ledger';
  const clear=management.querySelector('#clearFinanceData');if(clear)clear.disabled=!state.finance.length;
  const count=management.querySelector('#clearFinanceCount');if(count)count.textContent=fmt(state.finance.length);

  book=buildFinanceLedger(state.sessions,state.finance);
  if(tab==='overview'){body.innerHTML=overview(book);return;}
  const selected=financePeriod(book,state.finance,mode);
  const list=journalPage(selected.rows,filter,page);page=list.page;
  typeFilter.value=filter;
  const pages=list.last?'<div class="gf-pages"><button type="button" data-gf-action="prev" aria-label="Предыдущая страница" '+(!page?'disabled':'')+'>‹</button><span aria-live="polite">'+(page*list.size+1)+'–'+Math.min((page+1)*list.size,list.total)+' из '+list.total+'</span><button type="button" data-gf-action="next" aria-label="Следующая страница" '+(page===list.last?'disabled':'')+'>›</button></div>':'';
  body.innerHTML='<section class="card gf-log" aria-label="Журнал операций">'+
    (list.visible.length?'<div class="gf-columns"><span>Операция</span><span>Дата и время</span><span>Сумма</span></div>'+list.visible.map(r=>operationMarkup(r,filter==='fees')).join(''):empty('За выбранный период операций нет.'))+pages+'</section>'+
    note('Начисления доступны в фильтре журнала. Ручная запись хранится локально и не перемещает деньги в RentalGames.');
 }
 function startEditor(kind='card',row=null){

  dismiss();notice('');editor.hidden=false;view.hidden=true;
  const actual=row&&!isManual(row),snapshot=kind==='snapshot';
  const title=snapshot?'Сверка минут':'Редактировать операцию';
  const time=row?row.timestamp.replace(' ','T'):localTimestamp();
  editor.innerHTML='<h2>'+title+'</h2><p class="gf-note">'+(snapshot?'Снимок используется только для сравнения. Расчётный баланс не изменится.':actual?'Изменяйте только фактические данные из отчёта RG.':'Локальная запись. Деньги и минуты в RentalGames не перемещаются. Не дублируйте операцию при следующем импорте.')+'</p><form class="gf-form"><div class="gf-fields">'+(actual?'<label>Описание RG<input name="description" required maxlength="500" value="'+h(row.description)+'"></label>':!snapshot?'<label>Операция<select name="kind">'+(kind==='ambiguous'?'<option value="" selected disabled>Выберите после сверки</option>':'')+['card','steam','transfer','fee','refund'].map(k=>'<option value="'+k+'"'+(k===kind?' selected':'')+'>'+operationLabels[k]+'</option>').join('')+'</select></label>':'')+'<label>Дата и время<input name="timestamp" type="datetime-local" step="1" required '+(snapshot?'readonly ':'')+'value="'+h(time)+'" max="'+localTimestamp()+'"></label>'+
  (actual?['balanceBeforeRaw','quantityRaw','balanceAfterRaw','amountRaw'].map((key,i)=>'<label>'+['Баланс до','Количество','Баланс после','Сумма'][i]+'<input name="'+key+'" value="'+h(row[key]||'-')+'" maxlength="80" required></label>').join(''):'<label class="gf-amount-field"><span></span><input name="amount" inputmode="decimal" maxlength="14" placeholder="0,00" value="'+h(row?.amount??'')+'"></label><label class="gf-quantity-field"><span></span><input name="quantity" inputmode="decimal" maxlength="14" placeholder="0" value="'+h(row?.quantity??'')+'"></label>')+'</div><div class="gf-preview" aria-live="polite"></div><p class="gf-error" role="alert"></p><div class="gf-submit">'+button('cancel','Отмена')+'<button type="submit" class="gf-primary">'+(snapshot?'Сохранить снимок':'Сохранить')+'</button></div></form>';
  const form=editor.querySelector('form'),fields=form.elements,preview=editor.querySelector('.gf-preview'),error=editor.querySelector('.gf-error'),submit=form.querySelector('[type=submit]');
  const id=row?.id||'gf-manual-'+crypto.randomUUID();
  let activeKind=fields.kind?.value;
  function candidate(){
   const type=snapshot?'snapshot':fields.kind?.value||kind;
   if(actual){const values=[fields.timestamp.value.replace('T',' '),fields.description.value,fields.balanceBeforeRaw.value,fields.quantityRaw.value,fields.balanceAfterRaw.value,fields.amountRaw.value];if(values.some(v=>/[|\r\n\t]/.test(v)))return {error:'Недопустимый разделитель в поле.'};const p=parseFinance(values.join(' | '));return p.errors.length||p.records.length!==1?{error:'Проверьте дату и значения полей.'}:{row:{...row,...p.records[0],id}};}
   if(fields.kind&&!fields.kind.value)return {error:'Требуется сверка. Укажите вид операции и введите подтверждённые значения.'};
   if(fields.kind&&type!==activeKind){fields.amount.value='';fields.quantity.value='';activeKind=type;}
   editor.querySelector('.gf-amount-field').hidden=!['card','steam'].includes(type);
   editor.querySelector('.gf-quantity-field').hidden=!['steam','fee','refund','snapshot'].includes(type);
   editor.querySelector('.gf-amount-field span').textContent=type==='steam'?'Зачислено в Steam, $':'Сумма заявки до комиссии, ₽';
   editor.querySelector('.gf-quantity-field span').textContent=type==='snapshot'?'Минуты по данным RG':type==='refund'?'Возвращено минут':'Списано минут';
   return createManualFinance({kind:type,timestamp:fields.timestamp.value,amount:fields.amount.value,quantity:fields.quantity.value,id});
  }
  function validate(){
   preview.replaceChildren();submit.disabled=true;const c=candidate();if(c.error){error.textContent=c.error;return null;}
   const reason=financeIssue(c.row);if(reason){error.textContent=reason;return null;}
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
  form.addEventListener('submit',async e=>{e.preventDefault();const saved=await withStorageLock(async()=>{if(isStorageBlocked()||!await verifyRevision())return false;const next=validate();if(!next)return false;let staged;if(row){const rev=state.revision;try{staged=await prepareSnapshot('before-finance-edit');}catch(error){notice('Не удалось создать снимок. Правка остановлена. '+error.message);return false;}if(state.revision!==rev||!await verifyRevision())return false;}const event=await saveHistoryChange('finance',next,{snapshot:staged,kind:row?'edit':snapshot?'snap':'manual',type:snapshot?'Сверка минут':'Финансы'});
   if(event&&staged)await settleSnapshot().catch(()=>{});
   return event;});if(!saved)return;selectTab(snapshot?'overview':'ledger');if(!snapshot){const savedRow=state.finance.find(x=>x.id===id);if(!inFinancePeriod(savedRow.timestamp,core.getPeriodRange(mode)))mode='all';const selected=financePeriod(buildFinanceLedger(state.sessions,state.finance),state.finance,mode);const index=selected.rows.filter(r=>r.kind!=='earned').reverse().findIndex(x=>x.row?.id===id);page=Math.max(0,Math.floor(index/7));}emitDataChanged();notice(snapshot?'Снимок сохранён. Баланс не изменился.':row?'Изменения сохранены.':'Операция записана.');if(row){showToast('Операция изменена','Отменить',async()=>{const result=await applyHistoryAction(saved.id);emitDataChanged();showToast(result.error||'Прежняя запись восстановлена',undefined,undefined,result.error?'warning':'success');});}});
  editor.querySelector('input,select')?.focus();
 }
 root.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b)return;
  if(b.dataset.gfTab){selectTab(b.dataset.gfTab);return;}
  if(b.dataset.gfInvest){navigate('accounts',false,true);refreshAccounts(b.dataset.gfInvest);return;}
  if(b.dataset.gfEdit){const row=state.finance.find(r=>String(r.id)===b.dataset.gfEdit);if(row)startEditor(financeKind(row),row);return;}
  const action=b.dataset.gfAction;
  if(action==='close'){dismiss();return;}
  if(action==='balance')return details('Подробнее о балансе',balanceDetails(book));
  if(action==='card'||action==='steam')return details(action==='card'?'Получено на карту':'Зачислено в Steam',payoutDetails(book,action));
  if(action==='reconcile')return details('Сверка данных',reconcileDetails(book));
  if(['card-log','steam-log','review'].includes(action)){
    filter=action==='review'?'ambiguous':action.split('-')[0];mode='all';page=0;selectTab('ledger',false);window.scrollTo(0,0);return;
  }
  switch(action){case 'import':openImport();break;case 'snapshot':startEditor('snapshot');break;case 'cancel':closeEditor();refresh();break;case 'prev':page--;refresh();body.querySelector('[data-gf-action=prev]')?.focus();break;case 'next':page++;refresh();body.querySelector('[data-gf-action=next]')?.focus();break;}
 });
 typeFilter.addEventListener('change',()=>{filter=typeFilter.value;page=0;refresh();});
 return {refresh,slot,openImport,showLedger(){mode='all';selectTab('ledger');},leave:()=>{closeEditor();notice('');}};
}
