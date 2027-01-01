import core from '../core.js?v=12';
import {escapeHtml,money,showToast} from '../ui.js?v=2';
import {state,saveHistoryChange,withStorageLock} from '../store.js?v=13';
import {emitDataChanged} from '../events.js';
import {availableRange,buildHomeTrend} from './dashboard-model.js?v=4';


const {accountKey,gameKey,getPeriodRange,formatDateTime,validateAccountCosts}=core;
const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
const cash=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n);
const labels={name:'Аккаунт',income:'Начислено',cost:'Вложено',rate:'Окупаемость'};
const sortLabels={income:'По доходу',name:'По логину',cost:'По вложениям',rate:'По окупаемости'};
const option=(key,name)=>'<option value="'+escapeHtml(key)+'">'+escapeHtml(name)+'</option>';
const btn=(action,text)=>'<button type="button" class="gac-action" data-gac-action="'+action+'">'+text+'</button>';
const pair=(label,value)=>'<div class="gac-pair"><span>'+label+'</span><b>'+value+'</b></div>';
const arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

export function sortAccountRows(rows,sort='income',direction=-1) {
  const key=sort;
  const dir=key!==sort?1:direction;
  const value=r=>key==='rate'?r.payback.percent:key==='cost'?r.payback.cost:key==='income'?r.payback.allEarned:r[key];
  return [...rows].sort((a,b)=>{
    const x=value(a),y=value(b);
    if(x===null||y===null)return Number(x===null)-Number(y===null)||a.name.localeCompare(b.name,'ru');
    return dir*(key==='name'?x.localeCompare(y,'ru'):x-y)||a.name.localeCompare(b.name,'ru');
  });
}
export function accountGamePage(games,query='',page=0,size=10) {
  const matched=games.filter(g=>gameKey(g.name).includes(gameKey(query))).sort((a,b)=>b.income-a.income||a.name.localeCompare(b.name,'ru'));
  const last=Math.max(0,Math.ceil(matched.length/size)-1),index=Math.max(0,Math.min(last,page));
  return {visible:matched.slice(index*size,(index+1)*size),total:matched.length,page:index,last,size};
}
// Explicitly edit one cost, preserving even stored costs for games without sessions.
export function editOneAccountCost(costs,account,target,raw) {
  const key=accountKey(account),text=String(raw).trim().replace(/\s/g,'').replace(',','.');
  if(!key)return {ok:false,error:'Недопустимый ключ записи.'};
  if(text&&!/^\d{1,12}(?:\.\d{1,2})?$/.test(text))return {ok:false,error:'Введите сумму с точностью до двух знаков после запятой.'};
  const value=text?Number(text):null;
  if(target!==null&&value===0)return {ok:false,error:'Стоимость игры должна быть больше нуля. Пустое поле удаляет стоимость.'};
  const previous=Object.hasOwn(costs,key)?costs[key]:{},entry={accountCost:previous.accountCost??null,games:Object.assign(Object.create(null),previous.games)};
  if(target===null)entry.accountCost=value;
  else if(value===null)delete entry.games[target];
  else entry.games[target]=value;
  const next=Object.assign(Object.create(null),costs);
  if(entry.accountCost===null&&!Object.keys(entry.games).length)delete next[key];else next[key]=entry;
  const checked=validateAccountCosts(next);
  return checked.ok?{ok:true,value:checked.value}:{ok:false,error:checked.errors[0]};
}
export function accountTotals(rows) {
  const result={invested:0,remaining:0,positive:0,paid:0,unknown:0,partial:0};
  for(const {payback:p} of rows){
    if(p.cost===null){result.unknown++;continue;}
    if(p.cost===0)continue;
    result.positive++;
    result.invested+=p.cost;
    result.remaining+=p.remaining;
    if(p.fully)result.paid++;
    if(p.partial)result.partial++;
  }
  return result;
}
const gamesLabel=n=>fmt(n)+' '+(n%100>=11&&n%100<=14?'игр':n%10===1?'игра':n%10>=2&&n%10<=4?'игры':'игр');
const coverage=p=>p.partial?'Частично · '+p.covered+' из '+gamesLabel(p.total):'';
const amount=(v)=>v===null?'—':money(v);
function bar(percent,label){
  const width=Math.max(0,Math.min(100,percent));
  return `<i role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width.toFixed(1)}" aria-valuetext="${fmt(percent)}%"><em style="width:${width}%"></em></i>`;
}
export function paybackMarkup(p,game=false) {

  if(p.cost===null)return '<span class="gac-soft">'+(game?'Указать стоимость':'Не указана стоимость')+'</span>';
  if(p.cost===0)return '<span class="gac-soft">Без вложений</span>';
  const done=p.remaining===0;
  const status=done?(game?'Окупилась':'Окупился'):'Осталось '+cash(p.remaining);
  return `<span class="gac-progress${done?' gac-done':''}"><span>${status}</span><b>${fmt(p.percent)}%</b>
    ${bar(p.percent,'Окупаемость')}${p.partial?'<small>'+coverage(p)+'</small>':''}</span>`;
}
function summaryHtml(rows){
  const t=accountTotals(rows),known=t.unknown<rows.length;
  return `<section class="card gac-summary">
    <div><span>Осталось окупить</span><strong class="gac-big">${amount(known?t.remaining:null)}</strong>
    <small>${t.partial?'По известным вложениям · неполный учёт':'По аккаунтам с указанной стоимостью'}</small></div>
    <div><span>Окупились</span><strong>${t.positive?t.paid+' из '+t.positive:'—'}</strong>
    ${t.positive?bar(t.paid/t.positive*100,'Доля окупившихся аккаунтов'):''}</div>
    <div><span>Вложено</span><strong>${amount(known?t.invested:null)}</strong><small>${t.unknown+' без стоимости'}</small></div>
  </section>`;
}
export function accountTrend(item,mode,now) {
  const period=getPeriodRange(mode,now),range=period.start?{start:period.start,end:period.end}:availableRange(item.rows,[]);
  const days=range?Math.round((Date.UTC(range.end.getFullYear(),range.end.getMonth(),range.end.getDate())-Date.UTC(range.start.getFullYear(),range.start.getMonth(),range.start.getDate()))/86400000):0;
  return buildHomeTrend({period,range,days,sessions:item.rows});
}
const search=(kind,value)=>`<label class="gac-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
  <input type="search" aria-label="Найти ${kind}" placeholder="Найти ${kind}" autocomplete="off" value="${escapeHtml(value)}"></label>`;
export function accountTableHtml(rows,mode,now,sort,direction){
  const display=sortAccountRows(rows,sort,direction);
  if(!display.length)return '<p class="gac-soft">Аккаунты не найдены</p>';
  const header=Object.keys(labels).map(key=>`<th scope="col" aria-sort="${key===sort?(direction===1?'ascending':'descending'):'none'}">
    <button type="button" data-gac-sort="${key}" ${''}>${labels[key]}${key===sort?(direction===1?' ↑':' ↓'):''}</button></th>`).join('');
  return `<table aria-label="Показатели аккаунтов"><thead><tr>${header}</tr></thead><tbody>`+
    display.map(({name,payback:p})=>`<tr data-account-card="${escapeHtml(name)}">
      <td><button class="gac-open" type="button" data-gac-open="${escapeHtml(name)}" aria-label="Открыть ${escapeHtml(name)}">
      <span class="gac-id"><strong>${escapeHtml(name)}</strong> <small>${gamesLabel(p.total)}</small></span>${arrow}</button></td>
      <td><span class="gac-cap">Начислено</span><b>${amount(p.allEarned)}</b></td>
      <td><span class="gac-cap">Вложено</span><b>${amount(p.cost)}</b></td>
      <td><div class="gac-rate">${paybackMarkup(p)}${arrow}</div></td></tr>`).join('')+'</tbody></table>';
}
function overview(item){
  const p=item.payback,positive=p.cost>0,paid=positive&&p.fully;
  const note=p.partial?coverage(p)+'. В расчёте только начисления игр с указанной ценой.':
    p.costSource==='account'?'Общая стоимость аккаунта имеет приоритет. Цены игр повторно не прибавляются.':'';
  return `<div class="gac-split"><section class="card gac-panel">
    <div class="gac-head"><h3>Окупаемость</h3>${paid?'<b class="gac-done">✓ Окупился</b>':''}</div>
    ${positive?`<strong class="gac-big ${paid?'gac-done':''}">${fmt(p.percent)}%</strong>
    <div class="gac-soft">${p.partial?coverage(p):'Начисления относительно вложений'}</div>
    <div class="gac-progress ${paid?'gac-done':''}">${bar(p.percent,'Окупаемость')}</div>`:paybackMarkup(p)}
    <div class="gac-pair-values"><div>Вложено<strong>${amount(p.cost)}</strong></div>
      <div>${p.partial?'По играм с ценой':'Начислено'}<strong>${amount(p.cost===null?p.allEarned:p.earned)}</strong></div></div>
    ${positive?`<div class="gac-result">${paid?'Сверх стоимости':'Осталось окупить'}<b class="${paid?'gac-done':''}">${money(paid?p.earned-p.cost:p.remaining)}</b></div>`:''}
    </section><section class="card gac-panel"><h3>Об аккаунте</h3>
    ${pair('Игры в отчётах',fmt(item.allGames.length))}
    ${pair('Последняя сессия',item.lastAt?'<button type="button" class="gac-last" data-account-sessions="'+escapeHtml(item.name)+'" aria-label="Сессии аккаунта, последняя '+escapeHtml(formatDateTime(item.lastAt))+'">'+escapeHtml(formatDateTime(item.lastAt))+arrow+'</button>':'—')}
    ${pair('Расчёт','За всё время')}${btn('costs','Управлять вложениями'+arrow)}</section></div>
    <p class="gac-note">Начисления до комиссий. ${note}</p>`;
}
let accountQuery='';
let focus='',section='summary',sort='income',direction=-1,query='',page=0,costKey=null,lastMode='';
let currentRows=[],currentMode,currentNow,redraw;
export function resetGraphiteAccount(){focus='';section='summary';query='';page=0;costKey=null;}
export function selectGraphiteAccount(name,target='summary'){resetGraphiteAccount();focus=name;if(target==='costs')section=target;}
function safeFocus(holder,selector){holder.querySelector(selector)?.focus({preventScroll:true});}
export function renderGraphiteAccounts(holder,rows,mode,now,refresh) {

  if(mode!==lastMode){page=0;lastMode=mode;}
  currentRows=rows;currentMode=mode;currentNow=now;
  redraw=()=>renderGraphiteAccounts(holder,currentRows,currentMode,currentNow,refresh);
  const item=rows.find(r=>accountKey(r.name)===accountKey(focus));
  if(!item&&focus)resetGraphiteAccount();
  holder.classList.add('gac');
  if(!rows.length){holder.innerHTML='<div class="card gac-empty"><h2>Пока нет аккаунтов</h2><p class="sub">Импортируйте сессии, чтобы аккаунты появились автоматически.</p></div>';return;}
  if(!item){
    const effective=sort,dir=direction;
    holder.innerHTML=summaryHtml(rows)+`<div class="gac-order"><h2>Все аккаунты · ${rows.length}</h2>
      ${search('аккаунт',accountQuery)}<select aria-label="Порядок аккаунтов">${Object.entries(sortLabels).map(([k,v])=>option(k,v)).join('')}</select>
      </div><div class="gac-board"></div><p class="gac-note">Начисления за всё время до комиссий. Аккаунты без указанной стоимости не входят в расчёт окупаемости.</p>`;
    const board=holder.querySelector('.gac-board'),order=holder.querySelector('select');
    order.value=effective;
    order.onchange=()=>{sort=order.value;direction=sort==='name'?1:-1;redraw();safeFocus(holder,'select');};
    const update=()=>{board.innerHTML=accountTableHtml(rows.filter(r=>accountKey(r.name).includes(accountKey(accountQuery))),mode,now,effective,dir);};
    holder.querySelector('input').oninput=e=>{accountQuery=e.target.value;update();};
    board.onclick=e=>{
      const key=e.target.closest('[data-gac-sort]')?.dataset.gacSort;
      if(key){direction=sort===key?-direction:key==='name'?1:-1;sort=key;redraw();safeFocus(holder,'[data-gac-sort="'+key+'"]');return;}
      const row=e.target.closest('[data-account-card]');
      if(row){selectGraphiteAccount(row.dataset.accountCard);redraw();safeFocus(holder,'.gac-title');window.scrollTo(0,0);}
    };
    update();return;
  }
  const p=item.payback;
  holder.innerHTML='<div class="gac-detail" data-section="'+section+'" data-account-card="'+escapeHtml(item.name)+'"><button class="gac-back" type="button" data-gac-action="back">← Все аккаунты</button><div class="gac-detail-head"><h2 class="gac-title" tabindex="-1">'+escapeHtml(item.name)+'</h2><span>'+ (gamesLabel(p.total)+' · за всё время')+'</span></div>'+
    '<div class="gac-tabs" role="group" aria-label="Данные аккаунта">'+[['summary','Обзор'],['games','Игры'],['costs','Вложения']].map(([key,title])=>'<button type="button" data-gac-section="'+key+'" aria-pressed="'+(section===key)+'">'+title+'</button>').join('')+'</div><div class="gac-content"></div></div>';
  const content=holder.querySelector('.gac-content');
  holder.querySelector('[data-gac-action=back]').onclick=()=>{const previous=item.name;resetGraphiteAccount();redraw();[...holder.querySelectorAll('[data-gac-open]')].find(b=>b.dataset.gacOpen===previous)?.focus({preventScroll:true});};
  function switchSection(key,target=null){section=key;query='';page=0;costKey=target;redraw();safeFocus(holder,'[data-gac-section="'+key+'"]');}
  holder.querySelectorAll('[data-gac-section]').forEach(button=>button.onclick=()=>switchSection(button.dataset.gacSection));
  if(section==='summary'){
    content.innerHTML=overview(item);
    content.querySelector('[data-gac-action=costs]').onclick=()=>switchSection('costs');
    return;
  }
  if(section==='games'){
    content.innerHTML=search('игру',query)+'<div class="card gac-feed"></div><div class="gac-pager"><button type="button" class="gac-action" data-gac-prev aria-label="Предыдущая страница">'+arrow+'</button><span aria-live="polite"></span><button type="button" class="gac-action" data-gac-next aria-label="Следующая страница">'+arrow+'</button></div>';
    const update=()=>{const data=accountGamePage(p.games,query,page,10);page=data.page;
      content.querySelector('.gac-feed').innerHTML=data.visible.map(g=>`<button class="gac-entry" type="button" data-game-cost="${escapeHtml(g.key)}">
        <span class="gac-head"><strong>${escapeHtml(g.name)}${g.storedOnly?' · без сессий':''}</strong>${arrow}</span>
        <span><span class="gac-cap">Начислено</span><b>${amount(g.income)}</b></span>
        <span><span class="gac-cap">Стоимость</span><b>${amount(g.cost)}</b></span>
        ${paybackMarkup(g,true)}</button>`).join('')||'<p class="gac-soft">Игры не найдены</p>';
      content.querySelector('.gac-pager').hidden=data.total<=data.size;
      content.querySelector('.gac-pager span').textContent=(page*data.size+1)+'–'+(page*data.size+data.visible.length)+' из '+data.total;
      content.querySelector('[data-gac-prev]').disabled=page===0;content.querySelector('[data-gac-next]').disabled=page===data.last;};
    content.querySelector('.gac-feed').onclick=e=>{
      const button=e.target.closest('[data-game-cost]');if(!button)return;
      switchSection('costs',button.dataset.gameCost);
      window.scrollTo(0,0);
    };
    content.querySelector('input').oninput=e=>{query=e.target.value;page=0;update();};
    content.querySelector('[data-gac-prev]').onclick=()=>{page--;update();};content.querySelector('[data-gac-next]').onclick=()=>{page++;update();};update();return;
  }

  const stored=core.ownValue(state.accountCosts,accountKey(item.name))||{},costGames=new Map(item.allGames.map(g=>[g.key,g.name]));
  Object.keys(stored.games||{}).forEach(key=>{if(!costGames.has(key))costGames.set(key,key+' · сохранённая стоимость');});
  const targets=[null,...costGames.keys()];
  if(!targets.includes(costKey))costKey=null;
  const summary=p.cost===null?'Нет данных':cash(p.cost);
  const values=target=>target===null?stored.accountCost:core.ownValue(stored.games,target);
  content.innerHTML=('')+
    '<div class="gac-split gac-invest"><section class="card gac-panel"><h3>Вложения за всё время</h3><strong class="gac-big">'+summary+'</strong>'+paybackMarkup(p)+
    pair('Начислено за всё время',cash(p.allEarned))+(p.partial?pair('Начисления по учтённым играм',cash(p.earned)):'')+
    (p.cost!==null&&p.cost>0?pair(p.fully?'Сверх стоимости':'Осталось окупить',cash(p.fully?p.earned-p.cost:p.remaining)):'')+
    pair('Общая стоимость аккаунта',stored.accountCost==null?'Не указана':cash(stored.accountCost))+Object.entries(stored.games||{}).map(([key,value])=>pair(escapeHtml(costGames.get(key)||key),cash(value))).join('')+
    '<p class="gac-soft">'+(p.costSource==='account'?'Общая стоимость аккаунта имеет приоритет. Цены игр не прибавляются.':p.partial?'Учтены начисления только тех игр, у которых указана стоимость.':p.costSource==='games'?'Расчёт по стоимости игр.':'Укажите стоимость, чтобы рассчитать окупаемость.')+' Начисления до комиссий.'+(Object.keys(stored.games||{}).some(key=>!item.allGames.some(g=>g.key===key))?' У игр без сессий начисления равны нулю.':'')+'</p></section>'+
    '<form class="card gac-panel gac-form"><h3>Стоимость покупки</h3><label>Что купили<select aria-label="Что купили">'+option('0','Аккаунт')+targets.slice(1).map((key,i)=>option(String(i+1),costGames.get(key))).join('')+'</select></label>'+
    '<label>Стоимость, ₽<input type="text" inputmode="decimal" autocomplete="off" aria-label="Стоимость, ₽" placeholder="Не указана"></label><p class="gac-soft gac-cost-hint"></p><p role="alert" class="gac-error"></p><button class="gac-action gac-primary" type="submit">Сохранить стоимость</button></form></div>';

  const form=content.querySelector('form'),select=form.querySelector('select'),input=form.querySelector('input'),error=form.querySelector('[role=alert]');
  select.value=String(targets.indexOf(costKey));
  function load(){costKey=targets[Number(select.value)];input.value=values(costKey)==null?'':String(values(costKey)).replace('.',',');error.textContent='';form.querySelector('.gac-cost-hint').textContent=costKey===null?'Пустое поле удаляет стоимость. 0 — аккаунт без вложений.':'Пустое поле удаляет стоимость игры. Введите сумму больше нуля.';}
  select.onchange=load;load();
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;
    const target=costKey,raw=input.value,account=item.name;
    let message='';
    try{
      const saved=await withStorageLock(()=>{
        if(!Object.hasOwn(state.accountCosts,accountKey(account))&&!state.sessions.some(r=>accountKey(r.account)===accountKey(account))){message='Аккаунт больше недоступен.';return false;}
        const next=editOneAccountCost(state.accountCosts,account,target,raw);
        if(!next.ok){message=next.error;return false;}
        return saveHistoryChange('accountCosts',next.value,{kind:'cost'});
      });
      if(!saved){error.textContent=message||'Не удалось сохранить стоимость. Проверьте данные.';return;}
      showToast('Стоимость сохранена',undefined,undefined,'success');emitDataChanged();
    }catch{error.textContent='Не удалось сохранить стоимость.';}
    finally{button.disabled=false;}
  };
}
