import core from '../core.js?v=12';
import {escapeHtml,money,privateMode,showToast} from '../ui.js?v=2';
import {state,saveHistoryChange,withStorageLock} from '../store.js?v=13';
import {emitDataChanged} from '../events.js';
import {availableRange,buildHomeTrend} from './dashboard-model.js?v=4';
import {mountHomeTrend} from './home-chart.js?v=3';

const {accountKey,gameKey,getPeriodRange,formatDateTime,validateAccountCosts}=core;
const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
const cash=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n);
const labels={name:'Аккаунт',income:'Начислено',count:'Сессии',minutes:'Минуты',rate:'Окупаемость'};
const sortLabels={name:'По логину',income:'По начислениям',count:'По сессиям',minutes:'По минутам',rate:'По окупаемости'};
const option=(key,name)=>'<option value="'+escapeHtml(key)+'">'+escapeHtml(name)+'</option>';
const btn=(action,text)=>'<button type="button" class="gac-action" data-gac-action="'+action+'">'+text+'</button>';
const pair=(label,value)=>'<div class="gac-pair"><span>'+label+'</span><b>'+value+'</b></div>';
const arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

export function sortAccountRows(rows,sort='income',direction=-1,hidden=false) {
  const key=hidden&&['income','minutes','rate','count'].includes(sort)?'name':sort;
  const dir=key!==sort?1:direction;
  const value=r=>key==='rate'?r.payback.percent:r[key];
  return [...rows].sort((a,b)=>{
    const x=value(a),y=value(b);
    if(x===null||y===null)return Number(x===null)-Number(y===null)||a.name.localeCompare(b.name,'ru');
    return dir*(key==='name'?x.localeCompare(y,'ru'):x-y)||a.name.localeCompare(b.name,'ru');
  });
}
export function accountGamePage(games,query='',page=0,size=10,hidden=false) {
  const matched=games.filter(g=>gameKey(g.name).includes(gameKey(query))).sort((a,b)=>hidden?a.name.localeCompare(b.name,'ru'):b.income-a.income||a.name.localeCompare(b.name,'ru'));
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
export function paybackMarkup(p,hidden=false) {
  if(hidden)return '<span class="gac-soft">••••</span>';
  if(p.cost===null)return '<span class="gac-soft">Не указана</span>';
  if(p.cost===0)return '<span class="gac-soft">Без вложений</span>';
  const width=Math.max(0,Math.min(100,p.percent)),value=fmt(p.percent)+'%';
  return '<span class="gac-progress'+(p.fully?' gac-done':'')+'"><i role="progressbar" aria-label="Окупаемость" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+width.toFixed(1)+'" aria-valuetext="'+value+'"><em style="width:'+width+'%"></em></i><b>'+value+'</b>'+(p.partial?'<small>частично</small>':'')+'</span>';
}
export function accountTrend(item,mode,now) {
  const period=getPeriodRange(mode,now),range=period.start?{start:period.start,end:period.end}:availableRange(item.rows,[]);
  const days=range?Math.round((Date.UTC(range.end.getFullYear(),range.end.getMonth(),range.end.getDate())-Date.UTC(range.start.getFullYear(),range.start.getMonth(),range.start.getDate()))/86400000):0;
  return buildHomeTrend({period,range,days,sessions:item.rows});
}
function spark(trend){
  if(!trend.points.length)return '';
  const points=trend.points,max=points.reduce((a,p)=>Math.max(a,p.value),1);
  const coords=points.map((p,i)=>(points.length===1?32:2+i*60/(points.length-1)).toFixed(2)+','+(27-p.value/max*24).toFixed(2));
  return '<svg class="gac-spark" viewBox="0 0 64 30" aria-hidden="true">'+(points.length===1?'<circle cx="32" cy="'+(27-points[0].value/max*24)+'" r="2" fill="currentColor"/>':'<polyline points="'+coords.join(' ')+'" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>')+'</svg>';
}
export function accountTableHtml(rows,mode,now,hidden,sort,direction){
  const cell=(key,html)=>'<td><span class="gac-cap">'+labels[key]+'</span>'+html+'</td>';
  const secure=key=>hidden&&key!=='name';
  const display=sortAccountRows(rows,sort,direction,hidden);
  return '<table aria-label="Показатели аккаунтов"><thead><tr>'+Object.keys(labels).map(key=>'<th scope="col" aria-sort="'+(key===sort?(direction===1?'ascending':'descending'):'none')+'"><button type="button" data-gac-sort="'+key+'"'+(secure(key)?' disabled':'')+'>'+labels[key]+(key===sort?(direction===1?' ↑':' ↓'):'')+'</button></th>').join('')+'</tr></thead><tbody>'+
    display.map(item=>'<tr data-account-card="'+escapeHtml(item.name)+'"><td><button class="gac-open" type="button" data-gac-open="'+escapeHtml(item.name)+'" aria-label="Открыть '+escapeHtml(item.name)+'"><span class="gac-badge">'+escapeHtml(Array.from(item.name)[0]?.toUpperCase()||'—')+'</span><span class="gac-id"><strong>'+escapeHtml(item.name)+'</strong><small>'+(item.lastAt?escapeHtml(formatDateTime(item.lastAt)):'Нет сессий')+'</small></span><span class="gac-arrow">'+arrow+'</span></button></td>'+
      cell('income','<span class="gac-amount">'+(hidden?'':spark(accountTrend(item,mode,now)))+'<b>'+(hidden?'•••• ₽':money(item.income))+'</b></span>')+
      cell('count','<b>'+(hidden?'••••':fmt(item.count))+'</b>')+cell('minutes','<b>'+(hidden?'••••':fmt(item.minutes))+'</b>')+
      cell('rate',paybackMarkup(item.payback,hidden))+'</tr>').join('')+'</tbody></table>';
}

let focus='',section='summary',sort='income',direction=-1,query='',page=0,costKey=null,reveal=false,lastMode='',lastHidden=false;
let currentRows=[],currentMode,currentNow,redraw;
export function resetGraphiteAccount(){focus='';section='summary';query='';page=0;costKey=null;reveal=false;}
export function selectGraphiteAccount(name,target='summary'){resetGraphiteAccount();focus=name;if(target==='costs')section=target;}
function safeFocus(holder,selector){holder.querySelector(selector)?.focus({preventScroll:true});}
export function renderGraphiteAccounts(holder,rows,mode,now,refresh) {
  const hidden=privateMode();
  if(mode!==lastMode||hidden!==lastHidden){page=0;reveal=false;lastMode=mode;lastHidden=hidden;}
  currentRows=rows;currentMode=mode;currentNow=now;
  redraw=()=>renderGraphiteAccounts(holder,currentRows,currentMode,currentNow,refresh);
  const item=rows.find(r=>accountKey(r.name)===accountKey(focus));
  if(!item&&focus)resetGraphiteAccount();
  holder.classList.add('gac');
  if(!rows.length){holder.innerHTML='<div class="card gac-empty"><h2>Пока нет аккаунтов</h2><p class="sub">Импортируйте сессии, чтобы аккаунты появились автоматически.</p></div>';return;}
  if(!item){
    const effective=hidden?'name':sort,dir=hidden&&sort!=='name'?1:direction;
    holder.innerHTML='<div class="gac-order"><span>Сортировка</span><select aria-label="Порядок аккаунтов">'+Object.entries(sortLabels).map(([k,v])=>'<option value="'+k+'"'+(k===effective?' selected':'')+(hidden&&k!=='name'?' disabled':'')+'>'+v+'</option>').join('')+'</select></div><div class="gac-board">'+accountTableHtml(rows,mode,now,hidden,effective,dir)+'</div><p class="gac-note">Окупаемость учитывает начисления за всё время.</p>';
    holder.querySelector('.gac-order select').onchange=e=>{sort=e.target.value;direction=sort==='name'?1:-1;redraw();safeFocus(holder,'.gac-order select');};
    holder.querySelectorAll('[data-gac-sort]').forEach(button=>button.onclick=()=>{const key=button.dataset.gacSort;direction=sort===key?-direction:key==='name'?1:-1;sort=key;redraw();safeFocus(holder,'[data-gac-sort="'+key+'"]');});
    function open(name){selectGraphiteAccount(name);redraw();safeFocus(holder,'.gac-title');}
    holder.querySelectorAll('[data-gac-open]').forEach(button=>button.onclick=()=>open(button.dataset.gacOpen));
    holder.querySelectorAll('tbody tr').forEach(row=>row.addEventListener('click',e=>{if(!e.target.closest('button'))open(row.dataset.accountCard);}));
    return;
  }
  const p=item.payback,masked=hidden?'••••':null;
  holder.innerHTML='<div class="gac-detail" data-section="'+section+'" data-account-card="'+escapeHtml(item.name)+'"><button class="gac-back" type="button" data-gac-action="back">← Все аккаунты</button><div class="gac-detail-head"><h2 class="gac-title" tabindex="-1">'+escapeHtml(item.name)+'</h2><span>'+ (hidden?'':fmt(item.allGames.length)+' игр')+'</span></div>'+
    '<div class="gac-tabs" role="group" aria-label="Данные аккаунта">'+[['summary','Обзор'],['games','Игры'],['costs','Вложения']].map(([key,title])=>'<button type="button" data-gac-section="'+key+'" aria-pressed="'+(section===key)+'">'+title+'</button>').join('')+'</div><div class="gac-content"></div></div>';
  const content=holder.querySelector('.gac-content');
  holder.querySelector('[data-gac-action=back]').onclick=()=>{const previous=item.name;resetGraphiteAccount();redraw();[...holder.querySelectorAll('[data-gac-open]')].find(b=>b.dataset.gacOpen===previous)?.focus({preventScroll:true});};
  function switchSection(key){section=key;query='';page=0;costKey=null;reveal=false;redraw();safeFocus(holder,'[data-gac-section="'+key+'"]');}
  holder.querySelectorAll('[data-gac-section]').forEach(button=>button.onclick=()=>switchSection(button.dataset.gacSection));
  if(section==='summary'){
    const trend=accountTrend(item,mode,now);
    const top=trend.points.reduce((best,p)=>p.value> (best?.value||0)?p:best,null);
    content.innerHTML='<div class="gac-split"><section class="card gac-panel"><div class="gac-soft">Начислено за период</div><strong class="gac-big">'+money(item.income)+'</strong><div class="gh-chart gac-chart"></div>'+
      (hidden?'':pair('Лучший интервал',top?escapeHtml(top.detail)+' · '+money(top.value):'—'))+
      pair('Сессии',masked??fmt(item.count))+pair('Минуты',masked??fmt(item.minutes))+pair('В среднем за сессию',masked??(item.count?fmt(item.average)+' мин':'—'))+btn('analytics','Открыть в аналитике ↗')+
      '<button class="gac-action" type="button" data-account-sessions="'+escapeHtml(item.name)+'">Все сессии аккаунта</button></section>'+
      '<section class="card gac-panel"><h3>Об аккаунте</h3>'+pair('Последняя сессия',item.lastAt?escapeHtml(formatDateTime(item.lastAt)):'—')+pair('Игр за период',masked??fmt(item.games.length))+pair('Начислено за всё время',money(p.allEarned))+
      '<p class="gac-soft gac-payback-label">Окупаемость за всё время</p>'+paybackMarkup(p,hidden)+btn('costs',hidden?'Вложения':p.cost===null?'Указать стоимость':'Посмотреть вложения')+'</section></div>';
    const chart=content.querySelector('.gac-chart');
    if(hidden){chart.textContent='График скрыт';chart.classList.add('gh-chart-empty');}else {mountHomeTrend(chart,trend);const gradient=chart.querySelector('#ghArea');if(gradient){gradient.id='gacArea';chart.querySelector('[fill="url(#ghArea)"]')?.setAttribute('fill','url(#gacArea)');}}
    content.querySelector('[data-gac-action=costs]').onclick=()=>switchSection('costs');
    content.querySelector('[data-gac-action=analytics]').onclick=()=>document.dispatchEvent(new CustomEvent('graphite-account-analytics',{detail:{account:item.name}}));
    return;
  }
  if(section==='games'){
    content.innerHTML='<input class="gac-query" type="search" aria-label="Найти игру" placeholder="Найти игру" autocomplete="off" value="'+escapeHtml(query)+'"><div class="card gac-feed"></div><div class="gac-pager"><button type="button" class="gac-action" data-gac-prev aria-label="Предыдущая страница">'+arrow+'</button><span aria-live="polite"></span><button type="button" class="gac-action" data-gac-next aria-label="Следующая страница">'+arrow+'</button></div>';
    const update=()=>{const data=accountGamePage(item.games,query,page,10,hidden);page=data.page;
      content.querySelector('.gac-feed').innerHTML=data.visible.map(g=>'<div class="gac-entry"><span><b>'+escapeHtml(g.name)+'</b><small>Сессии · '+(masked??fmt(g.count))+'</small></span><span><b>'+money(g.income)+'</b><small>'+(masked??fmt(g.minutes))+' мин</small></span></div>').join('')||'<p class="gac-soft">Игр за этот период не найдено</p>';
      content.querySelector('.gac-pager').hidden=data.total<=data.size;
      content.querySelector('.gac-pager span').textContent=(page*data.size+1)+'–'+(page*data.size+data.visible.length)+' из '+data.total;
      content.querySelector('[data-gac-prev]').disabled=page===0;content.querySelector('[data-gac-next]').disabled=page===data.last;};
    content.querySelector('input').oninput=e=>{query=e.target.value;page=0;update();};
    content.querySelector('[data-gac-prev]').onclick=()=>{page--;update();};content.querySelector('[data-gac-next]').onclick=()=>{page++;update();};update();return;
  }
  if(hidden&&!reveal){content.innerHTML='<section class="card gac-panel"><h3>Вложения скрыты</h3><p class="gac-soft">Можно временно показать стоимость только в этой вкладке.</p>'+btn('reveal','Показать только здесь')+'</section>';content.querySelector('button').onclick=()=>{reveal=true;redraw();safeFocus(holder,'[data-gac-action=relock]');};return;}
  const stored=core.ownValue(state.accountCosts,accountKey(item.name))||{},costGames=new Map(item.allGames.map(g=>[g.key,g.name]));
  Object.keys(stored.games||{}).forEach(key=>{if(!costGames.has(key))costGames.set(key,key+' · сохранённая стоимость');});
  const targets=[null,...costGames.keys()];
  if(!targets.includes(costKey))costKey=null;
  const summary=p.cost===null?'Нет данных':cash(p.cost);
  const values=target=>target===null?stored.accountCost:core.ownValue(stored.games,target);
  content.innerHTML=(hidden?'<div class="gac-local"><span>Открыто только для '+escapeHtml(item.name)+'</span>'+btn('relock','Скрыть')+'</div>':'')+
    '<div class="gac-split"><section class="card gac-panel"><h3>Вложения за всё время</h3><strong class="gac-big">'+summary+'</strong>'+paybackMarkup(p)+
    pair('Начислено за всё время',cash(p.allEarned))+(p.partial?pair('Начисления по учтённым играм',cash(p.earned)):'')+
    (p.cost!==null&&p.cost>0?pair(p.fully?'Сверх стоимости':'Осталось окупить',cash(p.fully?p.earned-p.cost:p.remaining)):'')+
    pair('Общая стоимость аккаунта',stored.accountCost==null?'Не указана':cash(stored.accountCost))+Object.entries(stored.games||{}).map(([key,value])=>pair(escapeHtml(costGames.get(key)||key),cash(value))).join('')+
    '<p class="gac-soft">'+(p.costSource==='account'?'Общая стоимость аккаунта имеет приоритет; начисления по всем сессиям.':p.partial?'Частичный расчёт: учтено '+p.covered+' из '+p.total+' игр.':p.costSource==='games'?'Расчёт по стоимости игр.':'Укажите стоимость, чтобы рассчитать окупаемость.')+' Начисления до комиссий.'+(Object.keys(stored.games||{}).some(key=>!item.allGames.some(g=>g.key===key))?' Сохранённые стоимости игр без сессий не входят в расчёт по играм.':'')+'</p></section>'+
    '<form class="card gac-panel gac-form"><h3>Стоимость покупки</h3><label>Что купили<select aria-label="Что купили">'+option('0','Аккаунт')+targets.slice(1).map((key,i)=>option(String(i+1),costGames.get(key))).join('')+'</select></label>'+
    '<label>Стоимость, ₽<input type="text" inputmode="decimal" autocomplete="off" aria-label="Стоимость, ₽" placeholder="Не указана"></label><p class="gac-soft gac-cost-hint"></p><p role="alert" class="gac-error"></p><button class="gac-action gac-primary" type="submit">Сохранить стоимость</button></form></div>';
  if(hidden)content.querySelector('[data-gac-action=relock]').onclick=()=>{reveal=false;redraw();safeFocus(holder,'[data-gac-action=reveal]');};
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
