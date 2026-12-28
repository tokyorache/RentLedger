import core from '../core.js?v=12';
import {state,withStorageLock,expireHistory,isStorageBlocked,historySignature} from '../store.js?v=13';
import {escapeHtml as h,money,privateMode,pluralRu,showToast} from '../ui.js?v=2';
import {emitDataChanged} from '../events.js';
import {historyKind,historyList,historyGroups,historyResolved,isTrashed,trashDeadline,planHistoryAction,applyHistoryAction} from './history-model.js?v=4';

const icons={import:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',edit:'m4 16 11-11 4 4L8 20H4zM13 7l4 4',delete:'M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7',restore:'M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7',undo:'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10',rollback:'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10',cost:'M5 4h14v16H5zM8 8h8m-8 4h3m2 0h3m-8 4h3m2 0h3',snap:'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',manual:'M12 5v14M5 12h14',down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',clock:'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM9 12l2 2 4-4'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+(icons[k]||icons.edit)+'"/></svg>';
const fmt=n=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2});
const count=n=>fmt(n)+' '+pluralRu(n,['запись','записи','записей']);
const date=d=>new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'});
const time=d=>new Date(d).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
const mins=n=>privateMode()?'•••• мин.':fmt(n)+' мин.';
const pair=(label,value)=>'<div class="hx-pair"><span>'+h(label)+'</span><strong>'+h(value)+'</strong></div>';
const title={import:'Импорт',edit:'Изменение записи',delete:'Удаление',restore:'Восстановление',undo:'Отмена изменения',rollback:'Отмена импорта',cost:'Изменение стоимости',snap:'Сверка минут',manual:'Ручная операция'};
const costText=v=>v==null?'Не указано':money(v);
function recordDetails(row,field,prefix=''){
 if(field==='sessions')return pair(prefix+'Начало',row.startedAt)+pair(prefix+'Аккаунт',row.account)+pair(prefix+'Игра',row.game)+pair(prefix+'Длительность',mins(row.duration));
 return pair(prefix+'Дата операции',row.timestamp)+pair(prefix+'Описание',privateMode()?'Скрыто':row.description)+
  pair(prefix+'Количество',privateMode()?'••••':row.quantityRaw)+pair(prefix+'Сумма',privateMode()?'••••':row.amountRaw)+
  pair(prefix+'Баланс после',privateMode()?'••••':row.balanceAfterRaw);
}
function dayLabel(at){
 const today=new Date(),yesterday=new Date(today);yesterday.setDate(today.getDate()-1);
 const prefix=at.toDateString()===today.toDateString()?'Сегодня · ':at.toDateString()===yesterday.toDateString()?'Вчера · ':'';
 return prefix+at.toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
}
function rowInfo(e,tab){
 const d=e.detail,kind=historyKind(e),r=d?.removed[0]||d?.changed[0]?.after;
 const domain=d?.field==='sessions'?'Сессии':d?.field==='finance'?'Финансы':d?.field==='accountCosts'?'Аккаунты':e.type;
 let label=title[kind]||e.type;
 if(kind==='import')label=d?.field==='finance'||e.type==='Финансы'?'Импорт финансов':d?.field==='sessions'||e.type==='Сессия'?'Импорт сессий':'Импорт: '+e.type;
 if(tab==='bin'&&r&&d.removed.length===1)label=d.field==='sessions'?r.game:'Финансовая операция';
 if(tab==='bin'&&d?.removed.length>1)label=fmt(d.removed.length)+' '+(d.field==='sessions'?pluralRu(d.removed.length,['сессия','сессии','сессий']):pluralRu(d.removed.length,['операция','операции','операций']));
 let sub=r&&d.field==='sessions'&&d.removed.length<=1?(tab==='bin'?r.account:r.account+' · '+r.game):domain;
 if(d?.kind==='cost'&&d.costs.length===1)sub=d.costs[0].account;
 if(kind==='import')sub=e.duplicates?fmt(e.duplicates)+' возможных дублей':domain;
 const amount=kind==='import'?'+'+fmt(e.added):['delete','rollback'].includes(kind)?'−'+fmt(e.total):kind==='restore'?'+'+fmt(e.total):fmt(e.total);
 return {label,sub,amount};
}
export function mountGraphiteHistory(section){
 section.insertAdjacentHTML('beforeend','<div class="hx"><div class="hx-tabs" role="group" aria-label="Разделы истории"><button type="button" data-hx-tab="all">Все изменения</button><button type="button" data-hx-tab="imports">Импорты</button><button type="button" data-hx-tab="bin">Корзина <span class="hx-count" hidden></span></button></div><div class="hx-policy" hidden>'+icon('clock')+'Через 30 дней записи удаляются из корзины навсегда.</div><div class="hx-notice" role="status" hidden></div><div class="hx-list"></div></div>');
 const root=section.querySelector('.hx'),list=root.querySelector('.hx-list'),policy=root.querySelector('.hx-policy'),notice=root.querySelector('.hx-notice');
 let tab='all',selected='',confirm='',limit=18,closed=new Set(),message='',warning=false,busy=false,timer;
 const key=e=>e.detail?e.id:'legacy-'+state.importLog.indexOf(e);
 const button=(act,label,cls='')=>'<button type="button" data-hx-act="'+act+'" class="'+cls+'"'+(busy?' disabled':'')+'>'+label+'</button>';
 function details(e){
  const d=e.detail,kind=historyKind(e),done=historyResolved(e,state.importLog);
  let body=pair('Тип данных',e.type)+pair('Дата изменения',date(e.importedAt)+' · '+time(e.importedAt));
  if(kind==='import')body+=pair('Строк в отчёте',fmt(e.total))+pair('Добавлено',fmt(e.added))+pair('Возможные дубли',fmt(e.duplicates))+pair('Пропущено / ошибки',fmt(e.errors));
  else body+=pair('Записей',fmt(e.total));
  if(!d)return '<div class="hx-detail">'+body+'<p class="hx-help">В старом журнале сохранено только количество записей. Восстановление и отмена недоступны.</p></div>';
  if(d.minutes!==undefined)body+=pair('Всего минут',mins(d.minutes))+pair('Начислено до комиссий',money(d.minutes*core.RUB_PER_MINUTE));
  if(d.removed.length){
   body+=d.removed.slice(0,3).map(r=>'<div class="hx-record">'+recordDetails(r,d.field)+'</div>').join('');
   if(d.removed.length>3)body+='<p class="hx-help">И ещё '+count(d.removed.length-3)+'. При восстановлении возвращаются все записи события.</p>';
  }
  if(d.changed.length)body+=d.changed.slice(0,3).map(c=>'<div class="hx-record">'+recordDetails(c.before,d.field,'Было · ')+recordDetails(c.after,d.field,'Стало · ')+'</div>').join('');
  if(d.costs.length)for(const c of d.costs.slice(0,5)){
   body+=pair('Аккаунт',c.account);
   if(c.before?.accountCost!==c.after?.accountCost)body+=pair('Стоимость аккаунта',costText(c.before?.accountCost)+' → '+costText(c.after?.accountCost));
   for(const game of new Set([...Object.keys(c.before?.games||{}),...Object.keys(c.after?.games||{})]))if(core.ownValue(c.before?.games,game)!==core.ownValue(c.after?.games,game))body+=pair(game,costText(core.ownValue(c.before?.games,game))+' → '+costText(core.ownValue(c.after?.games,game)));
  }
  if(['snap','manual'].includes(kind)&&d.added.length===1){
   const r=state.finance.find(x=>x.id===d.added[0].id&&historySignature(x)===d.added[0].sig);
   if(r)body+=recordDetails(r,'finance');
  }
  if(isTrashed(e,state.importLog))body+=pair('Удаление из корзины',date(trashDeadline(e))+' · '+time(trashDeadline(e)));
  if(d.expired)body+='<p class="hx-help">Срок восстановления истёк.</p>';
  else if(done)body+='<p class="hx-help">Действие уже выполнено.</p>';
  else if(['import','edit','cost','snap','manual','delete','rollback'].includes(kind)){
   const plan=isStorageBlocked()?{error:'Локальное хранилище недоступно. Перезагрузите страницу.'}:planHistoryAction(e);
   const label=['delete','rollback'].includes(kind)?'Восстановить':kind==='import'?'Отменить импорт':'Отменить изменение';
   if(privateMode())body+='<p class="hx-help">Включите отображение финансовых показателей, чтобы изменить данные.</p>';
   else if(plan.error)body+='<p class="hx-help hx-warn">'+h(plan.error)+'</p>';
   else if(confirm===key(e))body+='<div class="hx-check">'+icon('shield')+'<span>'+(kind==='import'?'Добавленные записи попадут в корзину на 30 дней. Перед отменой будет создан снимок.':label==='Восстановить'?'Вернуть записи в исходный журнал?': 'Вернуть прежнее состояние?')+'</span></div><div class="hx-actions">'+button('apply',label,'hx-primary')+button('cancel','Назад')+'</div>';
   else body+='<div class="hx-actions">'+button('check',icon(label==='Восстановить'?'restore':'undo')+label)+'</div>';
  }
  return '<div class="hx-detail">'+body+'</div>';
 }
 function render(){
  const entries=historyList(state.importLog,tab),bin=historyList(state.importLog,'bin'),badge=root.querySelector('.hx-count');
  root.querySelectorAll('[data-hx-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hxTab===tab)));
  badge.hidden=!bin.length;badge.textContent=fmt(bin.length);policy.hidden=tab!=='bin';
  notice.hidden=!message;notice.textContent=message;notice.classList.toggle('hx-warn',warning);
  const groups=historyGroups(entries.slice(0,limit)),totals=new Map(historyGroups(entries).map(g=>[g.key,g.count]));
  list.innerHTML=groups.map(g=>'<section class="hx-month"><button type="button" class="hx-month-title" data-hx-month="'+g.key+'" aria-expanded="'+!closed.has(g.key)+'"><strong>'+h(g.at.toLocaleDateString('ru-RU',{month:'long',year:'numeric'}).replace(' г.',''))+'</strong><span>'+count(totals.get(g.key))+'</span>'+icon('down')+'</button>'+
   (closed.has(g.key)?'':g.days.map(day=>'<div class="hx-day"><h3>'+h(dayLabel(day.at))+'</h3>'+day.entries.map(e=>{
    const inf=rowInfo(e,tab),open=selected===key(e),kind=historyKind(e);
    return '<div class="hx-event"><button type="button" class="hx-row" data-hx-id="'+h(key(e))+'" data-kind="'+h(kind)+'" aria-expanded="'+open+'"><span class="hx-symbol">'+icon(kind)+'</span><span class="hx-descr"><strong>'+h(inf.label)+'</strong><small>'+h(inf.sub)+'</small></span><span class="hx-change">'+h(inf.amount)+'<small>зап.</small></span><span class="hx-time">'+time(e.importedAt)+'</span>'+icon('right')+'</button>'+(open?details(e):'')+'</div>';
   }).join('')+'</div>').join(''))+'</section>').join('')+
   (!entries.length?'<div class="hx-empty">'+icon(tab==='bin'?'delete':tab==='imports'?'import':'clock')+'<strong>'+(tab==='bin'?'Корзина пуста':tab==='imports'?'Импортов пока нет':'История пока пуста')+'</strong></div>':'')+
   (entries.length>limit?button('more','Показать ещё '+icon('down'),'hx-more'):'');
 }
 const focus=(attr,value)=>[...root.querySelectorAll('['+attr+']')].find(x=>x.getAttribute(attr)===value)?.focus({preventScroll:true});
 async function cleanup(){
  await withStorageLock(()=>expireHistory());
  render();
  clearTimeout(timer);
  if(section.classList.contains('active'))timer=setTimeout(cleanup,60*60*1000);
 }
 function show(id){
  tab='imports';selected=id||'';confirm='';message='';closed.clear();const idx=historyList(state.importLog,tab).findIndex(e=>e.id===id);
  limit=Math.max(18,idx+1);render();if(id)focus('data-hx-id',id);
 }
 root.addEventListener('click',async ev=>{
  const b=ev.target.closest('button');if(!b||busy)return;
  const {hxTab:t,hxMonth:m,hxId:id,hxAct:act}=b.dataset;
  if(t){tab=t;selected=confirm='';limit=18;closed.clear();message='';render();focus('data-hx-tab',t);}
  else if(m){closed.has(m)?closed.delete(m):closed.add(m);confirm='';render();focus('data-hx-month',m);}
  else if(id){selected=selected===id?'':id;confirm='';message='';render();focus('data-hx-id',id);}
  else if(act==='more'){limit+=18;render();focus('data-hx-act','more');}
  else if(act==='check'){confirm=selected;render();focus('data-hx-act','cancel');}
  else if(act==='cancel'){confirm='';render();focus('data-hx-act','check');}
  else if(act==='apply'&&confirm===selected&&!privateMode()){
   busy=true;render();let result;
   try{result=await applyHistoryAction(selected);}catch(e){result={error:e.message||'Не удалось выполнить действие.'};}
   busy=false;confirm='';warning=!!result.error;message=result.error||(result.event.detail.kind==='restore'?'Записи восстановлены.':'Изменение отменено.');
   if(!result.error){selected='';emitDataChanged();showToast(message,undefined,undefined,'success');}
   render();focus('data-hx-tab',tab);
  }
 });
 render();
 return {refresh:()=>{if(privateMode())confirm='';render();},open:()=>{render();void cleanup();},leave:()=>{clearTimeout(timer);confirm='';},show};
}
