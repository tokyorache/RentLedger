import {saveImportSnapshot} from './backup-storage.js?v=3';
import {applyHistoryAction} from './history-model.js?v=4';
import core from '../core.js?v=12';
import { state, saveHistoryChange, withStorageLock, isStorageBlocked, verifyRevision } from '../store.js?v=13';
import { privateMode, escapeHtml as h, showToast } from '../ui.js?v=2';
import { sessionMutationIssue } from './finance-model.js?v=4';
import { emitDataChanged } from '../events.js';
import { groupSessionsByMonth, sessionMonthLabel, sessionsForExactAccount, registerGraphiteSessionView, clearAccountScope, renderSessions, exportSessionsCsv } from './sessions.js?v=20';

const { parseDateTime, formatDateTime, sessionRecordError, sessionKey, RUB_PER_MINUTE, dayKey, MAX_SESSION_MINUTES }=core;
export const SESSION_PAGE_SIZE=8;
const n=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:2});
const mins=(x,masked)=>masked?'••••':n(x);
const income=(x,masked)=>masked?'•••• ₽':(x*RUB_PER_MINUTE).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
const shortMonths='янв фев мар апр мая июн июл авг сен окт ноя дек'.split(' ');
const paths={left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',search:'M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm6-2 5 5',close:'m6 6 12 12M18 6 6 18',edit:'m4 16 12-12 4 4L8 20H4Z',trash:'M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
const fold=s=>String(s??'').toLocaleLowerCase('ru-RU').normalize('NFKC').replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const pad=n=>String(n).padStart(2,'0');
const time=d=>[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':');
export function sessionJournal(rows,{query='',account=null}={}){
 const terms=fold(query).split(' ').filter(Boolean);
 const source=account?sessionsForExactAccount(rows,account):rows;
 const filtered=source.filter(r=>{const index=fold(r.account+' '+r.game);return terms.every(t=>index.includes(t));})
   .map((r,i)=>({r,i,date:parseDateTime(r.startedAt)}))
   .sort((a,b)=>(b.date?.getTime()??-Infinity)-(a.date?.getTime()??-Infinity)||a.i-b.i).map(x=>x.r);
 const groups=groupSessionsByMonth(filtered);
 return {groups,years:[...new Set(groups.map(g=>g.key==='no-date'?'no-date':g.key.slice(0,4)))],count:filtered.length};
}
export function journalYear(journal,year,query=''){
 const actual=journal.groups.filter(g=>year==='no-date'?g.key==='no-date':g.key.startsWith(year+'-'));
 if(query.trim()||year==='no-date'||!year)return actual;
 const map=new Map(actual.map(g=>[g.key,g]));
 return Array.from({length:12},(_,i)=>{const key=year+'-'+pad(12-i);return map.get(key)||{key,label:sessionMonthLabel(key),sessions:[],minutes:0};});
}
export function sessionPage(rows,page,size=SESSION_PAGE_SIZE){
 const pages=Math.max(1,Math.ceil(rows.length/size));
 const current=Math.min(pages-1,Math.max(0,Number.isInteger(page)?page:0));
 return {page:current,pages,rows:rows.slice(current*size,(current+1)*size),first:current*size+1,last:Math.min((current+1)*size,rows.length)};
}
export function editSessionRecord(old,fields,rows){
 const date=String(fields.date||''),clock=String(fields.time||'');
 const next={...old,startedAt:date+' '+(clock.length===5?clock+':00':clock),duration:Number(fields.minutes),account:String(fields.account||'').trim(),game:String(fields.game||'').trim()};
 const error=sessionRecordError(next);
 if(error)return {error};
 if(sessionKey(next)!==sessionKey(old)&&rows.some(r=>r.id!==old.id&&sessionKey(r)===sessionKey(next)))return {error:'Такая сессия уже существует. Проверьте данные.'};
 return {next};
}
const prop=(label,value)=>'<span><small>'+h(label)+'</small>'+h(value)+'</span>';
const action=(key,label,glyph='')=>'<button type="button" data-ss-act="'+key+'">'+(glyph?icon(glyph):'')+h(label)+'</button>';
export function sessionDetailMarkup(r,mode='',masked=false){
 if(mode==='delete')return '<div class="ss-detail"><strong>Удалить эту сессию?</strong><div class="ss-actions">'+action('cancel','Отмена')+action('confirm','Удалить сессию')+'</div></div>';
 const d=parseDateTime(r.startedAt);
 if(mode==='edit'&&!masked&&d)return '<form class="ss-detail ss-edit"><div class="ss-form"><label>Аккаунт<input name="account" required value="'+h(r.account)+'"></label><label>Игра<input name="game" required value="'+h(r.game)+'"></label><label>Дата<input name="date" type="date" required value="'+dayKey(d)+'"></label><label>Начало<input name="time" type="time" step="1" required value="'+time(d)+'"></label><label>Начислено минут<input name="minutes" type="number" step="any" min="0.000000001" max="'+MAX_SESSION_MINUTES+'" required value="'+h(r.duration)+'"></label></div><div class="ss-error" role="alert"></div><div class="ss-actions"><button type="submit" class="ss-main">Сохранить</button>'+action('cancel','Отмена')+'</div></form>';
 return '<div class="ss-detail"><div class="ss-info">'+prop('Начало',formatDateTime(r.startedAt,true))+prop('Начислено минут',mins(r.duration,masked))+prop('Доход',income(r.duration,masked))+'</div><div class="ss-actions"><button type="button" data-account-link="'+h(r.account)+'">Открыть аккаунт</button>'+(!masked?action('edit','Редактировать','edit'):'')+action('delete','Удалить','trash')+'</div></div>';
}
export function sessionRowMarkup(r,selected=null,mode='',masked=false){
 const d=parseDateTime(r.startedAt),open=selected===String(r.id);
 return '<div class="ss-item"><button type="button" class="ss-grid ss-entry" aria-expanded="'+open+'" data-ss-id="'+h(r.id)+'"><span>'+(d?d.getDate()+' '+shortMonths[d.getMonth()]:'Без даты')+'<small>'+(d?time(d).slice(0,5):'—')+'</small></span><span class="ss-game">'+h(r.game)+'<small class="ss-compact">'+h(r.account)+'</small></span><span class="ss-wide">'+h(r.account)+'</span><span class="ss-wide ss-right">'+mins(r.duration,masked)+'</span><span class="ss-right ss-amount">'+income(r.duration,masked)+'<small class="ss-compact">'+mins(r.duration,masked)+' мин</small></span><span class="ss-chevron">'+icon('right')+'</span></button>'+(open?sessionDetailMarkup(r,mode,masked):'')+'</div>';
}
function pager(key,p){
 if(p.pages<=1)return '';
 const arrow=(page,label,glyph)=>'<button type="button" data-ss-step="'+page+'" aria-label="'+label+'"'+(page<0||page>=p.pages?' disabled':'')+'>'+icon(glyph)+'</button>';
 return '<div class="ss-pages" data-ss-pages="'+key+'"><span>'+n(p.first)+'–'+n(p.last)+' из '+n(p.total)+'</span><div>'+arrow(p.page-1,'Новые сессии','left')+'<select aria-label="Страница сессий">'+Array.from({length:p.pages},(_,i)=>'<option value="'+i+'"'+(i===p.page?' selected':'')+'>'+(i+1)+' / '+p.pages+'</option>').join('')+'</select>'+arrow(p.page+1,'Предыдущие сессии','right')+'</div></div>';
}
export function sessionMonthMarkup(g,expanded,page,selected,mode,masked){
 const metric=(label,value,extra='')=>'<span class="ss-metric '+extra+'"><small>'+label+'</small>'+value+'</span>';
 if(!g.sessions.length)return '<article class="ss-month"><button class="ss-month-head ss-no-month" disabled type="button"><span class="ss-title">'+h(g.label)+'</span><span class="ss-no-label">Нет сессий</span></button></article>';
 const p=sessionPage(g.sessions,page);
 return '<article class="ss-month" aria-label="'+h(g.label)+'"><button class="ss-month-head" type="button" aria-expanded="'+expanded+'" data-ss-key="'+g.key+'"><span class="ss-title">'+h(g.label)+'</span>'+metric('Сессии',n(g.sessions.length))+metric('Минуты',mins(g.minutes,masked))+metric('Доход',income(g.minutes,masked),'ss-money')+'<span class="ss-head-chev">'+icon('down')+'</span></button>'+(expanded?'<div class="ss-grid ss-labels"><span>Начало</span><span>Игра</span><span>Аккаунт</span><span class="ss-right">Минуты</span><span class="ss-right">Доход</span></div>'+p.rows.map(r=>sessionRowMarkup(r,selected,mode,masked)).join('')+pager(g.key,{...p,total:g.sessions.length}):'')+'</article>';
}

export function mountGraphiteSessions(section,{requestImport}={}){
 const danger=section.querySelector('.session-danger-zone');
 const root=document.createElement('div');root.className='ss';
 root.innerHTML='<div class="ss-view"><div class="ss-tools"><div class="ss-years" role="group" aria-label="Год журнала"><button type="button" class="ss-older" aria-label="Предыдущий год">'+icon('left')+'</button><select aria-label="Год сессий"></select><button type="button" class="ss-newer" aria-label="Следующий год">'+icon('right')+'</button></div><div class="ss-search">'+icon('search')+'<input type="search" maxlength="120" placeholder="Поиск по аккаунту или игре" aria-label="Поиск по аккаунту или игре" autocomplete="off" spellcheck="false"><button type="button" class="ss-clear" aria-label="Очистить поиск" hidden>'+icon('close')+'</button></div><button type="button" class="ss-eye" data-g-action="mask" aria-label="Скрыть финансовые показатели"></button></div><div class="ss-scope" hidden></div><div class="ss-counter"><span role="status"></span><button type="button" class="ss-collapse">Свернуть все</button></div><div class="ss-list"></div><div class="ss-bottom"><button type="button" data-ss-act="import">Импорт сессий</button><button type="button" data-ss-act="csv">Экспорт CSV</button><details class="ss-manage"><summary>Управление данными</summary></details></div></div>';
 section.prepend(root);
 const $=s=>root.querySelector(s),find=$('.ss-search input'),picker=$('.ss-years select'),list=$('.ss-list'),view=$('.ss-view');
 $('.ss-manage').append(danger);
 let journal={groups:[],years:[],count:0},year='',expanded=new Map(),selected=null,mode='',scope=null,scopeName='',reset=true,editing=null,busy=false;
 const openImport=()=>requestImport?.();
 const clearSelection=()=>{selected=null;mode='';editing=null;};
 const inYear=()=>journalYear(journal,year,find.value);
 const populated=()=>inYear().filter(g=>g.sessions.length);
 function refresh(){
  const masked=privateMode();
  if(masked){if(mode==='edit')clearSelection();}
  const previousYear=year;
  journal=sessionJournal(state.sessions,{query:find.value,account:scope});
  if(!journal.years.includes(year))year=journal.years[0]||'';
  if(reset||previousYear!==year){expanded.clear();clearSelection();const first=populated()[0];if(first)expanded.set(first.key,0);reset=false;}
  const groups=inYear(),valid=new Set(populated().map(g=>g.key));
  for(const [key,p] of expanded){const g=groups.find(g=>g.key===key);if(!valid.has(key))expanded.delete(key);else expanded.set(key,sessionPage(g.sessions,p).page);}
  const row=state.sessions.find(r=>String(r.id)===selected);
  if(!row||!groups.some(g=>expanded.has(g.key)&&sessionPage(g.sessions,expanded.get(g.key)).rows.includes(row)))clearSelection();
  if(mode==='edit'&&row!==editing)clearSelection();
  picker.innerHTML=journal.years.map(y=>'<option value="'+y+'"'+(y===year?' selected':'')+'>'+(y==='no-date'?'Без даты':y)+'</option>').join('');
  $('.ss-years').hidden=!journal.years.length;
  $('.ss-older').disabled=journal.years.indexOf(year)>=journal.years.length-1;
  $('.ss-newer').disabled=journal.years.indexOf(year)<=0;
  $('.ss-clear').hidden=!find.value;
  const count=groups.reduce((sum,g)=>sum+g.sessions.length,0);
  $('.ss-counter span').textContent=(find.value.trim()?'Найдено':'Сессий')+(year&&year!=='no-date'?' за '+year:'')+' · '+n(count);
  $('.ss-collapse').hidden=!count;
  $('.ss-collapse').textContent=expanded.size?'Свернуть все':'Раскрыть все';
  $('.ss-scope').hidden=!scope;$('.ss-scope').innerHTML=scope?'Аккаунт: '+h(scopeName)+' '+action('clear-scope','Сбросить'):'';
  list.innerHTML=count?groups.map(g=>sessionMonthMarkup(g,expanded.has(g.key),expanded.get(g.key),selected,mode,masked)).join(''):'<div class="ss-empty"><strong>'+(state.sessions.length?'Сессий не найдено':'Пока нет сессий')+'</strong><span>'+(state.sessions.length?'Проверьте логин или название игры':'Импортируйте подробный отчёт RentalGames.')+'</span>'+(state.sessions.length?action('reset','Сбросить поиск'):action('import','Импорт сессий'))+'</div>';
  $('.ss-bottom [data-ss-act="csv"]').disabled=!count;
  $('.ss-bottom [data-ss-act="import"]').hidden=!state.sessions.length;
 }
 function focusData(key,value){[...list.querySelectorAll('[data-'+key+']')].find(el=>el.getAttribute('data-'+key)===value)?.focus({preventScroll:true});}
 function search(){reset=true;refresh();}
 function reveal(row){
  const group=journal.groups.find(g=>g.sessions.some(r=>r.id===row.id));
  if(!group)return false;
  const targetYear=group.key==='no-date'?'no-date':group.key.slice(0,4);
  if(year!==targetYear){year=targetYear;expanded.clear();}
  expanded.set(group.key,Math.floor(group.sessions.findIndex(r=>r.id===row.id)/SESSION_PAGE_SIZE));
  selected=String(row.id);mode='';editing=null;refresh();focusData('ss-id',selected);return true;
 }
 function chooseYear(value){if(!journal.years.includes(value))return;year=value;expanded.clear();clearSelection();refresh();picker.focus({preventScroll:true});}
 function turn(key,page){expanded.set(key,page);clearSelection();refresh();focusData('ss-key',key);}
 async function change(next,old){
  if(busy)return;busy=true;
  const id=old.id;let issue=null;
  const changed=await withStorageLock(async()=>{
   const index=state.sessions.findIndex(x=>x.id===id);
   if(index<0||state.sessions[index]!==old||isStorageBlocked())return false;
   if(next){const check=editSessionRecord(old,{date:next.startedAt.slice(0,10),time:next.startedAt.slice(11),minutes:next.duration,account:next.account,game:next.game},state.sessions);if(check.error){issue=check.error;return false;}}
   const candidate=state.sessions.slice();
   if(next)candidate[index]=next;else candidate.splice(index,1);
   issue=sessionMutationIssue(state.sessions,candidate,state.finance);
   if(issue)return false;
   if(!next){const rev=state.revision;if(!await verifyRevision())return false;
    try{await saveImportSnapshot('before-delete');}catch(error){issue='Не удалось создать снимок. Удаление остановлено. '+error.message;return false;}
    if(state.revision!==rev||!await verifyRevision())return false;
   }
   const event=await saveHistoryChange('sessions',candidate,{kind:next?'edit':'delete'});
   return event?{index,logged:true,id:event.id}:false;
  });
  busy=false;
  if(!changed){showToast(issue||'Изменение не сохранено. Проверьте актуальные данные.',undefined,undefined,'warning');emitDataChanged();return;}
  clearSelection();emitDataChanged();
  const shown=next&&reveal(next);
  const message=(next?(shown?'Сессия изменена':'Сессия изменена и больше не подходит под поиск'):'Сессия удалена')+(changed.logged?'':' · журнал изменений не сохранён');
  showToast(message,'Отменить',async()=>{
   const result=await applyHistoryAction(changed.id);
   emitDataChanged();if(!result.error&&section.classList.contains('active'))reveal(old);
   showToast(result.error||'Сессия восстановлена',undefined,undefined,result.error?'warning':'success');
  });
  if(!next||!shown)document.querySelector('#toast button')?.focus({preventScroll:true});
 }
 find.addEventListener('input',search);
 find.addEventListener('keydown',e=>{if(e.key==='Escape'){find.value='';search();}});
 $('.ss-clear').onclick=()=>{find.value='';search();find.focus();};
 picker.onchange=()=>chooseYear(picker.value);
 $('.ss-older').onclick=()=>chooseYear(journal.years[journal.years.indexOf(year)+1]);
 $('.ss-newer').onclick=()=>chooseYear(journal.years[journal.years.indexOf(year)-1]);
 $('.ss-collapse').onclick=()=>{const open=!expanded.size;expanded.clear();if(open)populated().forEach(g=>expanded.set(g.key,0));clearSelection();refresh();};
 root.addEventListener('change',e=>{const p=e.target.closest('[data-ss-pages]');if(p&&e.target.matches('select'))turn(p.dataset.ssPages,Number(e.target.value));});
 root.addEventListener('submit',e=>{
  if(!e.target.matches('.ss-edit'))return;e.preventDefault();
  if(privateMode()||!editing||busy)return;
  const r=editSessionRecord(editing,Object.fromEntries(new FormData(e.target)),state.sessions);
  if(r.error){e.target.querySelector('.ss-error').textContent=r.error;return;}
  if(JSON.stringify(r.next)===JSON.stringify(editing)){mode='';editing=null;refresh();return;}
  change(r.next,editing);
 });
 root.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const {ssKey,ssId,ssStep,ssAct}=b.dataset;
  if(ssKey){if(expanded.has(ssKey))expanded.delete(ssKey);else expanded.set(ssKey,0);clearSelection();refresh();focusData('ss-key',ssKey);return;}
  if(ssId!==undefined){const activate=selected!==ssId;clearSelection();if(activate)selected=ssId;refresh();focusData('ss-id',ssId);return;}
  if(ssStep!==undefined){turn(b.closest('[data-ss-pages]').dataset.ssPages,Number(ssStep));return;}
  if(ssAct==='import'){openImport();return;}
  if(ssAct==='csv'){exportSessionsCsv(inYear().flatMap(g=>g.sessions));return;}
  if(ssAct==='clear-scope'||ssAct==='reset'){clearAccountScope();find.value='';reset=true;renderSessions();return;}
  const r=state.sessions.find(x=>String(x.id)===selected);if(!r||busy)return;
  if(ssAct==='confirm'){change(null,r);return;}
  if(ssAct==='edit'&&!privateMode()){mode='edit';editing=r;}
  else if(ssAct==='delete'){mode='delete';editing=null;}
  else if(ssAct==='cancel'){mode='';editing=null;}
  else return;
  refresh();list.querySelector(mode==='edit'?'.ss-edit input':mode==='delete'?'[data-ss-act="cancel"]':'[data-ss-act="edit"]')?.focus({preventScroll:true});
 });
 registerGraphiteSessionView({render(nextScope,nextName){if(nextScope!==scope){scope=nextScope;find.value='';reset=true;}scopeName=nextName;refresh();},resetQuery(){find.value='';reset=true;},openImport});
 return {openImport,showImported(rows){clearAccountScope();find.value='';reset=true;renderSessions();const newest=rows.slice().sort((a,b)=>String(b.startedAt).localeCompare(String(a.startedAt)))[0];if(newest&&reveal(newest)){[...list.querySelectorAll('[data-ss-id]')].find(el=>el.dataset.ssId===String(newest.id))?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}},leave(){clearSelection();refresh();}};
}
